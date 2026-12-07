import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PosProductLookupDto } from '@grand-market/shared';
import enMessages from '../../messages/en.json';
import {
  addProductToPosDraft,
  buildPosHistoryQueryString,
  buildPosReturnHistoryQueryString,
  buildPosShiftListQueryString,
  canAccessPosRole,
  canOverridePosRefund,
  canViewAllPosBills,
  canVoidPosBills,
  formatPosHeldBillStatusLabel,
  formatPosPaymentStatusLabel,
  formatPosProductName,
  formatPosRefundStatusLabel,
  formatPosReturnDispositionLabel,
  formatPosShiftStatusLabel,
  generatePosIdempotencyKey,
  generatePosReturnIdempotencyKey,
  getAuthorizedPosDiscountCap,
  POS_BILLING_PAYMENT_METHODS,
  stepPosDraftLineQuantity,
  updatePosDraftLineQuantity,
} from './pos-helpers';

const PACKAGED: PosProductLookupDto = {
  id: '11111111-1111-4111-8111-111111111111',
  sku: 'OIL-1L',
  barcode: '8901234567890',
  slug: 'groundnut-oil-1l',
  nameEn: 'Groundnut Oil 1L',
  nameTa: 'கடலை எண்ணெய் 1லி',
  brand: 'Grand Pure',
  productType: 'PACKAGED',
  unitType: 'LITRE',
  unitLabel: '1 L',
  allowDecimalQty: false,
  minOrderQty: '1.000',
  qtyStep: '1.000',
  mrp: '320.00',
  sellingPrice: '280.00',
  gstRatePercent: '18.00',
  isTaxInclusive: false,
  stockQty: '2.000',
  inStock: true,
  category: {
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'oils',
    nameEn: 'Oils',
    nameTa: 'எண்ணெய்',
  },
};

const LOOSE: PosProductLookupDto = {
  ...PACKAGED,
  id: '33333333-3333-4333-8333-333333333333',
  sku: 'DAL-1KG',
  barcode: null,
  slug: 'toor-dal',
  nameEn: 'Toor Dal',
  nameTa: 'துவரம் பருப்பு',
  productType: 'LOOSE_WEIGHT',
  unitType: 'KG',
  unitLabel: 'kg',
  allowDecimalQty: true,
  minOrderQty: '0.250',
  qtyStep: '0.250',
  stockQty: '1.000',
};

describe('POS frontend billing & authorization helpers', () => {
  it('enforces POS role gating and permission scope checks', () => {
    assert.equal(canAccessPosRole('BILLING_STAFF'), true);
    assert.equal(canAccessPosRole('ADMIN'), true);
    assert.equal(canAccessPosRole('CUSTOMER'), false);
    assert.equal(canAccessPosRole(undefined), false);

    assert.equal(canViewAllPosBills(['pos:billing:history:own']), false);
    assert.equal(canViewAllPosBills(['pos:billing:history:own', 'pos:billing:history:all']), true);
  });

  it('adds packaged integer and loose decimal products while blocking invalid qty or over-stocking', () => {
    const posMsg = enMessages.pos;
    assert.equal(formatPosProductName(PACKAGED, 'ta'), 'கடலை எண்ணெய் 1லி');

    // Out-of-stock rejected cleanly
    const oosRes = addProductToPosDraft(
      [],
      { ...PACKAGED, inStock: false, stockQty: '0.000' },
      posMsg,
    );
    assert.equal(oosRes.ok, false);

    // Add packaged qty 1 -> 2 -> blocks 3 (exceeds stock 2)
    const add1 = addProductToPosDraft([], PACKAGED, posMsg);
    assert.equal(add1.ok, true);
    if (!add1.ok) return;
    assert.equal(add1.nextDraft[0]?.quantity, '1.000');

    const add2 = addProductToPosDraft(add1.nextDraft, PACKAGED, posMsg);
    assert.equal(add2.ok, true);
    if (!add2.ok) return;
    assert.equal(add2.nextDraft[0]?.quantity, '2.000');

    const add3 = addProductToPosDraft(add2.nextDraft, PACKAGED, posMsg);
    assert.equal(add3.ok, false);

    // Reject fractional packaged manual update
    assert.equal(updatePosDraftLineQuantity(add2.nextDraft, PACKAGED.id, '1.5', posMsg).ok, false);

    // Add loose weight and step cleanly
    const loose1 = addProductToPosDraft(add2.nextDraft, LOOSE, posMsg);
    assert.equal(loose1.ok, true);
    if (!loose1.ok) return;
    const looseLine = loose1.nextDraft.find((l) => l.product.id === LOOSE.id)!;
    assert.equal(looseLine.quantity, '0.250');
    assert.equal(stepPosDraftLineQuantity(looseLine, 1), '0.500');
  });

  it('builds billing history query parameters & Phase 5.2 helpers cleanly', () => {
    const posMsg = enMessages.pos;
    assert.equal(
      buildPosHistoryQueryString({
        page: 2,
        limit: 15,
        invoiceNumber: 'INV-100',
        status: 'COMPLETED',
        paymentMethod: 'UPI',
      }),
      'page=2&limit=15&invoiceNumber=INV-100&status=COMPLETED&paymentMethod=UPI',
    );

    assert.deepEqual([...POS_BILLING_PAYMENT_METHODS], ['CASH', 'CARD', 'UPI']);
    assert.equal(formatPosPaymentStatusLabel('PAID', posMsg), posMsg.paymentStatusPaid);
    assert.equal(formatPosPaymentStatusLabel('PENDING', posMsg), posMsg.paymentStatusPending);
    assert.equal(formatPosHeldBillStatusLabel('HELD', posMsg), posMsg.heldStatusHeld);
    assert.equal(formatPosShiftStatusLabel('OPEN', posMsg), posMsg.shiftStatusOpen);
    assert.ok(
      buildPosShiftListQueryString({ page: 1, limit: 10, status: 'OPEN' }).includes('status=OPEN'),
    );

    const k1 = generatePosIdempotencyKey();
    const k2 = generatePosIdempotencyKey();
    assert.ok(k1.startsWith('pos-') && k1.length >= 12);
    assert.notEqual(k1, k2);

    assert.equal(
      getAuthorizedPosDiscountCap({
        role: 'BILLING_STAFF',
        store: { maxPosStaffDiscountPercent: '10.00', maxPosDiscountPercent: '25.00' },
      } as never),
      '10.00',
    );
    assert.equal(
      getAuthorizedPosDiscountCap({
        role: 'ADMIN',
        store: { maxPosStaffDiscountPercent: '10.00', maxPosDiscountPercent: '25.00' },
      } as never),
      '25.00',
    );

    assert.equal(canVoidPosBills(['pos:return:create']), false);
    assert.equal(canVoidPosBills(['pos:bill:void']), true);
    assert.equal(canOverridePosRefund(['pos:refund:override']), true);
    assert.equal(
      formatPosReturnDispositionLabel('QUARANTINED', posMsg),
      posMsg.dispositionQuarantined,
    );
    assert.equal(formatPosRefundStatusLabel('PENDING', posMsg), posMsg.refundStatusPending);
    assert.ok(
      buildPosReturnHistoryQueryString({
        page: 1,
        limit: 10,
        disposition: 'DAMAGED',
        invoiceNumber: 'GM-POS',
      }).includes('disposition=DAMAGED'),
    );
    const rk = generatePosReturnIdempotencyKey();
    assert.ok(rk.startsWith('ret-'));
  });
});
