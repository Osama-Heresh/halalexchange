export type LocaleCode = 'en' | 'ar';

export type ExecutionMode = 'DEMO_ONLY';

export type RoleCode =
  | 'PLATFORM_OWNER'
  | 'SUPER_ADMINISTRATOR'
  | 'LISTING_ADMIN'
  | 'COMPLIANCE_OFFICER'
  | 'SHARIA_GOVERNANCE_REVIEWER'
  | 'LISTING_COMMITTEE_MEMBER'
  | 'LISTING_ANALYST'
  | 'SHARIA_REVIEWER'
  | 'TECHNICAL_REVIEWER'
  | 'LEGAL_REVIEWER'
  | 'SECURITY_REVIEWER'
  | 'MARKET_RISK_REVIEWER'
  | 'CUSTOMER_SUPPORT'
  | 'PROJECT_APPLICANT'
  | 'INDIVIDUAL_CUSTOMER';

export type ModuleBoundaryId =
  | 'public-website'
  | 'certificate-registry'
  | 'customer-portal'
  | 'project-listing-portal'
  | 'admin-console'
  | 'compliance-audit';

export type PermissionLevel = 'R' | 'C' | 'V' | 'A' | 'R/A' | 'R/C' | 'R/V' | 'R/V/A' | 'NONE';

export interface AuthenticatedSessionContext {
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

export interface RoleDefinition {
  code: RoleCode;
  nameEn: string;
  nameAr: string;
  tier: number;
  isInternal: boolean;
  mandateEn: string;
  mandateAr: string;
}

export interface RbacMatrixRow {
  resourceId: string;
  resourceEn: string;
  resourceAr: string;
  module: string;
  permissions: Record<RoleCode, PermissionLevel>;
}

export type CertificateStatus =
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'REQUIRES_REVIEW'
  | 'EXPIRED'
  | 'SUSPENDED'
  | 'WITHDRAWN'
  | 'REJECTED';

export type HumanVerificationStatus =
  | 'PENDING_REVIEW'
  | 'VERIFIED_GENUINE'
  | 'VERIFIED_HUMAN'
  | 'INSUFFICIENT_EVIDENCE'
  | 'SUSPECT_REJECTED'
  | 'REQUIRES_REVIEW'
  | 'SUSPENDED'
  | 'REVOKED'
  | 'REJECTED'
  | string;

export type CertificateLifecycleAction =
  | 'VERIFY'
  | 'FLAG_REVIEW'
  | 'REQUEST_REVIEW'
  | 'SUSPEND'
  | 'WITHDRAW'
  | 'RENEW'
  | 'REJECT';

export interface HalalCertificateRecord {
  id: string;
  externalCertNumber: string;
  issuerPlatform: string;
  certificateTitle: string;
  certificateVersion: number;
  methodologyVersion: string;
  projectName: string;
  projectWebsite: string;
  projectDescription: string;
  countryOfIncorporation: string;
  contactInfo: string;
  assetSymbol: string;
  assetNameEn: string;
  assetNameAr: string;
  blockchainNetwork: string;
  contractAddress: string;
  tokenType: string;
  decimals: number | null;
  conditionsRestrictions: string;
  shariaStandardRef: string;
  certStatus: CertificateStatus;
  humanVerificationStatus: HumanVerificationStatus;
  verificationMethod: string;
  supportingEvidenceRef: string;
  internalReviewNotes: string;
  certificateSourceRef: string;
  verificationProcedureNote: string;
  documentMetadataId?: string | null;
  documentSha256Digest: string;
  issuedAt: string | Date;
  effectiveDate?: string | Date | null;
  validUntil: string | Date;
  nextReviewAt?: string | Date | null;
  lastVerificationAt?: string | Date | null;
  suspendedAt?: string | Date | null;
  suspensionReason?: string | null;
  withdrawnAt?: string | Date | null;
  withdrawalReason?: string | null;
  expiredAt?: string | Date | null;
  renewalPriorCertId?: string | null;
  renewalNotes?: string | null;
  registeredByUserId: string;
  verifiedByUserId?: string | null;
  verifiedAt?: string | Date | null;
  lastUpdatedByUserId?: string | null;
  createdAt: string | Date;
  updatedAt: string | Date;
}

export interface PublicHalalCertificateRecord {
  id: string;
  externalCertNumber: string;
  issuerPlatform: string;
  certificateTitle: string;
  certificateVersion: number;
  methodologyVersion: string;
  projectName: string;
  projectWebsite: string;
  assetSymbol: string;
  assetNameEn: string;
  assetNameAr: string;
  blockchainNetwork: string;
  contractAddress: string;
  tokenType: string;
  shariaStandardRef: string;
  certStatus: CertificateStatus;
  humanVerificationStatus: HumanVerificationStatus;
  conditionsRestrictions: string;
  documentSha256Digest: string;
  issuedAt: string;
  validUntil: string;
  verifiedAt?: string | null;
}

export interface CertificateStatusHistoryRecord {
  id: string;
  certificateId: string;
  previousStatus: CertificateStatus | null;
  newStatus: CertificateStatus;
  previousVerificationStatus: string | null;
  newVerificationStatus: string;
  actionName: string;
  changedByUserId: string;
  changedByEmail?: string;
  reason: string;
  metadataJson?: Record<string, unknown> | null;
  changedAt: string;
}

export interface CertificateRegistryStats {
  totalCount: number;
  verifiedCount: number;
  pendingCount: number;
  requiresReviewCount: number;
  expiredCount: number;
  suspendedCount: number;
  withdrawnCount: number;
  rejectedCount: number;
  upcomingExpirationsCount: number;
}

export interface CertificateListingEligibilityResult {
  eligible: boolean;
  status: CertificateStatus | 'NOT_FOUND' | 'CHECK_FAILED';
  disqualificationReason?: string;
  certificate?: PublicHalalCertificateRecord | null;
}

export type SpotMarketActivationStatus =
  | 'PENDING_ACTIVATION'
  | 'DEMO_ACTIVE'
  | 'PAUSED'
  | 'SUSPENDED'
  | 'DELISTED';

export interface SimulatedPricePoint {
  label: string;
  price: number;
  volume: number;
  isSimulated: true;
}

export interface SimulatedOrderBookLevel {
  price: number;
  quantity: number;
  totalUsd: number;
  isSimulated: true;
}

export interface DemoSpotMarket {
  id: string;
  symbolPair: string;
  baseAsset: string;
  quoteAsset: string;
  baseAssetSymbol?: string;
  quoteAssetSymbol?: string;
  assetNameEn?: string;
  assetNameAr?: string;
  projectName?: string;
  projectWebsite?: string;
  blockchainNetwork?: string;
  contractAddress?: string;
  tokenType?: string;
  decimals?: number | null;
  halalCertificateId?: string;
  certificateNumber?: string;
  certStatus?: CertificateStatus;
  humanVerificationStatus?: HumanVerificationStatus;
  shariaStandardRef?: string;
  conditionsRestrictions?: string;
  validUntil?: string;
  documentSha256Digest?: string;
  listingApplicationId?: string | null;
  listingReferenceNumber?: string | null;
  listingApprovedAt?: string | null;
  activationStatus?: SpotMarketActivationStatus;
  activatedAt?: string | null;
  activationNotes?: string;
  productType: 'SPOT';
  marketMode: 'DEMO_ONLY';
  isSimulatedBenchmark?: true;
  marketDataSource?: string;
  eligibleForDemoTrading?: boolean;
  eligibilityReason?: string;
  referencePrice: number | string;
  change24hPct?: number;
  demoVolume24h?: number;
  high24h?: number;
  low24h?: number;
  priceSeries?: SimulatedPricePoint[];
  minOrderQty: number | string;
  priceTickSize?: number | string;
  watchlisted?: boolean;
}

export interface DemoSpotOrderRequest {
  symbolPair: string;
  side: 'BUY' | 'SELL';
  orderType: 'LIMIT' | 'MARKET';
  quantity: number;
  limitPrice?: number;
  leverage?: unknown;
  marginMode?: unknown;
  margin?: unknown;
  interestRate?: unknown;
  borrowAmount?: unknown;
  shortSell?: unknown;
  futures?: unknown;
  perpetual?: unknown;
  cfd?: unknown;
  yieldRate?: unknown;
}

export interface DemoSpotOrderPreview {
  symbolPair: string;
  side: 'BUY' | 'SELL';
  orderType: 'LIMIT' | 'MARKET';
  quantity: number;
  executionPrice: number;
  expectedOutcome: 'IMMEDIATE_DEMO_FILL' | 'OPEN_LIMIT_RESERVATION';
  estimatedNotionalDemo: number;
  estimatedFeeDemo: number;
  reserveAsset: string;
  reserveAmount: number;
  availableBalance: number;
  sufficientBalance: boolean;
  isDemo: true;
  productType: 'SPOT';
  disclaimer: string;
}

export interface DemoSpotOrderRecord {
  id: string;
  spotMarketId?: string;
  symbolPair: string;
  baseAssetSymbol?: string;
  quoteAssetSymbol?: string;
  side: 'BUY' | 'SELL';
  orderType: 'LIMIT' | 'MARKET';
  quantity: number | string;
  filledQuantity?: number | string;
  limitPrice?: number | string | null;
  executionPrice: number | string;
  notionalDemoValue: number | string;
  reservedNotionalDemo?: number | string;
  reservedBaseQty?: number | string;
  isDemo: true;
  productType: 'SPOT';
  status: string;
  filledAt?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string;
  createdAt: string;
}

export interface DemoAccountBalanceRecord {
  id: string;
  assetSymbol: string;
  availableBalance: number;
  reservedBalance: number;
  totalBalance: number;
  referencePriceUsd: number;
  simulatedUsdValue: number;
  allocationPct: number;
  isSimulated: true;
  balanceLabel: 'SIMULATED_DEMO_ONLY';
  updatedAt: string;
}

export interface DemoPortfolioTransactionRecord {
  id: string;
  spotMarketId?: string | null;
  symbolPair?: string | null;
  demoOrderId?: string | null;
  txType:
    | 'SIMULATED_INITIAL_CREDIT'
    | 'SIMULATED_RESET_CREDIT'
    | 'ORDER_RESERVE'
    | 'ORDER_CANCEL_RELEASE'
    | 'ORDER_FILL_DEBIT'
    | 'ORDER_FILL_CREDIT';
  assetSymbol: string;
  amount: number;
  balanceAfter: number;
  isSimulated: true;
  referenceNote: string;
  createdAt: string;
}

export interface DemoPortfolioSummary {
  isSimulated: true;
  disclosure: string;
  totalSimulatedUsdValue: number;
  availableUsdValue: number;
  reservedUsdValue: number;
  balances: DemoAccountBalanceRecord[];
  transactions: DemoPortfolioTransactionRecord[];
}

export interface CustomerAccountOverview {
  user: {
    id: string;
    email: string;
    emailVerified: boolean;
    fullName: string;
    preferredLocale: string;
    accountStatus: string;
    jurisdictionCode: string | null;
    mfaEnrolled: boolean;
    lastLoginAt: string | null;
    createdAt: string;
  };
  kyc: {
    latestId: string | null;
    status: string;
    verificationType: string | null;
    jurisdictionCode: string | null;
    sanctionsScreenStatus: string | null;
    decisionNotes: string | null;
    reviewedAt: string | null;
    createdAt: string | null;
  };
  preferences: {
    defaultQuoteCurrency: string;
    orderFillNotifications: boolean;
    certificateStatusAlerts: boolean;
    securityAlerts: boolean;
    demoAcknowledgedAt: string | null;
  };
  recentActivity: AuditLogItem[];
}

export type ListingApplicationStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'INITIAL_SCREENING'
  | 'INCOMPLETE'
  | 'UNDER_DUE_DILIGENCE'
  | 'SHARIA_REVIEW'
  | 'TECHNICAL_REVIEW'
  | 'LEGAL_REVIEW'
  | 'SECURITY_REVIEW'
  | 'MARKET_RISK_REVIEW'
  | 'CLARIFICATION_REQUESTED'
  | 'APPLICANT_RESPONSE_RECEIVED'
  | 'COMMITTEE_REVIEW'
  | 'CONDITIONALLY_APPROVED'
  | 'APPROVED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'ON_HOLD';

export type ListingPillarDomain = 'SHARIA' | 'TECHNICAL' | 'LEGAL' | 'SECURITY' | 'MARKET_RISK';

export type PillarAssessmentOutcome =
  | 'NOT_ASSESSED'
  | 'PASS'
  | 'PASS_WITH_CONDITIONS'
  | 'NEEDS_MORE_INFORMATION'
  | 'FAIL';

export type PillarAssessmentStatus =
  | 'UNASSIGNED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'REQUIRES_REVALIDATION';

export type RiskSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFORMATIONAL';

export type RiskRegisterStatus =
  | 'OPEN'
  | 'MITIGATION_REQUIRED'
  | 'IN_PROGRESS'
  | 'PENDING_VERIFICATION'
  | 'RESOLVED'
  | 'ACCEPTED_BY_AUTHORIZED_COMMITTEE'
  | 'REJECTED';

export type CommitteeDecisionType =
  | 'APPROVE'
  | 'APPROVE_WITH_CONDITIONS'
  | 'REJECT'
  | 'DEFER'
  | 'REQUEST_MORE_INFORMATION';

export interface ListingPillarItem {
  pillar: ListingPillarDomain | 'LIQUIDITY' | 'RISK';
  labelEn: string;
  labelAr: string;
  outcome: PillarAssessmentOutcome | 'CONCERN' | 'PENDING' | string;
  assessmentStatus?: PillarAssessmentStatus;
  riskClassification?: RiskSeverity;
  reviewerRole: string;
  reviewerUserId?: string | null;
  findingsSummary?: string;
}

export interface ListingSectionData {
  // 1. Project Overview
  projectTagline?: string;
  projectDescription?: string;
  primaryUseCase?: string;
  launchYear?: string;
  // 2. Applicant Company & Legal Entity
  legalEntityName?: string;
  registrationNumber?: string;
  countryOfIncorporation?: string;
  registeredAddress?: string;
  primaryContactName?: string;
  primaryContactEmail?: string;
  // 3. Beneficial Ownership & Management (summary fields + normalized rows)
  governanceStructureSummary?: string;
  uboAttestationConfirmed?: boolean;
  // 4. Token & Asset Details
  tokenUtility?: string;
  tokenClassificationClaim?: string;
  spotOnlyConfirmation?: boolean;
  // 5. Blockchain Network & Contract Information
  explorerUrl?: string;
  sourceCodeRepoUrl?: string;
  multiChainDeployments?: string;
  // 6. Tokenomics & Distribution
  maxSupply?: string;
  initialCirculatingPct?: string;
  insiderAllocationPct?: string;
  vestingScheduleSummary?: string;
  unlockScheduleSummary?: string;
  // 7. Technical Architecture
  contractStandard?: string;
  upgradeabilityModel?: string;
  adminPrivilegesSummary?: string;
  mintBurnFreezePauseControls?: string;
  technicalDependencies?: string;
  knownTechnicalLimitations?: string;
  // 8. Security Disclosures
  auditStatusDeclared?: 'AUDITED' | 'IN_PROGRESS' | 'NO_AUDIT_PERFORMED';
  auditFirmName?: string;
  auditReportDate?: string;
  keyManagementArchitecture?: string;
  incidentHistorySummary?: string;
  bcpDisasterRecoverySummary?: string;
  // 9. Legal & Regulatory Disclosures
  legalOpinionAvailable?: boolean;
  regulatoryAuthorizationsClaimed?: string;
  ipOwnershipSummary?: string;
  materialDisputesOrInvestigations?: string;
  sanctionsScreeningProcedures?: string;
  marketingDisclosuresNotes?: string;
  // 10. Market & Liquidity Information
  existingTradingVenues?: string;
  reportedVolumeNotes?: string;
  marketMakerArrangements?: string;
  holderConcentrationNotes?: string;
  marketDataQualityNotes?: string;
  // 11. Official Halal Certificate Reference (linked via externalCertNumber + halalCertificateId)
  certificateIssuerAttestation?: string;
  // 12. Supporting Documentation (stored via listing_application_documents)
  documentationNotes?: string;
  // 13. Declarations & Final Submission
  nonGuaranteeAcknowledged?: boolean;
  demoModeAcknowledged?: boolean;
  spotOnlyPolicyAcknowledged?: boolean;
}

export interface ListingApplicationRecord {
  id: string;
  referenceNumber?: string;
  organizationId?: string | null;
  applicantUserId?: string;
  halalCertificateId?: string | null;
  projectName: string;
  projectWebsite?: string;
  projectSummary?: string;
  tokenName?: string;
  assetSymbol: string;
  assetNameAr?: string;
  externalCertNumber?: string;
  networkStandard: string;
  blockchainNetwork?: string;
  contractAddress?: string;
  tokenType?: string;
  decimals?: number | null;
  totalSupply?: string;
  circulatingSupply?: string;
  certValidationState?: string;
  certVersionSnapshot?: number | null;
  methodologyVersionSnapshot?: string | null;
  certValidUntilSnapshot?: string | null;
  certLastValidatedAt?: string | null;
  applicationStatus: ListingApplicationStatus | string;
  applicationVersion?: number;
  amendmentCount?: number;
  completionPercentage?: number;
  accuracyDeclared?: boolean;
  accuracyDeclaredAt?: string | null;
  accuracyDeclarationName?: string;
  currentBlockerReason?: string | null;
  onHoldReason?: string | null;
  conditionalApprovalNotes?: string | null;
  decisionVersion?: number;
  sectionDataJson?: ListingSectionData;
  submittedAt: string | null;
  createdAt?: string;
  updatedAt?: string;
  pillars: ListingPillarItem[];
}

export interface ListingTeamMemberRecord {
  id: string;
  applicationId: string;
  fullName: string;
  roleTitle: string;
  country: string;
  experienceSummary: string;
  profileReference: string;
}

export interface ListingBeneficialOwnerRecord {
  id: string;
  applicationId: string;
  ownerName: string;
  ownershipPercentage: string | number;
  nationality: string;
  residenceCountry: string;
  isPoliticallyExposed: boolean;
  verificationDocId?: string | null;
}

export interface ListingJurisdictionRecord {
  id: string;
  applicationId: string;
  jurisdictionCode: string;
  jurisdictionName: string;
  declarationType: 'OPERATING' | 'TARGET_MARKET' | 'RESTRICTED';
  regulatoryStatus: string;
  licenseReference: string;
  restrictionNotes: string;
}

export interface ListingPillarAssessmentDetail {
  id: string;
  applicationId: string;
  pillarDomain: ListingPillarDomain;
  reviewerUserId: string | null;
  reviewerEmail?: string | null;
  assessmentOutcome: PillarAssessmentOutcome;
  assessmentStatus: PillarAssessmentStatus;
  assessmentVersion: number;
  riskClassification: RiskSeverity;
  pillarDataJson: Record<string, unknown>;
  findingsSummary: string;
  requiredActions: string;
  reviewerComments: string;
  evidenceCount: number;
  assessedAt: string;
  completedAt: string | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  certificateValidatedAt: string | null;
}

export interface ListingRiskRecord {
  id: string;
  riskCode: string;
  applicationId: string;
  pillarDomain: ListingPillarDomain;
  riskCategory: string;
  description: string;
  evidenceRef: string;
  severity: RiskSeverity;
  identifiedByUserId: string;
  identifiedAt: string;
  mitigationRequirements: string;
  responsibleParty: string;
  targetCompletionDate: string | null;
  riskStatus: RiskRegisterStatus;
  resolutionEvidence: string;
  verifiedByUserId: string | null;
  verifiedAt: string | null;
  residualAcceptedById: string | null;
  residualAcceptanceRationale: string | null;
}

export interface ListingClarificationRequestRecord {
  id: string;
  applicationId: string;
  pillarDomain: ListingPillarDomain;
  subject: string;
  questionText: string;
  missingInfoExplanation: string;
  requiredDocumentType: string;
  isMandatory: boolean;
  deadlineAt: string | null;
  requestStatus: 'OPEN' | 'RESPONDED' | 'VERIFIED' | 'CLOSED';
  requestedByUserId: string;
  createdAt: string;
  responses?: Array<{
    id: string;
    responseText: string;
    attachedDocumentIds: string[];
    respondedByUserId: string;
    createdAt: string;
  }>;
}

export interface ListingCommitteePolicyRecord {
  id: string;
  policyCode: string;
  minQuorumCount: number;
  requiredApprovalPct: number;
  allowConditionalApproval: boolean;
  requireConflictRecusal: boolean;
  requireAllFivePillarsPass: boolean;
  updateReason: string;
  updatedAt: string;
}

export interface ListingDecisionRecord {
  id: string;
  applicationId: string;
  decisionVersion: number;
  decisionType: CommitteeDecisionType;
  rationale: string;
  evidenceRefsJson: string[];
  conditionsJson: Array<{
    condition: string;
    responsibleParty: string;
    deadline: string;
    completionEvidence?: string;
    satisfied?: boolean;
  }>;
  quorumRequired: number;
  quorumPresent: number;
  voteSummaryJson: Record<string, number>;
  decidedByUserId: string;
  supersedesDecisionId?: string | null;
  decidedAt: string;
}

export interface AppNotificationRecord {
  id: string;
  recipientUserId: string;
  applicationId: string | null;
  notificationType: string;
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  deliveryChannel: string;
  emailConfigured: boolean;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface ApiEndpointSpec {
  method: 'GET' | 'POST' | 'PATCH';
  path: string;
  moduleBoundary: string;
  allowedRoles: string[];
  summaryEn: string;
  summaryAr: string;
}

export interface DatabaseTableSpec {
  tableName: string;
  domain: string;
  purposeEn: string;
  purposeAr: string;
  keyConstraints: string[];
}

export interface AuditLogItem {
  id: number;
  eventUuid: string;
  actorRoleCode: string;
  moduleBoundary: string;
  actionName: string;
  targetEntityType: string;
  targetEntityId: string;
  outcome: string;
  justification: string | null;
  requestCorrelationId: string;
  createdAt: string;
}

export type PublicRoutePath =
  | '/'
  | '/about'
  | '/how-it-works'
  | '/sharia-certification'
  | '/listing-requirements'
  | '/governance'
  | '/security'
  | '/faq'
  | '/contact'
  | '/legal/terms'
  | '/legal/privacy'
  | '/legal/risk-disclosure'
  | '/legal/cookies'
  | '/certificates'
  | '/portal/spot-demo'
  | '/portal/listings'
  | '/portal/governance';

export type GeneralInquiryCategory =
  | 'GENERAL'
  | 'PROJECT_LISTING'
  | 'INSTITUTIONAL_PARTNERSHIP'
  | 'LIQUIDITY_TECH'
  | 'MEDIA_OTHER';

export type HalalCertificateInquiryStatus =
  | 'CERTIFIED_ACTIVE'
  | 'APPLICATION_IN_PROGRESS'
  | 'NOT_YET_APPLIED'
  | 'EXPIRED_OR_PENDING_RENEWAL';

export type InstitutionalOrgType =
  | 'LIQUIDITY_PROVIDER'
  | 'CUSTODY_INFRASTRUCTURE'
  | 'FINANCIAL_INSTITUTION'
  | 'TECHNOLOGY_VENDOR'
  | 'RESEARCH_EDUCATION'
  | 'OTHER';

export type InstitutionalPartnershipInterest =
  | 'LIQUIDITY_PARTNERSHIP'
  | 'INFRASTRUCTURE_TECHNOLOGY'
  | 'INSTITUTIONAL_ONBOARDING'
  | 'ECOSYSTEM_RESEARCH'
  | 'OTHER';

export type InquiryReviewStatus = 'SUBMITTED' | 'UNDER_REVIEW' | 'RESPONDED' | 'ARCHIVED';

export interface GeneralInquiryRecord {
  id: string;
  category: GeneralInquiryCategory;
  fullName: string;
  businessEmail: string;
  organizationName: string;
  country: string;
  subject: string;
  message: string;
  locale: string;
  reviewStatus: InquiryReviewStatus;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface ProjectInterestInquiryRecord {
  id: string;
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
  locale: string;
  reviewStatus: InquiryReviewStatus;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface InstitutionalPartnershipInquiryRecord {
  id: string;
  organizationName: string;
  contactName: string;
  businessEmail: string;
  country: string;
  organizationType: InstitutionalOrgType;
  partnershipInterest: InstitutionalPartnershipInterest;
  message: string;
  locale: string;
  reviewStatus: InquiryReviewStatus;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

