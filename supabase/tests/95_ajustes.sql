-- Los permisos se comprueban en las demás pruebas, que corren con las reglas ya reescritas. Aquí, que no quede ninguna atrás.
\pset tuples_only on
\pset format unaligned
reset role;
select test.ok(not exists (select 1 from pg_policies where schemaname = 'public'
  and regexp_replace(concat(qual, ' ', with_check), '\( SELECT auth\.uid\(\) AS uid\)', '', 'g') like '%auth.uid()%'), 'ninguna regla pregunta quién llama una vez por fila');
select test.ok((select count(*) from pg_policies where schemaname = 'public' and concat(qual, with_check) like '%SELECT auth.uid() AS uid%') = 11, 'y son las once de antes');
select test.ok((select array_agg(distinct c.confrelid::regclass::text order by c.confrelid::regclass::text) from pg_constraint c
  where c.contype = 'f' and c.connamespace = 'public'::regnamespace and not exists (select 1 from pg_index i
    where i.indrelid = c.conrelid and (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(c.conkey)] @> c.conkey)) = '{cars,sprints,stages}', 'solo el catálogo queda sin índice');
