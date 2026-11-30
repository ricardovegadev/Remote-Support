# Credentials — STRIPE

## Dashboard

- URL: https://dashboard.stripe.com/apikeys
- 2FA mandatory.

## Variables

| Variable | Type | Where to generate | Rotation |
|----------|------|-------------------|----------|
| `STRIPE_SECRET_KEY`      | secret | Dashboard → Developers → API keys | on suspected leak |
| `STRIPE_PUBLISHABLE_KEY` | public | Dashboard → Developers → API keys | n/a |
| `STRIPE_WEBHOOK_SECRET`  | secret | Dashboard → Developers → Webhooks → endpoint | whenever the endpoint changes |

## If a credential leaks

1. Revocar inmediatamente en el dashboard (rolling key).
2. Generar una nueva y actualizar `.env` local.
3. Si el backend la consume en runtime: actualizar env vars del despliegue.
