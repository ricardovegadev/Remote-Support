---
title: Operational Tooling Overview
topic: operations
updated: 2026-11-30
sources:
  - 01-TOOLS/README.md
  - 01-TOOLS/STRIPE/README.md
  - 01-TOOLS/GOOGLE_AI/README.md
  - 01-TOOLS/SUPABASE/README.md
---

# Operational Tooling Overview

Remote Support 365 separates runtime SDKs (`server.ts`, `src/`) from manual terminal operations (`01-TOOLS/`).

## Active Tools

- **STRIPE** (`01-TOOLS/STRIPE/`): Account and API smoke-test (`GET /v1/account`). Uses `STRIPE_SECRET_KEY`.
- **GOOGLE_AI** (`01-TOOLS/GOOGLE_AI/`): Gemini API model list smoke-test. Uses `GEMINI_API_KEY`.
- **SUPABASE** (`01-TOOLS/SUPABASE/`): Supabase Auth health check (`/auth/v1/health`). Uses `SUPABASE_URL` and `SUPABASE_ANON_KEY`.

## Setup per Tool

```bash
cp 01-TOOLS/<TOOL>/.env.example 01-TOOLS/<TOOL>/.env
chmod 600 01-TOOLS/<TOOL>/.env
./01-TOOLS/<TOOL>/test_connection.sh
```

## Related

- [Harness Decisions Log](../harness/decisions.md)
- [Knowledge Base Index](../index.md)
