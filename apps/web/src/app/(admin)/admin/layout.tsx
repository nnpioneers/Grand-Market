'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BarChart3, Boxes, Menu, ShieldCheck, ShoppingBag, Users, X } from 'lucide-react';

const NAV_ITEMS = [
  { label: 'Overview', icon: BarChart3 },
  { label: 'Products & Batches', icon: Boxes },
  { label: 'Online Orders', icon: ShoppingBag },
  { label: 'Staff & Customers', icon: Users },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-slate-100 md:flex-row">
      {/* Mobile Header */}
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

      {/* Sidebar (desktop permanent, mobile drawer) */}
      <aside
        className={`${
          drawerOpen ? 'block' : 'hidden'
        } w-full shrink-0 border-b border-slate-200 bg-brand-900 p-4 text-white md:block md:w-64 md:border-b-0 md:border-r`}
      >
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
          {NAV_ITEMS.map(({ label, icon: Icon }) => (
            <div
              key={label}
              className="flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-medium text-emerald-100/90"
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </div>
          ))}
        </nav>
      </aside>

      <main className="min-w-0 flex-1 p-3 sm:p-6">{children}</main>
    </div>
  );
}
