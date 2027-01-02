-- Avisos de rendimiento de Supabase. No cambia ningún dato ni quién puede ver qué.

-- Índices para borrar una cuenta o un campeonato sin recorrer tablas enteras. Las claves que apuntan al catálogo
-- (coches y tramos) se quedan sin índice a propósito: el catálogo no se borra y cada índice encarece guardar un tiempo.
create index if not exists private_groups_created_by_idx on public.private_groups (created_by);
create index if not exists invitations_created_by_idx on public.invitations (created_by);
create index if not exists championships_created_by_idx on public.championships (created_by);
create index if not exists championship_entries_user_idx on public.championship_entries (user_id);
create index if not exists championship_results_user_idx on public.championship_results (user_id);
create index if not exists achievements_championship_idx on public.achievements (championship_id);
create index if not exists comments_championship_idx on public.comments (championship_id);
create index if not exists leagues_created_by_idx on public.leagues (created_by);
create index if not exists league_players_user_idx on public.league_players (user_id);
create index if not exists league_entries_user_idx on public.league_entries (user_id);
create index if not exists league_votes_user_idx on public.league_votes (user_id);
create index if not exists league_credits_user_idx on public.league_credits (user_id);
create index if not exists league_credits_day_idx on public.league_credits (day_id);
create index if not exists league_log_user_idx on public.league_log (user_id);

-- Quién llama se pregunta una vez por consulta y no una por fila. Se reescribe la regla que hay, tal cual está:
-- así no cabe copiarla mal.
do $$
declare p record;
begin
  for p in select tablename, policyname, qual, with_check from pg_policies
           where schemaname = 'public' and concat(qual, with_check) like '%auth.uid()%' and concat(qual, with_check) not ilike '%select auth.uid()%' loop
    execute format('alter policy %I on public.%I', p.policyname, p.tablename)
      || coalesce(' using (' || replace(p.qual, 'auth.uid()', '(select auth.uid())') || ')', '')
      || coalesce(' with check (' || replace(p.with_check, 'auth.uid()', '(select auth.uid())') || ')', '');
  end loop;
end $$;
