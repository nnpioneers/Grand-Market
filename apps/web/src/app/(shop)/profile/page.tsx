'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { AppLocale, PublicUserDto } from '@grand-market/shared';
import { LogOut, MapPin, Package, Shield } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';

export default function CustomerProfilePage() {
  const router = useRouter();
  const { t, setLocale } = useLocale();
  const { user, isHydrating, authFetch, logout, setUser } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [preferredLocale, setPreferredLocale] = useState<AppLocale>('en');
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileMessage, setProfileMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordMessage, setPasswordMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    if (isHydrating) return;
    if (!user || user.role !== 'CUSTOMER') {
      router.replace('/login');
      return;
    }

    let active = true;
    authFetch<{ profile: PublicUserDto }>('/customer/profile')
      .then(({ status, body }) => {
        if (!active) return;
        if (status === 401 || status === 403) {
          router.replace('/login');
          return;
        }
        if (body.success && body.data?.profile) {
          const p = body.data.profile;
          setFullName(p.fullName);
          setEmail(p.email ?? '');
          setPhone(p.phone ?? '');
          setPreferredLocale(p.preferredLocale ?? 'en');
        }
      })
      .finally(() => {
        if (active) setLoadingProfile(false);
      });

    return () => {
      active = false;
    };
  }, [isHydrating, user, authFetch, router]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMessage(null);
    setSavingProfile(true);

    try {
      const { body } = await authFetch<{ profile: PublicUserDto }>('/customer/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName,
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
          preferredLocale,
        }),
      });

      if (!body.success || !body.data?.profile) {
        setProfileMessage({
          type: 'error',
          text: body.error?.message ?? 'Failed to update profile',
        });
        return;
      }

      setUser(body.data.profile);
      setLocale(preferredLocale);
      setProfileMessage({ type: 'success', text: t.profile.savedSuccess });
    } catch {
      setProfileMessage({ type: 'error', text: 'Failed to connect to server' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMessage(null);
    setSavingPassword(true);

    try {
      const { body } = await authFetch<{ message: string }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      if (!body.success) {
        setPasswordMessage({
          type: 'error',
          text: body.error?.message ?? 'Unable to change password',
        });
        return;
      }

      setPasswordMessage({ type: 'success', text: t.profile.passwordUpdated });
      await logout();
      router.replace('/login');
    } catch {
      setPasswordMessage({ type: 'error', text: 'Failed to connect to server' });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  if (isHydrating || loadingProfile) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Loading...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{t.profile.title}</h1>
          <p className="text-xs text-slate-600 sm:text-sm">{t.profile.subtitle}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/orders"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-brand-900 hover:bg-emerald-100 sm:text-sm"
          >
            <Package className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>{t.orders.pageTitle}</span>
          </Link>
          <Link
            href="/addresses"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-brand-900 hover:bg-emerald-100 sm:text-sm"
          >
            <MapPin className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>{t.profile.manageAddresses}</span>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:text-sm"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{t.nav.signOut}</span>
          </button>
        </div>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        {profileMessage && (
          <div
            role="alert"
            className={`mb-4 rounded-xl border px-3.5 py-2.5 text-xs font-medium sm:text-sm ${
              profileMessage.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {profileMessage.text}
          </div>
        )}

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="space-y-1">
            <label
              htmlFor="p-name"
              className="block text-xs font-semibold text-slate-700 sm:text-sm"
            >
              {t.auth.fullName}
            </label>
            <input
              id="p-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="p-email"
                className="block text-xs font-semibold text-slate-700 sm:text-sm"
              >
                {t.auth.email}
              </label>
              <input
                id="p-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="p-phone"
                className="block text-xs font-semibold text-slate-700 sm:text-sm"
              >
                {t.auth.phone}
              </label>
              <input
                id="p-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="p-locale"
              className="block text-xs font-semibold text-slate-700 sm:text-sm"
            >
              {t.auth.preferredLanguage}
            </label>
            <select
              id="p-locale"
              value={preferredLocale}
              onChange={(e) => setPreferredLocale(e.target.value as AppLocale)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
            >
              <option value="en">English</option>
              <option value="ta">தமிழ் (Tamil)</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="min-h-[44px] rounded-xl bg-brand-800 px-5 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
          >
            {savingProfile ? t.profile.saving : t.profile.saveButton}
          </button>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <Shield className="h-5 w-5 text-brand-700" aria-hidden="true" />
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">
            {t.profile.passwordSectionTitle}
          </h2>
        </div>

        {passwordMessage && (
          <div
            role="alert"
            className={`mb-4 rounded-xl border px-3.5 py-2.5 text-xs font-medium sm:text-sm ${
              passwordMessage.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {passwordMessage.text}
          </div>
        )}

        <form onSubmit={handleChangePassword} className="space-y-4">
          <div className="space-y-1">
            <label
              htmlFor="cur-pw"
              className="block text-xs font-semibold text-slate-700 sm:text-sm"
            >
              {t.profile.currentPassword}
            </label>
            <input
              id="cur-pw"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="new-pw"
              className="block text-xs font-semibold text-slate-700 sm:text-sm"
            >
              {t.profile.newPassword}
            </label>
            <input
              id="new-pw"
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
            />
            <p className="text-[11px] text-slate-500">{t.auth.passwordHint}</p>
          </div>

          <button
            type="submit"
            disabled={savingPassword}
            className="min-h-[44px] rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
          >
            {savingPassword ? t.auth.submitting : t.profile.updatePasswordButton}
          </button>
        </form>
      </section>
    </div>
  );
}
