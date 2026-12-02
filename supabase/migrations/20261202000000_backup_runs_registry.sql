-- ============================================================================
-- Remote Support 365 — Slice E: Registro de Respaldos Automáticos (backup_runs)
-- Archivo: supabase/migrations/20261202000000_backup_runs_registry.sql
--
-- OBJETIVO:
--   Registrar metadatos de cada respaldo diario (`pg_dump --format=custom`)
--   y su checksum SHA-256 para visibilidad ejecutiva en `/admin` (Telemetría).
--
-- SEGURIDAD (RLS):
--   - `owner` / `admin` activos: solo lectura (`SELECT`).
--   - `service_role`: escritura exclusiva desde GitHub Actions / backend.
--   - `anon` / `technician` / `client`: sin acceso.
-- ============================================================================

create table if not exists public.backup_runs (
  id uuid primary key default gen_random_uuid(),
  backup_type text not null default 'pg_dump_custom',
  status text not null default 'verified'
    check (status in ('completed', 'verified', 'failed')),
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  sha256_checksum text,
  storage_ref text,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_backup_runs_created_at_desc
  on public.backup_runs (created_at desc);

alter table public.backup_runs enable row level security;

revoke all on table public.backup_runs from public, anon;
grant select on table public.backup_runs to authenticated;
grant all on table public.backup_runs to service_role;

drop policy if exists "backup_runs_select_owner_admin" on public.backup_runs;
create policy "backup_runs_select_owner_admin" on public.backup_runs
  for select to authenticated
  using (
    auth.uid() is not null
    and (
      exists (
        select 1
        from public.organization_members om
        where om.user_id = (select auth.uid())
          and om.status = 'active'
          and om.role in ('owner', 'admin')
      )
      or exists (
        select 1
        from public.profiles p
        where p.id = (select auth.uid())
          and p.role in ('owner', 'admin')
      )
    )
  );
