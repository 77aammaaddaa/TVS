import { Router } from 'express';
import { z } from 'zod';
import {
  ActivateLicenseSchema,
  InviteMemberSchema,
  LedgerTransactionInputSchema,
} from '@corebalance/contracts';
import {
  authenticate,
  requireModule,
  requirePasswordChanged,
  requirePermission,
  requireWorkspace,
} from '../middleware/auth.js';
import { platformStore } from '../services/platformStore.js';
import {
  parseMonefyCsvToWorkspace,
  validateAndNormalizeWorkbookJson,
} from '../services/sheetImporter.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const platformServicesRouter = Router();

const tenantBase = [authenticate, requirePasswordChanged, requireWorkspace] as const;

// Team Members & RBAC (P02)
platformServicesRouter.get(
  '/members',
  ...tenantBase,
  requirePermission('members.read'),
  asyncHandler(async (req, res) => {
    const list = await platformStore.listWorkspaceMembers(
      req.accessToken!,
      req.activeWorkspace!.id,
      req.requestMeta,
    );
    res.json({ ok: true, data: list, requestId: req.requestId });
  }),
);

platformServicesRouter.post(
  '/members',
  ...tenantBase,
  requireModule('team_rbac'),
  requirePermission('members.manage'),
  asyncHandler(async (req, res) => {
    const input = InviteMemberSchema.parse(req.body);
    const invited = await platformStore.inviteWorkspaceMember(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: invited, requestId: req.requestId });
  }),
);

// Subscription & License Activation (P03)
platformServicesRouter.post(
  '/subscription/activate',
  ...tenantBase,
  requirePermission('subscription.manage'),
  asyncHandler(async (req, res) => {
    const input = ActivateLicenseSchema.parse(req.body);
    const result = await platformStore.activateLicenseOnWorkspace(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      input.licenseKey,
      req.requestMeta,
    );
    res.json({ ok: true, data: result, requestId: req.requestId });
  }),
);

// Time-Boxed Consent Support Access (P05)
platformServicesRouter.get(
  '/support-access',
  ...tenantBase,
  requirePermission('support.manage'),
  asyncHandler(async (req, res) => {
    const grants = await platformStore.listSupportGrants(
      req.accessToken!,
      req.activeWorkspace!.id,
      req.requestMeta,
    );
    res.json({
      ok: true,
      data: grants,
      requestId: req.requestId,
    });
  }),
);

platformServicesRouter.post(
  '/support-access',
  ...tenantBase,
  requirePermission('support.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        reason: z.string().min(3).max(240),
        durationHours: z.number().int().min(1).max(72).default(4),
      })
      .parse(req.body);
    const grant = await platformStore.grantSupportAccess(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      body.reason,
      body.durationHours,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: grant, requestId: req.requestId });
  }),
);

platformServicesRouter.post(
  '/support-access/:id/revoke',
  ...tenantBase,
  requirePermission('support.manage'),
  asyncHandler(async (req, res) => {
    await platformStore.revokeSupportAccess(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      String(req.params.id),
      req.requestMeta,
    );
    res.json({ ok: true, data: { revoked: true }, requestId: req.requestId });
  }),
);

// Paired Devices & Offline Queue Sync (P07)
platformServicesRouter.get(
  '/devices',
  ...tenantBase,
  requirePermission('devices.manage'),
  asyncHandler(async (req, res) => {
    const devices = await platformStore.listDevices(
      req.accessToken!,
      req.activeWorkspace!.id,
      req.requestMeta,
    );
    res.json({
      ok: true,
      data: devices,
      requestId: req.requestId,
    });
  }),
);

platformServicesRouter.post(
  '/devices',
  ...tenantBase,
  requireModule('offline_sync'),
  requirePermission('devices.manage'),
  asyncHandler(async (req, res) => {
    const body = z.object({ deviceName: z.string().min(2).max(80) }).parse(req.body);
    const paired = await platformStore.pairDevice(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      body.deviceName,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: paired, requestId: req.requestId });
  }),
);

platformServicesRouter.post(
  '/offline/process',
  ...tenantBase,
  requireModule('offline_sync'),
  requirePermission('offline.sync'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        items: z.array(LedgerTransactionInputSchema).max(500),
      })
      .parse(req.body);
    const posted = [];
    for (const item of body.items) {
      posted.push(
        await platformStore.postTransaction(
          req.accessToken!,
          req.principal!,
          req.activeWorkspace!,
          { ...item, source: 'offline' },
          req.requestMeta,
        ),
      );
    }
    res.json({
      ok: true,
      data: { processedCount: posted.length, transactions: posted },
      requestId: req.requestId,
    });
  }),
);

// Headless API Keys Management (M13)
platformServicesRouter.get(
  '/headless-keys',
  ...tenantBase,
  requirePermission('headless.manage'),
  asyncHandler(async (req, res) => {
    const keys = await platformStore.listHeadlessApiKeys(
      req.accessToken!,
      req.activeWorkspace!.id,
      req.requestMeta,
    );
    res.json({
      ok: true,
      data: keys,
      requestId: req.requestId,
    });
  }),
);

platformServicesRouter.post(
  '/headless-keys',
  ...tenantBase,
  requireModule('headless_api'),
  requirePermission('headless.manage'),
  asyncHandler(async (req, res) => {
    const body = z.object({ label: z.string().min(2).max(80) }).parse(req.body);
    const created = await platformStore.createHeadlessApiKey(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      body.label,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: created, requestId: req.requestId });
  }),
);

// Workspace Security Audit Trail & Announcements (P08)
platformServicesRouter.get(
  '/audit',
  ...tenantBase,
  requirePermission('audit.read'),
  asyncHandler(async (req, res) => {
    const logs = await platformStore.listAuditLogs(
      req.accessToken!,
      req.activeWorkspace!.id,
      req.requestMeta,
    );
    res.json({
      ok: true,
      data: logs,
      requestId: req.requestId,
    });
  }),
);

platformServicesRouter.get(
  '/announcements',
  ...tenantBase,
  requirePermission('workspace.read'),
  asyncHandler(async (req, res) => {
    const announcements = await platformStore.listActiveAnnouncements(
      req.accessToken!,
      req.requestMeta,
    );
    res.json({
      ok: true,
      data: announcements,
    });
  }),
);

// Migration, Factory Reset, Demo Sandbox & Export (P06)
platformServicesRouter.post(
  '/migration/factory-reset',
  ...tenantBase,
  requireModule('migration_studio'),
  requirePermission('migration.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({ takeBackupSnapshot: z.boolean().default(true) })
      .parse(req.body ?? {});
    const wb = await platformStore.factoryResetWorkspace(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      body.takeBackupSnapshot,
      req.requestMeta,
    );
    res.json({ ok: true, data: wb, requestId: req.requestId });
  }),
);

platformServicesRouter.post(
  '/migration/load-demo',
  ...tenantBase,
  requireModule('migration_studio'),
  requirePermission('migration.manage'),
  asyncHandler(async (req, res) => {
    const wb = await platformStore.loadDemoSandboxIntoWorkspace(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      req.requestMeta,
    );
    res.json({ ok: true, data: wb, requestId: req.requestId });
  }),
);

platformServicesRouter.post(
  '/migration/import-json',
  ...tenantBase,
  requireModule('migration_studio'),
  requirePermission('migration.manage'),
  asyncHandler(async (req, res) => {
    const body = z.object({ payload: z.unknown() }).parse(req.body);
    const normalized = validateAndNormalizeWorkbookJson(req.activeWorkspace!.id, body.payload);
    const wb = await platformStore.replaceWorkspaceRawData(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      normalized,
      'json_backup',
      req.requestMeta,
    );
    res.json({ ok: true, data: wb, requestId: req.requestId });
  }),
);

platformServicesRouter.post(
  '/migration/import-csv',
  ...tenantBase,
  requireModule('migration_studio'),
  requirePermission('migration.manage'),
  asyncHandler(async (req, res) => {
    const body = z.object({ csvText: z.string().min(10) }).parse(req.body);
    const parsed = parseMonefyCsvToWorkspace(
      req.activeWorkspace!.id,
      body.csvText,
      req.activeWorkspace!.baseCurrency,
    );
    const wb = await platformStore.replaceWorkspaceRawData(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      parsed,
      'monefy_csv',
      req.requestMeta,
    );
    res.json({ ok: true, data: wb, requestId: req.requestId });
  }),
);

platformServicesRouter.get(
  '/migration/export-json',
  ...tenantBase,
  requirePermission('migration.manage'),
  asyncHandler(async (req, res) => {
    const raw = await platformStore.exportWorkspaceRawData(
      req.accessToken!,
      req.activeWorkspace!.id,
      req.requestMeta,
    );
    res.json({ ok: true, data: raw, requestId: req.requestId });
  }),
);
