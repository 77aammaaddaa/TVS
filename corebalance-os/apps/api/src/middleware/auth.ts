import type { RequestHandler } from 'express';
import type { ModuleKey, PermissionKey } from '@corebalance/contracts';
import { platformStore } from '../services/platformStore.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { Errors } from '../utils/errors.js';

export const authenticate: RequestHandler = asyncHandler(async (req, _res, next) => {
  const authHeader = req.header('authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    throw Errors.unauthorized();
  }

  req.accessToken = token;
  req.requestMeta = {
    ip: req.ip,
    userAgent: req.header('user-agent') ?? undefined,
    requestId: req.requestId,
    deviceId: req.header('x-device-id') ?? undefined,
  };

  req.principal = await platformStore.resolvePrincipalFromToken(token);
  next();
});

/**
 * ADR-0004 D5: Users with `mustChangePassword = true` can ONLY reach `/api/auth/change-password`
 * and `/api/auth/logout` or `/api/auth/me`. Every other route rejects on the server.
 */
export const requirePasswordChanged: RequestHandler = (req, _res, next) => {
  if (!req.principal) return next(Errors.unauthorized());
  if (req.principal.mustChangePassword) {
    return next(Errors.mustChangePassword());
  }
  return next();
};

export const requireWorkspace: RequestHandler = (req, _res, next) => {
  if (!req.principal) return next(Errors.unauthorized());
  const wsId = req.header('x-workspace-id')?.trim();
  if (!wsId) return next(Errors.workspaceRequired());

  const membership = req.principal.workspaces.find((w) => w.id === wsId);
  if (!membership) {
    return next(Errors.crossWorkspace());
  }
  if (membership.subscriptionStatus === 'SUSPENDED') {
    return next(Errors.licenseSuspended());
  }

  req.activeWorkspace = membership;
  return next();
};

export interface PermissionMarkedHandler extends RequestHandler {
  __permission?: PermissionKey;
}

export function requirePermission(permission: PermissionKey): PermissionMarkedHandler {
  const handler: PermissionMarkedHandler = (req, _res, next) => {
    if (!req.activeWorkspace) return next(Errors.workspaceRequired());
    if (
      req.activeWorkspace.role !== 'owner' &&
      !req.activeWorkspace.permissions.includes(permission)
    ) {
      return next(Errors.permissionDenied(permission));
    }
    return next();
  };
  handler.__permission = permission;
  return handler;
}

export function requireModule(moduleKey: ModuleKey): RequestHandler {
  return (req, _res, next) => {
    if (!req.activeWorkspace) return next(Errors.workspaceRequired());
    if (!req.activeWorkspace.enabledModules.includes(moduleKey)) {
      return next(Errors.moduleNotEnabled(moduleKey));
    }
    return next();
  };
}

export const requireSuperAdmin: RequestHandler = (req, _res, next) => {
  if (!req.principal) return next(Errors.unauthorized());
  if (!req.principal.isSuperAdmin) return next(Errors.superAdminRequired());
  return next();
};
