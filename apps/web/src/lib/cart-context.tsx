'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  validateProductQuantity,
  type CartDto,
  type FulfillmentType,
  type PublicProductDto,
  type StorePublicConfigDto,
} from '@grand-market/shared';
import { apiFetch } from './api-client';
import { useAuth } from './auth-context';
import {
  buildGuestCartDto,
  CART_UPDATED_EVENT,
  clearGuestCart,
  createSingleFlightCartMerger,
  readSanitizedGuestCart,
  removeGuestCartItem,
  setGuestCartItemQuantity,
  type GuestCartMergeResult,
  type UnavailableGuestCartItem,
} from './cart-helpers';
import { useLocale } from './i18n-context';
import { GUEST_CART_STORAGE_KEY } from './storefront-helpers';

export interface MergeNoticeInfo {
  mergedCount: number;
  adjustedCount: number;
}

export interface CartContextValue {
  cart: CartDto | null;
  unavailableGuestItems: UnavailableGuestCartItem[];
  storeConfig: StorePublicConfigDto | null;
  fulfillmentType: FulfillmentType;
  setFulfillmentType: (next: FulfillmentType) => void;
  itemCount: number;
  isCustomer: boolean;
  isLoading: boolean;
  isMerging: boolean;
  isClearing: boolean;
  busyProductIds: Record<string, boolean>;
  error: string | null;
  mergeNotice: MergeNoticeInfo | null;
  dismissMergeNotice: () => void;
  refreshCart: (overrideFulfillment?: FulfillmentType) => Promise<void>;
  setItemQuantity: (
    product: PublicProductDto,
    rawQuantity: string,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  removeItem: (productId: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  removeUnavailableGuestItem: (productId: string) => void;
  clearAll: () => Promise<{ ok: true } | { ok: false; error: string }>;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user, isHydrating, authFetch } = useAuth();
  const { t } = useLocale();
  const msg = t.storefront;
  const cartMsg = t.cart;

  const [hasMounted, setHasMounted] = useState(false);
  const [storeConfig, setStoreConfig] = useState<StorePublicConfigDto | null>(null);
  const [fulfillmentType, setFulfillmentTypeState] = useState<FulfillmentType>('HOME_DELIVERY');
  const [cart, setCart] = useState<CartDto | null>(null);
  const [unavailableGuestItems, setUnavailableGuestItems] = useState<UnavailableGuestCartItem[]>(
    [],
  );
  const [guestEntryCount, setGuestEntryCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isMerging, setIsMerging] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [busyProductIds, setBusyProductIds] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [mergeNotice, setMergeNotice] = useState<MergeNoticeInfo | null>(null);

  const mergerRef = useRef(createSingleFlightCartMerger());
  const prevUserIdRef = useRef<string | null>(null);
  const storeConfigRef = useRef<StorePublicConfigDto | null>(null);
  const productCacheRef = useRef<Map<string, PublicProductDto>>(new Map());
  const fulfillmentRef = useRef<FulfillmentType>('HOME_DELIVERY');

  const isCustomer = !isHydrating && user?.role === 'CUSTOMER';
  const customerId = isCustomer && user ? user.id : null;

  useEffect(() => {
    setHasMounted(true);
  }, []);

  const ensureStoreConfig = useCallback(async (): Promise<StorePublicConfigDto | null> => {
    if (storeConfigRef.current) {
      return storeConfigRef.current;
    }
    try {
      const { body } = await apiFetch<{ config: StorePublicConfigDto }>('/store/config');
      if (body.success && body.data?.config) {
        const cfg = body.data.config;
        storeConfigRef.current = cfg;
        setStoreConfig(cfg);
        if (!cfg.deliveryEnabled && cfg.storePickupEnabled) {
          fulfillmentRef.current = 'STORE_PICKUP';
          setFulfillmentTypeState('STORE_PICKUP');
        }
        return cfg;
      }
    } catch {
      // Fall through cleanly with null config
    }
    return storeConfigRef.current;
  }, []);

  const loadGuestCart = useCallback(
    async (overrideFulfillment?: FulfillmentType) => {
      const entries = readSanitizedGuestCart();
      setGuestEntryCount(entries.length);
      const cfg = await ensureStoreConfig();
      const targetFulfillment = overrideFulfillment ?? fulfillmentRef.current;

      if (entries.length === 0) {
        setUnavailableGuestItems([]);
        setCart(buildGuestCartDto([], [], cfg, targetFulfillment).cart);
        setError(null);
        return;
      }

      const idsParam = entries.map((e) => e.productId).join(',');
      const { status, body } = await apiFetch<PublicProductDto[]>(
        `/store/products?ids=${encodeURIComponent(idsParam)}&limit=100`,
      );

      if (status !== 200 || !body.success || !Array.isArray(body.data)) {
        // Retry fallback using cached products if available, still flagging load error
        const cached = [...productCacheRef.current.values()];
        if (cached.length > 0) {
          const fallback = buildGuestCartDto(entries, cached, cfg, targetFulfillment);
          setCart(fallback.cart);
          setUnavailableGuestItems(fallback.unavailableItems);
        }
        setError(cartMsg.loadError);
        return;
      }

      for (const prod of body.data) {
        productCacheRef.current.set(prod.id, prod);
      }

      const hydrated = buildGuestCartDto(entries, body.data, cfg, targetFulfillment);
      setCart(hydrated.cart);
      setUnavailableGuestItems(hydrated.unavailableItems);
      setError(null);
    },
    [ensureStoreConfig, cartMsg.loadError],
  );

  const loadCustomerCart = useCallback(
    async (targetCustomerId: string, overrideFulfillment?: FulfillmentType) => {
      await ensureStoreConfig();
      const targetFulfillment = overrideFulfillment ?? fulfillmentRef.current;

      // Merge local guest items first if present (single-flight deduplicated)
      const guestEntries = readSanitizedGuestCart();
      if (guestEntries.length > 0) {
        setIsMerging(true);
        try {
          const outcome = await mergerRef.current.merge({
            userId: targetCustomerId,
            authFetch,
          });

          if (outcome.status === 'merged') {
            setGuestEntryCount(0);
            setUnavailableGuestItems([]);
            const resData: GuestCartMergeResult = outcome.data;
            if (resData.mergedCount > 0 || resData.adjustments.length > 0) {
              setMergeNotice({
                mergedCount: resData.mergedCount,
                adjustedCount: resData.adjustments.length,
              });
            }
            if (targetFulfillment === 'HOME_DELIVERY') {
              setCart(resData.cart);
              setError(null);
              return;
            }
          } else if (outcome.status === 'error') {
            if (outcome.expiredSession) {
              // authFetch transitioned session cleanly back to guest; preserve guest items
              await loadGuestCart(targetFulfillment);
              return;
            }
            setError(outcome.message);
          }
        } finally {
          setIsMerging(false);
        }
      }

      const { status, body } = await authFetch<{ cart: CartDto }>(
        `/customer/cart?fulfillmentType=${encodeURIComponent(targetFulfillment)}`,
      );

      if (status === 401) {
        await loadGuestCart(targetFulfillment);
        return;
      }

      if (!body.success || !body.data?.cart) {
        setError(body.error?.message ?? cartMsg.loadError);
        return;
      }

      setUnavailableGuestItems([]);
      setCart(body.data.cart);
      setError(null);
    },
    [authFetch, ensureStoreConfig, loadGuestCart, cartMsg.loadError],
  );

  const refreshCart = useCallback(
    async (overrideFulfillment?: FulfillmentType) => {
      if (isHydrating) return;
      setIsLoading(true);
      try {
        if (customerId) {
          await loadCustomerCart(customerId, overrideFulfillment);
        } else {
          await loadGuestCart(overrideFulfillment);
        }
      } finally {
        setIsLoading(false);
      }
    },
    [isHydrating, customerId, loadCustomerCart, loadGuestCart],
  );

  // React to hydration completion and login/logout transitions
  useEffect(() => {
    if (isHydrating) return;

    const prevId = prevUserIdRef.current;
    prevUserIdRef.current = customerId;

    if (prevId && !customerId) {
      // Customer logged out: clear server cart snapshot and reset single-flight lock cleanly
      mergerRef.current.reset();
      setCart(null);
      setMergeNotice(null);
    }

    void refreshCart();
  }, [isHydrating, customerId, refreshCart]);

  // Listen for in-tab addToCartAction updates and cross-tab guest localStorage updates
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onCartUpdated = (event: Event) => {
      const custom = event as CustomEvent<{ cart?: CartDto }>;
      if (customerId && custom.detail?.cart && fulfillmentRef.current === 'HOME_DELIVERY') {
        setCart(custom.detail.cart);
        setUnavailableGuestItems([]);
        setError(null);
        return;
      }
      if (!customerId) {
        setGuestEntryCount(readSanitizedGuestCart().length);
      }
      void refreshCart();
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === GUEST_CART_STORAGE_KEY && !customerId) {
        setGuestEntryCount(readSanitizedGuestCart().length);
        void refreshCart();
      }
    };

    window.addEventListener(CART_UPDATED_EVENT, onCartUpdated);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CART_UPDATED_EVENT, onCartUpdated);
      window.removeEventListener('storage', onStorage);
    };
  }, [customerId, refreshCart]);

  const setFulfillmentType = useCallback(
    (next: FulfillmentType) => {
      fulfillmentRef.current = next;
      setFulfillmentTypeState(next);
      void refreshCart(next);
    },
    [refreshCart],
  );

  const setItemQuantity = useCallback(
    async (
      product: PublicProductDto,
      rawQuantity: string,
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      const qtyCheck = validateProductQuantity({
        quantity: rawQuantity.trim(),
        allowDecimalQty: product.allowDecimalQty,
        minOrderQty: product.minOrderQty,
        qtyStep: product.qtyStep,
        enforceStep: true,
      });

      if (!qtyCheck.valid || !qtyCheck.normalizedQty) {
        return {
          ok: false,
          error: qtyCheck.errorMessage ?? msg.cartQuantityError,
        };
      }

      setBusyProductIds((prev) => ({ ...prev, [product.id]: true }));
      try {
        if (!customerId) {
          productCacheRef.current.set(product.id, product);
          const guestRes = setGuestCartItemQuantity(product, qtyCheck.normalizedQty, msg);
          if (!guestRes.ok) {
            return guestRes;
          }
          await loadGuestCart();
          return { ok: true };
        }

        const { status, body } = await authFetch<{ cart: CartDto }>('/customer/cart/items', {
          method: 'PUT',
          body: JSON.stringify({
            productId: product.id,
            quantity: qtyCheck.normalizedQty,
          }),
        });

        if (status === 401) {
          return { ok: false, error: cartMsg.sessionExpired };
        }

        if (!body.success || !body.data?.cart) {
          if (status === 409) {
            await loadCustomerCart(customerId);
          }
          return {
            ok: false,
            error: body.error?.message ?? msg.cartQuantityError,
          };
        }

        if (fulfillmentRef.current === 'STORE_PICKUP') {
          await loadCustomerCart(customerId, 'STORE_PICKUP');
        } else {
          setCart(body.data.cart);
        }
        setError(null);
        return { ok: true };
      } catch {
        return { ok: false, error: cartMsg.updateError };
      } finally {
        setBusyProductIds((prev) => ({ ...prev, [product.id]: false }));
      }
    },
    [
      customerId,
      msg,
      cartMsg.sessionExpired,
      cartMsg.updateError,
      authFetch,
      loadGuestCart,
      loadCustomerCart,
    ],
  );

  const removeItem = useCallback(
    async (productId: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      setBusyProductIds((prev) => ({ ...prev, [productId]: true }));
      try {
        if (!customerId) {
          removeGuestCartItem(productId);
          await loadGuestCart();
          return { ok: true };
        }

        const { status, body } = await authFetch<{ cart: CartDto }>(
          `/customer/cart/items/${encodeURIComponent(productId)}`,
          { method: 'DELETE' },
        );

        if (status === 401) {
          return { ok: false, error: cartMsg.sessionExpired };
        }

        if (!body.success || !body.data?.cart) {
          return {
            ok: false,
            error: body.error?.message ?? cartMsg.updateError,
          };
        }

        if (fulfillmentRef.current === 'STORE_PICKUP') {
          await loadCustomerCart(customerId, 'STORE_PICKUP');
        } else {
          setCart(body.data.cart);
        }
        setError(null);
        return { ok: true };
      } catch {
        return { ok: false, error: cartMsg.updateError };
      } finally {
        setBusyProductIds((prev) => ({ ...prev, [productId]: false }));
      }
    },
    [
      customerId,
      cartMsg.sessionExpired,
      cartMsg.updateError,
      authFetch,
      loadGuestCart,
      loadCustomerCart,
    ],
  );

  const removeUnavailableGuestItem = useCallback(
    (productId: string) => {
      if (customerId) return;
      removeGuestCartItem(productId);
      void loadGuestCart();
    },
    [customerId, loadGuestCart],
  );

  const clearAll = useCallback(async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    setIsClearing(true);
    try {
      if (!customerId) {
        clearGuestCart();
        mergerRef.current.reset();
        await loadGuestCart();
        return { ok: true };
      }

      const { status, body } = await authFetch<{ cart: CartDto }>('/customer/cart', {
        method: 'DELETE',
      });

      if (status === 401) {
        return { ok: false, error: cartMsg.sessionExpired };
      }

      if (!body.success || !body.data?.cart) {
        return {
          ok: false,
          error: body.error?.message ?? cartMsg.updateError,
        };
      }

      if (fulfillmentRef.current === 'STORE_PICKUP') {
        await loadCustomerCart(customerId, 'STORE_PICKUP');
      } else {
        setCart(body.data.cart);
      }
      setError(null);
      return { ok: true };
    } catch {
      return { ok: false, error: cartMsg.updateError };
    } finally {
      setIsClearing(false);
    }
  }, [
    customerId,
    cartMsg.sessionExpired,
    cartMsg.updateError,
    authFetch,
    loadGuestCart,
    loadCustomerCart,
  ]);

  const dismissMergeNotice = useCallback(() => {
    setMergeNotice(null);
  }, []);

  const itemCount = useMemo(() => {
    if (!hasMounted) return 0;
    if (customerId) {
      return cart?.items.length ?? 0;
    }
    if (cart) {
      return cart.items.length + unavailableGuestItems.length;
    }
    return guestEntryCount;
  }, [hasMounted, customerId, cart, unavailableGuestItems.length, guestEntryCount]);

  return (
    <CartContext.Provider
      value={{
        cart,
        unavailableGuestItems,
        storeConfig,
        fulfillmentType,
        setFulfillmentType,
        itemCount,
        isCustomer,
        isLoading,
        isMerging,
        isClearing,
        busyProductIds,
        error,
        mergeNotice,
        dismissMergeNotice,
        refreshCart,
        setItemQuantity,
        removeItem,
        removeUnavailableGuestItem,
        clearAll,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within CartProvider');
  }
  return ctx;
}

export function useCartOptional(): CartContextValue | null {
  return useContext(CartContext);
}
