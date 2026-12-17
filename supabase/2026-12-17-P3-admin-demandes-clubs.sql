-- ============================================================================
-- FootLink — Plateforme (P3) : demandes d'accès et décisions sur les clubs — 2026-12-17
-- Nécessite P1, A5 (+ R1) et C3.
-- 1. admin_demandes()        : toutes les demandes d'accès, tous clubs confondus.
-- 2. admin_demande_traiter() : l'admin accepte (coordinateur, entraîneur, délégué)
--    ou refuse (tout rôle) une demande. Une demande de PARENT ne peut être acceptée
--    que par le club, qui relie l'enfant dans son effectif : l'admin ne voit aucune
--    donnée de joueur. Le demandeur est prévenu par l'e-mail existant (A5b).
-- 3. E-mail « club vérifié » au CQ et au créateur quand un club passe vérifié.
-- 4. admin_refuser_club()    : refuse la création d'un club non vérifié et sans
--    équipe, avec un motif envoyé par e-mail au créateur, puis supprime le club.
-- Réservé à l'admin plateforme : tout autre appelant est refusé.
-- Annulation : 2026-12-17-P3-admin-demandes-clubs-ANNULER.sql
-- ============================================================================
begin;

-- 1. Liste des demandes (sans le prénom d'enfant écrit par le parent)
create or replace function public.admin_demandes()
returns table(id uuid, statut text, role text, club_id uuid, club_nom text, club_verifie boolean,
              team_nom text, demandeur text, demandeur_email text, message text, motif text,
              created_at timestamptz, traite_le timestamptz, traite_par text)
language plpgsql stable security definer set search_path = public as
$$ begin
  perform public.exiger_admin_plateforme();
  return query
  select d.id, d.statut, d.role, d.club_id, c.nom::text, c.verifie, t.nom::text,
         trim(p.prenom || ' ' || p.nom), p.email::text, d.message, d.motif, d.created_at, d.traite_le,
         (select trim(v.prenom || ' ' || v.nom) from profiles v where v.id = d.traite_par)
  from demandes_acces d join clubs c on c.id = d.club_id left join teams t on t.id = d.team_id
  join profiles p on p.id = d.profile_id
  order by (d.statut = 'en_attente') desc, d.created_at desc;
end $$;

-- 2. Décision de l'admin
create or replace function public.admin_demande_traiter(p_id uuid, p_action text, p_motif text default null)
returns text language plpgsql security definer set search_path = public as
$$ declare x demandes_acces;
begin
  perform public.exiger_admin_plateforme();
  select * into x from demandes_acces where id = p_id for update;
  if x.id is null or x.statut <> 'en_attente' then raise exception 'Demande introuvable ou déjà traitée'; end if;
  if p_action = 'refuser' then
    update demandes_acces set statut = 'refusee', motif = nullif(trim(p_motif), ''), traite_par = auth.uid(), traite_le = now()
     where id = p_id;
    return 'refusee';
  elsif p_action <> 'accepter' then
    raise exception 'Action inconnue';
  end if;
  if x.role = 'coordinateur' then
    insert into club_members (club_id, profile_id, role) values (x.club_id, x.profile_id, 'coordinateur')
      on conflict do nothing;
  elsif x.role in ('entraineur', 'delegue') then
    insert into team_members (team_id, profile_id, role) values (x.team_id, x.profile_id, x.role)
      on conflict (team_id, profile_id) do update set role = excluded.role;
  else
    raise exception 'Une demande de parent est acceptée par le club, qui relie l''enfant dans son effectif';
  end if;
  update demandes_acces set statut = 'acceptee', traite_par = auth.uid(), traite_le = now() where id = p_id;
  return 'acceptee';
end $$;

-- 3. E-mail quand un club devient vérifié
create or replace function public.notif_club_verifie() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  if new.verifie and not coalesce(old.verifie, false) then
    perform notif_ajouter(array(select notif_club_staff(new.id) union select new.cree_par where new.cree_par is not null),
      'club_verifie', 'Ton club est vérifié : ' || new.nom,
      new.nom || E' est maintenant vérifié sur FootLink.\n\n'
        || E'Il est visible des autres clubs : tu peux publier des annonces, proposer des matchs et organiser des tournois.\n\n'
        || 'Commence par « Trouver un match » dans FootLink.');
  end if;
  return new;
end $$;
drop trigger if exists clubs_notif_verifie on public.clubs;
create trigger clubs_notif_verifie after update of verifie on public.clubs
  for each row execute function public.notif_club_verifie();

-- 4. Refuser la création d'un club
create or replace function public.admin_refuser_club(p_club uuid, p_motif text default null)
returns text language plpgsql security definer set search_path = public as
$$ declare c clubs;
begin
  perform public.exiger_admin_plateforme();
  select * into c from clubs where id = p_club for update;
  if c.id is null then raise exception 'Club introuvable'; end if;
  if c.verifie then raise exception 'Ce club est vérifié : retire d''abord la vérification'; end if;
  if exists (select 1 from teams where club_id = p_club) then
    raise exception 'Ce club a déjà des équipes : contacte son CQ avant de le refuser';
  end if;
  perform notif_ajouter(array(select notif_club_staff(c.id) union select c.cree_par where c.cree_par is not null),
    'club_refuse', 'Création du club refusée : ' || c.nom,
    E'La création du club « ' || c.nom || E' » sur FootLink n''a pas été acceptée.'
      || coalesce(E'\n\nMotif : ' || nullif(trim(p_motif), ''), '')
      || E'\n\nTon compte reste actif : tu peux demander l''accès à un club existant, ou écrire à contact@footlink.be pour en parler.');
  delete from clubs where id = p_club;
  return 'refuse';
end $$;

revoke execute on function public.admin_demandes(), public.admin_demande_traiter(uuid, text, text),
  public.admin_refuser_club(uuid, text) from public, anon;
grant execute on function public.admin_demandes(), public.admin_demande_traiter(uuid, text, text),
  public.admin_refuser_club(uuid, text) to authenticated;
revoke execute on function public.notif_club_verifie() from public, anon, authenticated;

commit;
