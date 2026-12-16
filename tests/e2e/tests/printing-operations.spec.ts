import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { seedCustomerExperienceScenario, cleanupCustomerScenario, mintDevAdminToken, type SeededCustomerScenario } from './e2e-catalog-seed';
import { establishWaiterSession, openTableDrawer, unlockOperations } from './waiter-e2e-helpers';

const API_URL = process.env.VITE_API_URL || 'http://127.0.0.1:5000';

/** Aldığı fişleri saklayan sahte ağ yazıcısı. */
class FakePrinter {
  readonly tickets: string[] = [];
  dropsConnection = false;
  private readonly server = net.createServer((socket) => {
    const chunks: Buffer[] = [];
    socket.on('error', () => {});
    socket.on('data', (data) => {
      if (data.length === 3 && data[0] === 0x10 && data[1] === 0x04) {
        socket.write(Buffer.from([0x12]));
      } else if (this.dropsConnection) {
        socket.resetAndDestroy();
      } else {
        chunks.push(data);
      }
    });
    socket.on('end', () => {
      if (chunks.length > 0) this.tickets.push(Buffer.concat(chunks).toString('latin1'));
      socket.end();
    });
  });

  async start(): Promise<number> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return (this.server.address() as net.AddressInfo).port;
  }

  stop() {
    this.server.close();
  }
}

/**
 * Faz 12 kabul testi: derlenmiş köprü programı ayrı süreç olarak gerçek API'den iş alır ve TCP yazıcısına basar.
 */
test.describe('ESC/POS Printing E2E (Phase 12)', () => {
  let scenario: SeededCustomerScenario;
  let printer: FakePrinter;
  let bridge: ChildProcess | undefined;
  let bridgeLog = '';
  let buildDir: string;
  let disablePrinting: (() => Promise<void>) | undefined;

  test.beforeAll(() => {
    test.setTimeout(180_000);
    buildDir = mkdtempSync(path.join(os.tmpdir(), 'ro-print-bridge-'));
    execFileSync('dotnet', ['publish', '../../apps/print-bridge/RestaurantOrder.PrintBridge.csproj', '-c', 'Release', '-o', buildDir], { stdio: 'pipe' });
  });

  test.afterAll(() => rmSync(buildDir, { recursive: true, force: true, maxRetries: 5 }));

  test.beforeEach(async ({ request }) => {
    scenario = await seedCustomerExperienceScenario(request);
    printer = new FakePrinter();
  });

  test.afterEach(async ({ request }) => {
    // Şube diğer testlerle paylaşılır; etkin yazıcı bırakılırsa onların siparişleri de kuyruğa girer.
    await disablePrinting?.();
    bridge?.kill();
    printer.stop();
    await cleanupCustomerScenario(request, scenario);
  });

  async function configurePrinting(request: APIRequestContext, port: number) {
    const headers = { Authorization: `Bearer ${scenario.adminToken}` };
    const base = `/api/v1/printing/branches/${scenario.branchId}`;
    const stations = await (await request.get(`/api/v1/restaurant-config/branches/${scenario.branchId}/stations`, { headers })).json();
    const settings = {
      name: `E2E ${scenario.tableNumber}`, host: '127.0.0.1', port, columns: 48, codePage: 'Ascii',
      stationIds: stations.map((s: { id: string }) => s.id), printsUnassigned: true, printsBills: true, isActive: true,
    };
    const created = await request.post(`${base}/printers`, { headers, data: settings });
    expect(created.status(), await created.text()).toBe(201);
    const saved = await created.json();
    const registered = await request.post(`${base}/bridges`, { headers, data: { name: 'E2E köprüsü' } });
    expect(registered.status(), await registered.text()).toBe(200);
    const { token, bridge: record } = await registered.json();
    disablePrinting = async () => {
      await request.put(`${base}/printers/${saved.id}`, { headers: { ...headers, 'If-Match': `"${saved.concurrencyToken}"` }, data: { ...settings, isActive: false } });
      await request.post(`${base}/bridges/${record.id}/revoke`, { headers });
    };
    return token as string;
  }

  async function placeOrder(request: APIRequestContext) {
    const headers = { Authorization: `Bearer ${mintDevAdminToken(scenario.tenantId, scenario.branchId, 'Waiter')}` };
    const menu = await (await request.get(`/api/v1/catalog/branches/${scenario.branchId}/runtime-menu`, { headers: { Authorization: `Bearer ${scenario.adminToken}` } })).json();
    const res = await request.post(`/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}/orders`, {
      headers: { ...headers, 'Idempotency-Key': `print-${crypto.randomUUID()}` },
      data: {
        items: [{ menuItemId: scenario.itemDrinkId, quantity: 2, customerNote: 'Buzsuz', clientExpectedUnitPriceMinorUnits: 3000 }],
        clientPricingPolicyFingerprint: menu.pricingPolicyFingerprint, clientExpectedTotalMinorUnits: 6000,
      },
    });
    expect(res.status(), await res.text()).toBe(201);
  }

  test('Orders print through the branch bridge, and staff resolve an uncertain ticket', async ({ page, request }) => {
    test.setTimeout(90_000);
    const token = await configurePrinting(request, await printer.start());
    bridge = spawn('dotnet', [path.join(buildDir, 'RestaurantOrder.PrintBridge.dll')], {
      env: { ...process.env, PRINT_BRIDGE_API_URL: API_URL, PRINT_BRIDGE_TOKEN: token }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const stream of [bridge.stdout, bridge.stderr]) stream?.on('data', (d) => { bridgeLog += d; });

    await placeOrder(request);
    await expect.poll(() => printer.tickets.length, { timeout: 20_000, message: 'ilk fiş basılmadı' }).toBe(1);
    expect(printer.tickets[0]).toContain(`MASA ${scenario.tableNumber}`.slice(0, 12));
    expect(printer.tickets[0]).toContain('NOT: Buzsuz');
    expect(bridgeLog).not.toContain(token);

    // Baskı yarıda kesilirse fiş kendiliğinden yinelenmez; açık garson ekranı canlı uyarılır.
    await establishWaiterSession(page, scenario, { role: 'Waiter' });
    await unlockOperations(page);
    await expect(page.getByRole('button', { name: 'Yazıcılar' })).toBeVisible({ timeout: 15000 });
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 640 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);
    for (const name of ['Yazıcılar', 'Kilitle']) await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    if (viewport) await page.setViewportSize(viewport);
    printer.dropsConnection = true;
    await placeOrder(request);
    await page.getByRole('button', { name: /^Yazıcı sorunu/ }).click({ timeout: 20000 });
    const job = page.getByRole('listitem', { name: new RegExp(`Masa ${scenario.tableNumber}.*Tur 2`) });
    await expect(job).toContainText('Fiş çıkmış olabilir');
    expect(printer.tickets).toHaveLength(1);

    printer.dropsConnection = false;
    await job.getByRole('button', { name: 'Yeniden Bas' }).click();
    await expect(job).toBeHidden({ timeout: 10000 });
    await expect.poll(() => printer.tickets.length, { timeout: 20_000 }).toBe(2);
    expect(printer.tickets[1]).toContain('YENIDEN BASKI');
    await page.getByRole('dialog', { name: 'Yazdırma' }).getByRole('button', { name: 'Kapat' }).click();

    // Hesap dökümü masa ekranından istenir.
    const drawer = await openTableDrawer(page, scenario.tableNumber);
    await drawer.getByRole('button', { name: 'Hesap İste' }).click();
    await drawer.getByRole('button', { name: 'Hesabı Yazdır' }).click();
    await expect.poll(() => printer.tickets.length, { timeout: 20_000 }).toBe(3);
    expect(printer.tickets[2]).toContain('HESAP DOKUMU');
    expect(printer.tickets[2]).toContain('120,00 TL');
  });
});
