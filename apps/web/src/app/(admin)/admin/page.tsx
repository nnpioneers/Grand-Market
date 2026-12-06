'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Boxes, Database, Layers, Users } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';

interface AdminOverview {
  customerCount: number;
  staffCount: number;
  categoryCount: number;
  productCount: number;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const { user, isHydrating, authFetch } = useAuth();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isHydrating) return;
    if (!user || user.role !== 'ADMIN') {
      router.replace('/admin/login');
      return;
    }

    let active = true;
    authFetch<{ overview: AdminOverview }>('/admin/overview')
      .then(({ status, body }) => {
        if (!active) return;
        if (status === 401 || status === 403 || !body.success || !body.data) {
          router.replace('/admin/login');
          return;
        }
        setOverview(body.data.overview);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isHydrating, user, authFetch, router]);

  if (isHydrating || loading || !overview) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Verifying administrator session...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Admin Dashboard</h1>
          <p className="mt-1 text-xs text-slate-600 sm:text-sm">
            Live PostgreSQL metrics for Grand Market retail operations.
          </p>
        </div>

        <Link
          href="/admin/employees"
          className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-brand-900 px-4 text-xs font-semibold text-white hover:bg-brand-800 sm:text-sm"
        >
          Manage Staff &amp; Admins
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Users className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>Customers</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{overview.customerCount}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Database className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>Staff &amp; Admins</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{overview.staffCount}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Layers className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>Active Categories</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{overview.categoryCount}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Boxes className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>Products</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{overview.productCount}</p>
        </div>
      </div>
    </div>
  );
}
