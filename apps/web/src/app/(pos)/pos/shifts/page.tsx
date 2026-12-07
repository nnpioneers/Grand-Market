'use client';

import Link from 'next/link';
import { formatINR } from '@grand-market/shared';
import { ArrowLeft, Clock } from 'lucide-react';
import { formatOrderDateTime } from '@/lib/checkout-helpers';
import { useLocale } from '@/lib/i18n-context';
import { usePosSession } from '@/lib/pos-session-context';

export default function PosShiftsPage() {
  const { locale, t } = useLocale();
  const { staff } = usePosSession();
  const posMsg = t.pos;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold text-white sm:text-2xl">{posMsg.shiftsTitle}</h1>
          <span className="rounded-full border border-amber-700/70 bg-amber-950/60 px-2.5 py-0.5 text-xs font-bold text-amber-300">
            {posMsg.phaseNextBadge}
          </span>
        </div>
        <p className="text-xs text-slate-400 sm:text-sm">{posMsg.shiftsSubtitle}</p>
      </div>

      {staff?.activeShift && (
        <section className="space-y-2 rounded-2xl border border-emerald-800/70 bg-emerald-950/30 p-4 text-xs text-slate-200 sm:p-5 sm:text-sm">
          <p className="font-bold text-emerald-300">{posMsg.activeShiftHeading}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <div>
              <p className="text-slate-400">{posMsg.counterLabel}</p>
              <p className="font-semibold text-white">{staff.activeShift.counterName}</p>
            </div>
            <div>
              <p className="text-slate-400">{posMsg.openingCashLabel}</p>
              <p className="font-semibold text-emerald-300 tabular-nums-inr">
                {formatINR(staff.activeShift.openingCash)}
              </p>
            </div>
            <div>
              <p className="text-slate-400">{posMsg.openedAtLabel}</p>
              <p className="font-semibold text-white">
                {formatOrderDateTime(staff.activeShift.openedAt, locale)}
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-slate-800 bg-slate-950 p-6 text-center">
        <Clock className="mx-auto h-11 w-11 text-amber-400" aria-hidden="true" />
        <h2 className="mt-3 text-base font-bold text-white sm:text-lg">
          {posMsg.shiftsUpcomingTitle}
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-300 sm:text-sm">
          {posMsg.shiftsUpcomingBody}
        </p>

        <Link
          href="/pos"
          className="mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white hover:bg-brand-500 sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{posMsg.backToBilling}</span>
        </Link>
      </section>
    </div>
  );
}
