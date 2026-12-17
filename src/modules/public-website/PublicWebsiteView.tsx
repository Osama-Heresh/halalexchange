import { ArrowRight, Building2, CheckCircle2, HelpCircle, Scale, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { PHASE4_PILLAR_LABELS, PHASE4_PUBLIC_COPY } from '../../shared/i18n/phase4Translations.ts';
import { TRANSLATIONS } from '../../shared/i18n/translations.ts';
import type { ListingPillarDomain, LocaleCode, ModuleBoundaryId } from '../../shared/types/domain.ts';

interface PublicWebsiteViewProps {
  locale: LocaleCode;
  onNavigate: (moduleId: ModuleBoundaryId) => void;
}

type PublicListingTab = 'howToApply' | 'requirements' | 'dueDiligence' | 'governance' | 'faq';

const FIVE_PILLARS: ListingPillarDomain[] = ['SHARIA', 'TECHNICAL', 'LEGAL', 'SECURITY', 'MARKET_RISK'];

export function PublicWebsiteView({ locale, onNavigate }: PublicWebsiteViewProps) {
  const t = TRANSLATIONS[locale];
  const p4 = PHASE4_PUBLIC_COPY[locale];
  const isAr = locale === 'ar';
  const [heroImageError, setHeroImageError] = useState(false);
  const [listingTab, setListingTab] = useState<PublicListingTab>('howToApply');

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-20">
      {/* Institutional Hero Split — Balanced Height & Focal Anchor */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
          <p className="text-xs font-medium text-[#168B74] tracking-wide">
            {t.heroMetaLine}
          </p>
          <h1 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight text-[#102B46] leading-[1.16] [text-wrap:balance]">
            {t.heroTitle}
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-xl">
            {t.heroSubtitle}
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('customer-portal')}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#168B74] hover:bg-[#12735f] rounded-md transition-colors whitespace-nowrap"
            >
              <span>{t.heroPrimaryCta}</span>
              <ArrowRight className="w-4 h-4 rtl:rotate-180" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('certificate-registry')}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#102B46] bg-white border border-slate-300 hover:border-[#102B46] rounded-md transition-colors whitespace-nowrap"
            >
              <span>{t.heroSecondaryCta}</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="h-full min-h-[280px] sm:min-h-[360px] rounded-lg overflow-hidden border border-slate-200 bg-[#102B46]">
            {!heroImageError ? (
              <img
                src="/src/assets/images/halal_exchange_architecture_hero_1797354619219.jpg"
                alt={t.brandName}
                referrerPolicy="no-referrer"
                onError={() => setHeroImageError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-white/90 bg-gradient-to-br from-[#102B46] to-[#168B74]/40">
                <Building2 className="w-10 h-10 mb-3 text-[#22C55E]" />
                <p className="text-sm font-semibold">{t.brandName}</p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 01: Three-Product Ecosystem Boundaries */}
      <section className="space-y-8 border-t border-slate-200 pt-14">
        <div className="max-w-2xl space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#102B46]">
            {t.ecosystemHeading}
          </h2>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            {t.ecosystemLead}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {t.ecosystemProducts.map((product) => (
            <article
              key={product.index}
              className="p-6 rounded-lg border border-slate-200 bg-white flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono-tabular font-semibold text-[#168B74]">{product.index}</span>
                  <span aria-hidden="true">·</span>
                  <span>{product.boundary}</span>
                </div>
                <h3 className="text-lg font-semibold text-[#102B46]">{product.name}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{product.summary}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Section 02: Non-Negotiable Architecture Safeguards */}
      <section className="space-y-8 border-t border-slate-200 pt-14">
        <div className="max-w-2xl space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#102B46]">
            {t.safeguardsHeading}
          </h2>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            {t.safeguardsLead}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {t.safeguards.map((rule) => (
            <div key={rule.index} className="p-6 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div className="text-xs font-mono-tabular font-semibold text-[#168B74]">{rule.index}</div>
              <h3 className="text-base font-semibold text-[#102B46]">{rule.title}</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{rule.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 03: Phase 4 Project Listing Portal, Five-Pillar Methodology & Disclosures */}
      <section className="space-y-8 border-t border-slate-200 pt-14">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="max-w-3xl space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#102B46]">
              {p4.sectionHeading}
            </h2>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">{p4.sectionLead}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onNavigate('project-listing-portal')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#102B46] hover:bg-[#183b5e] rounded-md whitespace-nowrap"
            >
              <span>{isAr ? 'الدخول لبوابة الإدراج' : 'Open Project Listing Portal'}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('certificate-registry')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#102B46] bg-white border border-slate-300 hover:border-[#102B46] rounded-md whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#168B74]" />
              <span>{isAr ? 'فحص شهادة الحلال' : 'Check Halal Certificate'}</span>
            </button>
          </div>
        </div>

        {/* Public Listing Tabs */}
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { key: 'howToApply', label: p4.tabs.howToApply },
              { key: 'requirements', label: p4.tabs.requirements },
              { key: 'dueDiligence', label: p4.tabs.dueDiligence },
              { key: 'governance', label: p4.tabs.governance },
              { key: 'faq', label: p4.tabs.faq },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setListingTab(tab.key)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                listingTab === tab.key ? 'bg-white text-[#102B46] shadow-sm' : 'text-slate-600 hover:text-[#102B46]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {listingTab === 'howToApply' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {p4.howToApplySteps.map((s) => (
              <div key={s.step} className="p-5 rounded-lg border border-slate-200 bg-white space-y-2.5">
                <div className="text-xs font-mono-tabular font-semibold text-[#168B74]">{s.step}</div>
                <h3 className="text-sm font-bold text-[#102B46]">{s.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{s.detail}</p>
              </div>
            ))}
          </div>
        )}

        {listingTab === 'requirements' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {p4.requirementsList.map((item) => (
              <div key={item.title} className="p-5 rounded-lg border border-slate-200 bg-white space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold text-[#102B46]">
                  <CheckCircle2 className="w-4 h-4 text-[#168B74] shrink-0" />
                  <span>{item.title}</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        )}

        {listingTab === 'dueDiligence' && (
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            {FIVE_PILLARS.map((dom) => (
              <div key={dom} className="p-5 rounded-lg border border-slate-200 bg-white space-y-2">
                <div className="text-xs font-mono-tabular font-semibold text-[#168B74]">{dom}</div>
                <h3 className="text-sm font-bold text-[#102B46]">{PHASE4_PILLAR_LABELS[dom][locale]}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {isAr ? PHASE4_PILLAR_LABELS[dom].descAr : PHASE4_PILLAR_LABELS[dom].descEn}
                </p>
              </div>
            ))}
          </div>
        )}

        {listingTab === 'governance' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {p4.governancePrinciples.map((g) => (
              <div key={g.title} className="p-5 rounded-lg border border-slate-200 bg-white space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold text-[#102B46]">
                  <Scale className="w-4 h-4 text-[#168B74] shrink-0" />
                  <span>{g.title}</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{g.detail}</p>
              </div>
            ))}
          </div>
        )}

        {listingTab === 'faq' && (
          <div className="space-y-3">
            {p4.faqs.map((item) => (
              <div key={item.q} className="p-5 rounded-lg border border-slate-200 bg-white space-y-1.5">
                <div className="flex items-start gap-2 text-sm font-bold text-[#102B46]">
                  <HelpCircle className="w-4 h-4 text-[#168B74] shrink-0 mt-0.5" />
                  <span>{item.q}</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed ps-6">{item.a}</p>
              </div>
            ))}
          </div>
        )}

        {/* Mandatory §15 Legal & Non-Guarantee Disclosures */}
        <div className="p-6 rounded-lg border border-slate-200 bg-slate-50 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#102B46]">
            <ShieldAlert className="w-4 h-4 text-[#168B74]" />
            <span>
              {isAr ? 'الإفصاحات التنظيمية الإلزامية وإخلاء المسؤولية' : 'Mandatory Institutional Listing & Governance Disclosures'}
            </span>
          </div>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs text-slate-700">
            {p4.disclosures.map((d, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="font-mono-tabular font-semibold text-[#168B74]">0{idx + 1}.</span>
                <span>{d}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
