import sharp from 'sharp';
import { AppError } from '../../utils/app-error';

export type SupportedImageFormat = 'jpeg' | 'png' | 'webp';

export interface ProcessedProductImage {
  fullBuffer: Buffer;
  thumbBuffer: Buffer;
  contentType: 'image/webp';
  extension: 'webp';
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Inspects leading binary magic bytes to determine real image format.
 * Never trusts client-supplied MIME headers or filenames.
 */
export function detectImageFormat(buffer: Buffer): SupportedImageFormat | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return 'png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  return null;
}

/**
 * Validates size & magic bytes, then re-encodes via sharp into safe WebP
 * full + thumbnail variants (auto-stripping EXIF and non-image payloads).
 */
export async function validateAndProcessProductImage(
  buffer: Buffer,
  maxSizeBytes: number,
): Promise<ProcessedProductImage> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError(400, 'INVALID_IMAGE_FILE', 'Uploaded image file is empty');
  }

  if (buffer.length > maxSizeBytes) {
    throw new AppError(
      413,
      'FILE_TOO_LARGE',
      `Image exceeds maximum allowed size of ${Math.floor(maxSizeBytes / (1024 * 1024))} MB`,
    );
  }

  const format = detectImageFormat(buffer);
  if (!format) {
    throw new AppError(
      400,
      'INVALID_IMAGE_FILE',
      'Unsupported or invalid image signature. Allowed formats: JPEG, PNG, WebP.',
    );
  }

  try {
    const basePipeline = sharp(buffer, {
      limitInputPixels: 268_402_689,
      failOn: 'error',
    }).rotate();

    const [fullBuffer, thumbBuffer] = await Promise.all([
      basePipeline
        .clone()
        .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 84 })
        .toBuffer(),
      basePipeline
        .clone()
        .resize({ width: 400, height: 400, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 78 })
        .toBuffer(),
    ]);

    return {
      fullBuffer,
      thumbBuffer,
      contentType: 'image/webp',
      extension: 'webp',
    };
  } catch {
    throw new AppError(400, 'INVALID_IMAGE_FILE', 'Uploaded image file is corrupted or unreadable');
  }
}
