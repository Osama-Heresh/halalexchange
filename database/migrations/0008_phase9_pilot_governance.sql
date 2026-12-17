-- Phase 9: Controlled Pilot, Defect Management & Operational Governance Migration

CREATE TABLE IF NOT EXISTS pilot_defects_incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_reference VARCHAR(32) NOT NULL UNIQUE,
  title VARCHAR(200) NOT NULL,
  severity VARCHAR(16) NOT NULL, -- 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'
  status VARCHAR(24) NOT NULL DEFAULT 'RESOLVED', -- 'OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'
  affected_component VARCHAR(64) NOT NULL,
  affected_workflow VARCHAR(64) NOT NULL,
  reproduction_steps TEXT NOT NULL,
  remediation_notes TEXT NOT NULL,
  assigned_owner VARCHAR(100) NOT NULL,
  retesting_evidence TEXT NOT NULL,
  is_pilot_blocker BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

-- Seed verified Phase 9 pilot findings and resolutions
INSERT INTO pilot_defects_incidents (
  issue_reference,
  title,
  severity,
  status,
  affected_component,
  affected_workflow,
  reproduction_steps,
  remediation_notes,
  assigned_owner,
  retesting_evidence,
  is_pilot_blocker
)
VALUES
  (
    'PILOT-DEF-001',
    'PostgreSQL Audit Log Mutation Vulnerability',
    'HIGH',
    'CLOSED',
    'PostgreSQL Schema & Triggers',
    'Security Hardening & Audit Immutability',
    'Application user attempted UPDATE or DELETE on audit_logs table.',
    'Deployed prevent_table_mutation trigger and revoked UPDATE/DELETE/TRUNCATE privileges from application roles in migration 0007.',
    'Lead Security Engineer',
    'Verified via migration 0007 trigger execution and test assertion; database throws SQL exception 42501 on modification attempt.',
    FALSE
  ),
  (
    'PILOT-DEF-002',
    'Potential Unauthorized Self-Role Assignment',
    'HIGH',
    'CLOSED',
    'RBAC & User Management',
    'Enterprise Administration & Governance',
    'An administrative user attempting to grant higher privilege roles to their own account.',
    'Enforced strict server-side check blocking self-modification on role assignment and account status endpoints.',
    'Lead Security Engineer',
    'Tested via POST /api/v1/admin/roles/assign with targetUserId == actorUserId; returns 403 SEPARATION_OF_DUTIES_VIOLATION.',
    FALSE
  ),
  (
    'PILOT-DEF-003',
    'Simulated Order Limit Fill Reserved Balance Locking',
    'MEDIUM',
    'CLOSED',
    'Exchange Service',
    'Customer Exchange & Spot Demo Trading',
    'Customer placing simultaneous limit orders exceeding available balance before fill.',
    'Implemented PostgreSQL SELECT ... FOR UPDATE row-level locking on demo_account_balances during order reservation and settlement.',
    'Core Exchange Engineer',
    'Validated atomic balance reservation and transactional integrity under simulated concurrent orders.',
    FALSE
  ),
  (
    'PILOT-DEF-004',
    'External Provider Sandbox Response Provenance Verification',
    'MEDIUM',
    'CLOSED',
    'Provider Integration Service',
    'External Provider Sandbox Integration',
    'Provider sandbox response modifying internal status without internal authorized workflow.',
    'Enforced strict data provenance barrier: provider data is recorded as read-only evidence in provider_integration_events and cannot update internal certificates or market statuses directly.',
    'Integration Architect',
    'Verified Phase 3 certificate registry and Phase 4 committee decisions remain strictly authoritative and independent of external provider feeds.',
    FALSE
  )
ON CONFLICT (issue_reference) DO NOTHING;
