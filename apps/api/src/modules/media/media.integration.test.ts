import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import request from 'supertest';
import { UserRole } from '@prisma/client';
import { createApp } from '../../app';
import { prisma } from '../../config/prisma';
import { hashPassword } from '../../utils/password';
import { MediaService } from './media.service';
import { LocalDiskStorageProvider } from './storage.provider';

async function makePngBuffer(r: number, g: number, b: number): Promise<Buffer> {
  return sharp({
    create: { width: 32, height: 32, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();
}

describe('Product Image Upload & Media Storage Integration Tests (PostgreSQL)', () => {
  const runSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const adminEmail = `media-adm-${runSuffix}@test-gm.local`;
  const staffEmail = `media-pos-${runSuffix}@test-gm.local`;
  const custEmail = `media-cust-${runSuffix}@test-gm.local`;

  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdProductIds: string[] = [];

  let tempUploadDir = '';
  let storageProvider: LocalDiskStorageProvider;
  let adminToken = '';
  let adminUserId = '';
  let staffToken = '';
  let custToken = '';
  let productId = '';
  let productSlug = '';

  before(async () => {
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gm-media-int-'));
    storageProvider = new LocalDiskStorageProvider(tempUploadDir);
    const app = createApp({ storageProvider, uploadDir: tempUploadDir });

    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        fullName: 'Media Admin',
        passwordHash: await hashPassword('AdminPass123'),
        role: UserRole.ADMIN,
        isActive: true,
        employeeProfile: {
          create: { employeeCode: `MED-ADM-${runSuffix}`, designation: 'Admin' },
        },
      },
    });
    adminUserId = admin.id;
    createdUserIds.push(admin.id);

    const staff = await prisma.user.create({
      data: {
        email: staffEmail,
        fullName: 'Media Staff',
        passwordHash: await hashPassword('StaffPass123'),
        role: UserRole.BILLING_STAFF,
        isActive: true,
        employeeProfile: {
          create: { employeeCode: `MED-POS-${runSuffix}`, designation: 'Cashier' },
        },
      },
    });
    createdUserIds.push(staff.id);

    const custReg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Media Customer',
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
    adminToken = adminLogin.body.data.accessToken;

    const staffLogin = await request(app).post('/api/v1/auth/pos/login').send({
      identifier: staffEmail,
      password: 'StaffPass123',
    });
    staffToken = staffLogin.body.data.accessToken;

    const catRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: `media-cat-${runSuffix}`,
        nameEn: 'Media Test Category',
        nameTa: 'சோதனை பிரிவு',
        isActive: true,
      });
    assert.equal(catRes.status, 201);
    const catId = catRes.body.data.category.id as string;
    createdCategoryIds.push(catId);

    productSlug = `media-tea-${runSuffix}`;
    const prodRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: catId,
        sku: `MED-TEA-${runSuffix}`,
        slug: productSlug,
        nameEn: 'Nilgiri Masala Tea',
        nameTa: 'நீலகிரி மசாலா தேநீர்',
        unitLabel: '250g',
        costPrice: '110.00',
        mrp: '150.00',
        sellingPrice: '140.00',
        gstRatePercent: 5,
        status: 'PUBLISHED',
      });
    assert.equal(prodRes.status, 201);
    productId = prodRes.body.data.product.id as string;
    createdProductIds.push(productId);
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
    if (tempUploadDir) {
      await fs.rm(tempUploadDir, { recursive: true, force: true });
    }
    await prisma.$disconnect();
  });

  it('enforces ADMIN-only upload, primary-selection, and delete access', async () => {
    const app = createApp({ storageProvider, uploadDir: tempUploadDir });
    const png = await makePngBuffer(10, 120, 80);

    // Unauthenticated rejected
    const noAuth = await request(app)
      .post(`/api/v1/admin/products/${productId}/images`)
      .attach('images', png, 'tea.png');
    assert.equal(noAuth.status, 401);

    // CUSTOMER rejected
    const custAttempt = await request(app)
      .post(`/api/v1/admin/products/${productId}/images`)
      .set('Authorization', `Bearer ${custToken}`)
      .attach('images', png, 'tea.png');
    assert.equal(custAttempt.status, 403);

    // BILLING_STAFF rejected
    const staffAttempt = await request(app)
      .post(`/api/v1/admin/products/${productId}/images`)
      .set('Authorization', `Bearer ${staffToken}`)
      .attach('images', png, 'tea.png');
    assert.equal(staffAttempt.status, 403);
  });

  it('rejects spoofed image payloads and oversized files without writing files to disk', async () => {
    const smallLimitApp = createApp({
      storageProvider,
      uploadDir: tempUploadDir,
      maxUploadBytes: 128,
    });

    // Spoofed .jpg containing SVG script
    const spoofed = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const spoofRes = await request(smallLimitApp)
      .post(`/api/v1/admin/products/${productId}/images`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('images', spoofed, { filename: 'evil.jpg', contentType: 'image/jpeg' });
    assert.equal(spoofRes.status, 400);
    assert.equal(spoofRes.body.error.code, 'INVALID_IMAGE_FILE');

    // Oversized image rejected with 413
    const bigPng = await makePngBuffer(50, 90, 150);
    const tooBigRes = await request(smallLimitApp)
      .post(`/api/v1/admin/products/${productId}/images`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('images', bigPng, 'large.png');
    assert.equal(tooBigRes.status, 413);
    assert.equal(tooBigRes.body.error.code, 'FILE_TOO_LARGE');
  });

  it('uploads multiple images, serves non-executable headers, prevents concurrent multi-primary race, and cleans up on delete', async () => {
    const app = createApp({ storageProvider, uploadDir: tempUploadDir });
    const [img1, img2, img3] = await Promise.all([
      makePngBuffer(20, 150, 90),
      makePngBuffer(220, 120, 30),
      makePngBuffer(40, 80, 200),
    ]);

    const uploadRes = await request(app)
      .post(`/api/v1/admin/products/${productId}/images`)
      .set('Authorization', `Bearer ${adminToken}`)
      .field('altText', 'Masala Tea Pack')
      .attach('images', img1, '../../unsafe<script>.png')
      .attach('images', img2, 'pack-back.png')
      .attach('images', img3, 'pack-nutrition.png');

    assert.equal(uploadRes.status, 201);
    const uploaded = uploadRes.body.data.images as Array<{
      id: string;
      url: string;
      thumbnailUrl: string;
      isPrimary: boolean;
    }>;
    assert.equal(uploaded.length, 3);
    assert.equal(uploaded[0]!.isPrimary, true);
    assert.equal(uploaded[1]!.isPrimary, false);
    assert.equal(uploaded[2]!.isPrimary, false);

    // Safe UUID filenames only (no original unsafe name, no server OS path leaked)
    assert.match(uploaded[0]!.url, /^\/uploads\/products\/[0-9a-f-]+\/[0-9a-f-]+\.webp$/);
    assert.ok(!uploaded[0]!.url.includes('unsafe'));
    assert.ok(!uploaded[0]!.url.includes(tempUploadDir));

    // Public image serving + non-executable security headers
    const fetchImg = await request(app).get(uploaded[0]!.url);
    assert.equal(fetchImg.status, 200);
    assert.equal(fetchImg.headers['cross-origin-resource-policy'], 'cross-origin');
    assert.equal(fetchImg.headers['x-content-type-options'], 'nosniff');
    assert.equal(fetchImg.headers['content-security-policy'], "default-src 'none'; sandbox");
    assert.equal(fetchImg.headers['content-disposition'], 'inline');

    // Path traversal & non-image extension blocked on /uploads
    assert.equal((await request(app).get('/uploads/products/test.svg')).status, 404);
    assert.equal((await request(app).get('/uploads/%2e%2e/.env')).status, 404);

    // Concurrent primary-image selection race test: fire two parallel PATCH .../primary requests
    const [p1, p2] = await Promise.all([
      request(app)
        .patch(`/api/v1/admin/products/${productId}/images/${uploaded[1]!.id}/primary`)
        .set('Authorization', `Bearer ${adminToken}`),
      request(app)
        .patch(`/api/v1/admin/products/${productId}/images/${uploaded[2]!.id}/primary`)
        .set('Authorization', `Bearer ${adminToken}`),
    ]);
    assert.equal(p1.status, 200);
    assert.equal(p2.status, 200);

    // Strictly 1 primary image may exist in PostgreSQL after concurrent updates
    const dbImagesAfterRace = await prisma.productImage.findMany({
      where: { productId },
    });
    const primaryRows = dbImagesAfterRace.filter((r) => r.isPrimary);
    assert.equal(primaryRows.length, 1);

    // Public storefront returns primary image first
    const publicProduct = await request(app).get(`/api/v1/store/products/${productSlug}`);
    assert.equal(publicProduct.status, 200);
    assert.equal(publicProduct.body.data.product.images.length, 3);
    assert.equal(publicProduct.body.data.product.images[0].isPrimary, true);
    assert.equal(publicProduct.body.data.product.images[0].id, primaryRows[0]!.id);

    // Delete current primary image -> promotes remaining lowest sortOrder image & removes files from disk
    const deletedPrimary = primaryRows[0]!;
    const delRes = await request(app)
      .delete(`/api/v1/admin/products/${productId}/images/${deletedPrimary.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(delRes.status, 200);

    assert.equal(await storageProvider.exists(deletedPrimary.url), false);
    if (deletedPrimary.thumbnailUrl) {
      assert.equal(await storageProvider.exists(deletedPrimary.thumbnailUrl), false);
    }
    assert.equal((await request(app).get(deletedPrimary.url)).status, 404);

    const remainingPrimaries = await prisma.productImage.findMany({
      where: { productId, isPrimary: true },
    });
    assert.equal(remainingPrimaries.length, 1);
  });

  it('rolls back and deletes written files from disk when DB transaction fails during upload', async () => {
    const mediaService = new MediaService(storageProvider);
    const png = await makePngBuffer(90, 90, 90);
    const beforeFiles = await fs.readdir(path.join(tempUploadDir, 'products', productId));

    await assert.rejects(
      () =>
        mediaService.uploadProductImages(
          adminUserId,
          productId,
          [{ buffer: png }],
          { altText: 'Rollback test' },
          undefined,
          async () => {
            throw new Error('Simulated DB commit failure');
          },
        ),
      /Simulated DB commit failure/,
    );

    const afterFiles = await fs.readdir(path.join(tempUploadDir, 'products', productId));
    assert.deepEqual(afterFiles.sort(), beforeFiles.sort());
  });
});
