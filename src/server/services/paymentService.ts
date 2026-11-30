import type Stripe from 'stripe';
import { isProduction, PORT } from '../core/config.ts';

let stripeSdkPromise: Promise<typeof import('stripe')> | null = null;

export async function createStripeClient(apiKey: string): Promise<Stripe> {
  if (!stripeSdkPromise) {
    stripeSdkPromise = import('stripe');
  }
  const { default: StripeCtor } = await stripeSdkPromise;
  return new StripeCtor(apiKey);
}

export function getPublicBaseUrl(): string | null {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === 'https:' || (!isProduction && parsed.protocol === 'http:')) {
        return parsed.origin;
      }
    } catch {
      return null;
    }
  }
  return isProduction ? null : `http://localhost:${PORT}`;
}

export function normalizeSecret(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('YOUR_')) return null;
  return trimmed;
}

export function getPayPalBaseUrl(): string {
  return process.env.PAYPAL_MODE?.trim().toLowerCase() === 'live'
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';
}

export async function fetchPayPalAccessToken(
  clientId: string,
  clientSecret: string
): Promise<string> {
  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const tokenRes = await fetch(`${getPayPalBaseUrl()}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!tokenRes.ok) {
    const detail = await tokenRes.text().catch(() => '');
    throw new Error(`PayPal OAuth2 error (${tokenRes.status}): ${detail}`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new Error('PayPal OAuth2 response missing access_token');
  }
  return tokenJson.access_token;
}
