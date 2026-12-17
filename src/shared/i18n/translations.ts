import type { LocaleCode, ModuleBoundaryId, RoleCode } from '../types/domain.ts';

export interface NavItemTranslation {
  id: ModuleBoundaryId;
  label: string;
}

export interface TranslationDictionary {
  brandName: string;
  navItems: NavItemTranslation[];
  switchLanguageLabel: string;
  demoBannerTitle: string;
  demoBannerBody: string;
  activeRoleLabel: string;
  heroTitle: string;
  heroSubtitle: string;
  heroPrimaryCta: string;
  heroSecondaryCta: string;
  heroMetaLine: string;
  ecosystemHeading: string;
  ecosystemLead: string;
  ecosystemProducts: Array<{
    index: string;
    name: string;
    boundary: string;
    summary: string;
  }>;
  safeguardsHeading: string;
  safeguardsLead: string;
  safeguards: Array<{
    index: string;
    title: string;
    detail: string;
  }>;
  certificatesHeading: string;
  certificatesLead: string;
  searchCertPlaceholder: string;
  certTableHeaders: {
    certNumber: string;
    asset: string;
    standard: string;
    certStatus: string;
    listingStatus: string;
    validUntil: string;
    digest: string;
  };
  spotDemoHeading: string;
  spotDemoLead: string;
  spotOrderTicketTitle: string;
  spotPairLabel: string;
  spotSideBuy: string;
  spotSideSell: string;
  spotOrderTypeLabel: string;
  spotMarketType: string;
  spotLimitType: string;
  spotQuantityLabel: string;
  spotLimitPriceLabel: string;
  spotSubmitDemoBtn: string;
  spotProhibitedNote: string;
  spotOrdersLedgerTitle: string;
  listingsHeading: string;
  listingsLead: string;
  listingsRuleNote: string;
  governanceHeading: string;
  governanceLead: string;
  governanceTabs: {
    rbac: string;
    schema: string;
    api: string;
    roadmap: string;
  };
  advisoryTitle: string;
  advisoryPlaceholder: string;
  advisoryButton: string;
  advisoryDisclaimer: string;
  footerLegal: string;
  footerScope: string;
  accessRestrictedTitle: string;
  accessRestrictedBody: string;
  certRegistryV3: {
    officialRegistryTitle: string;
    officialRegistrySubtitle: string;
    tabPublicRegistry: string;
    tabVerificationQueue: string;
    tabEligibilityChecker: string;
    checkEligibilityBtn: string;
    registerCertBtn: string;
    statsTotal: string;
    statsVerified: string;
    statsPendingQueue: string;
    statsRequiresReview: string;
    statsExpired: string;
    statsSuspended: string;
    statsWithdrawn: string;
    statsUpcomingExpirations: string;
    filterAllStatuses: string;
    filterAllNetworks: string;
    disclaimerBanner: string;
    nonInvestmentNotice: string;
    verificationDisclaimer: string;
    statusLabels: Record<string, string>;
    lifecycleActionLabels: Record<string, string>;
    modalDetailsTitle: string;
    modalRegisterTitle: string;
    modalEligibilityTitle: string;
    modalLifecycleTitle: string;
    geminiAdvisoryTitle: string;
    geminiAdvisoryBtn: string;
    geminiAdvisoryDisclaimer: string;
  };
}

export const TRANSLATIONS: Record<LocaleCode, TranslationDictionary> = {
  en: {
    brandName: 'Halal Exchange',
    navItems: [
      { id: 'public-website', label: 'Overview' },
      { id: 'certificate-registry', label: 'Certificates' },
      { id: 'customer-portal', label: 'Spot Demo' },
      { id: 'project-listing-portal', label: 'Listings' },
      { id: 'admin-console', label: 'Governance' },
    ],
    switchLanguageLabel: 'العربية',
    demoBannerTitle: 'DEMO ENVIRONMENT',
    demoBannerBody:
      'Spot trading features operate strictly in DEMO mode until an approved exchange partner is integrated and regulatory authorization is obtained. No real customer funds or custody exist.',
    activeRoleLabel: 'Workspace Role View',
    heroTitle: 'Institutional Spot Exchange Foundation for Sharia-Certified Digital Assets',
    heroSubtitle:
      'Owned by Heresh Technologies USA LLC (proposed Wyoming LLC). Built on independent certification verification, spot-only execution, PostgreSQL transactional integrity, and human-governed compliance.',
    heroPrimaryCta: 'Explore Spot Demo',
    heroSecondaryCta: 'Verify Certificates',
    heroMetaLine: 'Heresh Technologies USA LLC · Spot Only · Zero Private-Key Custody · Bilingual EN / AR',
    ecosystemHeading: '01. Three-Product Ecosystem Boundaries',
    ecosystemLead:
      'Strategic alignment across three distinct products with strictly separated permissions, credentials, and operational responsibilities.',
    ecosystemProducts: [
      {
        index: '01',
        name: 'Halal Certification Platform',
        boundary: 'Upstream Sharia Issuer',
        summary:
          'Conducts independent Sharia screening and issues cryptographically signed digital asset certificates. Never merges permissions with exchange operations.',
      },
      {
        index: '02',
        name: 'ExchangeMatch',
        boundary: 'Discovery & Education',
        summary:
          'Provides neutral exchange discovery, fee comparison, and investor education on a separate domain with zero access to exchange customer data or orders.',
      },
      {
        index: '03',
        name: 'Halal Exchange',
        boundary: 'Spot Exchange & Governance',
        summary:
          'Customer spot trading (DEMO in Phase 0), five-pillar project listing reviews, compliance controls, and read-only certificate verification.',
      },
    ],
    safeguardsHeading: '02. Non-Negotiable Architecture Safeguards',
    safeguardsLead:
      'Every constraint is enforced across database CHECK rules, server-side API validation, and user interface boundaries.',
    safeguards: [
      {
        index: '01',
        title: 'Certified First, Never Auto-Listed',
        detail:
          'Only assets certified by our Halal Certification Platform may apply. Valid certification is mandatory but requires independent Technical, Legal, Security, Liquidity, and Risk approval.',
      },
      {
        index: '02',
        title: 'Spot-Only Scope',
        detail:
          'Margin, leverage, futures, perpetuals, lending, borrowing, short selling, and interest-bearing products are prohibited at the schema, API, and interface levels.',
      },
      {
        index: '03',
        title: 'Zero Private-Key Custody',
        detail:
          'Halal Exchange never holds private keys or executes withdrawal signing. Segregated custody awaits licensed partner integration in Phase 4.',
      },
      {
        index: '04',
        title: 'Human Governance Over AI',
        detail:
          'Gemini runs strictly via server-side advisory endpoints for summarization and translation. AI never approves Sharia status, listings, KYC, or financial transfers.',
      },
    ],
    certificatesHeading: 'Halal Certificate Registry',
    certificatesLead:
      'Read-only verification mirror of certificates issued by the Halal Certification Platform. Certification confirms Sharia screening only and does not imply exchange listing approval.',
    searchCertPlaceholder: 'Search by certificate ID (e.g. HCP-2026-ETH-0014) or asset symbol...',
    certTableHeaders: {
      certNumber: 'Certificate ID',
      asset: 'Digital Asset',
      standard: 'Sharia Standard',
      certStatus: 'Certificate Status',
      listingStatus: 'Exchange Status',
      validUntil: 'Valid Until',
      digest: 'SHA-256 Digest',
    },
    spotDemoHeading: 'Spot Trading Workspace (DEMO)',
    spotDemoLead:
      'Simulated spot-only order entry backed by the Phase 0 API boundary. All orders are tagged DEMO_ONLY and never settle live customer funds.',
    spotOrderTicketTitle: 'Demo Spot Order Ticket',
    spotPairLabel: 'Certified Spot Pair',
    spotSideBuy: 'Spot Buy (DEMO)',
    spotSideSell: 'Spot Sell (DEMO)',
    spotOrderTypeLabel: 'Order Type',
    spotMarketType: 'Market',
    spotLimitType: 'Limit',
    spotQuantityLabel: 'Quantity',
    spotLimitPriceLabel: 'Limit Price (USDC)',
    spotSubmitDemoBtn: 'Submit DEMO Spot Order',
    spotProhibitedNote: 'Spot only · No leverage · No margin · No short selling · No interest',
    spotOrdersLedgerTitle: 'Recent DEMO Spot Orders (Session)',
    listingsHeading: 'Project Listing Portal — 5-Pillar Gate',
    listingsLead:
      'Projects holding an active certificate from our Halal Certification Platform must pass five independent human reviews prior to spot listing.',
    listingsRuleNote:
      'Mandatory Pre-Condition: Verified Certificate ID · Independent Pillars: Technical · Legal · Security · Liquidity · Risk',
    governanceHeading: 'Phase 0 Architecture, RBAC & Compliance Blueprint',
    governanceLead:
      'Authoritative PostgreSQL schema contracts, 8-role least-privilege matrix, API v1 endpoints, and phased implementation roadmap.',
    governanceTabs: {
      rbac: 'RBAC Role Matrix',
      schema: 'PostgreSQL Schema',
      api: 'API v1 Specification',
      roadmap: 'Phase Roadmap',
    },
    advisoryTitle: 'Server-Side Gemini Governance Brief (Advisory Only)',
    advisoryPlaceholder: 'Enter a governance, listing, or compliance topic to summarize...',
    advisoryButton: 'Generate Non-Authoritative Brief',
    advisoryDisclaimer:
      'Human-in-the-loop rule: AI output is strictly advisory and cannot approve Sharia compliance, listings, KYC, or financial actions.',
    footerLegal: 'Heresh Technologies USA LLC (Proposed Wyoming LLC) · Phase 0 Architecture Foundation',
    footerScope: 'Spot Only · Non-Custodial · DEMO Mode Active',
    accessRestrictedTitle: 'Least-Privilege Boundary Active',
    accessRestrictedBody:
      'The currently selected role does not have permission to view this internal module. Switch the workspace role preview above to inspect governance views.',
    certRegistryV3: {
      officialRegistryTitle: 'Official Halal Certificate Registry',
      officialRegistrySubtitle:
        'Authoritative registry of Sharia-certified digital assets. Halal Exchange only recognizes certificates issued by the Heresh Technologies Halal Certification Platform for exchange admission consideration.',
      tabPublicRegistry: 'Public Certificate Registry',
      tabVerificationQueue: 'Verification & Review Queue',
      tabEligibilityChecker: 'Listing Eligibility Checker',
      checkEligibilityBtn: 'Verify Listing Eligibility',
      registerCertBtn: 'Register Certificate',
      statsTotal: 'Total Certificates',
      statsVerified: 'Active & Verified',
      statsPendingQueue: 'Pending Human Verification',
      statsRequiresReview: 'Requires Periodic Review',
      statsExpired: 'Expired Certificates',
      statsSuspended: 'Suspended',
      statsWithdrawn: 'Withdrawn / Revoked',
      statsUpcomingExpirations: 'Expiring in 30 Days',
      filterAllStatuses: 'All Statuses',
      filterAllNetworks: 'All Networks',
      disclaimerBanner:
        'The registry verifies Sharia compliance certificates issued exclusively by the Halal Certification Platform. Certification confirms compliance with Sharia methodology but does not guarantee exchange listing or constitute financial advice.',
      nonInvestmentNotice:
        'Non-Investment Disclaimer: A Sharia certificate is not an investment recommendation, endorsement, or offer of securities. Digital assets are speculative and subject to high volatility.',
      verificationDisclaimer:
        'Human Verification Procedure: SHA-256 digests verify uploaded document file integrity only and are NOT proof of issuer authenticity. Independent human verification by an authorized Sharia Governance Reviewer is strictly mandatory.',
      statusLabels: {
        PENDING_VERIFICATION: 'Pending Verification',
        VERIFIED: 'Verified & Active',
        REQUIRES_REVIEW: 'Requires Review',
        EXPIRED: 'Expired',
        SUSPENDED: 'Suspended',
        WITHDRAWN: 'Withdrawn / Revoked',
        REJECTED: 'Rejected',
      },
      lifecycleActionLabels: {
        VERIFY: 'Verify Certificate',
        REQUEST_REVIEW: 'Request Periodic Review',
        SUSPEND: 'Suspend Certificate',
        WITHDRAW: 'Withdraw / Revoke',
        REJECT: 'Reject Certificate',
        RENEW: 'Renew Certificate',
      },
      modalDetailsTitle: 'Certificate Identification & Sharia Scope',
      modalRegisterTitle: 'Register Certificate in Official Registry',
      modalEligibilityTitle: 'Halal Exchange Listing Eligibility Gatekeeper',
      modalLifecycleTitle: 'Certificate Lifecycle State Transition',
      geminiAdvisoryTitle: 'Gemini Document & Consistency Advisory',
      geminiAdvisoryBtn: 'Run Advisory Analysis',
      geminiAdvisoryDisclaimer:
        'NON-AUTHORITATIVE ADVISORY ONLY: AI assists with document consistency checks and metadata review. AI can never issue Sharia rulings, verify authenticity, or approve certificates.',
    },
  },
  ar: {
    brandName: 'حلال إكسشينج',
    navItems: [
      { id: 'public-website', label: 'نظرة عامة' },
      { id: 'certificate-registry', label: 'سجل الشهادات' },
      { id: 'customer-portal', label: 'تداول تجريبي' },
      { id: 'project-listing-portal', label: 'إدراج المشاريع' },
      { id: 'admin-console', label: 'الحوكمة' },
    ],
    switchLanguageLabel: 'English',
    demoBannerTitle: 'بيئة تجريبية (DEMO)',
    demoBannerBody:
      'تعمل وظائف التداول الفوري حصراً في الوضع التجريبي حتى يتم ربط شريك بنية تحتية مرخص والحصول على الموافقات التنظيمية. لا توجد أموال حقيقية أو حفظ مفاتيح خاصة.',
    activeRoleLabel: 'معاينة صلاحية الدور',
    heroTitle: 'الأساس المؤسسي لمنصة التداول الفوري للأصول الرقمية المعتمدة شرعياً',
    heroSubtitle:
      'مملوكة لشركة Heresh Technologies USA LLC (شركة ذات مسؤولية محدودة مقترحة في وايومنغ). مبنية على التحقق المستقل للشهادات، والتداول الفوري فقط، وسجل PostgreSQL، وحوكمة امتثال بشرية.',
    heroPrimaryCta: 'استعراض التداول التجريبي',
    heroSecondaryCta: 'التحقق من الشهادات',
    heroMetaLine: 'Heresh Technologies USA LLC · تداول فوري فقط · دون حفظ مفاتيح خاصة · ثنائي اللغة عربي / إنجليزي',
    ecosystemHeading: '01. حدود منظومة المنتجات الثلاثة',
    ecosystemLead:
      'ترابط استراتيجي بين ثلاثة منتجات مستقلة مع فصل تام في الصلاحيات وبيانات الاعتماد والمسؤوليات التشغيلية.',
    ecosystemProducts: [
      {
        index: '01',
        name: 'منصة الاعتماد الحلال',
        boundary: 'جهة الإصدار الشرعي المستقلة',
        summary:
          'تجري الفحص الشرعي المستقل وتصدر شهادات رقمية موثقة تشفيرياً. لا تتداخل صلاحياتها مع عمليات التداول.',
      },
      {
        index: '02',
        name: 'إكستشينج ماتش (ExchangeMatch)',
        boundary: 'الاستكشاف والمقارنة والتوعية',
        summary:
          'توفر مقارنة محايدة للمنصات وتوعية للمستثمرين على نطاق مستقل دون أي وصول لبيانات العملاء أو الأوامر.',
      },
      {
        index: '03',
        name: 'حلال إكسشينج (Halal Exchange)',
        boundary: 'منصة التداول الفوري والحوكمة',
        summary:
          'تجربة التداول الفوري التجريبي للعملاء، وبوابة تقييم الإدراج عبر خمسة محاور، وضوابط الامتثال، وسجل التحقق من الشهادات.',
      },
    ],
    safeguardsHeading: '02. الضوابط المعمارية غير القابلة للتفاوض',
    safeguardsLead:
      'يتم فرض كل ضابط على مستوى قيود قاعدة البيانات، والتحقق في واجهات الخادم، وحدود واجهة المستخدم.',
    safeguards: [
      {
        index: '01',
        title: 'الشهادة شرط إلزامي ولا تعني الإدراج التلقائي',
        detail:
          'تُقبل فقط الأصول الحاصلة على شهادة سارية من منصة الاعتماد الحلال، ويخضع كل إدراج لتقييم مستقل تقني وقانوني وأمني وللسيولة والمخاطر.',
      },
      {
        index: '02',
        title: 'نطاق تداول فوري فقط (Spot-Only)',
        detail:
          'يُحظر التداول بالهامش والرافعة المالية والعقود الآجلة والدائمة والإقراض والاقتراض والبيع على المكشوف والفوائد الربوية على جميع المستويات.',
      },
      {
        index: '03',
        title: 'انعدام حفظ المفاتيح الخاصة',
        detail:
          'لا تقوم المنصة بإنشاء أو تخزين المفاتيح الخاصة أو توقيع عمليات السحب. يتم الحفظ المفصول عبر شريك مرخص في المرحلة الرابعة.',
      },
      {
        index: '04',
        title: 'القرارات الحاسمة بيد البشر لا الذكاء الاصطناعي',
        detail:
          'يعمل Gemini عبر الخادم للتلخيص والترجمة الاستشارية فقط، ويُمنع منعاً باتاً من اتخاذ أي قرار شرعي أو إدراجي أو متعلق بالتحقق من الهوية.',
      },
    ],
    certificatesHeading: 'سجل الشهادات الشرعية',
    certificatesLead:
      'مرآة تحقق للقراءة فقط للشهادات الصادرة عن منصة الاعتماد الحلال. وجود الشهادة يؤكد الفحص الشرعي ولا يضمن القبول في التداول.',
    searchCertPlaceholder: 'ابحث برقم الشهادة (مثل HCP-2026-ETH-0014) أو رمز الأصل...',
    certTableHeaders: {
      certNumber: 'رقم الشهادة',
      asset: 'الأصل الرقمي',
      standard: 'المعيار الشرعي',
      certStatus: 'حالة الشهادة',
      listingStatus: 'حالة الإدراج',
      validUntil: 'صالحة حتى',
      digest: 'البصمة التشفيرية',
    },
    spotDemoHeading: 'مساحة التداول الفوري (تجريبي DEMO)',
    spotDemoLead:
      'محاكاة لإدخال أوامر التداول الفوري عبر واجهة المرحلة 0. جميع الأوامر موسومة بالوضع التجريبي ولا تمثل أموالاً حقيقية.',
    spotOrderTicketTitle: 'تذكرة أمر التداول الفوري التجريبي',
    spotPairLabel: 'زوج التداول الفوري المعتمد',
    spotSideBuy: 'شراء فوري (تجريبي)',
    spotSideSell: 'بيع فوري (تجريبي)',
    spotOrderTypeLabel: 'نوع الأمر',
    spotMarketType: 'سعر السوق',
    spotLimitType: 'سعر محدد',
    spotQuantityLabel: 'الكمية',
    spotLimitPriceLabel: 'السعر المحدد (USDC)',
    spotSubmitDemoBtn: 'إرسال أمر فوري تجريبي',
    spotProhibitedNote: 'فوري فقط · دون رافعة مالية · دون هامش · دون بيع على المكشوف · دون فوائد',
    spotOrdersLedgerTitle: 'سجل الأوامر التجريبية (الجلسة الحالية)',
    listingsHeading: 'بوابة إدراج المشاريع — بوابة المحاور الخمسة',
    listingsLead:
      'يجب أن تجتاز المشاريع الحاصلة على شهادة سارية من منصة الاعتماد الحلال خمسة تقييمات بشرية مستقلة قبل إدراجها للتداول الفوري.',
    listingsRuleNote:
      'الشرط المسبق الإلزامي: رقم شهادة موثق · المحاور المستقلة: التقني · القانوني · الأمني · السيولة · المخاطر',
    governanceHeading: 'المخطط المعماري للمرحلة 0 ومصفوفة الصلاحيات والامتثال',
    governanceLead:
      'عقود قاعدة بيانات PostgreSQL المعتمدة، ومصفوفة الأدوار الثمانية وفق الحد الأدنى من الصلاحيات، ومواصفات واجهات البرمجة، وخارطة التنفيذ.',
    governanceTabs: {
      rbac: 'مصفوفة الأدوار (RBAC)',
      schema: 'مخطط PostgreSQL',
      api: 'مواصفات API v1',
      roadmap: 'خارطة المراحل',
    },
    advisoryTitle: 'موجز الحوكمة الاستشاري عبر Gemini (خادم آمن)',
    advisoryPlaceholder: 'أدخل موضوعاً في الحوكمة أو الإدراج أو الامتثال لتلخيصه...',
    advisoryButton: 'إنشاء موجز استشاري غير ملزم',
    advisoryDisclaimer:
      'ضابط الإشراف البشري: مخرجات الذكاء الاصطناعي استشارية بحتة ولا تملك صلاحية اعتماد شرعي أو إدراج أو تحقق من الهوية.',
    footerLegal: 'Heresh Technologies USA LLC (شركة ذات مسؤولية محدودة مقترحة في وايومنغ) · أساس المرحلة 0',
    footerScope: 'تداول فوري فقط · دون حفظ مفاتيح · الوضع التجريبي مفعّل',
    accessRestrictedTitle: 'تطبيق حد الصلاحيات الدنيا',
    accessRestrictedBody:
      'الدور المحدد حالياً لا يملك صلاحية الوصول إلى هذه الوحدة الداخلية. يمكنك تبديل الدور من شريط المعاينة أعلاه لاستعراض وحدات الحوكمة.',
    certRegistryV3: {
      officialRegistryTitle: 'السجل الرسمي لشهادات الاعتماد الحلال',
      officialRegistrySubtitle:
        'السجل المعتمد للأصول الرقمية الموثقة شرعياً. تقبل حلال إكسشينج حصرياً الشهادات الصادرة عن منصة الاعتماد الحلال التابعة لـ Heresh Technologies للنظر في طلبات الإدراج.',
      tabPublicRegistry: 'سجل الشهادات العام',
      tabVerificationQueue: 'طابور التحقق والمراجعة البشرية',
      tabEligibilityChecker: 'بوابة فحص أهلية الإدراج',
      checkEligibilityBtn: 'فحص أهلية الإدراج في المنصة',
      registerCertBtn: 'تسجيل شهادة جديدة',
      statsTotal: 'إجمالي الشهادات',
      statsVerified: 'شهادات معتمدة ونشطة',
      statsPendingQueue: 'تنتظر التحقق البشري',
      statsRequiresReview: 'تتطلب مراجعة دورية',
      statsExpired: 'شهادات منتهية الصلاحية',
      statsSuspended: 'شهادات موقوفة',
      statsWithdrawn: 'شهادات مسحوبة / ملغاة',
      statsUpcomingExpirations: 'تنتهي خلال 30 يوماً',
      filterAllStatuses: 'جميع الحالات',
      filterAllNetworks: 'جميع الشبكات',
      disclaimerBanner:
        'يتحقق السجل من شهادات المطابقة الشرعية الصادرة حصراً عن منصة الاعتماد الحلال. يثبت الاعتماد المطابقة الشرعية فقط ولا يعد توصية مالية أو ضماناً للإدراج التجاري.',
      nonInvestmentNotice:
        'إخلاء مسؤولية غير استثماري: لا تمثل شهادة المطابقة الشرعية توصية استثمارية أو مشورة مالية أو عرضاً لأوراق مالية. الأصول الرقمية تتسم بمخاطر وتقلبات عالية.',
      verificationDisclaimer:
        'إجراء التحقق البشري: تؤكد بصمة SHA-256 سلامة ملف الوثيقة فقط ولا تثبت أصالة جهة الإصدار. الفحص البشري المستقل من قبل مراجع الحوكمة الشرعية شرط إلزامي صارم.',
      statusLabels: {
        PENDING_VERIFICATION: 'قيد التحقق البشري',
        VERIFIED: 'معتمدة ونشطة',
        REQUIRES_REVIEW: 'تتطلب مراجعة',
        EXPIRED: 'منتهية الصلاحية',
        SUSPENDED: 'موقوفة مؤقتاً',
        WITHDRAWN: 'مسحوبة / ملغاة',
        REJECTED: 'مرفوضة',
      },
      lifecycleActionLabels: {
        VERIFY: 'اعتماد وتوثيق الشهادة',
        REQUEST_REVIEW: 'طلب مراجعة دورية',
        SUSPEND: 'إيقاف مؤقت للشهادة',
        WITHDRAW: 'سحب / إلغاء الشهادة',
        REJECT: 'رفض الشهادة',
        RENEW: 'تجديد الشهادة',
      },
      modalDetailsTitle: 'بيانات الشهادة والنطاق الشرعي',
      modalRegisterTitle: 'تسجيل شهادة في السجل الرسمي',
      modalEligibilityTitle: 'بوابة التحقق من أهلية الإدراج في حلال إكسشينج',
      modalLifecycleTitle: 'إجراء تحول في دورة حياة الشهادة',
      geminiAdvisoryTitle: 'الموجز الاستشاري عبر Gemini لتدقيق الوثيقة والمطابقة',
      geminiAdvisoryBtn: 'تشغيل التحليل الاستشاري',
      geminiAdvisoryDisclaimer:
        'تحليل استشاري غير ملزم: يساعد الذكاء الاصطناعي في مطابقة البيانات النصية والتنبيه للملاحظات. لا يملك أي سلطة لإصدار أحكام شرعية أو اعتماد الشهادات.',
    },
  },
};

export const ROLE_LABELS: Record<RoleCode, { en: string; ar: string }> = {
  PLATFORM_OWNER: { en: 'Platform Owner', ar: 'مالك المنصة' },
  SUPER_ADMINISTRATOR: { en: 'Super Administrator', ar: 'مدير النظام الأعلى' },
  LISTING_ADMIN: { en: 'Listing Administrator', ar: 'مدير بوابة الإدراج' },
  COMPLIANCE_OFFICER: { en: 'Compliance Officer', ar: 'مسؤول الامتثال' },
  SHARIA_GOVERNANCE_REVIEWER: { en: 'Sharia Governance Reviewer', ar: 'مراجع الحوكمة الشرعية' },
  LISTING_COMMITTEE_MEMBER: { en: 'Listing Committee Member', ar: 'عضو لجنة الإدراج' },
  LISTING_ANALYST: { en: 'Listing Analyst', ar: 'محلل الإدراج' },
  SHARIA_REVIEWER: { en: 'Sharia Pillar Reviewer', ar: 'مراجع المحور الشرعي' },
  TECHNICAL_REVIEWER: { en: 'Technical Pillar Reviewer', ar: 'مراجع المحور التقني' },
  LEGAL_REVIEWER: { en: 'Legal & Regulatory Reviewer', ar: 'مراجع المحور القانوني' },
  SECURITY_REVIEWER: { en: 'Security Pillar Reviewer', ar: 'مراجع المحور الأمني' },
  MARKET_RISK_REVIEWER: { en: 'Market Risk Reviewer', ar: 'مراجع محور مخاطر السوق' },
  CUSTOMER_SUPPORT: { en: 'Customer Support', ar: 'دعم العملاء' },
  PROJECT_APPLICANT: { en: 'Project Applicant', ar: 'مقدم طلب مشروع' },
  INDIVIDUAL_CUSTOMER: { en: 'Individual Customer', ar: 'عميل فرد' },
};
