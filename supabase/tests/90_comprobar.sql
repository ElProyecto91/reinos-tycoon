-- Grabaciones de mandos para repetir los mejores tiempos, y resumen para no descargar lo que no ha cambiado.
\pset tuples_only on
\pset format unaligned
select test.at('2029-09-01 08:00:00+02');
set role authenticated;
select test.login(901);
select test.put('l', public.create_league(test.get('g9')::uuid, 'Comprobada', 14, '2029-09-01', '{"garage":1,"wet":0,"goals":20,"retire":"critico"}')::text);
select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select public.league_state(test.get('l')::uuid) \g /dev/null
select test.put('m0', public.league_mark(test.get('l')::uuid));
select test.pass('20 seconds');
select test.ok(public.league_mark(test.get('l')::uuid) = test.get('m0'), 'si no pasa nada, el resumen no cambia');
select test.login(902); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.login(901);
select test.ok(public.league_mark(test.get('l')::uuid) <> test.get('m0'), 'cambia cuando entra alguien');
select test.put('m0', public.league_mark(test.get('l')::uuid));
select test.login(902); select test.lap(1, 'peugiot-208-r4', 56000, '{"motor":7}') \g /dev/null
select public.save_league_replay(test.get('ultimo')::uuid, 'gz:AAAA') \g /dev/null
select test.ok(public.save_league_tape(test.get('ultimo')::uuid, 'gz:MANDOS'), 'los mandos se guardan con el recorrido');
select test.put('suyo', test.get('ultimo'));
select test.denied(format('select public.save_league_tape(%L, %L)', test.get('suyo'), '<script>'), 'repeticion_no_valida', 'solo si parecen mandos');
select test.denied(format('select public.save_league_tape(%L, repeat(%L, 200001))', test.get('suyo'), 'A'), 'repeticion_no_valida', 'y no más grandes de la cuenta');
select test.login(901);
select test.ok(public.league_mark(test.get('l')::uuid) <> test.get('m0'), 'cambia cuando otro marca un tiempo');
select test.denied(format('select public.save_league_tape(%L, %L)', test.get('suyo'), 'gz:OTRO'), 'sin_permiso', 'nadie toca los mandos de otro');
select test.denied(format('select public.league_tapes(%L)', test.day(1)), 'quedan_intentos', 'con intentos por delante no se ven los mandos de nadie');
select test.lap(1, 'peugiot-208-r4', 55000), test.lap(1, 'peugiot-208-r4', 55100) \g /dev/null
select test.lap(1, 'peugiot-208-r4', 54000, '{}', '{pausas}') \g /dev/null
select test.ok((select r ->> 'damage' = 'reales' and r ->> 'retire' = 'critico' and r ->> 'sprint_id' = (select sprint_id from public.league_days where id = test.day(1))
   and (select string_agg(concat(x ->> 'total_ms', x ->> 'review', x ->> 'tape'), ' ' order by o) from jsonb_array_elements(r -> 'runs') with ordinality e(x, o)) = '54000true 55000false 56000falsegz:MANDOS'
   and (r -> 'runs' -> 0) ?& '{levels,wear,tyre,car_id,penalty_ms}' from public.league_tapes(test.day(1)) r), 'al acabar se ven los mejores y los dudosos, con las condiciones del servidor; quien no mandó mandos sale sin ellos');
select test.login(301);
select test.denied(format('select public.league_tapes(%L)', test.day(1)), 'sin_permiso', 'quien no es de la sala no los ve');
select test.denied(format('select public.league_mark(%L)', test.get('l')), 'sin_permiso', 'ni sabe si ha cambiado algo');
set role anon;
select test.denied('select public.league_mark(gen_random_uuid())', 'permission denied', 'sin sesión, nada');

-- Cuánto se descarga con veinte pilotos a mitad de liga.
reset role;
insert into public.league_players (league_id, user_id) select test.get('l')::uuid, test.uid(900 + i) from generate_series(3, 20) i;
insert into public.league_cars (league_id, user_id, car_id) select test.get('l')::uuid, test.uid(900 + i), 'peugiot-208-r4' from generate_series(3, 20) i;
do $$ begin for d in 2..7 loop perform test.at((timestamp '2029-09-01 08:00' + make_interval(days => d - 1)) || '+02'); perform test.full(d); end loop; end $$;
set role authenticated;
select test.login(902);
select test.at('2029-09-08 08:00:00+02');
select public.league_state(test.get('l')::uuid) \g /dev/null
reset role; select test.full(8) \g /dev/null
set role authenticated;
select test.put('pesa', (select octet_length((public.league_state(test.get('l')::uuid) || jsonb_build_object('a', public.league_goals(test.get('l')::uuid), 'b', public.league_pending(test.get('l')::uuid), 'c', public.league_day(test.day(8))))::text))::text);
select 'dato: pantalla de la liga con veinte pilotos = ' || test.get('pesa') || ' bytes sin comprimir; resumen = ' || octet_length(public.league_mark(test.get('l')::uuid));
select test.ok(test.get('pesa')::int > 100 * octet_length(public.league_mark(test.get('l')::uuid)), 'preguntar si hay algo nuevo cuesta cien veces menos que descargarlo');
reset role;
