-- ============================================================================
-- FootLink — Terrain dans « Proposer un match » (T3) — 2026-12-17
-- Le club qui reçoit (lieu = annonceur ou proposant) peut choisir un de ses terrains ou une
-- partie (facultatif). Le nom est visible des deux clubs. À l'accord, le match à domicile
-- reprend ce terrain (sinon celui du créneau d'annonce, comme en T2).
-- Si une contre-proposition change le lieu, le terrain est retiré (il appartenait à l'autre club).
-- Ne modifie pas proposition_creer / proposition_directe / proposition_agir.
-- Prérequis : T2. Annulation : 2026-12-17-T3-terrain-propositions-ANNULER.sql
-- ============================================================================
begin;

alter table public.propositions add column terrain_id uuid references public.terrains(id) on delete set null;

-- Lieu changé : le terrain choisi n'est plus valable
create or replace function public.propositions_lieu_terrain() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  if new.lieu is distinct from old.lieu then new.terrain_id := null; end if;
  return new;
end $$;
create trigger propositions_lieu_terrain before update of lieu on public.propositions
  for each row execute function public.propositions_lieu_terrain();

-- Terrain de la proposition : id, nom (« Terrain A › A1 »), et si je peux le changer
create or replace function public.proposition_terrain_info(p_id uuid)
returns table(terrain_id uuid, terrain_nom text, modifiable boolean)
language plpgsql stable security definer set search_path = public as
$$ declare p propositions; v_cote text;
begin
  select * into p from propositions where id = p_id;
  v_cote := prop_cote(p_id);
  if p.id is null or v_cote is null then raise exception 'Accès refusé'; end if;
  return query
  select p.terrain_id,
         (select coalesce(par.nom || ' › ', '') || t.nom from terrains t left join terrains par on par.id = t.parent_id where t.id = p.terrain_id),
         v_cote = p.lieu and p.statut in ('a_valider', 'envoyee', 'contre');
end $$;

-- Choisir / retirer le terrain : seulement le club qui reçoit, proposition en cours
create or replace function public.proposition_terrain(p_id uuid, p_terrain uuid)
returns void language plpgsql security definer set search_path = public as
$$ declare p propositions; v_cote text; v_club uuid;
begin
  select * into p from propositions where id = p_id for update;
  v_cote := prop_cote(p_id);
  if p.id is null or v_cote is null then raise exception 'Accès refusé'; end if;
  if v_cote <> p.lieu then raise exception 'Seul le club qui reçoit choisit le terrain'; end if;
  if p.statut not in ('a_valider', 'envoyee', 'contre') then raise exception 'Cette proposition est terminée'; end if;
  v_club := case p.lieu when 'annonceur' then p.club_annonceur else p.club_proposant end;
  if p_terrain is not null and not exists (select 1 from terrains where id = p_terrain and club_id = v_club) then
    raise exception 'Ce terrain n''appartient pas au club';
  end if;
  update propositions set terrain_id = p_terrain, updated_at = now() where id = p_id;
end $$;

-- Accord : le match à domicile reprend le terrain de la proposition, sinon celui du créneau (T2)
create or replace function public.propositions_terrain() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  if new.terrain_id is not null and new.lieu = 'annonceur' and new.match_annonceur is not null and old.match_annonceur is null then
    update matches set terrain_id = new.terrain_id where id = new.match_annonceur and terrain_id is null;
  end if;
  if new.terrain_id is not null and new.lieu = 'proposant' and new.match_proposant is not null and old.match_proposant is null then
    update matches set terrain_id = new.terrain_id where id = new.match_proposant and terrain_id is null;
  end if;
  if new.match_annonceur is not null and old.match_annonceur is null and new.lieu = 'annonceur' and new.annonce_id is not null then
    update matches m set terrain_id = c.terrain_id
      from annonce_creneaux c
     where m.id = new.match_annonceur and m.terrain_id is null and c.annonce_id = new.annonce_id
       and c.terrain_id is not null and c.jour = new.jour
       and new.heure >= c.heure_debut and new.heure < coalesce(c.heure_fin, c.heure_debut + interval '1 hour');
  end if;
  return new;
end $$;
drop trigger propositions_terrain on public.propositions;
create trigger propositions_terrain after update of match_annonceur, match_proposant on public.propositions
  for each row execute function public.propositions_terrain();

revoke execute on function public.propositions_lieu_terrain() from public, anon, authenticated;
revoke execute on function public.proposition_terrain_info(uuid), public.proposition_terrain(uuid, uuid) from public, anon;
grant execute on function public.proposition_terrain_info(uuid), public.proposition_terrain(uuid, uuid) to authenticated;

commit;
