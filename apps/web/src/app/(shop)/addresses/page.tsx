'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { AddressDto } from '@grand-market/shared';
import { ArrowLeft, CheckCircle2, MapPin, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';

export default function CustomerAddressesPage() {
  const router = useRouter();
  const { t } = useLocale();
  const { user, isHydrating, authFetch } = useAuth();

  const [addresses, setAddresses] = useState<AddressDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [label, setLabel] = useState('Home');
  const [recipientName, setRecipientName] = useState('');
  const [phone, setPhone] = useState('');
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [landmark, setLandmark] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('Tamil Nadu');
  const [postalCode, setPostalCode] = useState('');
  const [isDefault, setIsDefault] = useState(false);

  const loadAddresses = useCallback(async () => {
    const { status, body } = await authFetch<{ addresses: AddressDto[] }>('/customer/addresses');
    if (status === 401 || status === 403) {
      router.replace('/login');
      return;
    }
    if (body.success && body.data) {
      setAddresses(body.data.addresses);
    }
  }, [authFetch, router]);

  useEffect(() => {
    if (isHydrating) return;
    if (!user || user.role !== 'CUSTOMER') {
      router.replace('/login');
      return;
    }

    loadAddresses().finally(() => setLoading(false));
  }, [isHydrating, user, router, loadAddresses]);

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);

    try {
      const { body } = await authFetch<{ address: AddressDto }>('/customer/addresses', {
        method: 'POST',
        body: JSON.stringify({
          label,
          recipientName,
          phone,
          line1,
          line2: line2.trim() || undefined,
          landmark: landmark.trim() || undefined,
          city,
          state,
          postalCode,
          isDefault,
        }),
      });

      if (!body.success) {
        const firstDetail =
          Array.isArray(body.error?.details) && body.error.details[0]?.message
            ? String(body.error.details[0].message)
            : null;
        setError(firstDetail ?? body.error?.message ?? 'Unable to save address');
        return;
      }

      setRecipientName('');
      setPhone('');
      setLine1('');
      setLine2('');
      setLandmark('');
      setCity('');
      setPostalCode('');
      setIsDefault(false);
      await loadAddresses();
    } catch {
      setError('Failed to connect to server');
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (id: string) => {
    await authFetch(`/customer/addresses/${id}/default`, { method: 'PATCH' });
    await loadAddresses();
  };

  const handleDelete = async (id: string) => {
    await authFetch(`/customer/addresses/${id}`, { method: 'DELETE' });
    await loadAddresses();
  };

  if (isHydrating || loading) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Loading...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{t.addresses.title}</h1>
          <p className="text-xs text-slate-600 sm:text-sm">{t.addresses.subtitle}</p>
        </div>

        <Link
          href="/profile"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{t.addresses.backToProfile}</span>
        </Link>
      </div>

      {addresses.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
          {t.addresses.empty}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {addresses.map((addr) => (
            <div
              key={addr.id}
              className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-sm ${
                addr.isDefault ? 'border-brand-600 ring-1 ring-brand-600/20' : 'border-slate-200'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <MapPin className="h-4 w-4 text-brand-700" aria-hidden="true" />
                    {addr.label}
                  </span>
                  {addr.isDefault && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-brand-900">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.addresses.defaultBadge}
                    </span>
                  )}
                </div>
                <p className="text-sm font-medium text-slate-800">{addr.recipientName}</p>
                <p className="text-xs text-slate-600">{addr.phone}</p>
                <p className="text-xs leading-relaxed text-slate-600">
                  {addr.line1}
                  {addr.line2 ? `, ${addr.line2}` : ''}
                  {addr.landmark ? ` (${addr.landmark})` : ''}
                  <br />
                  {addr.city}, {addr.state} - {addr.postalCode}
                </p>
              </div>

              <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                {!addr.isDefault && (
                  <button
                    type="button"
                    onClick={() => void handleSetDefault(addr.id)}
                    className="min-h-[40px] rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-brand-900 hover:bg-emerald-100"
                  >
                    {t.addresses.setDefault}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDelete(addr.id)}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.addresses.delete}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-bold text-slate-900 sm:text-lg">
          {t.addresses.addTitle}
        </h2>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 sm:text-sm"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleAddAddress} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                {t.addresses.label}
              </label>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                {t.addresses.recipientName}
              </label>
              <input
                type="text"
                required
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                {t.addresses.phone}
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                {t.addresses.postalCode}
              </label>
              <input
                type="text"
                required
                maxLength={6}
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">
              {t.addresses.line1}
            </label>
            <input
              type="text"
              required
              value={line1}
              onChange={(e) => setLine1(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                {t.addresses.line2}
              </label>
              <input
                type="text"
                value={line2}
                onChange={(e) => setLine2(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                {t.addresses.landmark}
              </label>
              <input
                type="text"
                value={landmark}
                onChange={(e) => setLandmark(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                {t.addresses.city}
              </label>
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                {t.addresses.state}
              </label>
              <input
                type="text"
                required
                value={state}
                onChange={(e) => setState(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
              />
            </div>
          </div>

          <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-brand-700"
            />
            <span>{t.addresses.makeDefault}</span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] rounded-xl bg-brand-800 px-5 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
          >
            {saving ? t.auth.submitting : t.addresses.saveAddress}
          </button>
        </form>
      </section>
    </div>
  );
}
