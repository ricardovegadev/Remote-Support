-- ============================================================================
-- Prueba Verificable de Aislamiento RLS — Remote Support 365 (Fase 1)
-- Ejecutar en Supabase SQL Editor DESPUÉS de aplicar:
--   supabase/migrations/20261129000000_rls_marketplace_isolation.sql
--
-- Esta prueba corre dentro de una transacción con ROLLBACK automático:
-- no modifica ni deja datos residuales en producción.
-- Si alguna aserción falla, PostgreSQL aborta con RAISE EXCEPTION.
-- ============================================================================

begin;

do $$
declare
  v_org_id uuid := '00000000-0000-4000-8000-000000000001';
  v_tech_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  v_tech_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
  v_t_unassigned_auth uuid := '11111111-1111-4111-8111-111111111101';
  v_t_unassigned_pending uuid := '11111111-1111-4111-8111-111111111102';
  v_t_tech_b uuid := '11111111-1111-4111-8111-111111111103';
  v_t_tech_a uuid := '11111111-1111-4111-8111-111111111104';
  v_visible_tickets integer;
  v_visible_other_or_unassigned integer;
  v_visible_messages_forbidden integer;
  v_pool_count integer;
  v_pool_pending_count integer;
  v_pool_pii_cols integer;
begin
  -- Asegurar organización y dos técnicos activos de prueba en auth.users/profiles/org_members
  insert into public.organizations (id, name, slug)
  values (v_org_id, 'Remote Support 365 HQ', 'rs365-hq')
  on conflict (id) do nothing;

  insert into auth.users (id, email, aud, role)
  values
    (v_tech_a, 'rls-test-tech-a@rs365.invalid', 'authenticated', 'authenticated'),
    (v_tech_b, 'rls-test-tech-b@rs365.invalid', 'authenticated', 'authenticated')
  on conflict (id) do nothing;

  insert into public.profiles (id, full_name, email, role)
  values
    (v_tech_a, 'Tech A RLS', 'rls-test-tech-a@rs365.invalid', 'technician'),
    (v_tech_b, 'Tech B RLS', 'rls-test-tech-b@rs365.invalid', 'technician')
  on conflict (id) do nothing;

  insert into public.organization_members (organization_id, user_id, full_name, email, member_type, role, status)
  values
    (v_org_id, v_tech_a, 'Tech A RLS', 'rls-test-tech-a@rs365.invalid', 'freelancer', 'technician', 'active'),
    (v_org_id, v_tech_b, 'Tech B RLS', 'rls-test-tech-b@rs365.invalid', 'freelancer', 'technician', 'active')
  on conflict do nothing;

  -- Sembrar 4 tickets de prueba:
  -- 1) Sin asignar + preautorizado (debe aparecer SOLO en get_unassigned_ticket_pool sin PII)
  -- 2) Sin asignar + pending (NO debe aparecer ni en tickets ni en pool)
  -- 3) Asignado a Tech B (INVISIBLE para Tech A)
  -- 4) Asignado a Tech A (VISIBLE para Tech A)
  insert into public.tickets (
    id, ticket_code, organization_id, organization_name, category, os_type, service_tier,
    client_name, client_email, rustdesk_id, problem_description,
    payment_status, status, assigned_to, assigned_technician_id, client_session_token
  ) values
    (
      v_t_unassigned_auth, 'RS-RLS1', v_org_id, 'Remote Support 365 HQ',
      'Problemas de Wi-Fi o red', 'Windows', 'Express $15',
      'Cliente Secreto Pool', 'secreto.pool@example.com', '111222333', 'No conecta a Wi-Fi',
      'authorized', 'ready_to_connect', null, null,
      repeat('a', 64)
    ),
    (
      v_t_unassigned_pending, 'RS-RLS2', v_org_id, 'Remote Support 365 HQ',
      'Configuración de impresoras', 'Windows', 'Express $15',
      'Cliente Pendiente', 'pendiente@example.com', '222333444', 'Impresora sin conexión',
      'pending', 'waiting_payment', null, null,
      repeat('b', 64)
    ),
    (
      v_t_tech_b, 'RS-RLS3', v_org_id, 'Remote Support 365 HQ',
      'Pantallazos azules (BSOD)', 'Windows', 'Avanzado $39',
      'Cliente de Tech B', 'cliente.techb@example.com', '333444555', 'BSOD diario',
      'authorized', 'in_progress', v_tech_b, v_tech_b,
      repeat('c', 64)
    ),
    (
      v_t_tech_a, 'RS-RLS4', v_org_id, 'Remote Support 365 HQ',
      'Windows lento o bajo rendimiento', 'Windows', 'Optimización $29',
      'Cliente de Tech A', 'cliente.techa@example.com', '444555666', 'Equipo muy lento',
      'authorized', 'in_progress', v_tech_a, v_tech_a,
      repeat('d', 64)
    );

  insert into public.ticket_messages (ticket_id, sender_role, message)
  values
    (v_t_unassigned_auth, 'client', 'Mensaje privado de ticket sin asignar'),
    (v_t_tech_b, 'client', 'Mensaje privado de ticket de Tech B'),
    (v_t_tech_a, 'client', 'Mensaje autorizado para Tech A');

  -- Verificar que la firma de get_unassigned_ticket_pool() no expone columnas PII
  select count(*) into v_pool_pii_cols
  from information_schema.parameters p
  join pg_proc pr on pr.proname = 'get_unassigned_ticket_pool'
  where p.specific_schema = 'public'
    and p.specific_name like 'get_unassigned_ticket_pool%'
    and p.parameter_name in ('client_name', 'client_email', 'rustdesk_id', 'problem_description', 'client_session_token');

  if v_pool_pii_cols <> 0 then
    raise exception 'FALLO RLS: get_unassigned_ticket_pool expone columnas PII (%)', v_pool_pii_cols;
  end if;

  -- Cambiar al rol authenticated simulando el JWT de Tech A
  perform set_config('request.jwt.claims', json_build_object(
    'sub', v_tech_a::text,
    'role', 'authenticated',
    'email', 'rls-test-tech-a@rs365.invalid'
  )::text, true);
  execute 'set local role authenticated';

  -- Aserción 1: Tech A solo ve su propio ticket en SELECT directo a public.tickets
  select count(*) into v_visible_tickets
  from public.tickets
  where id in (v_t_unassigned_auth, v_t_unassigned_pending, v_t_tech_b, v_t_tech_a);

  select count(*) into v_visible_other_or_unassigned
  from public.tickets
  where id in (v_t_unassigned_auth, v_t_unassigned_pending, v_t_tech_b);

  if v_visible_tickets <> 1 or v_visible_other_or_unassigned <> 0 then
    raise exception 'FALLO RLS tickets: Tech A vio % tickets (esperado 1) y % ajenos/sin asignar (esperado 0)',
      v_visible_tickets, v_visible_other_or_unassigned;
  end if;

  -- Aserción 2: Tech A NO ve mensajes de tickets sin asignar ni de Tech B
  select count(*) into v_visible_messages_forbidden
  from public.ticket_messages
  where ticket_id in (v_t_unassigned_auth, v_t_tech_b);

  if v_visible_messages_forbidden <> 0 then
    raise exception 'FALLO RLS ticket_messages: Tech A vio % mensajes prohibidos', v_visible_messages_forbidden;
  end if;

  -- Aserción 3: get_unassigned_ticket_pool devuelve SOLO el ticket preautorizado (NO el pending)
  select count(*) into v_pool_count
  from public.get_unassigned_ticket_pool()
  where id = v_t_unassigned_auth;

  select count(*) into v_pool_pending_count
  from public.get_unassigned_ticket_pool()
  where id = v_t_unassigned_pending;

  if v_pool_count <> 1 or v_pool_pending_count <> 0 then
    raise exception 'FALLO RLS pool: preautorizado=% (esperado 1), pending=% (esperado 0)',
      v_pool_count, v_pool_pending_count;
  end if;

  raise notice 'OK FASE 1 RLS ISOLATION: Tech A bloqueado de PII ajena/sin asignar, bloqueado de ticket_messages ajenos y bolsa restringida a payment_status=authorized sin PII.';
end $$;

rollback;
