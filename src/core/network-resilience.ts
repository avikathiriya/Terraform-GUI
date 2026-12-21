export interface ReconnectPolicy {
  baseDelayMs: number;
  maxDelayMs: number;
  maxAttempts: number;
  jitterRatio: number;
}

export const DEFAULT_SSE_RECONNECT_POLICY: ReconnectPolicy = {
  baseDelayMs: 1000,
  maxDelayMs: 30_000,
  maxAttempts: 6,
  jitterRatio: 0.2,
};

/**
 * Computes bounded exponential backoff delay for future SSE/WebSocket worker streams.
 * Returns null once maxAttempts is exceeded so connections never spin infinitely or reload the page.
 */
export function computeReconnectDelay(
  attempt: number,
  policy: ReconnectPolicy = DEFAULT_SSE_RECONNECT_POLICY,
  randomValue = 0.5
): number | null {
  if (attempt < 0 || attempt >= policy.maxAttempts) {
    return null;
  }
  const exponential = Math.min(
    policy.maxDelayMs,
    policy.baseDelayMs * Math.pow(2, attempt)
  );
  const clampedRand = Math.max(0, Math.min(1, randomValue));
  const jitterFactor = 1 + (clampedRand * 2 - 1) * policy.jitterRatio;
  return Math.max(0, Math.round(exponential * jitterFactor));
}

export interface SessionStatusState {
  status: 'local' | 'authenticated' | 'expired';
  message: string | null;
}

/**
 * Handles HTTP 401/403 authentication expiration gracefully with a user-facing banner
 * instead of triggering destructive window.location.reload() or redirect loops.
 */
export function evaluateAuthResponseStatus(httpStatus: number): SessionStatusState {
  if (httpStatus === 401) {
    return {
      status: 'expired',
      message:
        'Your workspace session has expired. Unsaved graph and Terraform HCL changes are preserved locally; sign in again to resume remote operations.',
    };
  }
  if (httpStatus === 403) {
    return {
      status: 'authenticated',
      message:
        'Access denied for this operation. Check your environment role permissions.',
    };
  }
  return { status: 'authenticated', message: null };
}
