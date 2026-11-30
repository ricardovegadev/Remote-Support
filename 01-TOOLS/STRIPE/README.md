# STRIPE

Operations against the project Stripe account: pricing, customers,
subscriptions, webhook events.

## Setup

1. `cp .env.example .env && chmod 600 .env`
2. Set `STRIPE_SECRET_KEY` from https://dashboard.stripe.com/apikeys
3. `./test_connection.sh` — should print `OK — account: acct_…`

## Scripts

| Script | What it does |
|--------|--------------|
| `test_connection.sh` | Smoke-test against `/v1/account`. |

## Notes

- The product backend consumes Stripe via its own runtime SDK.
  This tool is for manual terminal-driven operations only.
