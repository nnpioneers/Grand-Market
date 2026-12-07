'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  formatINR,
  type AppLocale,
  type PosPaymentMethod,
  type PosReturnDto,
} from '@grand-market/shared';
import { ArrowLeft, Printer, RotateCcw } from 'lucide-react';
import { formatOrderDateTime } from '@/lib/checkout-helpers';
import {
  formatPosPaymentMethodLabel,
  formatPosRefundStatusLabel,
  formatPosReturnDispositionLabel,
  type PosMessages,
} from '@/lib/pos-helpers';

export interface PosReturnReceiptViewProps {
  posReturn: PosReturnDto;
  locale: AppLocale;
  posMsg: PosMessages;
}

export function PosReturnReceiptView({ posReturn, locale, posMsg }: PosReturnReceiptViewProps) {
  const [paperWidth, setPaperWidth] = useState<'80mm' | '58mm'>('80mm');
  const store = posReturn.store;

  const handlePrint = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  return (
    <div className="space-y-5">
      {/* Screen Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-4 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/pos/returns"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>{posMsg.navReturns}</span>
          </Link>

          <Link
            href="/pos"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{posMsg.backToBilling}</span>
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
            <span>{posMsg.returnReceiptPrintButton}</span>
          </button>
        </div>
      </div>

      {/* Printable Thermal Return Receipt */}
      <article
        data-paper={paperWidth}
        aria-label={posMsg.returnReceiptTitle}
        className={`pos-receipt-sheet box-border mx-auto overflow-hidden rounded-2xl border border-slate-200 bg-white font-mono leading-snug text-slate-900 shadow-lg ${
          paperWidth === '58mm' ? 'p-3 text-[11px]' : 'p-4 text-[12px]'
        }`}
      >
        <div className="border-b border-dashed border-slate-400 pb-2 text-center">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
            {posMsg.returnReceiptTitle}
          </p>
          {store && (
            <>
              <h1 className="mt-0.5 text-base font-extrabold uppercase tracking-tight">
                {locale === 'ta' ? store.storeNameTa : store.storeNameEn}
              </h1>
              <p className="text-[11px] font-semibold text-slate-700">
                {locale === 'ta' ? store.storeNameEn : store.storeNameTa}
              </p>
              {store.address && <p className="mt-1 text-[11px]">{store.address}</p>}
              {store.phone && <p className="text-[11px]">Ph: {store.phone}</p>}
              {store.gstin && <p className="text-[11px] font-bold">GSTIN: {store.gstin}</p>}
            </>
          )}
        </div>

        <dl className="space-y-0.5 border-b border-dashed border-slate-400 py-2 text-[11px]">
          <div className="flex justify-between gap-2">
            <dt>{posMsg.returnReceiptReturnLabel}:</dt>
            <dd className="font-bold">{posReturn.returnNumber}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>{posMsg.returnReceiptOrigInvoiceLabel}:</dt>
            <dd className="font-bold">{posReturn.invoiceNumber}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>{posMsg.receiptDateLabel}:</dt>
            <dd>{formatOrderDateTime(posReturn.createdAt, locale)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>{posMsg.receiptCashierLabel}:</dt>
            <dd>{posReturn.processedByName ?? '—'}</dd>
          </div>
          <div className="pt-1">
            <dt className="font-semibold">{posMsg.returnReasonLabel}:</dt>
            <dd className="text-slate-700">{posReturn.reason}</dd>
          </div>
        </dl>

        {/* Returned Items */}
        {paperWidth === '58mm' ? (
          <div className="space-y-1.5 border-b border-dashed border-slate-400 py-2 text-[10px]">
            <div className="flex justify-between border-b border-slate-300 pb-1 font-bold">
              <span>{posMsg.receiptItemHeader}</span>
              <span>{posMsg.receiptTotalHeader}</span>
            </div>
            {posReturn.items.map((item) => (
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
                    {formatINR(item.lineRefundTotal)}
                  </span>
                </div>
                <div className="text-[9px] text-slate-600">
                  {formatPosReturnDispositionLabel(item.disposition, posMsg)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <table className="w-full table-fixed border-b border-dashed border-slate-400 py-2 text-[11px]">
            <thead>
              <tr className="border-b border-slate-300 text-left">
                <th className="w-[42%] py-1 font-bold">{posMsg.receiptItemHeader}</th>
                <th className="w-[22%] py-1 text-right font-bold">{posMsg.receiptQtyHeader}</th>
                <th className="w-[16%] py-1 text-right font-bold">{posMsg.receiptPriceHeader}</th>
                <th className="w-[20%] py-1 text-right font-bold">{posMsg.receiptTotalHeader}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dotted divide-slate-200">
              {posReturn.items.map((item) => (
                <tr key={item.id}>
                  <td className="py-1 pr-1 align-top break-words">
                    <div className="font-semibold">{item.nameSnapshot}</div>
                    <div className="text-[10px] text-slate-600">
                      {formatPosReturnDispositionLabel(item.disposition, posMsg)}
                    </div>
                  </td>
                  <td className="py-1 text-right align-top tabular-nums-inr">
                    {item.quantity} {item.unitSnapshot}
                  </td>
                  <td className="py-1 text-right align-top tabular-nums-inr">
                    {formatINR(item.unitPrice)}
                  </td>
                  <td className="py-1 text-right align-top font-bold tabular-nums-inr">
                    {formatINR(item.lineRefundTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* Refund Financial Breakdown */}
        <dl className="space-y-1 border-b border-dashed border-slate-400 py-2 text-[11px]">
          <div className="flex justify-between">
            <dt>{posMsg.refundSubtotalLabel}</dt>
            <dd className="tabular-nums-inr">{formatINR(posReturn.subtotal)}</dd>
          </div>
          {Number(posReturn.discountAmount) > 0 && (
            <div className="flex justify-between">
              <dt>{posMsg.refundDiscountLabel}</dt>
              <dd className="tabular-nums-inr">-{formatINR(posReturn.discountAmount)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt>{posMsg.cgstLabel}</dt>
            <dd className="tabular-nums-inr">{formatINR(posReturn.cgstAmount)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>{posMsg.sgstLabel}</dt>
            <dd className="tabular-nums-inr">{formatINR(posReturn.sgstAmount)}</dd>
          </div>
          <div className="flex justify-between border-t border-slate-400 pt-1 text-sm font-extrabold">
            <dt>{posMsg.refundTotalLabel}</dt>
            <dd className="tabular-nums-inr">{formatINR(posReturn.totalRefundAmount)}</dd>
          </div>
        </dl>

        {/* Refund Status */}
        {posReturn.refund && (
          <dl className="space-y-0.5 border-b border-dashed border-slate-400 py-2 text-[11px]">
            <div className="flex justify-between">
              <dt>{posMsg.refundMethodLabel}</dt>
              <dd className="font-bold">
                {formatPosPaymentMethodLabel(posReturn.refund.method as PosPaymentMethod, posMsg)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt>{posMsg.expectedRefundStatusLabel}</dt>
              <dd className="font-bold">
                {formatPosRefundStatusLabel(posReturn.refund.status, posMsg)}
              </dd>
            </div>
          </dl>
        )}

        <div className="pt-2 text-center text-[11px] text-slate-700">
          {store?.receiptFooter && <p className="font-semibold">{store.receiptFooter}</p>}
          <p className="mt-1 text-[10px] text-slate-500">{posReturn.returnNumber}</p>
        </div>
      </article>
    </div>
  );
}
