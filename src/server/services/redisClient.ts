import type { NextFunction, Request, Response } from 'express';
import Redis from 'ioredis';
import { getServerConfig } from '../config/env.ts';

let redisClient: Redis | null = null;
let redisInitAttempted = false;
let lastRedisError: string | null = null;
let lastFailureAt = 0;
let inFlightConnect: Promise<boolean> | null = null;

const REDIS_PROBE_COOLDOWN_MS = 30_000;

interface MemoryWindowEntry {
  count: number;
  resetAt: number;
}

const devFallbackRateMap = new Map<string, MemoryWindowEntry>();

export function isRedisConfigured(): boolean {
  return Boolean(process.env['REDIS_URL']?.trim());
}

export function resetRedisFailureCooldownForTest(): void {
  lastFailureAt = 0;
}

export function getRedisClient(): Redis | null {
  if (!isRedisConfigured()) return null;

  if (redisClient && redisClient.status === 'end' && Date.now() - lastFailureAt > REDIS_PROBE_COOLDOWN_MS) {
    redisClient = null;
    redisInitAttempted = false;
  }

  if (!redisInitAttempted) {
    redisInitAttempted = true;
    redisClient = new Redis(process.env['REDIS_URL']!.trim(), {
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
      enableOfflineQueue: false,
      lazyConnect: true,
      // Disable infinite background reconnect loops; checkRedisConnectivity() retries after cooldown
      retryStrategy: () => null,
    });
    redisClient.on('ready', () => {
      lastRedisError = null;
      lastFailureAt = 0;
    });
    redisClient.on('error', (err) => {
      // Capture error state cleanly for /api/v1/ready without spamming stderr when falling back
      lastRedisError = err.message;
      lastFailureAt = Date.now();
    });
  }
  return redisClient;
}

async function ensureRedisConnected(): Promise<boolean> {
  if (!isRedisConfigured()) return false;
  if (lastFailureAt > 0 && Date.now() - lastFailureAt <= REDIS_PROBE_COOLDOWN_MS) {
    return false;
  }

  const client = getRedisClient();
  if (!client) return false;
  if (client.status === 'ready') return true;
  if (client.status === 'end') return false;

  if (!inFlightConnect) {
    inFlightConnect = (async () => {
      try {
        if (client.status === 'wait') {
          await client.connect();
        }
        const pong = await client.ping();
        if (pong === 'PONG') {
          lastRedisError = null;
          lastFailureAt = 0;
          return true;
        }
        return false;
      } catch (err) {
        lastFailureAt = Date.now();
        lastRedisError = err instanceof Error ? err.message : 'Redis connection failed';
        return false;
      } finally {
        inFlightConnect = null;
      }
    })();
  }

  return inFlightConnect;
}

export async function checkRedisConnectivity(): Promise<{
  configured: boolean;
  connected: boolean;
  mode: 'operational' | 'not_configured' | 'unavailable_fallback' | 'required_unavailable';
  requiredInProduction: boolean;
  devFallbackActive: boolean;
  error?: string;
}> {
  const isProd = getServerConfig().nodeEnv === 'production';

  if (!isRedisConfigured()) {
    return {
      configured: false,
      connected: false,
      mode: isProd ? 'required_unavailable' : 'not_configured',
      requiredInProduction: true,
      devFallbackActive: !isProd,
      ...(isProd ? { error: 'REDIS_URL is required in production.' } : {}),
    };
  }

  const connected = await ensureRedisConnected();
  if (connected) {
    return {
      configured: true,
      connected: true,
      mode: 'operational',
      requiredInProduction: true,
      devFallbackActive: false,
    };
  }

  return {
    configured: true,
    connected: false,
    mode: isProd ? 'required_unavailable' : 'unavailable_fallback',
    requiredInProduction: true,
    devFallbackActive: !isProd,
    error: lastRedisError ?? 'Redis server unreachable',
  };
}

export function createRateLimiter(options: { windowSeconds: number; maxRequests: number; keyPrefix: string }) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const config = getServerConfig();
    const isProduction = config.nodeEnv === 'production';
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `ratelimit:${options.keyPrefix}:${ip}`;

    const connected = await ensureRedisConnected();
    const client = getRedisClient();

    if (connected && client && client.status === 'ready') {
      try {
        const count = await client.incr(key);
        if (count === 1) {
          await client.expire(key, options.windowSeconds);
        }
        res.setHeader('X-RateLimit-Backend', 'redis');
        res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
        res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - count)));

        if (count > options.maxRequests) {
          res.status(429).json({
            ok: false,
            error: {
              code: 'RATE_LIMIT_EXCEEDED',
              message: 'Too many requests. Please retry after the rate-limit window.',
            },
          });
          return;
        }
        next();
        return;
      } catch (err) {
        lastFailureAt = Date.now();
        lastRedisError = err instanceof Error ? err.message : 'Redis rate-limit execution error';
      }
    }

    // Strict production guard: NEVER silently fall back to process-local memory in production
    if (isProduction) {
      res.setHeader('X-RateLimit-Backend', 'redis-required-unavailable');
      res.status(503).json({
        ok: false,
        error: {
          code: 'RATE_LIMITER_UNAVAILABLE',
          message: 'Distributed Redis rate limiter is required in production and is currently unavailable.',
        },
        meta: { executionMode: config.executionMode },
      });
      return;
    }

    // Strictly development-only in-memory rate limiter fallback
    const now = Date.now();
    if (devFallbackRateMap.size > 5000) {
      for (const [k, v] of devFallbackRateMap.entries()) {
        if (now > v.resetAt) devFallbackRateMap.delete(k);
      }
    }
    const existing = devFallbackRateMap.get(key);
    if (!existing || now > existing.resetAt) {
      devFallbackRateMap.set(key, { count: 1, resetAt: now + options.windowSeconds * 1000 });
      res.setHeader('X-RateLimit-Backend', 'in-memory-dev-fallback');
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(options.maxRequests - 1));
      next();
      return;
    }

    existing.count += 1;
    res.setHeader('X-RateLimit-Backend', 'in-memory-dev-fallback');
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - existing.count)));

    if (existing.count > options.maxRequests) {
      res.status(429).json({
        ok: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many requests (development fallback rate limiter).',
        },
      });
      return;
    }
    next();
  };
}

export async function getCachedValue(key: string): Promise<string | null> {
  const client = getRedisClient();
  if (!client || client.status !== 'ready') return null;
  try {
    return await client.get(key);
  } catch {
    return null;
  }
}

export async function setCachedValue(key: string, value: string, ttlSeconds: number): Promise<void> {
  const client = getRedisClient();
  if (!client || client.status !== 'ready') return;
  try {
    await client.set(key, value, 'EX', ttlSeconds);
  } catch {
    // Non-fatal cache write failure
  }
}

export async function deleteCachedValue(key: string): Promise<void> {
  const client = getRedisClient();
  if (!client || client.status !== 'ready') return;
  try {
    await client.del(key);
  } catch {
    // Non-fatal cache invalidation failure
  }
}
