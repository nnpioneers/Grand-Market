'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BarChart3, Boxes, LogOut, Menu, ShieldCheck, ShoppingBag, Users, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';

const NAV_ITEMS = [
  { href: '/admin', label: 'Overview', icon: BarChart3, active: true },
  { href: '/admin/employees', label: 'Staff & Employees', icon: Users, active: true },
  { href: '#', label: 'Products & Batches (Ph 3)', icon: Boxes, active: false },
  { href: '#', label: 'Online Orders (Ph 6)', icon: ShoppingBag, active: false },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);

  if (pathname === '/admin/login') {
    return (
      <div className="flex min-h-screen flex-col justify-center bg-slate-100 px-3 py-8">
        {children}
      </div>
    );
  }

  const handleLogout = async () => {
    await logout();
    router.replace('/admin/login');
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-100 md:flex-row">
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-slate-200 bg-white px-3 py-3 md:hidden">
        <Link href="/admin" className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-900 text-white">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="text-sm font-bold text-slate-900">Grand Market Admin</span>
        </Link>
        <button
          type="button"
          onClick={() => setDrawerOpen((prev) => !prev)}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 text-slate-700"
          aria-label="Toggle admin menu"
        >
          {drawerOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      <aside
        className={`${
          drawerOpen ? 'block' : 'hidden'
        } flex w-full shrink-0 flex-col justify-between border-b border-slate-200 bg-brand-900 p-4 text-white md:flex md:w-64 md:border-b-0 md:border-r`}
      >
        <div>
          <div className="mb-6 hidden items-center gap-2.5 md:flex">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-700">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-bold">Grand Market</p>
              <p className="text-xs text-emerald-200">Admin Portal</p>
            </div>
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map(({ href, label, icon: Icon, active }) =>
              active ? (
                <Link
                  key={label}
                  href={href}
                  onClick={() => setDrawerOpen(false)}
                  className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-medium transition ${
                    pathname === href
                      ? 'bg-brand-700 text-white'
                      : 'text-emerald-100 hover:bg-brand-800'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              ) : (
                <div
                  key={label}
                  className="flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-medium text-emerald-200/50"
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </div>
              ),
            )}
          </nav>
        </div>

        {user?.role === 'ADMIN' && (
          <div className="mt-6 border-t border-emerald-800 pt-4">
            <p className="truncate text-xs text-emerald-200">{user.fullName}</p>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-2 flex min-h-[44px] w-full items-center gap-2 rounded-xl bg-brand-800 px-3 text-sm font-semibold text-white hover:bg-brand-700"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        )}
      </aside>

      <main className="min-w-0 flex-1 p-3 sm:p-6">{children}</main>
    </div>
  );
}
