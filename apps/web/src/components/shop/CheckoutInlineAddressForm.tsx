'use client';

import { useState } from 'react';
import type { AddressDto } from '@grand-market/shared';
import { MapPinPlus } from 'lucide-react';
import type enMessages from '../../../messages/en.json';
import { validateNewAddressDraft, type CheckoutMessages } from '@/lib/checkout-helpers';
import type { PublicAuthFetchFn } from '@/lib/storefront-helpers';

type AddressMessages = typeof enMessages.addresses;

export interface CheckoutInlineAddressFormProps {
  authFetch: PublicAuthFetchFn;
  addressMsg: AddressMessages;
  checkoutMsg: CheckoutMessages;
  defaultMakeDefault?: boolean;
  onSaved: (address: AddressDto) => void;
  onCancel?: () => void;
}

export function CheckoutInlineAddressForm({
  authFetch,
  addressMsg,
  checkoutMsg,
  defaultMakeDefault = false,
  onSaved,
  onCancel,
}: CheckoutInlineAddressFormProps) {
  const [label, setLabel] = useState('Home');
  const [recipientName, setRecipientName] = useState('');
  const [phone, setPhone] = useState('');
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [landmark, setLandmark] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('Tamil Nadu');
  const [postalCode, setPostalCode] = useState('');
  const [isDefault, setIsDefault] = useState(defaultMakeDefault);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    if (saving) return;
    setError(null);

    const parsed = validateNewAddressDraft({
      label,
      recipientName,
      phone,
      line1,
      line2,
      landmark,
      city,
      state,
      postalCode,
      isDefault,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please enter valid delivery address details.');
      return;
    }

    setSaving(true);
    try {
      const { body } = await authFetch<{ address: AddressDto }>('/customer/addresses', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      });

      if (!body.success || !body.data?.address) {
        const firstDetail =
          Array.isArray(body.error?.details) && body.error.details[0]?.message
            ? String(body.error.details[0].message)
            : null;
        setError(firstDetail ?? body.error?.message ?? 'Unable to save delivery address');
        return;
      }

      onSaved(body.data.address);
    } catch {
      setError('Cannot reach address service. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  // Rendered as a <div> rather than <form> so it can mount cleanly inside the /checkout <form>
  return (
    <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <MapPinPlus className="h-4 w-4 text-brand-700" aria-hidden="true" />
          <span>{addressMsg.addTitle}</span>
        </span>
        {onCancel && (
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 hover:underline"
          >
            {checkoutMsg.cancelNewAddress}
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
        >
          {error}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="co-addr-label" className="block text-xs font-semibold text-slate-700">
            {addressMsg.label}
          </label>
          <input
            id="co-addr-label"
            type="text"
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="co-addr-recipient" className="block text-xs font-semibold text-slate-700">
            {addressMsg.recipientName}
          </label>
          <input
            id="co-addr-recipient"
            type="text"
            required
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="co-addr-phone" className="block text-xs font-semibold text-slate-700">
            {addressMsg.phone}
          </label>
          <input
            id="co-addr-phone"
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="co-addr-pin" className="block text-xs font-semibold text-slate-700">
            {addressMsg.postalCode}
          </label>
          <input
            id="co-addr-pin"
            type="text"
            inputMode="numeric"
            required
            maxLength={6}
            value={postalCode}
            onChange={(e) => setPostalCode(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
          />
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="co-addr-line1" className="block text-xs font-semibold text-slate-700">
          {addressMsg.line1}
        </label>
        <input
          id="co-addr-line1"
          type="text"
          required
          value={line1}
          onChange={(e) => setLine1(e.target.value)}
          className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="co-addr-line2" className="block text-xs font-semibold text-slate-700">
            {addressMsg.line2}
          </label>
          <input
            id="co-addr-line2"
            type="text"
            value={line2}
            onChange={(e) => setLine2(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="co-addr-landmark" className="block text-xs font-semibold text-slate-700">
            {addressMsg.landmark}
          </label>
          <input
            id="co-addr-landmark"
            type="text"
            value={landmark}
            onChange={(e) => setLandmark(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="co-addr-city" className="block text-xs font-semibold text-slate-700">
            {addressMsg.city}
          </label>
          <input
            id="co-addr-city"
            type="text"
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="co-addr-state" className="block text-xs font-semibold text-slate-700">
            {addressMsg.state}
          </label>
          <input
            id="co-addr-state"
            type="text"
            required
            value={state}
            onChange={(e) => setState(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
          />
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-slate-700">
        <input
          type="checkbox"
          checked={isDefault}
          onChange={(e) => setIsDefault(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-brand-700"
        />
        <span>{addressMsg.makeDefault}</span>
      </label>

      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="min-h-[42px] rounded-xl bg-brand-900 px-4 text-xs font-bold text-white transition hover:bg-brand-800 disabled:opacity-60 sm:text-sm"
        >
          {saving ? checkoutMsg.savingAddress : checkoutMsg.saveAndSelectAddress}
        </button>
      </div>
    </div>
  );
}
