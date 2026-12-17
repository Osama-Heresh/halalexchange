import { GoogleGenAI } from '@google/genai';
import { getServerConfig } from '../config/env.ts';

export interface AdvisoryResult {
  advisoryText: string;
  isAuthoritative: false;
  modelUsed: string;
  disclaimer: string;
}

export async function generateGovernanceAdvisory(
  topic: string,
  locale: 'en' | 'ar',
): Promise<AdvisoryResult> {
  const config = getServerConfig();
  const cleanTopic = topic.trim().slice(0, 800);

  const disclaimer =
    locale === 'ar'
      ? 'مخرجات استشارية غير ملزمة: لا يتخذ الذكاء الاصطناعي أي قرار نهائي شرعي أو قانوني أو متعلق بالإدراج أو التحقق من الهوية.'
      : 'NON-AUTHORITATIVE ADVISORY ONLY: AI never makes final Sharia, listing, KYC, or financial authorization decisions.';

  if (!config.geminiConfigured || !process.env.GEMINI_API_KEY) {
    return {
      advisoryText:
        locale === 'ar'
          ? `ملخص جاهزية المرحلة 0 (${cleanTopic}): يتطلب أي أصل رقمي شهادة سارية من منصة الاعتماد الحلال أولاً، ثم اجتياز التقييم المستقل عبر المحاور الخمسة (التقني، القانوني، الأمني، السيولة، المخاطر) قبل أي إدراج فوري تجريبي أو إنتاجي.`
          : `Phase 0 Governance Brief (${cleanTopic}): Every digital asset requires a verified certificate from the Halal Certification Platform first, followed by independent 5-pillar assessment (Technical, Legal, Security, Liquidity, Risk) conducted by authorized human reviewers prior to any spot listing.`,
      isAuthoritative: false,
      modelUsed: 'phase0-deterministic-policy-template',
      disclaimer,
    };
  }

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const languageDirective = locale === 'ar' ? 'Respond concisely in formal Arabic.' : 'Respond concisely in formal institutional English.';

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `You are a technical & compliance documentation assistant for Halal Exchange (Heresh Technologies USA LLC).
Strict rules:
- Spot trading only (no margin, leverage, futures, perpetuals, lending, or interest).
- Never issue a Sharia ruling, listing approval, KYC approval, or financial authorization.
- Summarize governance considerations clearly in 3 concise sentences.
- ${languageDirective}

Topic to summarize: ${cleanTopic}`,
          },
        ],
      },
    ],
  });

  return {
    advisoryText: response.text?.trim() || disclaimer,
    isAuthoritative: false,
    modelUsed: 'gemini-2.5-flash',
    disclaimer,
  };
}

export interface CertificateAdvisoryAnalysis {
  summary: string;
  consistencyFindings: string[];
  missingFields: string[];
  riskObservations: string[];
  isAuthoritative: false;
  modelUsed: string;
  disclaimer: string;
}

export async function generateCertificateReviewAdvisory(
  certData: {
    externalCertNumber: string;
    projectName: string;
    assetSymbol: string;
    blockchainNetwork: string;
    contractAddress: string;
    shariaStandardRef: string;
    conditionsRestrictions?: string;
  },
  locale: 'en' | 'ar',
): Promise<CertificateAdvisoryAnalysis> {
  const config = getServerConfig();
  const disclaimer =
    locale === 'ar'
      ? 'تحليل استشاري غير ملزم: لا يملك الذكاء الاصطناعي صلاحية التحقق من صحة الشهادة أو اعتمادها شرعياً أو إقرار إدراجها. القرار النهائي حصري للمراجع البشري المختص.'
      : 'NON-AUTHORITATIVE ADVISORY ONLY: AI cannot verify authenticity, issue Sharia rulings, or approve certificates. Final verification is strictly reserved for the authorized human Sharia Reviewer.';

  if (!config.geminiConfigured || !process.env.GEMINI_API_KEY) {
    return {
      summary:
        locale === 'ar'
          ? `ملخص استشاري للأصل ${certData.assetSymbol} (${certData.externalCertNumber}): يرجى مطابقة العقد ${certData.contractAddress} والشبكة ${certData.blockchainNetwork} مع سجلات منصة الاعتماد الحلال الأصلية.`
          : `Advisory summary for ${certData.assetSymbol} (${certData.externalCertNumber}): Confirm contract address ${certData.contractAddress} and network ${certData.blockchainNetwork} directly against the Halal Certification Platform issuer records.`,
      consistencyFindings: [
        'Issuer platform recorded as HALAL_CERTIFICATION_PLATFORM.',
        'Blockchain network and contract address specified for verification.',
      ],
      missingFields: [],
      riskObservations: [
        'Independent human verification against original issuer registry is mandatory.',
      ],
      isAuthoritative: false,
      modelUsed: 'deterministic-advisory-engine',
      disclaimer,
    };
  }

  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const prompt = `You are a compliance assistant assisting an authorized human Sharia Reviewer at Halal Exchange (Heresh Technologies USA LLC).
Analyze the following certificate metadata:
- Certificate Number: ${certData.externalCertNumber}
- Project Name: ${certData.projectName}
- Asset Symbol: ${certData.assetSymbol}
- Blockchain Network: ${certData.blockchainNetwork}
- Contract Address: ${certData.contractAddress}
- Sharia Standard: ${certData.shariaStandardRef}
- Conditions/Restrictions: ${certData.conditionsRestrictions || 'None'}

Provide a structured JSON output with the following keys:
{
  "summary": "1-2 sentence executive overview in ${locale === 'ar' ? 'Arabic' : 'English'}",
  "consistencyFindings": ["key finding 1", "key finding 2"],
  "missingFields": ["any missing items, or empty list"],
  "riskObservations": ["observations on network, contract address formatting, or conditions"]
}
Strict Rule: Do not approve or certify the asset. AI output is non-authoritative advisory only. Output raw JSON only.`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
    });

    const rawText = response.text?.trim() || '';
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        summary: String(parsed.summary ?? ''),
        consistencyFindings: Array.isArray(parsed.consistencyFindings) ? parsed.consistencyFindings.map(String) : [],
        missingFields: Array.isArray(parsed.missingFields) ? parsed.missingFields.map(String) : [],
        riskObservations: Array.isArray(parsed.riskObservations) ? parsed.riskObservations.map(String) : [],
        isAuthoritative: false,
        modelUsed: 'gemini-2.5-flash',
        disclaimer,
      };
    }
  } catch (err) {
    console.error('Failed to generate Gemini certificate advisory:', err);
  }

  return {
    summary:
      locale === 'ar'
        ? `تحليل آلي أولي للأصل ${certData.assetSymbol}. يرجى التحقق اليدوي المستقل من صحة العقد ${certData.contractAddress}.`
        : `Preliminary automated review for ${certData.assetSymbol}. Ensure manual comparison of ${certData.contractAddress} against the issuer registry.`,
    consistencyFindings: ['Standard metadata format detected.'],
    missingFields: [],
    riskObservations: ['Verify that contract address matches official deployment explorer.'],
    isAuthoritative: false,
    modelUsed: 'fallback-advisory-template',
    disclaimer,
  };
}

export type Phase4AdvisoryTask =
  | 'SUMMARIZE_AND_EXTRACT'
  | 'MISSING_INFO_AND_INCONSISTENCIES'
  | 'PILLAR_EVIDENCE_AND_RISKS'
  | 'REVIEWER_BRIEFING_AND_QUESTIONS'
  | 'VERSION_COMPARISON';

export interface Phase4AdvisoryOutput {
  task: Phase4AdvisoryTask;
  summary: string;
  extractedMetadata: string[];
  missingDocumentation: string[];
  inconsistencies: string[];
  pillarObservations: Array<{ pillar: string; observations: string[]; potentialRisks: string[] }>;
  draftClarificationQuestions: string[];
  versionComparisonNotes: string[];
  label: string;
  isAuthoritative: false;
  modelUsed: string;
  disclaimer: string;
}

export async function generatePhase4ApplicationAdvisory(params: {
  task: Phase4AdvisoryTask;
  locale: 'en' | 'ar';
  applicationSummary: Record<string, unknown>;
  completeness: { completionPercentage: number; missingFields: string[] };
  documentsCount: number;
  pillarsSummary: Array<{ pillarDomain: string; outcome: string; riskClassification: string; evidenceCount: number }>;
  previousVersionSnapshot?: Record<string, unknown> | null;
}): Promise<Phase4AdvisoryOutput> {
  const config = getServerConfig();
  const isAr = params.locale === 'ar';
  const label = isAr
    ? 'مخرجات مدعومة بالذكاء الاصطناعي وغير موثقة — استشارية فقط'
    : 'AI-Assisted and Unverified — Advisory Only';
  const disclaimer = isAr
    ? 'تنبيه حوكمة: مخرجات الذكاء الاصطناعي استشارية وغير موثقة ولا تُصدر فتوى شرعية أو تعتمد مشروعاً أو تستنتج وجود تدقيق أو ترخيص دون مستندات بشرية محققة.'
    : 'NON-AUTHORITATIVE & UNVERIFIED: AI cannot issue fatwas, certify assets, approve/reject listings, issue legal conclusions, or claim audits/licenses exist without verified evidence. Human reviewers must independently validate all material findings.';

  const buildDeterministicFallback = (reasonNote?: string): Phase4AdvisoryOutput => ({
    task: params.task,
    summary: isAr
      ? `ملخص استشاري غير موثق (${params.task}): نسبة اكتمال البيانات ${params.completeness.completionPercentage}% مع ${params.documentsCount} وثيقة مرفقة.${reasonNote ? ` (${reasonNote})` : ''}`
      : `Unverified advisory summary (${params.task}): Application completeness is ${params.completeness.completionPercentage}% with ${params.documentsCount} linked document(s).${reasonNote ? ` (${reasonNote})` : ''}`,
    extractedMetadata: [
      `Project: ${String(params.applicationSummary.projectName ?? '')} (${String(params.applicationSummary.assetSymbol ?? '')})`,
      `Certificate Ref: ${String(params.applicationSummary.externalCertNumber ?? 'Not provided')}`,
      `Network: ${String(params.applicationSummary.blockchainNetwork ?? 'Unspecified')}`,
    ],
    missingDocumentation: params.completeness.missingFields,
    inconsistencies: [],
    pillarObservations: params.pillarsSummary.map((p) => ({
      pillar: p.pillarDomain,
      observations: [`Current outcome: ${p.outcome}, evidence count: ${p.evidenceCount}`],
      potentialRisks: p.evidenceCount === 0 ? ['No pillar evidence recorded yet; verify before PASS.'] : [],
    })),
    draftClarificationQuestions:
      params.completeness.missingFields.length > 0
        ? [`Please provide missing required fields: ${params.completeness.missingFields.join(', ')}`]
        : ['Confirm no undisclosed administrative upgrade privileges or restricted jurisdictions exist.'],
    versionComparisonNotes: params.previousVersionSnapshot
      ? ['Previous snapshot attached; compare tokenomics, contract address, and certificate metadata manually.']
      : ['No prior version snapshot supplied for comparison.'],
    label,
    isAuthoritative: false,
    modelUsed: 'deterministic-advisory-fallback',
    disclaimer,
  });

  if (!config.geminiConfigured || !process.env.GEMINI_API_KEY) {
    return buildDeterministicFallback();
  }

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const schema = {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      extractedMetadata: { type: 'array', items: { type: 'string' } },
      missingDocumentation: { type: 'array', items: { type: 'string' } },
      inconsistencies: { type: 'array', items: { type: 'string' } },
      pillarObservations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            pillar: { type: 'string' },
            observations: { type: 'array', items: { type: 'string' } },
            potentialRisks: { type: 'array', items: { type: 'string' } },
          },
          required: ['pillar', 'observations', 'potentialRisks'],
        },
      },
      draftClarificationQuestions: { type: 'array', items: { type: 'string' } },
      versionComparisonNotes: { type: 'array', items: { type: 'string' } },
    },
    required: [
      'summary',
      'extractedMetadata',
      'missingDocumentation',
      'inconsistencies',
      'pillarObservations',
      'draftClarificationQuestions',
      'versionComparisonNotes',
    ],
  };

  const systemInstruction = `You are a due-diligence summarization and briefing assistant for Halal Exchange (Heresh Technologies USA LLC).
Strict non-negotiable rules:
- Output ${isAr ? 'formal Arabic' : 'formal institutional English'}.
- NEVER issue a fatwa, certify a project, approve or reject an application, or state legal conclusions.
- NEVER claim that a smart contract audit, regulatory license, legal opinion, or verification exists unless explicitly evidenced in the supplied payload.
- Explicitly note unverified applicant claims as "Applicant-declared (unverified)".
- Focused task: ${params.task}.`;

  const inputPayload = JSON.stringify({
    task: params.task,
    application: params.applicationSummary,
    completeness: params.completeness,
    documentsCount: params.documentsCount,
    pillarsSummary: params.pillarsSummary,
    previousVersionSnapshot: params.previousVersionSnapshot ?? null,
  });

  const normalizeParsed = (parsed: Partial<Phase4AdvisoryOutput>, modelUsed: string): Phase4AdvisoryOutput => ({
    task: params.task,
    summary: String(parsed.summary ?? ''),
    extractedMetadata: Array.isArray(parsed.extractedMetadata) ? parsed.extractedMetadata.map(String) : [],
    missingDocumentation: Array.isArray(parsed.missingDocumentation) ? parsed.missingDocumentation.map(String) : [],
    inconsistencies: Array.isArray(parsed.inconsistencies) ? parsed.inconsistencies.map(String) : [],
    pillarObservations: Array.isArray(parsed.pillarObservations) ? parsed.pillarObservations : [],
    draftClarificationQuestions: Array.isArray(parsed.draftClarificationQuestions)
      ? parsed.draftClarificationQuestions.map(String)
      : [],
    versionComparisonNotes: Array.isArray(parsed.versionComparisonNotes) ? parsed.versionComparisonNotes.map(String) : [],
    label,
    isAuthoritative: false,
    modelUsed,
    disclaimer,
  });

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      system_instruction: systemInstruction,
      input: `Analyze this Phase 4 digital asset listing application payload for task "${params.task}" and return structured advisory JSON:\n${inputPayload}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim() || '{}';
    return normalizeParsed(JSON.parse(rawText) as Partial<Phase4AdvisoryOutput>, 'gemini-4-hydrogen');
  } catch (primaryErr) {
    console.warn('Primary Phase 4 advisory model unavailable, falling back to gemini-2.5-flash:', primaryErr instanceof Error ? primaryErr.message : primaryErr);
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `${systemInstruction}\n\nAnalyze this Phase 4 digital asset listing application payload for task "${params.task}" and respond with RAW JSON only matching keys summary, extractedMetadata, missingDocumentation, inconsistencies, pillarObservations (array of {pillar, observations, potentialRisks}), draftClarificationQuestions, versionComparisonNotes:\n${inputPayload}`,
            },
          ],
        },
      ],
    });
    const rawText = response.text?.trim() || '';
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      return normalizeParsed(JSON.parse(jsonMatch[0]) as Partial<Phase4AdvisoryOutput>, 'gemini-2.5-flash');
    }
  } catch (secondaryErr) {
    console.warn('Secondary Phase 4 advisory model unavailable, using deterministic briefing:', secondaryErr instanceof Error ? secondaryErr.message : secondaryErr);
  }

  return buildDeterministicFallback('Upstream Gemini service temporarily unavailable');
}


