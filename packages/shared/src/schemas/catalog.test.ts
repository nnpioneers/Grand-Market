import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createCategorySchema, createProductSchema, publicProductQuerySchema } from './catalog';

describe('Catalog Zod schemas', () => {
  it('validates bilingual category creation and rejects invalid slugs', () => {
    const valid = createCategorySchema.safeParse({
      nameEn: 'Organic Pulses',
      nameTa: 'இயற்கை பருப்பு வகைகள்',
      sortOrder: 3,
    });
    assert.equal(valid.success, true);

    const invalidSlug = createCategorySchema.safeParse({
      nameEn: 'Pulses',
      nameTa: 'பருப்பு',
      slug: 'Invalid Slug!',
    });
    assert.equal(invalidSlug.success, false);
  });

  it('rejects products with sellingPrice > MRP, invalid GST slabs, or stockQty injection', () => {
    const validUuid = '11111111-1111-4111-8111-111111111111';

    const priceError = createProductSchema.safeParse({
      categoryId: validUuid,
      sku: 'GM-RICE-01',
      nameEn: 'Ponni Rice',
      nameTa: 'பொன்னி அரிசி',
      unitLabel: '1 kg',
      costPrice: '50.00',
      mrp: '60.00',
      sellingPrice: '65.00',
      gstRatePercent: 5,
    });
    assert.equal(priceError.success, false);

    const badGst = createProductSchema.safeParse({
      categoryId: validUuid,
      sku: 'GM-RICE-01',
      nameEn: 'Ponni Rice',
      nameTa: 'பொன்னி அரிசி',
      unitLabel: '1 kg',
      costPrice: '50.00',
      mrp: '60.00',
      sellingPrice: '58.00',
      gstRatePercent: 15,
    });
    assert.equal(badGst.success, false);

    const stockInjection = createProductSchema.safeParse({
      categoryId: validUuid,
      sku: 'GM-RICE-01',
      nameEn: 'Ponni Rice',
      nameTa: 'பொன்னி அரிசி',
      unitLabel: '1 kg',
      costPrice: '50.00',
      mrp: '60.00',
      sellingPrice: '58.00',
      gstRatePercent: 5,
      stockQty: '999',
    });
    assert.equal(stockInjection.success, false);
  });

  it('parses public product query filters and sort options', () => {
    const parsed = publicProductQuerySchema.parse({
      page: '2',
      limit: '12',
      q: 'rice',
      featured: 'true',
      sort: 'best_selling',
    });

    assert.equal(parsed.page, 2);
    assert.equal(parsed.limit, 12);
    assert.equal(parsed.featured, true);
    assert.equal(parsed.sort, 'best_selling');
  });
});
