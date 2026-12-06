'use client';

import Link from 'next/link';
import { Globe, Home, LayoutGrid, Package, ShoppingBag, ShoppingCart, User } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { LocaleProvider, useLocale } from '@/lib/i18n-context';

function ShopShell({ children }: { children: React.ReactNode }) {
  const { t, toggleLocale } = useLocale();
  const { user, isHydrating } = useAuth();
  const isCustomer = !isHydrating && user?.role === 'CUSTOMER';
  const accountHref = isCustomer ? '/profile' : '/login';

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 pb-16 md:pb-0">
      <header className="sticky top-0 z-40 border-b border-emerald-900/10 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-3 sm:gap-3 sm:px-6">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-800 text-white shadow-sm">
              <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-base font-bold tracking-tight text-brand-900 sm:text-lg">
                {t.brand.name}
              </p>
              <p className="hidden truncate text-xs text-slate-500 sm:block">{t.brand.tagline}</p>
            </div>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-700 md:flex">
            <Link href="/" className="text-brand-800 hover:text-brand-600">
              {t.nav.home}
            </Link>
            <span className="text-slate-400">{t.nav.categories}</span>
            <span className="text-slate-400">{t.nav.orders}</span>
            {isCustomer && (
              <Link href="/addresses" className="text-slate-700 hover:text-brand-700">
                {t.nav.addresses}
              </Link>
            )}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {isCustomer ? (
              <Link
                href="/profile"
                className="hidden min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-sm font-semibold text-brand-900 transition hover:bg-emerald-100 md:inline-flex"
              >
                <User className="h-4 w-4 text-brand-700" aria-hidden="true" />
                <span className="max-w-[120px] truncate">{user.fullName}</span>
              </Link>
            ) : (
              <Link
                href="/login"
                className="hidden min-h-[44px] items-center rounded-xl bg-brand-800 px-3.5 text-sm font-semibold text-white transition hover:bg-brand-700 md:inline-flex"
              >
                {t.nav.signIn}
              </Link>
            )}

            <button
              type="button"
              onClick={toggleLocale}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 transition hover:border-brand-600 hover:text-brand-800 sm:px-3 sm:text-sm"
              aria-label="Switch language"
            >
              <Globe className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
              <span>{t.nav.language}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-5 sm:px-6 sm:py-8">{children}</main>

      <footer className="border-t border-slate-200 bg-white py-5 text-center text-xs text-slate-500">
        <div className="mx-auto max-w-7xl px-4">{t.footer.rights}</div>
      </footer>

      <nav
        aria-label="Mobile Store Navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white md:hidden"
      >
        <Link
          href="/"
          className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-brand-800"
        >
          <Home className="h-5 w-5" aria-hidden="true" />
          <span className="truncate px-1">{t.nav.home}</span>
        </Link>
        <span className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] text-slate-400">
          <LayoutGrid className="h-5 w-5" aria-hidden="true" />
          <span className="truncate px-1">{t.nav.categories}</span>
        </span>
        <span className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] text-slate-400">
          <ShoppingCart className="h-5 w-5" aria-hidden="true" />
          <span className="truncate px-1">{t.nav.cart}</span>
        </span>
        <span className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] text-slate-400">
          <Package className="h-5 w-5" aria-hidden="true" />
          <span className="truncate px-1">{t.nav.orders}</span>
        </span>
        <Link
          href={accountHref}
          className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-700 hover:text-brand-800"
        >
          <User className="h-5 w-5" aria-hidden="true" />
          <span className="truncate px-1">{isCustomer ? t.nav.profile : t.nav.signIn}</span>
        </Link>
      </nav>
    </div>
  );
}

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <LocaleProvider>
      <ShopShell>{children}</ShopShell>
    </LocaleProvider>
  );
}
