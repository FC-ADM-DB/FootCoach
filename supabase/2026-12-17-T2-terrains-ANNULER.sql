-- Annule 2026-12-17-T2-terrains.sql (les terrains saisis sont perdus)
begin;
drop trigger if exists propositions_terrain on public.propositions;
drop function if exists public.propositions_terrain();
drop function if exists public.terrain_conflits(uuid, timestamptz, timestamptz, uuid, uuid);
drop function if exists public.match_occupation(matches);
drop trigger if exists matches_terrain on public.matches;
drop trigger if exists creneaux_terrain on public.annonce_creneaux;
drop function if exists public.terrain_du_club();
alter table public.matches drop column if exists terrain_id;
alter table public.annonce_creneaux drop column if exists terrain_id;
drop table if exists public.terrains;
drop function if exists public.terrains_lecteur(uuid);
drop function if exists public.terrains_controle();
commit;
