import type { ListingSectionData } from '../../shared/types/domain.ts';

export interface SectionCompletenessResult {
  completionPercentage: number;
  missingFields: string[];
  sectionStatuses: Array<{
    sectionNumber: number;
    sectionKey: string;
    complete: boolean;
    missingKeys: string[];
  }>;
}

export function cleanText(input: unknown, maxLen = 4000): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

export function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

/**
 * Evaluates completeness across all 13 Phase 4 application sections.
 * Used both for live draft progress bars and strict server-side submission enforcement.
 */
export function evaluateApplicationCompleteness(input: {
  projectName?: string;
  projectWebsite?: string;
  projectSummary?: string;
  tokenName?: string;
  assetSymbol?: string;
  blockchainNetwork?: string;
  contractAddress?: string;
  totalSupply?: string;
  circulatingSupply?: string;
  externalCertNumber?: string;
  accuracyDeclared?: boolean;
  accuracyDeclarationName?: string;
  sectionData?: ListingSectionData;
  teamCount?: number;
  uboCount?: number;
  jurisdictionCount?: number;
  documentCount?: number;
}): SectionCompletenessResult {
  const s = input.sectionData ?? {};
  const sections: Array<{ sectionNumber: number; sectionKey: string; missingKeys: string[] }> = [
    {
      sectionNumber: 1,
      sectionKey: 'project_overview',
      missingKeys: [
        !cleanText(input.projectName, 160) ? 'projectName' : '',
        !isValidHttpUrl(cleanText(input.projectWebsite, 300)) ? 'projectWebsite' : '',
        cleanText(input.projectSummary, 4000).length < 20 ? 'projectSummary' : '',
      ].filter(Boolean),
    },
    {
      sectionNumber: 2,
      sectionKey: 'applicant_company',
      missingKeys: [
        !cleanText(s.legalEntityName, 200) ? 'legalEntityName' : '',
        !cleanText(s.registrationNumber, 120) ? 'registrationNumber' : '',
        !cleanText(s.countryOfIncorporation, 100) ? 'countryOfIncorporation' : '',
        !isValidEmail(cleanText(s.primaryContactEmail, 255)) ? 'primaryContactEmail' : '',
      ].filter(Boolean),
    },
    {
      sectionNumber: 3,
      sectionKey: 'beneficial_ownership_management',
      missingKeys: [
        (input.teamCount ?? 0) < 1 && !cleanText(s.governanceStructureSummary, 2000)
          ? 'teamMembersOrGovernanceSummary'
          : '',
        (input.uboCount ?? 0) < 1 && !s.uboAttestationConfirmed ? 'beneficialOwners' : '',
      ].filter(Boolean),
    },
    {
      sectionNumber: 4,
      sectionKey: 'token_asset_details',
      missingKeys: [
        !cleanText(input.tokenName, 120) ? 'tokenName' : '',
        !cleanText(input.assetSymbol, 24) ? 'assetSymbol' : '',
        !cleanText(s.tokenUtility, 2000) ? 'tokenUtility' : '',
        s.spotOnlyConfirmation !== true ? 'spotOnlyConfirmation' : '',
      ].filter(Boolean),
    },
    {
      sectionNumber: 5,
      sectionKey: 'blockchain_network_contract',
      missingKeys: [
        !cleanText(input.blockchainNetwork, 64) ? 'blockchainNetwork' : '',
        !cleanText(input.contractAddress, 160) ? 'contractAddress' : '',
      ].filter(Boolean),
    },
    {
      sectionNumber: 6,
      sectionKey: 'tokenomics_distribution',
      missingKeys: [
        !cleanText(input.totalSupply, 64) ? 'totalSupply' : '',
        !cleanText(input.circulatingSupply, 64) ? 'circulatingSupply' : '',
        !cleanText(s.vestingScheduleSummary, 2000) ? 'vestingScheduleSummary' : '',
      ].filter(Boolean),
    },
    {
      sectionNumber: 7,
      sectionKey: 'technical_architecture',
      missingKeys: [
        !cleanText(s.contractStandard, 120) ? 'contractStandard' : '',
        !cleanText(s.upgradeabilityModel, 1000) ? 'upgradeabilityModel' : '',
        !cleanText(s.mintBurnFreezePauseControls, 1500) ? 'mintBurnFreezePauseControls' : '',
      ].filter(Boolean),
    },
    {
      sectionNumber: 8,
      sectionKey: 'security_disclosures',
      missingKeys: [
        !s.auditStatusDeclared ? 'auditStatusDeclared' : '',
        !cleanText(s.keyManagementArchitecture, 1500) ? 'keyManagementArchitecture' : '',
      ].filter(Boolean),
    },
    {
      sectionNumber: 9,
      sectionKey: 'legal_regulatory_disclosures',
      missingKeys: [
        (input.jurisdictionCount ?? 0) < 1 && !cleanText(s.regulatoryAuthorizationsClaimed, 2000)
          ? 'jurisdictionOrRegulatoryDisclosure'
          : '',
        !cleanText(s.sanctionsScreeningProcedures, 1500) ? 'sanctionsScreeningProcedures' : '',
      ].filter(Boolean),
    },
    {
      sectionNumber: 10,
      sectionKey: 'market_liquidity_information',
      missingKeys: [
        !cleanText(s.existingTradingVenues, 1500) ? 'existingTradingVenues' : '',
        !cleanText(s.holderConcentrationNotes, 1500) ? 'holderConcentrationNotes' : '',
      ].filter(Boolean),
    },
    {
      sectionNumber: 11,
      sectionKey: 'official_halal_certificate_reference',
      missingKeys: [!cleanText(input.externalCertNumber, 64) ? 'externalCertNumber' : ''].filter(Boolean),
    },
    {
      sectionNumber: 12,
      sectionKey: 'supporting_documentation',
      missingKeys: [
        (input.documentCount ?? 0) < 1 && !cleanText(s.documentationNotes, 1000)
          ? 'supportingDocumentation'
          : '',
      ].filter(Boolean),
    },
    {
      sectionNumber: 13,
      sectionKey: 'declarations_final_submission',
      missingKeys: [
        input.accuracyDeclared !== true ? 'accuracyDeclared' : '',
        cleanText(input.accuracyDeclarationName, 160).length < 3 ? 'accuracyDeclarationName' : '',
        s.nonGuaranteeAcknowledged !== true ? 'nonGuaranteeAcknowledged' : '',
        s.demoModeAcknowledged !== true ? 'demoModeAcknowledged' : '',
        s.spotOnlyPolicyAcknowledged !== true ? 'spotOnlyPolicyAcknowledged' : '',
      ].filter(Boolean),
    },
  ];

  const completedCount = sections.filter((sec) => sec.missingKeys.length === 0).length;
  const completionPercentage = Math.round((completedCount / sections.length) * 100);
  const missingFields = sections.flatMap((sec) => sec.missingKeys);

  return {
    completionPercentage,
    missingFields,
    sectionStatuses: sections.map((sec) => ({
      sectionNumber: sec.sectionNumber,
      sectionKey: sec.sectionKey,
      complete: sec.missingKeys.length === 0,
      missingKeys: sec.missingKeys,
    })),
  };
}
