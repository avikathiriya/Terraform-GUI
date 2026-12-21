import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeReconnectDelay,
  DEFAULT_SSE_RECONNECT_POLICY,
  evaluateAuthResponseStatus,
} from './network-resilience';

test('computeReconnectDelay uses bounded exponential backoff with jitter and stops after maxAttempts', () => {
  const first = computeReconnectDelay(0, DEFAULT_SSE_RECONNECT_POLICY, 0.5);
  assert.equal(first, 1000);

  const second = computeReconnectDelay(1, DEFAULT_SSE_RECONNECT_POLICY, 0.5);
  assert.equal(second, 2000);

  const jittered = computeReconnectDelay(1, DEFAULT_SSE_RECONNECT_POLICY, 1.0);
  assert.equal(jittered, 2400);

  const capped = computeReconnectDelay(5, DEFAULT_SSE_RECONNECT_POLICY, 0.5);
  assert.equal(capped, DEFAULT_SSE_RECONNECT_POLICY.maxDelayMs);

  const exhausted = computeReconnectDelay(
    DEFAULT_SSE_RECONNECT_POLICY.maxAttempts,
    DEFAULT_SSE_RECONNECT_POLICY,
    0.5
  );
  assert.equal(exhausted, null);
});

test('evaluateAuthResponseStatus surfaces session warnings cleanly without forced reloads', () => {
  const expired = evaluateAuthResponseStatus(401);
  assert.equal(expired.status, 'expired');
  assert.ok(expired.message?.includes('session has expired'));

  const forbidden = evaluateAuthResponseStatus(403);
  assert.equal(forbidden.status, 'authenticated');
  assert.ok(forbidden.message?.includes('Access denied'));

  const healthy = evaluateAuthResponseStatus(200);
  assert.equal(healthy.status, 'authenticated');
  assert.equal(healthy.message, null);
});
