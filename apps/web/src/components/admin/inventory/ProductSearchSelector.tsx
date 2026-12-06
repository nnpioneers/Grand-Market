'use client';

import { useMemo, useState } from 'react';
import type { AdminProductDto, AppLocale } from '@grand-market/shared';
import { Search, X } from 'lucide-react';
import {
  formatInventoryDisplayQty,
  getLocalizedProductName,
  type InventoryMessages,
} from '@/lib/inventory-helpers';

export interface ProductSearchSelectorProps {
  id: string;
  label: string;
  products: AdminProductDto[];
  selectedProductId: string;
  onChange: (productId: string) => void;
  locale: AppLocale;
  msg: InventoryMessages;
  allowAllOption?: boolean;
  required?: boolean;
}

export function ProductSearchSelector({
  id,
  label,
  products,
  selectedProductId,
  onChange,
  locale,
  msg,
  allowAllOption = false,
  required = false,
}: ProductSearchSelectorProps) {
  const [searchTerm, setSearchTerm] = useState('');

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.nameEn.toLowerCase().includes(q) ||
        p.nameTa.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode?.toLowerCase().includes(q) ?? false),
    );
  }, [products, searchTerm]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId],
  );

  // Ensure selected option remains visible even if search term temporarily excludes it
  const selectOptions = useMemo(() => {
    if (!selectedProduct || filteredProducts.some((p) => p.id === selectedProduct.id)) {
      return filteredProducts;
    }
    return [selectedProduct, ...filteredProducts];
  }, [filteredProducts, selectedProduct]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-semibold text-slate-700 sm:text-sm">
          {label}
        </label>
        {selectedProductId && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{msg.clearProduct}</span>
          </button>
        )}
      </div>

      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
        <input
          type="search"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder={msg.searchSelectorPlaceholder}
          aria-label={msg.searchSelectorPlaceholder}
          className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none focus:border-brand-700 focus:bg-white sm:text-sm"
        />
      </div>

      <select
        id={id}
        required={required}
        value={selectedProductId}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs outline-none focus:border-brand-700 sm:text-sm"
      >
        <option value="">
          {allowAllOption ? msg.allProductsOption : msg.selectProductPlaceholder}
        </option>
        {selectOptions.map((p) => {
          const { primary } = getLocalizedProductName(p, locale);
          const stock = formatInventoryDisplayQty(p.stockQty, p.allowDecimalQty, p.unitLabel);
          return (
            <option key={p.id} value={p.id}>
              {p.sku} — {primary} ({stock})
            </option>
          );
        })}
      </select>

      {searchTerm.trim() && filteredProducts.length === 0 && (
        <p className="text-xs text-slate-500">{msg.noProductsMatch}</p>
      )}
    </div>
  );
}

