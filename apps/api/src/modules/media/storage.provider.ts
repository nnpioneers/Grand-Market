import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env';
import { AppError } from '../../utils/app-error';

export interface SaveObjectInput {
  key: string;
  buffer: Buffer;
  contentType: string;
}

export interface StoredObjectResult {
  key: string;
  url: string;
}

export interface StorageProvider {
  readonly driver: string;
  saveObject(input: SaveObjectInput): Promise<StoredObjectResult>;
  deleteObject(keyOrUrl: string): Promise<void>;
  exists(keyOrUrl: string): Promise<boolean>;
}

const SAFE_SEGMENT_REGEX = /^[a-zA-Z0-9._-]+$/;

/**
 * Validates and normalizes a storage key, strictly preventing path traversal.
 */
export function assertSafeStorageKey(rawKeyOrUrl: string): string {
  if (!rawKeyOrUrl || rawKeyOrUrl.includes('\0') || rawKeyOrUrl.includes('\\')) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid media key');
  }

  let normalized = rawKeyOrUrl.trim();
  if (normalized.startsWith('/uploads/')) {
    normalized = normalized.slice('/uploads/'.length);
  } else if (normalized.startsWith('/')) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid media key');
  }

  const segments = normalized.split('/');
  if (segments.length === 0) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid media key');
  }

  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || !SAFE_SEGMENT_REGEX.test(seg)) {
      throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid media key');
    }
  }

  return segments.join('/');
}

export class LocalDiskStorageProvider implements StorageProvider {
  public readonly driver = 'local';
  public readonly rootDir: string;

  constructor(uploadDir: string) {
    this.rootDir = path.resolve(uploadDir);
  }

  private resolveSafePath(keyOrUrl: string): { key: string; absolutePath: string } {
    const key = assertSafeStorageKey(keyOrUrl);
    const resolved = path.resolve(this.rootDir, key);
    const prefix = this.rootDir.endsWith(path.sep) ? this.rootDir : `${this.rootDir}${path.sep}`;

    if (!resolved.startsWith(prefix)) {
      throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid media path');
    }

    return { key, absolutePath: resolved };
  }

  public async saveObject(input: SaveObjectInput): Promise<StoredObjectResult> {
    const { key, absolutePath } = this.resolveSafePath(input.key);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, input.buffer, { flag: 'wx' });

    return {
      key,
      url: `/uploads/${key}`,
    };
  }

  public async deleteObject(keyOrUrl: string): Promise<void> {
    const { absolutePath } = this.resolveSafePath(keyOrUrl);
    try {
      await fs.unlink(absolutePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return;
      }
      throw err;
    }
  }

  public async exists(keyOrUrl: string): Promise<boolean> {
    const { absolutePath } = this.resolveSafePath(keyOrUrl);
    try {
      await fs.access(absolutePath);
      return true;
    } catch {
      return false;
    }
  }
}

export function createStorageProvider(
  driver: 'local' | 's3' = env.STORAGE_DRIVER,
  uploadDir: string = env.UPLOAD_DIR,
): StorageProvider {
  if (driver === 'local') {
    return new LocalDiskStorageProvider(path.resolve(process.cwd(), uploadDir));
  }

  throw new Error(
    'S3 storage driver is not yet configured. Set STORAGE_DRIVER=local or provide an S3StorageProvider implementation.',
  );
}
