-- Rally Canarias · eliminar una liga. Cancelar la deja parada y a la vista; eliminar la borra entera: jornadas,
-- tiempos, repeticiones, coches, créditos e historial de todos. Solo puede quien la creó, aunque ya no administre
-- la sala; quien administra sin haberla creado sigue pudiendo cancelarla. La sala, su gente y su charla se quedan.
create function public.delete_league(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.leagues; me uuid := auth.uid();
begin
  -- Bloquea la fila: si alguien está entregando un tiempo, se espera a que acabe y después ya no hay dónde entregar.
  select * into l from public.leagues where id = p_league for update;
  if not found or me is null or l.created_by <> me then raise exception 'sin_permiso' using errcode = '42501'; end if;
  delete from public.leagues where id = l.id;
  -- Que nadie se pregunte dónde ha ido: queda dicho en la charla de la sala, si quien la borra sigue en ella.
  insert into public.comments (group_id, user_id, body)
    select l.group_id, me, 'He eliminado la liga «' || l.name || '».' from public.group_members m where m.group_id = l.group_id and m.user_id = me;
end $$;
revoke all on function public.delete_league(uuid) from public, anon;
grant execute on function public.delete_league(uuid) to authenticated;
