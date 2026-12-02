import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function normalizeEnvValue(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  const prefixMatch = trimmed.match(/^[A-Z0-9_]+=(.+)$/);
  return (prefixMatch ? prefixMatch[1] : trimmed).trim().replace(/^["']|["']$/g, '');
}

const supabaseUrl = normalizeEnvValue(
  import.meta.env.VITE_SUPABASE_URL as string | undefined
);
const supabaseAnonKey = normalizeEnvValue(
  import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
);

export function isSupabaseConfigured(): boolean {
  return Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      !supabaseUrl.includes('YOUR_PROJECT_ID') &&
      !supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY')
  );
}

let cachedClient: SupabaseClient | null = null;

/**
 * Singleton browser client for Supabase Auth, PostgREST, and Realtime.
 * Returns null when env vars are not yet configured so local state fallback stays active.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient && supabaseUrl && supabaseAnonKey) {
    cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  }
  return cachedClient;
}

const MAX_ROOM_SCOPED_CLIENTS = 10;
const roomScopedClientCache = new Map<string, SupabaseClient>();

/**
 * Creates (or returns a cached) room-scoped Supabase client passing `x-ticket-code`
 * and `x-ticket-token` headers so anonymous clients pass RLS strictly for their own ticket & messages.
 */
export function getRoomScopedSupabaseClient(
  ticketCode: string,
  sessionToken: string
): SupabaseClient | null {
  if (!isSupabaseConfigured() || !supabaseUrl || !supabaseAnonKey) return null;
  const normalizedCode = ticketCode.trim().toUpperCase();
  const normalizedToken = sessionToken.trim();
  const cacheKey = `${normalizedCode}:${normalizedToken}`;

  const existing = roomScopedClientCache.get(cacheKey);
  if (existing) {
    return existing;
  }

  if (roomScopedClientCache.size >= MAX_ROOM_SCOPED_CLIENTS) {
    const oldestKey = roomScopedClientCache.keys().next().value;
    if (oldestKey !== undefined) {
      roomScopedClientCache.delete(oldestKey);
    }
  }

  const client = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      headers: {
        'x-ticket-code': normalizedCode,
        'x-ticket-token': normalizedToken,
      },
    },
  });
  roomScopedClientCache.set(cacheKey, client);
  return client;
}
