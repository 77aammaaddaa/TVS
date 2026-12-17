import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import type { PermissionMarkedHandler } from './middleware/auth.js';
import { listRoutes } from './routes/registry.js';
import { platformStore } from './services/platformStore.js';

describe('CoreBalance OS v5.0 Multi-Tenant API & EcoFin Pro Invariants', () => {
  const app = createApp();

  beforeEach(() => {
    platformStore.resetForTests();
  });

  it('D19 Route Registry: every tenant route under /api/workbook and /api/platform carries a requirePermission guard', () => {
    const routes = listRoutes(app);
    const tenantRoutes = routes.filter(
      (r) => r.path.startsWith('/api/workbook') || r.path.startsWith('/api/platform'),
    );
    expect(tenantRoutes.length).toBeGreaterThan(20);

    for (const r of tenantRoutes) {
      const hasPerm = r.handlers.some(
        (h) => Boolean((h as PermissionMarkedHandler | undefined)?.__permission),
      );
      expect(hasPerm, `Missing requirePermission on ${r.method} ${r.path}`).toBe(true);
    }
  });

  it('F05 Cross-Workspace Isolation & noClientOrg: blocks tenant spoofing and cross-workspace access', async () => {
    // Register User A
    const regA = await request(app).post('/api/auth/register').send({
      email: 'alice@example.com',
      password: 'AliceStrongPassword123',
      fullName: 'Alice Founder',
      workspaceName: 'Alice Holding',
      workspaceSlug: 'alice-holding',
      baseCurrency: 'EGP',
    });
    expect(regA.status).toBe(201);
    const tokenA = regA.body.data.accessToken as string;
    const wsA = regA.body.data.workspaceId as string;

    // Register User B
    const regB = await request(app).post('/api/auth/register').send({
      email: 'bob@example.com',
      password: 'BobStrongPassword123',
      fullName: 'Bob Merchant',
      workspaceName: 'Bob Ventures',
      workspaceSlug: 'bob-ventures',
      baseCurrency: 'EGP',
    });
    expect(regB.status).toBe(201);
    const tokenB = regB.body.data.accessToken as string;
    const wsB = regB.body.data.workspaceId as string;

    // 1. Passing workspaceId in body is rejected by noClientOrg
    const spoofAttempt = await request(app)
      .patch('/api/workbook/settings')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('x-workspace-id', wsA)
      .send({ workspaceId: wsB, livingBaselineMonthly: 9000 });
    expect(spoofAttempt.status).toBe(400);
    expect(spoofAttempt.body.error.code).toBe('CLIENT_ORG_FORBIDDEN');

    // 2. User A attempting to read User B's workspace via header is rejected
    const crossRead = await request(app)
      .get('/api/workbook')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('x-workspace-id', wsB);
    expect(crossRead.status).toBe(403);
    expect(crossRead.body.error.code).toBe('CROSS_WORKSPACE_FORBIDDEN');

    // 3. Create an asset in User B's workspace, then User A tries to post a tx referencing B's asset
    const wbB = await request(app)
      .get('/api/workbook')
      .set('Authorization', `Bearer ${tokenB}`)
      .set('x-workspace-id', wsB);
    const entB = wbB.body.data.entities[0].id as string;

    const assetB = await request(app)
      .post('/api/workbook/sve-assets')
      .set('Authorization', `Bearer ${tokenB}`)
      .set('x-workspace-id', wsB)
      .send({
        name: 'Bob Vault',
        entityId: entB,
        valuationMethod: 'Liquid',
        historicalCost: 10000,
      });
    expect(assetB.status).toBe(201);

    const crossFk = await request(app)
      .post('/api/workbook/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('x-workspace-id', wsA)
      .send({
        assetUsedId: assetB.body.data.id,
        transDate: '2026-12-13',
        type: 'Expense',
        amount: 500,
        category: 'Home',
      });
    expect(crossFk.status).toBe(403);
    expect(crossFk.body.error.code).toBe('CROSS_WORKSPACE_FORBIDDEN');
  });

  it('Commercial Lifecycle: Activate License -> Load Demo -> Headless API -> Factory Reset -> Fresh Ledger & Reversal + Team Password Gate', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      email: 'founder@mkank.com',
      password: 'FounderSecurePassword2026',
      fullName: 'Mohamed Khaled',
      workspaceName: 'TVH Commercial Test',
      workspaceSlug: 'tvh-commercial',
      baseCurrency: 'EGP',
      licenseKey: 'CBOS-FOUNDER-2026-PRO1',
    });
    expect(reg.status).toBe(201);
    const token = reg.body.data.accessToken as string;
    const wsId = reg.body.data.workspaceId as string;
    expect(reg.body.data.principal.workspaces[0].planCode).toBe('LIFETIME');

    // Reusing the same license fails atomically with LICENSE_USED
    const reuse = await request(app)
      .post('/api/platform/subscription/activate')
      .set('Authorization', `Bearer ${token}`)
      .set('x-workspace-id', wsId)
      .send({ licenseKey: 'CBOS-FOUNDER-2026-PRO1' });
    expect(reuse.status).toBe(409);
    expect(reuse.body.error.code).toBe('LICENSE_USED');

    // Load Commercial Demo Data
    const demoRes = await request(app)
      .post('/api/platform/migration/load-demo')
      .set('Authorization', `Bearer ${token}`)
      .set('x-workspace-id', wsId);
    expect(demoRes.status).toBe(200);
    expect(demoRes.body.data.planning.reconciliationBridge.reconciliationVariance).toBe(0);
    expect(demoRes.body.data.dashboard.auditChecks).toHaveLength(26);

    // Issue Headless API Key and verify external read-only snapshot
    const keyRes = await request(app)
      .post('/api/platform/headless-keys')
      .set('Authorization', `Bearer ${token}`)
      .set('x-workspace-id', wsId)
      .send({ label: 'Agent GEMI Connector' });
    expect(keyRes.status).toBe(201);

    const headlessSnap = await request(app)
      .get('/api/v1/headless/snapshot')
      .set('x-api-key', keyRes.body.data.rawApiKey as string);
    expect(headlessSnap.status).toBe(200);
    expect(headlessSnap.body.data.BLOCK_KPI_ENTITIES.length).toBeGreaterThan(1);

    // Factory Reset (takes automatic pre-wipe snapshot, leaves 0 balances!)
    const resetRes = await request(app)
      .post('/api/platform/migration/factory-reset')
      .set('Authorization', `Bearer ${token}`)
      .set('x-workspace-id', wsId)
      .send({ takeBackupSnapshot: true });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data.statements.totalPortfolioRow.totalAssets).toBe(0);
    expect(resetRes.body.data.snapshots.length).toBe(1);

    // Invite a viewer member -> verify mustChangePassword gate & viewer RBAC
    const inv = await request(app)
      .post('/api/platform/members')
      .set('Authorization', `Bearer ${token}`)
      .set('x-workspace-id', wsId)
      .send({
        email: 'auditor@mkank.com',
        fullName: 'External Auditor',
        role: 'viewer',
        allowedEntityIds: null,
        tempPassword: 'TempPassword1234',
      });
    expect(inv.status).toBe(201);

    const audLogin = await request(app).post('/api/auth/login').send({
      email: 'auditor@mkank.com',
      password: 'TempPassword1234',
    });
    expect(audLogin.status).toBe(200);
    const audToken = audLogin.body.data.accessToken as string;

    // Blocked until password is changed!
    const blockedRead = await request(app)
      .get('/api/workbook')
      .set('Authorization', `Bearer ${audToken}`)
      .set('x-workspace-id', wsId);
    expect(blockedRead.status).toBe(403);
    expect(blockedRead.body.error.code).toBe('MUST_CHANGE_PASSWORD');

    // Change password -> now allowed to read, still forbidden from writing!
    const chg = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${audToken}`)
      .send({ newPassword: 'AuditorNewPassword2026' });
    expect(chg.status).toBe(200);

    const allowedRead = await request(app)
      .get('/api/workbook')
      .set('Authorization', `Bearer ${audToken}`)
      .set('x-workspace-id', wsId);
    expect(allowedRead.status).toBe(200);

    const forbiddenWrite = await request(app)
      .patch('/api/workbook/settings')
      .set('Authorization', `Bearer ${audToken}`)
      .set('x-workspace-id', wsId)
      .send({ livingBaselineMonthly: 5000 });
    expect(forbiddenWrite.status).toBe(403);
    expect(forbiddenWrite.body.error.code).toBe('PERMISSION_DENIED');
  });
});
