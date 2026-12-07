'use client';

import { formatProductQuantity, type PublicProductDto } from '@grand-market/shared';
import { Minus, Plus } from 'lucide-react';
import {
  formatStorefrontTemplate,
  getLooseWeightPresets,
  stepProductQuantity,
  type StorefrontMessages,
} from '@/lib/storefront-helpers';

export interface QuantitySelectorProps {
  id?: string;
  product: Pick<
    PublicProductDto,
    'allowDecimalQty' | 'minOrderQty' | 'qtyStep' | 'stockQty' | 'inStock' | 'unitLabel'
  >;
  value: string;
  onChange: (nextQty: string) => void;
  msg: StorefrontMessages;
}

export function QuantitySelector({
  id = 'product-qty-input',
  product,
  value,
  onChange,
  msg,
}: QuantitySelectorProps) {
  const presets = getLooseWeightPresets(product);
  const minDisplay = formatProductQuantity(product.minOrderQty, product.allowDecimalQty);
  const stepDisplay = formatProductQuantity(product.qtyStep, product.allowDecimalQty);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-bold text-slate-800 sm:text-sm">
          {formatStorefrontTemplate(msg.selectQuantityLabel, { unit: product.unitLabel })}
        </label>
        <span className="text-[11px] text-slate-500 tabular-nums-inr">
          {formatStorefrontTemplate(msg.minOrderRule, {
            min: minDisplay,
            unit: product.unitLabel,
          })}{' '}
          •{' '}
          {formatStorefrontTemplate(msg.stepRule, {
            step: stepDisplay,
            unit: product.unitLabel,
          })}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!product.inStock}
          onClick={() => onChange(stepProductQuantity(value, -1, product))}
          aria-label={msg.decreaseQty}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-800 transition hover:bg-slate-50 disabled:opacity-40"
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>

        <input
          id={id}
          name="quantity"
          type="text"
          inputMode={product.allowDecimalQty ? 'decimal' : 'numeric'}
          disabled={!product.inStock}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-[44px] w-28 rounded-xl border border-slate-300 bg-white px-3 text-center text-sm font-bold text-slate-900 outline-none focus:border-brand-700 disabled:bg-slate-100 tabular-nums-inr"
        />

        <button
          type="button"
          disabled={!product.inStock}
          onClick={() => onChange(stepProductQuantity(value, 1, product))}
          aria-label={msg.increaseQty}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-800 transition hover:bg-slate-50 disabled:opacity-40"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>

        <span className="text-xs font-semibold text-slate-600">{product.unitLabel}</span>
      </div>

      {presets.length > 0 && product.inStock && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {msg.quickWeightsLabel}
          </p>
          <div className="flex flex-wrap gap-2">
            {presets.map((preset) => {
              const active = value.trim() === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChange(preset)}
                  className={`min-h-[36px] rounded-xl border px-3 text-xs font-semibold transition tabular-nums-inr ${
                    active
                      ? 'border-brand-800 bg-brand-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-600 hover:bg-emerald-50'
                  }`}
                >
                  {preset} {product.unitLabel}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
