-- ============================================================================
-- FootLink — Terrains (T2) — 2026-12-17
-- Chaque club configure ses terrains ; un terrain peut être divisé en parties nommées
-- (ex. « Terrain A » → « A1 », « A2 »). Un match à domicile ou un créneau d'annonce peut
-- recevoir un terrain (facultatif). Un chevauchement donne une ALERTE (pas de blocage) :
-- le coordinateur décide. Un terrain et ses parties s'occupent mutuellement.
-- Gestion : CQ et coordinateurs du club. Lecture : encadrement du club et des équipes.
-- Occupation d'un match : 2 mi-temps (timeline_json.halfDuration, sinon selon le format) + 15 min.
-- Annulation : 2026-12-17-T2-terrains-ANNULER.sql
-- ============================================================================
begin;

create table public.terrains (
  id uuid primary key default extensions.uuid_generate_v4(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  parent_id uuid references public.terrains(id) on delete cascade,
  nom text not null check (char_length(trim(nom)) between 1 and 60),
  ordre int not null default 0,
  created_at timestamptz not null default now()
);
create index terrains_club on public.terrains(club_id);
alter table public.terrains enable row level security;

-- Une partie appartient au même club que son terrain, et on ne divise qu'un niveau
create or replace function public.terrains_controle() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  if new.parent_id is not null and not exists
     (select 1 from terrains p where p.id = new.parent_id and p.club_id = new.club_id and p.parent_id is null) then
    raise exception 'Une partie de terrain doit dépendre d''un terrain principal du même club';
  end if;
  return new;
end $$;
create trigger terrains_controle before insert or update on public.terrains
  for each row execute function public.terrains_controle();

create or replace function public.terrains_lecteur(c uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select is_club_member(c) or exists (select 1 from teams t where t.club_id = c and is_team_staff(t.id)) $$;

create policy "Terrains lecture" on public.terrains for select to authenticated using (terrains_lecteur(club_id));
create policy "Terrains ajout" on public.terrains for insert to authenticated with check (is_club_member(club_id));
create policy "Terrains modif" on public.terrains for update to authenticated using (is_club_member(club_id)) with check (is_club_member(club_id));
create policy "Terrains suppr" on public.terrains for delete to authenticated using (is_club_member(club_id));
grant select, insert, update, delete on public.terrains to authenticated;

alter table public.matches add column terrain_id uuid references public.terrains(id) on delete set null;
alter table public.annonce_creneaux add column terrain_id uuid references public.terrains(id) on delete set null;

-- Le terrain choisi doit appartenir au club de l'équipe
create or replace function public.terrain_du_club() returns trigger
  language plpgsql security definer set search_path = public as
$$ declare v_club uuid;
begin
  if new.terrain_id is null then return new; end if;
  if tg_table_name = 'matches' then select club_id into v_club from teams where id = new.team_id;
  else select a.club_id into v_club from annonces a where a.id = new.annonce_id; end if;
  if not exists (select 1 from terrains where id = new.terrain_id and club_id = v_club) then
    raise exception 'Ce terrain n''appartient pas au club';
  end if;
  return new;
end $$;
create trigger matches_terrain before insert or update of terrain_id on public.matches
  for each row execute function public.terrain_du_club();
create trigger creneaux_terrain before insert or update of terrain_id on public.annonce_creneaux
  for each row execute function public.terrain_du_club();

-- Durée d'occupation d'un match
create or replace function public.match_occupation(m matches) returns interval
  language sql stable security definer set search_path = public as
$$ select make_interval(mins => 2 * coalesce((m.timeline_json->>'halfDuration')::int,
     (select case t.format when '5v5' then 25 when '8v8' then 30 when '11v11' then 35 else 30 end from teams t where t.id = m.team_id)) + 15) $$;

-- Occupations qui chevauchent [debut, fin[ sur ce terrain, son terrain principal ou ses parties
create or replace function public.terrain_conflits(p_terrain uuid, p_debut timestamptz, p_fin timestamptz,
                                                   p_exclure_match uuid default null, p_exclure_annonce uuid default null)
returns table(quoi text, terrain text, debut timestamptz, fin timestamptz, equipe text, detail text)
language plpgsql stable security definer set search_path = public as
$$ declare v_club uuid;
begin
  select club_id into v_club from terrains where id = p_terrain;
  if v_club is null then return; end if;
  if not terrains_lecteur(v_club) then raise exception 'Accès refusé'; end if;
  return query
  with lies as (
    select x.id from terrains x, terrains t where t.id = p_terrain
      and (x.id = t.id or x.id = t.parent_id or x.parent_id = t.id))
  select 'match'::text, tr.nom, m.date, m.date + match_occupation(m), te.nom::text, ('vs ' || m.adversaire)::text
    from matches m join terrains tr on tr.id = m.terrain_id join teams te on te.id = m.team_id
   where m.terrain_id in (select id from lies) and m.id is distinct from p_exclure_match
     and m.date < p_fin and m.date + match_occupation(m) > p_debut
  union all
  select 'annonce'::text, tr.nom, (c.jour + c.heure_debut) at time zone 'Europe/Brussels',
         (c.jour + coalesce(c.heure_fin, c.heure_debut + interval '1 hour')) at time zone 'Europe/Brussels',
         te.nom::text, 'annonce publiée'::text
    from annonce_creneaux c join annonces a on a.id = c.annonce_id join terrains tr on tr.id = c.terrain_id
    join teams te on te.id = a.team_id
   where c.terrain_id in (select id from lies) and a.statut = 'publiee' and c.statut is distinct from 'pris'
     and a.id is distinct from p_exclure_annonce and c.heure_debut is not null
     and (c.jour + c.heure_debut) at time zone 'Europe/Brussels' < p_fin
     and (c.jour + coalesce(c.heure_fin, c.heure_debut + interval '1 hour')) at time zone 'Europe/Brussels' > p_debut
  order by 3;
end $$;

-- Proposition acceptée chez l'annonceur : le match reprend le terrain du créneau choisi
create or replace function public.propositions_terrain() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  if new.match_annonceur is not null and old.match_annonceur is null and new.lieu = 'annonceur' and new.annonce_id is not null then
    update matches m set terrain_id = c.terrain_id
      from annonce_creneaux c
     where m.id = new.match_annonceur and m.terrain_id is null and c.annonce_id = new.annonce_id
       and c.terrain_id is not null and c.jour = new.jour
       and new.heure >= c.heure_debut and new.heure < coalesce(c.heure_fin, c.heure_debut + interval '1 hour');
  end if;
  return new;
end $$;
create trigger propositions_terrain after update of match_annonceur on public.propositions
  for each row execute function public.propositions_terrain();

revoke execute on function public.terrains_controle(), public.terrain_du_club(), public.propositions_terrain()
  from public, anon, authenticated;
revoke execute on function public.terrain_conflits(uuid, timestamptz, timestamptz, uuid, uuid), public.terrains_lecteur(uuid),
  public.match_occupation(matches) from public, anon;
grant execute on function public.terrain_conflits(uuid, timestamptz, timestamptz, uuid, uuid), public.terrains_lecteur(uuid),
  public.match_occupation(matches) to authenticated;

commit;
