'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Clock,
  Globe,
  History,
  LogOut,
  Menu,
  MonitorCheck,
  PauseCircle,
  ReceiptText,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';
import { canAccessPosRole } from '@/lib/pos-helpers';
import { PosSessionProvider, usePosSession } from '@/lib/pos-session-context';

function PosShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, toggleLocale } = useLocale();
  const { user, isHydrating, logout } = useAuth();
  const { staff, loading, unauthorized } = usePosSession();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const posMsg = t.pos;
  const isLoginRoute = pathname === '/pos/login';
  const isStaffSession = !isHydrating && canAccessPosRole(user?.role);

  const handleLogout = async () => {
    await logout();
    router.replace('/pos/login');
  };

  const navItems = [
    { href: '/pos', label: posMsg.navBilling, icon: ReceiptText, upcoming: false },
    { href: '/pos/held', label: posMsg.navHeldBills, icon: PauseCircle, upcoming: false },
    { href: '/pos/history', label: posMsg.navHistory, icon: History, upcoming: false },
    { href: '/pos/returns', label: posMsg.navReturns, icon: RotateCcw, upcoming: false },
    { href: '/pos/shifts', label: posMsg.navShifts, icon: Clock, upcoming: false },
  ];

  const renderBody = () => {
    if (isLoginRoute) {
      return children;
    }

    if (isHydrating || (isStaffSession && loading && !staff)) {
      return (
        <div className="rounded-2xl border border-slate-800 bg-slate-800/60 p-6 text-sm text-slate-300">
          {posMsg.verifyingSession}
        </div>
      );
    }

    if (!user || unauthorized || !isStaffSession) {
      return (
        <div className="mx-auto mt-6 max-w-md rounded-2xl border border-rose-800/60 bg-slate-950 p-6 text-center shadow-lg">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-950 text-rose-400">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-lg font-bold text-white">{posMsg.unauthorizedTitle}</h1>
          <p className="mt-1.5 text-xs text-slate-300 sm:text-sm">{posMsg.unauthorizedBody}</p>
          <Link
            href="/pos/login"
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white transition hover:bg-brand-500"
          >
            {posMsg.signInPrompt}
          </Link>
        </div>
      );
    }

    return children;
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-900 text-slate-100 print:min-h-0 print:bg-white print:text-black">
      <header className="border-b border-slate-800 bg-slate-950 print:hidden">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-2.5 py-2.5 sm:px-6 sm:py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {isStaffSession && !isLoginRoute && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                aria-expanded={mobileMenuOpen}
                aria-label={posMsg.toggleMenu}
                className="inline-flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 lg:hidden"
              >
                {mobileMenuOpen ? (
                  <X className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Menu className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}

            <Link href="/pos" className="flex min-w-0 items-center gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white sm:h-10 sm:w-10">
                <MonitorCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white sm:text-base">
                  {posMsg.portalTitle}
                </p>
                <p className="hidden truncate text-xs text-slate-400 sm:block">
                  {posMsg.portalSubtitle}
                </p>
              </div>
            </Link>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={toggleLocale}
              aria-label="Switch language"
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 sm:px-2.5"
            >
              <Globe className="h-4 w-4 text-brand-500" aria-hidden="true" />
              <span>{t.nav.language}</span>
            </button>

            {user && isStaffSession && !isLoginRoute ? (
              <>
                <span className="hidden rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-emerald-300 md:inline-block">
                  {user.fullName} ({staff?.employeeProfile?.employeeCode ?? user.role})
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label={posMsg.signOut}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 sm:px-3"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{posMsg.signOut}</span>
                </button>
              </>
            ) : (
              <span className="hidden rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-amber-400 sm:inline-block">
                {posMsg.staffPortalBadge}
              </span>
            )}
          </div>
        </div>

        {/* Desktop Sub-Navigation */}
        {isStaffSession && !isLoginRoute && (
          <div className="hidden border-t border-slate-800/80 bg-slate-900/70 lg:block">
            <nav
              aria-label="POS Primary Navigation"
              className="mx-auto flex max-w-7xl items-center gap-2 px-6 py-2"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === '/pos' ? pathname === '/pos' : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-brand-600 text-white shadow-xs'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.upcoming && (
                      <span className="rounded bg-slate-950/60 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        {posMsg.phaseNextBadge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>
        )}

        {/* Mobile / Tablet Navigation Drawer */}
        {isStaffSession && !isLoginRoute && mobileMenuOpen && (
          <nav
            aria-label="Mobile POS Navigation"
            className="border-t border-slate-800 bg-slate-900 px-3 py-3 lg:hidden"
          >
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === '/pos' ? pathname === '/pos' : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex min-h-[42px] items-center justify-between gap-2 rounded-xl px-3 text-xs font-semibold ${
                      active
                        ? 'bg-brand-600 text-white'
                        : 'border border-slate-800 bg-slate-950 text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    {item.upcoming && (
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        {posMsg.phaseNextBadge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-5 sm:px-6 print:max-w-none print:p-0">
        {renderBody()}
      </main>
    </div>
  );
}

export default function PosLayout({ children }: { children: React.ReactNode }) {
  return (
    <PosSessionProvider>
      <PosShell>{children}</PosShell>
    </PosSessionProvider>
  );
}
