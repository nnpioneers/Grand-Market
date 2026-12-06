'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  Boxes,
  Globe,
  LogOut,
  Menu,
  ShieldCheck,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { t, toggleLocale } = useLocale();
  const [drawerOpen, setDrawerOpen] = useState(false);

  if (pathname === '/admin/login') {
    return (
      <div className="flex min-h-screen flex-col justify-center bg-slate-100 px-3 py-8">
        {children}
      </div>
    );
  }

  const navItems = [
    { href: '/admin', label: t.admin.overview, icon: BarChart3, active: true },
    { href: '/admin/inventory', label: t.admin.inventory, icon: Boxes, active: true },
    { href: '/admin/employees', label: t.admin.staff, icon: Users, active: true },
    { href: '#', label: t.admin.ordersPlaceholder, icon: ShoppingBag, active: false },
  ];

  const isNavItemCurrent = (href: string) => {
    if (href === '/admin') return pathname === '/admin';
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/admin/login');
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-100 md:flex-row">
      <header className="sticky top-0 z-40 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-3 md:hidden">
        <Link href="/admin" className="flex min-w-0 items-center gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-900 text-white">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="truncate text-sm font-bold text-slate-900">{t.admin.portalTitle}</span>
        </Link>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={toggleLocale}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:border-brand-600"
            aria-label="Switch language"
          >
            <Globe className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>{t.nav.language}</span>
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 text-slate-700"
            aria-label={t.admin.toggleMenu}
            aria-expanded={drawerOpen}
          >
            {drawerOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </header>

      <aside
        className={`${
          drawerOpen ? 'block' : 'hidden'
        } flex w-full shrink-0 flex-col justify-between border-b border-slate-200 bg-brand-900 p-4 text-white md:flex md:w-64 md:border-b-0 md:border-r`}
      >
        <div>
          <div className="mb-6 hidden items-center gap-2.5 md:flex">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-700">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{t.brand.name}</p>
              <p className="truncate text-xs text-emerald-200">{t.admin.portalSubtitle}</p>
            </div>
          </div>

          <nav className="space-y-1" aria-label={t.admin.portalSubtitle}>
            {navItems.map(({ href, label, icon: Icon, active }) =>
              active ? (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setDrawerOpen(false)}
                  aria-current={isNavItemCurrent(href) ? 'page' : undefined}
                  className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-medium transition ${
                    isNavItemCurrent(href)
                      ? 'bg-brand-700 text-white'
                      : 'text-emerald-100 hover:bg-brand-800'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </Link>
              ) : (
                <div
                  key={label}
                  className="flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-medium text-emerald-200/50"
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </div>
              ),
            )}
          </nav>
        </div>

        <div className="mt-6 space-y-2 border-t border-emerald-800 pt-4">
          <button
            type="button"
            onClick={toggleLocale}
            className="hidden min-h-[44px] w-full items-center justify-between rounded-xl border border-emerald-700/70 bg-brand-800/60 px-3 text-xs font-semibold text-emerald-100 transition hover:bg-brand-800 md:flex"
            aria-label="Switch language"
          >
            <span className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-emerald-300" aria-hidden="true" />
              <span>{t.nav.language}</span>
            </span>
            <span className="rounded bg-brand-900/80 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-emerald-200">
              EN / தமிழ்
            </span>
          </button>

          {user?.role === 'ADMIN' && (
            <>
              <p className="truncate px-1 text-xs text-emerald-200">{user.fullName}</p>
              <button
                type="button"
                onClick={handleLogout}
                className="flex min-h-[44px] w-full items-center gap-2 rounded-xl bg-brand-800 px-3 text-sm font-semibold text-white hover:bg-brand-700"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.admin.signOut}</span>
              </button>
            </>
          )}
        </div>
      </aside>

      <main className="min-w-0 flex-1 p-3 sm:p-6">{children}</main>
    </div>
  );
}
