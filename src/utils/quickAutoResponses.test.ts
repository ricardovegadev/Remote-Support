import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAssistantOutputSafety } from './aiAssistantGuard';
import {
  findMatchingQuickStarterId,
  getAllQuickAutoResponseTexts,
  getQuickAutoResponse,
  resolveQuickReplyOutcome,
  type QuickStarterId,
} from './quickAutoResponses';

test('quickAutoResponses: returns structured bilingual responses for all 6 common issues and enforces safety on malware', () => {
  const starterIds: QuickStarterId[] = [
    'outlook',
    'm365',
    'onedrive',
    'slow-pc',
    'wifi-printer',
    'malware',
  ];

  for (const id of starterIds) {
    for (const lang of ['es', 'en'] as const) {
      const res = getQuickAutoResponse(id, lang, 'Windows');
      assert.equal(res.starterId, id);
      assert.ok(res.headline.length > 5);
      assert.ok(res.summary.length > 15);
      assert.ok(res.quickReplies.length >= 2);

      if (id === 'malware') {
        assert.equal(res.isSafetyEscalation, true);
        assert.deepEqual(res.quickChecks, []);
        assert.equal(
          res.quickReplies.some((r) => r.action === 'self_solved'),
          false,
          'Malware safety escalation must not expose self-solved shortcut'
        );
      } else {
        assert.equal(res.isSafetyEscalation, false);
        assert.equal(res.quickChecks.length, 2);
      }
    }
  }
});

test('quickAutoResponses: all ES and EN predefined texts pass validateAssistantOutputSafety', () => {
  const texts = getAllQuickAutoResponseTexts();
  const safety = validateAssistantOutputSafety(texts);
  assert.equal(
    safety.safe,
    true,
    `Unsafe content detected in quickAutoResponses: ${safety.violations.join(', ')}`
  );
});

test('quickAutoResponses: resolveQuickReplyOutcome handles follow_up, self_solved, and escalate actions deterministically', () => {
  const outlookEs = getQuickAutoResponse('outlook', 'es', 'Windows');

  const followUp = resolveQuickReplyOutcome(outlookEs, 'outlook-web-ok');
  assert.ok(followUp);
  assert.equal(followUp.shouldEscalate, false);
  assert.equal(followUp.shouldMarkSelfSolved, false);

  const selfSolved = resolveQuickReplyOutcome(outlookEs, 'outlook-fixed');
  assert.ok(selfSolved);
  assert.equal(selfSolved.shouldMarkSelfSolved, true);
  assert.equal(selfSolved.shouldEscalate, false);

  const escalate = resolveQuickReplyOutcome(outlookEs, 'outlook-escalate');
  assert.ok(escalate);
  assert.equal(escalate.shouldEscalate, true);
  assert.equal(escalate.shouldMarkSelfSolved, false);

  assert.equal(resolveQuickReplyOutcome(outlookEs, 'unknown-id'), null);
});

test('quickAutoResponses: findMatchingQuickStarterId maps hero shortcuts and symptoms accurately', () => {
  assert.equal(findMatchingQuickStarterId('Outlook no abre'), 'outlook');
  assert.equal(findMatchingQuickStarterId('OneDrive no sincroniza'), 'onedrive');
  assert.equal(findMatchingQuickStarterId('Activación de Microsoft 365'), 'm365');
  assert.equal(findMatchingQuickStarterId('Mi impresora Wi-Fi no conecta'), 'wifi-printer');
  assert.equal(findMatchingQuickStarterId('Mi PC va muy lento'), 'slow-pc');
  assert.equal(
    findMatchingQuickStarterId('Posible virus', 'Eliminación de malware y virus'),
    'malware'
  );
  assert.equal(findMatchingQuickStarterId('Error personalizado de BIOS o UEFI en placa base'), null);
});
