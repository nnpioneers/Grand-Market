import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PosReceiptDto, PosReturnDto, PosStaffSessionDto } from '@grand-market/shared';
import enMessages from '../../../messages/en.json';
import taMessages from '../../../messages/ta.json';
import { PosBillingWorkspace } from './PosBillingWorkspace';
import { PosHeldBillsView } from './PosHeldBillsView';
import { PosReceiptView } from './PosReceiptView';
import { PosReturnReceiptView } from './PosReturnReceiptView';
import { PosReturnsWorkspace } from './PosReturnsWorkspace';
import { PosShiftManager } from './PosShiftManager';

const SAMPLE_STAFF: PosStaffSessionDto = {
  id: '11111111-1111-4111-8111-111111111111',
  fullName: 'Cashier Priya',
  email: 'priya@grandmarket.local',
  phone: '9876543210',
  role: 'BILLING_STAFF',
  isActive: true,
  employeeProfile: {
    employeeCode: 'POS-01',
    designation: 'Senior Cashier',
    assignedCounter: 'Counter 1',
  },
  activeShift: null,
  store: {
    storeNameEn: 'Grand Market',
    storeNameTa: 'கிராண்ட் மார்க்கெட்',
    address: '42 Bazaar Street, Chennai',
    phone: '044-23456789',
    gstin: '33AAACG1234F1Z5',
    currencyCode: 'INR',
    currencySymbol: '₹',
    isStoreOpen: true,
    receiptHeader: 'Fresh Groceries Daily',
    receiptFooter: 'Visit again!',
    maxPosStaffDiscountPercent: '10.00',
    maxPosDiscountPercent: '25.00',
  },
  permissions: [
    'pos:session:read',
    'pos:catalog:read',
    'pos:billing:preview',
    'pos:billing:create',
    'pos:billing:discount',
    'pos:billing:history:own',
    'pos:shift:manage',
    'pos:cash_movement:manage',
    'pos:held:manage',
    'pos:receipt:reprint',
  ],
};

const SAMPLE_RECEIPT: PosReceiptDto = {
  store: SAMPLE_STAFF.store,
  printedAt: '2026-12-07T12:00:00.000Z',
  sale: {
    id: '22222222-2222-4222-8222-222222222222',
    invoiceNumber: 'GM-POS-20261207-ABC123',
    shiftId: '33333333-3333-4333-8333-333333333333',
    counterName: 'Counter 1',
    cashierId: SAMPLE_STAFF.id,
    cashierName: 'Cashier Priya',
    customerId: null,
    subtotal: '171.43',
    discountType: 'NONE',
    discountValue: '0.00',
    discountAmount: '0.00',
    cgstAmount: '4.29',
    sgstAmount: '4.28',
    taxAmount: '8.57',
    roundOff: '0.00',
    totalAmount: '180.00',
    paymentMethod: 'CASH',
    paymentStatus: 'PAID',
    cashReceived: '200.00',
    changeGiven: '20.00',
    status: 'COMPLETED',
    itemCount: 1,
    createdAt: '2026-12-07T11:59:00.000Z',
    items: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        productId: '55555555-5555-4555-8555-555555555555',
        barcodeSnapshot: '8901234567890',
        nameSnapshot: 'Sesame Oil 500ml',
        unitSnapshot: '500 ml',
        quantity: '1.000',
        unitPrice: '180.00',
        discountAmount: '0.00',
        isTaxInclusive: true,
        gstRatePercent: '5.00',
        baseAmount: '171.43',
        cgstAmount: '4.29',
        sgstAmount: '4.28',
        taxAmount: '8.57',
        lineTotal: '180.00',
      },
    ],
  },
};

const noopAuthFetch = async () => ({ status: 200, body: { success: true } });

describe('POS React SSR, bilingual parity & Phase 5.2 UI components checks', () => {
  it('enforces exact EN and TA dictionary key parity across the pos namespace', () => {
    const enKeys = Object.keys(enMessages.pos).sort();
    const taKeys = Object.keys(taMessages.pos).sort();
    assert.deepEqual(enKeys, taKeys);

    for (const k of enKeys) {
      const enVal = enMessages.pos[k as keyof typeof enMessages.pos];
      const taVal = taMessages.pos[k as keyof typeof taMessages.pos];
      assert.ok(typeof enVal === 'string' && enVal.trim().length > 0, `Empty en.pos.${k}`);
      assert.ok(typeof taVal === 'string' && taVal.trim().length > 0, `Empty ta.pos.${k}`);
    }
  });

  it('renders PosBillingWorkspace cleanly in EN & TA with shift warning, hold & settle actions', () => {
    const htmlEn = renderToStaticMarkup(
      React.createElement(PosBillingWorkspace, {
        staff: SAMPLE_STAFF,
        locale: 'en',
        posMsg: enMessages.pos,
        authFetch: noopAuthFetch,
      }),
    );

    assert.ok(htmlEn.includes('Cashier Priya'));
    assert.ok(htmlEn.includes('Counter 1'));
    assert.ok(htmlEn.includes('pos-barcode-input'));
    assert.ok(htmlEn.includes(enMessages.pos.emptyCartTitle));
    assert.ok(htmlEn.includes(enMessages.pos.holdBillButton));
    assert.ok(htmlEn.includes(enMessages.pos.completeBillButton.replaceAll('&', '&amp;')));
    assert.ok(htmlEn.includes(enMessages.pos.noActiveShiftAlert));

    const htmlTa = renderToStaticMarkup(
      React.createElement(PosBillingWorkspace, {
        staff: SAMPLE_STAFF,
        locale: 'ta',
        posMsg: taMessages.pos,
        authFetch: noopAuthFetch,
      }),
    );
    assert.ok(htmlTa.includes(taMessages.pos.emptyCartTitle));
    assert.ok(htmlTa.includes(taMessages.pos.holdBillButton));
  });

  it('renders PosShiftManager, PosHeldBillsView & PosReceiptView cleanly in EN & TA without hydration drift', () => {
    const shiftHtml = renderToStaticMarkup(
      React.createElement(PosShiftManager, {
        staff: {
          ...SAMPLE_STAFF,
          activeShift: {
            id: '33333333-3333-4333-8333-333333333333',
            cashierId: SAMPLE_STAFF.id,
            cashierName: SAMPLE_STAFF.fullName,
            counterName: 'Counter 1',
            openingCash: '1000.00',
            cashSalesTotal: '350.00',
            nonCashSalesTotal: '90.00',
            cashInTotal: '200.00',
            cashOutTotal: '50.00',
            refundsTotal: '0.00',
            currentExpectedCash: '1500.00',
            expectedCash: null,
            countedCash: null,
            variance: null,
            closingNote: null,
            status: 'OPEN',
            heldBillsCount: 1,
            salesCount: 2,
            openedAt: '2026-12-07T09:00:00.000Z',
            closedAt: null,
          },
        },
        locale: 'en',
        posMsg: enMessages.pos,
        authFetch: noopAuthFetch,
        onShiftChanged: async () => undefined,
      }),
    );
    assert.ok(shiftHtml.includes('1,500.00'));
    assert.ok(shiftHtml.includes(enMessages.pos.closeShiftButton));
    assert.ok(shiftHtml.includes(enMessages.pos.manageHeldLink));

    const heldHtml = renderToStaticMarkup(
      React.createElement(PosHeldBillsView, {
        locale: 'ta',
        posMsg: taMessages.pos,
        authFetch: noopAuthFetch,
        onResumeBill: () => undefined,
        onHeldChanged: async () => undefined,
      }),
    );
    assert.ok(heldHtml.includes(taMessages.pos.heldTitle));

    const receiptHtml = renderToStaticMarkup(
      React.createElement(PosReceiptView, {
        receipt: SAMPLE_RECEIPT,
        locale: 'en',
        posMsg: enMessages.pos,
        authFetch: noopAuthFetch,
      }),
    );
    assert.ok(receiptHtml.includes('GM-POS-20261207-ABC123'));
    assert.ok(receiptHtml.includes('33AAACG1234F1Z5'));
    assert.ok(receiptHtml.includes('Sesame Oil 500ml'));
    assert.ok(receiptHtml.includes('20.00'));
    assert.ok(receiptHtml.includes(enMessages.pos.receiptPrintButton));

    const returnsHtmlEn = renderToStaticMarkup(
      React.createElement(PosReturnsWorkspace, {
        staff: SAMPLE_STAFF,
        locale: 'en',
        posMsg: enMessages.pos,
        authFetch: noopAuthFetch,
      }),
    );
    assert.ok(returnsHtmlEn.includes(enMessages.pos.returnsTitle.replaceAll('&', '&amp;')));
    assert.ok(returnsHtmlEn.includes(enMessages.pos.returnLookupButton));

    const sampleReturn: PosReturnDto = {
      id: '66666666-6666-4666-8666-666666666666',
      returnNumber: 'GM-RET-20261207-RET123',
      posSaleId: SAMPLE_RECEIPT.sale.id,
      invoiceNumber: SAMPLE_RECEIPT.sale.invoiceNumber,
      shiftId: SAMPLE_RECEIPT.sale.shiftId,
      processedByUserId: SAMPLE_STAFF.id,
      processedByName: SAMPLE_STAFF.fullName,
      reason: 'Leaking oil cap',
      subtotal: '171.43',
      discountAmount: '0.00',
      cgstAmount: '4.29',
      sgstAmount: '4.28',
      taxAmount: '8.57',
      totalRefundAmount: '180.00',
      status: 'COMPLETED',
      itemCount: 1,
      originalPaymentMethod: 'CASH',
      originalPaymentStatus: 'PAID',
      store: SAMPLE_STAFF.store,
      createdAt: '2026-12-07T12:15:00.000Z',
      refund: {
        id: '77777777-7777-4777-8777-777777777777',
        refundNumber: 'GM-RFN-20261207-RFN123',
        posSaleId: SAMPLE_RECEIPT.sale.id,
        posReturnId: '66666666-6666-4666-8666-666666666666',
        shiftId: SAMPLE_RECEIPT.sale.shiftId,
        processedByUserId: SAMPLE_STAFF.id,
        processedByName: SAMPLE_STAFF.fullName,
        method: 'CASH',
        amount: '180.00',
        status: 'COMPLETED',
        reason: 'Leaking oil cap',
        gatewayReference: null,
        adminOverrideUsed: false,
        processedAt: '2026-12-07T12:15:00.000Z',
        createdAt: '2026-12-07T12:15:00.000Z',
      },
      items: [
        {
          id: '88888888-8888-4888-8888-888888888888',
          posSaleItemId: SAMPLE_RECEIPT.sale.items[0]!.id,
          productId: SAMPLE_RECEIPT.sale.items[0]!.productId,
          nameSnapshot: 'Sesame Oil 500ml',
          unitSnapshot: '500 ml',
          quantity: '1.000',
          unitPrice: '180.00',
          discountAmount: '0.00',
          baseAmount: '171.43',
          cgstAmount: '4.29',
          sgstAmount: '4.28',
          taxAmount: '8.57',
          lineRefundTotal: '180.00',
          disposition: 'DAMAGED',
          dispositionNote: 'Seal cracked',
          restoredQty: '0.000',
          nonSellableQty: '1.000',
        },
      ],
    };

    const returnReceiptHtmlTa = renderToStaticMarkup(
      React.createElement(PosReturnReceiptView, {
        posReturn: sampleReturn,
        locale: 'ta',
        posMsg: taMessages.pos,
      }),
    );
    assert.ok(returnReceiptHtmlTa.includes('GM-RET-20261207-RET123'));
    assert.ok(returnReceiptHtmlTa.includes(taMessages.pos.dispositionDamaged));
    assert.ok(returnReceiptHtmlTa.includes(taMessages.pos.returnReceiptPrintButton));
  });
});
