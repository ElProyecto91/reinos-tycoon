-- Pruebas de acceso privado, RLS, intentos y clasificación. Cualquier fallo aborta.
\set QUIET on
\pset tuples_only on
\pset format unaligned

create schema test;
grant usage on schema test to authenticated, anon;

create function test.ok(c boolean, label text) returns text language plpgsql as $$
begin
  if c is not true then raise exception 'FALLO: %', label; end if;
  return 'ok  ' || label;
end $$;

create function test.denied(cmd text, pattern text, label text) returns text language plpgsql as $$
begin
  begin
    execute cmd;
  exception when others then
    if sqlerrm !~ pattern then raise exception 'FALLO: % (error inesperado: %)', label, sqlerrm; end if;
    return 'ok  ' || label;
  end;
  raise exception 'FALLO: % (se permitió)', label;
end $$;

create function test.affected(cmd text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute cmd;
  get diagnostics n = row_count;
  return n;
end $$;

create function test.uid(n int) returns uuid language sql immutable as
$$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

create function test.login(n int) returns void language sql as
$$ select set_config('request.jwt.claim.sub', test.uid(n)::text, false) $$;

create table test.vars (k text primary key, v text);
grant all on test.vars to authenticated;
create function test.put(k text, v text) returns void language sql as
$$ insert into test.vars values (k, v) on conflict (k) do update set v = excluded.v $$;
create function test.get(key text) returns text language sql as $$ select v from test.vars where k = key $$;
grant execute on all functions in schema test to authenticated, anon;

-- Parciales válidos para un tiempo total dado (ms).
create function test.splits(total int) returns int[] language sql immutable as
$$ select array_agg((total::bigint * i / 16)::int order by i) from generate_series(1, 16) i $$;
grant execute on function test.splits(int) to authenticated;

-- 1 = administrador, 2 = Ana, 3 = Bea, 4..60 = resto; 99 = extraño.
insert into auth.users (id, raw_user_meta_data)
select test.uid(n), jsonb_build_object('display_name', case n when 1 then 'Admin' when 2 then 'Ana' when 3 then 'Bea' else 'Piloto ' || n end)
from generate_series(1, 60) n;
insert into auth.users (id, raw_user_meta_data) values (test.uid(99), '{"display_name":"Extraño"}');
insert into public.app_admins (user_id) values (test.uid(1));
select test.ok((select count(*) from public.profiles) = 61, 'el registro crea el perfil');

---------------------------------------------------------------- grupo e invitaciones
set role authenticated;
select test.login(2);
select test.denied($$select public.create_group('Colados')$$, 'sin_permiso', 'un jugador cualquiera no crea grupos');

select test.login(1);
select test.put('g', public.create_group('Amigos del tramo')::text);
select test.put('code', public.create_invitation(test.get('g')::uuid, 2, 24));
select test.ok(length(test.get('code')) = 64, 'el código de invitación es largo');
select test.denied('select code_hash from public.invitations', 'permission denied', 'ni el admin lee el resumen del código');

select test.login(2);
select test.ok(public.redeem_invitation(test.get('code')) = test.get('g')::uuid, 'Ana entra con invitación');
select test.ok(public.redeem_invitation(test.get('code')) = test.get('g')::uuid, 'canjear dos veces no gasta otro uso');
select test.login(3);
select test.ok(public.redeem_invitation(test.get('code')) is not null, 'Bea entra con invitación');
select test.login(99);
select test.denied(format('select public.redeem_invitation(%L)', test.get('code')), 'invitacion_no_valida', 'invitación agotada');
select test.denied($$select public.redeem_invitation('inventado')$$, 'invitacion_no_valida', 'código inventado');
select test.ok((select count(*) from public.group_members) = 0, 'un extraño no ve miembros');
select test.ok((select count(*) from public.private_groups) = 0, 'un extraño no ve la sala');
select test.ok((select count(*) from public.profiles) = 1, 'un extraño solo ve su perfil');
select test.denied(format('select * from public.stage_records(%L, %L)', test.get('g'), 'valleseco-artenara'), 'sin_permiso', 'un extraño no consulta récords');
select test.denied(format('insert into public.group_members (group_id, user_id) values (%L, %L)', test.get('g'), test.uid(99)), 'permission denied', 'no puede colarse insertando');

select test.login(2);
select test.denied(format('select public.create_invitation(%L)', test.get('g')), 'sin_permiso', 'un jugador no invita');
select test.ok((select count(*) from public.invitations) = 0, 'un jugador no ve invitaciones');
select test.denied($$update public.group_members set role = 'admin'$$, 'permission denied', 'no puede hacerse admin');
select test.denied(format('select public.expel_member(%L, %L)', test.get('g'), test.uid(3)), 'sin_permiso', 'un jugador no expulsa');
select test.ok(test.affected(format('update public.profiles set display_name = %L where id = %L', 'Hackeada', test.uid(3))) = 0, 'no cambia el perfil de otro');

select test.login(1);
select test.put('code2', public.create_invitation(test.get('g')::uuid, 1, 1));
select test.ok((select count(*) from public.invitations) = 2, 'el admin ve sus invitaciones');
select public.revoke_invitation(id) from public.invitations where max_uses = 1;
select test.login(4);
select test.denied(format('select public.redeem_invitation(%L)', test.get('code2')), 'invitacion_no_valida', 'invitación revocada');

reset role;
update public.invitations set revoked_at = null, expires_at = now() - interval '1 minute' where max_uses = 1;
set role authenticated;
select test.denied(format('select public.redeem_invitation(%L)', test.get('code2')), 'invitacion_no_valida', 'invitación caducada');

---------------------------------------------------------------- aforo de 50
select test.login(1);
select test.put('bulk', public.create_invitation(test.get('g')::uuid, 50, 24));
do $$ begin
  for n in 4..50 loop
    perform test.login(n);
    perform public.redeem_invitation(test.get('bulk'));
  end loop;
end $$;
select test.login(1);
select test.ok((select count(*) from public.group_members) = 50, 'el grupo admite 50 miembros');
select test.login(51);
select test.denied(format('select public.redeem_invitation(%L)', test.get('bulk')), 'grupo_completo', 'el 51 no cabe');

---------------------------------------------------------------- campeonato
select test.login(2);
select test.denied(format('insert into public.championships (group_id, name) values (%L, %L)', test.get('g'), 'Pirata'), 'row-level security', 'un jugador no crea campeonatos');

select test.login(1);
insert into public.championships (group_id, name) values (test.get('g')::uuid, 'Copa Gran Canaria');
select test.put('c', (select id::text from public.championships));
insert into public.championship_stages (championship_id, stage_id, position, max_attempts, closes_at)
values (test.get('c')::uuid, 'valleseco-artenara', 1, 2, now() + interval '7 days');
select test.put('cs', (select id::text from public.championship_stages));

select test.login(2);
select test.ok((select count(*) from public.championships) = 0, 'los borradores no los ven los jugadores');
select test.denied(format('select public.publish_championship(%L)', test.get('c')), 'sin_permiso', 'un jugador no publica');
select test.login(1);
select public.publish_championship(test.get('c')::uuid);

select test.login(2);
select test.denied(format('select public.start_attempt(%L)', test.get('cs')), 'sin_inscripcion', 'hay que inscribirse');
insert into public.championship_entries (championship_id, car_id) values (test.get('c')::uuid, 'peugiot-208-r4');
select test.denied(format('insert into public.championship_entries (championship_id, user_id, car_id) values (%L, %L, %L)', test.get('c'), test.uid(3), 'peugiot-208-r4'), 'permission denied', 'no inscribe a otro');
select test.put('a1', public.start_attempt(test.get('cs')::uuid)::text);
select test.ok(public.submit_attempt(test.get('a1')::uuid, 600000, 0, test.splits(600000)) = 'no_valido', 'tiempo entregado antes de que pueda haber pasado: no válido');
select test.put('a2', public.start_attempt(test.get('cs')::uuid)::text);
select test.denied(format('select public.start_attempt(%L)', test.get('cs')), 'sin_intentos', 'no hay más intentos que los permitidos');
select test.denied(format('update public.stage_attempts set drive_ms = 1 where id = %L', test.get('a2')), 'permission denied', 'no edita tiempos directamente');
select test.denied(format('delete from public.stage_attempts where id = %L', test.get('a1')), 'permission denied', 'no borra intentos');
select test.denied(format('insert into public.stage_attempts (group_id, user_id, stage_id, car_id, condition, tyre) values (%L, %L, %L, %L, %L, %L)',
  test.get('g'), test.uid(2), 'valleseco-artenara', 'peugiot-208-r4', 'seco', 'asfalto'), 'permission denied', 'no inserta intentos a mano');

select test.login(3);
select test.denied(format('select public.submit_attempt(%L, 100000, 0, test.splits(100000))', test.get('a2')), 'sin_permiso', 'Bea no puede enviar el intento de Ana');
insert into public.championship_entries (championship_id, car_id) values (test.get('c')::uuid, 'skoba-favia-r2');
select test.put('b1', public.start_attempt(test.get('cs')::uuid)::text);

reset role;
update public.stage_attempts set started_at = now() - interval '20 minutes' where status = 'en_curso';
set role authenticated;

select test.login(2);
select test.ok(public.submit_attempt(test.get('a2')::uuid, 600000, 0, test.splits(600000)) = 'valido', 'Ana envía un tiempo válido');
select test.ok(public.submit_attempt(test.get('a2')::uuid, 600000, 0, test.splits(600000)) = 'valido', 'reenviar el mismo resultado no duplica');
select test.denied(format('select public.submit_attempt(%L, 150000, 0, test.splits(150000))', test.get('a2')), 'intento_ya_enviado', 'no puede mejorar un intento ya enviado');
select test.login(3);
select test.ok(public.submit_attempt(test.get('b1')::uuid, 596000, 10000, test.splits(596000), array['pausas']) = 'revision', 'resultado con avisos queda en revisión');

select test.ok((select string_agg(display_name || ':' || total_ms || ':' || points || ':' || en_revision, ',' order by pos)
  from public.stage_ranking(test.get('cs')::uuid)) = 'Ana:600000:25:false,Bea:606000:18:true', 'ordena por tiempo total con penalizaciones');
select test.denied(format('insert into public.race_ghosts (attempt_id, data) values (%L, %L)', test.get('a2'), 'x'), 'permission denied', 'no escribe fantasmas directamente');
select test.denied(format('select public.save_ghost(%L, %L)', test.get('a2'), 'x'), 'sin_permiso', 'no sube fantasma a un intento ajeno');
select test.denied(format('select public.review_attempt(%L, %L)', test.get('a2'), 'no_valido'), 'sin_permiso', 'un jugador no resuelve incidencias');
select test.denied(format('select public.finalize_championship(%L)', test.get('c')), 'sin_permiso', 'un jugador no finaliza');

---------------------------------------------------------------- entrenamiento libre y sincronización
select test.login(2);
select test.ok(public.submit_free_attempt(test.uid(777), test.get('g')::uuid, 'valleseco-artenara', 'peugiot-208-r4', 'seco', 'asfalto', 599000, 0, test.splits(599000)) = 'valido', 'sincroniza un tiempo libre');
select test.ok(public.submit_free_attempt(test.uid(777), test.get('g')::uuid, 'valleseco-artenara', 'peugiot-208-r4', 'seco', 'asfalto', 599000, 0, test.splits(599000)) = 'valido', 'el reenvío se reconoce');
select test.ok((select count(*) from public.stage_attempts where id = test.uid(777)) = 1, 'sin duplicados');
select test.ok(public.submit_free_attempt(test.uid(778), test.get('g')::uuid, 'valleseco-artenara', 'peugiot-208-r4', 'seco', 'asfalto', 30000, 0, test.splits(30000)) = 'no_valido', 'tiempo físicamente imposible');
select test.ok(public.submit_free_attempt(test.uid(779), test.get('g')::uuid, 'valleseco-artenara', 'peugiot-208-r4', 'seco', 'asfalto', 599000, 0, array[1, 2]) = 'no_valido', 'recorrido incompleto');
select test.login(3);
select test.denied(format('select public.submit_free_attempt(%L, %L, %L, %L, %L, %L, 100000, 0, test.splits(100000))', test.uid(777), test.get('g'), 'valleseco-artenara', 'peugiot-208-r4', 'seco', 'asfalto'), 'sin_permiso', 'no reutiliza el identificador de otro');
select test.ok((select total_ms from public.stage_records(test.get('g')::uuid, 'valleseco-artenara') limit 1) = 599000, 'récord histórico del tramo');
select test.ok((select total_ms from public.stage_ranking(test.get('cs')::uuid) where pos = 1) = 600000, 'el entrenamiento libre no cuenta en el campeonato');

---------------------------------------------------------------- 50 participantes
do $$ declare a uuid; n int; begin
  for n in select x from generate_series(1, 50) x where x not in (2, 3) loop
    perform test.login(n);
    insert into public.championship_entries (championship_id, car_id) values (test.get('c')::uuid, 'toyoda-yariz-r2');
    a := public.start_attempt(test.get('cs')::uuid);
    perform test.put('p' || n, a::text);
  end loop;
end $$;
reset role;
update public.stage_attempts set started_at = now() - interval '20 minutes' where status = 'en_curso';
set role authenticated;
do $$ declare n int; begin
  for n in select x from generate_series(1, 50) x where x not in (2, 3) loop
    perform test.login(n);
    perform public.submit_attempt(test.get('p' || n)::uuid, 610000 + n * 100, 0, test.splits(610000 + n * 100));
  end loop;
end $$;
select test.login(1);
select test.ok((select count(*) from public.championship_standings(test.get('c')::uuid)) = 50, 'el campeonato admite 50 participantes');
select test.ok((select sum(points) from public.championship_standings(test.get('c')::uuid)) = 101, 'solo puntúan los 10 primeros');
select test.ok((select bool_and(total_ms >= coalesce(prev, 0)) from (
  select total_ms, lag(total_ms) over (order by pos) prev from public.stage_ranking(test.get('cs')::uuid)) t), 'los tiempos salen ordenados');

update public.championships set points = '{10,5}' where id = test.get('c')::uuid;
select test.ok((select sum(points) from public.championship_standings(test.get('c')::uuid)) = 15, 'puntuación configurable');
update public.championships set points = '{25,18,15,12,10,8,6,4,2,1}' where id = test.get('c')::uuid;
select public.review_attempt(test.get('b1')::uuid, 'no_valido', 'recorte');
select test.ok((select count(*) from public.stage_ranking(test.get('cs')::uuid) where display_name = 'Bea') = 0, 'el admin anula un resultado sospechoso');

select public.finalize_championship(test.get('c')::uuid);
select test.ok((select count(*) from public.championship_results) = 49, 'se guardan los resultados finales');
select test.ok((select user_id from public.championship_results where position = 1) = test.uid(2), 'gana Ana');
select test.ok((select count(*) from public.achievements where code = 'campeon') = 1, 'logro de campeón');
select test.ok(test.affected(format('update public.championship_stages set max_attempts = 9 where id = %L', test.get('cs'))) = 0, 'un campeonato finalizado no se modifica');
select test.denied(format('select public.review_attempt(%L, %L)', test.get('a2'), 'anulado'), 'campeonato_finalizado', 'ni se revisan sus tiempos');
select test.login(3);
select test.denied(format('select public.start_attempt(%L)', test.get('cs')), 'fuera_de_plazo', 'no se corre tras finalizar');

---------------------------------------------------------------- expulsión, roles y anónimos
select test.login(1);
select test.denied(format('select public.expel_member(%L, %L)', test.get('g'), test.uid(1)), 'debe_quedar_un_admin', 'no se queda el grupo sin admin');
select test.denied(format('select public.set_member_role(%L, %L, %L)', test.get('g'), test.uid(1), 'jugador'), 'debe_quedar_un_admin', 'ni degradando al último');
select public.expel_member(test.get('g')::uuid, test.uid(3));
select test.login(3);
select test.ok((select count(*) from public.stage_attempts) = 0 and (select count(*) from public.championships) = 0, 'el expulsado deja de ver la sala');

reset role;
set role anon;
select test.denied('select * from public.profiles', 'permission denied', 'sin sesión no se lee nada');
select test.denied('select * from public.stage_attempts', 'permission denied', 'sin sesión no se leen tiempos');
select test.denied($$select public.redeem_invitation('x')$$, 'permission denied', 'sin sesión no se canjean invitaciones');
reset role;
