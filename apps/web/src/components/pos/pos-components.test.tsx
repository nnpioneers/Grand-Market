import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PosStaffSessionDto } from '@grand-market/shared';
import enMessages from '../../../messages/en.json';
import taMessages from '../../../messages/ta.json';
import PosHeldBillsPage from '../../app/(pos)/pos/held/page';
import PosShiftsPage from '../../app/(pos)/pos/shifts/page';
import { AuthProvider } from '../../lib/auth-context';
import { LocaleProvider } from '../../lib/i18n-context';
import { PosSessionProvider } from '../../lib/pos-session-context';
import { PosBillingWorkspace } from './PosBillingWorkspace';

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
    gstin: '33AAACG1234F1Z5',
    currencyCode: 'INR',
    currencySymbol: '₹',
    isStoreOpen: true,
    receiptHeader: 'Thank you!',
    receiptFooter: 'Visit again!',
  },
  permissions: [
    'pos:session:read',
    'pos:catalog:read',
    'pos:billing:preview',
    'pos:billing:create',
    'pos:billing:history:own',
    'pos:shift:manage',
  ],
};

describe('POS Foundation React SSR, bilingual parity & shell safety checks', () => {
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

  it('renders PosBillingWorkspace cleanly in English & Tamil with barcode input, empty draft & honest Phase 5.1 notice', () => {
    const htmlEn = renderToStaticMarkup(
      React.createElement(PosBillingWorkspace, {
        staff: SAMPLE_STAFF,
        locale: 'en',
        posMsg: enMessages.pos,
        authFetch: async () => ({ status: 200, body: { success: true } }),
      }),
    );

    assert.ok(htmlEn.includes('Cashier Priya'));
    assert.ok(htmlEn.includes('Counter 1'));
    assert.ok(htmlEn.includes('pos-barcode-input'));
    assert.ok(htmlEn.includes(enMessages.pos.emptyCartTitle));
    assert.ok(htmlEn.includes(enMessages.pos.settlementLockedTitle));

    const htmlTa = renderToStaticMarkup(
      React.createElement(PosBillingWorkspace, {
        staff: SAMPLE_STAFF,
        locale: 'ta',
        posMsg: taMessages.pos,
        authFetch: async () => ({ status: 200, body: { success: true } }),
      }),
    );
    assert.ok(htmlTa.includes(taMessages.pos.emptyCartTitle));
    assert.ok(htmlTa.includes(taMessages.pos.billSummaryHeading));
  });

  it('renders PosHeldBillsPage and PosShiftsPage deterministically on SSR without hydration errors', () => {
    const heldHtml = renderToStaticMarkup(
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(
          AuthProvider,
          null,
          React.createElement(PosSessionProvider, null, React.createElement(PosHeldBillsPage)),
        ),
      ),
    );
    assert.ok(heldHtml.includes(enMessages.pos.heldUpcomingTitle));

    const shiftsHtml = renderToStaticMarkup(
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(
          AuthProvider,
          null,
          React.createElement(PosSessionProvider, null, React.createElement(PosShiftsPage)),
        ),
      ),
    );
    assert.ok(shiftsHtml.includes(enMessages.pos.shiftsUpcomingTitle.replaceAll('&', '&amp;')));
  });
});
