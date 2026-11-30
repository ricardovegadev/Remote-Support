-- ============================================================================
-- Remote Support 365 — Fase 1: Blindaje RLS Marketplace & Bolsa Preautorizada
-- Archivo: supabase/migrations/20261129000000_rls_marketplace_isolation.sql
--
-- OBJETIVO:
--   1. Impedir que un miembro con rol 'technician' lea PII (client_name,
--      client_email, client_birth_date, rustdesk_id, problem_description) o
--      mensajes (ticket_messages) de tickets sin asignar o asignados a otro
--      técnico.
--   2. Exponer la bolsa de tickets disponibles EXCLUSIVAMENTE mediante la RPC
--      SECURITY DEFINER `public.get_unassigned_ticket_pool()`, devolviendo solo
--      tickets con `payment_status = 'authorized'` y `status = 'ready_to_connect'`
--      y ÚNICAMENTE metadatos no-PII (categoría, SO, tier/precio, prioridad).
--   3. Restringir `public.claim_ticket_atomically` para que solo permita tomar
--      tickets sin asignar con `payment_status = 'authorized'`, liberando la
--      PII del cliente únicamente tras la aceptación atómica.
--
-- INSTRUCCIÓN:
--   Haz respaldo en Supabase antes de aplicar este archivo manualmente en el
--   SQL Editor. La migración es 100% idempotente.
-- ============================================================================

create or replace function public.is_org_staff_manager(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null and (
    exists (
      select 1
      from public.organization_members om
      where om.organization_id = p_org_id
        and om.user_id = auth.uid()
        and om.status = 'active'
        and om.role in ('owner', 'admin', 'supervisor')
    )
    or exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role = 'admin'
    )
  );
$$;

revoke all on function public.is_org_staff_manager(uuid) from public, anon;
grant execute on function public.is_org_staff_manager(uuid) to authenticated;

-- 1. Endurecer lectura directa de `public.tickets` para miembros autenticados:
--    - owner / admin / supervisor activos -> visibilidad completa de la organización
--    - technician -> SOLO tickets asignados explícitamente a auth.uid()
drop policy if exists "tickets_org_member_all" on public.tickets;
drop policy if exists "tickets_select_org_members" on public.tickets;
create policy "tickets_select_org_members" on public.tickets
  for select to authenticated
  using (
    organization_id is not null
    and (
      public.is_org_staff_manager(organization_id)
      or (
        public.is_org_member(organization_id)
        and (
          assigned_to = (select auth.uid())
          or assigned_technician_id = (select auth.uid())
        )
      )
    )
  );

-- 2. Endurecer lectura e inserción de `public.ticket_messages`:
--    - Un técnico NO puede leer ni escribir mensajes en tickets sin asignar o
--      asignados a otro técnico.
drop policy if exists "ticket_messages_org_member_all" on public.ticket_messages;
drop policy if exists "ticket_messages_org_member_select" on public.ticket_messages;
drop policy if exists "ticket_messages_org_member_insert" on public.ticket_messages;

create policy "ticket_messages_org_member_select" on public.ticket_messages
  for select to authenticated using (
    exists (
      select 1
      from public.tickets t
      where t.id = ticket_messages.ticket_id
        and t.organization_id is not null
        and (
          public.is_org_staff_manager(t.organization_id)
          or (
            public.is_org_member(t.organization_id)
            and (
              t.assigned_to = (select auth.uid())
              or t.assigned_technician_id = (select auth.uid())
            )
          )
        )
    )
  );

create policy "ticket_messages_org_member_insert" on public.ticket_messages
  for insert to authenticated with check (
    sender_role = 'technician'
    and exists (
      select 1
      from public.tickets t
      where t.id = ticket_messages.ticket_id
        and t.organization_id is not null
        and (
          public.is_org_staff_manager(t.organization_id)
          or (
            public.is_org_member(t.organization_id)
            and (
              t.assigned_to = (select auth.uid())
              or t.assigned_technician_id = (select auth.uid())
            )
          )
        )
    )
  );

-- 3. Endurecer lectura de `public.remote_sessions`:
--    - Un técnico solo ve sesiones propias o vinculadas a sus tickets asignados.
drop policy if exists "remote_sessions_select_members" on public.remote_sessions;
create policy "remote_sessions_select_members" on public.remote_sessions
  for select to authenticated
  using (
    organization_id is not null
    and (
      public.is_org_staff_manager(organization_id)
      or (
        public.is_org_member(organization_id)
        and (
          technician_id = (select auth.uid())
          or exists (
            select 1
            from public.tickets t
            where t.id = remote_sessions.ticket_id
              and (
                t.assigned_to = (select auth.uid())
                or t.assigned_technician_id = (select auth.uid())
              )
          )
        )
      )
    )
  );

-- 4. Bolsa segura de tickets sin asignar (SOLO preautorizados, CERO PII):
--    Expone únicamente metadatos operativos necesarios para decidir si aceptar.
create or replace function public.get_unassigned_ticket_pool()
returns table (
  id uuid,
  organization_id uuid,
  organization_name text,
  ticket_code text,
  category text,
  os_type text,
  service_tier text,
  price_usd numeric,
  priority text,
  status text,
  payment_status text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    t.id,
    t.organization_id,
    t.organization_name,
    t.ticket_code,
    t.category,
    t.os_type,
    t.service_tier,
    case
      when t.service_tier ilike '%39%' then 39::numeric
      when t.service_tier ilike '%29%' then 29::numeric
      else 15::numeric
    end as price_usd,
    t.priority,
    t.status,
    t.payment_status,
    t.created_at
  from public.tickets t
  where auth.uid() is not null
    and t.organization_id is not null
    and public.is_org_member(t.organization_id)
    and t.assigned_to is null
    and t.assigned_technician_id is null
    and t.anonymized_at is null
    and t.status = 'ready_to_connect'
    and t.payment_status = 'authorized'
  order by t.created_at asc;
$$;

revoke all on function public.get_unassigned_ticket_pool() from public, anon;
grant execute on function public.get_unassigned_ticket_pool() to authenticated;

-- 5. Endurecer `claim_ticket_atomically`:
--    Solo permite reclamar tickets sin asignar que tengan preautorización
--    confirmada (`payment_status = 'authorized'`) y estado `ready_to_connect`.
--    La PII del cliente se entrega en el resultado únicamente tras la toma atómica.
create or replace function public.claim_ticket_atomically(
  p_ticket_id uuid,
  p_tech_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_caller_id uuid := auth.uid();
  v_tech_name text;
  v_tech_specialty text;
  v_specialties text[];
  v_target_os text;
  v_ticket public.tickets%rowtype;
begin
  if v_caller_id is null then
    return jsonb_build_object(
      'claimed', false,
      'reason', 'Sesión autenticada requerida para reclamar tickets.'
    );
  end if;

  if p_tech_id is distinct from v_caller_id then
    if not exists (
      select 1
      from public.tickets t
      join public.organization_members om
        on om.organization_id = t.organization_id
      where t.id = p_ticket_id
        and om.user_id = v_caller_id
        and om.status = 'active'
        and om.role in ('owner', 'admin', 'supervisor')
    ) then
      return jsonb_build_object(
        'claimed', false,
        'reason', 'Solo puedes asignarte tickets a tu propia cuenta de especialista.'
      );
    end if;
  end if;

  select
    coalesce(tp.full_name, p.full_name, 'Técnico Asignado'),
    coalesce(array_to_string(tp.specialties, ' · '), p.specialty, 'Especialista Verificado'),
    coalesce(tp.specialties, '{}'::text[])
  into v_tech_name, v_tech_specialty, v_specialties
  from public.profiles p
  left join public.technician_profiles tp on tp.user_id = p.id
  where p.id = p_tech_id;

  select os_type into v_target_os
  from public.tickets
  where id = p_ticket_id;

  if v_target_os = 'Mac' and coalesce(array_length(v_specialties, 1), 0) > 0 and not ('Soporte macOS' = any(v_specialties)) then
    return jsonb_build_object(
      'claimed', false,
      'reason', 'Este ticket requiere un técnico con especialidad en Soporte macOS.'
    );
  end if;

  if v_target_os = 'Linux' and coalesce(array_length(v_specialties, 1), 0) > 0 and not ('Soporte Linux & Servidores' = any(v_specialties)) then
    return jsonb_build_object(
      'claimed', false,
      'reason', 'Este ticket requiere un técnico con especialidad en Soporte Linux & Servidores.'
    );
  end if;

  update public.tickets
  set
    assigned_to = p_tech_id,
    assigned_technician_id = p_tech_id,
    assigned_technician_name = coalesce(v_tech_name, 'Técnico Asignado'),
    assigned_technician_specialty = coalesce(v_tech_specialty, 'Especialista Verificado'),
    status = 'in_progress',
    claimed_at = now()
  where id = p_ticket_id
    and assigned_to is null
    and assigned_technician_id is null
    and anonymized_at is null
    and payment_status = 'authorized'
    and status = 'ready_to_connect'
    and exists (
      select 1
      from public.organization_members om
      where om.user_id = v_caller_id
        and om.organization_id = tickets.organization_id
        and om.status = 'active'
        and om.role in ('owner', 'admin', 'supervisor', 'technician')
    )
  returning * into v_ticket;

  if not found then
    return jsonb_build_object(
      'claimed', false,
      'reason', 'El ticket ya fue asignado a otro técnico, no está preautorizado o no está disponible para despacho.'
    );
  end if;

  return jsonb_build_object(
    'claimed', true,
    'ticket', to_jsonb(v_ticket) - 'client_session_token'
  );
end;
$$;

revoke all on function public.claim_ticket_atomically(uuid, uuid) from public, anon;
grant execute on function public.claim_ticket_atomically(uuid, uuid) to authenticated;

-- Índice parcial para acelerar la bolsa de tickets preautorizados sin asignar
create index if not exists idx_tickets_unassigned_authorized_pool
  on public.tickets (organization_id, created_at asc)
  where assigned_to is null
    and assigned_technician_id is null
    and anonymized_at is null
    and status = 'ready_to_connect'
    and payment_status = 'authorized';

notify pgrst, 'reload schema';
