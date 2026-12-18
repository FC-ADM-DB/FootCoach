-- ============================================================================
-- FootLink — ANNULATION de l'inscription aux tournois par QR code (C7)
-- Les inscriptions faites par QR code sont SUPPRIMÉES (elles n'ont pas de club FootLink) ;
-- leurs équipes déjà placées restent dans les tableaux comme de simples noms.
-- ============================================================================
begin;

drop trigger if exists tournoi_inscriptions_notif_qr on public.tournoi_inscriptions;
drop function if exists public.notif_inscriptions_qr();
drop function if exists public.tournoi_inscription_modifier(uuid, uuid, text, text, text, text, text);
drop function if exists public.tournoi_inscrire_public(text, uuid, text, text, text, text, text, text);
drop function if exists public.tournoi_inscription_publique(text);
drop function if exists public.tournoi_lien_inscription(uuid, boolean);
drop function if exists public.tournoi_equipe_placer(uuid);

delete from public.tournoi_inscriptions where origine = 'qr';
alter table public.tournoi_inscriptions drop constraint if exists tournoi_inscriptions_qui;
alter table public.tournoi_inscriptions alter column club_id set not null;
alter table public.tournoi_inscriptions drop column if exists origine, drop column if exists club_externe,
  drop column if exists equipe_externe, drop column if exists contact_nom, drop column if exists contact_email,
  drop column if exists contact_tel, drop column if exists message_externe;
alter table public.tournois drop column if exists lien_inscription, drop column if exists inscription_qr,
  drop column if exists inscription_auto;

-- « Mes inscriptions » d'origine (C6)
drop function if exists public.mes_inscriptions();
create function public.mes_inscriptions()
returns table(id uuid, tournoi_id uuid, tournoi_nom text, jour date, tableau_nom text, nom text,
              club_inscrit text, club_organisateur text, statut text, cote text, a_traiter boolean,
              created_at timestamptz, nb_messages int)
language sql stable security definer set search_path = public as
$$ select i.id, t.id, t.nom, t.jour, tb.nom, i.nom, ci.nom, co.nom, i.statut, public.inscription_cote(i.id),
     case public.inscription_cote(i.id)
       when 'organisateur' then i.statut = 'envoyee'
       when 'inscrit' then i.statut = 'a_valider' and public.is_club_member(i.club_id) end,
     i.created_at, (select count(*)::int from tournoi_messages m where m.inscription_id = i.id)
   from tournoi_inscriptions i
   join tournois t on t.id = i.tournoi_id join tournoi_tableaux tb on tb.id = i.tableau_id
   join clubs ci on ci.id = i.club_id join clubs co on co.id = t.club_id
   where public.inscription_cote(i.id) is not null
   order by t.jour, i.created_at $$;
revoke execute on function public.mes_inscriptions() from public, anon;
grant execute on function public.mes_inscriptions() to authenticated;

commit;
