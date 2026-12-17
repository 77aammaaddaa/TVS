import type { RequestHandler } from 'express';
import { Errors } from '../utils/errors.js';

const FORBIDDEN_ORG_KEYS = new Set([
  'workspace_id',
  'workspaceId',
  'organization_id',
  'organizationId',
  'org_id',
  'orgId',
  'tenant_id',
  'tenantId',
]);

/**
 * EcoFin Pro F05 Guard: Workspace context comes exclusively from authenticated session + x-workspace-id.
 * Never accept tenant/workspace identifiers in body or query parameters on tenant endpoints.
 */
export const noClientOrg: RequestHandler = (req, _res, next) => {
  if (req.path.startsWith('/api/admin')) {
    return next();
  }
  const checkObj = (obj: unknown) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    for (const k of Object.keys(obj as Record<string, unknown>)) {
      if (FORBIDDEN_ORG_KEYS.has(k)) return true;
    }
    return false;
  };

  if (checkObj(req.body) || checkObj(req.query)) {
    return next(Errors.clientOrgForbidden());
  }
  return next();
};
