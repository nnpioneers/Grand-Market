import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../../app';
import { prisma } from '../../config/prisma';

describe('Public Storefront Config API Integration Tests (PostgreSQL)', () => {
  const app = createApp();
  let originalRowExists = false;

  before(async () => {
    const existing = await prisma.storeSetting.findUnique({ where: { id: 1 } });
    originalRowExists = Boolean(existing);
    if (!existing) {
      await prisma.storeSetting.create({
        data: { id: 1 },
      });
    }
  });

  after(async () => {
    if (!originalRowExists) {
      await prisma.storeSetting.deleteMany({ where: { id: 1 } });
    }
  });

  it('returns public StoreSetting delivery & pickup thresholds without exposing internal admin fields', async () => {
    const res = await request(app).get('/api/v1/store/config');

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);

    const cfg = res.body.data.config;
    assert.equal(typeof cfg.storeNameEn, 'string');
    assert.equal(typeof cfg.storeNameTa, 'string');
    assert.equal(cfg.currencyCode, 'INR');
    assert.equal(cfg.currencySymbol, '₹');
    assert.equal(typeof cfg.deliveryEnabled, 'boolean');
    assert.equal(typeof cfg.storePickupEnabled, 'boolean');
    assert.match(cfg.defaultDeliveryFee, /^\d+\.\d{2}$/);
    assert.match(cfg.freeDeliveryThreshold, /^\d+\.\d{2}$/);
    assert.equal(typeof cfg.isStoreOpen, 'boolean');

    // Internal admin/receipt fields must never leak via public config
    assert.equal('nearExpiryAlertDays' in cfg, false);
    assert.equal('updatedByUserId' in cfg, false);
    assert.equal('gstin' in cfg, false);
    assert.equal('receiptHeader' in cfg, false);
    assert.equal('receiptFooter' in cfg, false);
  });
});
