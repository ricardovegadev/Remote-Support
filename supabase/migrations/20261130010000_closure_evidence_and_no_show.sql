-- ============================================================================
-- Fase 5: Evidencia doble de cierre de ticket y control de no-show repetido
-- Migración aditiva e idempotente (sin alteraciones destructivas).
-- ============================================================================

alter table public.tickets
  add column if not exists client_first_heartbeat_at timestamptz,
  add column if not exists client_last_heartbeat_at timestamptz,
  add column if not exists technician_first_heartbeat_at timestamptz,
  add column if not exists technician_last_heartbeat_at timestamptz,
  add column if not exists closure_evidence_verified_at timestamptz,
  add column if not exists no_show_marked_at timestamptz,
  add column if not exists no_show_marked_by uuid references auth.users(id) on delete set null,
  add column if not exists no_show_reason text,
  add column if not exists client_no_show_count integer not null default 0,
  add column if not exists is_repeat_no_show boolean not null default false;

create table if not exists public.client_no_show_records (
  id uuid primary key default gen_random_uuid(),
  client_email text not null,
  organization_id uuid references public.organizations(id) on delete set null,
  ticket_id uuid not null unique references public.tickets(id) on delete cascade,
  ticket_code text not null,
  marked_by uuid references auth.users(id) on delete set null,
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_client_no_show_email
  on public.client_no_show_records (lower(client_email), created_at desc);

alter table public.client_no_show_records enable row level security;
