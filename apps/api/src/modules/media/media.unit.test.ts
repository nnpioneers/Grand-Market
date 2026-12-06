import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import { AppError } from '../../utils/app-error';
import { detectImageFormat, validateAndProcessProductImage } from './image-validator';
import { assertSafeStorageKey, LocalDiskStorageProvider } from './storage.provider';

describe('Media Validator & LocalStorage Security Unit Tests', () => {
  let tempDir = '';

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gm-media-unit-'));
  });

  after(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('detects valid JPEG/PNG/WebP magic bytes and rejects SVG/HTML/script spoofs', async () => {
    const pngBuf = await sharp({
      create: { width: 10, height: 10, channels: 3, background: { r: 20, g: 140, b: 80 } },
    })
      .png()
      .toBuffer();

    const jpegBuf = await sharp({
      create: { width: 10, height: 10, channels: 3, background: { r: 200, g: 50, b: 40 } },
    })
      .jpeg()
      .toBuffer();

    const webpBuf = await sharp({
      create: { width: 10, height: 10, channels: 3, background: { r: 50, g: 50, b: 200 } },
    })
      .webp()
      .toBuffer();

    assert.equal(detectImageFormat(pngBuf), 'png');
    assert.equal(detectImageFormat(jpegBuf), 'jpeg');
    assert.equal(detectImageFormat(webpBuf), 'webp');

    const svgSpoof = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    assert.equal(detectImageFormat(svgSpoof), null);
    assert.equal(detectImageFormat(Buffer.from('<html><body>x</body></html>')), null);
    assert.equal(detectImageFormat(Buffer.from('MZfake-exe-payload')), null);

    await assert.rejects(
      () => validateAndProcessProductImage(svgSpoof, 5_000_000),
      (err) =>
        err instanceof AppError && err.statusCode === 400 && err.code === 'INVALID_IMAGE_FILE',
    );
  });

  it('rejects oversized or corrupted buffers and converts valid images to WebP variants', async () => {
    const pngBuf = await sharp({
      create: { width: 20, height: 20, channels: 3, background: { r: 10, g: 100, b: 60 } },
    })
      .png()
      .toBuffer();

    const processed = await validateAndProcessProductImage(pngBuf, 5_000_000);
    assert.equal(processed.extension, 'webp');
    assert.equal(detectImageFormat(processed.fullBuffer), 'webp');
    assert.equal(detectImageFormat(processed.thumbBuffer), 'webp');

    await assert.rejects(
      () => validateAndProcessProductImage(pngBuf, 10),
      (err) => err instanceof AppError && err.statusCode === 413 && err.code === 'FILE_TOO_LARGE',
    );

    // Fake PNG header followed by garbage bytes
    const corruptPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('corrupt-body-data'),
    ]);
    await assert.rejects(
      () => validateAndProcessProductImage(corruptPng, 5_000_000),
      (err) => err instanceof AppError && err.code === 'INVALID_IMAGE_FILE',
    );
  });

  it('blocks path traversal and never leaks filesystem root paths in errors', async () => {
    const provider = new LocalDiskStorageProvider(tempDir);

    const traversalKeys = [
      '../secret.txt',
      'products/../../.env',
      'products\\evil.webp',
      '/etc/passwd',
      'products/file\0.webp',
    ];

    for (const bad of traversalKeys) {
      assert.throws(
        () => assertSafeStorageKey(bad),
        (err) =>
          err instanceof AppError &&
          err.code === 'INVALID_STORAGE_KEY' &&
          !err.message.includes(tempDir),
      );
      await assert.rejects(() => provider.exists(bad));
    }

    const saved = await provider.saveObject({
      key: 'products/p1/test-img.webp',
      buffer: Buffer.from('RIFF1234WEBP'),
      contentType: 'image/webp',
    });
    assert.equal(saved.url, '/uploads/products/p1/test-img.webp');
    assert.equal(await provider.exists(saved.url), true);
    await provider.deleteObject(saved.url);
    assert.equal(await provider.exists(saved.url), false);
  });
});
