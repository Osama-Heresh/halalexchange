import type {
  GeneralInquiryCategory,
  HalalCertificateInquiryStatus,
  InquiryReviewStatus,
  InstitutionalOrgType,
  InstitutionalPartnershipInterest,
  LocaleCode,
} from '../../shared/types/domain.ts';

const VALID_GENERAL_CATEGORIES: GeneralInquiryCategory[] = [
  'GENERAL',
  'PROJECT_LISTING',
  'INSTITUTIONAL_PARTNERSHIP',
  'LIQUIDITY_TECH',
  'MEDIA_OTHER',
];

const VALID_CERT_STATUSES: HalalCertificateInquiryStatus[] = [
  'CERTIFIED_ACTIVE',
  'APPLICATION_IN_PROGRESS',
  'NOT_YET_APPLIED',
  'EXPIRED_OR_PENDING_RENEWAL',
];

const VALID_ORG_TYPES: InstitutionalOrgType[] = [
  'LIQUIDITY_PROVIDER',
  'CUSTODY_INFRASTRUCTURE',
  'FINANCIAL_INSTITUTION',
  'TECHNOLOGY_VENDOR',
  'RESEARCH_EDUCATION',
  'OTHER',
];

const VALID_PARTNERSHIP_INTERESTS: InstitutionalPartnershipInterest[] = [
  'LIQUIDITY_PARTNERSHIP',
  'INFRASTRUCTURE_TECHNOLOGY',
  'INSTITUTIONAL_ONBOARDING',
  'ECOSYSTEM_RESEARCH',
  'OTHER',
];

export const VALID_INQUIRY_REVIEW_STATUSES: InquiryReviewStatus[] = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'RESPONDED',
  'ARCHIVED',
];

const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:\s@"]+@[^\s@<>()[\]\\,;:\s@"]+\.[^\s@<>()[\]\\,;:\s@"]{2,}$/;

export function sanitizeText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  // Strip ASCII control characters (except newlines/tabs) and normalize outer whitespace
  const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return cleaned.slice(0, maxLength);
}

export function sanitizeSingleLine(value: unknown, maxLength: number): string {
  return sanitizeText(value, maxLength).replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

export function isValidEmail(email: string): boolean {
  return email.length >= 5 && email.length <= 255 && EMAIL_PATTERN.test(email);
}

export function normalizeSafeHttpUrl(raw: unknown): string | null {
  const value = sanitizeSingleLine(raw, 300);
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (!parsed.hostname || parsed.hostname.length < 3) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function resolveLocale(raw: unknown): LocaleCode {
  return raw === 'ar' ? 'ar' : 'en';
}

export interface ValidationFailure {
  ok: false;
  fieldErrors: Record<string, string>;
  message: string;
}

export interface ValidationSuccess<T> {
  ok: true;
  data: T;
}

export function validateGeneralInquiryInput(
  body: Record<string, unknown>,
): ValidationFailure | ValidationSuccess<{
  category: GeneralInquiryCategory;
  fullName: string;
  businessEmail: string;
  organizationName: string;
  country: string;
  subject: string;
  message: string;
  privacyConsent: true;
  locale: LocaleCode;
}> {
  const fieldErrors: Record<string, string> = {};
  const category = sanitizeSingleLine(body.category, 48) as GeneralInquiryCategory;
  const fullName = sanitizeSingleLine(body.fullName, 160);
  const businessEmail = sanitizeSingleLine(body.businessEmail, 255).toLowerCase();
  const organizationName = sanitizeSingleLine(body.organizationName, 160);
  const country = sanitizeSingleLine(body.country, 100);
  const subject = sanitizeSingleLine(body.subject, 200);
  const message = sanitizeText(body.message, 4000);
  const privacyConsent = body.privacyConsent === true;
  const locale = resolveLocale(body.locale);

  if (!VALID_GENERAL_CATEGORIES.includes(category)) {
    fieldErrors.category = 'Select a valid inquiry category.';
  }
  if (fullName.length < 2) {
    fieldErrors.fullName = 'Full name must be at least 2 characters.';
  }
  if (!isValidEmail(businessEmail)) {
    fieldErrors.businessEmail = 'Provide a valid business email address.';
  }
  if (country.length < 2) {
    fieldErrors.country = 'Specify your country or jurisdiction.';
  }
  if (subject.length < 4) {
    fieldErrors.subject = 'Subject must be at least 4 characters.';
  }
  if (message.length < 20) {
    fieldErrors.message = 'Message must contain at least 20 characters.';
  }
  if (!privacyConsent) {
    fieldErrors.privacyConsent = 'Privacy policy consent is required.';
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors, message: 'Please correct the highlighted inquiry fields.' };
  }

  return {
    ok: true,
    data: {
      category,
      fullName,
      businessEmail,
      organizationName,
      country,
      subject,
      message,
      privacyConsent: true,
      locale,
    },
  };
}

export function validateProjectInterestInput(
  body: Record<string, unknown>,
): ValidationFailure | ValidationSuccess<{
  projectLegalName: string;
  projectWebsite: string;
  contactPersonName: string;
  businessEmail: string;
  countryOfIncorporation: string;
  projectDescription: string;
  tokenName: string;
  tokenSymbol: string;
  blockchainNetwork: string;
  tokenContractAddress: string;
  halalCertificateStatus: HalalCertificateInquiryStatus;
  certificateId: string;
  additionalInformation: string;
  privacyConsent: true;
  locale: LocaleCode;
}> {
  const fieldErrors: Record<string, string> = {};
  const projectLegalName = sanitizeSingleLine(body.projectLegalName, 200);
  const projectWebsite = normalizeSafeHttpUrl(body.projectWebsite);
  const contactPersonName = sanitizeSingleLine(body.contactPersonName, 160);
  const businessEmail = sanitizeSingleLine(body.businessEmail, 255).toLowerCase();
  const countryOfIncorporation = sanitizeSingleLine(body.countryOfIncorporation, 100);
  const projectDescription = sanitizeText(body.projectDescription, 4000);
  const tokenName = sanitizeSingleLine(body.tokenName, 120);
  const tokenSymbol = sanitizeSingleLine(body.tokenSymbol, 24).toUpperCase();
  const blockchainNetwork = sanitizeSingleLine(body.blockchainNetwork, 80);
  const tokenContractAddress = sanitizeSingleLine(body.tokenContractAddress, 160);
  const halalCertificateStatus = sanitizeSingleLine(body.halalCertificateStatus, 48) as HalalCertificateInquiryStatus;
  const certificateId = sanitizeSingleLine(body.certificateId, 80);
  const additionalInformation = sanitizeText(body.additionalInformation, 3000);
  const privacyConsent = body.privacyConsent === true;
  const locale = resolveLocale(body.locale);

  if (projectLegalName.length < 2) {
    fieldErrors.projectLegalName = 'Project legal name is required.';
  }
  if (!projectWebsite) {
    fieldErrors.projectWebsite = 'Provide a valid https:// or http:// project website URL.';
  }
  if (contactPersonName.length < 2) {
    fieldErrors.contactPersonName = 'Contact person name is required.';
  }
  if (!isValidEmail(businessEmail)) {
    fieldErrors.businessEmail = 'Provide a valid business email address.';
  }
  if (countryOfIncorporation.length < 2) {
    fieldErrors.countryOfIncorporation = 'Country of incorporation is required.';
  }
  if (projectDescription.length < 30) {
    fieldErrors.projectDescription = 'Project description must be at least 30 characters.';
  }
  if (tokenName.length < 2) {
    fieldErrors.tokenName = 'Token name is required.';
  }
  if (!/^[A-Z0-9._-]{1,24}$/.test(tokenSymbol)) {
    fieldErrors.tokenSymbol = 'Token symbol must contain 1–24 alphanumeric characters.';
  }
  if (blockchainNetwork.length < 2) {
    fieldErrors.blockchainNetwork = 'Blockchain network is required.';
  }
  if (tokenContractAddress.length < 6) {
    fieldErrors.tokenContractAddress = 'Token contract address or native asset identifier is required.';
  }
  if (!VALID_CERT_STATUSES.includes(halalCertificateStatus)) {
    fieldErrors.halalCertificateStatus = 'Select a valid Halal Certification Platform status.';
  }
  if (halalCertificateStatus === 'CERTIFIED_ACTIVE' && certificateId.length < 4) {
    fieldErrors.certificateId = 'Certificate ID is required when indicating an active Halal Certification Platform certificate.';
  }
  if (!privacyConsent) {
    fieldErrors.privacyConsent = 'Privacy policy consent is required.';
  }

  if (Object.keys(fieldErrors).length > 0 || !projectWebsite) {
    return { ok: false, fieldErrors, message: 'Please correct the highlighted project inquiry fields.' };
  }

  return {
    ok: true,
    data: {
      projectLegalName,
      projectWebsite,
      contactPersonName,
      businessEmail,
      countryOfIncorporation,
      projectDescription,
      tokenName,
      tokenSymbol,
      blockchainNetwork,
      tokenContractAddress,
      halalCertificateStatus,
      certificateId,
      additionalInformation,
      privacyConsent: true,
      locale,
    },
  };
}

export function validateInstitutionalInquiryInput(
  body: Record<string, unknown>,
): ValidationFailure | ValidationSuccess<{
  organizationName: string;
  contactName: string;
  businessEmail: string;
  country: string;
  organizationType: InstitutionalOrgType;
  partnershipInterest: InstitutionalPartnershipInterest;
  message: string;
  privacyConsent: true;
  locale: LocaleCode;
}> {
  const fieldErrors: Record<string, string> = {};
  const organizationName = sanitizeSingleLine(body.organizationName, 200);
  const contactName = sanitizeSingleLine(body.contactName, 160);
  const businessEmail = sanitizeSingleLine(body.businessEmail, 255).toLowerCase();
  const country = sanitizeSingleLine(body.country, 100);
  const organizationType = sanitizeSingleLine(body.organizationType, 64) as InstitutionalOrgType;
  const partnershipInterest = sanitizeSingleLine(body.partnershipInterest, 80) as InstitutionalPartnershipInterest;
  const message = sanitizeText(body.message, 4000);
  const privacyConsent = body.privacyConsent === true;
  const locale = resolveLocale(body.locale);

  if (organizationName.length < 2) {
    fieldErrors.organizationName = 'Organization name is required.';
  }
  if (contactName.length < 2) {
    fieldErrors.contactName = 'Contact name is required.';
  }
  if (!isValidEmail(businessEmail)) {
    fieldErrors.businessEmail = 'Provide a valid business email address.';
  }
  if (country.length < 2) {
    fieldErrors.country = 'Country or jurisdiction is required.';
  }
  if (!VALID_ORG_TYPES.includes(organizationType)) {
    fieldErrors.organizationType = 'Select a valid organization type.';
  }
  if (!VALID_PARTNERSHIP_INTERESTS.includes(partnershipInterest)) {
    fieldErrors.partnershipInterest = 'Select a valid partnership interest.';
  }
  if (message.length < 20) {
    fieldErrors.message = 'Message must contain at least 20 characters.';
  }
  if (!privacyConsent) {
    fieldErrors.privacyConsent = 'Privacy policy consent is required.';
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors, message: 'Please correct the highlighted institutional inquiry fields.' };
  }

  return {
    ok: true,
    data: {
      organizationName,
      contactName,
      businessEmail,
      country,
      organizationType,
      partnershipInterest,
      message,
      privacyConsent: true,
      locale,
    },
  };
}
