import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { UserRole } from '@prisma/client';
import { createApp } from '../../app';
import { prisma } from '../../config/prisma';
import { hashPassword } from '../../utils/password';

describe('POS Returns, Refunds, Dispositions, Idempotency & Controlled Bill Void Integration Tests (PostgreSQL)', () => {
  const runSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const adminEmail = `pos3-adm-${runSuffix}@test-gm.local`;
  const staffAEmail = `pos3-staffa-${runSuffix}@test-gm.local`;
  const staffBEmail = `pos3-staffb-${runSuffix}@test-gm.local`;

  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdProductIds: string[] = [];

  let adminToken = '';
  let staffAToken = '';
  let staffBToken = '';
  let staffAId = '';

  let pkgProdId = '';
  let riceProdId = '';
  let riceBatchId = '';
  let expProdId = '';
  let expBatchId = '';
  let voidProdId = '';

  let shiftAId = '';
  let shiftAdminId = '';

  before(async () => {
    const app = createApp();

    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        fullName: 'POS3 Test Admin',
        passwordHash: await hashPassword('AdminPass123'),
        role: UserRole.ADMIN,
        isActive: true,
        employeeProfile: {
          create: {
            employeeCode: `P3ADM-${runSuffix}`,
            designation: 'Manager',
            assignedCounter: 'Admin Counter',
          },
        },
      },
    });
    createdUserIds.push(admin.id);

    const adminLogin = await request(app)
      .post('/api/v1/auth/admin/login')
      .send({ identifier: adminEmail, password: 'AdminPass123' })
      .expect(200);
    adminToken = adminLogin.body.data.accessToken;

    const createStaffA = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'POS3 Cashier Divya',
        email: staffAEmail,
        password: 'StaffPass123',
        role: 'BILLING_STAFF',
        employeeCode: `P3A-${runSuffix}`,
        designation: 'Senior Cashier',
        assignedCounter: 'Counter 1',
      })
      .expect(201);
    staffAId = createStaffA.body.data.employee.id;
    createdUserIds.push(staffAId);

    const createStaffB = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'POS3 Cashier Prem',
        email: staffBEmail,
        password: 'StaffPass123',
        role: 'BILLING_STAFF',
        employeeCode: `P3B-${runSuffix}`,
        designation: 'Cashier',
        assignedCounter: 'Counter 2',
      })
      .expect(201);
    createdUserIds.push(createStaffB.body.data.employee.id);

    const [loginA, loginB] = await Promise.all([
      request(app)
        .post('/api/v1/auth/pos/login')
        .send({ identifier: staffAEmail, password: 'StaffPass123' })
        .expect(200),
      request(app)
        .post('/api/v1/auth/pos/login')
        .send({ identifier: staffBEmail, password: 'StaffPass123' })
        .expect(200),
    ]);
    staffAToken = loginA.body.data.accessToken;
    staffBToken = loginB.body.data.accessToken;

    const catRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: `pos3-cat-${runSuffix}`,
        nameEn: 'POS3 Returns Test Cat',
        nameTa: 'திரும்பல் சோதனை',
        isActive: true,
      })
      .expect(201);
    const categoryId = catRes.body.data.category.id as string;
    createdCategoryIds.push(categoryId);

    // 1. Packaged non-batched product (100.00 incl 5% GST, stock 10)
    const pkgRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `P3-OIL-${runSuffix}`,
        slug: `p3-oil-${runSuffix}`,
        nameEn: 'Pure Oil Pack',
        nameTa: 'எண்ணெய் பாக்கெட்',
        productType: 'PACKAGED',
        unitType: 'PACK',
        unitLabel: '500 ml',
        allowDecimalQty: false,
        minOrderQty: '1.000',
        qtyStep: '1.000',
        costPrice: '80.00',
        mrp: '150.00',
        sellingPrice: '100.00',
        gstRatePercent: 5,
        isTaxInclusive: true,
        trackBatches: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    pkgProdId = pkgRes.body.data.product.id;
    createdProductIds.push(pkgProdId);

    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: pkgProdId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '10',
        note: 'Opening stock',
      })
      .expect(200);

    // 2. Batch-tracked loose-weight rice (60.00, 0% GST, batch qty 2.000 -> will deplete completely on sale)
    const riceRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `P3-RICE-${runSuffix}`,
        slug: `p3-rice-${runSuffix}`,
        nameEn: 'Basmati Rice Loose',
        nameTa: 'பாஸ்மதி அரிசி',
        productType: 'LOOSE_WEIGHT',
        unitType: 'KG',
        unitLabel: 'kg',
        allowDecimalQty: true,
        minOrderQty: '0.500',
        qtyStep: '0.500',
        costPrice: '48.00',
        mrp: '80.00',
        sellingPrice: '60.00',
        gstRatePercent: 0,
        isTaxInclusive: true,
        trackBatches: true,
        status: 'PUBLISHED',
      })
      .expect(201);
    riceProdId = riceRes.body.data.product.id;
    createdProductIds.push(riceProdId);

    const rBatchRes = await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: riceProdId,
        batchNumber: `P3B-RICE-${runSuffix}`,
        initialQty: '2.000',
        costPrice: '48.00',
        expiryDate: '2027-06-01',
      })
      .expect(201);
    riceBatchId = rBatchRes.body.data.batch.id;

    // 3. Batch-tracked item whose batch will expire right after sale (for EXPIRED safety test)
    const expProdRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `P3-CURD-${runSuffix}`,
        slug: `p3-curd-${runSuffix}`,
        nameEn: 'Fresh Curd Cup',
        nameTa: 'தயிர்',
        productType: 'PACKAGED',
        unitType: 'PCS',
        unitLabel: 'cup',
        allowDecimalQty: false,
        minOrderQty: '1.000',
        qtyStep: '1.000',
        costPrice: '30.00',
        mrp: '50.00',
        sellingPrice: '40.00',
        gstRatePercent: 0,
        isTaxInclusive: true,
        trackBatches: true,
        status: 'PUBLISHED',
      })
      .expect(201);
    expProdId = expProdRes.body.data.product.id;
    createdProductIds.push(expProdId);

    const eBatchRes = await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: expProdId,
        batchNumber: `P3B-CURD-${runSuffix}`,
        initialQty: '4',
        costPrice: '30.00',
        expiryDate: '2027-03-01',
      })
      .expect(201);
    expBatchId = eBatchRes.body.data.batch.id;

    // 4. Batch-tracked item dedicated to Bill Void verification
    const voidRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `P3-VOID-${runSuffix}`,
        slug: `p3-void-${runSuffix}`,
        nameEn: 'Spice Jar Void Test',
        nameTa: 'மசாலா',
        productType: 'PACKAGED',
        unitType: 'PCS',
        unitLabel: 'jar',
        allowDecimalQty: false,
        minOrderQty: '1.000',
        qtyStep: '1.000',
        costPrice: '60.00',
        mrp: '100.00',
        sellingPrice: '90.00',
        gstRatePercent: 0,
        isTaxInclusive: true,
        trackBatches: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    voidProdId = voidRes.body.data.product.id;
    createdProductIds.push(voidProdId);

    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: voidProdId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '5',
        note: 'Void test stock',
      })
      .expect(200);

    // Open active shifts for Staff A and Admin
    const shiftARes = await request(app)
      .post('/api/v1/pos/shifts/open')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ openingCash: '1000.00' })
      .expect(201);
    shiftAId = shiftARes.body.data.shift.id;

    const shiftAdminRes = await request(app)
      .post('/api/v1/pos/shifts/open')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ openingCash: '2000.00' })
      .expect(201);
    shiftAdminId = shiftAdminRes.body.data.shift.id;
  });

  after(async () => {
    const userShifts = await prisma.posShift.findMany({
      where: { cashierId: { in: createdUserIds } },
      select: { id: true },
    });
    const shiftIds = userShifts.map((s) => s.id);
    if (shiftIds.length > 0) {
      const returns = await prisma.posReturn.findMany({
        where: { processedByUserId: { in: createdUserIds } },
        select: { id: true, items: { select: { id: true } } },
      });
      const retItemIds = returns.flatMap((r) => r.items.map((i) => i.id));
      await prisma.posRefund.deleteMany({
        where: { processedByUserId: { in: createdUserIds } },
      });
      if (retItemIds.length > 0) {
        await prisma.posReturnBatchAllocation.deleteMany({
          where: { posReturnItemId: { in: retItemIds } },
        });
      }
      await prisma.posReturn.deleteMany({
        where: { processedByUserId: { in: createdUserIds } },
      });

      const sales = await prisma.posSale.findMany({
        where: { shiftId: { in: shiftIds } },
        select: { id: true, items: { select: { id: true } } },
      });
      const saleIds = sales.map((s) => s.id);
      const saleItemIds = sales.flatMap((s) => s.items.map((i) => i.id));
      if (saleItemIds.length > 0) {
        await prisma.batchAllocation.deleteMany({
          where: { posSaleItemId: { in: saleItemIds } },
        });
      }
      if (saleIds.length > 0) {
        await prisma.paymentTransaction.deleteMany({ where: { posSaleId: { in: saleIds } } });
        await prisma.posSaleStatusHistory.deleteMany({ where: { posSaleId: { in: saleIds } } });
        await prisma.posSale.deleteMany({ where: { id: { in: saleIds } } });
      }
      await prisma.posCashMovement.deleteMany({ where: { shiftId: { in: shiftIds } } });
      await prisma.posShift.deleteMany({ where: { id: { in: shiftIds } } });
    }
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

  it('handles original lookup, cashier isolation, partial/full returns with price snapshot & GST reversal, batch traceability & all 4 dispositions safely', async () => {
    const app = createApp();

    // Staff A creates CASH sale with 3 * Oil (300.00) + 1.500 kg Rice (90.00) = 390.00, plus FLAT discount 39.00 => Net 351.00
    const saleRes = await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `p3-sale-cash-${runSuffix}`,
        shiftId: shiftAId,
        items: [
          { productId: pkgProdId, quantity: '3' },
          { productId: riceProdId, quantity: '1.500' },
        ],
        discount: { type: 'FLAT', value: '39.00' }, // 10% exact within staff cap -> Oil 270.00, Rice 81.00, Total 351.00
        paymentMethod: 'CASH',
        cashReceived: '400.00',
      })
      .expect(201);

    const saleId = saleRes.body.data.bill.id as string;
    const invoiceNumber = saleRes.body.data.bill.invoiceNumber as string;
    const oilSaleItemId = saleRes.body.data.bill.items.find(
      (i: { productId: string }) => i.productId === pkgProdId,
    ).id as string;
    const riceSaleItemId = saleRes.body.data.bill.items.find(
      (i: { productId: string }) => i.productId === riceProdId,
    ).id as string;

    // Now change product's current selling price to 140.00 to prove returns strictly use original persisted snapshot!
    await request(app)
      .patch(`/api/v1/admin/products/${pkgProdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sellingPrice: '140.00' })
      .expect(200);

    // Staff B denied access to Staff A's bill lookup, eligibility, preview, return, and void
    await request(app)
      .get(`/api/v1/pos/bills/lookup?invoiceNumber=${encodeURIComponent(invoiceNumber)}`)
      .set('Authorization', `Bearer ${staffBToken}`)
      .expect(403);
    await request(app)
      .get(`/api/v1/pos/bills/${saleId}/return-eligibility`)
      .set('Authorization', `Bearer ${staffBToken}`)
      .expect(403);
    await request(app)
      .post(`/api/v1/pos/bills/${saleId}/returns`)
      .set('Authorization', `Bearer ${staffBToken}`)
      .send({
        idempotencyKey: `unauth-ret-${runSuffix}`,
        items: [{ posSaleItemId: oilSaleItemId, quantity: '1', disposition: 'SELLABLE' }],
        reason: 'Unauthorized cashier',
        confirmed: true,
      })
      .expect(403);
    await request(app)
      .post(`/api/v1/pos/bills/${saleId}/void`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ reason: 'Cashier should be blocked from voiding completed sale' })
      .expect(403);

    // Staff A looks up bill by invoice number cleanly
    const lookupRes = await request(app)
      .get(`/api/v1/pos/bills/lookup?invoiceNumber=${encodeURIComponent(invoiceNumber)}`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);
    assert.equal(lookupRes.body.data.eligibility.isEligibleForReturn, true);
    assert.equal(lookupRes.body.data.eligibility.remainingRefundableAmount, '351.00');

    // Preview return of 1 Oil (DAMAGED -> 90.00) + 0.500 kg Rice (QUARANTINED -> 27.00) = 117.00
    const previewRes = await request(app)
      .post(`/api/v1/pos/bills/${saleId}/returns/preview`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        items: [
          { posSaleItemId: oilSaleItemId, quantity: '1', disposition: 'DAMAGED' },
          { posSaleItemId: riceSaleItemId, quantity: '0.500', disposition: 'QUARANTINED' },
        ],
      })
      .expect(200);
    assert.equal(previewRes.body.data.preview.totalRefundAmount, '117.00');
    assert.equal(previewRes.body.data.preview.expectedRefundStatus, 'COMPLETED');

    // Confirmation false rejected cleanly
    await request(app)
      .post(`/api/v1/pos/bills/${saleId}/returns`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `noconfirm-${runSuffix}`,
        items: [{ posSaleItemId: oilSaleItemId, quantity: '1', disposition: 'DAMAGED' }],
        reason: 'Missing confirmation',
        confirmed: false,
      })
      .expect(400);

    // Concurrent duplicate return submissions with same idempotencyKey -> 1 creates (201), 1 replays (200)
    const ret1Key = `p3-ret1-${runSuffix}`;
    const ret1Body = {
      idempotencyKey: ret1Key,
      items: [
        {
          posSaleItemId: oilSaleItemId,
          quantity: '1',
          disposition: 'DAMAGED',
          dispositionNote: 'Leaking seal',
        },
        {
          posSaleItemId: riceSaleItemId,
          quantity: '0.500',
          disposition: 'QUARANTINED',
          dispositionNote: 'Inspect moisture',
        },
      ],
      reason: 'Customer partial return at counter',
      confirmed: true,
    };

    const [ret1A, ret1B] = await Promise.all([
      request(app)
        .post(`/api/v1/pos/bills/${saleId}/returns`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send(ret1Body),
      request(app)
        .post(`/api/v1/pos/bills/${saleId}/returns`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send(ret1Body),
    ]);
    assert.deepEqual([ret1A.status, ret1B.status].sort(), [200, 201]);

    const ret1Dto = ret1A.body.data.posReturn;
    assert.equal(ret1Dto.id, ret1B.body.data.posReturn.id);
    assert.equal(ret1Dto.totalRefundAmount, '117.00');
    assert.equal(ret1Dto.refund.status, 'COMPLETED');
    assert.equal(ret1Dto.refund.method, 'CASH');

    // Same idempotencyKey with different payload -> 409 IDEMPOTENCY_CONFLICT
    await request(app)
      .post(`/api/v1/pos/bills/${saleId}/returns`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        ...ret1Body,
        reason: 'Modified reason conflict',
      })
      .expect(409);

    // Verify inventory after partial DAMAGED + QUARANTINED return:
    // Oil sellable stock started 10, sold 3 -> 7, DAMAGED 1 MUST NOT increase sellable stock => stays 7!
    // Rice started 2.000, sold 1.500 -> 0.500, QUARANTINED 0.500 MUST NOT increase sellable stock => stays 0.500, and quarantined batch exists!
    const [oilAfter1, riceAfter1, riceBatchAfter1, qBatches] = await Promise.all([
      prisma.product.findUniqueOrThrow({ where: { id: pkgProdId } }),
      prisma.product.findUniqueOrThrow({ where: { id: riceProdId } }),
      prisma.productBatch.findUniqueOrThrow({ where: { id: riceBatchId } }),
      prisma.productBatch.findMany({
        where: { productId: riceProdId, status: 'QUARANTINED' },
      }),
    ]);
    assert.equal(oilAfter1.stockQty.toString(), '7');
    assert.equal(riceAfter1.stockQty.toString(), '0.5');
    assert.equal(riceBatchAfter1.remainingQty.toString(), '0.5');
    assert.equal(qBatches.length, 1);
    assert.equal(qBatches[0]!.remainingQty.toString(), '0.5');

    // Verify quarantined stock cannot be sold: trying to bill 1.000 kg Rice (only 0.500 sellable!) fails!
    await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `quarantine-block-${runSuffix}`,
        shiftId: shiftAId,
        items: [{ productId: riceProdId, quantity: '1.000' }],
        paymentMethod: 'CASH',
        cashReceived: '100.00',
      })
      .expect(409);

    // Concurrent race on remaining 2 Oil items: one returns 2 SELLABLE, another returns 1 SELLABLE simultaneously -> only 1 succeeds!
    const [raceRet1, raceRet2] = await Promise.all([
      request(app)
        .post(`/api/v1/pos/bills/${saleId}/returns`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          idempotencyKey: `p3-race-r1-${runSuffix}`,
          items: [
            { posSaleItemId: oilSaleItemId, quantity: '2', disposition: 'SELLABLE' },
            { posSaleItemId: riceSaleItemId, quantity: '1.000', disposition: 'SELLABLE' },
          ],
          reason: 'Return all remaining',
          confirmed: true,
        }),
      request(app)
        .post(`/api/v1/pos/bills/${saleId}/returns`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          idempotencyKey: `p3-race-r2-${runSuffix}`,
          items: [{ posSaleItemId: oilSaleItemId, quantity: '1', disposition: 'SELLABLE' }],
          reason: 'Concurrent return conflict',
          confirmed: true,
        }),
    ]);

    assert.equal([raceRet1.status, raceRet2.status].filter((s) => s === 201).length, 1);
    assert.equal([raceRet1.status, raceRet2.status].filter((s) => s === 409).length, 1);

    // Finish remaining return if raceRet2 won first so bill hits 100% returned (351.00 total)
    if (raceRet2.status === 201) {
      await request(app)
        .post(`/api/v1/pos/bills/${saleId}/returns`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          idempotencyKey: `p3-finish-ret-${runSuffix}`,
          items: [
            { posSaleItemId: oilSaleItemId, quantity: '1', disposition: 'SELLABLE' },
            { posSaleItemId: riceSaleItemId, quantity: '1.000', disposition: 'SELLABLE' },
          ],
          reason: 'Finish final return',
          confirmed: true,
        })
        .expect(201);
    }

    // Verify full cash reconciliation:
    // Oil sellable stock restored by +2 (7 -> 9), Rice sellable restored by +1.000 (0.500 -> 1.500)!
    // Original bill 351.00 completely refunded across returns!
    const [oilFinal, riceFinal, saleAfterFull, shiftAAfter] = await Promise.all([
      prisma.product.findUniqueOrThrow({ where: { id: pkgProdId } }),
      prisma.product.findUniqueOrThrow({ where: { id: riceProdId } }),
      request(app)
        .get(`/api/v1/pos/bills/${saleId}/return-eligibility`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .expect(200),
      request(app)
        .get(`/api/v1/pos/shifts/${shiftAId}`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .expect(200),
    ]);

    assert.equal(oilFinal.stockQty.toString(), '9');
    assert.equal(riceFinal.stockQty.toString(), '1.5');
    assert.equal(saleAfterFull.body.data.eligibility.totalRefundedAmount, '351.00');
    assert.equal(saleAfterFull.body.data.eligibility.remainingRefundableAmount, '0.00');
    assert.equal(saleAfterFull.body.data.eligibility.sale.status, 'REFUNDED');
    assert.equal(saleAfterFull.body.data.eligibility.isEligibleForReturn, false);
    assert.equal(saleAfterFull.body.data.eligibility.isEligibleForVoid, false);

    // Shift A expected cash: opening 1000 + cashSales 351 - refunds 351 = 1000.00
    assert.equal(shiftAAfter.body.data.shift.refundsTotal, '351.00');
    assert.equal(shiftAAfter.body.data.shift.currentExpectedCash, '1000.00');

    // Reprint original receipt without affecting inventory
    await request(app)
      .post(`/api/v1/pos/bills/${saleId}/reprint`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);
    const oilAfterReprint = await prisma.product.findUniqueOrThrow({ where: { id: pkgProdId } });
    assert.equal(oilAfterReprint.stockQty.toString(), '9');
  });

  it('rejects SELLABLE return for expired batches, accepts EXPIRED without increasing sellable stock, handles pending Card/UPI refunds, Admin override & Bill Void cleanly', async () => {
    const app = createApp();

    // 1. Sell 2 cups of Curd via UPI (paymentStatus: PENDING)
    const upiSaleRes = await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `p3-upi-${runSuffix}`,
        shiftId: shiftAId,
        items: [{ productId: expProdId, quantity: '2' }],
        paymentMethod: 'UPI',
      })
      .expect(201);
    const upiSaleId = upiSaleRes.body.data.bill.id as string;
    const curdSaleItemId = upiSaleRes.body.data.bill.items[0].id as string;
    assert.equal(upiSaleRes.body.data.bill.paymentStatus, 'PENDING');

    // Backdate curd batch expiryDate directly in DB to simulate batch expiring after purchase
    await prisma.productBatch.update({
      where: { id: expBatchId },
      data: { expiryDate: new Date('2025-01-01') },
    });

    // Attempting SELLABLE return on now-expired batch rejects with 409 RETURN_BATCH_EXPIRED cleanly!
    const expSellableAttempt = await request(app)
      .post(`/api/v1/pos/bills/${upiSaleId}/returns`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `p3-exp-fail-${runSuffix}`,
        items: [{ posSaleItemId: curdSaleItemId, quantity: '1', disposition: 'SELLABLE' }],
        reason: 'Wrongly marked sellable',
        confirmed: true,
      })
      .expect(409);
    assert.equal(expSellableAttempt.body.error.code, 'RETURN_BATCH_EXPIRED');

    // Attempting CASH refund on UPI bill without Admin override rejected cleanly (403)
    await request(app)
      .post(`/api/v1/pos/bills/${upiSaleId}/returns`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `p3-upi-cash-blocked-${runSuffix}`,
        items: [{ posSaleItemId: curdSaleItemId, quantity: '1', disposition: 'EXPIRED' }],
        reason: 'Expired curd',
        refundMethod: 'CASH',
        adminOverride: true,
        confirmed: true,
      })
      .expect(403);

    // Valid EXPIRED return on UPI bill creates PENDING PosRefund (never marks COMPLETED without gateway!) & zero sellable stock added
    const upiRetRes = await request(app)
      .post(`/api/v1/pos/bills/${upiSaleId}/returns`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `p3-exp-upi-${runSuffix}`,
        items: [{ posSaleItemId: curdSaleItemId, quantity: '1', disposition: 'EXPIRED' }],
        reason: 'Past expiry date',
        confirmed: true,
      })
      .expect(201);
    assert.equal(upiRetRes.body.data.posReturn.refund.method, 'UPI');
    assert.equal(upiRetRes.body.data.posReturn.refund.status, 'PENDING');
    assert.equal(upiRetRes.body.data.posReturn.totalRefundAmount, '40.00');

    // Check refund status endpoint & return detail receipt
    await request(app)
      .get(`/api/v1/pos/refunds/${upiRetRes.body.data.posReturn.refund.id}`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);
    const retReceipt = await request(app)
      .get(`/api/v1/pos/returns/${upiRetRes.body.data.posReturn.id}`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);
    assert.ok(retReceipt.body.data.posReturn.store.storeNameEn.length > 0);

    // Sellable stock for expProdId is 0 (2 remaining were overdue & expired during sweep, returned 1 EXPIRED did not add!)
    const expProdDb = await prisma.product.findUniqueOrThrow({ where: { id: expProdId } });
    assert.equal(expProdDb.stockQty.toString(), '0');

    // Admin override: return remaining 1 cup with adminOverride CASH refund cleanly
    const admRetRes = await request(app)
      .post(`/api/v1/pos/bills/${upiSaleId}/returns`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        idempotencyKey: `p3-adm-ov-${runSuffix}`,
        items: [{ posSaleItemId: curdSaleItemId, quantity: '1', disposition: 'EXPIRED' }],
        reason: 'Manager authorized counter cash compensation',
        refundMethod: 'CASH',
        adminOverride: true,
        confirmed: true,
      })
      .expect(201);
    assert.equal(admRetRes.body.data.posReturn.refund.adminOverrideUsed, true);
    assert.equal(admRetRes.body.data.posReturn.refund.status, 'COMPLETED');

    // Trying to void upiSaleId (which now has returns) fails with 409 VOID_BLOCKED_BY_RETURNS
    await request(app)
      .post(`/api/v1/pos/bills/${upiSaleId}/void`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Cannot void returned bill' })
      .expect(409);

    // 2. Controlled Bill Void workflow: Staff A sells 2 * voidProd (180.00 CASH), Admin voids cleanly
    const voidSaleRes = await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `p3-void-sale-${runSuffix}`,
        shiftId: shiftAId,
        items: [{ productId: voidProdId, quantity: '2' }],
        paymentMethod: 'CASH',
        cashReceived: '200.00',
      })
      .expect(201);
    const voidSaleId = voidSaleRes.body.data.bill.id as string;

    const voidRes = await request(app)
      .post(`/api/v1/pos/bills/${voidSaleId}/void`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Mistaken double scan entry before customer left' })
      .expect(200);
    assert.equal(voidRes.body.data.bill.status, 'VOIDED');
    assert.equal(voidRes.body.data.bill.paymentStatus, 'REFUNDED');
    assert.equal(voidRes.body.data.refund.status, 'COMPLETED');

    // Stock restored 5 -> 3 -> 5 exact!
    const voidProdAfter = await prisma.product.findUniqueOrThrow({ where: { id: voidProdId } });
    assert.equal(voidProdAfter.stockQty.toString(), '5');

    // Duplicate void prevented cleanly (409) without corrupting stock
    await request(app)
      .post(`/api/v1/pos/bills/${voidSaleId}/void`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Duplicate void attempt' })
      .expect(409);

    const voidProdStill5 = await prisma.product.findUniqueOrThrow({ where: { id: voidProdId } });
    assert.equal(voidProdStill5.stockQty.toString(), '5');

    // Verify Admin return history lists all returns & audit logs/inventory movements exist cleanly
    const listRet = await request(app)
      .get('/api/v1/pos/returns?disposition=EXPIRED')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.ok(listRet.body.data.length >= 2);

    const [voidMoves, retRestoreMoves, retDamageMoves] = await Promise.all([
      prisma.inventoryMovement.findMany({
        where: { referenceId: voidSaleId, movementType: 'POS_VOID_RESTORE' },
      }),
      prisma.inventoryMovement.findMany({
        where: { productId: pkgProdId, movementType: 'POS_RETURN_RESTORE' },
      }),
      prisma.inventoryMovement.findMany({
        where: { productId: pkgProdId, movementType: 'POS_RETURN_DAMAGED' },
      }),
    ]);
    assert.equal(voidMoves.length, 1);
    assert.ok(retRestoreMoves.length >= 1);
    assert.equal(retDamageMoves.length, 1);
    assert.equal(retDamageMoves[0]!.quantityDelta.toString(), '0');

    // Close Staff A shift and verify closed-shift void is rejected (409 SHIFT_CLOSED_USE_RETURN)
    const closedSaleRes = await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `p3-closed-void-${runSuffix}`,
        shiftId: shiftAId,
        items: [{ productId: voidProdId, quantity: '1' }],
        paymentMethod: 'CARD',
      })
      .expect(201);
    await request(app)
      .post(`/api/v1/pos/shifts/${shiftAId}/close`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ countedCash: '1000.00' })
      .expect(200);
    const closedVoidRes = await request(app)
      .post(`/api/v1/pos/bills/${closedSaleRes.body.data.bill.id}/void`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Try voiding after shift closed' })
      .expect(409);
    assert.equal(closedVoidRes.body.error.code, 'SHIFT_CLOSED_USE_RETURN');
    assert.ok(shiftAdminId.length > 0);
  });
});
