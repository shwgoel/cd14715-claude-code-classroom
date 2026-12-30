/**
 * Custom error class for review operations
 */
export class ReviewError extends Error {
  constructor(
    message: string,
    public code: string,
    public metadata?: Record<string, unknown>
  ) {
    super(message);

    this.name = "ReviewError";

    Object.setPrototypeOf(this, ReviewError.prototype);

    Error.captureStackTrace?.(this, ReviewError);
  }
}

/**
 * Error codes for the review system
 */
export const ErrorCodes = {
  // Configuration errors
  MISSING_API_KEY: "MISSING_API_KEY",
  MISSING_GITHUB_TOKEN: "MISSING_GITHUB_TOKEN",
  INVALID_CONFIG: "INVALID_CONFIG",

  // GitHub errors
  PR_NOT_FOUND: "PR_NOT_FOUND",
  FILE_NOT_FOUND: "FILE_NOT_FOUND",
  GITHUB_API_ERROR: "GITHUB_API_ERROR",
  RATE_LIMITED: "RATE_LIMITED",

  // Agent errors
  AGENT_TIMEOUT: "AGENT_TIMEOUT",
  AGENT_FAILED: "AGENT_FAILED",
  STRUCTURED_OUTPUT_FAILED: "STRUCTURED_OUTPUT_FAILED",

  // General errors
  RETRY_EXHAUSTED: "RETRY_EXHAUSTED",
  VALIDATION_FAILED: "VALIDATION_FAILED",
  UNKNOWN_ERROR: "UNKNOWN_ERROR"
} as const;

/**
 * Type representing supported error codes
 */
export type ErrorCode =
  typeof ErrorCodes[keyof typeof ErrorCodes];

/**
 * Check whether an error is a ReviewError
 */
export function isReviewError(
  error: unknown
): error is ReviewError {
  return error instanceof ReviewError;
}

/**
 * Format an error for logging or display
 */
export function formatError(
  error: unknown
): string {
  if (isReviewError(error)) {
    return `[${error.code}] ${error.message}`;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

/**
 * Retry an asynchronous operation using exponential backoff.
 *
 * Algorithm:
 * 1. Execute the function.
 * 2. Return immediately if successful.
 * 3. If it fails, calculate exponential backoff.
 * 4. Add random jitter between 0 and 100 milliseconds.
 * 5. Wait before retrying.
 * 6. Throw RETRY_EXHAUSTED when all attempts fail.
 *
 * Example:
 * maxRetries = 3
 * delayMs = 1000
 *
 * Total attempts = 4
 *
 * Delays:
 * Retry 1: 1000-1100ms
 * Retry 2: 2000-2100ms
 * Retry 3: 4000-4100ms
 *
 * @param fn Async function to retry
 * @param maxRetries Number of retries after initial attempt
 * @param delayMs Initial retry delay in milliseconds
 * @returns Successful function result
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  delayMs: number = 1000
): Promise<T> {

  // Validate retry configuration
  if (
    !Number.isInteger(maxRetries) ||
    maxRetries < 0
  ) {
    throw new ReviewError(
      "maxRetries must be a non-negative integer",
      ErrorCodes.INVALID_CONFIG,
      { maxRetries }
    );
  }

  if (
    !Number.isFinite(delayMs) ||
    delayMs < 0
  ) {
    throw new ReviewError(
      "delayMs must be a non-negative number",
      ErrorCodes.INVALID_CONFIG,
      { delayMs }
    );
  }

  let lastError: unknown;

  // Initial attempt + configured retries
  for (
    let attempt = 0;
    attempt <= maxRetries;
    attempt++
  ) {

    try {

      // Execute operation
      const result = await fn();

      // Return immediately on success
      return result;

    } catch (error) {

      lastError = error;

      // Stop when retries are exhausted
      if (attempt === maxRetries) {
        break;
      }

      // Exponential backoff
      const backoffDelay =
        delayMs * Math.pow(2, attempt);

      // Random jitter between 0 and 100ms
      const jitter =
        Math.random() * 100;

      // Total delay
      const totalDelay =
        backoffDelay + jitter;

      console.warn(
        `Attempt ${attempt + 1} failed. ` +
        `Retrying in ${Math.round(totalDelay)}ms. ` +
        `Reason: ${formatError(error)}`
      );

      // Wait before retrying
      await new Promise<void>((resolve) => {
        setTimeout(resolve, totalDelay);
      });

    }
  }

  // All attempts failed
  throw new ReviewError(
    `Operation failed after ${maxRetries + 1} attempts: ` +
      formatError(lastError),

    ErrorCodes.RETRY_EXHAUSTED,

    {
      maxRetries,
      totalAttempts: maxRetries + 1,
      lastError: formatError(lastError)
    }
  );
}

/**
 * Execute an asynchronous operation with a timeout.
 *
 * Uses Promise.race() to determine whether the operation
 * or timeout completes first.
 *
 * @param fn Async operation to execute
 * @param timeoutMs Timeout duration in milliseconds
 * @param errorMessage Optional timeout error message
 * @returns Result if operation completes before timeout
 *
 * @throws ReviewError with AGENT_TIMEOUT code
 */
export async function withTimeout<T>(
  fn: () => Promise<T>,
  timeoutMs: number,
  errorMessage: string = "Operation timed out"
): Promise<T> {

  // Validate timeout configuration
  if (
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0
  ) {
    throw new ReviewError(
      "timeoutMs must be a positive number",
      ErrorCodes.INVALID_CONFIG,
      { timeoutMs }
    );
  }

  let timeoutId:
    ReturnType<typeof setTimeout> | undefined;

  try {

    // Create timeout promise
    const timeoutPromise =
      new Promise<never>((_, reject) => {

        timeoutId = setTimeout(() => {

          reject(
            new ReviewError(
              errorMessage,
              ErrorCodes.AGENT_TIMEOUT,
              { timeoutMs }
            )
          );

        }, timeoutMs);

      });

    // Race operation against timeout
    const result = await Promise.race([
      Promise.resolve().then(fn),
      timeoutPromise
    ]);

    return result;

  } finally {

    // Clear timer to avoid resource leaks
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }

  }
}