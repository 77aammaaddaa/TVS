import { Router } from 'express';
import { platformStore } from '../services/platformStore.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { Errors } from '../utils/errors.js';

export const headlessRouter = Router();

/**
 * M13 — Headless Read-Only Financial API (Exact parity with Google Sheet `api` tab)
 * Authenticated via `x-api-key: cbos_live_...`
 */
headlessRouter.get(
  '/snapshot',
  asyncHandler(async (req, res) => {
    const key = req.header('x-api-key')?.trim() ?? '';
    if (!key) throw Errors.unauthorized('يرجى تمرير مفتاح القراءة في الهيدر x-api-key.');
    const wb = await platformStore.resolveHeadlessApiKey(key);
    res.json({
      ok: true,
      data: wb.dashboard.headlessApi,
      requestId: req.requestId,
    });
  }),
);
