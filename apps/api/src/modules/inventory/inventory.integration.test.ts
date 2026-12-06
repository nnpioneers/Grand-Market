import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { BatchStatus, UserRole } from '@prisma/client';
import { toDecimal } from '@grand-market/shared';
import { createApp } from '../../app';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import { hashPassword } from '../../utils/password';
import { InventoryService } from './inventory.service';

function isoDaysFromNow(days: number): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

describe('Centralized Inventory, FEFO Batch/Expiry & Concurrency Tests (PostgreSQL)', () => {
  const runSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const adminEmail = `inv-adm-${runSuffix}@test-gm.local`;
  const staffEmail = `inv-pos-${runSuffix}@test-gm.local`;
  const custEmail = `inv-cust-${runSuffix}@test-gm.local`;

  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdProductIds: string[] = [];

  let adminToken = '';
  let adminUserId = '';
  let staffToken = '';
  let custToken = '';
  let categoryId = '';

  before(async () => {
    const app = createApp();

    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        fullName: 'Inventory Admin',
        passwordHash: await hashPassword('AdminPass123'),
        role: UserRole.ADMIN,
        isActive: true,
        employeeProfile: {
          create: { employeeCode: `INV-ADM-${runSuffix}`, designation: 'Admin' },
        },
      },
    });
    adminUserId = admin.id;
    createdUserIds.push(admin.id);

    const staff = await prisma.user.create({
      data: {
        email: staffEmail,
        fullName: 'Inventory Cashier',
        passwordHash: await hashPassword('StaffPass123'),
        role: UserRole.BILLING_STAFF,
        isActive: true,
        employeeProfile: {
          create: { employeeCode: `INV-POS-${runSuffix}`, designation: 'Cashier' },
        },
      },
    });
    createdUserIds.push(staff.id);

    const custReg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Inventory Customer',
      email: custEmail,
      password: 'CustPass123',
    });
    assert.equal(custReg.status, 201);
    custToken = custReg.body.data.accessToken;
    createdUserIds.push(custReg.body.data.user.id);

    adminToken = (
      await request(app)
        .post('/api/v1/auth/admin/login')
        .send({ identifier: adminEmail, password: 'AdminPass123' })
    ).body.data.accessToken;

    staffToken = (
      await request(app)
        .post('/api/v1/auth/pos/login')
        .send({ identifier: staffEmail, password: 'StaffPass123' })
    ).body.data.accessToken;

    const catRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: `inv-cat-${runSuffix}`,
        nameEn: 'Inventory Test Category',
        nameTa: 'சரக்கு சோதனை பிரிவு',
        isActive: true,
      });
    assert.equal(catRes.status, 201);
    categoryId = catRes.body.data.category.id;
    createdCategoryIds.push(categoryId);
  });

  after(async () => {
    if (createdProductIds.length > 0) {
      await prisma.inventoryMovement.deleteMany({
        where: { productId: { in: createdProductIds } },
      });
      await prisma.productBatch.deleteMany({
        where: { productId: { in: createdProductIds } },
      });
      await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
    }
    if (createdCategoryIds.length > 0) {
      await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  it('enforces ADMIN-only permissions on inventory management and DB non-negative CHECK constraints', async () => {
    const app = createApp();

    assert.equal((await request(app).get('/api/v1/admin/inventory/alerts')).status, 401);
    assert.equal(
      (
        await request(app)
          .get('/api/v1/admin/inventory/alerts')
          .set('Authorization', `Bearer ${custToken}`)
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .get('/api/v1/admin/inventory/alerts')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .post('/api/v1/admin/inventory/adjust')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({})
      ).status,
      403,
    );

    const constraints = await prisma.$queryRaw<Array<{ conname: string }>>`
      SELECT conname FROM pg_constraint
      WHERE conname IN (
        'products_stock_qty_non_negative',
        'product_batches_remaining_qty_non_negative',
        'product_batches_initial_qty_positive'
      )
    `;
    assert.equal(constraints.length, 3);
  });

  it('performs FEFO batch allocation, syncs sellable stock, excludes expired/quarantined batches on deduction and restore', async () => {
    const app = createApp();
    const invService = new InventoryService();

    const prodRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `FEFO-${runSuffix}`,
        nameEn: 'Fresh Curd 500g',
        nameTa: 'தயிர் 500கி',
        unitLabel: '500g',
        costPrice: '30.00',
        mrp: '45.00',
        sellingPrice: '40.00',
        gstRatePercent: 0,
        trackBatches: true,
        allowDecimalQty: false,
        lowStockThreshold: '5.000',
        status: 'PUBLISHED',
      });
    assert.equal(prodRes.status, 201);
    const productId = prodRes.body.data.product.id as string;
    createdProductIds.push(productId);

    // Rejects intake of already-expired batch or future receivedDate
    const expiredIntake = await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        batchNumber: 'OLD-EXP',
        expiryDate: isoDaysFromNow(-1),
        costPrice: '28.00',
        initialQty: '5',
      });
    assert.equal(expiredIntake.status, 400);

    const futureReceivedIntake = await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        batchNumber: 'FUT-RCV',
        receivedDate: isoDaysFromNow(2),
        expiryDate: isoDaysFromNow(30),
        costPrice: '28.00',
        initialQty: '5',
      });
    assert.equal(futureReceivedIntake.status, 400);
    assert.equal(futureReceivedIntake.body.error.code, 'FUTURE_RECEIVED_DATE');

    // Receive later-expiring batch first with explicit past receivedDate (expires in 30 days, qty 6 @ 32.00)
    const pastReceivedDate = isoDaysFromNow(-2);
    const batchLaterRes = await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        batchNumber: 'B-LATER',
        mfgDate: isoDaysFromNow(-5),
        receivedDate: pastReceivedDate,
        expiryDate: isoDaysFromNow(30),
        costPrice: '32.00',
        initialQty: '6',
        movementType: 'OPENING_STOCK',
      });
    assert.equal(batchLaterRes.status, 201);
    assert.equal(batchLaterRes.body.data.batch.receivedAt.slice(0, 10), pastReceivedDate);
    assert.equal(batchLaterRes.body.data.batch.product.allowDecimalQty, false);
    const batchLaterId = batchLaterRes.body.data.batch.id as string;

    // Receive earlier-expiring batch second (expires in 5 days, qty 4 @ 30.00)
    const batchSoonerRes = await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        batchNumber: 'B-SOONER',
        expiryDate: isoDaysFromNow(5),
        costPrice: '30.00',
        initialQty: '4',
        movementType: 'PURCHASE_RESTOCK',
      });
    assert.equal(batchSoonerRes.status, 201);
    const batchSoonerId = batchSoonerRes.body.data.batch.id as string;

    // Duplicate batchNumber rejected
    const dupBatch = await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        batchNumber: 'B-SOONER',
        expiryDate: isoDaysFromNow(10),
        costPrice: '30.00',
        initialQty: '2',
      });
    assert.equal(dupBatch.status, 409);

    // Fractional qty on packaged integer product rejected
    const fracErr = await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        batchId: batchSoonerId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '-1.5',
        note: 'Invalid fractional test',
      });
    assert.equal(fracErr.status, 400);

    // FEFO deduction of 7 units -> consumes all 4 from B-SOONER first, then 3 from B-LATER
    const deducted = await prisma.$transaction((tx) =>
      invService.deductStockInTx(tx, {
        channel: 'ONLINE_ORDER',
        referenceId: `ORD-${runSuffix}-1`,
        actorUserId: adminUserId,
        items: [{ productId, quantity: '7' }],
      }),
    );

    assert.equal(deducted.length, 1);
    assert.equal(deducted[0]!.stockBefore, '10.000');
    assert.equal(deducted[0]!.stockAfter, '3.000');
    assert.equal(deducted[0]!.allocations.length, 2);
    assert.deepEqual(deducted[0]!.allocations[0], {
      batchId: batchSoonerId,
      allocatedQty: '4.000',
      unitCostAtSale: '30.00',
    });
    assert.deepEqual(deducted[0]!.allocations[1], {
      batchId: batchLaterId,
      allocatedQty: '3.000',
      unitCostAtSale: '32.00',
    });

    const soonerDb = await prisma.productBatch.findUnique({ where: { id: batchSoonerId } });
    const laterDb = await prisma.productBatch.findUnique({ where: { id: batchLaterId } });
    assert.equal(soonerDb?.status, BatchStatus.DEPLETED);
    assert.equal(soonerDb?.remainingQty.toString(), '0');
    assert.equal(laterDb?.status, BatchStatus.ACTIVE);
    assert.equal(laterDb?.remainingQty.toString(), '3');

    // Simulate B-SOONER expiring after sale (e.g. date passed to yesterday), while B-LATER remains active
    await prisma.productBatch.update({
      where: { id: batchSoonerId },
      data: { expiryDate: new Date(`${isoDaysFromNow(-1)}T00:00:00.000Z`) },
    });

    // Quarantine B-LATER as well, then restore the 7-unit cancelled order ->
    // Safeguard: NEITHER expired B-SOONER NOR quarantined B-LATER may return to sellable Product.stockQty!
    await request(app)
      .patch(`/api/v1/admin/inventory/batches/${batchLaterId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'QUARANTINED', note: 'Quality inspection' })
      .expect(200);

    await prisma.$transaction((tx) =>
      invService.restoreStockInTx(tx, {
        channel: 'ONLINE_ORDER_CANCEL',
        referenceId: `ORD-${runSuffix}-1`,
        actorUserId: adminUserId,
        items: [
          {
            productId,
            quantity: '7',
            batchAllocations: deducted[0]!.allocations,
          },
        ],
      }),
    );

    const prodAfterRestore = await prisma.product.findUnique({ where: { id: productId } });
    const soonerRestored = await prisma.productBatch.findUnique({ where: { id: batchSoonerId } });
    const laterRestored = await prisma.productBatch.findUnique({ where: { id: batchLaterId } });
    assert.equal(prodAfterRestore?.stockQty.toString(), '0');
    assert.equal(soonerRestored?.status, BatchStatus.EXPIRED);
    assert.equal(soonerRestored?.remainingQty.toString(), '4');
    assert.equal(laterRestored?.status, BatchStatus.QUARANTINED);
    assert.equal(laterRestored?.remainingQty.toString(), '6');

    // Re-activating B-LATER restores its 6 sellable units, while expired B-SOONER stays blocked from ALL reactivation/quarantine transitions
    await request(app)
      .patch(`/api/v1/admin/inventory/batches/${batchSoonerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ACTIVE' })
      .expect(409);

    await request(app)
      .patch(`/api/v1/admin/inventory/batches/${batchSoonerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'QUARANTINED' })
      .expect(409);

    await request(app)
      .patch(`/api/v1/admin/inventory/batches/${batchLaterId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ACTIVE', note: 'Passed inspection' })
      .expect(200);

    const prodAfterReactivate = await prisma.product.findUnique({ where: { id: productId } });
    assert.equal(prodAfterReactivate?.stockQty.toString(), '6');

    // Alerts and movement history endpoints return live records
    const alertsRes = await request(app)
      .get('/api/v1/admin/inventory/alerts')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(alertsRes.status, 200);

    const movRes = await request(app)
      .get(`/api/v1/admin/inventory/movements?productId=${productId}&limit=50`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(movRes.status, 200);
    assert.ok(movRes.body.data.length >= 6);
    assert.equal(movRes.body.data[0].product.allowDecimalQty, false);
    assert.equal(movRes.body.data[0].product.unitLabel, '500g');
  });

  it('prevents overselling under concurrent Shop & POS transactions and avoids deadlocks on opposing lock order', async () => {
    const app = createApp();
    const invService = new InventoryService();

    // 1. Packaged single-unit concurrency test (1 unit total vs 6 parallel Shop+POS buyers)
    const unitProdRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `RACE-UNIT-${runSuffix}`,
        nameEn: 'Last Ghee Jar',
        nameTa: 'நெய் 1லி',
        unitLabel: '1L',
        costPrice: '450.00',
        mrp: '600.00',
        sellingPrice: '580.00',
        gstRatePercent: 12,
        trackBatches: true,
        allowDecimalQty: false,
        status: 'PUBLISHED',
      });
    assert.equal(unitProdRes.status, 201);
    const unitProdId = unitProdRes.body.data.product.id as string;
    createdProductIds.push(unitProdId);

    await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: unitProdId,
        batchNumber: 'RACE-B1',
        expiryDate: isoDaysFromNow(60),
        costPrice: '450.00',
        initialQty: '1',
      })
      .expect(201);

    const parallelAttempts = Array.from({ length: 6 }, (_, idx) =>
      prisma
        .$transaction((tx) =>
          invService.deductStockInTx(tx, {
            channel: idx % 2 === 0 ? 'ONLINE_ORDER' : 'POS_SALE',
            referenceId: `RACE-${idx}-${runSuffix}`,
            actorUserId: adminUserId,
            items: [{ productId: unitProdId, quantity: '1' }],
          }),
        )
        .then(
          () => ({ ok: true as const }),
          (err: unknown) => ({ ok: false as const, err }),
        ),
    );

    const outcomes = await Promise.all(parallelAttempts);
    const wins = outcomes.filter((o) => o.ok);
    const losses = outcomes.filter((o) => !o.ok);

    assert.equal(wins.length, 1);
    assert.equal(losses.length, 5);
    for (const loss of losses) {
      assert.ok(loss.err instanceof AppError && loss.err.code === 'INSUFFICIENT_STOCK');
    }

    const unitProdAfter = await prisma.product.findUnique({ where: { id: unitProdId } });
    assert.equal(unitProdAfter?.stockQty.toString(), '0');

    // Ledger sum must equal Product.stockQty (0.000)
    const unitMovements = await prisma.inventoryMovement.findMany({
      where: { productId: unitProdId },
    });
    const ledgerSum = unitMovements.reduce(
      (acc, m) => acc.plus(toDecimal(m.quantityDelta.toString())),
      toDecimal(0),
    );
    assert.equal(ledgerSum.toFixed(3), '0.000');

    // 2. Loose-weight decimal concurrency + duplicate line aggregation + opposing multi-product lock order
    const looseARes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `LOOSE-A-${runSuffix}`,
        nameEn: 'Loose Toor Dal',
        nameTa: 'துவரம் பருப்பு',
        productType: 'LOOSE_WEIGHT',
        unitType: 'KG',
        unitLabel: '1 kg',
        allowDecimalQty: true,
        minOrderQty: '0.250',
        qtyStep: '0.250',
        costPrice: '110.00',
        mrp: '160.00',
        sellingPrice: '145.00',
        gstRatePercent: 0,
        trackBatches: true,
        status: 'PUBLISHED',
      });
    const looseBRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `LOOSE-B-${runSuffix}`,
        nameEn: 'Loose Black Pepper',
        nameTa: 'மிளகு',
        productType: 'LOOSE_WEIGHT',
        unitType: 'KG',
        unitLabel: '1 kg',
        allowDecimalQty: true,
        minOrderQty: '0.100',
        qtyStep: '0.100',
        costPrice: '520.00',
        mrp: '750.00',
        sellingPrice: '690.00',
        gstRatePercent: 5,
        trackBatches: false,
        status: 'PUBLISHED',
      });
    const looseAId = looseARes.body.data.product.id as string;
    const looseBId = looseBRes.body.data.product.id as string;
    createdProductIds.push(looseAId, looseBId);

    await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: looseAId,
        batchNumber: 'DAL-B1',
        expiryDate: isoDaysFromNow(90),
        costPrice: '110.00',
        initialQty: '1.000',
      })
      .expect(201);

    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: looseBId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '2.000',
        note: 'Opening loose pepper stock',
      })
      .expect(200);

    // Multi-product atomicity rollback test: looseB succeeds in memory, looseA lacks 5kg -> BOTH roll back
    await assert.rejects(
      () =>
        prisma.$transaction((tx) =>
          invService.deductStockInTx(tx, {
            channel: 'ONLINE_ORDER',
            referenceId: `ROLLBACK-${runSuffix}`,
            items: [
              { productId: looseBId, quantity: '0.500' },
              { productId: looseAId, quantity: '5.000' },
            ],
          }),
        ),
      (err) => err instanceof AppError && err.code === 'INSUFFICIENT_STOCK',
    );
    const looseBAfterRollback = await prisma.product.findUnique({ where: { id: looseBId } });
    assert.equal(looseBAfterRollback?.stockQty.toString(), '2');

    // Duplicate line aggregation & online step enforcement (0.300 invalid for 0.250 step; 0.250+0.500 valid)
    await assert.rejects(
      () =>
        prisma.$transaction((tx) =>
          invService.deductStockInTx(tx, {
            channel: 'ONLINE_ORDER',
            referenceId: `BADSTEP-${runSuffix}`,
            items: [{ productId: looseAId, quantity: '0.300' }],
          }),
        ),
      (err) => err instanceof AppError && err.code === 'INVALID_QUANTITY',
    );

    // Concurrent opposing multi-product lock order: 8 parallel transactions alternating [A,B] vs [B,A]
    // Each buys 0.100 of A and 0.100 of B via POS_SALE (arbitrary 3-decimal scale weights)
    const opposingTx = Array.from({ length: 8 }, (_, idx) =>
      prisma.$transaction((tx) =>
        invService.deductStockInTx(tx, {
          channel: 'POS_SALE',
          referenceId: `LOCK-${idx}-${runSuffix}`,
          items:
            idx % 2 === 0
              ? [
                  { productId: looseAId, quantity: '0.100' },
                  { productId: looseBId, quantity: '0.100' },
                ]
              : [
                  { productId: looseBId, quantity: '0.100' },
                  { productId: looseAId, quantity: '0.100' },
                ],
        }),
      ),
    );
    await Promise.all(opposingTx);

    const [finalA, finalB] = await Promise.all([
      prisma.product.findUnique({ where: { id: looseAId } }),
      prisma.product.findUnique({ where: { id: looseBId } }),
    ]);
    assert.equal(toDecimal(finalA!.stockQty.toString()).toFixed(3), '0.200');
    assert.equal(toDecimal(finalB!.stockQty.toString()).toFixed(3), '1.200');

    // Expiry sweep endpoint runs cleanly
    const sweepRes = await request(app)
      .post('/api/v1/admin/inventory/batches/expire-sweep')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(sweepRes.status, 200);
  });
});
