import crypto from 'crypto';
import * as dotenv from 'dotenv';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

dotenv.config();

export const RBAC_ROLES_SEED = [
  {
    roleCode: 'PLATFORM_OWNER',
    displayNameEn: 'Platform Owner',
    displayNameAr: 'مالك المنصة',
    hierarchyTier: 1,
    isInternal: true,
    description: 'Executive governance, dual-control final production authorization, and strategic boundary oversight.',
  },
  {
    roleCode: 'SUPER_ADMINISTRATOR',
    displayNameEn: 'Super Administrator',
    displayNameAr: 'مدير النظام الأعلى',
    hierarchyTier: 2,
    isInternal: true,
    description: 'Operational configuration, role provisioning (excluding audit alteration), and partner adapter staging.',
  },
  {
    roleCode: 'COMPLIANCE_OFFICER',
    displayNameEn: 'Compliance Officer',
    displayNameAr: 'مسؤول الامتثال',
    hierarchyTier: 3,
    isInternal: true,
    description: 'Human-only KYC/KYB decisions, sanctions screening review, regulatory holds, and audit inspection.',
  },
  {
    roleCode: 'SHARIA_GOVERNANCE_REVIEWER',
    displayNameEn: 'Sharia Governance Reviewer',
    displayNameAr: 'مراجع الحوكمة الشرعية',
    hierarchyTier: 3,
    isInternal: true,
    description: 'Human verification of certificates issued by Halal Certification Platform and Sharia monitoring.',
  },
  {
    roleCode: 'LISTING_COMMITTEE_MEMBER',
    displayNameEn: 'Listing Committee Member',
    displayNameAr: 'عضو لجنة الإدراج',
    hierarchyTier: 4,
    isInternal: true,
    description: 'Independent Technical, Legal, Security, Liquidity, and Risk assessments for certified assets.',
  },
  {
    roleCode: 'CUSTOMER_SUPPORT',
    displayNameEn: 'Customer Support',
    displayNameAr: 'دعم العملاء',
    hierarchyTier: 5,
    isInternal: true,
    description: 'Read-only customer triage and demo workspace assistance; zero balance or KYC override rights.',
  },
  {
    roleCode: 'PROJECT_APPLICANT',
    displayNameEn: 'Project Applicant',
    displayNameAr: 'مقدم طلب إدراج مشروع',
    hierarchyTier: 8,
    isInternal: false,
    description: 'Submits spot listing applications exclusively for assets holding a verified Halal Certificate ID.',
  },
  {
    roleCode: 'INDIVIDUAL_CUSTOMER',
    displayNameEn: 'Individual Customer',
    displayNameAr: 'عميل فرد',
    hierarchyTier: 9,
    isInternal: false,
    description: 'Default registered customer role: certificate lookup, eligibility onboarding, and DEMO spot trading.',
  },
] as const;

export const PERMISSIONS_SEED = [
  { permissionCode: 'architecture:read', moduleBoundary: 'admin-console', actionType: 'READ', description: 'View architecture and governance blueprint' },
  { permissionCode: 'rbac:read', moduleBoundary: 'admin-console', actionType: 'READ', description: 'Inspect RBAC role matrix and role assignments' },
  { permissionCode: 'rbac:assign', moduleBoundary: 'admin-console', actionType: 'ADMIN', description: 'Assign or revoke least-privilege roles (non-self)' },
  { permissionCode: 'audit:read', moduleBoundary: 'compliance-audit', actionType: 'READ', description: 'Read immutable audit logs' },
  { permissionCode: 'certificate:read', moduleBoundary: 'certificate-registry', actionType: 'READ', description: 'Read certificate registry and status history' },
  { permissionCode: 'certificate:register', moduleBoundary: 'certificate-registry', actionType: 'CREATE', description: 'Manually register Halal certificates' },
  { permissionCode: 'certificate:verify_human', moduleBoundary: 'certificate-registry', actionType: 'APPROVE', description: 'Perform human verification of Halal certificates' },
  { permissionCode: 'certificate:suspend', moduleBoundary: 'certificate-registry', actionType: 'ADMIN', description: 'Suspend active Halal certificate' },
  { permissionCode: 'certificate:withdraw', moduleBoundary: 'certificate-registry', actionType: 'ADMIN', description: 'Withdraw or revoke Halal certificate' },
  { permissionCode: 'certificate:review', moduleBoundary: 'certificate-registry', actionType: 'REVIEW', description: 'Flag Halal certificate for operational review' },
  { permissionCode: 'certificate:admin', moduleBoundary: 'certificate-registry', actionType: 'ADMIN', description: 'Administrative oversight of certificate registry' },
  { permissionCode: 'listing:read', moduleBoundary: 'project-listing-portal', actionType: 'READ', description: 'View project listing applications' },
  { permissionCode: 'listing:submit', moduleBoundary: 'project-listing-portal', actionType: 'CREATE', description: 'Submit spot listing application' },
  { permissionCode: 'listing:assess', moduleBoundary: 'project-listing-portal', actionType: 'REVIEW', description: 'Record 5-pillar assessment findings' },
  { permissionCode: 'kyc:read', moduleBoundary: 'compliance-audit', actionType: 'READ', description: 'View KYC verification queue' },
  { permissionCode: 'kyc:decide', moduleBoundary: 'compliance-audit', actionType: 'APPROVE', description: 'Human Compliance Officer KYC approval/rejection' },
  { permissionCode: 'spot_demo:trade', moduleBoundary: 'customer-portal', actionType: 'CREATE', description: 'Submit DEMO_ONLY spot orders' },
  { permissionCode: 'document:upload', moduleBoundary: 'object-storage', actionType: 'CREATE', description: 'Register private document metadata' },
  { permissionCode: 'document:download', moduleBoundary: 'object-storage', actionType: 'READ', description: 'Authorize private document download access' },
  { permissionCode: 'ai_advisory:request', moduleBoundary: 'compliance-audit', actionType: 'CREATE', description: 'Request non-authoritative Gemini governance brief' },
] as const;

export const ROLE_PERMISSION_MAP: Record<string, string[]> = {
  PLATFORM_OWNER: [
    'architecture:read', 'rbac:read', 'rbac:assign', 'audit:read',
    'certificate:read', 'certificate:register', 'certificate:verify_human',
    'certificate:suspend', 'certificate:withdraw', 'certificate:review', 'certificate:admin',
    'listing:read', 'document:download', 'ai_advisory:request',
  ],
  SUPER_ADMINISTRATOR: [
    'architecture:read', 'rbac:read', 'rbac:assign', 'audit:read',
    'certificate:read', 'certificate:register', 'certificate:review', 'certificate:admin',
    'listing:read', 'document:upload', 'document:download', 'ai_advisory:request',
  ],
  COMPLIANCE_OFFICER: [
    'architecture:read', 'rbac:read', 'audit:read', 'certificate:read', 'certificate:review',
    'listing:read', 'listing:assess', 'kyc:read', 'kyc:decide', 'document:download', 'ai_advisory:request',
  ],
  SHARIA_GOVERNANCE_REVIEWER: [
    'architecture:read', 'audit:read', 'certificate:read', 'certificate:register',
    'certificate:verify_human', 'certificate:suspend', 'certificate:withdraw', 'certificate:review',
    'listing:read', 'document:upload', 'document:download', 'ai_advisory:request',
  ],
  LISTING_COMMITTEE_MEMBER: [
    'architecture:read', 'audit:read', 'certificate:read', 'certificate:review', 'listing:read',
    'listing:assess', 'document:download', 'ai_advisory:request',
  ],
  CUSTOMER_SUPPORT: ['certificate:read', 'kyc:read'],
  PROJECT_APPLICANT: ['certificate:read', 'listing:read', 'listing:submit', 'document:upload', 'document:download'],
  INDIVIDUAL_CUSTOMER: ['certificate:read', 'spot_demo:trade', 'document:upload', 'document:download'],
};

function createMigrationPool(): Pool {
  const host = process.env['SQL_HOST'];
  const database = process.env['SQL_DB_NAME'];
  const user = process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'];
  const password = process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD'];

  if (!host || !database || !user || !password) {
    throw new Error('Missing SQL_HOST, SQL_DB_NAME, or SQL credentials for migration.');
  }

  return new Pool({
    host,
    database,
    user,
    password,
    max: 3,
    connectionTimeoutMillis: 15000,
  });
}

export interface MigrationResult {
  appliedVersions: string[];
  currentUser: string;
  auditImmutabilityTriggerApplied: boolean;
  appRolePrivilegeLocked: boolean;
  notes: string[];
}

export async function runMigrations(): Promise<MigrationResult> {
  const pool = createMigrationPool();
  const db = drizzle(pool, { schema });
  const client = await pool.connect();
  const appliedVersions: string[] = [];
  const notes: string[] = [];
  let auditImmutabilityTriggerApplied = false;
  let appRolePrivilegeLocked = false;
  let currentUser = 'unknown';

  try {
    const privRes = await client.query<{ current_user: string; can_create: boolean }>(
      "SELECT current_user, has_schema_privilege(current_user, 'public', 'CREATE') AS can_create",
    );
    currentUser = privRes.rows[0]?.current_user ?? 'unknown';
    const canCreate = Boolean(privRes.rows[0]?.can_create);

    await client.query('BEGIN');

    // Version 0001: Seed 8 roles, permissions, and role_permissions
    const v1 = '0001_phase1_rbac_seed';
    for (const r of RBAC_ROLES_SEED) {
      await db.insert(schema.roles).values(r).onConflictDoUpdate({
        target: schema.roles.roleCode,
        set: {
          displayNameEn: r.displayNameEn,
          displayNameAr: r.displayNameAr,
          hierarchyTier: r.hierarchyTier,
          isInternal: r.isInternal,
          description: r.description,
        },
      });
    }

    for (const p of PERMISSIONS_SEED) {
      await db.insert(schema.permissions).values(p).onConflictDoUpdate({
        target: schema.permissions.permissionCode,
        set: {
          moduleBoundary: p.moduleBoundary,
          actionType: p.actionType,
          description: p.description,
        },
      });
    }

    for (const [roleCode, perms] of Object.entries(ROLE_PERMISSION_MAP)) {
      for (const permissionCode of perms) {
        await db.insert(schema.rolePermissions).values({ roleCode, permissionCode }).onConflictDoNothing();
      }
    }

    const v1Checksum = crypto
      .createHash('sha256')
      .update(JSON.stringify({ RBAC_ROLES_SEED, PERMISSIONS_SEED, ROLE_PERMISSION_MAP }))
      .digest('hex');

    await db
      .insert(schema.schemaMigrations)
      .values({ version: v1, name: 'Seed 8 RBAC roles and least-privilege permissions', checksum: v1Checksum })
      .onConflictDoNothing();
    appliedVersions.push(v1);

    // Version 0002: Audit immutability trigger & privilege lock (requires table owner / SQL_ADMIN_USER)
    if (canCreate) {
      const v2 = '0002_audit_logs_immutability';
      const v2Sql = `
        CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
        RETURNS trigger AS $$
        BEGIN
          RAISE EXCEPTION 'audit_logs is strictly append-only; % is prohibited', TG_OP
            USING ERRCODE = '42501';
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
        CREATE TRIGGER trg_audit_logs_immutable
          BEFORE UPDATE OR DELETE ON audit_logs
          FOR EACH ROW
          EXECUTE FUNCTION prevent_audit_log_mutation();
      `;
      await client.query(v2Sql);
      auditImmutabilityTriggerApplied = true;

      const runtimeUser = process.env['SQL_USER'];
      const adminUser = process.env['SQL_ADMIN_USER'];
      if (runtimeUser && /^[a-zA-Z_][a-zA-Z0-9_$-]*$/.test(runtimeUser) && runtimeUser !== adminUser) {
        await client.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM "${runtimeUser}";`);
        appRolePrivilegeLocked = true;
      }

      const v2Checksum = crypto.createHash('sha256').update(v2Sql).digest('hex');
      await db
        .insert(schema.schemaMigrations)
        .values({ version: v2, name: 'Enforce append-only audit_logs trigger and REVOKE UPDATE/DELETE', checksum: v2Checksum })
        .onConflictDoNothing();
      appliedVersions.push(v2);
    } else {
      notes.push(
        `Connected as '${currentUser}' without schema CREATE/owner privilege. Run database/migrations/0001_audit_immutability.sql as SQL_ADMIN_USER (ai_studio_admin) to enforce DB-level trigger & REVOKE UPDATE/DELETE on audit_logs.`,
      );
    }

    await client.query('COMMIT');
    return { appliedVersions, currentUser, auditImmutabilityTriggerApplied, appRolePrivilegeLocked, notes };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runMigrations()
    .then((res) => {
      console.log('Migrations completed:', JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
