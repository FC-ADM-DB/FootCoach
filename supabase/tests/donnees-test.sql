-- ============================================================================
-- FootCoach — DONNÉES FICTIVES pour la base de TEST (projet FootLink)
-- Verrou : refuse de s'exécuter si la base contient une équipe qui ne commence
-- pas par « TEST » (donc jamais sur la production). Rejouable (efface puis recrée).
-- Comptes : mot de passe « test-footcoach » (inutilisé par les tests SQL).
-- ============================================================================
do $$ begin
  -- Base de production = de vrais comptes (ni @test ni @demo.footcoach) : on refuse.
  if exists (select 1 from auth.users where email not like '%@test.footcoach' and email not like '%@demo.footcoach') then
    raise exception 'STOP : cette base contient de vraies équipes, ce n''est pas la base de test.';
  end if;
end $$;

-- Les tests partent d'un état connu : la démo « région » est effacée (la relancer
-- ensuite avec supabase/tests/donnees-demo-region.sql).
do $d$ begin
  if to_regclass('public.clubs') is not null then
    delete from public.teams where club_id in (select id from public.clubs where slug like 'demo-%');
    delete from public.clubs where slug like 'demo-%';
  end if;
end $d$;
delete from auth.users where email like '%@demo.footcoach';

-- Nettoyage des données de test précédentes (cascade vers profils, membres, joueurs…)
-- Les clubs d'abord (le garde-fou « dernier CQ » bloquerait la suppression des comptes).
do $$ begin
  if to_regclass('public.clubs') is not null then
    execute $d$delete from public.clubs where nom like 'TEST %' or matricule = '4308'$d$;
  end if;
end $$;
delete from public.teams where nom like 'TEST %';
delete from auth.users where email like '%@test.footcoach';
delete from public.seasons where label like 'TEST %';

insert into public.seasons (id, label, debut, fin)
values ('20000000-0000-4000-a000-000000000001', 'TEST 2026-2027', '2026-07-01', '2027-06-30');

-- Comptes (le trigger handle_new_user crée les profils)
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email,
       extensions.crypt('test-footcoach', extensions.gen_salt('bf')), now(),
       jsonb_build_object('prenom', u.prenom, 'nom', u.nom), '{"provider":"email","providers":["email"]}'::jsonb, now(), now()
from (values
  ('00000000-0000-4000-a000-000000000001', 'coach.a@test.footcoach',  'Alice',  'CoachA'),
  ('00000000-0000-4000-a000-000000000002', 'membre.a@test.footcoach', 'Bruno',  'MembreA'),
  ('00000000-0000-4000-a000-000000000003', 'coach.b@test.footcoach',  'Chloé',  'CoachB'),
  ('00000000-0000-4000-a000-000000000004', 'externe@test.footcoach',  'Damien', 'Externe'),
  ('00000000-0000-4000-a000-000000000005', 'admin@test.footcoach',    'Eric',   'AdminPlateforme'),
  ('00000000-0000-4000-a000-000000000006', 'coord.a@test.footcoach',  'Fanny',  'CoordA'),
  ('00000000-0000-4000-a000-000000000007', 'parent.a@test.footcoach', 'Gaëlle', 'ParentA'),
  ('00000000-0000-4000-a000-000000000008', 'cq.c@test.footcoach',     'Hugo',   'CqC')
) as u(id, email, prenom, nom);

-- Comptes créés en SQL : champs « jeton » vides (et non NULL) + identité email,
-- sinon la connexion répond « Database error querying schema ».
update auth.users set
  confirmation_token = coalesce(confirmation_token, ''), recovery_token = coalesce(recovery_token, ''),
  email_change_token_new = coalesce(email_change_token_new, ''), email_change = coalesce(email_change, ''),
  email_change_token_current = coalesce(email_change_token_current, ''), phone_change = coalesce(phone_change, ''),
  phone_change_token = coalesce(phone_change_token, ''), reauthentication_token = coalesce(reauthentication_token, '')
where email like '%@demo.footcoach' or email like '%@test.footcoach';
insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users u
where (u.email like '%@demo.footcoach' or u.email like '%@test.footcoach')
  and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email');

-- Équipes : A (club A) et B (club B)
insert into public.teams (id, nom, categorie, format, saison_id, created_by) values
  ('10000000-0000-4000-a000-0000000000a1', 'TEST U10 Club A', 'U10', '8v8', '20000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000001'),
  ('10000000-0000-4000-a000-0000000000b1', 'TEST U9 Club B',  'U9',  '5v5', '20000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000003'),
  -- équipe « historique » sans club, comme en production avant A2 (admin = l'admin plateforme)
  ('10000000-0000-4000-a000-0000000000c1', 'TEST U8 Historique', 'U8', '5v5', '20000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000005'),
  ('10000000-0000-4000-a000-0000000000d1', 'TEST U10 Club C', 'U10', '8v8', '20000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000008');

insert into public.team_members (team_id, profile_id, role) values
  ('10000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-000000000001', 'admin'),
  ('10000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-000000000002', 'member'),
  ('10000000-0000-4000-a000-0000000000b1', '00000000-0000-4000-a000-000000000003', 'admin'),
  ('10000000-0000-4000-a000-0000000000c1', '00000000-0000-4000-a000-000000000005', 'admin'),
  ('10000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-000000000007', 'parent'),
  ('10000000-0000-4000-a000-0000000000d1', '00000000-0000-4000-a000-000000000008', 'admin');

insert into public.players (id, team_id, prenom, nom, date_naissance) values
  ('30000000-0000-4000-a000-0000000000a1', '10000000-0000-4000-a000-0000000000a1', 'Léo', 'Alpha', '2016-03-14'),
  ('30000000-0000-4000-a000-0000000000b1', '10000000-0000-4000-a000-0000000000b1', 'Tom', 'Bravo', '2017-09-02'),
  ('30000000-0000-4000-a000-0000000000a2', '10000000-0000-4000-a000-0000000000a1', 'Zoé', 'Charlie', '2016-05-20');

-- Match A : 3 buts — Léo (ancien but, sans pid, PAS d'autorisation), Zoé (pid,
-- autorisée), et un but adverse. Seul « Zoé C. » doit apparaître publiquement.
insert into public.matches (id, team_id, date, adversaire, lieu, statut, score_nous, score_eux, timeline_json) values
  ('40000000-0000-4000-a000-0000000000a1', '10000000-0000-4000-a000-0000000000a1', now(), 'Adversaire A', 'domicile', 'termine', 2, 1,
   '{"halfDuration":30,"goals":[{"t":300,"half":1,"adv":false,"scorer":"Léo Alpha"},{"t":600,"half":1,"adv":false,"scorer":"Zoé Charlie","pid":"30000000-0000-4000-a000-0000000000a2"},{"t":900,"half":2,"adv":true,"scorer":"Adversaire A"}]}'),
  ('40000000-0000-4000-a000-0000000000b1', '10000000-0000-4000-a000-0000000000b1', now(), 'Adversaire B', 'exterieur', 'prevu', null, null, null);

-- Autorisation de publication du prénom : seulement Zoé (si la colonne existe déjà)
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='players' and column_name='publication_ok') then
    execute $u$update public.players set publication_ok = true where id = '30000000-0000-4000-a000-0000000000a2'$u$;
  end if;
end $$;

insert into public.convocations (match_id, player_id, statut) values
  ('40000000-0000-4000-a000-0000000000a1', '30000000-0000-4000-a000-0000000000a1', 'present'),
  ('40000000-0000-4000-a000-0000000000b1', '30000000-0000-4000-a000-0000000000b1', 'present');

-- Équipe A publiée sur la page des scores (si la colonne existe déjà), B non publiée
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='teams' and column_name='scores_publics') then
    execute $u$update public.teams set scores_publics = true where id = '10000000-0000-4000-a000-0000000000a1'$u$;
  end if;
end $$;

-- Phase A1 (si déjà en place) : Club A (CQ = coach A, coordinateur = Fanny),
-- Club B (CQ = coach B), équipes rattachées, admin plateforme = Eric.
do $$ begin
  if to_regclass('public.clubs') is not null then
    execute $c$
      insert into public.platform_admins (profile_id) values ('00000000-0000-4000-a000-000000000005');
      insert into public.clubs (id, nom, slug, cree_par) values
        ('50000000-0000-4000-a000-0000000000a1', 'TEST Club A', 'test-club-a', '00000000-0000-4000-a000-000000000001'),
        ('50000000-0000-4000-a000-0000000000b1', 'TEST Club B', 'test-club-b', '00000000-0000-4000-a000-000000000003');
      insert into public.club_members (club_id, profile_id, role) values
        ('50000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-000000000001', 'cq'),
        ('50000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-000000000006', 'coordinateur'),
        ('50000000-0000-4000-a000-0000000000b1', '00000000-0000-4000-a000-000000000003', 'cq');
      update public.teams set club_id = '50000000-0000-4000-a000-0000000000a1' where id = '10000000-0000-4000-a000-0000000000a1';
      update public.teams set club_id = '50000000-0000-4000-a000-0000000000b1' where id = '10000000-0000-4000-a000-0000000000b1';
      update public.clubs set verifie = true, lat = 50.6326, lng = 5.5797,
        province_id = (select id from public.provinces where nom = 'Liège') where id = '50000000-0000-4000-a000-0000000000a1';
      update public.clubs set verifie = true, lat = 50.4669, lng = 4.8675,
        province_id = (select id from public.provinces where nom = 'Namur') where id = '50000000-0000-4000-a000-0000000000b1';
      insert into public.clubs (id, nom, slug, cree_par, lat, lng) values
        ('50000000-0000-4000-a000-0000000000c1', 'TEST Club C', 'test-club-c', '00000000-0000-4000-a000-000000000008', 50.6, 5.5);
      insert into public.club_members (club_id, profile_id, role) values
        ('50000000-0000-4000-a000-0000000000c1', '00000000-0000-4000-a000-000000000008', 'cq');
      update public.teams set club_id = '50000000-0000-4000-a000-0000000000c1' where id = '10000000-0000-4000-a000-0000000000d1';
    $c$;
  end if;
end $$;

-- Phase C1 (si déjà en place) : annonces de l'équipe A (club A, Liège)
--  AN1 Belgique (publiée) · AN2 province (publiée) · AN3 80 km (publiée) · AN4 30 km (publiée)
--  AN5 à valider (préparée par le délégué A) · AN6 équipes choisies = équipe B (publiée)
do $$ begin
  if to_regclass('public.annonces') is not null then
    execute $c$
      insert into public.annonces (id, team_id, type, zone, distance_km, categories, statut, cree_par) values
        ('60000000-0000-4000-a000-000000000001', '10000000-0000-4000-a000-0000000000a1', 'amical', 'belgique', null, '{U10}', 'publiee', '00000000-0000-4000-a000-000000000001'),
        ('60000000-0000-4000-a000-000000000002', '10000000-0000-4000-a000-0000000000a1', 'amical', 'province', null, '{U10}', 'publiee', '00000000-0000-4000-a000-000000000001'),
        ('60000000-0000-4000-a000-000000000003', '10000000-0000-4000-a000-0000000000a1', 'amical', 'distance', 80,   '{U10}', 'publiee', '00000000-0000-4000-a000-000000000001'),
        ('60000000-0000-4000-a000-000000000004', '10000000-0000-4000-a000-0000000000a1', 'amical', 'distance', 30,   '{U10}', 'publiee', '00000000-0000-4000-a000-000000000001'),
        ('60000000-0000-4000-a000-000000000005', '10000000-0000-4000-a000-0000000000a1', 'tournoi', 'belgique', null, '{U10}', 'a_valider', '00000000-0000-4000-a000-000000000002'),
        ('60000000-0000-4000-a000-000000000006', '10000000-0000-4000-a000-0000000000a1', 'amical', 'equipes', null, '{U10}', 'publiee', '00000000-0000-4000-a000-000000000001');
      insert into public.annonce_cibles (annonce_id, team_id) values
        ('60000000-0000-4000-a000-000000000006', '10000000-0000-4000-a000-0000000000b1');
      insert into public.annonce_creneaux (annonce_id, jour, heure_debut, heure_fin) values
        ('60000000-0000-4000-a000-000000000001', current_date + 7, '10:00', '12:00');
    $c$;
  end if;
end $$;

-- Accès parents (A3, si en place) : match A2 à venir pour l'équipe A ; Parent A
-- rattachée à Léo ; une invitation valable (Zoé) et une expirée (Léo).
do $a3$ begin
  if to_regclass('public.parent_enfants') is not null then
    execute $c$
      insert into public.matches (id, team_id, date, adversaire, lieu, statut) values
        ('40000000-0000-4000-a000-0000000000a2', '10000000-0000-4000-a000-0000000000a1', now() + interval '3 days', 'Adversaire A2', 'domicile', 'prevu');
      insert into public.parent_enfants (player_id, profile_id) values
        ('30000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-000000000007');
      insert into public.invitations_parent (token, player_id, cree_par) values
        ('test-invitation-zoe', '30000000-0000-4000-a000-0000000000a2', '00000000-0000-4000-a000-000000000001');
      insert into public.invitations_parent (token, player_id, cree_par, expire_le) values
        ('test-invitation-expiree', '30000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-000000000001', now() - interval '1 day');
    $c$;
  end if;
end $a3$;
-- Messagerie (A4, si en place) : un message dans le groupe de l'équipe A, un dans la
-- discussion de Léo, un dans celle de Zoé.
do $a4$ begin
  if to_regclass('public.messages') is not null then
    execute $c$
      insert into public.messages (id, team_id, player_id, texte) values
        ('80000000-0000-4000-a000-000000000001', '10000000-0000-4000-a000-0000000000a1', null, 'RDV 9h15 au terrain'),
        ('80000000-0000-4000-a000-000000000002', '10000000-0000-4000-a000-0000000000a1', '30000000-0000-4000-a000-0000000000a1', 'Léo a oublié sa gourde'),
        ('80000000-0000-4000-a000-000000000003', '10000000-0000-4000-a000-0000000000a1', '30000000-0000-4000-a000-0000000000a2', 'Message pour les parents de Zoé');
    $c$;
  end if;
end $a4$;
-- Propositions (C2, si en place) : P1 envoyée par l'équipe B sur AN1 (avec une
-- suggestion « accepter » du délégué A en attente), P2 préparée « à valider » sur AN2.
do $c2$ begin
  if to_regclass('public.propositions') is not null then
    execute $c$
      insert into public.propositions (id, annonce_id, equipe_annonceur, club_annonceur, equipe_proposante, club_proposant, statut, jour, heure, lieu) values
        ('90000000-0000-4000-a000-000000000001', '60000000-0000-4000-a000-000000000001', '10000000-0000-4000-a000-0000000000a1', '50000000-0000-4000-a000-0000000000a1',
         '10000000-0000-4000-a000-0000000000b1', '50000000-0000-4000-a000-0000000000b1', 'envoyee', current_date + 10, '10:00', 'annonceur'),
        ('90000000-0000-4000-a000-000000000002', '60000000-0000-4000-a000-000000000002', '10000000-0000-4000-a000-0000000000a1', '50000000-0000-4000-a000-0000000000a1',
         '10000000-0000-4000-a000-0000000000b1', '50000000-0000-4000-a000-0000000000b1', 'a_valider', current_date + 12, '14:00', 'proposant');
      insert into public.proposition_tours (proposition_id, cote, action, jour, heure, lieu, en_attente, auteur) values
        ('90000000-0000-4000-a000-000000000001', 'proposant', 'proposition', current_date + 10, '10:00', 'annonceur', false, '00000000-0000-4000-a000-000000000003'),
        ('90000000-0000-4000-a000-000000000001', 'annonceur', 'accepter', null, null, null, true, '00000000-0000-4000-a000-000000000002'),
        ('90000000-0000-4000-a000-000000000002', 'proposant', 'proposition', current_date + 12, '14:00', 'proposant', false, '00000000-0000-4000-a000-000000000003');
    $c$;
  end if;
end $c2$;
-- Tableau tactique (si la table existe) : TB1 pour l'équipe A, match A, avant le match
do $tb$ begin
  if to_regclass('public.tableaux') is not null then
    execute $c$insert into public.tableaux (id, team_id, match_id, phase, etat, cree_par) values
      ('70000000-0000-4000-a000-000000000001', '10000000-0000-4000-a000-0000000000a1', '40000000-0000-4000-a000-0000000000a1',
       'avant', '{"v":1,"etapes":[{"pions":[{"id":"n1","camp":"nous","x":50,"y":88,"num":1,"joueur":"30000000-0000-4000-a000-0000000000a1"}]}]}',
       '00000000-0000-4000-a000-000000000001')$c$;
  end if;
end $tb$;

-- Tournois (C6, si en place) : TO1 publié, inscriptions ouvertes (club A, validation des
-- scores) ; TO2 brouillon. Tableaux de TO1 : U10 (4 places : notre équipe A, « Visiteurs FC »,
-- l'équipe D du club C inscrite et acceptée), U9 (inscription « à valider » du club B),
-- U11 (complet : 2 places, 2 équipes), U12 (ouvert). Inscription I1 du club B « envoyée » sur U10.
do $c6$ begin
  if to_regclass('public.tournois') is not null then
    execute $c$
      update public.clubs set verifie = true where id = '50000000-0000-4000-a000-0000000000b1';
      insert into public.tournois (id, club_id, nom, jour, publie, inscriptions, validation_scores, max_par_club, cree_par) values
        ('a0000000-0000-4000-a000-000000000001', '50000000-0000-4000-a000-0000000000a1', 'TEST Tournoi publié', current_date + 30, true, true, true, 1, '00000000-0000-4000-a000-000000000001'),
        ('a0000000-0000-4000-a000-000000000002', '50000000-0000-4000-a000-0000000000a1', 'TEST Tournoi brouillon', current_date + 40, false, false, false, null, '00000000-0000-4000-a000-000000000001');
      insert into public.tournoi_tableaux (id, tournoi_id, nom, format, places) values
        ('a1000000-0000-4000-a000-000000000001', 'a0000000-0000-4000-a000-000000000001', 'U10', '8v8', 4),
        ('a1000000-0000-4000-a000-000000000002', 'a0000000-0000-4000-a000-000000000001', 'U9', '5v5', null),
        ('a1000000-0000-4000-a000-000000000003', 'a0000000-0000-4000-a000-000000000001', 'U11', '8v8', 2),
        ('a1000000-0000-4000-a000-000000000004', 'a0000000-0000-4000-a000-000000000001', 'U12', '8v8', null);
      insert into public.tournoi_inscriptions (id, tournoi_id, tableau_id, club_id, team_id, nom, statut, cree_par) values
        ('a4000000-0000-4000-a000-000000000001', 'a0000000-0000-4000-a000-000000000001', 'a1000000-0000-4000-a000-000000000001', '50000000-0000-4000-a000-0000000000b1', '10000000-0000-4000-a000-0000000000b1', 'TEST Club B U9', 'envoyee', '00000000-0000-4000-a000-000000000003'),
        ('a4000000-0000-4000-a000-000000000002', 'a0000000-0000-4000-a000-000000000001', 'a1000000-0000-4000-a000-000000000002', '50000000-0000-4000-a000-0000000000b1', '10000000-0000-4000-a000-0000000000b1', 'TEST Club B U9', 'a_valider', '00000000-0000-4000-a000-000000000003'),
        ('a4000000-0000-4000-a000-000000000003', 'a0000000-0000-4000-a000-000000000001', 'a1000000-0000-4000-a000-000000000001', '50000000-0000-4000-a000-0000000000c1', '10000000-0000-4000-a000-0000000000d1', 'TEST Club C', 'acceptee', '00000000-0000-4000-a000-000000000008');
      insert into public.tournoi_equipes (id, tableau_id, nom, team_id, inscription_id, poule) values
        ('a2000000-0000-4000-a000-000000000001', 'a1000000-0000-4000-a000-000000000001', 'TEST U10 Club A', '10000000-0000-4000-a000-0000000000a1', null, 'A'),
        ('a2000000-0000-4000-a000-000000000002', 'a1000000-0000-4000-a000-000000000001', 'Visiteurs FC', null, null, 'A'),
        ('a2000000-0000-4000-a000-000000000003', 'a1000000-0000-4000-a000-000000000001', 'TEST Club C', '10000000-0000-4000-a000-0000000000d1', 'a4000000-0000-4000-a000-000000000003', 'A'),
        ('a2000000-0000-4000-a000-000000000004', 'a1000000-0000-4000-a000-000000000003', 'Équipe 1', null, null, 'A'),
        ('a2000000-0000-4000-a000-000000000005', 'a1000000-0000-4000-a000-000000000003', 'Équipe 2', null, null, 'A');
      insert into public.tournoi_matchs (id, tableau_id, poule, equipe_a, equipe_b, terrain, heure) values
        ('a3000000-0000-4000-a000-000000000001', 'a1000000-0000-4000-a000-000000000001', 'A',
         'a2000000-0000-4000-a000-000000000001', 'a2000000-0000-4000-a000-000000000002', 1, '09:00'),
        ('a3000000-0000-4000-a000-000000000002', 'a1000000-0000-4000-a000-000000000001', 'A',
         'a2000000-0000-4000-a000-000000000001', 'a2000000-0000-4000-a000-000000000003', 1, '09:15');
    $c$;
  end if;
end $c6$;

-- Inscription par QR code (C7, si en place) : lien ouvert sur le tournoi publié, fermé sur le brouillon
do $c7$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tournois' and column_name = 'lien_inscription') then
    execute $c$
      update public.tournois set lien_inscription = 'testqr-ouvert', inscription_qr = true where id = 'a0000000-0000-4000-a000-000000000001';
      update public.tournois set lien_inscription = 'testqr-ferme', inscription_qr = false where id = 'a0000000-0000-4000-a000-000000000002';
    $c$;
  end if;
end $c7$;

-- Notifications (C3, si en place) : une pour Parent A, une pour Coach A ; Coach B a coupé les e-mails
do $c3$ begin
  if to_regclass('public.notifications') is not null then
    execute $c$
      insert into public.notifications (profile_id, type, titre, texte, statut) values
        ('00000000-0000-4000-a000-000000000007', 'test', 'Test parent', 'Texte', 'envoye'),
        ('00000000-0000-4000-a000-000000000001', 'test', 'Test coach', 'Texte', 'envoye');
    $c$;
  end if;
end $c3$;
-- Demandes d'accès (A5, si en place) : Externe demande D1 coordinateur du club A,
-- D2 entraîneur de l'équipe A, D3 parent de « Léo » dans l'équipe A.
do $a5$ begin
  if to_regclass('public.demandes_acces') is not null then
    execute $c$
      insert into public.demandes_acces (id, profile_id, club_id, team_id, role, enfant) values
        ('b0000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000004', '50000000-0000-4000-a000-0000000000a1', null, 'coordinateur', null),
        ('b0000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000004', '50000000-0000-4000-a000-0000000000a1', '10000000-0000-4000-a000-0000000000a1', 'entraineur', null),
        ('b0000000-0000-4000-a000-000000000003', '00000000-0000-4000-a000-000000000004', '50000000-0000-4000-a000-0000000000a1', '10000000-0000-4000-a000-0000000000a1', 'parent', 'Léo Alpha');
    $c$;
  end if;
end $a5$;
-- Clubs sans compte (C5, si en place) : IM1 proposition envoyée (lien « test-im-envoyee »),
-- IM2 contre-proposition reçue (« test-im-contre »), IC1 invitation à rejoindre (« test-ic »).
do $c5$ begin
  if to_regclass('public.invitations_match') is not null then
    execute $c$
      insert into public.invitations_match (id, token, team_id, club_id, club_externe, equipe_externe, contact_nom, contact_email, jour, heure, lieu, statut, envoye_le) values
        ('c0000000-0000-4000-a000-000000000001', 'test-im-envoyee', '10000000-0000-4000-a000-0000000000a1', '50000000-0000-4000-a000-0000000000a1',
         'FC Extérieur', 'U10', 'Paul', 'paul@exemple.invalid', current_date + 14, '10:00', 'nous', 'envoyee', now() - interval '2 days'),
        ('c0000000-0000-4000-a000-000000000002', 'test-im-contre', '10000000-0000-4000-a000-0000000000a1', '50000000-0000-4000-a000-0000000000a1',
         'SC Ailleurs', null, null, 'sc@exemple.invalid', current_date + 15, '11:00', 'eux', 'contre', now() - interval '2 days');
      update public.invitations_match set reponse_jour = current_date + 16, reponse_heure = '14:00', reponse_lieu = 'eux'
        where id = 'c0000000-0000-4000-a000-000000000002';
      insert into public.invitations_club (id, token, club_id, email, club_nom, created_at) values
        ('c1000000-0000-4000-a000-000000000001', 'test-ic', '50000000-0000-4000-a000-0000000000a1', 'invite@exemple.invalid', 'Club Invité', now() - interval '2 days');
      -- Annonce AN1 partagée (lien public « test-annonce »)
      update public.annonces set lien_public = 'test-annonce' where id = '60000000-0000-4000-a000-000000000001';
    $c$;
  end if;
end $c5$;
insert into public.player_notes (player_id, auteur_id, note) values
  ('30000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-000000000001', 'Note de test (club A)');

select (select count(*) from public.profiles where email like '%@test.footcoach') as profils,
       (select count(*) from public.teams where nom like 'TEST %') as equipes,
       (select count(*) from public.players) as joueurs;
