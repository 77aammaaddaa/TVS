import { Router } from 'express';
import {
  ChangePasswordSchema,
  CreateWorkspaceSchema,
  LoginSchema,
  RegisterSchema,
} from '@corebalance/contracts';
import { authenticate, requirePasswordChanged } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { platformStore } from '../services/platformStore.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const authRouter = Router();

authRouter.post(
  '/register',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const input = RegisterSchema.parse(req.body);
    const result = await platformStore.registerAccount(input, {
      ip: req.ip,
      userAgent: req.header('user-agent') ?? undefined,
      requestId: req.requestId,
    });
    res.status(201).json({ ok: true, data: result, requestId: req.requestId });
  }),
);

authRouter.post(
  '/login',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const input = LoginSchema.parse(req.body);
    const result = await platformStore.login(input, {
      ip: req.ip,
      userAgent: req.header('user-agent') ?? undefined,
      requestId: req.requestId,
    });
    res.json({ ok: true, data: result, requestId: req.requestId });
  }),
);

authRouter.get('/me', authenticate, (req, res) => {
  res.json({ ok: true, data: req.principal, requestId: req.requestId });
});

authRouter.post(
  '/change-password',
  authenticate,
  asyncHandler(async (req, res) => {
    const input = ChangePasswordSchema.parse(req.body);
    await platformStore.changePassword(
      req.principal!,
      req.accessToken!,
      input.newPassword,
      req.requestMeta,
    );
    const refreshed = await platformStore.resolvePrincipalFromToken(req.accessToken!);
    res.json({ ok: true, data: refreshed, requestId: req.requestId });
  }),
);

authRouter.post(
  '/workspaces',
  authenticate,
  requirePasswordChanged,
  asyncHandler(async (req, res) => {
    const input = CreateWorkspaceSchema.parse(req.body);
    const ws = await platformStore.createAdditionalWorkspace(
      req.accessToken!,
      req.principal!,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: ws, requestId: req.requestId });
  }),
);
