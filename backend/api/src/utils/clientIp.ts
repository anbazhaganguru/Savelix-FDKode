import type { Request } from 'express';
import net from 'node:net';

/**
 * Normalizes an IP address string by trimming whitespace and stripping IPv4-mapped IPv6 prefixes (::ffff:).
 *
 * @param ip Raw IP string, possibly undefined or null
 * @returns Clean normalized IP string or 'unknown_ip' if missing/empty
 */
export function normalizeIp(ip: string | undefined | null): string {
  if (!ip) return 'unknown_ip';
  let normalized = ip.trim();
  if (normalized.startsWith('::ffff:')) {
    normalized = normalized.substring(7);
  }
  return normalized || 'unknown_ip';
}

/**
 * Validates whether a string is a syntactically valid IPv4 or IPv6 address.
 *
 * @param ip IP string to evaluate
 * @returns boolean indicating valid IPv4 or IPv6
 */
export function isValidIp(ip: string | undefined | null): boolean {
  if (!ip) return false;
  const normalized = normalizeIp(ip);
  if (normalized === 'unknown_ip') return false;
  return net.isIP(normalized) !== 0;
}

/**
 * Centralized Trusted Client-IP Resolver.
 *
 * Resolves client IP strictly through Express's trusted proxy pipeline (`req.ip`),
 * which delegates to `proxy-addr` and respects the application's configured `trust proxy` setting.
 *
 * INVARIANT: Never directly inspects raw `req.headers['x-forwarded-for']`.
 * Reading client-supplied headers directly permits arbitrary client IP spoofing in audit logs.
 *
 * Security & Reliability Guarantees:
 * 1. Delegates to Express `req.ip` which parses proxy headers according to configured trust hops/subnets.
 * 2. Normalizes IPv4-mapped IPv6 addresses (`::ffff:192.0.2.1` -> `192.0.2.1`).
 * 3. Validates that the resolved string is a legitimate IPv4 or IPv6 address via `net.isIP`.
 * 4. If `req.ip` contains malformed or non-IP data (e.g. from an unverified header), falls back to the physical socket address.
 * 5. If all sources are empty or invalid, safely defaults to `'127.0.0.1'`.
 * 6. Never throws exceptions and never logs sensitive request data.
 */
export function getClientIp(req: Request): string {
  // 1. Primary: Use Express req.ip (evaluated via proxy-addr against configured trust proxy)
  let rawIp: string | undefined = req.ip;

  // 2. Secondary fallback: direct physical socket / connection remote address
  if (!rawIp) {
    rawIp = req.socket?.remoteAddress || (req as unknown as { connection?: { remoteAddress?: string } }).connection?.remoteAddress;
  }

  // 3. Normalize IP (strip ::ffff:, trim)
  const normalized = normalizeIp(rawIp);

  // 4. Validate that normalized string is a legitimate IPv4 or IPv6 address
  if (normalized !== 'unknown_ip' && net.isIP(normalized) !== 0) {
    return normalized;
  }

  // 5. If Express req.ip resolved to malformed non-IP data, inspect socket remoteAddress directly
  const socketIp = req.socket?.remoteAddress || (req as unknown as { connection?: { remoteAddress?: string } }).connection?.remoteAddress;
  if (socketIp) {
    const normalizedSocket = normalizeIp(socketIp);
    if (normalizedSocket !== 'unknown_ip' && net.isIP(normalizedSocket) !== 0) {
      return normalizedSocket;
    }
  }

  // 6. Ultimate safe fallback
  return '127.0.0.1';
}
