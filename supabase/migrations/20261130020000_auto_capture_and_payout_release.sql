-- ============================================================================
-- Fase 7: Autocaptura automática a 48h y liberación de payouts tras retención
-- Migración aditiva e idempotente (sin alteraciones destructivas).
-- ============================================================================

alter table public.tickets
  add column if not exists auto_captured_at timestamptz,
  add column if not exists payout_available_at timestamptz;

create index if not exists idx_tickets_autocapture_due
  on public.tickets (auto_capture_at)
  where status = 'pending_client_confirmation'
    and payment_status = 'authorized'
    and disputed_at is null;

alter table public.technician_payouts
  add column if not exists available_at timestamptz;

create unique index if not exists idx_technician_payouts_ticket_unique
  on public.technician_payouts (ticket_id)
  where ticket_id is not null;
