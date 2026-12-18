-- ============================================================================
-- FootLink — Inscription aux tournois par QR CODE (C7) — 2026-12-18
-- Nécessite C6 (tournois), C3 (notifications) et C5 (e-mails externes).
-- Une équipe SANS compte FootLink s'inscrit à un tournoi en scannant un QR code
-- (invitation imprimée ou partagée) : page inscription.html?l=<lien secret>.
-- - L'organisateur (CQ / coordinateur) active le lien et choisit le mode, modifiable à
--   tout moment : « validation par l'organisateur » (par défaut) ou « acceptation
--   automatique ». Changer de mode ne touche pas aux inscriptions existantes.
-- - Places : une catégorie pleine (équipes acceptées) n'accepte plus d'inscription ;
--   en mode validation, des demandes en attente au-delà des places = liste d'attente.
-- - Mêmes règles que les inscriptions du réseau : date limite, max par club (comparé
--   au nom du club saisi), un désistement libère la place.
-- - L'organisateur garde la main : accepter, refuser, retirer, MODIFIER (nom, contact,
--   catégorie) une inscription par QR code.
-- - E-mails : l'organisateur à chaque inscription ; l'équipe inscrite (adresse saisie)
--   à la réception, à l'acceptation, au refus et au retrait.
-- - Nouveau lien : l'ancien QR code ne fonctionne plus (invitation diffusée par erreur).
-- Garde-fous : 60 inscriptions par QR et par tournoi et par jour ; 10 par adresse e-mail
-- et par tournoi. Les coordonnées ne sont visibles que par l'organisateur.
-- Testé sur la base de test (supabase/tests/tests-securite.sql).
-- Annulation : 2026-12-18-C7-inscription-qr-ANNULER.sql
-- ============================================================================
begin;

-- ------------------------------------------------------------------ COLONNES
alter table public.tournois add column if not exists lien_inscription text unique;
alter table public.tournois add column if not exists inscription_qr boolean not null default false;   -- lien / QR actif
alter table public.tournois add column if not exists inscription_auto boolean not null default false; -- acceptation automatique

-- Une inscription par QR code n'a pas de club FootLink : nom du club et contact saisis
alter table public.tournoi_inscriptions alter column club_id drop not null;
alter table public.tournoi_inscriptions add column if not exists origine text not null default 'app' check (origine in ('app', 'qr'));
alter table public.tournoi_inscriptions add column if not exists club_externe text check (char_length(club_externe) <= 80);
alter table public.tournoi_inscriptions add column if not exists equipe_externe text check (char_length(equipe_externe) <= 40);
alter table public.tournoi_inscriptions add column if not exists contact_nom text check (char_length(contact_nom) <= 100);
alter table public.tournoi_inscriptions add column if not exists contact_email text check (char_length(contact_email) <= 200);
alter table public.tournoi_inscriptions add column if not exists contact_tel text check (char_length(contact_tel) <= 30);
alter table public.tournoi_inscriptions add column if not exists message_externe text check (char_length(message_externe) <= 1000);
alter table public.tournoi_inscriptions drop constraint if exists tournoi_inscriptions_qui;
alter table public.tournoi_inscriptions add constraint tournoi_inscriptions_qui
  check (club_id is not null or (origine = 'qr' and club_externe is not null and contact_email is not null));

-- ------------------------------------------------------------------ PLACER UNE ÉQUIPE ACCEPTÉE
-- Même règle que l'acceptation C6 : une place libérée (désistement) est reprise en premier
-- (la nouvelle équipe garde la poule et les matchs) ; sinon nouvelle équipe dans le tableau.
create or replace function public.tournoi_equipe_placer(p_ins uuid) returns void
  language plpgsql security definer set search_path = public as
$$ declare i tournoi_inscriptions; v_tb tournoi_tableaux; v_eq uuid;
begin
  select * into i from tournoi_inscriptions where id = p_ins;
  select * into v_tb from tournoi_tableaux where id = i.tableau_id;
  select id into v_eq from tournoi_equipes where tableau_id = i.tableau_id and libre order by ordre limit 1;
  if v_eq is not null then
    update tournoi_equipes set libre = false, nom = i.nom, team_id = i.team_id, club_id = i.club_id, inscription_id = i.id where id = v_eq;
  else
    insert into tournoi_equipes (tableau_id, nom, team_id, club_id, inscription_id, poule, ordre)
    values (i.tableau_id, i.nom, i.team_id, i.club_id, i.id, case when v_tb.nb_poules = 1 then 'A' end,
            (select coalesce(max(ordre), 0) + 1 from tournoi_equipes where tableau_id = i.tableau_id));
  end if;
end $$;

-- ------------------------------------------------------------------ ORGANISATEUR : LIEN
-- Lien secret de l'inscription par QR code (créé à la première demande ; p_nouveau = un
-- nouveau lien, l'ancien QR code ne marche plus)
create or replace function public.tournoi_lien_inscription(p_tournoi uuid, p_nouveau boolean default false) returns text
  language plpgsql security definer set search_path = public as
$$ declare t tournois;
begin
  select * into t from tournois where id = p_tournoi for update;
  if t.id is null or not is_club_member(t.club_id) then raise exception 'Accès refusé'; end if;
  if t.lien_inscription is null or p_nouveau then
    update tournois set lien_inscription = encode(extensions.gen_random_bytes(9), 'hex') where id = p_tournoi
      returning lien_inscription into t.lien_inscription;
  end if;
  return t.lien_inscription;
end $$;

-- ------------------------------------------------------------------ PAGE PUBLIQUE
-- Tournoi + catégories avec places (acceptées) et demandes en attente. Rien sur les
-- équipes déjà inscrites (ni nom ni contact) : seulement des nombres.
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

-- Inscription sans compte. Renvoie 'acceptee' (mode automatique), 'envoyee' (à valider)
-- ou 'attente' (à valider, mais les places restantes sont déjà demandées).
create or replace function public.tournoi_inscrire_public(p_lien text, p_tableau uuid, p_club text, p_equipe text,
    p_nom text, p_email text, p_tel text, p_message text default null)
  returns text language plpgsql security definer set search_path = public as
$$ declare t tournois; tb tournoi_tableaux; v_nom text; v_statut text; v_id uuid; v_club text := left(trim(coalesce(p_club, '')), 80);
begin
  select * into t from tournois where lien_inscription = p_lien and p_lien is not null;
  if t.id is null then raise exception 'Lien d''inscription invalide'; end if;
  if not t.inscription_qr or t.jour < current_date then raise exception 'Les inscriptions sont fermées'; end if;
  if t.date_limite is not null and current_date > t.date_limite then raise exception 'La date limite d''inscription est passée'; end if;
  -- Verrou sur la catégorie : deux inscriptions simultanées ne peuvent pas prendre la même dernière place
  select * into tb from tournoi_tableaux where id = p_tableau and tournoi_id = t.id for update;
  if tb.id is null then raise exception 'Choisissez une catégorie'; end if;
  if v_club = '' then raise exception 'Nom de votre club obligatoire'; end if;
  if nullif(trim(p_nom), '') is null then raise exception 'Nom du responsable obligatoire'; end if;
  if coalesce(trim(p_email), '') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Adresse e-mail invalide'; end if;
  if char_length(regexp_replace(coalesce(p_tel, ''), '\D', '', 'g')) < 8 then raise exception 'Numéro de téléphone invalide'; end if;
  if tb.places is not null and public.tableau_places_prises(tb.id) >= tb.places then raise exception 'Catégorie complète'; end if;
  v_nom := left(v_club || coalesce(' ' || nullif(left(trim(p_equipe), 40), ''), ''), 60);
  if exists (select 1 from tournoi_inscriptions where tableau_id = tb.id and statut in ('envoyee', 'acceptee')
             and lower(nom) = lower(v_nom)) then
    raise exception 'Cette équipe est déjà inscrite dans cette catégorie';
  end if;
  if t.max_par_club is not null and (select count(*) from tournoi_inscriptions i left join clubs c on c.id = i.club_id
       where i.tableau_id = tb.id and i.statut in ('envoyee', 'acceptee')
         and lower(coalesce(i.club_externe, c.nom)) = lower(v_club)) >= t.max_par_club then
    raise exception 'Nombre maximum d''équipes par club atteint';
  end if;
  if (select count(*) from tournoi_inscriptions where tournoi_id = t.id and origine = 'qr' and created_at >= current_date) >= 60 then
    raise exception 'Trop d''inscriptions aujourd''hui, réessayez demain ou contactez l''organisateur';
  end if;
  if (select count(*) from tournoi_inscriptions where tournoi_id = t.id and origine = 'qr' and contact_email = lower(trim(p_email))) >= 10 then
    raise exception 'Trop d''inscriptions avec cette adresse e-mail : contactez l''organisateur';
  end if;
  v_statut := case when t.inscription_auto then 'acceptee' else 'envoyee' end;
  insert into tournoi_inscriptions (tournoi_id, tableau_id, club_id, team_id, nom, statut, cree_par, origine,
                                    club_externe, equipe_externe, contact_nom, contact_email, contact_tel, message_externe)
  values (t.id, tb.id, null, null, v_nom, v_statut, null, 'qr',
          v_club, nullif(left(trim(p_equipe), 40), ''), left(trim(p_nom), 100), lower(trim(p_email)),
          left(trim(p_tel), 30), nullif(left(trim(p_message), 1000), ''))
  returning id into v_id;
  if v_statut = 'acceptee' then perform public.tournoi_equipe_placer(v_id); return 'acceptee'; end if;
  -- Liste d'attente : les demandes déjà en attente couvrent les places restantes
  if tb.places is not null and public.tableau_places_prises(tb.id)
       + (select count(*) from tournoi_inscriptions where tableau_id = tb.id and statut = 'envoyee' and id <> v_id) >= tb.places then
    return 'attente';
  end if;
  return 'envoyee';
end $$;

-- ------------------------------------------------------------------ ORGANISATEUR : MODIFIER
-- Corriger une inscription par QR code (club, équipe, contact) ou la changer de catégorie.
-- Équipe déjà acceptée changée de catégorie : sa place devient « Place libre » dans
-- l'ancienne (programme gardé) et elle est placée dans la nouvelle (s'il reste de la place).
create or replace function public.tournoi_inscription_modifier(p_id uuid, p_tableau uuid, p_club text, p_equipe text,
    p_nom text, p_email text, p_tel text)
  returns void language plpgsql security definer set search_path = public as
$$ declare i tournoi_inscriptions; tb tournoi_tableaux; v_nom text; v_club text := left(trim(coalesce(p_club, '')), 80);
begin
  select * into i from tournoi_inscriptions where id = p_id for update;
  if i.id is null or i.origine <> 'qr' or not is_club_member(public.tournoi_club(i.tournoi_id)) then raise exception 'Accès refusé'; end if;
  select * into tb from tournoi_tableaux where id = coalesce(p_tableau, i.tableau_id) and tournoi_id = i.tournoi_id for update;
  if tb.id is null then raise exception 'Catégorie invalide'; end if;
  if v_club = '' then raise exception 'Nom du club obligatoire'; end if;
  if coalesce(trim(p_email), '') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Adresse e-mail invalide'; end if;
  v_nom := left(v_club || coalesce(' ' || nullif(left(trim(p_equipe), 40), ''), ''), 60);
  if tb.id <> i.tableau_id and i.statut = 'acceptee' then
    if tb.places is not null and public.tableau_places_prises(tb.id) >= tb.places then raise exception 'Catégorie complète'; end if;
    update tournoi_equipes set libre = true, nom = 'Place libre', team_id = null, club_id = null, inscription_id = null
      where inscription_id = p_id;
  end if;
  update tournoi_inscriptions set tableau_id = tb.id, nom = v_nom, club_externe = v_club,
         equipe_externe = nullif(left(trim(p_equipe), 40), ''), contact_nom = nullif(left(trim(p_nom), 100), ''),
         contact_email = lower(trim(p_email)), contact_tel = nullif(left(trim(p_tel), 30), ''), updated_at = now()
   where id = p_id;
  if i.statut = 'acceptee' then
    if tb.id <> i.tableau_id then perform public.tournoi_equipe_placer(p_id);
    else update tournoi_equipes set nom = v_nom where inscription_id = p_id; end if;
  end if;
end $$;

-- ------------------------------------------------------------------ MES INSCRIPTIONS
-- Une inscription par QR code n'a pas de club FootLink (jointure externe) ; ses
-- coordonnées ne sont renvoyées qu'à l'organisateur.
drop function if exists public.mes_inscriptions();
create function public.mes_inscriptions()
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

-- ------------------------------------------------------------------ E-MAILS
-- L'organisateur reçoit déjà « Nouvelle inscription » pour une demande à valider (C3) ;
-- ici : l'inscription automatique (organisateur) et tous les e-mails de l'équipe inscrite.
create or replace function public.notif_inscriptions_qr() returns trigger
  language plpgsql security definer set search_path = public as
$$ declare r text := notif_ins_resume(new); v_org text; v_lien text;
begin
  if new.origine <> 'qr' then return new; end if;
  select c.nom, '/inscription.html?l=' || t.lien_inscription into v_org, v_lien
    from tournois t join clubs c on c.id = t.club_id where t.id = new.tournoi_id;
  if tg_op = 'INSERT' then
    if new.statut = 'acceptee' then
      perform notif_ajouter(notif_ins_org(new), 'ins_recue', 'Nouvelle équipe inscrite (QR code)',
        E'Une équipe s''est inscrite avec le QR code (acceptation automatique).\n\n' || r
        || E'\nContact : ' || coalesce(new.contact_nom, '') || ', ' || coalesce(new.contact_tel, '') || ', ' || new.contact_email);
      perform notif_ajouter_externe(new.contact_email, new.contact_nom, 'insq_confirmee', 'Inscription confirmée',
        E'Votre équipe est inscrite au tournoi.\n\n' || r, v_lien, 'Voir le tournoi');
    else
      perform notif_ajouter_externe(new.contact_email, new.contact_nom, 'insq_recue', 'Demande d''inscription reçue',
        E'Votre demande est bien arrivée. ' || v_org || E' va la confirmer : vous recevrez un e-mail.\n\n' || r, v_lien, 'Voir le tournoi');
    end if;
    return new;
  end if;
  if new.statut = old.statut then return new; end if;
  if new.statut = 'acceptee' then
    perform notif_ajouter_externe(new.contact_email, new.contact_nom, 'insq_confirmee', 'Inscription confirmée',
      E'Bonne nouvelle : votre équipe est inscrite au tournoi.\n\n' || r, v_lien, 'Voir le tournoi');
  elsif new.statut = 'refusee' then
    perform notif_ajouter_externe(new.contact_email, new.contact_nom, 'insq_refusee', 'Inscription non retenue',
      v_org || E' ne peut pas accueillir votre équipe à ce tournoi (catégorie complète ou critères).\n\n' || r, null, null);
  elsif new.statut = 'desistee' then
    perform notif_ajouter_externe(new.contact_email, new.contact_nom, 'insq_retiree', 'Équipe retirée du tournoi',
      v_org || E' a retiré votre équipe du tournoi. Une question ? Contactez l''organisateur.\n\n' || r, null, null);
  end if;
  return new;
end $$;
drop trigger if exists tournoi_inscriptions_notif_qr on public.tournoi_inscriptions;
create trigger tournoi_inscriptions_notif_qr after insert or update of statut on public.tournoi_inscriptions
  for each row execute function public.notif_inscriptions_qr();

-- ------------------------------------------------------------------ DROITS D'EXÉCUTION
revoke execute on function public.tournoi_equipe_placer(uuid), public.notif_inscriptions_qr() from public, anon, authenticated;
revoke execute on function public.tournoi_lien_inscription(uuid, boolean), public.tournoi_inscription_modifier(uuid, uuid, text, text, text, text, text),
  public.mes_inscriptions() from public, anon;
grant execute on function public.tournoi_lien_inscription(uuid, boolean), public.tournoi_inscription_modifier(uuid, uuid, text, text, text, text, text),
  public.mes_inscriptions() to authenticated;
revoke execute on function public.tournoi_inscription_publique(text), public.tournoi_inscrire_public(text, uuid, text, text, text, text, text, text) from public;
grant execute on function public.tournoi_inscription_publique(text), public.tournoi_inscrire_public(text, uuid, text, text, text, text, text, text) to anon, authenticated;

commit;
