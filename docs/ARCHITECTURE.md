# Grand Market — Architecture & Decisions Record

## Overview

Grand Market is a centralized retail operations platform unifying:

- **Customer Online Storefront** (`apps/web/(shop)`) — Mobile-first, English & Tamil (`en`, `ta`)
- **Supermarket POS Billing Portal** (`apps/web/(pos)`) — Barcode + loose weight billing, thermal receipts
- **Admin Management Portal** (`apps/web/(admin)`) — Catalog, FEFO batch inventory, orders, expenses, P&L

All three portals talk over REST (`/api/v1`) to a single Express.js + TypeScript API (`apps/api`) backed by PostgreSQL 18.4 and Prisma ORM.

## Key Architectural Decision Records (ADRs)

### ADR-001: Unified Next.js App with Isolated Route Groups

- One Next.js App Router application (`apps/web`) serves `(shop)`, `(pos)`, and `(admin)` with distinct root-level route group layouts, navigation shells, and role-based access boundaries.
- Enables single-origin HttpOnly cookie sessions, shared `@grand-market/shared` validation/formatting, and consistent mobile-first Tailwind tokens.

### ADR-002: Decimal-Safe INR & GST Accounting

- All monetary columns use PostgreSQL `DECIMAL(12, 2)`; quantities use `DECIMAL(10, 3)` to support both integer unit SKUs and loose weight items (`0.250 KG`, `0.500 LITRE`).
- All calculations in `packages/shared` use `decimal.js` (`ROUND_HALF_UP`) and compute exact `baseAmount`, `cgstAmount`, `sgstAmount`, `taxAmount`, and `lineTotal` for both GST-inclusive (MRP) and GST-exclusive products across slabs `0%`, `5%`, `12%`, `18%`, and `28%`.

### ADR-003: Centralized Inventory with FEFO Batch Traceability

- Online checkouts and POS sales deduct from a single `Product.stockQty` pool and `ProductBatch` lots inside an ACID PostgreSQL transaction (`SELECT ... FOR UPDATE` ordered deterministically by `productId` and `expiryDate ASC NULLS LAST`).
- Expired batches are automatically excluded from sale allocation; cancellations and POS voids restore stock with compensating `InventoryMovement` ledger entries.

### ADR-004: Payment & OTP Extensibility Without Fake Production Stubs

- Online checkout launches with `COD` and `PAY_AT_STORE` (`STORE_PICKUP`), modeled via `PaymentTransaction` + `PaymentGateway` enum so Razorpay drops in without altering order schemas.
- `OtpVerification` table is provisioned, while `OTP_PROVIDER=disabled` prevents any fake/hardcoded OTP verification in runtime or production logic.

### ADR-005: Idempotent Guest-Cart Merge (`Decimal.max`) Without Inventory Reservation

- Anonymous Shop visitors keep a local guest cart (`productId`, `quantity`) before signing in. Upon login or registration, `POST /api/v1/customer/cart/merge` merges guest lines into the persisted PostgreSQL `Cart` strictly inside a per-user `SELECT ... FROM carts WHERE id = ... FOR UPDATE` transaction without locking or deducting `Product`/`ProductBatch` stock.
- When the same `productId` exists in both the persistent DB cart (`existingQty`) and guest cart (`guestQty`), the merge applies `Decimal.max(existingQty, guestQty)` (for example, `existing = 2` and `guest = 3` becomes `3`, while `existing = 3` and `guest = 2` remains `3`).
- `Decimal.max` guarantees strict idempotency across network retries and concurrent merge calls (zero quantity duplication) without requiring a separate merge-idempotency schema table, while honoring higher newly-selected guest quantities and clamping safely to live `Product.stockQty` and step increments (`minOrderQty`, `qtyStep`).
- All product prices, GST rates, and delivery thresholds are resolved exclusively from PostgreSQL; any client-supplied price or total fields are rejected by `.strict()` schemas.
