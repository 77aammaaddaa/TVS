import rateLimit from 'express-rate-limit';
import { getEnv } from '../utils/env.js';

export const authRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: getEnv().NODE_ENV === 'test' ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const slug =
      req.body && typeof req.body === 'object' && 'workspaceSlug' in req.body
        ? String((req.body as { workspaceSlug?: unknown }).workspaceSlug ?? '')
        : '';
    return `${req.ip ?? 'unknown'}|${slug}`;
  },
  message: {
    ok: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'محاولات متكررة بسرعة عالية؛ يرجى الانتظار دقيقة ثم المحاولة مجدداً.',
    },
  },
});
