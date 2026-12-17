-- ============================================================================
-- FootLink — Plateforme (P2) : liste de tous les utilisateurs — 2026-12-17
-- Nécessite P1 (exiger_admin_plateforme) et A5 (demandes_acces).
-- Une ligne par compte : identité, inscription, dernière connexion, e-mail confirmé,
-- rôles (club, équipe, parent, admin) et demandes d'accès en attente. Les comptes
-- sans aucun rôle (« sans club ») y apparaissent aussi.
-- Réservé à l'admin plateforme : tout autre appelant est refusé.
-- Aucune donnée de joueur : un parent n'affiche que le NOMBRE d'enfants rattachés.
-- Annulation : 2026-12-17-P2-admin-utilisateurs-ANNULER.sql
-- ============================================================================
begin;

create or replace function public.admin_utilisateurs()
returns table(id uuid, prenom text, nom text, email text, inscrit_le timestamptz,
              derniere_connexion timestamptz, email_confirme boolean, admin boolean,
              compte_test boolean, roles jsonb, nb_enfants int, demandes_en_attente int)
language plpgsql stable security definer set search_path = public as
$$ begin
  perform public.exiger_admin_plateforme();
  return query
  select p.id, p.prenom::text, p.nom::text, p.email::text, u.created_at, u.last_sign_in_at,
         (u.email_confirmed_at is not null),
         exists(select 1 from platform_admins a where a.profile_id = p.id),
         coalesce(p.email ~* '^footlink\.be\+|@(test|demo)\.footcoach$|\.invalid$', false),
         coalesce((select jsonb_agg(r order by r->>'club', r->>'equipe' nulls first, r->>'role') from (
             select jsonb_build_object('role', cm.role, 'club', c.nom, 'club_id', c.id, 'equipe', null) r
               from club_members cm join clubs c on c.id = cm.club_id where cm.profile_id = p.id
             union
             select jsonb_build_object('role', tm.role, 'club', c.nom, 'club_id', c.id, 'equipe', t.nom)
               from team_members tm join teams t on t.id = tm.team_id left join clubs c on c.id = t.club_id
              where tm.profile_id = p.id
             union
             select jsonb_build_object('role', 'parent', 'club', c.nom, 'club_id', c.id, 'equipe', t.nom)
               from parent_enfants pe join players pl on pl.id = pe.player_id join teams t on t.id = pl.team_id
               left join clubs c on c.id = t.club_id
              where pe.profile_id = p.id) x), '[]'::jsonb),
         (select count(*) from parent_enfants pe where pe.profile_id = p.id)::int,
         (select count(*) from demandes_acces d where d.profile_id = p.id and d.statut = 'en_attente')::int
  from profiles p join auth.users u on u.id = p.id
  order by u.created_at desc;
end $$;
revoke execute on function public.admin_utilisateurs() from public, anon;
grant execute on function public.admin_utilisateurs() to authenticated;

commit;
