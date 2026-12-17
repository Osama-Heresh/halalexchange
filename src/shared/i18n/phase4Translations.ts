import type {
  CommitteeDecisionType,
  ListingApplicationStatus,
  ListingPillarDomain,
  LocaleCode,
  PillarAssessmentOutcome,
  RiskRegisterStatus,
  RiskSeverity,
} from '../types/domain.ts';

export const PHASE4_STATUS_LABELS: Record<ListingApplicationStatus, { en: string; ar: string }> = {
  DRAFT: { en: 'Draft', ar: 'مسودة' },
  SUBMITTED: { en: 'Submitted', ar: 'مقدم رسمياً' },
  INITIAL_SCREENING: { en: 'Initial Screening', ar: 'الفحص الأولي' },
  INCOMPLETE: { en: 'Incomplete — Action Required', ar: 'غير مكتمل — مطلوب استكمال' },
  UNDER_DUE_DILIGENCE: { en: 'Under Due Diligence', ar: 'قيد العناية الواجبة' },
  SHARIA_REVIEW: { en: 'Sharia Eligibility Review', ar: 'مراجعة الأهلية الشرعية' },
  TECHNICAL_REVIEW: { en: 'Technical Review', ar: 'المراجعة التقنية' },
  LEGAL_REVIEW: { en: 'Legal & Regulatory Review', ar: 'المراجعة القانونية والتنظيمية' },
  SECURITY_REVIEW: { en: 'Security Review', ar: 'المراجعة الأمنية' },
  MARKET_RISK_REVIEW: { en: 'Liquidity & Market Risk Review', ar: 'مراجعة السيولة ومخاطر السوق' },
  CLARIFICATION_REQUESTED: { en: 'Clarification Requested', ar: 'مطلوب استيضاح' },
  APPLICANT_RESPONSE_RECEIVED: { en: 'Applicant Response Received', ar: 'تم استلام رد مقدم الطلب' },
  COMMITTEE_REVIEW: { en: 'Listing Committee Review', ar: 'قيد مراجعة لجنة الإدراج' },
  CONDITIONALLY_APPROVED: { en: 'Conditionally Approved (Governance)', ar: 'موافقة مشروطة (حوكمة)' },
  APPROVED: { en: 'Approved (DEMO Governance)', ar: 'معتمد (حوكمة تجريبية)' },
  REJECTED: { en: 'Rejected', ar: 'مرفوض' },
  WITHDRAWN: { en: 'Withdrawn', ar: 'مسحوب' },
  ON_HOLD: { en: 'On Hold', ar: 'معلق' },
};

export const PHASE4_PILLAR_LABELS: Record<ListingPillarDomain, { en: string; ar: string; descEn: string; descAr: string }> = {
  SHARIA: {
    en: 'Pillar 1: Sharia Eligibility',
    ar: 'المحور 1: الأهلية الشرعية',
    descEn: 'Verifies platform-issued Halal Certification Platform status, active validity, network, and exact contract match.',
    descAr: 'يتحقق من صدور الشهادة من منصة الاعتماد الحلال ونشاطها ومطابقة الشبكة وعنوان العقد.',
  },
  TECHNICAL: {
    en: 'Pillar 2: Technical Assessment',
    ar: 'المحور 2: التقييم التقني',
    descEn: 'Evaluates contract architecture, supply mechanics, upgradeability, mint/burn/pause controls, and dependencies.',
    descAr: 'يقيّم بنية العقد الذكي وآليات العرض والترقية وصلاحيات الإدارة والاعتماديات التقنية.',
  },
  LEGAL: {
    en: 'Pillar 3: Legal & Regulatory',
    ar: 'المحور 3: التقييم القانوني والتنظيمي',
    descEn: 'Evaluates legal entity, UBOs, jurisdictions, licensing claims, disputes, IP, and sanctions screening.',
    descAr: 'يقيّم الكيان القانوني والملاك المستفيدين والاختصاصات القضائية والتراخيص والنزاعات والعقوبات.',
  },
  SECURITY: {
    en: 'Pillar 4: Security Assessment',
    ar: 'المحور 4: التقييم الأمني',
    descEn: 'Evaluates independent audits (if any), key management, privileged access, incident history, and BCP.',
    descAr: 'يقيّم تقارير التدقيق المستقلة وإدارة المفاتيح والصلاحيات الحساسة وسجل الحوادث واستمرارية الأعمال.',
  },
  MARKET_RISK: {
    en: 'Pillar 5: Liquidity & Market Risk',
    ar: 'المحور 5: السيولة ومخاطر السوق',
    descEn: 'Evaluates supply distribution, holder concentration, unlocks, venues, data quality, and manipulation risk.',
    descAr: 'يقيّم العرض المتداول وتركز الملكية وجداول التحرير وموثوقية البيانات ومخاطر التلاعب.',
  },
};

export const PHASE4_OUTCOME_LABELS: Record<PillarAssessmentOutcome, { en: string; ar: string }> = {
  NOT_ASSESSED: { en: 'Not Assessed', ar: 'لم يُقيّم بعد' },
  PASS: { en: 'Pass', ar: 'اجتياز' },
  PASS_WITH_CONDITIONS: { en: 'Pass With Conditions', ar: 'اجتياز بشروط' },
  NEEDS_MORE_INFORMATION: { en: 'Needs More Information', ar: 'يتطلب معلومات إضافية' },
  FAIL: { en: 'Fail', ar: 'إخفاق' },
};

export const PHASE4_SEVERITY_LABELS: Record<RiskSeverity, { en: string; ar: string }> = {
  CRITICAL: { en: 'Critical', ar: 'حرج' },
  HIGH: { en: 'High', ar: 'مرتفع' },
  MEDIUM: { en: 'Medium', ar: 'متوسط' },
  LOW: { en: 'Low', ar: 'منخفض' },
  INFORMATIONAL: { en: 'Informational', ar: 'إعلامي' },
};

export const PHASE4_RISK_STATUS_LABELS: Record<RiskRegisterStatus, { en: string; ar: string }> = {
  OPEN: { en: 'Open', ar: 'مفتوح' },
  MITIGATION_REQUIRED: { en: 'Mitigation Required', ar: 'مطلوب تخفيف' },
  IN_PROGRESS: { en: 'In Progress', ar: 'قيد المعالجة' },
  PENDING_VERIFICATION: { en: 'Pending Verification', ar: 'بانتظار التحقق' },
  RESOLVED: { en: 'Resolved', ar: 'تم الحل' },
  ACCEPTED_BY_AUTHORIZED_COMMITTEE: { en: 'Accepted by Authorized Committee', ar: 'مقبول من اللجنة المخولة' },
  REJECTED: { en: 'Rejected', ar: 'مرفوض' },
};

export const PHASE4_DECISION_LABELS: Record<CommitteeDecisionType, { en: string; ar: string }> = {
  APPROVE: { en: 'Approve Listing Governance', ar: 'اعتماد حوكمة الإدراج' },
  APPROVE_WITH_CONDITIONS: { en: 'Approve With Conditions', ar: 'موافقة مشروطة' },
  REJECT: { en: 'Reject Application', ar: 'رفض الطلب' },
  DEFER: { en: 'Defer / Place On Hold', ar: 'تأجيل / تعليق' },
  REQUEST_MORE_INFORMATION: { en: 'Request More Information', ar: 'طلب معلومات إضافية' },
};

export const PHASE4_13_SECTIONS: Array<{ num: number; key: string; en: string; ar: string }> = [
  { num: 1, key: 'project_overview', en: '1. Project Overview', ar: '1. نظرة عامة على المشروع' },
  { num: 2, key: 'applicant_company', en: '2. Applicant Company & Legal Entity', ar: '2. الشركة والكيان القانوني' },
  { num: 3, key: 'beneficial_ownership_management', en: '3. Beneficial Ownership & Management', ar: '3. الملاك المستفيدون والإدارة' },
  { num: 4, key: 'token_asset_details', en: '4. Token & Asset Details', ar: '4. تفاصيل الرمز والأصل' },
  { num: 5, key: 'blockchain_network_contract', en: '5. Blockchain Network & Contract', ar: '5. شبكة البلوكشين والعقد الذكي' },
  { num: 6, key: 'tokenomics_distribution', en: '6. Tokenomics & Distribution', ar: '6. اقتصاديات الرمز والتوزيع' },
  { num: 7, key: 'technical_architecture', en: '7. Technical Architecture', ar: '7. البنية التقنية' },
  { num: 8, key: 'security_disclosures', en: '8. Security Disclosures', ar: '8. الإفصاحات الأمنية' },
  { num: 9, key: 'legal_regulatory_disclosures', en: '9. Legal & Regulatory Disclosures', ar: '9. الإفصاحات القانونية والتنظيمية' },
  { num: 10, key: 'market_liquidity_information', en: '10. Market & Liquidity Information', ar: '10. معلومات السوق والسيولة' },
  { num: 11, key: 'official_halal_certificate_reference', en: '11. Official Halal Certificate Reference', ar: '11. مرجع شهادة الحلال الرسمية' },
  { num: 12, key: 'supporting_documentation', en: '12. Supporting Documentation', ar: '12. المستندات الداعمة' },
  { num: 13, key: 'declarations_final_submission', en: '13. Declarations & Final Submission', ar: '13. الإقرارات والتقديم النهائي' },
];

export const PHASE4_PUBLIC_COPY: Record<
  LocaleCode,
  {
    sectionHeading: string;
    sectionLead: string;
    tabs: {
      howToApply: string;
      requirements: string;
      dueDiligence: string;
      governance: string;
      faq: string;
    };
    disclosures: string[];
    howToApplySteps: Array<{ step: string; title: string; detail: string }>;
    requirementsList: Array<{ title: string; detail: string }>;
    governancePrinciples: Array<{ title: string; detail: string }>;
    faqs: Array<{ q: string; a: string }>;
  }
> = {
  en: {
    sectionHeading: '03. Project Listing Portal & Five-Pillar Due Diligence Framework',
    sectionLead:
      'Transparent governance methodology for digital asset listing applications. Halal Exchange evaluates certified projects across five independent review pillars.',
    tabs: {
      howToApply: 'How to Apply',
      requirements: 'Listing Requirements',
      dueDiligence: 'Due Diligence Process',
      governance: 'Governance',
      faq: 'FAQ',
    },
    disclosures: [
      'Submission of a project application does not guarantee approval or exchange admission.',
      'Holding a Halal certificate confirms Sharia screening only and does not guarantee listing.',
      'Listing governance approval does not guarantee investment returns, safety, or market liquidity.',
      'Legal availability and access remain strictly subject to applicable local jurisdictions.',
      'Halal Exchange currently operates strictly in DEMO_ONLY mode and does not provide live trading, custody, deposits, or withdrawals.',
    ],
    howToApplySteps: [
      {
        step: '01',
        title: 'Verify Official Halal Certificate',
        detail:
          'Obtain an active, verified certificate issued by the Halal Certification Platform and validate asset symbol, network, and contract address match in the Phase 3 Registry.',
      },
      {
        step: '02',
        title: 'Complete 13-Section Institutional Dossier',
        detail:
          'Register an applicant organization, save drafts incrementally, declare team members, beneficial owners, jurisdictions, technical/security/market disclosures, and link private supporting documents.',
      },
      {
        step: '03',
        title: 'Respond to Five-Pillar Clarifications',
        detail:
          'Respond transparently to formal clarification requests, supply requested evidence, and resolve remediation items identified by independent reviewers.',
      },
      {
        step: '04',
        title: 'Listing Committee Decision',
        detail:
          'Once all five pillars complete and critical risks are cleared, the Listing Committee votes under configurable quorum and conflict-of-interest recusal rules.',
      },
    ],
    requirementsList: [
      {
        title: 'Mandatory Platform-Issued Halal Certificate',
        detail:
          'Only active, verified certificates issued by our Halal Certification Platform qualify. External third-party certificates or self-entered numbers are rejected.',
      },
      {
        title: 'Spot-Only Asset Eligibility',
        detail:
          'Supported tokens must represent spot digital assets only. Leverage, margin, perpetuals, derivatives, lending, and interest-bearing structures are strictly prohibited.',
      },
      {
        title: 'Full Ownership & Legal Transparency',
        detail:
          'Applicants must disclose legal incorporation details, beneficial owners, operating and restricted jurisdictions, and any material disputes or regulatory inquiries.',
      },
      {
        title: 'Evidence-Backed Technical & Security Disclosures',
        detail:
          'Smart contract administrative privileges, mint/burn/pause controls, key management, and audit status must be documented honestly without unverified claims.',
      },
    ],
    governancePrinciples: [
      {
        title: 'Human Authority & Separation of Duties',
        detail:
          'Independent specialist reviewers assess each of the five pillars. No automated script or AI model can approve a listing, issue a Sharia ruling, or override missing evidence.',
      },
      {
        title: 'Conflict of Interest & Recusal',
        detail:
          'Reviewers and committee members must declare conflicts of interest. When recusal policy applies, conflicted personnel are technically blocked from voting or deciding.',
      },
      {
        title: 'Immutable Decision & Version Auditability',
        detail:
          'Submitted applications are locked from silent edits. All amendments, pillar assessments, risk decisions, and committee outcomes preserve full version history.',
      },
    ],
    faqs: [
      {
        q: 'Does obtaining a Halal Certificate guarantee that our token will be listed?',
        a: 'No. Halal certification is a mandatory prerequisite for eligibility, not an automatic approval. Every project must independently pass Sharia verification, Technical, Legal & Regulatory, Security, and Liquidity & Market Risk reviews plus Listing Committee approval.',
      },
      {
        q: 'Are external Sharia certificates accepted?',
        a: 'No. Halal Exchange only recognizes active, human-verified certificates registered from our Halal Certification Platform.',
      },
      {
        q: 'Does committee approval activate live trading or customer deposits?',
        a: 'No. Halal Exchange currently operates in DEMO_ONLY mode. APPROVED confirms only that the application satisfied the Phase 4 governance workflow; no live market, custody, deposits, or withdrawals are enabled.',
      },
      {
        q: 'How is AI used during due diligence?',
        a: 'Server-side Gemini assists internal reviewers only with non-authoritative summarization, metadata extraction, missing-document checks, and draft questions. All AI outputs are labeled AI-Assisted and Unverified and require human validation.',
      },
      {
        q: 'Is confidential project and beneficial ownership data visible publicly?',
        a: 'No. Private applications, UBO disclosures, internal reviewer notes, findings, risk registers, and documents are protected by organization-level isolation and RBAC.',
      },
    ],
  },
  ar: {
    sectionHeading: '03. بوابة إدراج المشاريع وإطار العناية الواجبة ذو المحاور الخمسة',
    sectionLead:
      'منهجية حوكمة شفافة لطلبات إدراج الأصول الرقمية. تخضع المشاريع الحاصلة على الشهادة الشرعية لخمسة تقييمات مستقلة قبل أي قرار إدراج.',
    tabs: {
      howToApply: 'كيفية التقديم',
      requirements: 'متطلبات الإدراج',
      dueDiligence: 'منهجية العناية الواجبة',
      governance: 'الحوكمة',
      faq: 'الأسئلة الشائعة',
    },
    disclosures: [
      'تقديم طلب الإدراج لا يضمن الموافقة أو القبول في المنصة.',
      'الحصول على شهادة حلال يثبت المطابقة الشرعية فقط ولا يضمن الإدراج التجاري.',
      'موافقة لجنة الإدراج لا تضمن أي عوائد استثمارية أو أماناً مطلقاً أو سيولة سوقية.',
      'يخضع التوفر القانوني والوصول للخدمات لمتطلبات الاختصاصات القضائية المعمول بها.',
      'تعمل المنصة حالياً حصراً في الوضع التجريبي (DEMO_ONLY) ولا توفر تداولاً حياً أو حفظاً للأصول أو إيداعاً أو سحباً.',
    ],
    howToApplySteps: [
      {
        step: '01',
        title: 'التحقق من شهادة الحلال الرسمية',
        detail:
          'الحصول على شهادة سارية وموثقة من منصة الاعتماد الحلال والتحقق من تطابق رمز الأصل والشبكة وعنوان العقد الذكي في سجل المرحلة الثالثة.',
      },
      {
        step: '02',
        title: 'استكمال ملف التقديم ذي الـ 13 قسماً',
        detail:
          'تسجيل المؤسسة المتقدمة وحفظ المسودات، والإفصاح عن الفريق والملاك المستفيدين والاختصاصات القضائية والتفاصيل التقنية والأمنية والسوقية وإرفاق المستندات الخاصة.',
      },
      {
        step: '03',
        title: 'الرد على استيضاحات المحاور الخمسة',
        detail:
          'الاستجابة الشفافة لطلبات الاستيضاح الرسمية وتقديم الأدلة المطلوبة واستيفاء إجراءات المعالجة المسجلة من المراجعين.',
      },
      {
        step: '04',
        title: 'قرار لجنة الإدراج',
        detail:
          'بعد اكتمال المحاور الخمسة وإغلاق المخاطر الحرجة، تصوّت لجنة الإدراج وفق قواعد النصاب وتنحي تعارض المصالح المعتمدة.',
      },
    ],
    requirementsList: [
      {
        title: 'إلزامية شهادة منصة الاعتماد الحلال',
        detail:
          'تُقبل حصراً الشهادات السارية والموثقة بشرياً الصادرة عن منصة الاعتماد الحلال الخاصة بنا، وتُرفض الشهادات الخارجية أو الأرقام غير المسجلة.',
      },
      {
        title: 'نطاق الأصول الفورية فقط (Spot-Only)',
        detail:
          'يجب أن تمثل الرموز أصولاً فورية خالصة. يُمنع منعاً باتاً أي استخدام للرافعة المالية أو الهامش أو المشتقات أو الإقراض أو الفوائد.',
      },
      {
        title: 'الشفافية القانونية وملكية المستفيدين',
        detail:
          'يجب الإفصاح الكامل عن الكيان القانوني والملاك المستفيدين والاختصاصات القضائية العاملة والمقيدة وأي نزاعات أو تحقيقات جوهرية.',
      },
      {
        title: 'إفصاحات تقنية وأمنية مدعومة بالأدلة',
        detail:
          'توثيق صلاحيات العقود الذكية وآليات الإصدار والحرق والتجميد وإدارة المفاتيح وحالة التدقيق بصدق دون ادعاء تدقيقات غير مثبتة.',
      },
    ],
    governancePrinciples: [
      {
        title: 'السلطة البشرية والفصل بين المهام',
        detail:
          'يُجري مراجعون متخصصون مستقلون تقييم كل محور من المحاور الخمسة. لا يملك أي نظام آلي أو ذكاء اصطناعي صلاحية اعتماد الإدراج أو تجاوز نقص الأدلة.',
      },
      {
        title: 'تعارض المصالح والتنحي الإلزامي',
        detail:
          'يلتزم المراجعون وأعضاء اللجنة بالإفصاح عن تعارض المصالح، ويتم منع المتعارضين تقنياً من المشاركة في التقييم أو التصويت.',
      },
      {
        title: 'سجل إصدارات وقرارات غير قابل للاستبدال الصامت',
        detail:
          'تُقفل الطلبات بعد التقديم الرسمي ولا تُعدل إلا عبر مسار التعديلات أو الاستيضاحات مع حفظ جميع النسخ والتقييمات والقرارات السابقة.',
      },
    ],
    faqs: [
      {
        q: 'هل الحصول على شهادة الحلال يضمن إدراج المشروع؟',
        a: 'لا. شهادة الحلال شرط أهليّة إلزامي وليست موافقة تلقائية. يجب أن يجتاز المشروع التقييم المستقل عبر المحاور الخمسة وقرار لجنة الإدراج.',
      },
      {
        q: 'هل تقبل المنصة شهادات شرعية من جهات خارجية؟',
        a: 'لا. تعترف المنصة حصراً بالشهادات النشطة والموثقة بشرياً والمسجلة من منصة الاعتماد الحلال الرسمية.',
      },
      {
        q: 'هل يؤدي اعتماد اللجنة إلى تشغيل التداول الحقيقي؟',
        a: 'لا. تعمل المنصة حالياً بالوضع التجريبي DEMO_ONLY فقط. حالة الموافقة تعني استيفاء مسار حوكمة المرحلة الرابعة دون تفعيل أسواق حية أو حفظ أو إيداع.',
      },
      {
        q: 'ما هو دور الذكاء الاصطناعي في العناية الواجبة؟',
        a: 'يساعد Gemini عبر الخادم المراجعين في التلخيص واكتشاف النواقص وصياغة مسودات الأسئلة، وتوسم جميع مخرجاته بأنها غير موثقة واستشارية فقط.',
      },
      {
        q: 'هل تُعرض بيانات الملاك المستفيدين والمستندات الخاصة للعموم؟',
        a: 'لا. تخضع جميع الطلبات وبيانات الملاك وملاحظات المراجعين وسجلات المخاطر والوثائق للعزل المؤسسي وصلاحيات الوصول المقيدة.',
      },
    ],
  },
};
