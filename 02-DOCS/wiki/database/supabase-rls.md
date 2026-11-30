---
title: Supabase Schema, Migrations & Multi-Tenant RLS
topic: database
updated: 2026-11-30
sources:
  - supabase/schema.sql
  - supabase/migrations/20261121000000_security_and_schema_alignment.sql
  - supabase/migrations/20261129000000_rls_marketplace_isolation.sql
  - supabase/migrations/20261129010000_ai_assistant_quota_counters.sql
  - supabase/migrations/20261129020000_pricing_session_tiers.sql
---

# Supabase Schema, Migrations & Multi-Tenant RLS

PostgreSQL schema, Row-Level Security (RLS) policies, and atomic RPCs live in `supabase/schema.sql` and `supabase/migrations/`.

## Core Tables (`supabase/schema.sql`)

- **Tenancy & Workforce:** `organizations`, `profiles`, `organization_members`, `technician_profiles`, `technician_applications`, `service_plans`, `commission_rules`.
- **Operations & Realtime:** `tickets`, `ticket_messages`, `client_devices`, `remote_sessions`, `ai_agents_config`.
- **Payments & Governance:** `payments`, `technician_payouts`, `audit_logs`, `behavioral_events`, `ai_interactions`, `policy_infractions`, `ai_assistant_usage_counters`, `enterprise_leads`.

## Key RPCs & Security Functions

- **Tenant & Auth Helpers:** `is_org_member`, `is_org_admin`, `is_org_staff_manager`, `is_client_room_authorized`, `handle_new_user`, `request_header`.
- **Atomic Ticket Dispatch:** `get_unassigned_ticket_pool`, `claim_ticket_atomically`, `admin_reassign_ticket`, `mark_ticket_human_reviewed`, `update_ticket_as_staff`, `update_own_ticket_as_authenticated`.
- **Auditing & Quotas:** `audit_ticket_security_changes`, `consume_ai_assistant_quota`.

## Migrations History (`supabase/migrations/`)

- `20261121000000_security_and_schema_alignment.sql`
- `20261123000000_technician_applications_and_onboarding.sql`
- `20261124000000_launch_hardening_and_parity.sql`
- `20261124010000_p1_payments_csat_and_commissions.sql`
- `20261125000000_phase1_human_review_integrity.sql`
- `20261129000000_rls_marketplace_isolation.sql`
- `20261129010000_ai_assistant_quota_counters.sql`
- `20261129020000_pricing_session_tiers.sql`

## Related

- [Express BFF Architecture](../architecture/server-bff.md)
- [Operational Tooling Overview](../operations/tooling-overview.md)
- [Knowledge Base Index](../index.md)
