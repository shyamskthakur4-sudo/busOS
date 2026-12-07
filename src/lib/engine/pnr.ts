import { randomBytes } from 'node:crypto';

const PNR_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Generates a collision-resistant, human-readable BusOS PNR (e.g. BOS7K9M4X2).
 * Uses unambiguous Crockford-style characters (omits 0/O and 1/I).
 */
export function generatePnr(prefix = 'BOS', randomLength = 7): string {
  const bytes = randomBytes(randomLength);
  let suffix = '';
  for (let i = 0; i < randomLength; i += 1) {
    suffix += PNR_ALPHABET[bytes[i] % PNR_ALPHABET.length];
  }
  return `${prefix}${suffix}`;
}
