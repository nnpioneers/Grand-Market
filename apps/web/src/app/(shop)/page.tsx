'use client';

import { CheckCircle2, Search } from 'lucide-react';
import { useLocale } from '@/lib/i18n-context';

export default function ShopHomePage() {
  const { t } = useLocale();

  const categoryLabels = [
    t.categories.kitchen,
    t.categories.cleaning,
    t.categories.snacks,
    t.categories.biscuits,
    t.categories.milk,
    t.categories.household,
  ];

  return (
    <div className="space-y-6 sm:space-y-8">
      <section className="rounded-2xl bg-gradient-to-br from-brand-900 via-brand-800 to-brand-700 p-5 text-white shadow-sm sm:p-8">
        <div className="max-w-2xl space-y-3">
          <h1 className="text-2xl font-bold leading-snug tracking-tight sm:text-3xl lg:text-4xl">
            {t.home.heroTitle}
          </h1>
          <p className="text-sm leading-relaxed text-emerald-50/90 sm:text-base">
            {t.home.heroSubtitle}
          </p>
        </div>

        <div className="mt-5 flex max-w-xl items-center gap-2 rounded-xl bg-white px-3.5 py-2.5 text-slate-800 shadow-sm">
          <Search className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            readOnly
            placeholder={t.nav.searchPlaceholder}
            aria-label={t.nav.searchPlaceholder}
            className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900 sm:text-xl">{t.home.shopCategories}</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {categoryLabels.map((label) => (
            <div
              key={label}
              className="flex min-h-[76px] items-center justify-center rounded-xl border border-slate-200 bg-white p-3 text-center text-xs font-semibold text-slate-800 shadow-sm sm:text-sm"
            >
              {label}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-brand-900 sm:text-base">
              {t.home.phaseNoticeTitle}
            </h3>
            <p className="text-xs leading-relaxed text-brand-800 sm:text-sm">
              {t.home.phaseNoticeBody}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
