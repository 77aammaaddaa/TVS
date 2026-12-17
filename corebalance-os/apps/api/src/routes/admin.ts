import { Router } from 'express';
import { z } from 'zod';
import { PLAN_CODES } from '@corebalance/contracts';
import { authenticate, requireSuperAdmin } from '../middleware/auth.js';
import { platformStore } from '../services/platformStore.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const adminRouter = Router();

const adminGuard = [authenticate, requireSuperAdmin] as const;

adminRouter.get(
  '/overview',
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const overview = await platformStore.getPlatformOverview(req.requestMeta);
    res.json({
      ok: true,
      data: overview,
      requestId: req.requestId,
    });
  }),
);

adminRouter.post(
  '/licenses',
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        planCode: z.enum(PLAN_CODES),
        partnerCode: z.string().max(40).optional(),
        notes: z.string().max(240).optional(),
      })
      .parse(req.body);
    const lic = await platformStore.generateLicense(
      req.accessToken!,
      req.principal!,
      body.planCode,
      body.partnerCode,
      body.notes,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: lic, requestId: req.requestId });
  }),
);

adminRouter.post(
  '/licenses/:id/toggle',
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const lic = await platformStore.toggleLicenseStatus(
      req.accessToken!,
      req.principal!,
      String(req.params.id),
      req.requestMeta,
    );
    res.json({ ok: true, data: lic, requestId: req.requestId });
  }),
);

adminRouter.post(
  '/announcements',
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        title: z.string().min(3).max(140),
        body: z.string().min(5).max(800),
        severity: z.enum(['info', 'warning', 'success']).default('info'),
      })
      .parse(req.body);
    const ann = await platformStore.createAnnouncement(
      req.accessToken!,
      req.principal!,
      body,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: ann, requestId: req.requestId });
  }),
);
