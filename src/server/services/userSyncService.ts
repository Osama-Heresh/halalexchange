import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { getDb } from '../../db/index.ts';
import { rolePermissions, userRoles, users } from '../../db/schema.ts';
import type { RoleCode } from '../../shared/types/domain.ts';
import { getServerConfig } from '../config/env.ts';
import { appendAuditLog } from './auditService.ts';

export interface SyncedAuthIdentity {
  user: {
    id: string;
    firebaseUid: string;
    email: string;
    emailVerified: boolean;
    fullName: string;
    preferredLocale: string;
    accountStatus: string;
  };
  roles: RoleCode[];
  permissions: string[];
  isNewRegistration: boolean;
}

export async function syncVerifiedFirebaseUser(
  decodedToken: DecodedIdToken,
  correlationId: string,
  ipAddress?: string | null,
): Promise<SyncedAuthIdentity> {
  const db = getDb();
  const config = getServerConfig();
  const normalizedEmail = (decodedToken.email ?? '').trim().toLowerCase();
  if (!normalizedEmail) {
    throw new Error('Verified Firebase token does not contain an email address.');
  }
  const fullName = typeof decodedToken.name === 'string' ? decodedToken.name.trim() : '';
  const emailVerified = Boolean(decodedToken.email_verified);

  return db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(users)
      .where(eq(users.firebaseUid, decodedToken.uid))
      .limit(1);

    const isNewRegistration = existingRows.length === 0;

    const upserted = await tx
      .insert(users)
      .values({
        firebaseUid: decodedToken.uid,
        email: normalizedEmail,
        emailVerified,
        fullName,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.firebaseUid,
        set: {
          email: normalizedEmail,
          emailVerified,
          fullName: fullName || undefined,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .returning();

    const dbUser = upserted[0];

    let activeRoleRows = await tx
      .select({ roleCode: userRoles.roleCode })
      .from(userRoles)
      .where(and(eq(userRoles.userId, dbUser.id), isNull(userRoles.revokedAt)));

    // Assign default least-privilege role strictly on initial registration
    if (activeRoleRows.length === 0) {
      await tx.insert(userRoles).values({
        userId: dbUser.id,
        roleCode: 'INDIVIDUAL_CUSTOMER',
        grantedByUserId: null,
        grantReason: 'Default least-privilege registration role',
      });

      activeRoleRows = [{ roleCode: 'INDIVIDUAL_CUSTOMER' }];

      await appendAuditLog(
        {
          actorUserId: dbUser.id,
          actorFirebaseUid: decodedToken.uid,
          actorRoleCode: 'INDIVIDUAL_CUSTOMER',
          moduleBoundary: 'identity',
          actionName: 'USER_REGISTERED_AND_SYNCED',
          targetEntityType: 'users',
          targetEntityId: dbUser.id,
          outcome: 'SUCCESS',
          justification: 'Automatic PostgreSQL user synchronization on first verified Firebase authentication',
          newValues: { email: normalizedEmail, assignedRole: 'INDIVIDUAL_CUSTOMER', emailVerified },
          ipAddress: ipAddress ?? null,
          requestCorrelationId: correlationId,
        },
        tx,
      );
    }

    // One-time verified bootstrap of INITIAL_PLATFORM_OWNER_EMAIL when email is verified and no PLATFORM_OWNER exists yet
    if (
      emailVerified &&
      config.initialPlatformOwnerEmail &&
      normalizedEmail === config.initialPlatformOwnerEmail &&
      !activeRoleRows.some((r) => r.roleCode === 'PLATFORM_OWNER')
    ) {
      const existingOwners = await tx
        .select({ id: userRoles.id })
        .from(userRoles)
        .where(and(eq(userRoles.roleCode, 'PLATFORM_OWNER'), isNull(userRoles.revokedAt)))
        .limit(1);

      if (existingOwners.length === 0) {
        await tx
          .insert(userRoles)
          .values({
            userId: dbUser.id,
            roleCode: 'PLATFORM_OWNER',
            grantedByUserId: null,
            grantReason: 'Initial verified platform owner bootstrap via INITIAL_PLATFORM_OWNER_EMAIL',
          })
          .onConflictDoUpdate({
            target: [userRoles.userId, userRoles.roleCode],
            set: {
              revokedAt: null,
              revokedByUserId: null,
              grantReason: 'Initial verified platform owner bootstrap via INITIAL_PLATFORM_OWNER_EMAIL',
              grantedAt: new Date(),
            },
          });

        activeRoleRows = [...activeRoleRows, { roleCode: 'PLATFORM_OWNER' }];

        await appendAuditLog(
          {
            actorUserId: dbUser.id,
            actorFirebaseUid: decodedToken.uid,
            actorRoleCode: 'PLATFORM_OWNER',
            moduleBoundary: 'identity',
            actionName: 'INITIAL_PLATFORM_OWNER_BOOTSTRAPPED',
            targetEntityType: 'user_roles',
            targetEntityId: dbUser.id,
            outcome: 'SUCCESS',
            justification: 'One-time verified bootstrap via INITIAL_PLATFORM_OWNER_EMAIL when zero PLATFORM_OWNER existed',
            newValues: { email: normalizedEmail, grantedRole: 'PLATFORM_OWNER' },
            ipAddress: ipAddress ?? null,
            requestCorrelationId: correlationId,
          },
          tx,
        );
      }
    }

    const assignedRoles = activeRoleRows.map((r) => r.roleCode as RoleCode);
    const permRows =
      assignedRoles.length > 0
        ? await tx
            .select({ permissionCode: rolePermissions.permissionCode })
            .from(rolePermissions)
            .where(inArray(rolePermissions.roleCode, assignedRoles))
        : [];

    const uniquePerms = Array.from(new Set(permRows.map((p) => p.permissionCode)));

    return {
      user: {
        id: dbUser.id,
        firebaseUid: dbUser.firebaseUid,
        email: dbUser.email,
        emailVerified: dbUser.emailVerified,
        fullName: dbUser.fullName,
        preferredLocale: dbUser.preferredLocale,
        accountStatus: dbUser.accountStatus,
      },
      roles: assignedRoles,
      permissions: uniquePerms,
      isNewRegistration,
    };
  });
}
