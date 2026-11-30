# Knowledge Gaps

Append-only log of wanted-but-missing topics.

## [2026-11-30] gap | PayPal and Gmail/Nodemailer operational tooling

Source: Harness SCAN detected `PAYPAL_CLIENT_ID`/`PAYPAL_CLIENT_SECRET` (`server.ts`, `.env.support`) and `nodemailer` (`package.json`, `src/server/gmailService.ts`), which are not in `providers.yaml`.
Suggested topic: operations
Status: open

## [2026-11-30] gap | SDD calibration and project constitution [FILLED 2026-11-30]

Source: `02-DOCS/wiki/sdd/constitution.md` is empty and `02-DOCS/wiki/sdd/config.yaml` is not yet generated (`sdd-init` + `constitution` pending).
Suggested topic: sdd
Status: filled (`02-DOCS/wiki/sdd/config.yaml`, `02-DOCS/wiki/sdd/constitution.md`, `REVIEW.md`)
