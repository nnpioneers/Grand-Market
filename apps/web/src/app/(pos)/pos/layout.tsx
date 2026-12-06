'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, MonitorCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';

export default function PosLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const isStaffSession = user && (user.role === 'BILLING_STAFF' || user.role === 'ADMIN');

  const handleLogout = async () => {
    await logout();
    router.replace('/pos/login');
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-900 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-3 sm:px-6">
          <Link href="/pos" className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white">
              <MonitorCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold sm:text-base">Grand Market POS</p>
              <p className="truncate text-xs text-slate-400">Supermarket Billing Portal</p>
            </div>
          </Link>

          <div className="flex shrink-0 items-center gap-2">
            {isStaffSession && pathname !== '/pos/login' ? (
              <>
                <span className="hidden rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-emerald-300 sm:inline-block">
                  {user.fullName} ({user.role})
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
              <span className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-amber-400">
                STAFF PORTAL
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-5 sm:px-6">{children}</main>
    </div>
  );
}
