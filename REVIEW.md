# REVIEW.md — Remote Support 365

> How every PR and task diff in this repository is judged. Read alongside `02-DOCS/wiki/sdd/constitution.md`.

## Summary format

Every review summary **must start with a count** before anything else:
`N findings: X blocker, Y warning, Z nit`

## What failure looks like here

- **Tenant / RLS leak:** a Supabase query or RPC missing `organization_id` / tenant isolation or bypassing `claim_ticket_atomically`.
- **Payment / PCI-DSS regression:** client-side PAN/CVC handling, unverified Stripe/PayPal return callbacks, or trusting client-supplied amounts.
- **Secret / server boundary leak:** `GEMINI_API_KEY`, `STRIPE_SECRET_KEY`, `PAYPAL_CLIENT_SECRET`, or `SUPABASE_SERVICE_ROLE_KEY` exposed in `src/` or committed `.env` files.
- **Legal / +18 bypass:** removing or defaulting-on consent checkboxes, weakening the `+18` DOB gate, or breaking ARCO export/deletion.
- **Catalog / tier conflation:** mixing punctual support (`$15/$29/$39`), Pyme monthly (`$39/$79`), and SaaS (`$29/$49/$79`) flows.
- **UI regression:** horizontal overflow (`> 0px`) on mobile/tablet, contrast `< 4.5:1`, or missing `Escape` / `:focus-visible` handling.

## Paths to skip

- `node_modules/`, `dist/`, `.rsc/backups/`, `02-DOCS/audits/*.html`
- Lockfiles (`package-lock.json`, `bun.lock`) unless dependencies changed intentionally.

## Nit cap

- Maximum **3 nits** per review; drop any additional stylistic nits.

## Always-human paths (Tier 2 — never auto-merge)

Changes touching any of the following require human review and explicit approval:
- `server.ts` (payment, auth, AI proxy, and rate-limit endpoints)
- `supabase/schema.sql`, `supabase/migrations/**`
- `src/lib/supabaseClient.ts`, `src/utils/rbac.ts`
- `.github/workflows/**`, `Dockerfile`
- `CLAUDE.md`, `AGENTS.md`, `02-DOCS/wiki/sdd/constitution.md`

*(Note: listing these here informs reviewers; to enforce hard push/merge gates via `rsc risk`, configure `risk.raise` in `.rsc/sello-config.json`.)*
