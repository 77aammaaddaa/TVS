import { todayIso } from '@corebalance/contracts';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { platformStore } from './services/platformStore.js';
import { parseMonefyCsvToWorkspace } from './services/sheetImporter.js';

describe('API parity regressions', () => {
  const app = createApp();

  beforeEach(() => {
    platformStore.resetForTests();
  });

  async function newWorkspace() {
    const reg = await request(app).post('/api/auth/register').send({
      email: 'carol@example.com',
      password: 'CarolStrongPassword123',
      fullName: 'Carol Test',
      workspaceName: 'Carol Space',
      workspaceSlug: 'carol-space',
      baseCurrency: 'EGP',
    });
    const auth = {
      Authorization: `Bearer ${reg.body.data.accessToken as string}`,
      'x-workspace-id': reg.body.data.workspaceId as string,
    };
    const get = () => request(app).get('/api/workbook').set(auth);
    const post = (path: string, body: object) =>
      request(app).post(`/api/workbook${path}`).set(auth).send(body);
    return { auth, get, post };
  }

  it('follows the real calendar unless the date is pinned', async () => {
    const ws = await newWorkspace();
    expect((await ws.get()).body.data.settings.sysToday).toBe(todayIso());

    await request(app)
      .patch('/api/workbook/settings')
      .set(ws.auth)
      .send({ sysToday: '2026-01-15', sysTodayPinned: true });
    expect((await ws.get()).body.data.settings.sysToday).toBe('2026-01-15');
  });

  it('rejects selling more units than are held', async () => {
    const ws = await newWorkspace();
    const entityId = (await ws.get()).body.data.entities[0].id as string;
    const broker = await ws.post('/sve-assets', {
      name: 'Broker',
      entityId,
      valuationMethod: 'Investment',
      liquidType: 'Investment',
    });
    const holding = await ws.post('/investments/holdings', {
      platform: 'Broker',
      linkedAssetId: broker.body.data.id,
      ticker: 'TEST:ABC',
      name: 'ABC',
      assetClass: 'EGX_Stock',
      currency: 'EGP',
      manualPrice: 10,
    });
    const order = (orderType: string, quantity: number) =>
      ws.post('/investments/orders', {
        holdingId: holding.body.data.id,
        orderDate: todayIso(),
        orderType,
        quantity,
        unitPrice: 10,
        fee: 0,
        currency: 'EGP',
        amountBaseEgp: quantity * 10,
        costBasisSoldEgp: 0,
      });
    expect((await order('Buy', 5)).status).toBe(201);
    expect((await order('Sell', 8)).status).toBe(400);
    expect((await order('Sell', 5)).status).toBe(201);
  });

  it('reads quoted CSV fields with commas inside them', () => {
    const csv = [
      'date,account,category,amount,currency,converted amount,currency,description',
      '01/12/2026,Cash,Salary,"1,200",EGP,"1,200",EGP,"December, with ""bonus"""',
      '02/12/2026,Cash,Grocery,-450,EGP,-450,EGP,Market',
    ].join('\n');
    const raw = parseMonefyCsvToWorkspace('ws-csv', csv);
    expect(raw.transactions.map((t) => [t.transDate, t.type, t.amount, t.note])).toEqual([
      ['2026-12-01', 'Income', 1200, 'December, with "bonus"'],
      ['2026-12-02', 'Expense', 450, 'Market'],
    ]);
  });
});
