import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { UserRole } from '@prisma/client';
import { createApp } from '../../app';
import { prisma } from '../../config/prisma';
import { hashPassword } from '../../utils/password';

describe('Persistent Shopping Cart & Guest-Merge API Integration Tests (PostgreSQL)', () => {
  const runSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const adminEmail = `cart-adm-${runSuffix}@test-gm.local`;
  const staffEmail = `cart-pos-${runSuffix}@test-gm.local`;
  const custAEmail = `cart-a-${runSuffix}@test-gm.local`;
  const custBEmail = `cart-b-${runSuffix}@test-gm.local`;

  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdProductIds: string[] = [];

  let adminToken = '';
  let staffToken = '';
  let custAToken = '';
  let custBToken = '';

  let activeCategoryId = '';
  let inactiveCategoryId = '';
  let packagedProductId = '';
  let looseProductId = '';
  let draftProductId = '';
  let inactiveCatProductId = '';

  before(async () => {
    const app = createApp();

    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        fullName: 'Cart Test Admin',
        passwordHash: await hashPassword('AdminPass123'),
        role: UserRole.ADMIN,
        isActive: true,
        employeeProfile: {
          create: { employeeCode: `CART-ADM-${runSuffix}`, designation: 'Admin' },
        },
      },
    });
    createdUserIds.push(admin.id);

    const staff = await prisma.user.create({
      data: {
        email: staffEmail,
        fullName: 'Cart Test Staff',
        passwordHash: await hashPassword('StaffPass123'),
        role: UserRole.BILLING_STAFF,
        isActive: true,
        employeeProfile: {
          create: { employeeCode: `CART-POS-${runSuffix}`, designation: 'Cashier' },
        },
      },
    });
    createdUserIds.push(staff.id);

    const regA = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Cart Customer A',
      email: custAEmail,
      password: 'CustPass123',
    });
    assert.equal(regA.status, 201);
    custAToken = regA.body.data.accessToken;
    createdUserIds.push(regA.body.data.user.id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Cart Customer B',
      email: custBEmail,
      password: 'CustPass123',
    });
    assert.equal(regB.status, 201);
    custBToken = regB.body.data.accessToken;
    createdUserIds.push(regB.body.data.user.id);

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

    const activeCatRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        nameEn: `Cart Active Cat ${runSuffix}`,
        nameTa: `கூடை பிரிவு ${runSuffix}`,
        isActive: true,
      })
      .expect(201);
    activeCategoryId = activeCatRes.body.data.category.id;
    createdCategoryIds.push(activeCategoryId);

    const inactiveCatRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        nameEn: `Cart Inactive Cat ${runSuffix}`,
        nameTa: `முடக்கப்பட்ட பிரிவு ${runSuffix}`,
        isActive: false,
      })
      .expect(201);
    inactiveCategoryId = inactiveCatRes.body.data.category.id;
    createdCategoryIds.push(inactiveCategoryId);

    // Packaged product: 100.00 (+18% GST exclusive = 118.00/unit), trackBatches=false, stock=5
    const pkgRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: activeCategoryId,
        sku: `CART-PKG-${runSuffix}`,
        nameEn: 'Packaged Coffee 250g',
        nameTa: 'காபி தூள் 250கி',
        productType: 'PACKAGED',
        unitType: 'PACK',
        unitLabel: '250g pack',
        allowDecimalQty: false,
        minOrderQty: '1.000',
        qtyStep: '1.000',
        costPrice: '70.00',
        mrp: '120.00',
        sellingPrice: '100.00',
        gstRatePercent: 18,
        isTaxInclusive: false,
        trackBatches: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    packagedProductId = pkgRes.body.data.product.id;
    createdProductIds.push(packagedProductId);

    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: packagedProductId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '5',
        note: 'Opening cart test stock',
      })
      .expect(200);

    // Loose-weight product: 80.00/kg (5% GST inclusive), step=0.250, min=0.250, stock=2.000 kg
    const looseRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: activeCategoryId,
        sku: `CART-LOOSE-${runSuffix}`,
        nameEn: 'Loose Red Gram',
        nameTa: 'துவரம் பருப்பு',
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
    looseProductId = looseRes.body.data.product.id;
    createdProductIds.push(looseProductId);

    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: looseProductId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '2.000',
        note: 'Opening loose dal stock',
      })
      .expect(200);

    // Unpublished DRAFT product
    const draftRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: activeCategoryId,
        sku: `CART-DRAFT-${runSuffix}`,
        nameEn: 'Unpublished Tea',
        nameTa: 'தேயிலை',
        unitLabel: '250g',
        costPrice: '50.00',
        mrp: '90.00',
        sellingPrice: '80.00',
        status: 'DRAFT',
      })
      .expect(201);
    draftProductId = draftRes.body.data.product.id;
    createdProductIds.push(draftProductId);

    // Published product inside INACTIVE category
    const inactProdRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: inactiveCategoryId,
        sku: `CART-INACT-${runSuffix}`,
        nameEn: 'Hidden Category Oil',
        nameTa: 'எண்ணெய்',
        unitLabel: '1L',
        costPrice: '100.00',
        mrp: '160.00',
        sellingPrice: '150.00',
        trackBatches: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    inactiveCatProductId = inactProdRes.body.data.product.id;
    createdProductIds.push(inactiveCatProductId);
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      await prisma.cart.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.auditLog.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
      await prisma.inventoryMovement.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
    }
    if (createdProductIds.length > 0) {
      await prisma.inventoryMovement.deleteMany({
        where: { productId: { in: createdProductIds } },
      });
      await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
    }
    if (createdCategoryIds.length > 0) {
      await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('enforces CUSTOMER-only RBAC and rejects unauthenticated, ADMIN, and BILLING_STAFF access', async () => {
    const app = createApp();

    await request(app).get('/api/v1/customer/cart').expect(401);
    await request(app)
      .get('/api/v1/customer/cart')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);
    await request(app)
      .get('/api/v1/customer/cart')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(403);
    await request(app)
      .post('/api/v1/customer/cart/merge')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [] })
      .expect(403);
  });

  it('validates packaged/loose quantities, unpublished/inactive rejections, stock checks without reserving, and cart isolation', async () => {
    const app = createApp();

    // Rejects client-tampered fields via strict schema
    await request(app)
      .post('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        productId: packagedProductId,
        quantity: '1',
        sellingPrice: '1.00',
      })
      .expect(400);

    // Rejects fractional quantity on packaged item
    const fracErr = await request(app)
      .post('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ productId: packagedProductId, quantity: '1.500' });
    assert.equal(fracErr.status, 400);
    assert.equal(fracErr.body.error.code, 'INVALID_QUANTITY');

    // Rejects invalid loose-weight step (0.300 invalid for 0.250 step)
    const stepErr = await request(app)
      .post('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ productId: looseProductId, quantity: '0.300' });
    assert.equal(stepErr.status, 400);

    // Rejects DRAFT product and inactive category product
    await request(app)
      .post('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ productId: draftProductId, quantity: '1' })
      .expect(409);

    await request(app)
      .post('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ productId: inactiveCatProductId, quantity: '1' })
      .expect(409);

    // Rejects exceeding available stock (6 > 5) without modifying DB Product.stockQty
    const stockErr = await request(app)
      .post('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ productId: packagedProductId, quantity: '6' });
    assert.equal(stockErr.status, 409);
    assert.equal(stockErr.body.error.code, 'INSUFFICIENT_STOCK');

    // Add valid packaged (2 units => 236.00) and loose weight (0.750 kg => 60.00)
    await request(app)
      .post('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ productId: packagedProductId, quantity: '2' })
      .expect(200);

    const cartAfterLoose = await request(app)
      .post('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ productId: looseProductId, quantity: '0.750' });
    assert.equal(cartAfterLoose.status, 200);

    const cartA = cartAfterLoose.body.data.cart;
    assert.equal(cartA.items.length, 2);
    assert.equal(cartA.hasBlockingIssues, false);
    assert.equal(cartA.pricing.itemsTotal, '296.00');
    assert.equal(cartA.pricing.deliveryFee, '30.00');
    assert.equal(cartA.pricing.totalAmount, '326.00');

    // Verify Store Pickup preview waives delivery fee cleanly
    const pickupRes = await request(app)
      .get('/api/v1/customer/cart?fulfillmentType=STORE_PICKUP')
      .set('Authorization', `Bearer ${custAToken}`);
    assert.equal(pickupRes.status, 200);
    assert.equal(pickupRes.body.data.cart.pricing.deliveryFee, '0.00');
    assert.equal(pickupRes.body.data.cart.pricing.totalAmount, '296.00');

    // Verify Product.stockQty was NEVER reserved or deducted by cart actions
    const pkgDb = await prisma.product.findUnique({ where: { id: packagedProductId } });
    assert.equal(pkgDb?.stockQty.toString(), '5');

    // Customer B's cart remains strictly isolated and empty
    const cartB = await request(app)
      .get('/api/v1/customer/cart')
      .set('Authorization', `Bearer ${custBToken}`);
    assert.equal(cartB.status, 200);
    assert.equal(cartB.body.data.cart.items.length, 0);

    // PUT updates quantity; DELETE removes single item; DELETE /cart clears
    const updatedRes = await request(app)
      .put('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ productId: packagedProductId, quantity: '5' });
    assert.equal(updatedRes.status, 200);
    assert.equal(updatedRes.body.data.cart.pricing.itemsTotal, '650.00');
    // Free delivery unlocked at >= 500.00
    assert.equal(updatedRes.body.data.cart.pricing.deliveryFee, '0.00');
    assert.equal(updatedRes.body.data.cart.pricing.isFreeDeliveryUnlocked, true);

    // Simulate Admin reducing packaged stock from 5 -> 3 -> GET /cart reports EXCEEDS_STOCK
    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: packagedProductId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '-2',
        note: 'Shrinkage test',
      })
      .expect(200);

    const flaggedCart = await request(app)
      .get('/api/v1/customer/cart')
      .set('Authorization', `Bearer ${custAToken}`);
    assert.equal(flaggedCart.status, 200);
    assert.equal(flaggedCart.body.data.cart.hasBlockingIssues, true);
    const pkgLine = flaggedCart.body.data.cart.items.find(
      (i: { productId: string }) => i.productId === packagedProductId,
    );
    assert.equal(pkgLine.availabilityStatus, 'EXCEEDS_STOCK');
    assert.equal(pkgLine.availableStockQty, '3.000');

    // Restore stock for merge tests, then test single-item delete and full clear
    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: packagedProductId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '2',
        note: 'Restore test stock',
      })
      .expect(200);

    const afterRemove = await request(app)
      .delete(`/api/v1/customer/cart/items/${looseProductId}`)
      .set('Authorization', `Bearer ${custAToken}`);
    assert.equal(afterRemove.status, 200);
    assert.equal(afterRemove.body.data.cart.items.length, 1);

    const afterClear = await request(app)
      .delete('/api/v1/customer/cart')
      .set('Authorization', `Bearer ${custAToken}`);
    assert.equal(afterClear.status, 200);
    assert.equal(afterClear.body.data.cart.items.length, 0);
  });

  it('handles guest-cart merge safely under repeated and concurrent requests without inventory mutation', async () => {
    const app = createApp();

    const mergePayload = {
      items: [
        { productId: packagedProductId, quantity: '4' },
        { productId: looseProductId, quantity: '5.000' }, // exceeds 2.000 stock -> clamps to 2.000
        { productId: draftProductId, quantity: '1' }, // unavailable -> skipped
      ],
    };

    // Repeated & concurrent identical guest-cart merges for Customer B must stay idempotent
    const [r1, r2, r3] = await Promise.all([
      request(app)
        .post('/api/v1/customer/cart/merge')
        .set('Authorization', `Bearer ${custBToken}`)
        .send(mergePayload),
      request(app)
        .post('/api/v1/customer/cart/merge')
        .set('Authorization', `Bearer ${custBToken}`)
        .send(mergePayload),
      request(app)
        .post('/api/v1/customer/cart/merge')
        .set('Authorization', `Bearer ${custBToken}`)
        .send(mergePayload),
    ]);

    for (const res of [r1, r2, r3]) {
      assert.equal(res.status, 200);
      assert.equal(res.body.data.cart.items.length, 2);

      const pkg = res.body.data.cart.items.find(
        (i: { productId: string }) => i.productId === packagedProductId,
      );
      const loose = res.body.data.cart.items.find(
        (i: { productId: string }) => i.productId === looseProductId,
      );
      assert.equal(pkg.quantity, '4.000');
      assert.equal(loose.quantity, '2.000');
    }

    // Verify zero stock deducted during concurrent merges
    const [pkgAfter, looseAfter] = await Promise.all([
      prisma.product.findUnique({ where: { id: packagedProductId } }),
      prisma.product.findUnique({ where: { id: looseProductId } }),
    ]);
    assert.equal(pkgAfter?.stockQty.toString(), '5');
    assert.equal(looseAfter?.stockQty.toString(), '2');
  });

  it('applies Decimal.max idempotently for overlapping items (2 existing + 3 guest -> 3), repeated retries, and stock clamping', async () => {
    const app = createApp();

    // Seed Customer A's persistent DB cart with quantity 2 of packagedProductId (stock = 5)
    await request(app)
      .delete('/api/v1/customer/cart')
      .set('Authorization', `Bearer ${custAToken}`)
      .expect(200);
    await request(app)
      .post('/api/v1/customer/cart/items')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ productId: packagedProductId, quantity: '2' })
      .expect(200);

    // 1. Existing quantity 2 + guest quantity 3 -> Decimal.max resolves to 3 (not 5, not 2)
    const firstMerge = await request(app)
      .post('/api/v1/customer/cart/merge')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        items: [{ productId: packagedProductId, quantity: '3' }],
      });
    assert.equal(firstMerge.status, 200);
    assert.equal(firstMerge.body.data.cart.items[0].quantity, '3.000');

    // 2. Sequential repeated identical merge request does NOT duplicate to 6
    const repeatMerge = await request(app)
      .post('/api/v1/customer/cart/merge')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        items: [{ productId: packagedProductId, quantity: '3' }],
      });
    assert.equal(repeatMerge.status, 200);
    assert.equal(repeatMerge.body.data.cart.items[0].quantity, '3.000');

    // 3. Lower guest quantity (2) does NOT downgrade existing customer cart quantity (3)
    const lowerGuestMerge = await request(app)
      .post('/api/v1/customer/cart/merge')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        items: [{ productId: packagedProductId, quantity: '2' }],
      });
    assert.equal(lowerGuestMerge.status, 200);
    assert.equal(lowerGuestMerge.body.data.cart.items[0].quantity, '3.000');

    // 4. Stock limit during merge + concurrent race: requesting 8 against stock 5 clamps cleanly to 5.000
    const concurrentStockMerges = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(app)
          .post('/api/v1/customer/cart/merge')
          .set('Authorization', `Bearer ${custAToken}`)
          .send({
            items: [{ productId: packagedProductId, quantity: '8' }],
          }),
      ),
    );
    for (const res of concurrentStockMerges) {
      assert.equal(res.status, 200);
      assert.equal(res.body.data.cart.items[0].quantity, '5.000');
      assert.equal(res.body.data.adjustments[0].action, 'CLAMPED');
      assert.equal(res.body.data.adjustments[0].reason, 'INSUFFICIENT_STOCK');
      assert.equal(res.body.data.adjustments[0].appliedQty, '5.000');
    }
  });
});
