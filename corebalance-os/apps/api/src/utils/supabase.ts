// apps/api/src/utils/supabase.ts
// ============================================================================
// THREE NON-OVERLAPPING SUPABASE CLIENTS (EcoFin Pro ADR-0004 D2)
// ============================================================================
// 1. createAuthClient() -> One-shot anon client for GoTrue sign-in/signup/recovery.
// 2. supabaseForRequest(accessToken, workspaceId, meta) -> Per-request client carrying
//    the caller's Bearer JWT + x-workspace-id so Postgres RLS & SECURITY DEFINER RPCs
//    enforce workspace isolation and record real audit metadata.
// 3. supabaseAdmin() -> Strictly limited to pre-session registration/invite, public
//    plan catalog, headless API key hash verification, and background market ticker job.
//    NEVER used for tenant CRUD inside an authenticated user request!
// ============================================================================

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getEnv } from './env.js';

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
  requestId?: string;
  deviceId?: string;
}

const baseAuthOptions = {
  persistSession: false,
  autoRefreshToken: false,
  detectSessionInUrl: false,
} as const;

export function createAuthClient(): SupabaseClient {
  const env = getEnv();
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: baseAuthOptions,
  });
}

export function supabaseForRequest(
  accessToken: string,
  workspaceId?: string,
  meta?: RequestMeta,
): SupabaseClient {
  if (!accessToken) {
    throw new Error('supabaseForRequest() requires a non-empty access token.');
  }
  const env = getEnv();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
  };
  if (workspaceId) headers['x-workspace-id'] = workspaceId;
  if (meta?.ip) headers['x-forwarded-for'] = meta.ip;
  if (meta?.userAgent) headers['user-agent'] = meta.userAgent;
  if (meta?.requestId) headers['x-request-id'] = meta.requestId;
  if (meta?.deviceId) headers['x-device-id'] = meta.deviceId;

  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: baseAuthOptions,
    global: { headers },
  });
}

export function supabaseAdmin(meta?: RequestMeta): SupabaseClient {
  const env = getEnv();
  const headers: Record<string, string> = {};
  if (meta?.ip) headers['x-forwarded-for'] = meta.ip;
  if (meta?.userAgent) headers['user-agent'] = meta.userAgent;
  if (meta?.requestId) headers['x-request-id'] = meta.requestId;

  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: baseAuthOptions,
    global: { headers },
  });
}
