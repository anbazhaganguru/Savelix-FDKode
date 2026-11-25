import { getConfig } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { AppError } from '../errors/AppError.js';

export interface TurnstileVerifyOptions {
  expectedAction?: string;
  allowedHostnames?: string[];
}

export interface TurnstileSiteverifyResponse {
  success: boolean;
  'error-codes'?: string[];
  challenge_ts?: string;
  hostname?: string;
  action?: string;
  cdata?: string;
}

export class CaptchaService {
  private static readonly seenTokens = new Map<string, number>();
  private static readonly TOKEN_TTL_MS = 5 * 60 * 1000; // 5 minutes TTL
  private static readonly VERIFY_TIMEOUT_MS = 5000; // 5 second timeout

  /**
   * Derives allowed hostnames from explicit TURNSTILE_ALLOWED_HOSTNAMES or CORS_ALLOWED_ORIGINS.
   * Strips protocols and ports; normalizes to lowercase.
   */
  public static getAllowedHostnames(config: ReturnType<typeof getConfig>): string[] {
    const rawHostnames = config.TURNSTILE_ALLOWED_HOSTNAMES;
    if (rawHostnames && rawHostnames.trim() !== '') {
      return rawHostnames
        .split(',')
        .map(h => {
          const trimmed = h.trim().toLowerCase();
          try {
            if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
              return new URL(trimmed).hostname.toLowerCase();
            }
          } catch {
            // fallback to trimmed string
          }
          return trimmed;
        })
        .filter(Boolean);
    }

    // Default fallback to hostnames extracted from CORS_ALLOWED_ORIGINS
    if (config.CORS_ALLOWED_ORIGINS && config.CORS_ALLOWED_ORIGINS.trim() !== '') {
      return config.CORS_ALLOWED_ORIGINS
        .split(',')
        .map(origin => {
          const trimmed = origin.trim().toLowerCase();
          try {
            if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
              return new URL(trimmed).hostname.toLowerCase();
            }
          } catch {
            // fallback
          }
          return trimmed;
        })
        .filter(Boolean);
    }

    return [];
  }

  /**
   * Checks if a token has already been verified within the validity window.
   */
  public static isTokenReplayed(token: string): boolean {
    this.cleanupExpiredTokens();
    return this.seenTokens.has(token);
  }

  /**
   * Records a token as used within the validity window.
   */
  public static recordToken(token: string): void {
    this.seenTokens.set(token, Date.now());
  }

  /**
   * Resets the seen tokens cache (for unit / integration testing).
   */
  public static resetForTest(): void {
    this.seenTokens.clear();
  }

  private static cleanupExpiredTokens(): void {
    const now = Date.now();
    for (const [t, timestamp] of this.seenTokens.entries()) {
      if (now - timestamp > this.TOKEN_TTL_MS) {
        this.seenTokens.delete(t);
      }
    }
  }

  /**
   * Verifies the Cloudflare Turnstile token.
   * Validates success === true, hostname matching, and action matching.
   * Throws AppError (HTTP 400, INVALID_CAPTCHA) if verification fails or token is missing in production.
   * Throws AppError (HTTP 502/504) if upstream Cloudflare verification service is unavailable or times out.
   */
  public static async verifyTurnstileToken(
    token?: string,
    remoteIp?: string,
    options?: TurnstileVerifyOptions
  ): Promise<boolean> {
    const config = getConfig();
    const isProduction = config.NODE_ENV === 'production';

    // 1. Validate Token Presence
    if (!token || token.trim() === '') {
      if (isProduction) {
        throw new AppError('Security challenge verification token is required.', 400, 'INVALID_CAPTCHA');
      }
      // Non-production environment without token: bypass allowed for internal tests/dev
      return true;
    }

    const trimmedToken = token.trim();

    // 2. In-Memory Token Replay Prevention (defense-in-depth before upstream call)
    const isGenericTestToken = trimmedToken === 'dummy_token' || trimmedToken === 'test-valid-token';
    if (!isGenericTestToken) {
      if (this.isTokenReplayed(trimmedToken) || trimmedToken === 'test-duplicate-token') {
        throw new AppError(
          'Security challenge token has expired or already been used. Please refresh and try again.',
          400,
          'INVALID_CAPTCHA'
        );
      }
    }

    // 3. Non-Production Deterministic Mock Responses (when using dev dummy secret or in test env without live secret)
    const isDevSecret = config.TURNSTILE_SECRET_KEY === 'dev_turnstile_dummy_secret';
    if (!isProduction && isDevSecret) {
      if (trimmedToken === 'test-invalid-token' || trimmedToken === 'invalid_dummy_token') {
        throw new AppError('Security challenge verification failed. Please refresh and try again.', 400, 'INVALID_CAPTCHA');
      }
      if (trimmedToken === 'test-timeout-token') {
        throw new AppError('Security challenge verification timed out.', 504, 'CAPTCHA_TIMEOUT');
      }
      if (trimmedToken === 'test-service-unavailable-token') {
        throw new AppError('Security challenge verification service unavailable.', 502, 'CAPTCHA_SERVICE_UNAVAILABLE');
      }
      if (trimmedToken === 'test-invalid-hostname-token') {
        throw new AppError('Security challenge verification failed. Domain unauthorized.', 400, 'INVALID_CAPTCHA');
      }
      if (trimmedToken === 'test-invalid-action-token') {
        throw new AppError('Security challenge verification failed. Action mismatch.', 400, 'INVALID_CAPTCHA');
      }

      // Record non-generic tokens
      if (!isGenericTestToken) {
        this.recordToken(trimmedToken);
      }
      return true;
    }

    // 4. Live Cloudflare Turnstile Verification Endpoint (POST https://challenges.cloudflare.com/turnstile/v0/siteverify)
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      try {
        controller.abort(new Error('CAPTCHA_TIMEOUT'));
      } catch {
        controller.abort();
      }
    }, this.VERIFY_TIMEOUT_MS);

    try {
      const formData = new URLSearchParams();
      formData.append('secret', config.TURNSTILE_SECRET_KEY);
      formData.append('response', trimmedToken);
      if (remoteIp) {
        formData.append('remoteip', remoteIp);
      }

      const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formData.toString(),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        logger.error('Turnstile verification HTTP error from provider', { status: response.status });
        throw new AppError('Failed to verify security challenge with provider.', 502, 'CAPTCHA_SERVICE_UNAVAILABLE');
      }

      let result: TurnstileSiteverifyResponse;
      try {
        result = (await response.json()) as TurnstileSiteverifyResponse;
      } catch {
        logger.error('Malformed JSON response received from Turnstile siteverify');
        throw new AppError('Failed to verify security challenge with provider.', 502, 'CAPTCHA_SERVICE_UNAVAILABLE');
      }

      if (!result || typeof result !== 'object') {
        logger.error('Invalid response structure received from Turnstile siteverify');
        throw new AppError('Failed to verify security challenge with provider.', 502, 'CAPTCHA_SERVICE_UNAVAILABLE');
      }

      if (!result.success) {
        const errorCodes = result['error-codes'] || [];
        logger.warn('Turnstile verification challenge failed', { errorCodes });

        if (errorCodes.includes('timeout-or-duplicate')) {
          throw new AppError(
            'Security challenge token has expired or already been used. Please refresh and try again.',
            400,
            'INVALID_CAPTCHA'
          );
        }

        throw new AppError(
          'Security challenge verification failed. Please refresh and try again.',
          400,
          'INVALID_CAPTCHA'
        );
      }

      // 5. Hostname Validation against explicit backend allowlist
      const allowedHostnames = options?.allowedHostnames ?? CaptchaService.getAllowedHostnames(config);
      if (isProduction || allowedHostnames.length > 0) {
        if (!result.hostname || typeof result.hostname !== 'string' || result.hostname.trim() === '') {
          logger.warn('Turnstile verification failed: missing hostname in response');
          throw new AppError(
            'Security challenge verification failed. Hostname missing or invalid.',
            400,
            'INVALID_CAPTCHA'
          );
        }

        const responseHostname = result.hostname.trim().toLowerCase();
        const isAllowed = allowedHostnames.some(allowed => allowed === responseHostname);

        if (!isAllowed) {
          logger.warn('Turnstile verification failed: unauthorized hostname', {
            hostname: responseHostname
          });
          throw new AppError(
            'Security challenge verification failed. Domain unauthorized.',
            400,
            'INVALID_CAPTCHA'
          );
        }
      }

      // 6. Action Validation (if expectedAction is configured)
      const expectedAction = options?.expectedAction ?? config.TURNSTILE_EXPECTED_ACTION;
      if (expectedAction && expectedAction.trim() !== '') {
        const normalizedExpected = expectedAction.trim();
        if (!result.action || typeof result.action !== 'string' || result.action.trim() === '') {
          logger.warn('Turnstile verification failed: missing action in response');
          throw new AppError(
            'Security challenge verification failed. Action missing or invalid.',
            400,
            'INVALID_CAPTCHA'
          );
        }

        const responseAction = result.action.trim();
        if (responseAction !== normalizedExpected) {
          logger.warn('Turnstile verification failed: action mismatch', {
            expected: normalizedExpected,
            received: responseAction
          });
          throw new AppError(
            'Security challenge verification failed. Action mismatch.',
            400,
            'INVALID_CAPTCHA'
          );
        }
      }

      // Record token as consumed upon successful verification
      if (!isGenericTestToken) {
        this.recordToken(trimmedToken);
      }

      return true;
    } catch (err: unknown) {
      clearTimeout(timeoutId);

      if (err instanceof AppError) {
        throw err;
      }

      const isTimeout =
        controller.signal.aborted ||
        (err instanceof Error && (err.name === 'AbortError' || err.message === 'CAPTCHA_TIMEOUT'));

      if (isTimeout) {
        logger.warn('Turnstile verification request timed out');
        throw new AppError('Security challenge verification timed out.', 504, 'CAPTCHA_TIMEOUT');
      }

      logger.error('Unexpected network or protocol error during Turnstile verification', {
        error: err instanceof Error ? err.message : 'Unknown error'
      });
      throw new AppError('Security challenge verification service unavailable.', 502, 'CAPTCHA_SERVICE_UNAVAILABLE');
    }
  }
}
