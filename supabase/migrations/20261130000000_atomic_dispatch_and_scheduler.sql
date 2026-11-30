-- ============================================================================
-- Remote Support 365 — ADR-08 & ADR-12: Despacho Atómico y Cloud Scheduler
-- Archivo: supabase/migrations/20261130000000_atomic_dispatch_and_scheduler.sql
--
-- OBJETIVO:
--   1. Añadir trazabilidad de despacho, recordatorio (X=5m), expiración ($0 void,
--      Y=15m) y referencia de reintento (`retried_from_ticket_id`) sin alterar
--      destructivamente filas ni políticas existentes.
--   2. Crear índice parcial para barridos rápidos de tickets preautorizados sin asignar.
--   3. Crear tabla `public.scheduler_job_runs` para idempotencia de Cloud Scheduler.
-- ============================================================================

alter table public.tickets
  add column if not exists dispatch_notified_at timestamptz,
  add column if not exists dispatch_reminder_sent_at timestamptz,
  add column if not exists dispatch_expired_at timestamptz,
  add column if not exists retried_from_ticket_id uuid references public.tickets(id) on delete set null;

create index if not exists idx_tickets_dispatch_pending
  on public.tickets (payment_status, status, authorized_at)
  where assigned_to is null and payment_status = 'authorized';

create table if not exists public.scheduler_job_runs (
  id uuid primary key default gen_random_uuid(),
  job_name text not null,
  idempotency_key text not null unique,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.scheduler_job_runs enable row level security;

-- Sin políticas para anon/authenticated: solo `service_role` (BFF/Cloud Scheduler) accede.
revoke all on table public.scheduler_job_runs from public, anon, authenticated;
