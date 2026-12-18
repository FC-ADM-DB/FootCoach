-- ============================================================================
-- FootLink — ANNULATION du tournoi sur plusieurs jours (C8)
-- Les jours des catégories et le dernier jour des tournois sont effacés (chaque tournoi
-- redevient d'un seul jour, son premier jour). Fonctions remises dans leur version C7 / C6 / C3.
-- ============================================================================
begin;

drop trigger if exists tournois_jours_suivre on public.tournois;
drop trigger if exists tournoi_tableaux_jour on public.tournoi_tableaux;
drop function if exists public.tournoi_jours_suivre();
drop function if exists public.guard_tournoi_tableau_jour();

-- E-mails (C3)
create or replace function public.notif_ins_resume(i tournoi_inscriptions) returns text
  language sql stable security definer set search_path = public as
$$ select t.nom || ' — ' || notif_jour(t.jour) || coalesce(', ' || t.lieu, '') || E'\n'
       || 'Catégorie ' || tb.nom || ' : ' || i.nom || E'\nOrganisé par ' || c.nom
   from tournois t join tournoi_tableaux tb on tb.id = i.tableau_id join clubs c on c.id = t.club_id where t.id = i.tournoi_id $$;

-- Page d'inscription (C7)
create or replace function public.tournoi_inscription_publique(p_lien text) returns jsonb
  language sql stable security definer set search_path = public as
$$ select jsonb_build_object(
    'nom', t.nom, 'jour', t.jour, 'lieu', t.lieu, 'infos', t.infos, 'contact', t.contact,
    'date_limite', t.date_limite, 'frais', t.frais, 'frais_par', t.frais_par, 'paiement', t.paiement,
    'max_par_club', t.max_par_club, 'auto', t.inscription_auto,
    'ouvert', t.inscription_qr and t.jour >= current_date and (t.date_limite is null or t.date_limite >= current_date),
    'raison', case when t.jour < current_date then 'passe' when not t.inscription_qr then 'fermees'
                   when t.date_limite is not null and t.date_limite < current_date then 'date' end,
    'club', jsonb_build_object('nom', c.nom, 'logo', c.logo, 'couleur1', c.couleur1, 'couleur2', c.couleur2, 'adresse', c.adresse),
    'tableaux', coalesce((select jsonb_agg(jsonb_build_object(
        'id', tb.id, 'nom', tb.nom, 'format', tb.format, 'niveau', tb.niveau, 'annees', tb.annees,
        'places', tb.places, 'prises', public.tableau_places_prises(tb.id),
        'attente', (select count(*)::int from tournoi_inscriptions i where i.tableau_id = tb.id and i.statut = 'envoyee'))
        order by tb.ordre, tb.nom) from tournoi_tableaux tb where tb.tournoi_id = t.id), '[]'::jsonb))
   from tournois t join clubs c on c.id = t.club_id
   where t.lien_inscription = p_lien and p_lien is not null $$;

-- Page publique (C6)
create or replace function public.tournoi_public(p_id uuid) returns jsonb
  language sql stable security definer set search_path = public as
$$ select jsonb_build_object(
    'nom', t.nom, 'jour', t.jour, 'lieu', t.lieu,
    'club', jsonb_build_object('nom', c.nom, 'logo', c.logo, 'couleur1', c.couleur1, 'couleur2', c.couleur2),
    'tableaux', coalesce((select jsonb_agg(jsonb_build_object(
        'id', tb.id, 'nom', tb.nom, 'formule', tb.formule, 'nb_poules', tb.nb_poules,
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
      ) order by tb.ordre, tb.nom) from tournoi_tableaux tb where tb.tournoi_id = t.id), '[]'::jsonb)
  )
  from tournois t join clubs c on c.id = t.club_id
  where t.id = p_id and t.publie $$;

-- Annonces du réseau (C6)
drop function if exists public.tournois_reseau();
create function public.tournois_reseau()
returns table(id uuid, nom text, jour date, lieu text, club_id uuid, club_nom text, club_logo text,
              km numeric, invite boolean, date_limite date, frais numeric, frais_par text, paiement text,
              max_par_club int, infos text, contact text, tableaux jsonb)
language sql stable security definer set search_path = public as
$$ select t.id, t.nom, t.jour, t.lieu, c.id, c.nom, c.logo,
     (select round(min(public.km_entre(mc.lat, mc.lng, c.lat, c.lng))::numeric, 1) from clubs mc
       where mc.id in (select public.mes_clubs_reseau()) and mc.lat is not null and c.lat is not null),
     exists (select 1 from tournoi_cibles tc where tc.tournoi_id = t.id and tc.club_id in (select public.mes_clubs_reseau())),
     t.date_limite, t.frais, t.frais_par, t.paiement, t.max_par_club, t.infos, t.contact,
     coalesce((select jsonb_agg(jsonb_build_object('id', tb.id, 'nom', tb.nom, 'format', tb.format, 'niveau', tb.niveau,
                 'annees', tb.annees, 'places', tb.places, 'prises', public.tableau_places_prises(tb.id)) order by tb.ordre, tb.nom)
               from tournoi_tableaux tb where tb.tournoi_id = t.id), '[]'::jsonb)
   from tournois t join clubs c on c.id = t.club_id
   where public.tournoi_visible_reseau(t.id)
   order by t.jour $$;
revoke execute on function public.tournois_reseau() from public, anon;
grant execute on function public.tournois_reseau() to authenticated;

-- Mes inscriptions (C7)
create or replace function public.mes_inscriptions()
returns table(id uuid, tournoi_id uuid, tournoi_nom text, jour date, tableau_nom text, nom text,
              club_inscrit text, club_organisateur text, statut text, cote text, a_traiter boolean,
              created_at timestamptz, nb_messages int, tableau_id uuid, origine text, club_externe text,
              equipe_externe text, contact_nom text, contact_email text, contact_tel text, message_externe text)
language sql stable security definer set search_path = public as
$$ select i.id, t.id, t.nom, t.jour, tb.nom, i.nom, coalesce(ci.nom, i.club_externe), co.nom, i.statut, x.cote,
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

alter table public.tournoi_tableaux drop column if exists jour;
alter table public.tournois drop constraint if exists tournois_jour_fin;
alter table public.tournois drop column if exists jour_fin;

commit;
