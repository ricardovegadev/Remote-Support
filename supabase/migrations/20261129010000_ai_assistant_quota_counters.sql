-- ============================================================================
-- Migration: 20261129010000_ai_assistant_quota_counters.sql
-- Purpose:   Persistent, race-condition-free AI assistant quota counters
--            (per-session, per-IP/day UTC, and global daily USD budget)
--            shared across Google Cloud Run instances via single atomic RPC.
-- ============================================================================

create table if not exists public.ai_assistant_usage_counters (
  bucket_type text not null check (bucket_type in ('session', 'ip_daily', 'global_daily')),
  bucket_key text not null,
  day_key date not null,
  call_count integer not null default 0 check (call_count >= 0),
  spend_usd numeric(10, 4) not null default 0 check (spend_usd >= 0),
  updated_at timestamptz not null default now(),
  primary key (bucket_type, bucket_key, day_key)
);

create index if not exists idx_ai_assistant_usage_counters_day
  on public.ai_assistant_usage_counters (day_key desc, bucket_type);

alter table public.ai_assistant_usage_counters enable row level security;

-- Strictly server-side table (service_role / SECURITY DEFINER RPC only).
-- Clients cannot read, insert, update, or delete quota counters directly.
revoke all on table public.ai_assistant_usage_counters from public, anon, authenticated;

create or replace function public.consume_ai_assistant_quota(
  p_session_id text,
  p_ip_key text,
  p_day_key date,
  p_max_session integer,
  p_max_ip_daily integer,
  p_global_budget_usd numeric,
  p_call_cost_usd numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_session text := left(coalesce(nullif(trim(p_session_id), ''), 'anon-session'), 120);
  v_clean_ip text := left(coalesce(nullif(trim(p_ip_key), ''), 'unknown'), 128);
  v_global_count integer := 0;
  v_global_spend numeric(10, 4) := 0;
  v_ip_count integer := 0;
  v_session_count integer := 0;
  v_next_global_spend numeric(10, 4) := 0;
begin
  if p_max_session is null or p_max_session <= 0
     or p_max_ip_daily is null or p_max_ip_daily <= 0
     or p_global_budget_usd is null or p_global_budget_usd <= 0
     or p_call_cost_usd is null or p_call_cost_usd < 0 then
    raise exception 'Invalid AI quota configuration parameters';
  end if;

  -- Acquire row-level exclusive locks in strict deterministic order:
  -- 1) global_daily -> 2) ip_daily -> 3) session
  -- INSERT ... ON CONFLICT DO UPDATE atomically creates or locks each bucket
  -- without race conditions or deadlocks across concurrent Cloud Run instances.
  insert into public.ai_assistant_usage_counters (
    bucket_type, bucket_key, day_key, call_count, spend_usd, updated_at
  )
  values ('global_daily', 'global', p_day_key, 0, 0, now())
  on conflict (bucket_type, bucket_key, day_key)
  do update set updated_at = now()
  returning call_count, spend_usd
  into v_global_count, v_global_spend;

  insert into public.ai_assistant_usage_counters (
    bucket_type, bucket_key, day_key, call_count, spend_usd, updated_at
  )
  values ('ip_daily', v_clean_ip, p_day_key, 0, 0, now())
  on conflict (bucket_type, bucket_key, day_key)
  do update set updated_at = now()
  returning call_count
  into v_ip_count;

  insert into public.ai_assistant_usage_counters (
    bucket_type, bucket_key, day_key, call_count, spend_usd, updated_at
  )
  values ('session', v_clean_session, p_day_key, 0, 0, now())
  on conflict (bucket_type, bucket_key, day_key)
  do update set updated_at = now()
  returning call_count
  into v_session_count;

  -- Check all 3 limits BEFORE incrementing any counter
  if v_session_count >= p_max_session then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'session',
      'remaining_session_messages', 0,
      'remaining_ip_daily_messages', greatest(0, p_max_ip_daily - v_ip_count),
      'estimated_global_spend_usd', round(v_global_spend, 4)
    );
  end if;

  if v_ip_count >= p_max_ip_daily then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'ip_daily',
      'remaining_session_messages', greatest(0, p_max_session - v_session_count),
      'remaining_ip_daily_messages', 0,
      'estimated_global_spend_usd', round(v_global_spend, 4)
    );
  end if;

  v_next_global_spend := round(v_global_spend + p_call_cost_usd, 4);
  if v_next_global_spend > round(p_global_budget_usd, 4) then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'global_budget',
      'remaining_session_messages', greatest(0, p_max_session - v_session_count),
      'remaining_ip_daily_messages', greatest(0, p_max_ip_daily - v_ip_count),
      'estimated_global_spend_usd', round(v_global_spend, 4)
    );
  end if;

  -- All limits satisfied: atomically increment all 3 counters inside the same transaction
  update public.ai_assistant_usage_counters
     set call_count = call_count + 1,
         spend_usd = v_next_global_spend,
         updated_at = now()
   where bucket_type = 'global_daily'
     and bucket_key = 'global'
     and day_key = p_day_key;

  update public.ai_assistant_usage_counters
     set call_count = call_count + 1,
         updated_at = now()
   where bucket_type = 'ip_daily'
     and bucket_key = v_clean_ip
     and day_key = p_day_key;

  update public.ai_assistant_usage_counters
     set call_count = call_count + 1,
         updated_at = now()
   where bucket_type = 'session'
     and bucket_key = v_clean_session
     and day_key = p_day_key;

  return jsonb_build_object(
    'allowed', true,
    'remaining_session_messages', greatest(0, p_max_session - (v_session_count + 1)),
    'remaining_ip_daily_messages', greatest(0, p_max_ip_daily - (v_ip_count + 1)),
    'estimated_global_spend_usd', v_next_global_spend
  );
end;
$$;

revoke all on function public.consume_ai_assistant_quota(text, text, date, integer, integer, numeric, numeric)
  from public, anon, authenticated;
grant execute on function public.consume_ai_assistant_quota(text, text, date, integer, integer, numeric, numeric)
  to service_role;

notify pgrst, 'reload schema';
