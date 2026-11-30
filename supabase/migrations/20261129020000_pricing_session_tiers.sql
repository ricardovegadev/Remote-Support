-- ============================================================================
-- Migration: 20261129020000_pricing_session_tiers.sql
-- Additive schema update for Remote Support 365 PRICING_CONFIG (D1):
--   1. Expand service_tier CHECK constraints on public.tickets and
--      public.client_devices to support 'session_30', 'session_50', 'session_60'
--      while preserving all historical values ('Express $15', 'Optimización $29',
--      'Avanzado $39', 'Pyme Esencial $39/mes', 'Pyme Corporativo $79/mes').
--   2. Expand commission_percent CHECK constraints on public.payments and
--      public.technician_payouts to support 55/58/60% alongside historical
--      65/75/80/85% rows (0..95%).
--   3. Update public.get_unassigned_ticket_pool() price_usd mapping for both
--      session_30/50/60 ($25/$40/$50) and historical tiers.
-- ============================================================================

do $$
begin
  -- 1. public.tickets.service_tier
  alter table public.tickets
    alter column service_tier set default 'session_30';

  alter table public.tickets
    drop constraint if exists tickets_service_tier_check;
  alter table public.tickets
    add constraint tickets_service_tier_check
    check (
      service_tier in (
        'session_30',
        'session_50',
        'session_60',
        'Express $15',
        'Optimización $29',
        'Avanzado $39',
        'Pyme Esencial $39/mes',
        'Pyme Corporativo $79/mes'
      )
    );

  -- 2. public.client_devices.service_tier
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public' and table_name = 'client_devices'
  ) then
    alter table public.client_devices
      drop constraint if exists client_devices_service_tier_check;
    alter table public.client_devices
      add constraint client_devices_service_tier_check
      check (
        service_tier in (
          'session_30',
          'session_50',
          'session_60',
          'Express $15',
          'Optimización $29',
          'Avanzado $39',
          'Pyme Esencial $39/mes',
          'Pyme Corporativo $79/mes'
        )
      );
  end if;

  -- 3. public.payments.commission_percent (preserve historical 65/75/80/85% + allow 55/58/60%)
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public' and table_name = 'payments'
  ) then
    alter table public.payments
      alter column commission_percent set default 55;

    alter table public.payments
      drop constraint if exists payments_commission_percent_check;
    alter table public.payments
      add constraint payments_commission_percent_check
      check (commission_percent >= 0 and commission_percent <= 95);
  end if;

  -- 4. public.technician_payouts.commission_percent
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public' and table_name = 'technician_payouts'
  ) then
    alter table public.technician_payouts
      alter column commission_percent set default 55;

    alter table public.technician_payouts
      drop constraint if exists technician_payouts_commission_percent_check;
    alter table public.technician_payouts
      add constraint technician_payouts_commission_percent_check
      check (commission_percent >= 0 and commission_percent <= 95);
  end if;
end $$;

-- 5. Non-PII unassigned pool projection with session_30/50/60 + historical price resolution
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
      when t.service_tier = 'session_60' then 50::numeric
      when t.service_tier = 'session_50' then 40::numeric
      when t.service_tier = 'session_30' then 25::numeric
      when t.service_tier = 'Pyme Corporativo $79/mes' then 79::numeric
      when t.service_tier = 'Pyme Esencial $39/mes' then 39::numeric
      when t.service_tier = 'Avanzado $39' then 39::numeric
      when t.service_tier = 'Optimización $29' then 29::numeric
      when t.service_tier = 'Express $15' then 15::numeric
      when t.service_tier ilike '%79%' then 79::numeric
      when t.service_tier ilike '%50%' then 50::numeric
      when t.service_tier ilike '%40%' then 40::numeric
      when t.service_tier ilike '%39%' then 39::numeric
      when t.service_tier ilike '%29%' then 29::numeric
      when t.service_tier ilike '%25%' then 25::numeric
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

notify pgrst, 'reload schema';
