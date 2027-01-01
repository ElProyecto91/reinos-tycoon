-- Progresión para toda la tabla, objetivos, piezas ganadas y votación por mayoría.
\pset tuples_only on
\pset format unaligned
insert into auth.users (id, raw_user_meta_data) select test.uid(900 + i), jsonb_build_object('display_name', 'Piloto ' || i) from generate_series(1, 20) i;
insert into public.app_admins values (test.uid(901));
select test.at('2029-05-01 08:00:00+02');
set role authenticated;
select test.login(901);
select test.put('g9', public.create_group('Veinte')::text);
select test.denied(format('select public.create_league(%L, %L, 5, %L, %L)', test.get('g9'), 'Trampa', '2029-05-01', '{"vote":"nadie"}'), 'reglas_no_validas', 'una votación inventada no vale');
select test.denied(format('select public.create_league(%L, %L, 5, %L, %L)', test.get('g9'), 'Trampa', '2029-05-01', '{"goals":-1}'), 'reglas_no_validas', 'ni objetivos negativos');
select test.put('l', public.create_league(test.get('g9')::uuid, 'Veinte pilotos', 14, '2029-05-01',
  '{"garage":1,"wet":0,"prizes":[500,350,250,150,100,95,90,85,80,75],"rest":75,"goals":20,"vote":"mayoria"}')::text);
reset role;
insert into public.group_members (group_id, user_id) select test.get('g9')::uuid, test.uid(900 + i) from generate_series(1, 20) i on conflict do nothing;
insert into public.league_players (league_id, user_id) select test.get('l')::uuid, test.uid(900 + i) from generate_series(1, 20) i;
insert into public.league_cars (league_id, user_id, car_id) select test.get('l')::uuid, test.uid(900 + i), 'peugiot-208-r4' from generate_series(1, 20) i;

-- Una jornada entera de los veinte: el piloto i es más lento cuanto mayor es i, con algo de suerte. Uno de cada cuatro penaliza y uno de cada tres vuelve tocado.
create function test.full(d int) returns void language plpgsql security definer as $$
begin
  perform app.league_tick(test.get('l')::uuid);
  insert into public.league_attempts (day_id, user_id, n, car_id, tyre, status, drive_ms, penalty_ms, splits_ms, wear_start, wear_end, started_at, submitted_at)
  select test.day(d), test.uid(900 + i), k, 'peugiot-208-r4', 'asfalto', 'valido', 50000 + i * 400 + ((i * 7919 + d * 104729 + k * 1299709) % 3000), case when (i + d) % 4 = 0 then 2000 else 0 end, '{1,2,3}',
         test.wear(), test.wear(case when (i + d) % 3 = 0 then '{"motor":40}'::jsonb else '{}' end), app.clock(), app.clock()
    from generate_series(1, 20) i, generate_series(1, 3) k;
end $$;
create function test.median() returns numeric language sql volatile security definer as
$$ select percentile_cont(0.5) within group (order by app.balance(test.get('l')::uuid, test.uid(900 + i))) from generate_series(1, 20) i $$;

select test.full(1);
select test.at('2029-05-02 08:00:00+02');
select app.league_tick(test.get('l')::uuid) \g /dev/null
select test.ok((select min(app.balance(test.get('l')::uuid, test.uid(900 + i))) >= 100 from generate_series(1, 20) i), 'tras un día completo, hasta el último puede pagar una mejora');
select 'dato: mediana tras la primera jornada = ' || test.median();
set role authenticated;
select test.login(920);
select test.ok(public.league_upgrade(test.get('l')::uuid, 'peugiot-208-r4', 'motor') = 1, 'y la compra el segundo día');
select test.ok((select jsonb_array_length(g -> 'goals') = 3 and (g ->> 'full_days')::int = 1 from public.league_goals(test.get('l')::uuid) g), 've sus tres objetivos y cuántas jornadas completas lleva');
select test.login(501);
select test.denied(format('select public.league_goals(%L)', test.get('l')), 'sin_permiso', 'nadie de fuera los consulta');
reset role;
select test.ok((select count(distinct user_id) between 8 and 19 from public.league_credits where league_id = test.get('l')::uuid and kind = 'objetivo'), 'los objetivos se ganan, no se regalan');

-- Trece jornadas más.
do $$ begin
  for d in 2..14 loop
    perform test.full(d);
    perform test.at(format('2029-05-%s 08:00:00+02', lpad((d + 1)::text, 2, '0')));
    perform app.league_tick(test.get('l')::uuid);
    if d = 7 then
      perform test.ok((select bool_and('focos' = any (extras)) from public.league_players where league_id = test.get('l')::uuid), 'en la primera semana todos estrenan una pieza');
    end if;
  end loop;
end $$;
select test.ok((select bool_and(extras @> '{focos,pinzas,banderin}') from public.league_players where league_id = test.get('l')::uuid), 'y en la segunda, otras dos');
select 'dato: mediana ganada en catorce jornadas = ' || test.median() || ', quien más = ' || (select max(app.balance(test.get('l')::uuid, test.uid(900 + i))) from generate_series(1, 20) i);
select test.ok((select bool_and(n > 0) from (select count(*) filter (where detail ->> 'goal' = 'progreso') as n from public.league_credits where league_id = test.get('l')::uuid and kind = 'objetivo' group by user_id) x), 'todo el mundo mejora alguna vez respecto al líder');

-- Corregir una jornada pasada rehace también las siguientes, y repetirlo no mueve nada.
set role authenticated;
select test.login(901);
select test.denied(format('select public.league_extra(%L, %L)', test.get('l'), 'focos'), 'liga_cerrada', 'acabada la liga no se compra nada');
reset role;
select id as malo from public.league_attempts where day_id = test.day(13) and user_id = test.uid(901) order by total_ms limit 1 \gset
set role authenticated;
select public.review_league_attempt(:'malo', 'no_valido') \g /dev/null
reset role;
select count(*) as movs from public.league_credits \gset
set role authenticated;
select public.review_league_attempt(:'malo', 'no_valido') \g /dev/null
reset role;
select test.ok((select count(*) = :movs from public.league_credits), 'repetir una corrección con objetivos no mueve nada');
select test.ok((select bool_and(e.credits is not distinct from s.total) from public.league_entries e join public.league_days d on d.id = e.day_id
  left join lateral (select sum(amount) as total from public.league_credits c where c.day_id = e.day_id and c.user_id = e.user_id) s on true
  where d.league_id = test.get('l')::uuid and e.credits is not null), 'lo que dice cada jornada es lo que se pagó');

-- Mayoría: cuatro pilotos, uno no aparece.
select test.at('2029-07-01 09:00:00+02');
set role authenticated;
select test.login(901);
select test.put('l', public.create_league(test.get('g9')::uuid, 'Mayoría', 4, '2029-07-01', '{"garage":1,"wet":0,"vote":"mayoria"}')::text);
select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.login(902); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.login(903); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.login(904); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.login(901);
select test.denied(format('select public.league_vote(%L, true)', test.day(1)), 'faltan_intentos', 'sin acabar no se vota');
select test.lap(1, 'peugiot-208-r4', 55000), test.lap(1, 'peugiot-208-r4', 55100), test.lap(1, 'peugiot-208-r4', 55200) \g /dev/null
select test.ok(not public.league_vote(test.day(1), true), 'un sí de cuatro no basta');
select test.login(902);
select test.lap(1, 'peugiot-208-r4', 55000), test.lap(1, 'peugiot-208-r4', 55100), test.lap(1, 'peugiot-208-r4', 55200) \g /dev/null
select test.ok(not public.league_vote(test.day(1), true), 'la mitad justa, tampoco');
select test.login(903);
select test.lap(1, 'peugiot-208-r4', 55000), test.lap(1, 'peugiot-208-r4', 55100), test.lap(1, 'peugiot-208-r4', 55200) \g /dev/null
select test.ok(not public.league_vote(test.day(1), true), 'por la mañana se espera a quien falta, aunque haya mayoría');
select test.at('2029-07-01 11:59:00+02');
select public.league_state(test.get('l')::uuid) \g /dev/null
select test.ok((select status = 'abierta' from public.league_days where id = test.day(1)), 'un minuto antes del mediodía sigue abierta');
select test.at('2029-07-01 12:00:00+02');
select public.league_state(test.get('l')::uuid) \g /dev/null
select test.ok((select string_agg(status, ',' order by n) = 'cerrada,abierta,pendiente,pendiente' from public.league_days where league_id = test.get('l')::uuid), 'a mediodía se adelanta sola');
select test.ok((select closed_by = 'votacion' from public.league_days where id = test.day(1)) and (select closes_at = '2029-07-03 00:00:00+02' from public.league_days where id = test.day(2)), 'la siguiente conserva su cierre');
select test.login(904);
select test.ok(test.lap(2, 'peugiot-208-r4', 56000) = 'valido', 'quien faltó corre la segunda');
reset role;
select test.denied('set role authenticated; select app.give_items(test.get(''l'')::uuid)', 'permission denied', 'nadie se regala piezas');
