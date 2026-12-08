import { uuidv7 } from 'uuidv7';
import { randomBytes, createHash } from 'node:crypto';

/** Time-ordered UUID v7, generated in the app (PROMPT_MAESTRO §4). */
export function newId(): string {
  return uuidv7();
}

/** 32 random bytes, base64url — for delivery tokens (§10.2). Only its hash is stored. */
export function newSecretToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

const PUBLIC_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

/** Human-friendly order code like "AUT-8F3K2Q" (§6.4). */
export function newPublicCode(prefix = 'AUT', length = 6): string {
  const buf = randomBytes(length);
  let out = '';
  for (const b of buf) out += PUBLIC_CODE_ALPHABET[b % PUBLIC_CODE_ALPHABET.length];
  return `${prefix}-${out}`;
}
