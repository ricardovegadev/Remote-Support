import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  calculatePaymentSplit,
  getCommissionPercentForMonthlyCount,
  recordPaymentLedgerEntry,
  updatePaymentLedgerStatus,
} from './paymentsLedger.ts';

test('getCommissionPercentForMonthlyCount enforces 65/75/80/85 tiers', () => {
  assert.equal(getCommissionPercentForMonthlyCount(-1), 65);
  assert.equal(getCommissionPercentForMonthlyCount(0), 65);
  assert.equal(getCommissionPercentForMonthlyCount(25), 65);
  assert.equal(getCommissionPercentForMonthlyCount(26), 75);
  assert.equal(getCommissionPercentForMonthlyCount(100), 75);
  assert.equal(getCommissionPercentForMonthlyCount(101), 80);
  assert.equal(getCommissionPercentForMonthlyCount(250), 80);
  assert.equal(getCommissionPercentForMonthlyCount(251), 85);
});

test('calculatePaymentSplit computes exact 2-decimal payout and platform fee', () => {
  const split15 = calculatePaymentSplit(15, 65);
  assert.equal(split15.amountUsd, 15);
  assert.equal(split15.commissionPercent, 65);
  assert.equal(split15.technicianPayoutUsd, 9.75);
  assert.equal(split15.platformFeeUsd, 5.25);

  const split29 = calculatePaymentSplit(29, 75);
  assert.equal(split29.technicianPayoutUsd, 21.75);
  assert.equal(split29.platformFeeUsd, 7.25);

  const split79 = calculatePaymentSplit(79, 85);
  assert.equal(split79.technicianPayoutUsd, 67.15);
  assert.equal(split79.platformFeeUsd, 11.85);
});

test('recordPaymentLedgerEntry upserts idempotent payment row with resolved commission', async () => {
  const calls: Array<{ table: string; payload: unknown; options: unknown }> = [];

  const mockSupabase = {
    from(table: string) {
      if (table === 'tickets') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          gte: async () => ({ count: 30, error: null }),
        };
        return chain;
      }
      return {
        upsert: async (payload: unknown, options: unknown) => {
          calls.push({ table, payload, options });
          return { error: null };
        },
      };
    },
  } as unknown as SupabaseClient;

  await recordPaymentLedgerEntry(mockSupabase, {
    organizationId: '00000000-0000-4000-8000-000000000001',
    ticketId: '10000000-0000-4000-8000-000000000001',
    technicianId: '20000000-0000-4000-8000-000000000001',
    provider: 'stripe',
    providerReference: 'cs_test_123',
    amountUsd: 39,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, 'payments');
  assert.deepEqual(calls[0].payload, {
    organization_id: '00000000-0000-4000-8000-000000000001',
    ticket_id: '10000000-0000-4000-8000-000000000001',
    technician_id: '20000000-0000-4000-8000-000000000001',
    provider: 'stripe',
    provider_reference: 'cs_test_123',
    amount_usd: 39,
    commission_percent: 75,
    technician_payout_usd: 29.25,
    platform_fee_usd: 9.75,
    status: 'paid',
  });
  assert.deepEqual(calls[0].options, {
    onConflict: 'provider,provider_reference',
    ignoreDuplicates: true,
  });
});

test('updatePaymentLedgerStatus updates refunded/disputed state by reference or ticketId', async () => {
  const updates: Array<{ payload: unknown; filters: Array<[string, unknown]> }> = [];

  const mockSupabase = {
    from() {
      const filters: Array<[string, unknown]> = [];
      let currentPayload: unknown = null;
      const chain = {
        update(payload: unknown) {
          currentPayload = payload;
          return chain;
        },
        eq(col: string, val: unknown) {
          filters.push([col, val]);
          if (filters.length === 2) {
            updates.push({ payload: currentPayload, filters: [...filters] });
            return Promise.resolve({ error: null });
          }
          return chain;
        },
      };
      return chain;
    },
  } as unknown as SupabaseClient;

  await updatePaymentLedgerStatus(mockSupabase, {
    status: 'refunded',
    provider: 'stripe',
    providerReference: 'cs_test_123',
  });

  await updatePaymentLedgerStatus(mockSupabase, {
    status: 'disputed',
    ticketId: '10000000-0000-4000-8000-000000000001',
  });

  assert.equal(updates.length, 2);
  assert.deepEqual(updates[0], {
    payload: { status: 'refunded' },
    filters: [
      ['provider', 'stripe'],
      ['provider_reference', 'cs_test_123'],
    ],
  });
  assert.deepEqual(updates[1], {
    payload: { status: 'disputed' },
    filters: [
      ['ticket_id', '10000000-0000-4000-8000-000000000001'],
      ['status', 'paid'],
    ],
  });
});
