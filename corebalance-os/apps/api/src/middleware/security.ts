import cors from 'cors';
import helmet from 'helmet';
import type { RequestHandler } from 'express';

export function securityHeadersMiddleware(): RequestHandler {
  return helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });
}

export function corsAllowListMiddleware(originsCsv: string): RequestHandler {
  const allowed = new Set(
    originsCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  if (process.env.VERCEL_URL) {
    allowed.add(`https://${process.env.VERCEL_URL.trim()}`);
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    allowed.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim()}`);
  }
  return cors({
    origin: (origin, cb) => {
      if (!origin || allowed.has(origin) || allowed.has('*')) {
        cb(null, true);
      } else {
        cb(null, false);
      }
    },
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-workspace-id',
      'x-request-id',
      'x-device-id',
      'x-api-key',
    ],
    exposedHeaders: ['x-request-id'],
  });
}
