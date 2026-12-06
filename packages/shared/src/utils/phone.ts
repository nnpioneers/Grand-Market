const INDIAN_MOBILE_DIGITS_REGEX = /^[6-9]\d{9}$/;

/**
 * Normalizes Indian mobile numbers (10-digit, 0-prefixed, 91-prefixed, or +91-prefixed)
 * into canonical E.164 format (+91XXXXXXXXXX). Returns null if invalid.
 */
export function normalizeIndianPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, '');

  let tenDigits = cleaned;
  if (cleaned.startsWith('+91')) {
    tenDigits = cleaned.slice(3);
  } else if (cleaned.startsWith('91') && cleaned.length === 12) {
    tenDigits = cleaned.slice(2);
  } else if (cleaned.startsWith('0') && cleaned.length === 11) {
    tenDigits = cleaned.slice(1);
  }

  if (!INDIAN_MOBILE_DIGITS_REGEX.test(tenDigits)) {
    return null;
  }

  return `+91${tenDigits}`;
}

export function looksLikeEmail(identifier: string): boolean {
  return identifier.includes('@');
}
