-- Eliminar una liga: solo quien la creó, y sin dejar rastro ni llevarse nada ajeno.
\pset tuples_only on
\pset format unaligned
reset role;
insert into auth.users (id, raw_user_meta_data) select test.uid(970 + i), jsonb_build_object('display_name', 'Borra ' || i) from generate_series(1, 4) i;
insert into public.app_admins values (test.uid(971));
select test.at('2031-05-01 08:00:00+02');
set role authenticated;
select test.login(971);
select test.put('gx', public.create_group('Borrado')::text);
reset role;
insert into public.group_members (group_id, user_id, role) values (test.get('gx')::uuid, test.uid(972), 'admin'), (test.get('gx')::uuid, test.uid(973), 'jugador');
set role authenticated;
select test.login(972);
select test.put('l', public.create_league(test.get('gx')::uuid, 'La de prueba', 5, '2031-05-01', '{"garage":1}')::text);
select test.put('otra', public.create_league(test.get('gx')::uuid, 'La otra', 5, '2031-05-01', '{"garage":1}')::text);
select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select public.join_league(test.get('otra')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.login(973);
select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.lap(1, 'peugiot-208-r4', 55000) \g /dev/null
reset role;
-- Todo lo que cuelga de una liga, tabla a tabla: si mañana se añade otra sin borrado en cascada, esto lo dice.
create function test.rastro(l uuid) returns jsonb language plpgsql security definer as $$
declare r record; n int; out jsonb := '{}';
begin
  for r in select c.table_name, c.column_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
           where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.column_name = 'league_id' loop
    execute format('select count(*) from public.%I where %I = $1', r.table_name, r.column_name) into n using l;
    out := out || jsonb_build_object(r.table_name, n);
  end loop;
  return out;
end $$;
select test.put('dia', test.day(1)::text);
select test.ok((select sum(v::int) > 8 from jsonb_each_text(test.rastro(test.get('l')::uuid)) x(k, v)) and exists (select 1 from public.league_attempts where day_id = test.get('dia')::uuid), 'la liga tiene jornadas, pilotos, coches y tiempos');

set role authenticated;
select test.login(973);
select test.denied(format('select public.delete_league(%L)', test.get('l')), 'sin_permiso', 'un piloto no puede eliminarla');
select test.login(971);
select test.denied(format('select public.delete_league(%L)', test.get('l')), 'sin_permiso', 'quien administra sin haberla creado, tampoco');
select test.login(974);
select test.denied(format('select public.delete_league(%L)', test.get('l')), 'sin_permiso', 'ni nadie de fuera');
select test.denied(format('select public.delete_league(%L)', gen_random_uuid()), 'sin_permiso', 'y una que no existe responde igual');
select test.denied('delete from public.leagues', 'permission denied', 'borrar la fila a mano no se puede');
reset role;
select test.ok(not has_function_privilege('anon', 'public.delete_league(uuid)', 'execute') and has_function_privilege('authenticated', 'public.delete_league(uuid)', 'execute'), 'sin sesión no se puede ni llamar');
select test.ok((select count(*) = 2 from public.leagues where group_id = test.get('gx')::uuid), 'tras los intentos siguen las dos ligas');

set role authenticated;
select test.login(972);
select public.delete_league(test.get('l')::uuid) \g /dev/null
reset role;
select test.ok((select coalesce(sum(v::int), 0) = 0 from jsonb_each_text(test.rastro(test.get('l')::uuid)) x(k, v)) and not exists (select 1 from public.league_attempts where day_id = test.get('dia')::uuid)
  and not exists (select 1 from public.league_entries where day_id = test.get('dia')::uuid), 'quien la creó la elimina y no queda nada');
select test.ok((select count(*) = 1 from public.leagues where id = test.get('otra')::uuid) and (select count(*) = 5 from public.league_days where league_id = test.get('otra')::uuid), 'la otra liga sigue entera');
select test.ok((select count(*) = 3 from public.group_members where group_id = test.get('gx')::uuid), 'la sala y su gente, también');
select test.ok(exists (select 1 from public.comments where group_id = test.get('gx')::uuid and user_id = test.uid(972) and body like '%La de prueba%'), 'queda dicho en la charla');
set role authenticated;
select test.login(972);
select public.cancel_league(test.get('otra')::uuid) \g /dev/null
select public.delete_league(test.get('otra')::uuid) \g /dev/null
reset role;
select test.ok(not exists (select 1 from public.leagues where group_id = test.get('gx')::uuid), 'una cancelada también se puede eliminar');
