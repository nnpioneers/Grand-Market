'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { InventoryAlertsDto } from '@grand-market/shared';
import { AlertTriangle, Boxes, Clock, Database, Layers, Users } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';

interface AdminOverview {
  customerCount: number;
  staffCount: number;
  categoryCount: number;
  productCount: number;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const { user, isHydrating, authFetch } = useAuth();
  const { t } = useLocale();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [alerts, setAlerts] = useState<InventoryAlertsDto | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isHydrating) return;
    if (!user || user.role !== 'ADMIN') {
      router.replace('/admin/login');
      return;
    }

    let active = true;
    Promise.all([
      authFetch<{ overview: AdminOverview }>('/admin/overview'),
      authFetch<InventoryAlertsDto>('/admin/inventory/alerts'),
    ])
      .then(([overviewRes, alertsRes]) => {
        if (!active) return;
        if (
          overviewRes.status === 401 ||
          overviewRes.status === 403 ||
          !overviewRes.body.success ||
          !overviewRes.body.data
        ) {
          router.replace('/admin/login');
          return;
        }
        setOverview(overviewRes.body.data.overview);
        if (alertsRes.body.success && alertsRes.body.data) {
          setAlerts(alertsRes.body.data);
        }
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
        {t.admin.verifyingSession}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{t.admin.dashboardTitle}</h1>
          <p className="mt-1 text-xs text-slate-600 sm:text-sm">{t.admin.dashboardSubtitle}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/inventory"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-brand-900 px-4 text-xs font-semibold text-white hover:bg-brand-800 sm:text-sm"
          >
            {t.admin.manageInventoryButton}
          </Link>
          <Link
            href="/admin/employees"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 sm:text-sm"
          >
            {t.admin.manageStaffButton}
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Users className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>{t.admin.customers}</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums-inr">
            {overview.customerCount}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Database className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>{t.admin.staffAndAdmins}</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums-inr">
            {overview.staffCount}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Layers className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>{t.admin.activeCategories}</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums-inr">
            {overview.categoryCount}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Boxes className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>{t.admin.products}</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums-inr">
            {overview.productCount}
          </p>
        </div>
      </div>

      {alerts && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                {t.admin.inventoryHealthTitle}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
                {t.admin.inventoryHealthSubtitle}
              </p>
            </div>
            <Link
              href="/admin/inventory"
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-brand-900 hover:bg-emerald-100"
            >
              {t.admin.manageInventoryButton}
            </Link>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.inventory.kpiLowStock}</span>
              </div>
              <p className="mt-1.5 text-xl font-bold text-amber-950 tabular-nums-inr">
                {alerts.lowStockProducts.length}
              </p>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
                <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {t.inventory.kpiNearExpiry} (
                  {t.inventory.kpiNearExpiryWindow.replace(
                    '{days}',
                    String(alerts.nearExpiryAlertDays),
                  )}
                  )
                </span>
              </div>
              <p className="mt-1.5 text-xl font-bold text-amber-950 tabular-nums-inr">
                {alerts.nearExpiryBatches.length}
              </p>
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-800">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.inventory.kpiOverdue}</span>
              </div>
              <p className="mt-1.5 text-xl font-bold text-rose-950 tabular-nums-inr">
                {alerts.expiredActiveBatches.length}
              </p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
