import { Router } from 'express';
import { platformStore } from '../services/platformStore.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getMissingSupabaseEnvVars, isSupabaseConfigured } from '../utils/env.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.json({
    ok: true,
    data: {
      service: 'corebalance-os-api',
      version: '5.0.0',
      supabaseConnected: isSupabaseConfigured(),
      driver: isSupabaseConfigured() ? 'supabase_rls' : 'local_multi_tenant_store',
      missingEnv: getMissingSupabaseEnvVars(),
      timestamp: new Date().toISOString(),
    },
  });
});

export const publicRouter = Router();

publicRouter.get(
  '/plans',
  asyncHandler(async (_req, res) => {
    const plans = await platformStore.listPublicPlans();
    res.json({
      ok: true,
      data: plans,
    });
  }),
);

publicRouter.get(
  '/market-rates',
  asyncHandler(async (_req, res) => {
    const rates = await platformStore.getMarketRates();
    res.json({
      ok: true,
      data: rates,
    });
  }),
);
