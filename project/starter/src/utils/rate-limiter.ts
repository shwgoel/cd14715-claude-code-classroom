/**
 * Rate Limiter for API requests and token usage
 *
 * Prevents exceeding configured API rate limits.
 *
 * Features:
 * - 60-second sliding window
 * - Requests-per-minute limiting
 * - Tokens-per-minute limiting
 * - Concurrent request limiting
 * - FIFO waiting queue
 * - Token usage tracking
 */

export interface RateLimiterConfig {
  /** Maximum requests per minute */
  maxRequestsPerMinute: number;

  /** Maximum tokens per minute */
  maxTokensPerMinute: number;

  /** Maximum concurrent requests */
  maxConcurrent: number;
}

export const DEFAULT_RATE_LIMITS: RateLimiterConfig = {
  maxRequestsPerMinute: 50,
  maxTokensPerMinute: 100000,
  maxConcurrent: 5
};

interface RequestRecord {
  timestamp: number;
  tokens: number;
  completed: boolean;
}

const WINDOW_MS = 60000;
const WAIT_BUFFER_MS = 100;
const MAX_WAIT_MS = 5000;

/**
 * Sliding-window rate limiter.
 *
 * Note:
 * This is a sliding-window counter, rather than
 * a continuously refilling token bucket.
 */
export class RateLimiter {
  private config: RateLimiterConfig;

  private requestHistory: RequestRecord[] = [];

  private activeRequests = 0;

  private waitQueue: Array<() => void> = [];

  /**
   * Records associated with acquired requests.
   *
   * This allows release() to update the correct
   * request instead of the most recent request.
   */
  private activeRecords: RequestRecord[] = [];

  constructor(config: Partial<RateLimiterConfig> = {}) {
    this.config = {
      ...DEFAULT_RATE_LIMITS,
      ...config
    };

    for (const [key, value] of Object.entries(this.config)) {
      if (!Number.isSafeInteger(value) || value <= 0) {
        throw new Error(
          `${key} must be a positive integer`
        );
      }
    }
  }

  /**
   * Wait until a request can be made.
   *
   * @param estimatedTokens Estimated token usage
   */
  async acquire(
    estimatedTokens: number = 1000
  ): Promise<void> {

    this.validateTokens(estimatedTokens);

    // Enter FIFO queue. A permit is reserved
    // before the waiter is awakened.
    await this.waitForSlot();

    try {
      // Wait for requests/tokens to become available.
      await this.waitForRateLimit(estimatedTokens);

      // JavaScript executes this synchronous section
      // without interleaving another continuation.
      this.pruneOldRecords();

      const record: RequestRecord = {
        timestamp: Date.now(),
        tokens: estimatedTokens,
        completed: false
      };

      this.requestHistory.push(record);
      this.activeRecords.push(record);

    } catch (error) {
      // Release the reserved concurrency permit
      // if acquisition fails.
      this.releaseSlot();
      throw error;
    }
  }

  /**
   * Release an acquired request slot.
   *
   * @param actualTokens Actual tokens used
   */
  release(actualTokens?: number): void {

    if (this.activeRecords.length === 0) {
      throw new Error(
        "release() called without an acquired request"
      );
    }

    if (actualTokens !== undefined) {
      this.validateActualTokens(actualTokens);
    }

    // FIFO completion mapping.
    // For fully out-of-order concurrent completions,
    // use a request-specific release handle instead.
    const record = this.activeRecords.shift()!;

    record.completed = true;

    if (actualTokens !== undefined) {
      record.tokens = actualTokens;
    }

    this.releaseSlot();
  }

  /**
   * Get current rate limit status.
   */
  getStatus(): {
    activeRequests: number;
    requestsInWindow: number;
    tokensInWindow: number;
    availableRequests: number;
    availableTokens: number;
  } {

    this.pruneOldRecords();

    const requestsInWindow =
      this.requestHistory.length;

    const tokensInWindow =
      this.requestHistory.reduce(
        (sum, record) => sum + record.tokens,
        0
      );

    return {
      activeRequests: this.activeRequests,

      requestsInWindow,

      tokensInWindow,

      availableRequests: Math.max(
        0,
        this.config.maxRequestsPerMinute -
          requestsInWindow
      ),

      availableTokens: Math.max(
        0,
        this.config.maxTokensPerMinute -
          tokensInWindow
      )
    };
  }

  /**
   * Check whether a request can proceed immediately.
   */
  canProceed(
    estimatedTokens: number = 1000
  ): boolean {

    this.validateTokens(estimatedTokens);

    this.pruneOldRecords();

    const requestsInWindow =
      this.requestHistory.length;

    const tokensInWindow =
      this.requestHistory.reduce(
        (sum, record) => sum + record.tokens,
        0
      );

    return (
      this.activeRequests < this.config.maxConcurrent &&
      this.waitQueue.length === 0 &&
      requestsInWindow <
        this.config.maxRequestsPerMinute &&
      tokensInWindow + estimatedTokens <=
        this.config.maxTokensPerMinute
    );
  }

  /**
   * Wait for an available concurrent slot.
   *
   * The slot is reserved before the waiting
   * request resumes.
   */
  private async waitForSlot(): Promise<void> {

    if (
      this.activeRequests < this.config.maxConcurrent &&
      this.waitQueue.length === 0
    ) {
      this.activeRequests++;
      return;
    }

    await new Promise<void>((resolve) => {
      this.waitQueue.push(resolve);
    });

    // Slot was reserved by releaseSlot().
  }

  /**
   * Wait until request and token limits allow execution.
   *
   * The concurrency slot is already reserved,
   * so this method checks only window limits.
   */
  private async waitForRateLimit(
    estimatedTokens: number
  ): Promise<void> {

    while (true) {

      this.pruneOldRecords();

      const requestsInWindow =
        this.requestHistory.length;

      const tokensInWindow =
        this.requestHistory.reduce(
          (sum, record) => sum + record.tokens,
          0
        );

      const requestAllowed =
        requestsInWindow <
        this.config.maxRequestsPerMinute;

      const tokensAllowed =
        tokensInWindow + estimatedTokens <=
        this.config.maxTokensPerMinute;

      if (requestAllowed && tokensAllowed) {
        return;
      }

      if (this.requestHistory.length === 0) {
        throw new Error(
          "Rate limit cannot accommodate this request"
        );
      }

      const oldestTimestamp =
        this.requestHistory[0].timestamp;

      const expirationTime =
        oldestTimestamp + WINDOW_MS;

      const waitTime =
        expirationTime - Date.now() +
        WAIT_BUFFER_MS;

      const boundedWait = Math.min(
        Math.max(WAIT_BUFFER_MS, waitTime),
        MAX_WAIT_MS
      );

      await new Promise<void>((resolve) => {
        setTimeout(resolve, boundedWait);
      });
    }
  }

  /**
   * Remove records outside the 60-second window.
   */
  private pruneOldRecords(): void {

    const cutoff =
      Date.now() - WINDOW_MS;

    this.requestHistory =
      this.requestHistory.filter(
        (record) => record.timestamp > cutoff
      );
  }

  /**
   * Release a concurrency permit and wake
   * the next waiting request.
   */
  private releaseSlot(): void {

    const next = this.waitQueue.shift();

    if (next) {
      // Transfer the reserved permit directly.
      next();
    } else {
      this.activeRequests = Math.max(
        0,
        this.activeRequests - 1
      );
    }
  }

  /**
   * Validate estimated token usage.
   */
  private validateTokens(tokens: number): void {

    if (
      !Number.isSafeInteger(tokens) ||
      tokens < 0
    ) {
      throw new Error(
        "estimatedTokens must be a non-negative integer"
      );
    }

    if (tokens > this.config.maxTokensPerMinute) {
      throw new Error(
        `Estimated tokens (${tokens}) exceed ` +
        `the configured token limit ` +
        `(${this.config.maxTokensPerMinute})`
      );
    }
  }

  /**
   * Validate actual token usage.
   */
  private validateActualTokens(tokens: number): void {

    if (
      !Number.isSafeInteger(tokens) ||
      tokens < 0
    ) {
      throw new Error(
        "actualTokens must be a non-negative integer"
      );
    }
  }
}

/**
 * Wrap an asynchronous operation with rate limiting.
 *
 * Ensures the concurrency slot is released even
 * when the operation throws an error.
 */
export async function withRateLimit<T>(
  rateLimiter: RateLimiter,
  fn: () => Promise<T>,
  estimatedTokens: number = 1000
): Promise<T> {

  // Acquire before entering try/finally.
  // A failed acquire must not trigger release().
  await rateLimiter.acquire(estimatedTokens);

  try {
    return await fn();
  } finally {
    rateLimiter.release();
  }
}

/**
 * Global rate limiter instance.
 */
export const globalRateLimiter = new RateLimiter();