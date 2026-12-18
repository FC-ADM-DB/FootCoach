-- ============================================================================
-- FootLink — Tournoi sur PLUSIEURS JOURS (C8) — 2026-12-18
-- Nécessite C6 (tournois), C3 (notifications) et C7 (inscription par QR code).
-- - Un tournoi a un premier jour (jour) et, s'il dure plusieurs jours, un dernier jour
--   (jour_fin, au plus 6 jours après le premier).
-- - Chaque catégorie (tableau) a SON jour (vide = premier jour du tournoi) : ex. U9 le
--   samedi, U11 le dimanche. Une même catégorie sur les deux jours = deux tableaux
--   (« U9 samedi », « U9 dimanche »), chacun avec ses places : l'équipe choisit le sien.
-- - Dates du tournoi déplacées : les jours des catégories suivent (même décalage) ; une
--   catégorie hors des nouvelles dates revient au premier jour.
-- - Page d'inscription, annonces du réseau, page publique, « mes inscriptions » et
--   e-mails donnent le jour de la catégorie.
-- Les inscriptions ferment toujours au premier jour du tournoi.
-- Testé sur la base de test (supabase/tests/tests-securite.sql).
-- Annulation : 2026-12-18-C8-tournoi-plusieurs-jours-ANNULER.sql
-- ============================================================================
begin;

-- ------------------------------------------------------------------ COLONNES
alter table public.tournois add column if not exists jour_fin date;
alter table public.tournois drop constraint if exists tournois_jour_fin;
alter table public.tournois add constraint tournois_jour_fin
  check (jour_fin is null or (jour_fin >= jour and jour_fin <= jour + 6));
alter table public.tournoi_tableaux add column if not exists jour date;   -- vide = premier jour du tournoi

-- Le jour d'une catégorie doit être dans les dates du tournoi
create or replace function public.guard_tournoi_tableau_jour() returns trigger
  language plpgsql security definer set search_path = public as
$$ declare t tournois;
begin
  if new.jour is null then return new; end if;
  select * into t from tournois where id = new.tournoi_id;
  if new.jour < t.jour or new.jour > coalesce(t.jour_fin, t.jour) then
    raise exception 'Le jour de la catégorie doit être dans les dates du tournoi';
  end if;
  return new;
end $$;
drop trigger if exists tournoi_tableaux_jour on public.tournoi_tableaux;
create trigger tournoi_tableaux_jour before insert or update of jour on public.tournoi_tableaux
  for each row execute function public.guard_tournoi_tableau_jour();

-- Tournoi déplacé : les catégories suivent le même décalage ; hors dates → premier jour
create or replace function public.tournoi_jours_suivre() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  if new.jour is distinct from old.jour or new.jour_fin is distinct from old.jour_fin then
    update tournoi_tableaux set jour = case
        when jour + (new.jour - old.jour) between new.jour and coalesce(new.jour_fin, new.jour) then jour + (new.jour - old.jour)
      end
     where tournoi_id = new.id and jour is not null;
  end if;
  return new;
end $$;
drop trigger if exists tournois_jours_suivre on public.tournois;
create trigger tournois_jours_suivre after update of jour, jour_fin on public.tournois
  for each row execute function public.tournoi_jours_suivre();

-- ------------------------------------------------------------------ E-MAILS : JOUR DE LA CATÉGORIE
create or replace function public.notif_ins_resume(i tournoi_inscriptions) returns text
  language sql stable security definer set search_path = public as
$$ select t.nom || ' — ' || notif_jour(coalesce(tb.jour, t.jour)) || coalesce(', ' || t.lieu, '') || E'\n'
       || 'Catégorie ' || tb.nom || ' : ' || i.nom || E'\nOrganisé par ' || c.nom
   from tournois t join tournoi_tableaux tb on tb.id = i.tableau_id join clubs c on c.id = t.club_id where t.id = i.tournoi_id $$;

-- ------------------------------------------------------------------ PAGE D'INSCRIPTION (C7)
create or replace function public.tournoi_inscription_publique(p_lien text) returns jsonb
  language sql stable security definer set search_path = public as
$$ select jsonb_build_object(
    'nom', t.nom, 'jour', t.jour, 'jour_fin', t.jour_fin, 'lieu', t.lieu, 'infos', t.infos, 'contact', t.contact,
    'date_limite', t.date_limite, 'frais', t.frais, 'frais_par', t.frais_par, 'paiement', t.paiement,
    'max_par_club', t.max_par_club, 'auto', t.inscription_auto,
    'ouvert', t.inscription_qr and t.jour >= current_date and (t.date_limite is null or t.date_limite >= current_date),
    'raison', case when t.jour < current_date then 'passe' when not t.inscription_qr then 'fermees'
                   when t.date_limite is not null and t.date_limite < current_date then 'date' end,
    'club', jsonb_build_object('nom', c.nom, 'logo', c.logo, 'couleur1', c.couleur1, 'couleur2', c.couleur2, 'adresse', c.adresse),
    'tableaux', coalesce((select jsonb_agg(jsonb_build_object(
        'id', tb.id, 'nom', tb.nom, 'jour', coalesce(tb.jour, t.jour), 'format', tb.format, 'niveau', tb.niveau, 'annees', tb.annees,
        'places', tb.places, 'prises', public.tableau_places_prises(tb.id),
        'attente', (select count(*)::int from tournoi_inscriptions i where i.tableau_id = tb.id and i.statut = 'envoyee'))
        order by coalesce(tb.jour, t.jour), tb.ordre, tb.nom) from tournoi_tableaux tb where tb.tournoi_id = t.id), '[]'::jsonb))
   from tournois t join clubs c on c.id = t.club_id
   where t.lien_inscription = p_lien and p_lien is not null $$;

-- ------------------------------------------------------------------ PAGE PUBLIQUE (C6)
create or replace function public.tournoi_public(p_id uuid) returns jsonb
  language sql stable security definer set search_path = public as
$$ select jsonb_build_object(
    'nom', t.nom, 'jour', t.jour, 'jour_fin', t.jour_fin, 'lieu', t.lieu,
    'club', jsonb_build_object('nom', c.nom, 'logo', c.logo, 'couleur1', c.couleur1, 'couleur2', c.couleur2),
    'tableaux', coalesce((select jsonb_agg(jsonb_build_object(
        'id', tb.id, 'nom', tb.nom, 'jour', coalesce(tb.jour, t.jour), 'formule', tb.formule, 'nb_poules', tb.nb_poules,
        'qualifies', tb.qualifies, 'classement', tb.classement, 'terrain1', tb.terrain1,
        'pts_v', tb.pts_v, 'pts_n', tb.pts_n, 'pts_d', tb.pts_d,
        'equipes', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'nom', e.nom, 'poule', e.poule) order by e.poule, e.ordre)
                             from tournoi_equipes e where e.tableau_id = tb.id), '[]'::jsonb),
        'matchs', coalesce((select jsonb_agg(jsonb_build_object(
                     'id', m.id, 'phase', m.phase, 'poule', m.poule, 'tour', m.tour, 'libelle', m.libelle,
                     'equipe_a', m.equipe_a, 'equipe_b', m.equipe_b, 'source_a', m.source_a, 'source_b', m.source_b,
                     'terrain', m.terrain, 'heure', to_char(m.heure, 'HH24:MI'),
                     'score_a', m.score_a, 'score_b', m.score_b, 'statut', m.statut, 'vainqueur', m.vainqueur, 'ordre', m.ordre)
                     order by m.heure, m.terrain, m.ordre)
                   from tournoi_matchs m where m.tableau_id = tb.id), '[]'::jsonb)
      ) order by coalesce(tb.jour, t.jour), tb.ordre, tb.nom) from tournoi_tableaux tb where tb.tournoi_id = t.id), '[]'::jsonb)
  )
  from tournois t join clubs c on c.id = t.club_id
  where t.id = p_id and t.publie $$;

-- ------------------------------------------------------------------ ANNONCES DU RÉSEAU (C6)
-- Nouvelle colonne jour_fin : la fonction est recréée
drop function if exists public.tournois_reseau();
create function public.tournois_reseau()
returns table(id uuid, nom text, jour date, jour_fin date, lieu text, club_id uuid, club_nom text, club_logo text,
              km numeric, invite boolean, date_limite date, frais numeric, frais_par text, paiement text,
              max_par_club int, infos text, contact text, tableaux jsonb)
language sql stable security definer set search_path = public as
$$ select t.id, t.nom, t.jour, t.jour_fin, t.lieu, c.id, c.nom, c.logo,
     (select round(min(public.km_entre(mc.lat, mc.lng, c.lat, c.lng))::numeric, 1) from clubs mc
       where mc.id in (select public.mes_clubs_reseau()) and mc.lat is not null and c.lat is not null),
     exists (select 1 from tournoi_cibles tc where tc.tournoi_id = t.id and tc.club_id in (select public.mes_clubs_reseau())),
     t.date_limite, t.frais, t.frais_par, t.paiement, t.max_par_club, t.infos, t.contact,
     coalesce((select jsonb_agg(jsonb_build_object('id', tb.id, 'nom', tb.nom, 'jour', coalesce(tb.jour, t.jour), 'format', tb.format,
                 'niveau', tb.niveau, 'annees', tb.annees, 'places', tb.places, 'prises', public.tableau_places_prises(tb.id))
                 order by coalesce(tb.jour, t.jour), tb.ordre, tb.nom)
               from tournoi_tableaux tb where tb.tournoi_id = t.id), '[]'::jsonb)
   from tournois t join clubs c on c.id = t.club_id
   where public.tournoi_visible_reseau(t.id)
   order by t.jour $$;

-- ------------------------------------------------------------------ MES INSCRIPTIONS (C7)
-- « jour » = jour de la catégorie (calendrier du club, cartes « Mes inscriptions »)
create or replace function public.mes_inscriptions()
returns table(id uuid, tournoi_id uuid, tournoi_nom text, jour date, tableau_nom text, nom text,
              club_inscrit text, club_organisateur text, statut text, cote text, a_traiter boolean,
              created_at timestamptz, nb_messages int, tableau_id uuid, origine text, club_externe text,
              equipe_externe text, contact_nom text, contact_email text, contact_tel text, message_externe text)
language sql stable security definer set search_path = public as
$$ select i.id, t.id, t.nom, coalesce(tb.jour, t.jour), tb.nom, i.nom, coalesce(ci.nom, i.club_externe), co.nom, i.statut, x.cote,
     case x.cote
       when 'organisateur' then i.statut = 'envoyee'
       when 'inscrit' then i.statut = 'a_valider' and public.is_club_member(i.club_id) end,
     i.created_at, (select count(*)::int from tournoi_messages m where m.inscription_id = i.id),
     i.tableau_id, i.origine, i.club_externe, i.equipe_externe,
     case when x.cote = 'organisateur' then i.contact_nom end, case when x.cote = 'organisateur' then i.contact_email end,
     case when x.cote = 'organisateur' then i.contact_tel end, case when x.cote = 'organisateur' then i.message_externe end
   from tournoi_inscriptions i
   cross join lateral (select public.inscription_cote(i.id) as cote) x
   join tournois t on t.id = i.tournoi_id join tournoi_tableaux tb on tb.id = i.tableau_id
   left join clubs ci on ci.id = i.club_id join clubs co on co.id = t.club_id
   where x.cote is not null
   order by t.jour, i.created_at $$;

-- ------------------------------------------------------------------ DROITS D'EXÉCUTION
revoke execute on function public.guard_tournoi_tableau_jour(), public.tournoi_jours_suivre() from public, anon, authenticated;
revoke execute on function public.tournois_reseau() from public, anon;
grant execute on function public.tournois_reseau() to authenticated;

commit;
