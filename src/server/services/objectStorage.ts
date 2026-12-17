import crypto from 'crypto';
import { getServerConfig } from '../config/env.ts';

export const ALLOWED_DOCUMENT_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg'] as const;
export const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_DOCUMENT_CATEGORIES = [
  'CERTIFICATE',
  'LISTING_WHITEPAPER',
  'KYC_DOCUMENT',
  'LISTING_CORPORATE',
  'LISTING_LEGAL',
  'LISTING_TECHNICAL',
  'LISTING_SECURITY_AUDIT',
  'LISTING_LIQUIDITY',
  'LISTING_CLARIFICATION',
  'LISTING_EVIDENCE',
] as const;

export type DocumentDomainCategory = (typeof ALLOWED_DOCUMENT_CATEGORIES)[number];

export interface UploadIntentValidationInput {
  domainCategory: DocumentDomainCategory;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Digest: string;
}

export function validateDocumentMetadataInput(input: UploadIntentValidationInput): {
  valid: boolean;
  error?: string;
  sanitizedFileName?: string;
} {
  if (!ALLOWED_DOCUMENT_CATEGORIES.includes(input.domainCategory)) {
    return { valid: false, error: 'Invalid document domain category.' };
  }

  if (!ALLOWED_DOCUMENT_MIME_TYPES.includes(input.mimeType as (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number])) {
    return { valid: false, error: 'Unsupported file type. Allowed: application/pdf, image/png, image/jpeg.' };
  }

  if (!Number.isInteger(input.fileSizeBytes) || input.fileSizeBytes <= 0 || input.fileSizeBytes > MAX_DOCUMENT_SIZE_BYTES) {
    return { valid: false, error: 'File size must be between 1 byte and 10 MB.' };
  }

  if (!/^[a-fA-F0-9]{64}$/.test(input.sha256Digest)) {
    return { valid: false, error: 'Valid 64-character SHA-256 hex digest is required.' };
  }

  const baseName = input.originalFileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  if (!baseName) {
    return { valid: false, error: 'Valid file name is required.' };
  }

  return { valid: true, sanitizedFileName: baseName };
}

export function buildPrivateObjectKey(domainCategory: string, ownerUserId: string, sanitizedFileName: string): string {
  const folder = domainCategory.toLowerCase();
  return `private/${folder}/${ownerUserId}/${crypto.randomUUID()}-${sanitizedFileName}`;
}

export function getObjectStorageStatus() {
  const config = getServerConfig();
  return {
    configured: false,
    provisioned: false,
    liveBucketVerified: false,
    signedUrlSupported: false,
    signedUrlExpirationSeconds: null as number | null,
    publicUrlsExposed: false,
    bucket: null as string | null,
    bucketEnvConfiguredOnly: config.objectStorageBucket,
    mode: 'not_configured' as const,
    notice: config.objectStorageConfigured
      ? 'Private object storage is NOT CONFIGURED / NOT PROVISIONED (OBJECT_STORAGE_BUCKET env is a label only; no live storage client or signed-URL credentials are active). Metadata validation, RBAC authorization gates, and zero-public-URL protections are active.'
      : 'Private object storage is NOT CONFIGURED (OBJECT_STORAGE_BUCKET not provisioned). Metadata validation, RBAC authorization gates, and zero-public-URL protections are active.',
  };
}
