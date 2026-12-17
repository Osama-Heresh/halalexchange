import type { NextFunction, Request, Response } from 'express';
import { isPostgresConfigured } from '../../db/index.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import type { RoleCode } from '../../shared/types/domain.ts';
import { appendAuditLog } from '../services/auditService.ts';
import { syncVerifiedFirebaseUser, type SyncedAuthIdentity } from '../services/userSyncService.ts';

export interface AuthenticatedRequest extends Request {
  correlationId?: string;
  authContext?: SyncedAuthIdentity;
}

export function attachCorrelationId(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const correlationId = crypto.randomUUID();
  req.correlationId = correlationId;
  res.setHeader('X-Correlation-Id', correlationId);
  res.setHeader('X-Execution-Mode', 'DEMO_ONLY');
  next();
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!isPostgresConfigured()) {
    res.status(503).json({
      ok: false,
      error: {
        code: 'DATABASE_NOT_CONFIGURED',
        message: 'PostgreSQL is not configured. Persistent authentication and RBAC require PostgreSQL.',
      },
      meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId ?? 'unknown' },
    });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      ok: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Missing Authorization Bearer Firebase ID token.',
      },
      meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId ?? 'unknown' },
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      ok: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Empty Firebase ID token.',
      },
      meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId ?? 'unknown' },
    });
    return;
  }

  try {
    // Verify signature, expiration, issuer, and audience against Google's public certs (zero IAM needed).
    // Account suspension/status is enforced authoritatively via PostgreSQL users.accountStatus below.
    const decoded = await adminAuth.verifyIdToken(token);
    const synced = await syncVerifiedFirebaseUser(
      decoded,
      req.correlationId ?? crypto.randomUUID(),
      req.ip || req.socket.remoteAddress || null,
    );

    if (synced.user.accountStatus !== 'ACTIVE') {
      res.status(403).json({
        ok: false,
        error: {
          code: 'ACCOUNT_INACTIVE',
          message: 'Account is suspended or inactive.',
        },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId ?? 'unknown' },
      });
      return;
    }

    req.authContext = synced;
    next();
  } catch (err) {
    const code = err instanceof Error ? err.message : 'Invalid token';
    res.status(401).json({
      ok: false,
      error: {
        code: 'INVALID_OR_EXPIRED_TOKEN',
        message: `Firebase ID token verification failed: ${code}`,
      },
      meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId ?? 'unknown' },
    });
  }
}

export async function optionalAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ') || !isPostgresConfigured()) {
    next();
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next();
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const synced = await syncVerifiedFirebaseUser(
      decoded,
      req.correlationId ?? crypto.randomUUID(),
      req.ip || req.socket.remoteAddress || null,
    );
    if (synced.user.accountStatus === 'ACTIVE') {
      req.authContext = synced;
    }
  } catch {
    // Graceful fallback for optional auth: proceed without context
  }
  next();
}


export function requirePermission(permissionCode: string, moduleBoundary: string) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const ctx = req.authContext;
    if (!ctx) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      });
      return;
    }

    if (!ctx.permissions.includes(permissionCode)) {
      try {
        await appendAuditLog({
          actorUserId: ctx.user.id,
          actorFirebaseUid: ctx.user.firebaseUid,
          actorRoleCode: ctx.roles[0] ?? 'NONE',
          moduleBoundary,
          actionName: 'UNAUTHORIZED_PERMISSION_ATTEMPT',
          targetEntityType: 'permission',
          targetEntityId: permissionCode,
          outcome: 'DENIED',
          justification: `Missing required permission '${permissionCode}' on ${req.method} ${req.path}`,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
        });
      } catch (auditErr) {
        console.error('Failed to record access denial audit log:', auditErr);
      }

      res.status(403).json({
        ok: false,
        error: {
          code: 'RBAC_FORBIDDEN',
          message: `Access denied: missing permission '${permissionCode}'.`,
        },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId ?? 'unknown' },
      });
      return;
    }

    next();
  };
}

export function requireAnyRole(allowedRoles: RoleCode[], moduleBoundary: string) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const ctx = req.authContext;
    if (!ctx) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      });
      return;
    }

    const hasMatch = ctx.roles.some((r) => allowedRoles.includes(r));
    if (!hasMatch) {
      try {
        await appendAuditLog({
          actorUserId: ctx.user.id,
          actorFirebaseUid: ctx.user.firebaseUid,
          actorRoleCode: ctx.roles[0] ?? 'NONE',
          moduleBoundary,
          actionName: 'UNAUTHORIZED_ROLE_ATTEMPT',
          targetEntityType: 'route',
          targetEntityId: `${req.method} ${req.path}`,
          outcome: 'DENIED',
          justification: `Roles [${ctx.roles.join(', ')}] lacked required roles [${allowedRoles.join(', ')}]`,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
        });
      } catch (auditErr) {
        console.error('Failed to record role denial audit log:', auditErr);
      }

      res.status(403).json({
        ok: false,
        error: {
          code: 'RBAC_FORBIDDEN',
          message: 'Access denied for your assigned role.',
        },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId ?? 'unknown' },
      });
      return;
    }

    next();
  };
}
