'use client';

import { useState } from 'react';
import Link from 'next/link';
import { formatINR, type AppLocale, type PosReceiptDto } from '@grand-market/shared';
import { ArrowLeft, CheckCircle2, History, Printer, RefreshCw } from 'lucide-react';
import { formatOrderDateTime } from '@/lib/checkout-helpers';
import {
  formatPosPaymentMethodLabel,
  formatPosPaymentStatusLabel,
  type PosMessages,
} from '@/lib/pos-helpers';
import type { PublicAuthFetchFn } from '@/lib/storefront-helpers';

export interface PosReceiptViewProps {
  receipt: PosReceiptDto;
  locale: AppLocale;
  posMsg: PosMessages;
  authFetch: PublicAuthFetchFn;
}

export function PosReceiptView({ receipt, locale, posMsg, authFetch }: PosReceiptViewProps) {
  const [paperWidth, setPaperWidth] = useState<'80mm' | '58mm'>('80mm');
  const [reprinting, setReprinting] = useState(false);
  const [reprintLogged, setReprintLogged] = useState(false);
  const [reprintError, setReprintError] = useState<string | null>(null);

  const { sale, store } = receipt;

  const handlePrint = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const handleLogAndReprint = async () => {
    setReprinting(true);
    setReprintError(null);
    setReprintLogged(false);
    try {
      const { body } = await authFetch<{ receipt: PosReceiptDto }>(
        `/pos/bills/${sale.id}/reprint`,
        { method: 'POST' },
      );
      if (!body.success) {
        setReprintError(body.error?.message ?? posMsg.receiptLoadError);
        return;
      }
      setReprintLogged(true);
      setReprinting(false);
      setTimeout(() => {
        handlePrint();
      }, 40);
    } catch {
      setReprintError(posMsg.networkError);
    } finally {
      setReprinting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Screen-only Print Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-4 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/pos"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{posMsg.backToBilling}</span>
          </Link>

          <Link
            href="/pos/history"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <History className="h-4 w-4" aria-hidden="true" />
            <span>{posMsg.navHistory}</span>
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setPaperWidth('80mm')}
              className={`rounded-lg px-2.5 py-1.5 ${
                paperWidth === '80mm' ? 'bg-brand-600 text-white' : 'text-slate-300'
              }`}
            >
              {posMsg.thermal80mm}
            </button>
            <button
              type="button"
              onClick={() => setPaperWidth('58mm')}
              className={`rounded-lg px-2.5 py-1.5 ${
                paperWidth === '58mm' ? 'bg-brand-600 text-white' : 'text-slate-300'
              }`}
            >
              {posMsg.thermal58mm}
            </button>
          </div>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white hover:bg-brand-500"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>{posMsg.receiptPrintButton}</span>
          </button>

          <button
            type="button"
            disabled={reprinting}
            onClick={() => void handleLogAndReprint()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{reprinting ? posMsg.reprintingReceipt : posMsg.receiptReprintButton}</span>
          </button>
        </div>
      </div>

      {reprintLogged && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-800 bg-emerald-950/50 px-4 py-2.5 text-xs font-semibold text-emerald-200 print:hidden"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{posMsg.reprintLoggedNotice}</span>
        </div>
      )}

      {reprintError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-800 bg-rose-950/60 px-4 py-2.5 text-xs text-rose-200 print:hidden"
        >
          {reprintError}
        </div>
      )}

      {/* Printable Thermal Receipt Sheet */}
      <article
        data-paper={paperWidth}
        aria-label={posMsg.receiptTitle}
        className={`pos-receipt-sheet box-border mx-auto overflow-hidden rounded-2xl border border-slate-200 bg-white font-mono leading-snug text-slate-900 shadow-lg ${
          paperWidth === '58mm' ? 'p-3 text-[11px]' : 'p-4 text-[12px]'
        }`}
      >
        <div className="border-b border-dashed border-slate-400 pb-2 text-center">
          <h1 className="text-base font-extrabold uppercase tracking-tight">
            {locale === 'ta' ? store.storeNameTa : store.storeNameEn}
          </h1>
          <p className="text-[11px] font-semibold text-slate-700">
            {locale === 'ta' ? store.storeNameEn : store.storeNameTa}
          </p>
          {store.address && <p className="mt-1 text-[11px]">{store.address}</p>}
          {store.phone && <p className="text-[11px]">Ph: {store.phone}</p>}
          {store.gstin && <p className="text-[11px] font-bold">GSTIN: {store.gstin}</p>}
          {store.receiptHeader && (
            <p className="mt-1 border-t border-dotted border-slate-300 pt-1 text-[11px] italic">
              {store.receiptHeader}
            </p>
          )}
        </div>

        <dl className="space-y-0.5 border-b border-dashed border-slate-400 py-2 text-[11px]">
          <div className="flex justify-between gap-2">
            <dt>{posMsg.receiptInvoiceLabel}:</dt>
            <dd className="font-bold">{sale.invoiceNumber}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>{posMsg.receiptDateLabel}:</dt>
            <dd>{formatOrderDateTime(sale.createdAt, locale)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>{posMsg.receiptCashierLabel}:</dt>
            <dd>{sale.cashierName ?? '—'}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>{posMsg.receiptCounterLabel}:</dt>
            <dd>{sale.counterName ?? posMsg.unassignedCounter}</dd>
          </div>
        </dl>

        {/* Line Items */}
        {paperWidth === '58mm' ? (
          <div className="space-y-1.5 border-b border-dashed border-slate-400 py-2 text-[10px]">
            <div className="flex justify-between border-b border-slate-300 pb-1 font-bold">
              <span>{posMsg.receiptItemHeader}</span>
              <span>{posMsg.receiptTotalHeader}</span>
            </div>
            {sale.items.map((item) => (
              <div
                key={item.id}
                className="border-b border-dotted border-slate-200 pb-1 last:border-b-0"
              >
                <div className="break-words font-semibold">{item.nameSnapshot}</div>
                <div className="mt-0.5 flex items-center justify-between gap-2 text-slate-700">
                  <span className="tabular-nums-inr">
                    {item.quantity} {item.unitSnapshot} x {formatINR(item.unitPrice)}
                  </span>
                  <span className="shrink-0 font-bold text-slate-900 tabular-nums-inr">
                    {formatINR(item.lineTotal)}
                  </span>
                </div>
                <div className="text-[9px] text-slate-500">
                  GST {item.gstRatePercent}% ({item.isTaxInclusive ? 'Incl' : 'Excl'})
                </div>
              </div>
            ))}
          </div>
        ) : (
          <table className="w-full table-fixed border-b border-dashed border-slate-400 py-2 text-[11px]">
            <thead>
              <tr className="border-b border-slate-300 text-left">
                <th className="w-[40%] py-1 font-bold">{posMsg.receiptItemHeader}</th>
                <th className="w-[22%] py-1 text-right font-bold">{posMsg.receiptQtyHeader}</th>
                <th className="w-[18%] py-1 text-right font-bold">{posMsg.receiptPriceHeader}</th>
                <th className="w-[20%] py-1 text-right font-bold">{posMsg.receiptTotalHeader}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dotted divide-slate-200">
              {sale.items.map((item) => (
                <tr key={item.id}>
                  <td className="py-1 pr-1 align-top break-words">
                    <div className="font-semibold">{item.nameSnapshot}</div>
                    <div className="text-[10px] text-slate-600">
                      GST {item.gstRatePercent}% ({item.isTaxInclusive ? 'Incl' : 'Excl'})
                    </div>
                  </td>
                  <td className="py-1 text-right align-top tabular-nums-inr">
                    {item.quantity} {item.unitSnapshot}
                  </td>
                  <td className="py-1 text-right align-top tabular-nums-inr">
                    {formatINR(item.unitPrice)}
                  </td>
                  <td className="py-1 text-right align-top font-bold tabular-nums-inr">
                    {formatINR(item.lineTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* Totals & GST Breakdown */}
        <dl className="space-y-1 border-b border-dashed border-slate-400 py-2 text-[11px]">
          <div className="flex justify-between">
            <dt>{posMsg.subtotalLabel}</dt>
            <dd className="tabular-nums-inr">{formatINR(sale.subtotal)}</dd>
          </div>
          {Number(sale.discountAmount) > 0 && (
            <div className="flex justify-between font-semibold">
              <dt>{posMsg.discountsTotalLabel}</dt>
              <dd className="tabular-nums-inr">-{formatINR(sale.discountAmount)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt>{posMsg.cgstLabel}</dt>
            <dd className="tabular-nums-inr">{formatINR(sale.cgstAmount)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>{posMsg.sgstLabel}</dt>
            <dd className="tabular-nums-inr">{formatINR(sale.sgstAmount)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>{posMsg.gstTotalLabel}</dt>
            <dd className="tabular-nums-inr">{formatINR(sale.taxAmount)}</dd>
          </div>
          <div className="flex justify-between border-t border-slate-400 pt-1 text-sm font-extrabold">
            <dt>{posMsg.netPayableLabel}</dt>
            <dd className="tabular-nums-inr">{formatINR(sale.totalAmount)}</dd>
          </div>
        </dl>

        {/* Payment Summary */}
        <dl className="space-y-0.5 border-b border-dashed border-slate-400 py-2 text-[11px]">
          <div className="flex justify-between">
            <dt>{posMsg.colPayment}</dt>
            <dd className="font-bold">{formatPosPaymentMethodLabel(sale.paymentMethod, posMsg)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>{posMsg.receiptPaymentStatusLabel}</dt>
            <dd className="font-bold">{formatPosPaymentStatusLabel(sale.paymentStatus, posMsg)}</dd>
          </div>
          {sale.paymentMethod === 'CASH' && sale.cashReceived && (
            <>
              <div className="flex justify-between">
                <dt>{posMsg.receiptCashTenderedLabel}</dt>
                <dd className="tabular-nums-inr">{formatINR(sale.cashReceived)}</dd>
              </div>
              <div className="flex justify-between font-bold">
                <dt>{posMsg.receiptChangeGivenLabel}</dt>
                <dd className="tabular-nums-inr">{formatINR(sale.changeGiven ?? '0.00')}</dd>
              </div>
            </>
          )}
        </dl>

        {/* Footer */}
        <div className="pt-2 text-center text-[11px] text-slate-700">
          {store.receiptFooter && <p className="font-semibold">{store.receiptFooter}</p>}
          <p className="mt-1 text-[10px] text-slate-500">{sale.invoiceNumber}</p>
        </div>
      </article>
    </div>
  );
}
