-- Juego limpio: lo dudoso no puntúa hasta aprobarse, una jornada cerrada se puede corregir, y la salida queda apuntada.
insert into auth.users (id, raw_user_meta_data) values
  (test.uid(801), '{"display_name":"Jefa"}'), (test.uid(802), '{"display_name":"Tramposa"}'), (test.uid(803), '{"display_name":"Honrada"}'), (test.uid(804), '{"display_name":"Tercera"}');
insert into public.app_admins values (test.uid(801));
select test.at('2028-05-01 10:00:00+02');
set role authenticated;
select test.login(801);
select test.put('g8', public.create_group('Juego limpio')::text);
select test.put('inv8', public.create_invitation(test.get('g8')::uuid, 10, 24));
select test.put('l', public.create_league(test.get('g8')::uuid, 'Limpia', 3, '2028-05-01', '{"garage":1,"wet":0}')::text);
select test.login(802); select public.redeem_invitation(test.get('inv8')) \g /dev/null
select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.login(803); select public.redeem_invitation(test.get('inv8')) \g /dev/null
select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.login(804); select public.redeem_invitation(test.get('inv8')) \g /dev/null
select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null

-- El ataque de la auditoría: un tiempo inventado al 60 % de la referencia.
select test.login(802);
select test.ok(test.lap(1, 'peugiot-208-r4', 30000) = 'revision', 'un tiempo inventado queda en revisión');
select test.put('falso', test.get('ultimo'));
select test.ok(public.save_league_replay(test.get('falso')::uuid, 'gz:FALSO'), 'su repetición se guarda para poder mirarla');
select test.ok(jsonb_array_length(public.league_day(test.day(1)) -> 'ranking') = 0, 'y no sale en la clasificación');
select test.ok(test.lap(1, 'peugiot-208-r4', 58000, '{"frenos_del":20}') = 'valido', 'una vuelta suya normal sí');
select test.ok(public.save_league_replay(test.get('ultimo')::uuid, 'gz:BUENA'), 'y su repetición no compite con la dudosa');
select test.ok((select (r ->> 'best_ms')::int = 58000 and (r ->> 'en_revision')::boolean from jsonb_array_elements(public.league_day(test.day(1)) -> 'ranking') r), 'puntúa la válida y se avisa de que hay otra pendiente');
select test.ok(test.lap(1, 'peugiot-208-r4', 59000) = 'valido', 'tercera vuelta');
select test.ok((test.car(802, 'peugiot-208-r4')).wear = test.wear('{"frenos_del":20}'), 'los daños son los de la vuelta que cuenta');
select test.login(803);
select test.ok(test.lap(1, 'peugiot-208-r4', 55000) || test.lap(1, 'peugiot-208-r4', 55500) || test.lap(1, 'peugiot-208-r4', 55700) = 'validovalidovalido', 'Honrada corre las tres');
select test.login(804);
select test.ok(test.lap(1, 'peugiot-208-r4', 57000, '{}', '{pausas}') = 'revision', 'Tercera hace pausas en su única vuelta');
select test.put('pausa', test.get('ultimo'));
select test.at('2028-05-02 09:00:00+02');
select public.league_state(test.get('l')::uuid) \g /dev/null
select test.ok(test.saldo(803) = 525 and test.saldo(802) = 350 and test.saldo(804) = 0, 'gana quien corrió de verdad; el tiempo falso no cobra');
select test.ok((select pos is null and points = 0 from public.league_entries where day_id = test.day(1) and user_id = test.uid(804)), 'quien solo tiene un tiempo en duda espera sin puesto');
select test.ok((select (r #>> '{runs,1,data}') = 'gz:BUENA' or (r #>> '{runs,0,data}') = 'gz:BUENA' from public.league_replay(test.day(1)) r), 'en la repetición conjunta sale su vuelta válida');

-- Corregir con la jornada cerrada.
select test.denied(format('select public.review_league_attempt(%L, %L)', test.get('pausa'), 'valido'), 'sin_permiso', 'nadie aprueba su propio tiempo sin administrar');
select test.login(801);
select test.denied(format('select public.review_league_attempt(%L, %L)', test.get('pausa'), 'anulado'), 'estado_no_valido', 'cerrada, ya no se devuelven intentos');
select public.review_league_attempt(test.get('pausa')::uuid, 'valido') \g /dev/null
select test.ok(test.saldo(804) = 350 and test.saldo(802) = 250 and test.saldo(803) = 525, 'aprobado al día siguiente, se rehacen puestos y créditos');
select test.ok((select string_agg(pos || ':' || points, ',' order by pos) = '1:25,2:18,3:15' from public.league_entries where day_id = test.day(1)), 'y los puntos');
reset role;
select test.ok((select count(*) = 2 and bool_or(amount = -100 and (detail ->> 'fix')::boolean) from public.league_credits where user_id = test.uid(802) and kind = 'puesto'), 'con un movimiento de ajuste a la vista, sin borrar el original');
select count(*) as movimientos from public.league_credits \gset
set role authenticated;
select test.login(801);
select public.review_league_attempt(test.get('pausa')::uuid, 'valido') \g /dev/null
reset role;
select test.ok((select count(*) = :movimientos from public.league_credits), 'repetir la decisión no mueve nada');
set role authenticated;
select test.login(801);
select public.review_league_attempt(test.get('falso')::uuid, 'no_valido') \g /dev/null
select test.ok(test.saldo(802) = 250, 'rechazar el falso no quita lo ganado con el bueno');
select public.review_league_attempt(test.get('pausa')::uuid, 'no_valido') \g /dev/null
select test.ok(test.saldo(804) = 0 and test.saldo(802) = 350, 'y se puede rectificar');
select test.ok((select bool_and(s = b) from (select sum(credits) s, user_id from public.league_entries where day_id = test.day(1) and credits is not null group by user_id) e
  join lateral (select test.saldo(right(user_id::text, 3)::int) b) x on true), 'lo que dice la jornada coincide con el libro');

-- La salida.
select test.login(803);
select test.put('ida', public.league_start(test.day(2), 'peugiot-208-r4') ->> 'id');
select test.ok(public.league_go(test.get('ida')::uuid) and not public.league_go(test.get('ida')::uuid), 'la salida se apunta una sola vez');
select test.login(802);
select test.denied(format('select public.league_go(%L)', test.get('ida')), 'sin_permiso', 'y solo la propia');
select test.login(803);
select test.pass('125 seconds');
select test.ok(public.league_submit(test.get('ida')::uuid, 55000, 0, test.parts3(55000), '{}', test.wear()) = 'revision', 'correrlo dos veces y mandar la buena queda en revisión');
select test.put('muda', public.league_start(test.day(2), 'peugiot-208-r4') ->> 'id');
select test.pass('70 seconds');
select test.ok(public.league_submit(test.get('muda')::uuid, 55000, 0, test.parts3(55000), '{}', test.wear()) = 'revision', 'sin salida confirmada, también');
select test.ok(test.lap(2, 'peugiot-208-r4', 55000) = 'valido', 'y corriendo con normalidad, válido');
select test.ok((select flags[1] from public.league_attempts where id = test.get('muda')::uuid) = 'salida_sin_confirmar', 'el aviso dice por qué');

-- Lista de lo que espera decisión.
select test.ok(public.league_pending(test.get('l')::uuid) -> 0 ->> 'count' = '2' and public.league_pending(test.get('l')::uuid) -> 0 ->> 'n' = '2', 'la lista cuenta los tiempos por decidir de cada jornada');
reset role;
insert into auth.users (id) values (test.uid(809)) on conflict do nothing;
set role authenticated;
select test.login(809);
select test.denied(format('select public.league_pending(%L)', test.get('l')), 'sin_permiso', 'y quien no es de la sala no la ve');

-- Plazo de corrección.
select test.at('2028-05-09 23:00:00+02');
select test.login(801);
select test.denied(format('select public.review_league_attempt(%L, %L)', test.get('pausa'), 'valido'), 'jornada_cerrada', 'pasados siete días queda firme');
select test.denied('select app.award_day(null, null, null)', 'permission denied', 'el reparto no se llama desde fuera');
reset role;

-- Campeonato publicado: borrar un tramo borraba los tiempos de todos.
set role authenticated;
select test.login(801);
insert into public.championships (group_id, name) values (test.get('g8')::uuid, 'Fijo');
select test.put('c8', (select id::text from public.championships where group_id = test.get('g8')::uuid));
insert into public.championship_stages (championship_id, stage_id, position, closes_at) values (test.get('c8')::uuid, 'valleseco-artenara', 1, now() + interval '1 day');
select test.ok(test.affected(format('update public.championship_stages set max_attempts = 4 where championship_id = %L', test.get('c8'))) = 1, 'en borrador se cambia lo que haga falta');
select public.publish_championship(test.get('c8')::uuid) \g /dev/null
select test.ok(test.affected(format('delete from public.championship_stages where championship_id = %L', test.get('c8'))) = 0, 'publicado, ya no se puede borrar un tramo');
select test.ok(test.affected(format('update public.championship_stages set max_attempts = 9 where championship_id = %L', test.get('c8'))) = 0, 'ni cambiarlo');
reset role;
