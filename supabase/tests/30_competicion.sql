-- Hora, daños, asistencia, fantasmas, comentarios, duelo y estadísticas.
\pset tuples_only on
\pset format unaligned

insert into auth.users (id, raw_user_meta_data) values
  (test.uid(401), '{"display_name":"Jefa"}'), (test.uid(402), '{"display_name":"Nira"}'), (test.uid(403), '{"display_name":"Yeray"}'), (test.uid(404), '{"display_name":"Fuera"}');
insert into public.app_admins values (test.uid(401));
set role authenticated;
select test.login(401);
select test.put('g4', public.create_group('Sala de daños')::text);
select test.put('i4', public.create_invitation(test.get('g4')::uuid, 5, 24));
select test.login(402); select public.redeem_invitation(test.get('i4')) is not null;
select test.login(403); select public.redeem_invitation(test.get('i4')) is not null;

---------------------------------------------------------------- campeonato nocturno con daños
select test.login(401);
insert into public.championships (group_id, name, damage) values (test.get('g4')::uuid, 'Copa de noche', 'reales');
select test.put('c4', (select id::text from public.championships where name = 'Copa de noche'));
insert into public.championship_stages (championship_id, stage_id, position, max_attempts, hour, closes_at) values
  (test.get('c4')::uuid, 'valleseco-artenara', 1, 3, 'noche', now() + interval '7 days'),
  (test.get('c4')::uuid, 'las-palmas', 2, 2, 'tarde', now() + interval '7 days');
select test.put('s1', (select id::text from public.championship_stages where championship_id = test.get('c4')::uuid and position = 1));
select test.put('s2', (select id::text from public.championship_stages where championship_id = test.get('c4')::uuid and position = 2));
select test.denied(format('insert into public.championship_stages (championship_id, stage_id, position, hour, closes_at) values (%L, %L, 3, %L, now() + interval ''1 day'')', test.get('c4'), 'las-palmas', 'alba'), 'check constraint', 'no hay horas inventadas');
select public.publish_championship(test.get('c4')::uuid);
select test.denied($$update public.championships set damage = 'no'$$, 'permission denied', 'los daños no se cambian a mitad');

select test.login(402);
insert into public.championship_entries (championship_id, car_id) values (test.get('c4')::uuid, 'peugiot-208-r4');
select test.denied($$update public.championship_entries set wear = '{}'$$, 'permission denied', 'nadie se arregla el coche a mano');
select test.denied($$update public.championship_entries set service_min = 20$$, 'permission denied', 'ni se da más minutos');
select test.ok(test.affected($$update public.championship_entries set car_id = 'skoba-favia-r2'$$) = 1, 'antes de correr se puede cambiar de coche');
update public.championship_entries set car_id = 'peugiot-208-r4';
select test.put('x1', public.start_attempt(test.get('s1')::uuid)::text);
select test.ok((select hour = 'noche' and damage = 'reales' and wear_start ->> 'motor' = '0' from public.stage_attempts where id = test.get('x1')::uuid), 'el intento lleva hora, daños y estado del coche');
select test.denied($$update public.championship_entries set car_id = 'skoba-favia-r2'$$, 'coche_bloqueado', 'después de salir ya no se cambia de coche');
reset role;
update public.stage_attempts set started_at = now() - interval '11 minutes' where status = 'en_curso';
set role authenticated;
select test.login(402);
select test.ok(public.submit_attempt(test.get('x1')::uuid, 600000, 0, test.splits(600000), '{}', '{"motor":75,"transmision":0,"suspension_del":80,"suspension_tra":0,"direccion":10,"frenos_del":0,"frenos_tra":0,"neumaticos":0,"radiador":0,"carroceria":0}') = 'valido', 'envía tiempo y daños');
select test.ok((select wear = '{"motor":75,"transmision":0,"suspension_del":80,"suspension_tra":0,"direccion":10,"frenos_del":0,"frenos_tra":0,"neumaticos":0,"radiador":0,"carroceria":0}' and service_min = 20 from public.championship_entries where user_id = test.uid(402)), 'el coche queda como llegó');

select test.ok(public.repair_car(test.get('c4')::uuid, 'motor') ->> 'motor' = '0', 'la asistencia repara el motor en 15 minutos');
select test.ok((select service_min from public.championship_entries where user_id = test.uid(402)) = 5, 'quedan 5 minutos');
select test.ok(public.repair_car(test.get('c4')::uuid, 'suspension_del') ->> 'suspension_del' = '30', 'con 5 minutos la suspensión solo se arregla en parte');
select test.denied(format('select public.repair_car(%L, %L)', test.get('c4'), 'direccion'), 'sin_tiempo_asistencia', 'sin minutos no hay reparación');
select test.denied(format('select public.repair_car(%L, %L)', test.get('c4'), 'ruedas'), 'estado_no_valido', 'parte inventada');
select test.login(403);
select test.denied(format('select public.repair_car(%L, %L)', test.get('c4'), 'motor'), 'sin_permiso', 'sin inscripción no hay asistencia');

select test.login(402);
select test.put('x2', public.start_attempt(test.get('s2')::uuid)::text);
select test.ok((select wear_start = '{"motor":0,"transmision":0,"suspension_del":30,"suspension_tra":0,"direccion":10,"frenos_del":0,"frenos_tra":0,"neumaticos":0,"radiador":0,"carroceria":0}' from public.stage_attempts where id = test.get('x2')::uuid), 'los daños sin reparar pasan al tramo siguiente');
reset role;
update public.stage_attempts set started_at = now() - interval '11 minutes' where status = 'en_curso';
set role authenticated;
select test.login(402);
select test.ok(public.submit_attempt(test.get('x2')::uuid, 600000, 0,
  (select array_agg((600000::bigint * i / n)::int order by i) from (select splits n from public.stages where id = 'las-palmas') t, generate_series(1, n) i),
  '{}', '{"motor":0,"transmision":0,"suspension_del":30,"suspension_tra":0,"direccion":0,"frenos_del":0,"frenos_tra":0,"neumaticos":0,"radiador":0,"carroceria":0}') = 'revision', 'un coche que se arregla solo queda en revisión');
select test.ok((select flags = '{danos_incoherentes}' and wear_end ->> 'direccion' = '10' from public.stage_attempts where id = test.get('x2')::uuid), 'y no gana nada con ello');

-- Versión anterior del juego: no manda daños, pero su tiempo se recibe.
select test.put('x3', public.start_attempt(test.get('s1')::uuid)::text);
reset role;
update public.stage_attempts set started_at = now() - interval '11 minutes' where status = 'en_curso';
set role authenticated;
select test.login(402);
select test.ok(public.submit_attempt(test.get('x3')::uuid, 590000, 0, test.splits(590000)) = 'revision', 'sin informe de daños queda en revisión');

---------------------------------------------------------------- fantasmas
select test.denied(format('select public.save_ghost(%L, %L)', test.get('x1'), '<script>'), 'repeticion_no_valida', 'una repetición solo lleva datos');
select test.ok(public.save_ghost(test.get('x1')::uuid, 'gz:abc+/=', '{"body":"#ffffff"}'), 'guarda su fantasma');
select test.ok(public.save_ghost(test.get('x3')::uuid, 'gz:def', '{}'), 'uno mejor lo sustituye');
select test.ok((select count(*) = 1 and min(data) = 'gz:def' from public.race_ghosts), 'solo se conserva el mejor');
select test.ok(not public.save_ghost(test.get('x1')::uuid, 'gz:abc', '{}'), 'uno peor no se guarda');
select test.login(403);
select test.ok((select count(*) from public.race_ghosts) = 1, 'los compañeros de sala lo ven');
select test.denied(format('select public.save_ghost(%L, %L)', test.get('x3'), 'gz:mio'), 'sin_permiso', 'nadie sube el fantasma de otro');
select test.login(404);
select test.ok((select count(*) from public.race_ghosts) = 0, 'los de fuera no');

---------------------------------------------------------------- mejores tiempos, duelo y estadísticas
select test.login(403);
select test.ok(public.submit_free_attempt(test.uid(881), test.get('g4')::uuid, 'valleseco-artenara', 'toyoda-yariz-r2', 'seco', 'asfalto', 580000, 10000, test.splits(580000)) = 'valido', 'Yeray entrena');
select test.ok((select string_agg(display_name || ':' || total_ms || ':' || has_ghost || ':' || cardinality(splits_ms), ',' order by total_ms, display_name)
  from public.stage_best(test.get('g4')::uuid, 'valleseco-artenara')) = 'Nira:590000:true:16,Yeray:590000:false:16', 'mejores tiempos con parciales y repetición');
select test.ok((select count(*) = 1 and min(a_ms) = 590000 and min(b_ms) = 590000 from public.duel(test.get('g4')::uuid, test.uid(402), test.uid(403))), 'el duelo compara los tramos que han corrido los dos');
select test.login(401);
select public.review_attempt(test.get('x3')::uuid, 'valido');
select public.finalize_championship(test.get('c4')::uuid);
select test.ok((select titles = 1 and podiums = 1 and stage_wins = 2 and attempts = 3 and clean = 3 and records = 2 from public.group_stats(test.get('g4')::uuid) where display_name = 'Nira'), 'estadísticas de Nira');
select test.ok((select titles = 0 and attempts = 1 and clean = 0 and km > 10 from public.group_stats(test.get('g4')::uuid) where display_name = 'Yeray'), 'estadísticas de Yeray');
select test.ok((select count(*) from public.group_stats(test.get('g4')::uuid)) = 3, 'sale toda la sala');
select test.login(402);
select test.denied(format('select public.repair_car(%L, %L)', test.get('c4'), 'suspension_del'), 'estado_no_valido', 'acabado el campeonato se cierra la asistencia');
select test.login(404);
select test.denied(format('select * from public.group_stats(%L)', test.get('g4')), 'sin_permiso', 'un extraño no ve estadísticas');
select test.denied(format('select * from public.duel(%L, %L, %L)', test.get('g4'), test.uid(402), test.uid(403)), 'sin_permiso', 'ni duelos');
select test.denied(format('select * from public.stage_best(%L, %L)', test.get('g4'), 'valleseco-artenara'), 'sin_permiso', 'ni mejores tiempos');

---------------------------------------------------------------- comentarios
select test.denied(format('select public.post_comment(%L, null, %L)', test.get('g4'), 'hola'), 'sin_permiso', 'un extraño no escribe en la sala');
select test.login(402);
select test.put('m1', public.post_comment(test.get('g4')::uuid, null, '  ¡Vaya tramo!  ')::text);
select test.ok((select body from public.comments where id = test.get('m1')::uuid) = '¡Vaya tramo!', 'escribe en la sala');
select test.ok(public.post_comment(test.get('g4')::uuid, test.get('c4')::uuid, 'Enhorabuena') is not null, 'comenta un campeonato');
select test.denied(format('select public.post_comment(%L, %L, %L)', test.get('g4'), test.get('c'), 'colado'), 'sin_permiso', 'no comenta campeonatos de otra sala');
select test.denied(format('select public.post_comment(%L, null, %L)', test.get('g4'), '   '), 'check constraint', 'los mensajes vacíos no valen');
select test.denied(format('select public.post_comment(%L, null, %L)', test.get('g4'), repeat('a', 301)), 'check constraint', 'ni los larguísimos');
select test.denied(format('insert into public.comments (group_id, user_id, body) values (%L, %L, %L)', test.get('g4'), test.uid(403), 'suplantado'), 'permission denied', 'nadie escribe en nombre de otro');
select test.denied(format('do $x$ begin for i in 1..9 loop perform public.post_comment(%L, null, %L); end loop; end $x$', test.get('g4'), 'spam'), 'demasiados_mensajes', 'hay un límite por minuto');
select test.login(403);
select test.ok((select count(*) from public.comments) = 2, 'los compañeros los leen');
select test.denied(format('select public.delete_comment(%L)', test.get('m1')), 'sin_permiso', 'nadie borra lo de otro');
select test.login(401);
select public.delete_comment(test.get('m1')::uuid);
select test.ok((select count(*) from public.comments) = 1, 'quien administra sí puede');
select test.login(404);
select test.ok((select count(*) from public.comments) = 0, 'un extraño no lee la charla');
reset role;
set role anon;
select test.denied('select * from public.comments', 'permission denied', 'sin sesión no se leen comentarios');
select test.denied(format('select public.group_stats(%L)', test.uid(1)), 'permission denied', 'ni estadísticas');
reset role;
