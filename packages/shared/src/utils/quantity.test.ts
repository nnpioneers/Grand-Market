import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatProductQuantity,
  formatSignedQuantityDelta,
  validateProductQuantity,
} from './quantity';
import { adjustInventorySchema, receiveBatchSchema } from '../schemas/inventory';

describe('Decimal quantity validation & inventory schemas', () => {
  it('enforces integer quantities on packaged products and decimal steps on loose weight products', () => {
    // Packaged integer check
    assert.equal(
      validateProductQuantity({
        quantity: '1.500',
        allowDecimalQty: false,
        minOrderQty: '1.000',
        qtyStep: '1.000',
        enforceStep: true,
      }).valid,
      false,
    );

    assert.equal(
      validateProductQuantity({
        quantity: '3',
        allowDecimalQty: false,
        minOrderQty: '1.000',
        qtyStep: '1.000',
        enforceStep: true,
      }).normalizedQty,
      '3.000',
    );

    // Loose weight decimal step check (avoiding 0.1 + 0.2 float traps)
    const validStep = validateProductQuantity({
      quantity: '0.75',
      allowDecimalQty: true,
      minOrderQty: '0.250',
      qtyStep: '0.250',
      enforceStep: true,
    });
    assert.equal(validStep.valid, true);
    assert.equal(validStep.normalizedQty, '0.750');

    const badStep = validateProductQuantity({
      quantity: '0.300',
      allowDecimalQty: true,
      minOrderQty: '0.250',
      qtyStep: '0.250',
      enforceStep: true,
    });
    assert.equal(badStep.valid, false);

    // POS scale mode allows arbitrary 3-decimal scale weight (0.375 kg)
    const posScale = validateProductQuantity({
      quantity: '0.375',
      allowDecimalQty: true,
      minOrderQty: '0.250',
      qtyStep: '0.250',
      enforceStep: false,
    });
    assert.equal(posScale.valid, true);
    assert.equal(posScale.normalizedQty, '0.375');
  });

  it('validates batch expiry ordering and negative write-off adjustments', () => {
    const validUuid = '11111111-1111-4111-8111-111111111111';

    const badExpiry = receiveBatchSchema.safeParse({
      productId: validUuid,
      batchNumber: 'B-001',
      mfgDate: '2026-12-01',
      expiryDate: '2026-11-01',
      costPrice: '45.00',
      initialQty: '10.000',
    });
    assert.equal(badExpiry.success, false);

    const positiveWriteOff = adjustInventorySchema.safeParse({
      productId: validUuid,
      movementType: 'DAMAGE_WRITE_OFF',
      quantityDelta: '2.000',
      note: 'Broken bottle',
    });
    assert.equal(positiveWriteOff.success, false);

    const validDamage = adjustInventorySchema.safeParse({
      productId: validUuid,
      batchId: validUuid,
      movementType: 'DAMAGE_WRITE_OFF',
      quantityDelta: '-2.500',
      note: 'Damaged during shelf stocking',
    });
    assert.equal(validDamage.success, true);

    const validReceivedDate = receiveBatchSchema.safeParse({
      productId: validUuid,
      batchNumber: 'B-002',
      receivedDate: '2026-12-01',
      costPrice: '45.00',
      initialQty: '10',
    });
    assert.equal(validReceivedDate.success, true);

    const invalidReceivedDate = receiveBatchSchema.safeParse({
      productId: validUuid,
      batchNumber: 'B-003',
      receivedDate: '01-12-2026',
      costPrice: '45.00',
      initialQty: '10',
    });
    assert.equal(invalidReceivedDate.success, false);
  });

  it('formats packaged vs loose-weight quantities accurately without silent rounding', () => {
    assert.equal(formatProductQuantity('12.000', false), '12');
    assert.equal(formatProductQuantity('0.000', false), '0');
    // Unexpected fractional quantity on packaged product must NOT be silently rounded to 12
    assert.equal(formatProductQuantity('12.500', false), '12.5');
    assert.equal(formatProductQuantity('12.345', false), '12.345');

    // Loose weight preserves 3 decimal places
    assert.equal(formatProductQuantity('1.5', true), '1.500');
    assert.equal(formatProductQuantity('0.25', true), '0.250');

    // Signed quantity delta formatting
    assert.equal(formatSignedQuantityDelta('5.000', false), '+5');
    assert.equal(formatSignedQuantityDelta('-2.000', false), '-2');
    assert.equal(formatSignedQuantityDelta('0.75', true), '+0.750');
    assert.equal(formatSignedQuantityDelta('-0.125', true), '-0.125');
    assert.equal(formatSignedQuantityDelta('0.000', true), '0.000');
  });
});
