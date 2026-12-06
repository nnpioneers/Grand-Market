import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { UserRole } from '@prisma/client';
import { createApp } from '../../app';
import { prisma } from '../../config/prisma';
import { hashPassword } from '../../utils/password';

describe('Customer Profile, Saved Addresses & RBAC Isolation Tests (PostgreSQL)', () => {
  const runSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const adminEmail = `admin-${runSuffix}@test-gm.local`;
  const staffEmail = `staff-${runSuffix}@test-gm.local`;
  const custAEmail = `custa-${runSuffix}@test-gm.local`;
  const custBEmail = `custb-${runSuffix}@test-gm.local`;
  const createdUserIds: string[] = [];

  let adminToken = '';
  let staffToken = '';
  let staffUserId = '';
  let custAToken = '';
  let custBToken = '';

  before(async () => {
    const app = createApp();
    const adminHash = await hashPassword('AdminPass123');
    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        fullName: 'Test Admin',
        passwordHash: adminHash,
        role: UserRole.ADMIN,
        isActive: true,
        employeeProfile: {
          create: {
            employeeCode: `ADM-${runSuffix}`,
            designation: 'Manager',
          },
        },
      },
    });
    createdUserIds.push(admin.id);

    const adminLogin = await request(app).post('/api/v1/auth/admin/login').send({
      identifier: adminEmail,
      password: 'AdminPass123',
    });
    assert.equal(adminLogin.status, 200);
    adminToken = adminLogin.body.data.accessToken;

    // Admin creates BILLING_STAFF via protected API
    const createStaff = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Billing Staff',
        email: staffEmail,
        password: 'StaffPass123',
        role: 'BILLING_STAFF',
        employeeCode: `POS-${runSuffix}`,
        designation: 'Cashier',
        assignedCounter: 'Counter 1',
      });
    assert.equal(createStaff.status, 201);
    staffUserId = createStaff.body.data.employee.id;
    createdUserIds.push(staffUserId);

    const staffLogin = await request(app).post('/api/v1/auth/pos/login').send({
      identifier: staffEmail,
      password: 'StaffPass123',
    });
    assert.equal(staffLogin.status, 200);
    staffToken = staffLogin.body.data.accessToken;

    const regA = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Customer A',
      email: custAEmail,
      password: 'CustomerPass123',
    });
    assert.equal(regA.status, 201);
    custAToken = regA.body.data.accessToken;
    createdUserIds.push(regA.body.data.user.id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Customer B',
      email: custBEmail,
      password: 'CustomerPass123',
    });
    assert.equal(regB.status, 201);
    custBToken = regB.body.data.accessToken;
    createdUserIds.push(regB.body.data.user.id);
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { actorUserId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await prisma.$disconnect();
  });

  it('enforces strict RBAC isolation across CUSTOMER, BILLING_STAFF, and ADMIN routes', async () => {
    const app = createApp();

    // Unauthenticated rejected
    assert.equal((await request(app).get('/api/v1/customer/profile')).status, 401);
    assert.equal((await request(app).get('/api/v1/pos/session')).status, 401);
    assert.equal((await request(app).get('/api/v1/admin/employees')).status, 401);

    // CUSTOMER blocked from POS and Admin
    assert.equal(
      (await request(app).get('/api/v1/pos/session').set('Authorization', `Bearer ${custAToken}`))
        .status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .get('/api/v1/admin/employees')
          .set('Authorization', `Bearer ${custAToken}`)
      ).status,
      403,
    );

    // BILLING_STAFF allowed POS, blocked from Admin and Customer
    assert.equal(
      (await request(app).get('/api/v1/pos/session').set('Authorization', `Bearer ${staffToken}`))
        .status,
      200,
    );
    assert.equal(
      (
        await request(app)
          .get('/api/v1/admin/employees')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .post('/api/v1/admin/employees')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({})
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .get('/api/v1/customer/profile')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status,
      403,
    );

    // ADMIN allowed Admin and POS
    assert.equal(
      (
        await request(app)
          .get('/api/v1/admin/overview')
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
      200,
    );
    assert.equal(
      (await request(app).get('/api/v1/pos/session').set('Authorization', `Bearer ${adminToken}`))
        .status,
      200,
    );
  });

  it('manages customer profile and saved addresses with ownership & atomic default switching', async () => {
    const app = createApp();

    const patchProfile = await request(app)
      .patch('/api/v1/customer/profile')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        fullName: 'Customer A Updated',
        preferredLocale: 'ta',
      });
    assert.equal(patchProfile.status, 200);
    assert.equal(patchProfile.body.data.profile.fullName, 'Customer A Updated');
    assert.equal(patchProfile.body.data.profile.preferredLocale, 'ta');

    // First address automatically becomes default
    const addr1 = await request(app)
      .post('/api/v1/customer/addresses')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        label: 'Home',
        recipientName: 'Customer A',
        phone: '9876543210',
        line1: '12 Gandhi Road',
        city: 'Chennai',
        state: 'Tamil Nadu',
        postalCode: '600001',
      });
    assert.equal(addr1.status, 201);
    assert.equal(addr1.body.data.address.isDefault, true);
    const addr1Id = addr1.body.data.address.id as string;

    // Second address set as default clears first address default
    const addr2 = await request(app)
      .post('/api/v1/customer/addresses')
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        label: 'Work',
        recipientName: 'Customer A',
        phone: '9876543211',
        line1: '45 Anna Salai',
        city: 'Chennai',
        state: 'Tamil Nadu',
        postalCode: '600002',
        isDefault: true,
      });
    assert.equal(addr2.status, 201);
    assert.equal(addr2.body.data.address.isDefault, true);
    const addr2Id = addr2.body.data.address.id as string;

    const listRes = await request(app)
      .get('/api/v1/customer/addresses')
      .set('Authorization', `Bearer ${custAToken}`);
    assert.equal(listRes.status, 200);
    const a1InList = listRes.body.data.addresses.find((a: { id: string }) => a.id === addr1Id);
    assert.equal(a1InList.isDefault, false);

    // Customer B cannot read/update/delete Customer A's address
    const crossAccess = await request(app)
      .patch(`/api/v1/customer/addresses/${addr2Id}/default`)
      .set('Authorization', `Bearer ${custBToken}`);
    assert.equal(crossAccess.status, 404);

    // Deleting default address promotes remaining address to default
    const delRes = await request(app)
      .delete(`/api/v1/customer/addresses/${addr2Id}`)
      .set('Authorization', `Bearer ${custAToken}`);
    assert.equal(delRes.status, 200);

    const afterDelList = await request(app)
      .get('/api/v1/customer/addresses')
      .set('Authorization', `Bearer ${custAToken}`);
    assert.equal(afterDelList.body.data.addresses.length, 1);
    assert.equal(afterDelList.body.data.addresses[0].isDefault, true);
  });

  it('immediately revokes API access when an admin deactivates a user', async () => {
    const app = createApp();

    // Prevent admin self-deactivation
    const selfDeactivate = await request(app)
      .patch(`/api/v1/admin/employees/${createdUserIds[0]}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    assert.equal(selfDeactivate.status, 400);

    // Deactivate BILLING_STAFF
    const deactivate = await request(app)
      .patch(`/api/v1/admin/employees/${staffUserId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    assert.equal(deactivate.status, 200);
    assert.equal(deactivate.body.data.employee.isActive, false);

    // Existing valid JWT access token must immediately fail with 403 ACCOUNT_INACTIVE
    const staffCheck = await request(app)
      .get('/api/v1/pos/session')
      .set('Authorization', `Bearer ${staffToken}`);
    assert.equal(staffCheck.status, 403);
    assert.equal(staffCheck.body.error.code, 'ACCOUNT_INACTIVE');

    // Login while deactivated also blocked
    const staffRelogin = await request(app).post('/api/v1/auth/pos/login').send({
      identifier: staffEmail,
      password: 'StaffPass123',
    });
    assert.equal(staffRelogin.status, 403);
  });
});
