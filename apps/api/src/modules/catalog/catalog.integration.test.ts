import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { UserRole } from '@prisma/client';
import { createApp } from '../../app';
import { prisma } from '../../config/prisma';
import { hashPassword } from '../../utils/password';

describe('Product & Category Catalog API Integration Tests (PostgreSQL)', () => {
  const runSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const adminEmail = `cat-adm-${runSuffix}@test-gm.local`;
  const staffEmail = `cat-pos-${runSuffix}@test-gm.local`;
  const custEmail = `cat-cust-${runSuffix}@test-gm.local`;

  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdProductIds: string[] = [];

  let adminToken = '';
  let staffToken = '';
  let custToken = '';

  before(async () => {
    const app = createApp();

    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        fullName: 'Catalog Admin',
        passwordHash: await hashPassword('AdminPass123'),
        role: UserRole.ADMIN,
        isActive: true,
        employeeProfile: {
          create: { employeeCode: `CAT-ADM-${runSuffix}`, designation: 'Admin' },
        },
      },
    });
    createdUserIds.push(admin.id);

    const staff = await prisma.user.create({
      data: {
        email: staffEmail,
        fullName: 'Catalog Staff',
        passwordHash: await hashPassword('StaffPass123'),
        role: UserRole.BILLING_STAFF,
        isActive: true,
        employeeProfile: {
          create: { employeeCode: `CAT-POS-${runSuffix}`, designation: 'Cashier' },
        },
      },
    });
    createdUserIds.push(staff.id);

    const custReg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Catalog Customer',
      email: custEmail,
      password: 'CustPass123',
    });
    assert.equal(custReg.status, 201);
    custToken = custReg.body.data.accessToken;
    createdUserIds.push(custReg.body.data.user.id);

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
  });

  after(async () => {
    if (createdProductIds.length > 0) {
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

  it('enforces ADMIN-only authorization on catalog management and blocks CUSTOMER & BILLING_STAFF', async () => {
    const app = createApp();

    // Unauthenticated
    assert.equal((await request(app).get('/api/v1/admin/categories')).status, 401);
    assert.equal((await request(app).post('/api/v1/admin/products').send({})).status, 401);

    // CUSTOMER blocked
    assert.equal(
      (
        await request(app)
          .get('/api/v1/admin/categories')
          .set('Authorization', `Bearer ${custToken}`)
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .post('/api/v1/admin/products')
          .set('Authorization', `Bearer ${custToken}`)
          .send({})
      ).status,
      403,
    );

    // BILLING_STAFF blocked from admin catalog management
    assert.equal(
      (
        await request(app)
          .get('/api/v1/admin/categories')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .get('/api/v1/admin/products')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .post('/api/v1/admin/categories')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({})
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .post('/api/v1/admin/products')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({})
      ).status,
      403,
    );
  });

  it('supports Admin bilingual category CRUD, conflict checks, and public active-only visibility', async () => {
    const app = createApp();
    const catSlug = `organic-grains-${runSuffix}`;
    const inactiveSlug = `hidden-seasonal-${runSuffix}`;

    const createActive = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: catSlug,
        nameEn: 'Organic Grains',
        nameTa: 'இயற்கை தானியங்கள்',
        descriptionEn: 'Unpolished grains and millets',
        descriptionTa: 'தீட்டப்படாத தானியங்கள் மற்றும் சிறுதானியங்கள்',
        sortOrder: 10,
        isActive: true,
      });
    assert.equal(createActive.status, 201);
    const activeCatId = createActive.body.data.category.id as string;
    createdCategoryIds.push(activeCatId);

    // Duplicate slug rejected
    const dupCat = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: catSlug,
        nameEn: 'Organic Grains Duplicate',
        nameTa: 'நகல்',
      });
    assert.equal(dupCat.status, 409);

    // Self-parent update rejected
    const selfParent = await request(app)
      .patch(`/api/v1/admin/categories/${activeCatId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ parentId: activeCatId });
    assert.equal(selfParent.status, 400);

    // Create inactive category (must NOT appear on public store API)
    const createInactive = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: inactiveSlug,
        nameEn: 'Hidden Seasonal',
        nameTa: 'மறைக்கப்பட்ட பிரிவு',
        isActive: false,
      });
    assert.equal(createInactive.status, 201);
    const inactiveCatId = createInactive.body.data.category.id as string;
    createdCategoryIds.push(inactiveCatId);

    const publicCats = await request(app).get('/api/v1/store/categories');
    assert.equal(publicCats.status, 200);
    const slugs = publicCats.body.data.categories.map((c: { slug: string }) => c.slug);
    assert.ok(slugs.includes(catSlug));
    assert.ok(!slugs.includes(inactiveSlug));

    // Delete unused inactive category cleanly
    const delInactive = await request(app)
      .delete(`/api/v1/admin/categories/${inactiveCatId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(delInactive.status, 200);
  });

  it('validates product creation, supports packaged & loose-weight SKUs, and restricts public catalog projections', async () => {
    const app = createApp();

    // Create parent + child category for hierarchy filtering test
    const parentRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: `pantry-${runSuffix}`,
        nameEn: 'Pantry Staples',
        nameTa: 'மளிகை பொருட்கள்',
        isActive: true,
      });
    assert.equal(parentRes.status, 201);
    const parentCatId = parentRes.body.data.category.id as string;
    createdCategoryIds.push(parentCatId);

    const childRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        parentId: parentCatId,
        slug: `rice-millets-${runSuffix}`,
        nameEn: 'Rice & Millets',
        nameTa: 'அரிசி & சிறுதானியம்',
        isActive: true,
      });
    assert.equal(childRes.status, 201);
    const childCatId = childRes.body.data.category.id as string;
    createdCategoryIds.push(childCatId);

    // Invalid price (sellingPrice > mrp) and invalid GST slab rejected
    const invalidPrice = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: childCatId,
        sku: `BAD-${runSuffix}`,
        nameEn: 'Bad Product',
        nameTa: 'தவறான பொருள்',
        unitLabel: '1 kg',
        costPrice: '80.00',
        mrp: '90.00',
        sellingPrice: '100.00',
        gstRatePercent: 5,
      });
    assert.equal(invalidPrice.status, 400);

    const invalidGst = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: childCatId,
        sku: `BADGST-${runSuffix}`,
        nameEn: 'Bad GST',
        nameTa: 'தவறான வரி',
        unitLabel: '1 kg',
        costPrice: '80.00',
        mrp: '100.00',
        sellingPrice: '90.00',
        gstRatePercent: 15,
      });
    assert.equal(invalidGst.status, 400);

    // Create PUBLISHED loose-weight product
    const riceRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: childCatId,
        sku: `RICE-${runSuffix}`,
        barcode: `890123${String(Math.floor(100000 + Math.random() * 899999))}`,
        slug: `ponni-raw-rice-${runSuffix}`,
        nameEn: 'Ponni Raw Rice',
        nameTa: 'பொன்னி பச்சரிசி',
        descriptionEn: 'Aged Ponni rice sold loose by weight.',
        descriptionTa: 'எடை அடிப்படையில் விற்கப்படும் பொன்னி பச்சரிசி.',
        brand: 'Grand Choice',
        productType: 'LOOSE_WEIGHT',
        unitType: 'KG',
        unitLabel: '1 kg',
        allowDecimalQty: true,
        minOrderQty: '0.250',
        qtyStep: '0.250',
        costPrice: '52.00',
        mrp: '75.00',
        sellingPrice: '68.00',
        gstRatePercent: 5,
        isTaxInclusive: true,
        status: 'PUBLISHED',
        isFeatured: true,
      });
    assert.equal(riceRes.status, 201);
    const riceId = riceRes.body.data.product.id as string;
    const riceBarcode = riceRes.body.data.product.barcode as string;
    createdProductIds.push(riceId);
    assert.equal(riceRes.body.data.product.costPrice, '52.00');
    assert.equal(riceRes.body.data.product.stockQty, '0.000');

    // Verify no inventory movements were created on product creation
    const movementCount = await prisma.inventoryMovement.count({ where: { productId: riceId } });
    assert.equal(movementCount, 0);

    // Duplicate barcode rejected
    const dupBarcode = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: childCatId,
        sku: `RICE2-${runSuffix}`,
        barcode: riceBarcode,
        nameEn: 'Another Rice',
        nameTa: 'மற்றொரு அரிசி',
        unitLabel: '1 kg',
        costPrice: '40.00',
        mrp: '60.00',
        sellingPrice: '55.00',
        gstRatePercent: 5,
      });
    assert.equal(dupBarcode.status, 409);

    // Create DRAFT packaged product (must remain hidden from public store)
    const draftRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: parentCatId,
        sku: `OIL-${runSuffix}`,
        slug: `sesame-oil-${runSuffix}`,
        nameEn: 'Cold Pressed Sesame Oil',
        nameTa: 'மரசெக்கு நல்லெண்ணெய்',
        brand: 'Grand Pure',
        productType: 'PACKAGED',
        unitType: 'LITRE',
        unitLabel: '1 L',
        costPrice: '280.00',
        mrp: '360.00',
        sellingPrice: '335.00',
        gstRatePercent: 18,
        isTaxInclusive: false,
        status: 'DRAFT',
      });
    assert.equal(draftRes.status, 201);
    const oilId = draftRes.body.data.product.id as string;
    createdProductIds.push(oilId);

    // Category in use cannot be deleted
    const delCatInUse = await request(app)
      .delete(`/api/v1/admin/categories/${childCatId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(delCatInUse.status, 409);

    // Public list hides DRAFT and exposes zero costPrice
    const publicListDraftHidden = await request(app).get(
      `/api/v1/store/products?category=pantry-${runSuffix}`,
    );
    assert.equal(publicListDraftHidden.status, 200);
    assert.equal(publicListDraftHidden.body.data.length, 1);
    assert.equal(publicListDraftHidden.body.data[0].slug, `ponni-raw-rice-${runSuffix}`);
    assert.equal(publicListDraftHidden.body.data[0].costPrice, undefined);
    assert.equal(publicListDraftHidden.body.data[0].trackBatches, undefined);

    // Public ids filter returns only PUBLISHED products in active categories
    const publicIdsDraftHidden = await request(app).get(
      `/api/v1/store/products?ids=${riceId},${oilId}`,
    );
    assert.equal(publicIdsDraftHidden.status, 200);
    assert.equal(publicIdsDraftHidden.body.data.length, 1);
    assert.equal(publicIdsDraftHidden.body.data[0].id, riceId);

    // DRAFT slug returns 404 publicly
    const draftDetail = await request(app).get(`/api/v1/store/products/sesame-oil-${runSuffix}`);
    assert.equal(draftDetail.status, 404);

    // Publish oil and test Tamil search + price sorting + pagination
    const publishOil = await request(app)
      .patch(`/api/v1/admin/products/${oilId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'PUBLISHED' });
    assert.equal(publishOil.status, 200);
    assert.equal(publishOil.body.data.product.status, 'PUBLISHED');

    // Public search in Tamil
    const tamilSearch = await request(app).get(
      `/api/v1/store/products?q=${encodeURIComponent('நல்லெண்ணெய்')}`,
    );
    assert.equal(tamilSearch.status, 200);
    assert.equal(tamilSearch.body.data.length, 1);
    assert.equal(tamilSearch.body.data[0].sku, `OIL-${runSuffix}`);
    assert.equal(tamilSearch.body.data[0].costPrice, undefined);

    // Price sorting + pagination under parent category
    const sortedDesc = await request(app).get(
      `/api/v1/store/products?category=pantry-${runSuffix}&sort=price_desc&page=1&limit=1`,
    );
    assert.equal(sortedDesc.status, 200);
    assert.equal(sortedDesc.body.data.length, 1);
    assert.equal(sortedDesc.body.data[0].sellingPrice, '335.00');
    assert.equal(sortedDesc.body.meta.totalItems, 2);
    assert.equal(sortedDesc.body.meta.totalPages, 2);

    // Public product detail by slug
    const detail = await request(app).get(`/api/v1/store/products/ponni-raw-rice-${runSuffix}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.product.nameTa, 'பொன்னி பச்சரிசி');
    assert.equal(detail.body.data.product.costPrice, undefined);

    // Admin filter by status & search works
    const adminSearch = await request(app)
      .get(`/api/v1/admin/products?q=${encodeURIComponent(`OIL-${runSuffix}`)}&status=PUBLISHED`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(adminSearch.status, 200);
    assert.equal(adminSearch.body.data.length, 1);
    assert.equal(adminSearch.body.data[0].costPrice, '280.00');
  });
});
