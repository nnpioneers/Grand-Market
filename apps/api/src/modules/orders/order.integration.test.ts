import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { BatchStatus, OrderStatus, PaymentGateway, PaymentStatus, UserRole } from '@prisma/client';
import { createApp } from '../../app';
import { prisma } from '../../config/prisma';
import { hashPassword } from '../../utils/password';

function isoDaysFromNow(offsetDays: number): string {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + offsetDays);
  return dt.toISOString().slice(0, 10);
}

describe('Online Order Checkout, Idempotency, FEFO & Cancellation Integration Tests (PostgreSQL)', () => {
  const runSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const adminEmail = `ord-adm-${runSuffix}@test-gm.local`;
  const staffEmail = `ord-pos-${runSuffix}@test-gm.local`;
  const custAEmail = `ord-a-${runSuffix}@test-gm.local`;
  const custBEmail = `ord-b-${runSuffix}@test-gm.local`;

  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdProductIds: string[] = [];
  const raceCustTokens: string[] = [];

  let adminToken = '';
  let staffToken = '';
  let custAToken = '';
  let custBToken = '';
  let custAId = '';
  let custBId = '';

  let categoryId = '';
  let custAAddressId = '';
  let custBAddressId = '';
  let pkgExclTaxProdId = '';
  let looseInclTaxProdId = '';
  let fefoProdId = '';
  let fefoBatchSoonerId = '';
  let fefoBatchLaterId = '';
  let limitedRaceProdId = '';
  let soonToUnpublishProdId = '';

  before(async () => {
    const app = createApp();

    // Ensure StoreSetting row 1 has known default storefront flags for deterministic assertions
    await prisma.storeSetting.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1 },
    });

    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        fullName: 'Orders Test Admin',
        passwordHash: await hashPassword('AdminPass123'),
        role: UserRole.ADMIN,
        isActive: true,
        employeeProfile: {
          create: { employeeCode: `ORD-ADM-${runSuffix}`, designation: 'Admin' },
        },
      },
    });
    createdUserIds.push(admin.id);

    const staff = await prisma.user.create({
      data: {
        email: staffEmail,
        fullName: 'Orders Test Staff',
        passwordHash: await hashPassword('StaffPass123'),
        role: UserRole.BILLING_STAFF,
        isActive: true,
        employeeProfile: {
          create: { employeeCode: `ORD-POS-${runSuffix}`, designation: 'Cashier' },
        },
      },
    });
    createdUserIds.push(staff.id);

    const regA = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Order Customer A',
      email: custAEmail,
      password: 'CustPass123',
    });
    assert.equal(regA.status, 201);
    custAToken = regA.body.data.accessToken;
    custAId = regA.body.data.user.id;
    createdUserIds.push(custAId);

    const regB = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Order Customer B',
      email: custBEmail,
      password: 'CustPass123',
    });
    assert.equal(regB.status, 201);
    custBToken = regB.body.data.accessToken;
    custBId = regB.body.data.user.id;
    createdUserIds.push(custBId);

    // 5 additional customer accounts for multi-customer limited-stock race testing
    for (let i = 0; i < 5; i += 1) {
      const regRace = await request(app)
        .post('/api/v1/auth/register')
        .send({
          fullName: `Race Customer ${i}`,
          email: `ord-race-${i}-${runSuffix}@test-gm.local`,
          password: 'CustPass123',
        });
      assert.equal(regRace.status, 201);
      raceCustTokens.push(regRace.body.data.accessToken);
      createdUserIds.push(regRace.body.data.user.id);
    }

    const adminLogin = await request(app).post('/api/v1/auth/admin/login').send({
      identifier: adminEmail,
      password: 'AdminPass123',
    });
    assert.equal(adminLogin.status, 200);
    adminToken = adminLogin.body.data.accessToken;

    const staffLogin = await request(app).post('/api/v1/auth/pos/login').send({
      identifier: staffEmail,
      password: 'StaffPass123',
    });
    assert.equal(staffLogin.status, 200);
    staffToken = staffLogin.body.data.accessToken;

    // Create addresses for Customer A and Customer B
    const addrARes = await request(app)
      .post('/api/v1/customer/addresses')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        label: 'Home',
        recipientName: 'Ananya Sundar',
        phone: '9876543210',
        line1: '12 Gandhi Nagar Main Rd',
        city: 'Chennai',
        state: 'Tamil Nadu',
        postalCode: '600020',
        isDefault: true,
      })
      .expect(201);
    custAAddressId = addrARes.body.data.address.id;

    const addrBRes = await request(app)
      .post('/api/v1/customer/addresses')
      .set('Authorization', `Bearer ${custBToken}`)
      .send({
        label: 'Office',
        recipientName: 'Bala Krishnan',
        phone: '9876543211',
        line1: '45 Anna Salai',
        city: 'Chennai',
        state: 'Tamil Nadu',
        postalCode: '600002',
        isDefault: true,
      })
      .expect(201);
    custBAddressId = addrBRes.body.data.address.id;

    const catRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        nameEn: `Order Test Cat ${runSuffix}`,
        nameTa: `ஆர்டர் பிரிவு ${runSuffix}`,
        isActive: true,
      })
      .expect(201);
    categoryId = catRes.body.data.category.id;
    createdCategoryIds.push(categoryId);

    // 1. Packaged 18% GST exclusive (non-batch) -> 100.00 + 18% = 118.00/unit, stock 20
    const pkgRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `ORD-PKG-${runSuffix}`,
        nameEn: 'Sunflower Oil 1L',
        nameTa: 'சூரியகாந்தி எண்ணெய் 1லி',
        productType: 'PACKAGED',
        unitType: 'PACK',
        unitLabel: '1L bottle',
        allowDecimalQty: false,
        costPrice: '80.00',
        mrp: '140.00',
        sellingPrice: '100.00',
        gstRatePercent: 18,
        isTaxInclusive: false,
        trackBatches: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    pkgExclTaxProdId = pkgRes.body.data.product.id;
    createdProductIds.push(pkgExclTaxProdId);

    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: pkgExclTaxProdId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '20',
        note: 'Opening order test stock',
      })
      .expect(200);

    // 2. Loose-weight 5% GST inclusive (non-batch) -> 80.00/kg, step 0.250, stock 10 kg
    const looseRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `ORD-LOOSE-${runSuffix}`,
        nameEn: 'Raw Ponni Rice',
        nameTa: 'பச்சரிசி',
        productType: 'LOOSE_WEIGHT',
        unitType: 'KG',
        unitLabel: 'kg',
        allowDecimalQty: true,
        minOrderQty: '0.250',
        qtyStep: '0.250',
        costPrice: '60.00',
        mrp: '95.00',
        sellingPrice: '80.00',
        gstRatePercent: 5,
        isTaxInclusive: true,
        trackBatches: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    looseInclTaxProdId = looseRes.body.data.product.id;
    createdProductIds.push(looseInclTaxProdId);

    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: looseInclTaxProdId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '10.000',
        note: 'Opening rice stock',
      })
      .expect(200);

    // 3. Batch-tracked FEFO product: batch SOONER (5d, qty 3 @ 40.00) + LATER (30d, qty 5 @ 50.00)
    const fefoRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `ORD-FEFO-${runSuffix}`,
        nameEn: 'Fresh Paneer 200g',
        nameTa: 'பன்னீர் 200கி',
        productType: 'PACKAGED',
        unitType: 'PACK',
        unitLabel: '200g pack',
        allowDecimalQty: false,
        costPrice: '45.00',
        mrp: '90.00',
        sellingPrice: '80.00',
        gstRatePercent: 5,
        isTaxInclusive: true,
        trackBatches: true,
        status: 'PUBLISHED',
      })
      .expect(201);
    fefoProdId = fefoRes.body.data.product.id;
    createdProductIds.push(fefoProdId);

    const bLater = await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: fefoProdId,
        batchNumber: 'ORD-LATER',
        expiryDate: isoDaysFromNow(30),
        costPrice: '50.00',
        initialQty: '5',
      })
      .expect(201);
    fefoBatchLaterId = bLater.body.data.batch.id;

    const bSoon = await request(app)
      .post('/api/v1/admin/inventory/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: fefoProdId,
        batchNumber: 'ORD-SOON',
        expiryDate: isoDaysFromNow(5),
        costPrice: '40.00',
        initialQty: '3',
      })
      .expect(201);
    fefoBatchSoonerId = bSoon.body.data.batch.id;

    // 4. Limited stock race product (2 units total)
    const raceRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `ORD-RACE-${runSuffix}`,
        nameEn: 'Limited Honey Jar',
        nameTa: 'தேன் பாட்டில்',
        unitLabel: '500g',
        costPrice: '150.00',
        mrp: '250.00',
        sellingPrice: '220.00',
        trackBatches: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    limitedRaceProdId = raceRes.body.data.product.id;
    createdProductIds.push(limitedRaceProdId);

    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: limitedRaceProdId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '2',
        note: 'Race test stock',
      })
      .expect(200);

    // 5. Rollback test product (published now, then unpublished right before checkout)
    const unpubRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `ORD-UNPUB-${runSuffix}`,
        nameEn: 'Seasonal Sweet Box',
        nameTa: 'இனிப்பு பெட்டி',
        unitLabel: 'box',
        costPrice: '100.00',
        mrp: '150.00',
        sellingPrice: '140.00',
        trackBatches: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    soonToUnpublishProdId = unpubRes.body.data.product.id;
    createdProductIds.push(soonToUnpublishProdId);

    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: soonToUnpublishProdId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '5',
        note: 'Rollback test stock',
      })
      .expect(200);
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      await prisma.onlineOrder.deleteMany({ where: { customerId: { in: createdUserIds } } });
      await prisma.cart.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.auditLog.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
    }
    if (createdProductIds.length > 0) {
      await prisma.inventoryMovement.deleteMany({
        where: { productId: { in: createdProductIds } },
      });
      await prisma.productBatch.deleteMany({ where: { productId: { in: createdProductIds } } });
      await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
    }
    if (createdCategoryIds.length > 0) {
      await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.address.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('enforces RBAC, address ownership, client tampering rejection, and unconfigured Razorpay blocking', async () => {
    const app = createApp();

    // RBAC checks
    await request(app).get('/api/v1/customer/orders').expect(401);
    await request(app)
      .get('/api/v1/customer/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);
    await request(app)
      .post('/api/v1/customer/orders')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        idempotencyKey: `staff-try-${runSuffix}`,
        fulfillmentType: 'STORE_PICKUP',
        paymentMethod: 'PAY_AT_STORE',
      })
      .expect(403);

    // Put 1 packaged unit into Customer A's cart
    await request(app)
      .put('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ productId: pkgExclTaxProdId, quantity: '1' })
      .expect(200);

    // Client-tampered totalAmount / deliveryFee rejected by strict Zod validation
    await request(app)
      .post('/api/v1/customer/orders')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        idempotencyKey: `tamper-${runSuffix}`,
        fulfillmentType: 'HOME_DELIVERY',
        addressId: custAAddressId,
        paymentMethod: 'COD',
        totalAmount: '1.00',
      })
      .expect(400);

    // Cross-customer address ownership check: Customer A cannot use Customer B's address
    const wrongAddrRes = await request(app)
      .post('/api/v1/customer/orders')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        idempotencyKey: `wrong-addr-${runSuffix}`,
        fulfillmentType: 'HOME_DELIVERY',
        addressId: custBAddressId,
        paymentMethod: 'COD',
      });
    assert.equal(wrongAddrRes.status, 404);
    assert.equal(wrongAddrRes.body.error.code, 'ADDRESS_NOT_FOUND');

    // Razorpay adapter must NOT simulate success before verified webhook milestone
    const rzpRes = await request(app)
      .post('/api/v1/customer/orders')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        idempotencyKey: `rzp-unconfigured-${runSuffix}`,
        fulfillmentType: 'HOME_DELIVERY',
        addressId: custAAddressId,
        paymentMethod: 'RAZORPAY',
      });
    assert.equal(rzpRes.status, 501);
    assert.equal(rzpRes.body.error.code, 'PAYMENT_GATEWAY_NOT_CONFIGURED');

    // Verify stock stayed completely untouched at 20
    const pkgDb = await prisma.product.findUnique({ where: { id: pkgExclTaxProdId } });
    assert.equal(pkgDb?.stockQty.toString(), '20');
  });

  it('places COD order with exact server GST & delivery fee, freezes snapshots, and handles concurrent & repeated idempotency', async () => {
    const app = createApp();

    // Cart: 1 unit pkgExcl (100 + 18% = 118.00) + 1.500 kg looseIncl (120.00 incl 5% tax) => itemsTotal 238.00 (< 500 -> +30.00 delivery = 268.00)
    await request(app)
      .put('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ productId: pkgExclTaxProdId, quantity: '1' })
      .expect(200);
    await request(app)
      .put('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ productId: looseInclTaxProdId, quantity: '1.500' })
      .expect(200);

    const idemKey = `cod-idem-${runSuffix}`;

    // Fire 4 concurrent checkout requests with identical (customerA, idemKey)
    const concurrentResults = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(app)
          .post('/api/v1/customer/orders')
          .set('Authorization', `Bearer ${custAToken}`)
          .send({
            idempotencyKey: idemKey,
            fulfillmentType: 'HOME_DELIVERY',
            addressId: custAAddressId,
            paymentMethod: 'COD',
            customerNote: 'Call before delivery',
          }),
      ),
    );

    const createdCount = concurrentResults.filter((r) => r.status === 201).length;
    const replayCount = concurrentResults.filter((r) => r.status === 200).length;
    assert.equal(createdCount, 1);
    assert.equal(replayCount, 3);

    const orderIds = new Set(concurrentResults.map((r) => r.body.data.order.id));
    assert.equal(orderIds.size, 1);

    // Sequential retry also returns exact same order cleanly
    const seqReplay = await request(app)
      .post('/api/v1/customer/orders')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        idempotencyKey: idemKey,
        fulfillmentType: 'HOME_DELIVERY',
        addressId: custAAddressId,
        paymentMethod: 'COD',
      });
    assert.equal(seqReplay.status, 200);
    assert.equal(seqReplay.body.data.idempotentReplay, true);

    const order = seqReplay.body.data.order;
    assert.equal(order.status, OrderStatus.PENDING);
    assert.equal(order.paymentMethod, 'COD');
    assert.equal(order.paymentStatus, PaymentStatus.PENDING);
    assert.equal(order.subtotal, '214.29');
    assert.equal(order.taxAmount, '23.71');
    assert.equal(order.cgstAmount, '11.86');
    assert.equal(order.sgstAmount, '11.85');
    assert.equal(order.deliveryFee, '30.00');
    assert.equal(order.totalAmount, '268.00');
    assert.equal(order.items.length, 2);
    assert.equal(order.statusHistory.length, 1);
    assert.equal(order.shippingAddressSnapshot.recipientName, 'Ananya Sundar');

    // Verify cart was cleared & stock was deducted STRICTLY ONCE (20 -> 19, 10 -> 8.500)
    const cartAfter = await request(app)
      .get('/api/v1/customer/cart')
      .set('Authorization', `Bearer ${custAToken}`)
      .expect(200);
    assert.equal(cartAfter.body.data.cart.items.length, 0);

    const [pkgAfter, looseAfter, paymentRows] = await Promise.all([
      prisma.product.findUnique({ where: { id: pkgExclTaxProdId } }),
      prisma.product.findUnique({ where: { id: looseInclTaxProdId } }),
      prisma.paymentTransaction.findMany({ where: { onlineOrderId: order.id } }),
    ]);
    assert.equal(pkgAfter?.stockQty.toString(), '19');
    assert.equal(looseAfter?.stockQty.toString(), '8.5');
    assert.equal(paymentRows.length, 1);
    assert.equal(paymentRows[0]?.gateway, PaymentGateway.MANUAL_COD);
    assert.equal(paymentRows[0]?.status, PaymentStatus.PENDING);

    // Order ownership: Customer B cannot read or cancel Customer A's order
    await request(app)
      .get(`/api/v1/customer/orders/${order.id}`)
      .set('Authorization', `Bearer ${custBToken}`)
      .expect(404);
    await request(app)
      .post(`/api/v1/customer/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${custBToken}`)
      .send({ reason: 'Unauthorized attempt' })
      .expect(404);

    // Customer A order history returns the created order
    const histRes = await request(app)
      .get('/api/v1/customer/orders?page=1&limit=10')
      .set('Authorization', `Bearer ${custAToken}`)
      .expect(200);
    assert.equal(histRes.body.data.length, 1);
    assert.equal(histRes.body.data[0].id, order.id);

    // Idempotent cancellation: cancels cleanly, restores stock ONCE, and sets payment status to FAILED
    const cancel1 = await request(app)
      .post(`/api/v1/customer/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ reason: 'Customer rescheduled' });
    assert.equal(cancel1.status, 200);
    assert.equal(cancel1.body.data.idempotentReplay, false);
    assert.equal(cancel1.body.data.order.status, OrderStatus.CANCELLED);
    assert.equal(cancel1.body.data.order.paymentStatus, PaymentStatus.FAILED);
    assert.equal(cancel1.body.data.order.statusHistory.length, 2);

    // Repeat cancel is idempotent (no double-restoration)
    const cancel2 = await request(app)
      .post(`/api/v1/customer/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ reason: 'Double click cancel' });
    assert.equal(cancel2.status, 200);
    assert.equal(cancel2.body.data.idempotentReplay, true);

    const [pkgRestored, looseRestored, paymentAfterCancel] = await Promise.all([
      prisma.product.findUnique({ where: { id: pkgExclTaxProdId } }),
      prisma.product.findUnique({ where: { id: looseInclTaxProdId } }),
      prisma.paymentTransaction.findUnique({ where: { id: paymentRows[0]!.id } }),
    ]);
    assert.equal(pkgRestored?.stockQty.toString(), '20');
    assert.equal(looseRestored?.stockQty.toString(), '10');
    assert.equal(paymentAfterCancel?.status, PaymentStatus.FAILED);

    // Non-cancellable DELIVERED state check
    await prisma.onlineOrder.update({
      where: { id: order.id },
      data: { status: OrderStatus.DELIVERED },
    });
    const deliveredCancel = await request(app)
      .post(`/api/v1/customer/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ reason: 'Too late' });
    assert.equal(deliveredCancel.status, 409);
    assert.equal(deliveredCancel.body.error.code, 'ORDER_CANNOT_BE_CANCELLED');
  });

  it('supports STORE_PICKUP with PAY_AT_STORE, FEFO allocation, quarantined restore guard, and atomic multi-product rollback', async () => {
    const app = createApp();

    // Add 4 FEFO packs + 1 rollback-victim unit? First test pure FEFO + STORE_PICKUP:
    // FEFO product has SOON (qty 3 @ 40.00) and LATER (qty 5 @ 50.00). Buy 4 => consumes all 3 SOON + 1 LATER.
    await request(app)
      .put('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custBToken}`)
      .send({ productId: fefoProdId, quantity: '4' })
      .expect(200);

    const pickupRes = await request(app)
      .post('/api/v1/customer/orders')
      .set('Authorization', `Bearer ${custBToken}`)
      .send({
        idempotencyKey: `pickup-fefo-${runSuffix}`,
        fulfillmentType: 'STORE_PICKUP',
        paymentMethod: 'PAY_AT_STORE',
      });
    assert.equal(pickupRes.status, 201);
    const fefoOrderId = pickupRes.body.data.order.id as string;
    assert.equal(pickupRes.body.data.order.deliveryFee, '0.00');
    assert.equal(pickupRes.body.data.order.shippingAddressSnapshot, null);
    assert.equal(pickupRes.body.data.order.totalAmount, '320.00');

    const [soonDb, laterDb, allocations] = await Promise.all([
      prisma.productBatch.findUnique({ where: { id: fefoBatchSoonerId } }),
      prisma.productBatch.findUnique({ where: { id: fefoBatchLaterId } }),
      prisma.batchAllocation.findMany({
        where: { onlineOrderItem: { orderId: fefoOrderId } },
        orderBy: { allocatedQty: 'desc' },
      }),
    ]);
    assert.equal(soonDb?.status, BatchStatus.DEPLETED);
    assert.equal(soonDb?.remainingQty.toString(), '0');
    assert.equal(laterDb?.status, BatchStatus.ACTIVE);
    assert.equal(laterDb?.remainingQty.toString(), '4');
    assert.equal(allocations.length, 2);

    // Quarantine SOONER batch before cancellation -> cancelling order restores LATER (1 unit -> sellable=5), NOT quarantined SOONER!
    await request(app)
      .patch(`/api/v1/admin/inventory/batches/${fefoBatchSoonerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'QUARANTINED', note: 'Hold recalled batch' })
      .expect(200);

    await request(app)
      .post(`/api/v1/customer/orders/${fefoOrderId}/cancel`)
      .set('Authorization', `Bearer ${custBToken}`)
      .send({ reason: 'Cancel pickup' })
      .expect(200);

    const [fefoProdAfterCancel, soonAfterCancel, laterAfterCancel] = await Promise.all([
      prisma.product.findUnique({ where: { id: fefoProdId } }),
      prisma.productBatch.findUnique({ where: { id: fefoBatchSoonerId } }),
      prisma.productBatch.findUnique({ where: { id: fefoBatchLaterId } }),
    ]);
    assert.equal(fefoProdAfterCancel?.stockQty.toString(), '5');
    assert.equal(soonAfterCancel?.status, BatchStatus.QUARANTINED);
    assert.equal(soonAfterCancel?.remainingQty.toString(), '3');
    assert.equal(laterAfterCancel?.remainingQty.toString(), '5');

    // Atomic rollback test: put 2 items in Customer B's cart (pkgExcl=2 units + soonToUnpublish=1 unit),
    // then Admin unpublishes soonToUnpublishProdId before checkout -> WHOLE order fails 409 and pkgExcl stays untouched!
    await request(app)
      .put('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custBToken}`)
      .send({ productId: pkgExclTaxProdId, quantity: '2' })
      .expect(200);
    await request(app)
      .put('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custBToken}`)
      .send({ productId: soonToUnpublishProdId, quantity: '1' })
      .expect(200);

    await request(app)
      .patch(`/api/v1/admin/products/${soonToUnpublishProdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'DRAFT' })
      .expect(200);

    const pkgBeforeRollback = await prisma.product.findUnique({ where: { id: pkgExclTaxProdId } });

    const rollbackRes = await request(app)
      .post('/api/v1/customer/orders')
      .set('Authorization', `Bearer ${custBToken}`)
      .send({
        idempotencyKey: `rollback-${runSuffix}`,
        fulfillmentType: 'STORE_PICKUP',
        paymentMethod: 'PAY_AT_STORE',
      });
    assert.equal(rollbackRes.status, 409);

    const pkgAfterRollback = await prisma.product.findUnique({ where: { id: pkgExclTaxProdId } });
    assert.equal(pkgAfterRollback?.stockQty.toString(), pkgBeforeRollback?.stockQty.toString());
  });

  it('prevents overselling across 5 concurrent customers racing for 2 last units', async () => {
    const app = createApp();

    // All 5 customers legitimately add 1 unit to their cart while 2 units exist
    await Promise.all(
      raceCustTokens.map((token) =>
        request(app)
          .put('/api/v1/customer/cart/items')
          .set('Authorization', `Bearer ${token}`)
          .send({ productId: limitedRaceProdId, quantity: '1' })
          .expect(200),
      ),
    );

    // Execute all 5 checkouts simultaneously
    const outcomes = await Promise.all(
      raceCustTokens.map((token, idx) =>
        request(app)
          .post('/api/v1/customer/orders')
          .set('Authorization', `Bearer ${token}`)
          .send({
            idempotencyKey: `race-win-${idx}-${runSuffix}`,
            fulfillmentType: 'STORE_PICKUP',
            paymentMethod: 'PAY_AT_STORE',
          }),
      ),
    );

    const wins = outcomes.filter((r) => r.status === 201);
    const losses = outcomes.filter((r) => r.status === 409);
    assert.equal(wins.length, 2);
    assert.equal(losses.length, 3);

    const raceProdAfter = await prisma.product.findUnique({ where: { id: limitedRaceProdId } });
    assert.equal(raceProdAfter?.stockQty.toString(), '0');
  });
});
