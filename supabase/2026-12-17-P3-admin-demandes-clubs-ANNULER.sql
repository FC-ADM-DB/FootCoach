-- Annule 2026-12-17-P3-admin-demandes-clubs.sql
begin;
drop trigger if exists clubs_notif_verifie on public.clubs;
drop function if exists public.notif_club_verifie();
drop function if exists public.admin_refuser_club(uuid, text);
drop function if exists public.admin_demande_traiter(uuid, text, text);
drop function if exists public.admin_demandes();
commit;
