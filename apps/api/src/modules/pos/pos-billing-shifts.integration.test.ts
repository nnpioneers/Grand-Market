import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { UserRole } from '@prisma/client';
import { createApp } from '../../app';
import { prisma } from '../../config/prisma';
import { hashPassword } from '../../utils/password';

describe('POS Shifts, Transactional Billing, Held Bills, Idempotency & Receipt Integration Tests (PostgreSQL)', () => {
  const runSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const adminEmail = `pos2-adm-${runSuffix}@test-gm.local`;
  const staffAEmail = `pos2-staffa-${runSuffix}@test-gm.local`;
  const staffBEmail = `pos2-staffb-${runSuffix}@test-gm.local`;
  const customerEmail = `pos2-cust-${runSuffix}@test-gm.local`;

  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdProductIds: string[] = [];

  let adminToken = '';
  let staffAToken = '';
  let staffBToken = '';
  let adminId = '';
  let staffAId = '';
  let staffBId = '';

  let pkgProdId = '';
  let batchProdId = '';
  let earlyBatchId = '';
  let lateBatchId = '';
  let raceProdId = '';

  before(async () => {
    const app = createApp();

    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        fullName: 'POS2 Test Admin',
        passwordHash: await hashPassword('AdminPass123'),
        role: UserRole.ADMIN,
        isActive: true,
        employeeProfile: {
          create: {
            employeeCode: `P2ADM-${runSuffix}`,
            designation: 'Store Manager',
            assignedCounter: 'Admin Desk',
          },
        },
      },
    });
    adminId = admin.id;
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
        fullName: 'POS2 Cashier Kavya',
        email: staffAEmail,
        password: 'StaffPass123',
        role: 'BILLING_STAFF',
        employeeCode: `P2A-${runSuffix}`,
        designation: 'Senior Cashier',
        assignedCounter: 'Register A',
      })
      .expect(201);
    staffAId = createStaffA.body.data.employee.id;
    createdUserIds.push(staffAId);

    const createStaffB = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'POS2 Cashier Bala',
        email: staffBEmail,
        password: 'StaffPass123',
        role: 'BILLING_STAFF',
        employeeCode: `P2B-${runSuffix}`,
        designation: 'Cashier',
        assignedCounter: 'Register B',
      })
      .expect(201);
    staffBId = createStaffB.body.data.employee.id;
    createdUserIds.push(staffBId);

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

    const regCust = await request(app)
      .post('/api/v1/auth/register')
      .send({
        fullName: 'POS2 Blocked Customer',
        email: customerEmail,
        password: 'CustPass123',
      })
      .expect(201);
    createdUserIds.push(regCust.body.data.user.id);

    const catRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: `pos2-cat-${runSuffix}`,
        nameEn: 'POS2 Groceries',
        nameTa: 'மளிகை',
        isActive: true,
      })
      .expect(201);
    const categoryId = catRes.body.data.category.id as string;
    createdCategoryIds.push(categoryId);

    // 1) Packaged product without batches, stock 10, price 100.00 tax-inclusive 5%
    const pkgRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `P2-PKG-${runSuffix}`,
        barcode: `891${Date.now().toString().slice(-10)}`,
        slug: `p2-pkg-${runSuffix}`,
        nameEn: 'Sunflower Oil 1L',
        nameTa: 'சூரியகாந்தி எண்ணெய்',
        productType: 'PACKAGED',
        unitType: 'LITRE',
        unitLabel: '1 L',
        allowDecimalQty: false,
        minOrderQty: '1.000',
        qtyStep: '1.000',
        costPrice: '85.00',
        mrp: '120.00',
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
        note: 'Initial packaged stock',
      })
      .expect(200);

    // 2) Batch-tracked loose-weight product with two expiry batches (FEFO check)
    const batchProdRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `P2-RICE-${runSuffix}`,
        slug: `p2-rice-${runSuffix}`,
        nameEn: 'Ponni Rice Loose',
        nameTa: 'பொன்னி அரிசி',
        productType: 'LOOSE_WEIGHT',
        unitType: 'KG',
        unitLabel: 'kg',
        allowDecimalQty: true,
        minOrderQty: '0.500',
        qtyStep: '0.500',
        costPrice: '52.00',
        mrp: '80.00',
        sellingPrice: '60.00',
        gstRatePercent: 0,
        isTaxInclusive: true,
        trackBatches: true,
        status: 'PUBLISHED',
      })
      .expect(201);
    batchProdId = batchProdRes.body.data.product.id;
    createdProductIds.push(batchProdId);

    const earlyBatchRes = await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: batchProdId,
        batchNumber: `B-EARLY-${runSuffix}`,
        initialQty: '1.500',
        costPrice: '50.00',
        expiryDate: '2027-02-01',
        note: 'Earlier expiry batch',
      })
      .expect(201);
    earlyBatchId = earlyBatchRes.body.data.batch.id;

    const lateBatchRes = await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: batchProdId,
        batchNumber: `B-LATE-${runSuffix}`,
        initialQty: '5.000',
        costPrice: '54.00',
        expiryDate: '2027-08-01',
        note: 'Later expiry batch',
      })
      .expect(201);
    lateBatchId = lateBatchRes.body.data.batch.id;

    // 3) Limited-stock product (stock 1) for concurrent race check
    const raceProdRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `P2-RACE-${runSuffix}`,
        slug: `p2-race-${runSuffix}`,
        nameEn: 'Premium Honey Jar',
        nameTa: 'தேன் பாட்டில்',
        productType: 'PACKAGED',
        unitType: 'PCS',
        unitLabel: 'jar',
        allowDecimalQty: false,
        minOrderQty: '1.000',
        qtyStep: '1.000',
        costPrice: '200.00',
        mrp: '300.00',
        sellingPrice: '250.00',
        gstRatePercent: 0,
        isTaxInclusive: true,
        trackBatches: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    raceProdId = raceProdRes.body.data.product.id;
    createdProductIds.push(raceProdId);

    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: raceProdId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '1',
        note: 'Limited stock 1 jar',
      })
      .expect(200);
  });

  after(async () => {
    const userShifts = await prisma.posShift.findMany({
      where: { cashierId: { in: createdUserIds } },
      select: { id: true },
    });
    const shiftIds = userShifts.map((s) => s.id);
    if (shiftIds.length > 0) {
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
      await prisma.posHeldBill.deleteMany({ where: { shiftId: { in: shiftIds } } });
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

  it('rejects billing without an active OPEN shift cleanly', async () => {
    const app = createApp();

    const activeRes = await request(app)
      .get('/api/v1/pos/shifts/active')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);
    assert.equal(activeRes.body.data.shift, null);

    const noShiftRes = await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `noshift-${runSuffix}`,
        items: [{ productId: pkgProdId, quantity: '1' }],
        paymentMethod: 'CASH',
        cashReceived: '100.00',
      })
      .expect(400);
    assert.equal(noShiftRes.body.error.code, 'NO_ACTIVE_SHIFT');
  });

  it('enforces single OPEN shift per cashier (including concurrent opens), cash movements, held bill lifecycle, FEFO deduction, idempotency, receipts & shift closing variance', async () => {
    const app = createApp();

    // 1. Concurrent shift open -> strictly 1 succeeds, 1 rejects with 409 SHIFT_ALREADY_OPEN
    const [openRes1, openRes2] = await Promise.all([
      request(app)
        .post('/api/v1/pos/shifts/open')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ openingCash: '1000.00' }),
      request(app)
        .post('/api/v1/pos/shifts/open')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ openingCash: '1000.00' }),
    ]);

    const openStatuses = [openRes1.status, openRes2.status].sort();
    assert.deepEqual(openStatuses, [201, 409]);

    const openedShift =
      openRes1.status === 201 ? openRes1.body.data.shift : openRes2.body.data.shift;
    const shiftAId = openedShift.id as string;
    assert.equal(openedShift.counterName, 'Register A');
    assert.equal(openedShift.openingCash, '1000.00');
    assert.equal(openedShift.currentExpectedCash, '1000.00');

    // Duplicate sequential open also returns 409
    await request(app)
      .post('/api/v1/pos/shifts/open')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ openingCash: '500.00' })
      .expect(409);

    // 2. Staff B cannot view, modify cash, or close Staff A's shift
    await request(app)
      .get(`/api/v1/pos/shifts?cashierId=${staffAId}`)
      .set('Authorization', `Bearer ${staffBToken}`)
      .expect(403);
    await request(app)
      .post(`/api/v1/pos/shifts/${shiftAId}/cash-movements`)
      .set('Authorization', `Bearer ${staffBToken}`)
      .send({ type: 'CASH_IN', amount: '100.00', reason: 'Unauthorized' })
      .expect(403);
    await request(app)
      .post(`/api/v1/pos/shifts/${shiftAId}/close`)
      .set('Authorization', `Bearer ${staffBToken}`)
      .send({ countedCash: '1000.00' })
      .expect(403);

    // 3. Cash IN (+500) & Cash OUT (-200) -> expected cash becomes 1300.00; excessive cash out blocked
    const cashInRes = await request(app)
      .post(`/api/v1/pos/shifts/${shiftAId}/cash-movements`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ type: 'CASH_IN', amount: '500.00', reason: 'Added change float' })
      .expect(201);
    assert.equal(cashInRes.body.data.shift.currentExpectedCash, '1500.00');

    const cashOutRes = await request(app)
      .post(`/api/v1/pos/shifts/${shiftAId}/cash-movements`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ type: 'CASH_OUT', amount: '200.00', reason: 'Paid milk delivery vendor' })
      .expect(201);
    assert.equal(cashOutRes.body.data.shift.currentExpectedCash, '1300.00');

    await request(app)
      .post(`/api/v1/pos/shifts/${shiftAId}/cash-movements`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ type: 'CASH_OUT', amount: '5000.00', reason: 'Too high' })
      .expect(400);

    // 4. Held bill save does NOT reserve/deduct stock; optimistic concurrency works; unsettled held bill blocks closing
    const holdRes = await request(app)
      .post('/api/v1/pos/held-bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        label: 'Awaiting loose rice bag',
        items: [{ productId: batchProdId, quantity: '2.000' }],
        discount: { type: 'NONE', value: '0.00' },
      })
      .expect(201);
    const heldBillId = holdRes.body.data.heldBill.id as string;
    assert.equal(holdRes.body.data.heldBill.version, 1);

    // Check rice stock remains 6.500 (1.500 + 5.000) untouched while held
    const riceWhileHeld = await prisma.product.findUniqueOrThrow({ where: { id: batchProdId } });
    assert.equal(riceWhileHeld.stockQty.toString(), '6.5');

    // Update with correct expectedVersion=1 -> version becomes 2
    const patchRes = await request(app)
      .patch(`/api/v1/pos/held-bills/${heldBillId}`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        expectedVersion: 1,
        label: 'Updated rice label',
        items: [{ productId: batchProdId, quantity: '2.500' }],
        discount: { type: 'NONE', value: '0.00' },
      })
      .expect(200);
    assert.equal(patchRes.body.data.heldBill.version, 2);

    // Stale expectedVersion=1 rejected cleanly with 409 HELD_BILL_CONFLICT
    await request(app)
      .patch(`/api/v1/pos/held-bills/${heldBillId}`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        expectedVersion: 1,
        label: 'Stale overwrite',
        items: [{ productId: batchProdId, quantity: '1.000' }],
      })
      .expect(409);

    // Staff B cannot resume or cancel Staff A's held bill
    await request(app)
      .post(`/api/v1/pos/held-bills/${heldBillId}/resume`)
      .set('Authorization', `Bearer ${staffBToken}`)
      .send({ expectedVersion: 2 })
      .expect(403);

    // Closing shift blocked while heldBill is still HELD
    const blockedClose = await request(app)
      .post(`/api/v1/pos/shifts/${shiftAId}/close`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ countedCash: '1300.00' })
      .expect(409);
    assert.equal(blockedClose.body.error.code, 'UNSETTLED_HELD_BILLS');

    // Save a second held bill and cancel it cleanly
    const hold2Res = await request(app)
      .post('/api/v1/pos/held-bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        label: 'Temporary cancel hold',
        items: [{ productId: pkgProdId, quantity: '1' }],
      })
      .expect(201);
    await request(app)
      .post(`/api/v1/pos/held-bills/${hold2Res.body.data.heldBill.id}/cancel`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ reason: 'Customer walked out' })
      .expect(200);

    // Concurrent resume on heldBillId -> strictly 1 succeeds, 1 returns 409
    const [resume1, resume2] = await Promise.all([
      request(app)
        .post(`/api/v1/pos/held-bills/${heldBillId}/resume`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ expectedVersion: 2 }),
      request(app)
        .post(`/api/v1/pos/held-bills/${heldBillId}/resume`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ expectedVersion: 2 }),
    ]);
    assert.deepEqual([resume1.status, resume2.status].sort(), [200, 409]);
    const resumedPayload = resume1.status === 200 ? resume1.body.data : resume2.body.data;
    assert.equal(resumedPayload.heldBill.status, 'RESUMED');
    assert.equal(resumedPayload.preview.summary.totalAmount, '150.00'); // 2.500 * 60

    // 5. Reject underpaid cash, discount over staff 10% limit, and SPLIT payment cleanly
    await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `underpay-${runSuffix}`,
        items: [{ productId: pkgProdId, quantity: '1' }],
        paymentMethod: 'CASH',
        cashReceived: '90.00',
      })
      .expect(400);

    await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `overdisc-${runSuffix}`,
        items: [{ productId: pkgProdId, quantity: '1' }],
        discount: { type: 'PERCENT', value: '15.00' },
        paymentMethod: 'CASH',
        cashReceived: '100.00',
      })
      .expect(403);

    await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `splitbad-${runSuffix}`,
        items: [{ productId: pkgProdId, quantity: '1' }],
        paymentMethod: 'SPLIT',
      })
      .expect(400);

    // 6. Transactional CASH checkout from resumed held bill (2.5 kg Ponni Rice = 150.00 + 2 * 100.00 Oil = 200.00 => 350.00, 0% extra discount)
    // Cash tendered 500.00 -> changeGiven 150.00 -> shift cashSalesTotal MUST increase by 350.00 (NOT 500.00!)
    // Also tests duplicate concurrent idempotencyKey!
    const cashKey = `cashbill-${runSuffix}`;
    const billBody = {
      idempotencyKey: cashKey,
      heldBillId,
      items: [
        { productId: batchProdId, quantity: '2.500' },
        { productId: pkgProdId, quantity: '2' },
      ],
      discount: { type: 'NONE', value: '0.00' },
      paymentMethod: 'CASH',
      cashReceived: '500.00',
    };

    const [billRes1, billRes2] = await Promise.all([
      request(app)
        .post('/api/v1/pos/bills')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send(billBody),
      request(app)
        .post('/api/v1/pos/bills')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send(billBody),
    ]);
    assert.ok([200, 201].includes(billRes1.status));
    assert.ok([200, 201].includes(billRes2.status));
    assert.notEqual(billRes1.status, billRes2.status); // strictly one 201 create and one 200 replay!

    const createdBill = billRes1.body.data.bill;
    assert.equal(createdBill.id, billRes2.body.data.bill.id);
    assert.equal(createdBill.totalAmount, '350.00');
    assert.equal(createdBill.paymentStatus, 'PAID');
    assert.equal(createdBill.cashReceived, '500.00');
    assert.equal(createdBill.changeGiven, '150.00');

    // Explicit sequential idempotent replay returns 200 & original invoice
    const replayRes = await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send(billBody)
      .expect(200);
    assert.equal(replayRes.body.data.isIdempotentReplay, true);
    assert.equal(replayRes.body.data.bill.invoiceNumber, createdBill.invoiceNumber);

    // Reusing same idempotencyKey with different payload returns 409 IDEMPOTENCY_CONFLICT
    await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        ...billBody,
        items: [{ productId: pkgProdId, quantity: '1' }],
      })
      .expect(409);

    // Verify FEFO allocation: early batch (1.500) completely DEPLETED (0), late batch (5.000) reduced by 1.000 -> 4.000!
    const [earlyBatchDb, lateBatchDb, riceDb, oilDb] = await Promise.all([
      prisma.productBatch.findUniqueOrThrow({ where: { id: earlyBatchId } }),
      prisma.productBatch.findUniqueOrThrow({ where: { id: lateBatchId } }),
      prisma.product.findUniqueOrThrow({ where: { id: batchProdId } }),
      prisma.product.findUniqueOrThrow({ where: { id: pkgProdId } }),
    ]);
    assert.equal(earlyBatchDb.remainingQty.toString(), '0');
    assert.equal(earlyBatchDb.status, 'DEPLETED');
    assert.equal(lateBatchDb.remainingQty.toString(), '4');
    assert.equal(riceDb.stockQty.toString(), '4');
    assert.equal(oilDb.stockQty.toString(), '8');

    // 7. Non-cash UPI payment leaves paymentStatus PENDING and updates nonCashSalesTotal cleanly
    const upiRes = await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `upibill-${runSuffix}`,
        items: [{ productId: pkgProdId, quantity: '1' }],
        discount: { type: 'PERCENT', value: '10.00' }, // within 10% staff limit => 90.00
        paymentMethod: 'UPI',
      })
      .expect(201);
    assert.equal(upiRes.body.data.bill.paymentStatus, 'PENDING');
    assert.equal(upiRes.body.data.bill.totalAmount, '90.00');

    // 8. Receipt fetch & reprint (logs audit without mutating stock!)
    const receiptRes = await request(app)
      .get(`/api/v1/pos/bills/${createdBill.id}/receipt`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);
    assert.equal(receiptRes.body.data.receipt.sale.invoiceNumber, createdBill.invoiceNumber);
    assert.ok(receiptRes.body.data.receipt.store.storeNameEn.length > 0);

    await request(app)
      .get(`/api/v1/pos/bills/${createdBill.id}/receipt`)
      .set('Authorization', `Bearer ${staffBToken}`)
      .expect(403);

    const reprintRes = await request(app)
      .post(`/api/v1/pos/bills/${createdBill.id}/reprint`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);
    assert.equal(reprintRes.body.data.receipt.sale.id, createdBill.id);

    const oilAfterReprint = await prisma.product.findUniqueOrThrow({ where: { id: pkgProdId } });
    assert.equal(oilAfterReprint.stockQty.toString(), '7'); // 10 - 2 (cash) - 1 (upi) = 7, untouched by reprint

    const reprintAudit = await prisma.auditLog.findFirst({
      where: {
        actorUserId: staffAId,
        action: 'REPRINT_POS_RECEIPT',
        entityId: createdBill.id,
      },
    });
    assert.ok(reprintAudit);

    // 9. Concurrent stock race: Staff B opens shift, both Staff A and Staff B race to sell 1 jar of raceProd (stock 1)
    await request(app)
      .post('/api/v1/pos/shifts/open')
      .set('Authorization', `Bearer ${staffBToken}`)
      .send({ openingCash: '500.00' })
      .expect(201);

    const [raceA, raceB] = await Promise.all([
      request(app)
        .post('/api/v1/pos/bills')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          idempotencyKey: `race-a-${runSuffix}`,
          items: [{ productId: raceProdId, quantity: '1' }],
          paymentMethod: 'CARD',
        }),
      request(app)
        .post('/api/v1/pos/bills')
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({
          idempotencyKey: `race-b-${runSuffix}`,
          items: [{ productId: raceProdId, quantity: '1' }],
          paymentMethod: 'CARD',
        }),
    ]);

    assert.equal([raceA.status, raceB.status].filter((s) => s === 201).length, 1);
    assert.equal([raceA.status, raceB.status].filter((s) => s !== 201).length, 1);
    const raceProdAfter = await prisma.product.findUniqueOrThrow({ where: { id: raceProdId } });
    assert.equal(raceProdAfter.stockQty.toString(), '0');

    // 10. Close Staff A shift: expectedCash = 1000 + 350 (CASH only!) + 500 - 200 = 1650.00; count 1645.00 => variance -5.00
    const closeRes = await request(app)
      .post(`/api/v1/pos/shifts/${shiftAId}/close`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ countedCash: '1645.00', closingNote: 'Short 5 rupees coin' })
      .expect(200);
    assert.equal(closeRes.body.data.shift.status, 'CLOSED');
    assert.equal(closeRes.body.data.shift.cashSalesTotal, '350.00');
    assert.equal(closeRes.body.data.shift.expectedCash, '1650.00');
    assert.equal(closeRes.body.data.shift.variance, '-5.00');

    // Idempotent close retry with same countedCash & note returns 200 without corrupting shift
    const idempotentClose = await request(app)
      .post(`/api/v1/pos/shifts/${shiftAId}/close`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ countedCash: '1645.00', closingNote: 'Short 5 rupees coin' })
      .expect(200);
    assert.equal(idempotentClose.body.data.shift.variance, '-5.00');

    // Conflicting close retry returns 409
    await request(app)
      .post(`/api/v1/pos/shifts/${shiftAId}/close`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ countedCash: '1650.00' })
      .expect(409);

    // Billing after shift closed fails cleanly with NO_ACTIVE_SHIFT / SHIFT_CLOSED
    await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        idempotencyKey: `afterclose-${runSuffix}`,
        shiftId: shiftAId,
        items: [{ productId: pkgProdId, quantity: '1' }],
        paymentMethod: 'CASH',
        cashReceived: '100.00',
      })
      .expect(400);

    // Admin cross-cashier view of Staff A's shift & receipt succeeds, plus Admin discount override up to 25%
    const adminShiftView = await request(app)
      .get(`/api/v1/pos/shifts/${shiftAId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.equal(adminShiftView.body.data.shift.movements.length, 2);

    const adminOpen = await request(app)
      .post('/api/v1/pos/shifts/open')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ openingCash: '200.00' })
      .expect(201);
    const adminBillRes = await request(app)
      .post('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        idempotencyKey: `admdisc-${runSuffix}`,
        shiftId: adminOpen.body.data.shift.id,
        items: [{ productId: pkgProdId, quantity: '1' }],
        discount: { type: 'PERCENT', value: '20.00' }, // >10% staff cap, <=25% admin cap
        paymentMethod: 'CASH',
        cashReceived: '100.00',
      })
      .expect(201);
    assert.equal(adminBillRes.body.data.bill.totalAmount, '80.00');
    assert.equal(adminId.length > 0, true);
  });
});
