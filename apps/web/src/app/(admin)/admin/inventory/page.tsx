'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type {
  AdminProductDto,
  ExpirySweepResultDto,
  InventoryAlertsDto,
  InventoryMovementDto,
  PaginationMetaDto,
  ProductBatchDto,
} from '@grand-market/shared';
import {
  Boxes,
  History,
  LayoutDashboard,
  PackagePlus,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { BatchIntakeForm } from '@/components/admin/inventory/BatchIntakeForm';
import { BatchListView } from '@/components/admin/inventory/BatchListView';
import { InventoryOverviewTab } from '@/components/admin/inventory/InventoryOverviewTab';
import { MovementHistoryView } from '@/components/admin/inventory/MovementHistoryView';
import { StockAdjustmentForm } from '@/components/admin/inventory/StockAdjustmentForm';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';
import {
  buildBatchesQueryString,
  buildMovementsQueryString,
  formatInventoryDisplayQty,
  interpolateTemplate,
  type BatchListFilters,
  type MovementListFilters,
} from '@/lib/inventory-helpers';

type InventoryTab = 'overview' | 'intake' | 'adjust' | 'batches' | 'movements';

const VALID_TABS: readonly InventoryTab[] = [
  'overview',
  'intake',
  'adjust',
  'batches',
  'movements',
];

const DEFAULT_META: PaginationMetaDto = {
  page: 1,
  limit: 20,
  totalItems: 0,
  totalPages: 1,
};

function isInventoryTab(value: string | null): value is InventoryTab {
  return value !== null && (VALID_TABS as readonly string[]).includes(value);
}

function AdminInventoryWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isHydrating, authFetch } = useAuth();
  const { locale, t } = useLocale();
  const msg = t.inventory;

  const rawTab = searchParams.get('tab');
  const initialTab: InventoryTab = isInventoryTab(rawTab) ? rawTab : 'overview';
  const [activeTab, setActiveTab] = useState<InventoryTab>(initialTab);
  const [preselectedProductId, setPreselectedProductId] = useState<string>(
    searchParams.get('productId') ?? '',
  );
  const [preselectedBatchId, setPreselectedBatchId] = useState<string>(
    searchParams.get('batchId') ?? '',
  );

  const [products, setProducts] = useState<AdminProductDto[]>([]);
  const [alerts, setAlerts] = useState<InventoryAlertsDto | null>(null);
  const [loadingAlerts, setLoadingAlerts] = useState(true);

  // Overview Catalog Stock Table State
  const [catalogProducts, setCatalogProducts] = useState<AdminProductDto[]>([]);
  const [catalogMeta, setCatalogMeta] = useState<PaginationMetaDto>(DEFAULT_META);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogInStock, setCatalogInStock] = useState<'' | 'true' | 'false'>('');
  const [catalogStatus, setCatalogStatus] = useState<'' | 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'>('');
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  // Batch List State
  const [batches, setBatches] = useState<ProductBatchDto[]>([]);
  const [batchMeta, setBatchMeta] = useState<PaginationMetaDto>(DEFAULT_META);
  const [batchFilters, setBatchFilters] = useState<BatchListFilters>(() => ({
    page: 1,
    limit: 20,
    productId: searchParams.get('productId') ?? undefined,
    status: '',
    expiringWithinDays: '',
  }));
  const [loadingBatches, setLoadingBatches] = useState(true);

  // Movement History State
  const [movements, setMovements] = useState<InventoryMovementDto[]>([]);
  const [movementMeta, setMovementMeta] = useState<PaginationMetaDto>(DEFAULT_META);
  const [movementFilters, setMovementFilters] = useState<MovementListFilters>(() => ({
    page: 1,
    limit: 20,
    productId: searchParams.get('productId') ?? undefined,
    batchId: searchParams.get('batchId') ?? undefined,
    movementType: '',
    referenceType: '',
  }));
  const [loadingMovements, setLoadingMovements] = useState(true);

  const [globalError, setGlobalError] = useState<string | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [sweepBanner, setSweepBanner] = useState<string | null>(null);

  const handleAuthGuardFailure = useCallback(
    (status: number) => {
      if (status === 401 || status === 403) {
        router.replace('/admin/login');
        return true;
      }
      return false;
    },
    [router],
  );

  const loadSelectorProducts = useCallback(async () => {
    const { status, body } = await authFetch<AdminProductDto[]>(
      '/admin/products?page=1&limit=100&sort=newest',
    );
    if (handleAuthGuardFailure(status)) return;
    if (body.success && Array.isArray(body.data)) {
      setProducts(body.data);
    }
  }, [authFetch, handleAuthGuardFailure]);

  const loadAlerts = useCallback(async () => {
    setLoadingAlerts(true);
    try {
      const { status, body } = await authFetch<InventoryAlertsDto>('/admin/inventory/alerts');
      if (handleAuthGuardFailure(status)) return;
      if (body.success && body.data) {
        setAlerts(body.data);
      }
    } catch {
      setGlobalError(msg.errLoadFailed);
    } finally {
      setLoadingAlerts(false);
    }
  }, [authFetch, handleAuthGuardFailure, msg.errLoadFailed]);

  const loadCatalogProducts = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(catalogPage));
      params.set('limit', '15');
      params.set('sort', 'newest');
      if (catalogQuery.trim()) params.set('q', catalogQuery.trim());
      if (catalogInStock) params.set('inStock', catalogInStock);
      if (catalogStatus) params.set('status', catalogStatus);

      const { status, body } = await authFetch<AdminProductDto[]>(
        `/admin/products?${params.toString()}`,
      );
      if (handleAuthGuardFailure(status)) return;
      if (body.success && Array.isArray(body.data)) {
        setCatalogProducts(body.data);
        setCatalogMeta(body.meta ?? DEFAULT_META);
      }
    } catch {
      setGlobalError(msg.errLoadFailed);
    } finally {
      setLoadingCatalog(false);
    }
  }, [
    authFetch,
    catalogInStock,
    catalogPage,
    catalogQuery,
    catalogStatus,
    handleAuthGuardFailure,
    msg.errLoadFailed,
  ]);

  const loadBatches = useCallback(async () => {
    setLoadingBatches(true);
    try {
      const qs = buildBatchesQueryString(batchFilters);
      const { status, body } = await authFetch<ProductBatchDto[]>(`/admin/inventory/batches?${qs}`);
      if (handleAuthGuardFailure(status)) return;
      if (body.success && Array.isArray(body.data)) {
        setBatches(body.data);
        setBatchMeta(body.meta ?? DEFAULT_META);
      }
    } catch {
      setGlobalError(msg.errLoadFailed);
    } finally {
      setLoadingBatches(false);
    }
  }, [authFetch, batchFilters, handleAuthGuardFailure, msg.errLoadFailed]);

  const loadMovements = useCallback(async () => {
    setLoadingMovements(true);
    try {
      const qs = buildMovementsQueryString(movementFilters);
      const { status, body } = await authFetch<InventoryMovementDto[]>(
        `/admin/inventory/movements?${qs}`,
      );
      if (handleAuthGuardFailure(status)) return;
      if (body.success && Array.isArray(body.data)) {
        setMovements(body.data);
        setMovementMeta(body.meta ?? DEFAULT_META);
      }
    } catch {
      setGlobalError(msg.errLoadFailed);
    } finally {
      setLoadingMovements(false);
    }
  }, [authFetch, handleAuthGuardFailure, movementFilters, msg.errLoadFailed]);

  const refreshAllInventory = useCallback(async () => {
    setGlobalError(null);
    await Promise.all([
      loadSelectorProducts(),
      loadAlerts(),
      loadCatalogProducts(),
      loadBatches(),
      loadMovements(),
    ]);
  }, [loadAlerts, loadBatches, loadCatalogProducts, loadMovements, loadSelectorProducts]);

  // Enforce Admin RBAC + initial data hydration
  useEffect(() => {
    if (isHydrating) return;
    if (!user || user.role !== 'ADMIN') {
      router.replace('/admin/login');
      return;
    }
    void loadSelectorProducts();
    void loadAlerts();
  }, [isHydrating, user, router, loadSelectorProducts, loadAlerts]);

  useEffect(() => {
    if (isHydrating || !user || user.role !== 'ADMIN') return;
    void loadCatalogProducts();
  }, [isHydrating, user, loadCatalogProducts]);

  useEffect(() => {
    if (isHydrating || !user || user.role !== 'ADMIN') return;
    void loadBatches();
  }, [isHydrating, user, loadBatches]);

  useEffect(() => {
    if (isHydrating || !user || user.role !== 'ADMIN') return;
    void loadMovements();
  }, [isHydrating, user, loadMovements]);

  const syncUrlParams = useCallback(
    (tab: InventoryTab, opts?: { productId?: string; batchId?: string }) => {
      const next = new URLSearchParams();
      next.set('tab', tab);
      if (opts?.productId) next.set('productId', opts.productId);
      if (opts?.batchId) next.set('batchId', opts.batchId);
      router.replace(`/admin/inventory?${next.toString()}`, { scroll: false });
    },
    [router],
  );

  const handleNavigateTab = useCallback(
    (tab: InventoryTab, opts?: { productId?: string; batchId?: string }) => {
      setActiveTab(tab);
      setSweepBanner(null);

      if (opts?.productId !== undefined) {
        setPreselectedProductId(opts.productId);
        if (tab === 'batches') {
          setBatchFilters((prev) => ({ ...prev, productId: opts.productId || undefined, page: 1 }));
        }
        if (tab === 'movements') {
          setMovementFilters((prev) => ({
            ...prev,
            productId: opts.productId || undefined,
            batchId: opts.batchId || undefined,
            page: 1,
          }));
        }
      }
      if (opts?.batchId !== undefined) {
        setPreselectedBatchId(opts.batchId);
      }

      syncUrlParams(tab, opts);
    },
    [syncUrlParams],
  );

  const handleRunExpirySweep = useCallback(async (): Promise<ExpirySweepResultDto | null> => {
    if (sweeping) return null;
    setSweeping(true);
    setGlobalError(null);
    setSweepBanner(null);

    try {
      const { status, body } = await authFetch<ExpirySweepResultDto>(
        '/admin/inventory/batches/expire-sweep',
        { method: 'POST' },
      );
      if (handleAuthGuardFailure(status)) return null;
      if (!body.success || !body.data) {
        setGlobalError(body.error?.message ?? msg.errServerGeneric);
        return null;
      }

      const result = body.data;
      if (result.expiredBatchCount === 0) {
        setSweepBanner(msg.sweepNone);
      } else {
        setSweepBanner(
          interpolateTemplate(msg.sweepSuccess, {
            count: result.expiredBatchCount,
            qty: formatInventoryDisplayQty(result.totalUnitsWrittenOff, true),
            products: result.affectedProductIds.length,
          }),
        );
      }

      await refreshAllInventory();
      return result;
    } catch {
      setGlobalError(msg.errServerGeneric);
      return null;
    } finally {
      setSweeping(false);
    }
  }, [authFetch, handleAuthGuardFailure, msg, refreshAllInventory, sweeping]);

  if (isHydrating || !user || user.role !== 'ADMIN') {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        {t.admin.verifyingSession}
      </div>
    );
  }

  const tabItems: Array<{
    key: InventoryTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'overview', label: msg.tabOverview, icon: LayoutDashboard },
    { key: 'intake', label: msg.tabIntake, icon: PackagePlus },
    { key: 'adjust', label: msg.tabAdjust, icon: SlidersHorizontal },
    { key: 'batches', label: msg.tabBatches, icon: Boxes },
    { key: 'movements', label: msg.tabMovements, icon: History },
  ];

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{msg.pageTitle}</h1>
          <p className="mt-1 text-xs text-slate-600 sm:text-sm">{msg.pageSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => void refreshAllInventory()}
          className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 sm:text-sm"
        >
          <RefreshCw className="h-4 w-4 text-brand-700" aria-hidden="true" />
          <span>{msg.refreshAll}</span>
        </button>
      </div>

      {globalError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 sm:text-sm"
        >
          {globalError}
        </div>
      )}

      {/* Accessible Navigation Tabs */}
      <div
        role="tablist"
        aria-label={msg.pageTitle}
        className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm"
      >
        {tabItems.map(({ key, label, icon: Icon }) => {
          const selected = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => handleNavigateTab(key)}
              className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition sm:flex-initial sm:px-4 sm:text-sm ${
                selected ? 'bg-brand-900 text-white shadow-xs' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <InventoryOverviewTab
          locale={locale}
          msg={msg}
          alerts={alerts}
          products={products}
          catalogProducts={catalogProducts}
          catalogMeta={catalogMeta}
          catalogQuery={catalogQuery}
          catalogInStockFilter={catalogInStock}
          catalogStatusFilter={catalogStatus}
          loadingAlerts={loadingAlerts}
          loadingCatalog={loadingCatalog}
          sweeping={sweeping}
          sweepBanner={sweepBanner}
          onCatalogQueryChange={(val) => {
            setCatalogQuery(val);
            setCatalogPage(1);
          }}
          onCatalogInStockChange={(val) => {
            setCatalogInStock(val);
            setCatalogPage(1);
          }}
          onCatalogStatusChange={(val) => {
            setCatalogStatus(val);
            setCatalogPage(1);
          }}
          onCatalogPageChange={(page) => setCatalogPage(page)}
          onRunExpirySweep={handleRunExpirySweep}
          onNavigateTab={(tab, opts) => handleNavigateTab(tab, opts)}
        />
      )}

      {activeTab === 'intake' && (
        <BatchIntakeForm
          products={products}
          preselectedProductId={preselectedProductId}
          locale={locale}
          msg={msg}
          authFetch={authFetch}
          onSuccess={() => refreshAllInventory()}
          onSwitchToAdjust={(prodId) => handleNavigateTab('adjust', { productId: prodId })}
        />
      )}

      {activeTab === 'adjust' && (
        <StockAdjustmentForm
          products={products}
          preselectedProductId={preselectedProductId}
          preselectedBatchId={preselectedBatchId}
          locale={locale}
          msg={msg}
          authFetch={authFetch}
          onSuccess={() => refreshAllInventory()}
        />
      )}

      {activeTab === 'batches' && (
        <BatchListView
          products={products}
          batches={batches}
          meta={batchMeta}
          filters={batchFilters}
          loading={loadingBatches}
          sweeping={sweeping}
          sweepBanner={sweepBanner}
          locale={locale}
          msg={msg}
          authFetch={authFetch}
          onFiltersChange={(next) =>
            setBatchFilters((prev) => ({
              ...prev,
              ...next,
            }))
          }
          onResetFilters={() =>
            setBatchFilters({
              page: 1,
              limit: 20,
              productId: undefined,
              status: '',
              expiringWithinDays: '',
            })
          }
          onRunExpirySweep={handleRunExpirySweep}
          onStatusUpdated={() => refreshAllInventory()}
          onNavigateTab={(tab, opts) => handleNavigateTab(tab, opts)}
        />
      )}

      {activeTab === 'movements' && (
        <MovementHistoryView
          products={products}
          movements={movements}
          meta={movementMeta}
          filters={movementFilters}
          loading={loadingMovements}
          locale={locale}
          msg={msg}
          onFiltersChange={(next) =>
            setMovementFilters((prev) => ({
              ...prev,
              ...next,
            }))
          }
          onResetFilters={() =>
            setMovementFilters({
              page: 1,
              limit: 20,
              productId: undefined,
              batchId: undefined,
              movementType: '',
              referenceType: '',
            })
          }
        />
      )}
    </div>
  );
}

export default function AdminInventoryPage() {
  const { t } = useLocale();
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          {t.inventory.loading}
        </div>
      }
    >
      <AdminInventoryWorkspace />
    </Suspense>
  );
}
