import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeIndianPhone } from './phone';
import { createEmployeeSchema, registerCustomerSchema } from '../schemas/auth';

describe('Indian phone normalization & auth Zod schemas', () => {
  it('normalizes 10-digit, 0-prefixed, 91-prefixed, and spaced Indian mobile numbers', () => {
    assert.equal(normalizeIndianPhone('9876543210'), '+919876543210');
    assert.equal(normalizeIndianPhone('09876543210'), '+919876543210');
    assert.equal(normalizeIndianPhone('91 98765-43210'), '+919876543210');
    assert.equal(normalizeIndianPhone('+91 98765 43210'), '+919876543210');
    assert.equal(normalizeIndianPhone('1234567890'), null);
    assert.equal(normalizeIndianPhone('98765'), null);
  });

  it('rejects customer registration when neither email nor phone is provided or extra role field is passed', () => {
    const missingContact = registerCustomerSchema.safeParse({
      fullName: 'Arun Kumar',
      password: 'Password123',
    });
    assert.equal(missingContact.success, false);

    const roleInjection = registerCustomerSchema.safeParse({
      fullName: 'Arun Kumar',
      email: 'arun@example.com',
      password: 'Password123',
      role: 'ADMIN',
    });
    assert.equal(roleInjection.success, false);
  });

  it('validates staff role restriction on createEmployeeSchema', () => {
    const invalidRole = createEmployeeSchema.safeParse({
      fullName: 'Cashier One',
      email: 'cashier@grandmarket.local',
      password: 'Password123',
      role: 'CUSTOMER',
      employeeCode: 'POS-01',
      designation: 'Cashier',
    });
    assert.equal(invalidRole.success, false);

    const validBilling = createEmployeeSchema.safeParse({
      fullName: 'Cashier One',
      phone: '9876543210',
      password: 'Password123',
      role: 'BILLING_STAFF',
      employeeCode: 'POS-01',
      designation: 'Cashier',
      assignedCounter: 'Counter 1',
    });
    assert.equal(validBilling.success, true);
  });
});
