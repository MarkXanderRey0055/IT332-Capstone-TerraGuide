/**
 * testQuotaResetDisplay.mjs
 *
 * Regression tests for the quota reset-time display logic added to
 * AuditModal.tsx handleGenerate (Improvement A).
 *
 * Since these tests run in Node.js (no DOM / React), they test the
 * pure formatting and branching logic extracted from handleGenerate
 * rather than rendering the full component.
 *
 * Tests verify:
 *   1.  A 429 error with resetAt is formatted with Asia/Manila timezone.
 *   2.  The formatted message contains "Philippine Time".
 *   3.  The formatted message starts with "Today's AI usage limit".
 *   4.  A 429 error WITHOUT resetAt falls back to err.message.
 *   5.  A non-429 ApiError falls back to err.message.
 *   6.  A generic Error (not ApiError) falls back to err.message.
 *   7.  A non-Error rejection falls back to 'Failed to generate audit.'.
 *   8.  The resetAt date is formatted in Asia/Manila tz (midnight UTC = 8 AM Manila next day).
 *   9.  An invalid resetAt string falls back to err.message (try/catch in formatting).
 *  10.  A DUPLICATE_AUDIT_REQUEST 429 (no resetAt) shows the duplicate message, not quota message.
 */

import assert from 'node:assert/strict';

// ─── Reproduce the handleGenerate error-handling branch logic ─────────────────
// Extracted verbatim from AuditModal.tsx handleGenerate (lines 308–337).

class ApiError extends Error {
  constructor(message, status, details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

function getErrorMsg(err) {
  if (
    err instanceof ApiError &&
    err.status === 429 &&
    typeof err.details?.resetAt === 'string'
  ) {
    const resetDate = new Date(err.details.resetAt);
    if (Number.isNaN(resetDate.getTime())) {
      return err.message;
    }
    const resetFormatted = resetDate.toLocaleString('en-PH', {
      timeZone: 'Asia/Manila',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      month: 'short',
      day: 'numeric',
    });
    return `Today's AI usage limit has been reached. Your quota resets at ${resetFormatted} Philippine Time.`;
  } else {
    return err instanceof Error ? err.message : 'Failed to generate audit.';
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

// Manila midnight (2026-12-01 00:00 PHT) = 2026-11-30T16:00:00Z
const QUOTA_RESET_ISO = '2026-11-30T16:00:00.000Z';

function makeQuotaError(resetAt = QUOTA_RESET_ISO) {
  return new ApiError(
    "Today's TerraGuide AI usage limit has been reached.",
    429,
    { error: 'AI_DAILY_LIMIT_REACHED', used: 50, limit: 50, remaining: 0, resetAt }
  );
}

function makeDuplicateError() {
  return new ApiError(
    'An audit for this property was generated 5s ago. Please wait 25s before generating another.',
    429,
    { error: 'DUPLICATE_AUDIT_REQUEST', retryAfterSeconds: 25, lastAuditId: 'abc' }
  );
}

// ─── Tests ────────────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}: ${err.message}`);
    failed++;
  }
}

console.log('\nQuota Reset-Time Display Tests\n');

test('1. 429 with resetAt produces quota-exceeded message', () => {
  const msg = getErrorMsg(makeQuotaError());
  assert.ok(msg.includes("Today's AI usage limit has been reached."), `Expected quota message, got: ${msg}`);
  assert.ok(msg.includes('Philippine Time'), `Expected "Philippine Time" in: ${msg}`);
});

test('2. Message contains "Philippine Time"', () => {
  const msg = getErrorMsg(makeQuotaError());
  assert.ok(msg.includes('Philippine Time'), msg);
});

test('3. Message starts with "Today\'s AI usage limit"', () => {
  const msg = getErrorMsg(makeQuotaError());
  assert.ok(msg.startsWith("Today's AI usage limit"), `Unexpected start: ${msg}`);
});

test('4. 429 error without resetAt falls back to err.message', () => {
  const err = new ApiError('Rate limited. Please try again.', 429, { error: 'AI_RATE_LIMIT_REACHED', retryAfter: 15 });
  const msg = getErrorMsg(err);
  assert.equal(msg, 'Rate limited. Please try again.', msg);
});

test('5. Non-429 ApiError falls back to err.message', () => {
  const err = new ApiError('Property not found.', 404, null);
  const msg = getErrorMsg(err);
  assert.equal(msg, 'Property not found.', msg);
});

test('6. Generic Error falls back to err.message', () => {
  const err = new Error('Network failure');
  const msg = getErrorMsg(err);
  assert.equal(msg, 'Network failure', msg);
});

test('7. Non-Error rejection falls back to "Failed to generate audit."', () => {
  const msg = getErrorMsg('string thrown');
  assert.equal(msg, 'Failed to generate audit.', msg);
});

test('8. Reset time is formatted in Asia/Manila timezone', () => {
  // 2026-11-30T16:00:00Z is midnight Dec 1 in Manila (UTC+8)
  const msg = getErrorMsg(makeQuotaError('2026-11-30T16:00:00.000Z'));
  // Should NOT show "Nov" (which would be UTC date Nov 30); should show "Dec"
  assert.ok(msg.includes('Dec'), `Expected December in Manila time, got: ${msg}`);
  // Should show 12:00 AM (midnight)
  assert.ok(msg.match(/12:00\s*AM/i), `Expected 12:00 AM, got: ${msg}`);
});

test('9. Invalid resetAt string falls back to err.message', () => {
  const err = new ApiError("Today's TerraGuide AI usage limit has been reached.", 429, {
    error: 'AI_DAILY_LIMIT_REACHED',
    resetAt: 'not-a-valid-date',
  });
  const msg = getErrorMsg(err);
  assert.equal(msg, "Today's TerraGuide AI usage limit has been reached.");
});

test('10. DUPLICATE_AUDIT_REQUEST 429 (no resetAt) shows the duplicate message, not quota message', () => {
  const err = makeDuplicateError();
  const msg = getErrorMsg(err);
  // No resetAt in details → falls through to the else branch → err.message
  assert.ok(msg.includes('generated'), `Expected duplicate message, got: ${msg}`);
  assert.ok(!msg.includes("Today's AI usage limit"), `Should NOT show quota message for duplicate, got: ${msg}`);
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
console.log('\nQuota reset-time display tests passed.');
