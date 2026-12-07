import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { PaymentMethod, PosSaleStatus, PosShiftStatus, UserRole } from '@prisma/client';
import { createApp } from '../../app';
import { prisma } from '../../config/prisma';
import { hashPassword } from '../../utils/password';

describe('POS Foundation, RBAC Isolation, Catalog Lookup & Billing Preview Integration Tests (PostgreSQL)', () => {
  const runSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const adminEmail = `pos-adm-${runSuffix}@test-gm.local`;
  const staffAEmail = `pos-staffa-${runSuffix}@test-gm.local`;
  const staffBEmail = `pos-staffb-${runSuffix}@test-gm.local`;
  const customerEmail = `pos-cust-${runSuffix}@test-gm.local`;

  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdProductIds: string[] = [];
  const createdShiftIds: string[] = [];

  let adminToken = '';
  let staffAToken = '';
  let staffBToken = '';
  let customerToken = '';

  let staffAId = '';
  let staffBId = '';
  let staffBInvoiceId = '';

  let pkgProdId = '';
  let pkgBarcode = '';
  let looseProdId = '';
  let draftProdId = '';

  before(async () => {
    const app = createApp();

    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        fullName: 'POS Test Admin',
        passwordHash: await hashPassword('AdminPass123'),
        role: UserRole.ADMIN,
        isActive: true,
        employeeProfile: {
          create: { employeeCode: `PADM-${runSuffix}`, designation: 'Manager' },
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
        fullName: 'Cashier Priya',
        email: staffAEmail,
        password: 'StaffPass123',
        role: 'BILLING_STAFF',
        employeeCode: `POSA-${runSuffix}`,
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
        fullName: 'Cashier Arun',
        email: staffBEmail,
        password: 'StaffPass123',
        role: 'BILLING_STAFF',
        employeeCode: `POSB-${runSuffix}`,
        designation: 'Cashier',
        assignedCounter: 'Counter 2',
      })
      .expect(201);
    staffBId = createStaffB.body.data.employee.id;
    createdUserIds.push(staffBId);

    const loginA = await request(app)
      .post('/api/v1/auth/pos/login')
      .send({ identifier: staffAEmail, password: 'StaffPass123' })
      .expect(200);
    staffAToken = loginA.body.data.accessToken;

    const loginB = await request(app)
      .post('/api/v1/auth/pos/login')
      .send({ identifier: staffBEmail, password: 'StaffPass123' })
      .expect(200);
    staffBToken = loginB.body.data.accessToken;

    const regCust = await request(app)
      .post('/api/v1/auth/register')
      .send({
        fullName: 'POS Blocked Customer',
        email: customerEmail,
        password: 'CustPass123',
      })
      .expect(201);
    customerToken = regCust.body.data.accessToken;
    createdUserIds.push(regCust.body.data.user.id);

    const catRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: `pos-staples-${runSuffix}`,
        nameEn: 'POS Staples',
        nameTa: 'கடை மளிகை',
        isActive: true,
      })
      .expect(201);
    const categoryId = catRes.body.data.category.id as string;
    createdCategoryIds.push(categoryId);

    pkgBarcode = `890${Date.now().toString().slice(-10)}`;
    const pkgRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `POS-OIL-${runSuffix}`,
        barcode: pkgBarcode,
        slug: `pos-oil-${runSuffix}`,
        nameEn: 'Pure Sesame Oil 500ml',
        nameTa: 'நல்லெண்ணெய் 500மி.லி',
        brand: 'Grand Pure',
        productType: 'PACKAGED',
        unitType: 'ML',
        unitLabel: '500 ml',
        allowDecimalQty: false,
        minOrderQty: '1.000',
        qtyStep: '1.000',
        costPrice: '150.00',
        mrp: '220.00',
        sellingPrice: '180.00',
        gstRatePercent: 5,
        isTaxInclusive: true,
        trackBatches: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    pkgProdId = pkgRes.body.data.product.id;
    createdProductIds.push(pkgProdId);

    // Adjust stockQty safely to 5 for packaged oil
    await request(app)
      .post('/api/v1/admin/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: pkgProdId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '5',
        note: 'Opening test shelf stock for POS foundation',
      })
      .expect(200);

    const looseRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `POS-DAL-${runSuffix}`,
        slug: `pos-dal-${runSuffix}`,
        nameEn: 'Toor Dal Loose',
        nameTa: 'துவரம் பருப்பு',
        productType: 'LOOSE_WEIGHT',
        unitType: 'KG',
        unitLabel: 'kg',
        allowDecimalQty: true,
        minOrderQty: '0.250',
        qtyStep: '0.250',
        costPrice: '90.00',
        mrp: '140.00',
        sellingPrice: '120.00',
        gstRatePercent: 0,
        isTaxInclusive: true,
        trackBatches: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    looseProdId = looseRes.body.data.product.id;
    createdProductIds.push(looseProdId);

    const draftRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        sku: `POS-DRAFT-${runSuffix}`,
        barcode: `999${Date.now().toString().slice(-10)}`,
        slug: `pos-draft-${runSuffix}`,
        nameEn: 'Unpublished Draft Spice',
        nameTa: 'வரைவு மசாலா',
        unitLabel: '100 g',
        costPrice: '30.00',
        mrp: '50.00',
        sellingPrice: '45.00',
        gstRatePercent: 5,
        status: 'DRAFT',
      })
      .expect(201);
    draftProdId = draftRes.body.data.product.id;
    createdProductIds.push(draftProdId);

    // Create isolated PosShift + PosSale fixtures for billing history RBAC verification
    const shiftB = await prisma.posShift.create({
      data: {
        cashierId: staffBId,
        counterName: 'Counter 2',
        openingCash: '1000.00',
        status: PosShiftStatus.OPEN,
      },
    });
    createdShiftIds.push(shiftB.id);

    const saleB = await prisma.posSale.create({
      data: {
        invoiceNumber: `INV-B-${runSuffix}`,
        shiftId: shiftB.id,
        cashierId: staffBId,
        subtotal: '171.43',
        taxAmount: '8.57',
        cgstAmount: '4.29',
        sgstAmount: '4.28',
        totalAmount: '180.00',
        paymentMethod: PaymentMethod.CASH,
        cashReceived: '200.00',
        changeGiven: '20.00',
        status: PosSaleStatus.COMPLETED,
        items: {
          create: {
            productId: pkgProdId,
            barcodeSnapshot: pkgBarcode,
            nameSnapshot: 'Pure Sesame Oil 500ml',
            unitSnapshot: '500 ml',
            quantity: '1.000',
            unitPrice: '180.00',
            costPriceAtSale: '150.00',
            isTaxInclusive: true,
            gstRatePercent: '5.00',
            baseAmount: '171.43',
            cgstAmount: '4.29',
            sgstAmount: '4.28',
            taxAmount: '8.57',
            lineTotal: '180.00',
          },
        },
      },
    });
    staffBInvoiceId = saleB.id;
  });

  after(async () => {
    if (createdShiftIds.length > 0) {
      await prisma.posSale.deleteMany({ where: { shiftId: { in: createdShiftIds } } });
      await prisma.posShift.deleteMany({ where: { id: { in: createdShiftIds } } });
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
      await prisma.auditLog.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  it('enforces strict RBAC across CUSTOMER, BILLING_STAFF, and ADMIN endpoints', async () => {
    const app = createApp();

    // Unauthenticated rejected everywhere
    await request(app).get('/api/v1/pos/session').expect(401);
    await request(app).get('/api/v1/pos/products').expect(401);
    await request(app).get('/api/v1/pos/products/lookup?barcode=123').expect(401);
    await request(app).post('/api/v1/pos/bills/preview').send({ items: [] }).expect(401);
    await request(app).get('/api/v1/pos/bills').expect(401);

    // CUSTOMER blocked (403) from all POS routes
    await request(app)
      .get('/api/v1/pos/session')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);
    await request(app)
      .get('/api/v1/pos/products')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);
    await request(app)
      .post('/api/v1/pos/bills/preview')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ items: [] })
      .expect(403);
    await request(app)
      .get('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);

    // BILLING_STAFF must NOT access Admin-only endpoints
    await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(403);
    await request(app)
      .get('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(403);
    await request(app)
      .get('/api/v1/admin/products')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(403);
    await request(app)
      .get('/api/v1/admin/inventory/alerts')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(403);

    // BILLING_STAFF permitted on POS session without sensitive fields
    const sessionRes = await request(app)
      .get('/api/v1/pos/session')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);
    assert.equal(sessionRes.body.data.staff.role, 'BILLING_STAFF');
    assert.equal(sessionRes.body.data.staff.employeeProfile.assignedCounter, 'Counter 1');
    assert.equal(sessionRes.body.data.staff.passwordHash, undefined);
    assert.ok(sessionRes.body.data.staff.permissions.includes('pos:billing:preview'));
    assert.equal(sessionRes.body.data.staff.permissions.includes('pos:billing:history:all'), false);

    // BILLING_STAFF billing history isolation: Staff A cannot filter or fetch Staff B's bill
    await request(app)
      .get(`/api/v1/pos/bills?cashierId=${staffBId}`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(403);
    await request(app)
      .get(`/api/v1/pos/bills/${staffBInvoiceId}`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(403);

    const ownBills = await request(app)
      .get('/api/v1/pos/bills')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);
    assert.equal(ownBills.body.data.length, 0);

    // ADMIN can access both POS cross-cashier bills & Admin routes
    const adminBills = await request(app)
      .get(`/api/v1/pos/bills?cashierId=${staffBId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.equal(adminBills.body.data.length, 1);
    assert.equal(adminBills.body.data[0].invoiceNumber, `INV-B-${runSuffix}`);

    const adminDetail = await request(app)
      .get(`/api/v1/pos/bills/${staffBInvoiceId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.equal(adminDetail.body.data.bill.items.length, 1);
    assert.equal(adminDetail.body.data.bill.items[0].costPriceAtSale, undefined);
  });

  it('supports barcode/ID lookup, Tamil & English catalog search, and server-authoritative billing preview without stock mutation', async () => {
    const app = createApp();

    // Missing query fails validation cleanly
    await request(app)
      .get('/api/v1/pos/products/lookup')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(400);

    // Barcode lookup returns published product without costPrice
    const barcodeRes = await request(app)
      .get(`/api/v1/pos/products/lookup?barcode=${pkgBarcode}`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);
    assert.equal(barcodeRes.body.data.product.id, pkgProdId);
    assert.equal(barcodeRes.body.data.product.costPrice, undefined);
    assert.equal(barcodeRes.body.data.product.stockQty, '5.000');

    // DRAFT product hidden from lookup & search
    await request(app)
      .get(`/api/v1/pos/products/lookup?productId=${draftProdId}`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(404);

    // Manual Tamil search finds loose-weight product
    const tamilSearch = await request(app)
      .get(`/api/v1/pos/products?q=${encodeURIComponent('துவரம்')}`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);
    assert.equal(tamilSearch.body.data.length, 1);
    assert.equal(tamilSearch.body.data[0].id, looseProdId);

    // Preview bill: 2 * 180.00 (360.00) with FLAT discount 60.00 => 300.00, cash 500.00 => changeDue 200.00
    const previewRes = await request(app)
      .post('/api/v1/pos/bills/preview')
      .set('Authorization', `Bearer ${staffBToken}`)
      .send({
        items: [{ productId: pkgProdId, quantity: '2' }],
        discount: { type: 'FLAT', value: '60.00' },
        paymentMethod: 'CASH',
        cashReceived: '500.00',
      })
      .expect(200);
    assert.equal(previewRes.body.data.preview.summary.totalAmount, '300.00');
    assert.equal(previewRes.body.data.preview.summary.changeDue, '200.00');
    assert.equal(previewRes.body.data.preview.summary.hasBlockingStockIssues, false);

    // Stock remains strictly untouched at 5.000
    const dbProd = await prisma.product.findUnique({ where: { id: pkgProdId } });
    assert.equal(dbProd?.stockQty.toString(), '5');

    // Loose-weight item with 0 stock flags stock conflict cleanly in preview without deducting
    const conflictPreview = await request(app)
      .post('/api/v1/pos/bills/preview')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        items: [{ productId: looseProdId, quantity: '0.500' }],
        paymentMethod: 'UPI',
      })
      .expect(200);
    assert.equal(conflictPreview.body.data.preview.summary.hasBlockingStockIssues, true);
    assert.equal(conflictPreview.body.data.preview.lines[0].hasStockConflict, true);

    // Packaged fractional qty rejected cleanly
    await request(app)
      .post('/api/v1/pos/bills/preview')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({
        items: [{ productId: pkgProdId, quantity: '1.5' }],
      })
      .expect(400);
  });
});
