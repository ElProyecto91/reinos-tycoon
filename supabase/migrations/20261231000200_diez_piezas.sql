-- Rally Canarias · el daño pasa de cuatro a diez piezas, las mismas en campeonatos y ligas.

create function app.parts() returns text[] language sql immutable set search_path = '' as
$$ select array['motor','transmision','suspension_del','suspension_tra','direccion','frenos_del','frenos_tra','neumaticos','radiador','carroceria'] $$;

create function app.new_wear() returns jsonb language sql immutable set search_path = '' as
$$ select jsonb_object_agg(p, 0) from unnest(app.parts()) p $$;

create or replace function app.clean_wear(w jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare part text; v numeric; res jsonb := '{}';
begin
  if w is null or jsonb_typeof(w) <> 'object' then return null; end if;
  foreach part in array app.parts() loop
    if jsonb_typeof(w -> part) is distinct from 'number' then return null; end if;
    v := (w ->> part)::numeric;
    res := res || jsonb_build_object(part, least(100, greatest(0, round(v)))::int);
  end loop;
  return res;
end $$;

-- Lo guardado con cuatro piezas: el cambio es la transmisión y la suspensión se reparte entre los dos ejes.
create function app.split_wear(w jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select case when w is null or w ? 'transmision' then w else app.new_wear() || jsonb_build_object(
    'motor', w -> 'motor', 'direccion', w -> 'direccion', 'transmision', w -> 'cambio', 'suspension_del', w -> 'suspension', 'suspension_tra', w -> 'suspension') end $$;
alter table public.championship_entries alter column wear set default app.new_wear();
update public.championship_entries set wear = app.split_wear(wear);
update public.stage_attempts set wear_start = app.split_wear(wear_start), wear_end = app.split_wear(wear_end) where wear_start is not null or wear_end is not null;
drop function app.split_wear(jsonb);

-- En el tramo no hay taller: nada puede llegar mejor de lo que salió. Devuelve el estado corregido y si cuadraba.
create function app.merge_wear(p_start jsonb, p_end jsonb, out wear jsonb, out ok boolean)
language plpgsql immutable set search_path = '' as $$
declare part text;
begin
  wear := app.clean_wear(p_end);
  ok := wear is not null;
  if not ok then wear := p_start; return; end if;
  foreach part in array app.parts() loop
    if (wear ->> part)::int < (p_start ->> part)::int then
      ok := false;
      wear := wear || jsonb_build_object(part, (p_start ->> part)::int);
    end if;
  end loop;
end $$;

create or replace function public.submit_attempt(p_id uuid, p_drive_ms int, p_penalty_ms int, p_splits_ms int[], p_flags text[] default '{}', p_wear jsonb default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare a public.stage_attempts; cs public.championship_stages; champ_status text; bad text[]; new_status text; v_flags text[]; v_wear jsonb; v_ok boolean; elapsed numeric;
begin
  select * into a from public.stage_attempts where id = p_id and user_id = auth.uid() for update;
  if not found or not app.is_member(a.group_id) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if a.status <> 'en_curso' then
    -- Reenvío tras un corte de red: se acepta sin cambiar nada.
    if a.drive_ms = p_drive_ms and a.penalty_ms = p_penalty_ms then return a.status; end if;
    raise exception 'intento_ya_enviado';
  end if;
  select * into cs from public.championship_stages where id = a.championship_stage_id;
  select status into champ_status from public.championships where id = cs.championship_id;
  -- 24 h de margen para quien corrió sin conexión.
  if champ_status = 'finalizado' or now() > cs.closes_at + interval '24 hours' then raise exception 'fuera_de_plazo'; end if;

  v_flags := coalesce((select array_agg(left(f, 40)) from unnest(p_flags[1:10]) f), '{}');
  bad := app.check_times(a.stage_id, a.car_id, p_drive_ms, p_penalty_ms, p_splits_ms);
  -- El reloj del servidor no se puede acelerar desde el cliente.
  elapsed := extract(epoch from (clock_timestamp() - a.started_at)) * 1000;
  if elapsed + 1000 < p_drive_ms then bad := bad || 'reloj_acelerado'::text; end if;
  if elapsed > p_drive_ms + 15 * 60000 then v_flags := v_flags || 'envio_tardio'::text; end if;
  if a.damage <> 'no' then
    select m.wear, m.ok into v_wear, v_ok from app.merge_wear(a.wear_start, p_wear) m;
    if not v_ok then v_flags := v_flags || 'danos_incoherentes'::text; end if;
    update public.championship_entries e
       set service_min = 20,
           wear = (select jsonb_object_agg(k, greatest((e.wear ->> k)::int, (v_wear ->> k)::int)) from unnest(app.parts()) k)
     where e.championship_id = cs.championship_id and e.user_id = a.user_id;
  end if;
  new_status := case when cardinality(bad) > 0 then 'no_valido' when cardinality(v_flags) > 0 then 'revision' else 'valido' end;
  update public.stage_attempts
     set drive_ms = p_drive_ms, penalty_ms = p_penalty_ms, splits_ms = p_splits_ms, wear_end = v_wear,
         flags = bad || v_flags, status = new_status, submitted_at = now()
   where id = p_id;
  return new_status;
end $$;

create or replace function public.repair_car(p_champ uuid, p_part text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.championship_entries; per_point numeric; worn int; fixed int;
begin
  -- Minutos por punto; los mismos que enseña ChampionshipPage.tsx.
  per_point := case p_part when 'motor' then 0.2 when 'transmision' then 0.16 when 'suspension_del' then 0.1 when 'suspension_tra' then 0.1 when 'direccion' then 0.12
    when 'frenos_del' then 0.06 when 'frenos_tra' then 0.06 when 'neumaticos' then 0.04 when 'radiador' then 0.08 when 'carroceria' then 0.06 end;
  if per_point is null then raise exception 'estado_no_valido'; end if;
  select * into e from public.championship_entries where championship_id = p_champ and user_id = auth.uid() for update;
  if not found or not coalesce(app.is_member(app.champ_group(p_champ)), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if not exists (select 1 from public.championships where id = p_champ and status = 'publicado') then raise exception 'estado_no_valido'; end if;
  worn := (e.wear ->> p_part)::int;
  if worn = 0 then return e.wear; end if;
  fixed := least(worn, floor(e.service_min / per_point))::int;
  if fixed <= 0 then raise exception 'sin_tiempo_asistencia'; end if;
  update public.championship_entries
     set wear = wear || jsonb_build_object(p_part, worn - fixed),
         service_min = greatest(0, service_min - ceil(fixed * per_point))::int
   where championship_id = p_champ and user_id = auth.uid()
  returning wear into e.wear;
  return e.wear;
end $$;

-- La inscripción la crea quien juega, con su rol: necesita poder calcular el valor por defecto.
revoke execute on function app.clean_wear(jsonb), app.merge_wear(jsonb, jsonb) from public, anon, authenticated;
revoke execute on function app.parts(), app.new_wear() from public, anon;
grant execute on function app.parts(), app.new_wear() to authenticated;
