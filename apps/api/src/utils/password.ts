import crypto from 'node:crypto';

const ARGON2_MEMORY_KIB = 65536; // 64 MiB
const ARGON2_PASSES = 3;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LENGTH = 32;
const ARGON2_SALT_BYTES = 16;

type NodeArgon2Params = {
  message: string | Buffer;
  nonce: Buffer;
  parallelism: number;
  passes: number;
  memory: number;
  tagLength: number;
};

type NodeCryptoWithArgon2 = typeof crypto & {
  argon2: (
    algorithm: 'argon2id' | 'argon2i' | 'argon2d',
    params: NodeArgon2Params,
    callback: (err: Error | null, derivedKey: Buffer) => void,
  ) => void;
};

const cryptoWithArgon2 = crypto as NodeCryptoWithArgon2;

function runArgon2id(
  password: string,
  salt: Buffer,
  memory: number,
  passes: number,
  parallelism: number,
  tagLength: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    cryptoWithArgon2.argon2(
      'argon2id',
      {
        message: password,
        nonce: salt,
        memory,
        passes,
        parallelism,
        tagLength,
      },
      (err, derivedKey) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

function stripBase64Pad(buf: Buffer): string {
  return buf.toString('base64').replace(/=+$/, '');
}

function decodeUnpaddedBase64(b64: string): Buffer {
  const padLen = (4 - (b64.length % 4)) % 4;
  return Buffer.from(`${b64}${'='.repeat(padLen)}`, 'base64');
}

/**
 * Hashes a plaintext password with Argon2id (OpenSSL 3.5 via Node.js 24 crypto)
 * and serializes it in standard PHC string format.
 */
export async function hashPassword(plainPassword: string): Promise<string> {
  const salt = crypto.randomBytes(ARGON2_SALT_BYTES);
  const derivedKey = await runArgon2id(
    plainPassword,
    salt,
    ARGON2_MEMORY_KIB,
    ARGON2_PASSES,
    ARGON2_PARALLELISM,
    ARGON2_TAG_LENGTH,
  );

  return `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${stripBase64Pad(salt)}$${stripBase64Pad(derivedKey)}`;
}

/**
 * Verifies a plaintext password against a PHC-formatted Argon2id hash using constant-time comparison.
 */
export async function verifyPassword(storedHash: string, plainPassword: string): Promise<boolean> {
  try {
    const parts = storedHash.split('$');
    if (parts.length !== 6 || parts[1] !== 'argon2id' || parts[2] !== 'v=19') {
      return false;
    }

    const paramPairs = (parts[3] ?? '').split(',');
    const paramsMap: Record<string, number> = {};
    for (const pair of paramPairs) {
      const [key, val] = pair.split('=');
      if (key && val) {
        paramsMap[key] = Number(val);
      }
    }

    const memory = paramsMap.m;
    const passes = paramsMap.t;
    const parallelism = paramsMap.p;
    if (
      typeof memory !== 'number' ||
      typeof passes !== 'number' ||
      typeof parallelism !== 'number' ||
      !Number.isInteger(memory) ||
      !Number.isInteger(passes) ||
      !Number.isInteger(parallelism) ||
      memory <= 0 ||
      passes <= 0 ||
      parallelism <= 0
    ) {
      return false;
    }

    const salt = decodeUnpaddedBase64(parts[4] ?? '');
    const expectedTag = decodeUnpaddedBase64(parts[5] ?? '');
    if (salt.length < 8 || expectedTag.length < 16) {
      return false;
    }

    const computedTag = await runArgon2id(
      plainPassword,
      salt,
      memory,
      passes,
      parallelism,
      expectedTag.length,
    );

    if (computedTag.length !== expectedTag.length) {
      return false;
    }

    return crypto.timingSafeEqual(computedTag, expectedTag);
  } catch {
    return false;
  }
}

// Precomputed valid-format Argon2id dummy hash used to mitigate login timing side-channels
const DUMMY_TIMING_HASH =
  '$argon2id$v=19$m=65536,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export async function verifyDummyPassword(plainPassword: string): Promise<void> {
  await verifyPassword(DUMMY_TIMING_HASH, plainPassword);
}
