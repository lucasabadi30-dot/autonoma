import { pino, type Logger } from 'pino';
import { newId } from './ids.js';

/** Keys whose values must never reach logs (§18). */
export const REDACT_PATHS = [
  '*.token',
  '*.accessToken',
  '*.access_token',
  '*.apiKey',
  '*.secret',
  '*.password',
  '*.authorization',
  'req.headers.authorization',
  'req.headers["x-signature"]',
  'headers.authorization',
];

export function createLogger(service: string, level = process.env.LOG_LEVEL ?? 'info'): Logger {
  return pino({
    level,
    base: { service, env: process.env.APP_ENV ?? 'local' },
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

export function newCorrelationId(): string {
  return newId();
}

/** Masks an email for logs: "juan.perez@gmail.com" -> "j***z@gmail.com". */
export function maskEmail(email: string): string {
  const [user = '', domain = ''] = email.split('@');
  if (!domain) return '***';
  const masked =
    user.length <= 2 ? '*'.repeat(user.length) : `${user[0]}***${user[user.length - 1]}`;
  return `${masked}@${domain}`;
}
