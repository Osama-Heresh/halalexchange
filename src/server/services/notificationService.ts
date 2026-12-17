import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { getDb, isPostgresConfigured } from '../../db/index.ts';
import { appNotifications, userRoles } from '../../db/schema.ts';
import type { RoleCode } from '../../shared/types/domain.ts';

type DbExecutor = ReturnType<typeof getDb>;

export interface CreateNotificationInput {
  recipientUserId: string;
  applicationId?: string | null;
  notificationType: string;
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
}

/**
 * Persists an in-app notification in PostgreSQL.
 * Email delivery is explicitly marked FALSE / IN_APP_ONLY unless an external email provider is provisioned.
 */
export async function createNotification(
  input: CreateNotificationInput,
  executor?: Pick<DbExecutor, 'insert'>,
): Promise<void> {
  if (!isPostgresConfigured()) return;
  const db = executor ?? getDb();
  await db.insert(appNotifications).values({
    recipientUserId: input.recipientUserId,
    applicationId: input.applicationId ?? null,
    notificationType: input.notificationType,
    titleEn: input.titleEn.slice(0, 200),
    titleAr: input.titleAr.slice(0, 200),
    bodyEn: input.bodyEn,
    bodyAr: input.bodyAr,
    deliveryChannel: 'IN_APP_ONLY',
    emailConfigured: false,
    isRead: false,
  });
}

export async function notifyUsersByRoles(
  roles: RoleCode[],
  input: Omit<CreateNotificationInput, 'recipientUserId'>,
): Promise<number> {
  if (!isPostgresConfigured() || roles.length === 0) return 0;
  const db = getDb();
  const rows = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(and(inArray(userRoles.roleCode, roles), isNull(userRoles.revokedAt)));

  const uniqueUserIds = Array.from(new Set(rows.map((r) => r.userId)));
  if (uniqueUserIds.length === 0) return 0;

  await db.insert(appNotifications).values(
    uniqueUserIds.map((userId) => ({
      recipientUserId: userId,
      applicationId: input.applicationId ?? null,
      notificationType: input.notificationType,
      titleEn: input.titleEn.slice(0, 200),
      titleAr: input.titleAr.slice(0, 200),
      bodyEn: input.bodyEn,
      bodyAr: input.bodyAr,
      deliveryChannel: 'IN_APP_ONLY',
      emailConfigured: false,
      isRead: false,
    })),
  );
  return uniqueUserIds.length;
}

export async function listUserNotifications(userId: string, limit = 40) {
  const db = getDb();
  return db
    .select()
    .from(appNotifications)
    .where(eq(appNotifications.recipientUserId, userId))
    .orderBy(desc(appNotifications.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
}

export async function markNotificationRead(userId: string, notificationId: string) {
  const db = getDb();
  const updated = await db
    .update(appNotifications)
    .set({ isRead: true, readAt: new Date() })
    .where(and(eq(appNotifications.id, notificationId), eq(appNotifications.recipientUserId, userId)))
    .returning();
  return updated[0] ?? null;
}
