'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Globe,
  Home,
  LayoutGrid,
  Package,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  User,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { CartProvider, useCart } from '@/lib/cart-context';
import { useLocale } from '@/lib/i18n-context';
import { formatStorefrontTemplate } from '@/lib/storefront-helpers';

function ShopShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { locale, t, toggleLocale } = useLocale();
  const { user, isHydrating } = useAuth();
  const { storeConfig, itemCount } = useCart();
  const [searchInput, setSearchInput] = useState('');

  const isCustomer = !isHydrating && user?.role === 'CUSTOMER';
  const accountHref = isCustomer ? '/profile' : '/login';
  const badgeDisplay = itemCount > 99 ? '99+' : String(itemCount);
  const cartAriaLabel = formatStorefrontTemplate(t.nav.cartBadgeLabel, { count: itemCount });

  const handleHeaderSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    router.push(q ? `/products?q=${encodeURIComponent(q)}` : '/products');
  };

  const brandName = storeConfig
    ? locale === 'ta'
      ? storeConfig.storeNameTa
      : storeConfig.storeNameEn
    : t.brand.name;

  const deliveryBannerText = storeConfig
    ? !storeConfig.deliveryEnabled
      ? t.storefront.deliveryUnavailable
      : Number(storeConfig.defaultDeliveryFee) === 0
        ? t.storefront.freeDeliveryAlways
        : formatStorefrontTemplate(t.storefront.freeDeliveryBanner, {
            fee: storeConfig.defaultDeliveryFee,
            threshold: storeConfig.freeDeliveryThreshold,
          })
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 pb-16 md:pb-0">
      {/* Top Store Status & Delivery Bar */}
      {storeConfig && (
        <div className="border-b border-emerald-950/10 bg-brand-900 px-3 py-1.5 text-[11px] text-emerald-50 sm:px-6 sm:text-xs">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <span
                className={`h-2 w-2 rounded-full ${
                  storeConfig.isStoreOpen ? 'bg-emerald-400' : 'bg-rose-400'
                }`}
                aria-hidden="true"
              />
              <span>
                {storeConfig.isStoreOpen ? t.storefront.storeOpen : t.storefront.storeClosed}
              </span>
            </span>

            <div className="flex flex-wrap items-center gap-3 text-emerald-100">
              {deliveryBannerText && (
                <span className="inline-flex items-center gap-1">
                  <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{deliveryBannerText}</span>
                </span>
              )}
              {storeConfig.storePickupEnabled && (
                <span className="hidden items-center gap-1 sm:inline-flex">
                  <Store className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.storefront.pickupAvailable}</span>
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-40 border-b border-emerald-900/10 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 py-3 sm:gap-3 sm:px-6">
          <Link href="/" className="flex min-w-0 flex-1 items-center gap-2.5 md:flex-initial">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-800 text-white shadow-sm">
              <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-base font-bold tracking-tight text-brand-900 sm:text-lg">
                {brandName}
              </p>
              <p className="hidden truncate text-xs text-slate-500 sm:block">{t.brand.tagline}</p>
            </div>
          </Link>

          <form
            onSubmit={handleHeaderSearch}
            className="order-3 flex w-full items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 focus-within:border-brand-700 focus-within:bg-white md:order-2 md:max-w-[210px] md:flex-1 lg:max-w-sm xl:max-w-md"
          >
            <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <input
              id="shop-header-search"
              name="q"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t.nav.searchPlaceholder}
              aria-label={t.nav.searchPlaceholder}
              className="min-h-[34px] w-full min-w-0 bg-transparent text-xs outline-none placeholder:text-slate-400 sm:text-sm"
            />
            <button
              type="submit"
              className="min-h-[34px] shrink-0 rounded-lg bg-brand-800 px-3 text-xs font-semibold text-white hover:bg-brand-700"
            >
              {t.storefront.searchButton}
            </button>
          </form>

          <div className="order-2 flex shrink-0 items-center gap-1.5 sm:gap-2 md:order-3">
            <nav className="hidden items-center gap-3 pr-1 text-sm font-semibold text-slate-700 md:flex lg:gap-5 lg:pr-2">
              <Link
                href="/"
                className={pathname === '/' ? 'text-brand-800' : 'hover:text-brand-700'}
              >
                {t.nav.home}
              </Link>
              <Link
                href="/products"
                className={
                  pathname.startsWith('/products') ? 'text-brand-800' : 'hover:text-brand-700'
                }
              >
                {t.nav.products}
              </Link>
              {isCustomer && (
                <>
                  <Link
                    href="/orders"
                    className={
                      pathname.startsWith('/orders') ? 'text-brand-800' : 'hover:text-brand-700'
                    }
                  >
                    {t.nav.orders}
                  </Link>
                  <Link
                    href="/addresses"
                    className={`hidden lg:inline ${
                      pathname === '/addresses' ? 'text-brand-800' : 'hover:text-brand-700'
                    }`}
                  >
                    {t.nav.addresses}
                  </Link>
                </>
              )}
            </nav>

            <Link
              href="/cart"
              aria-label={cartAriaLabel}
              className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition sm:px-3 sm:text-sm ${
                pathname === '/cart'
                  ? 'border-brand-800 bg-emerald-50 text-brand-900'
                  : 'border-slate-200 bg-white text-slate-800 hover:border-brand-600 hover:text-brand-800'
              }`}
            >
              <ShoppingCart className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
              <span className="hidden xl:inline">{t.nav.cart}</span>
              {itemCount > 0 && (
                <span
                  data-testid="header-cart-count"
                  className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-brand-800 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white tabular-nums-inr"
                >
                  {badgeDisplay}
                </span>
              )}
            </Link>

            {isCustomer ? (
              <Link
                href="/profile"
                aria-label={t.nav.profile}
                className="hidden min-h-[42px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 text-sm font-semibold text-brand-900 transition hover:bg-emerald-100 md:inline-flex lg:px-3"
              >
                <User className="h-4 w-4 text-brand-700" aria-hidden="true" />
                <span className="hidden max-w-[110px] truncate lg:inline">{user.fullName}</span>
              </Link>
            ) : (
              <Link
                href="/login"
                className="hidden min-h-[42px] items-center rounded-xl bg-brand-800 px-3.5 text-sm font-semibold text-white transition hover:bg-brand-700 md:inline-flex"
              >
                {t.nav.signIn}
              </Link>
            )}

            <button
              type="button"
              onClick={toggleLocale}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 transition hover:border-brand-600 hover:text-brand-800 sm:px-3 sm:text-sm"
              aria-label="Switch language"
            >
              <Globe className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
              <span>{t.nav.language}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-5 sm:px-6 sm:py-8">{children}</main>

      <footer className="border-t border-slate-200 bg-white py-8 text-xs text-slate-600">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-3 sm:grid-cols-3 sm:px-6">
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-900">{t.storefront.footerShopHeading}</p>
            <ul className="space-y-1.5">
              <li>
                <Link href="/" className="hover:text-brand-800 hover:underline">
                  {t.nav.home}
                </Link>
              </li>
              <li>
                <Link href="/products" className="hover:text-brand-800 hover:underline">
                  {t.nav.products}
                </Link>
              </li>
              <li>
                <Link href="/cart" className="hover:text-brand-800 hover:underline">
                  {t.nav.cart}
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-900">{t.storefront.footerAccountHeading}</p>
            <ul className="space-y-1.5">
              <li>
                <Link href={accountHref} className="hover:text-brand-800 hover:underline">
                  {isCustomer ? t.nav.profile : t.nav.signIn}
                </Link>
              </li>
              {!isCustomer && (
                <li>
                  <Link href="/register" className="hover:text-brand-800 hover:underline">
                    {t.nav.register}
                  </Link>
                </li>
              )}
              {isCustomer && (
                <>
                  <li>
                    <Link href="/orders" className="hover:text-brand-800 hover:underline">
                      {t.orders.pageTitle}
                    </Link>
                  </li>
                  <li>
                    <Link href="/addresses" className="hover:text-brand-800 hover:underline">
                      {t.nav.addresses}
                    </Link>
                  </li>
                </>
              )}
            </ul>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-900">{t.storefront.footerStoreHeading}</p>
            <p className="font-semibold text-slate-800">{brandName}</p>
            {storeConfig?.address && <p>{storeConfig.address}</p>}
            {storeConfig?.phone && <p>{storeConfig.phone}</p>}
            {deliveryBannerText && <p className="text-brand-800">{deliveryBannerText}</p>}
          </div>
        </div>

        <div className="mx-auto mt-6 max-w-7xl border-t border-slate-100 px-3 pt-4 text-center text-xs text-slate-500 sm:px-6">
          {t.footer.rights}
        </div>
      </footer>

      <nav
        aria-label="Mobile Store Navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white md:hidden"
      >
        <Link
          href="/"
          className={`flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-semibold sm:text-[11px] ${
            pathname === '/' ? 'text-brand-800' : 'text-slate-600'
          }`}
        >
          <Home className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="max-w-full truncate">{t.nav.home}</span>
        </Link>
        <Link
          href="/products"
          className={`flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-semibold sm:text-[11px] ${
            pathname.startsWith('/products') ? 'text-brand-800' : 'text-slate-600'
          }`}
        >
          <LayoutGrid className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="max-w-full truncate">{t.nav.products}</span>
        </Link>
        <Link
          href="/cart"
          aria-label={cartAriaLabel}
          className={`relative flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-semibold sm:text-[11px] ${
            pathname === '/cart' ? 'text-brand-800' : 'text-slate-600'
          }`}
        >
          <span className="relative inline-flex">
            <ShoppingCart className="h-5 w-5 shrink-0" aria-hidden="true" />
            {itemCount > 0 && (
              <span
                data-testid="mobile-cart-count"
                className="absolute -right-2.5 -top-1.5 inline-flex min-w-[16px] items-center justify-center rounded-full bg-brand-800 px-1 py-0.5 text-[9px] font-bold leading-none text-white tabular-nums-inr"
              >
                {badgeDisplay}
              </span>
            )}
          </span>
          <span className="max-w-full truncate">{t.nav.cart}</span>
        </Link>
        <Link
          href={isCustomer ? '/orders' : '/login?redirect=%2Forders'}
          className={`flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-semibold sm:text-[11px] ${
            pathname.startsWith('/orders') ? 'text-brand-800' : 'text-slate-600'
          }`}
        >
          <Package className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="max-w-full truncate">{t.nav.orders}</span>
        </Link>
        <Link
          href={accountHref}
          className="flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-semibold text-slate-700 hover:text-brand-800 sm:text-[11px]"
        >
          <User className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="max-w-full truncate">{isCustomer ? t.nav.profile : t.nav.signIn}</span>
        </Link>
      </nav>
    </div>
  );
}

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <CartProvider>
      <ShopShell>{children}</ShopShell>
    </CartProvider>
  );
}
