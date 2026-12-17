-- Annule T3 (terrain dans les propositions) ; remet le trigger propositions_terrain de T2
begin;
drop function if exists public.proposition_terrain(uuid, uuid);
drop function if exists public.proposition_terrain_info(uuid);
drop trigger if exists propositions_lieu_terrain on public.propositions;
drop function if exists public.propositions_lieu_terrain();
drop trigger if exists propositions_terrain on public.propositions;
create or replace function public.propositions_terrain() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  if new.match_annonceur is not null and old.match_annonceur is null and new.lieu = 'annonceur' and new.annonce_id is not null then
    update matches m set terrain_id = c.terrain_id
      from annonce_creneaux c
     where m.id = new.match_annonceur and m.terrain_id is null and c.annonce_id = new.annonce_id
       and c.terrain_id is not null and c.jour = new.jour
       and new.heure >= c.heure_debut and new.heure < coalesce(c.heure_fin, c.heure_debut + interval '1 hour');
  end if;
  return new;
end $$;
create trigger propositions_terrain after update of match_annonceur on public.propositions
  for each row execute function public.propositions_terrain();
revoke execute on function public.propositions_terrain() from public, anon, authenticated;
alter table public.propositions drop column if exists terrain_id;
commit;
