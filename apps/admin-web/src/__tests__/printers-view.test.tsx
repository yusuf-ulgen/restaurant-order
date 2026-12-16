import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import * as contracts from '@restaurant-order/contracts';
import type { PrintBridgeDto, PrinterDto } from '@restaurant-order/contracts';
import { AuthProvider } from '../auth/AuthContext';
import { AdminConfigProvider } from '../config/AdminConfigContext';
import { PrintersView } from '../printing/PrintersView';

const printer: PrinterDto = {
  id: 'p-1', name: 'Mutfak yazıcısı', host: '192.168.1.50', port: 9100, columns: 48, codePage: 'Pc857', stationIds: ['s-1'],
  printsUnassigned: true, printsBills: false, backupPrinterId: 'p-2', isActive: true, concurrencyToken: 't-1',
};
const backup: PrinterDto = { ...printer, id: 'p-2', name: 'Kasa yazıcısı', stationIds: [], printsUnassigned: false, backupPrinterId: null, isActive: false };
const bridge: PrintBridgeDto = { id: 'b-1', name: 'Kasa PC', isOnline: true, lastSeenAtUtc: '2026-12-16T18:00:00Z', createdAtUtc: '2026-12-16T18:00:00Z' };

interface Call { method: string; url: string; body: unknown; headers: Headers }

function renderView(options: { printers?: PrinterDto[]; bridges?: PrintBridgeDto[]; respond?: (call: Call) => Response | undefined } = {}) {
  const calls: Call[] = [];
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  vi.spyOn(contracts, 'fetchWithCsrf').mockImplementation(async (input, init) => {
    const call = { method: init?.method ?? 'GET', url: String(input), body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init?.headers) };
    calls.push(call);
    const custom = options.respond?.(call);
    if (custom) return custom;
    if (call.method === 'GET' && call.url.endsWith('/printers')) return ok(options.printers ?? [printer, backup]);
    if (call.method === 'GET' && call.url.endsWith('/bridges')) return ok(options.bridges ?? [bridge]);
    if (call.url.endsWith('/stations')) return ok([{ id: 's-1', displayName: 'Ana Mutfak', isActive: true }, { id: 's-2', displayName: 'Bar', isActive: true }, { id: 's-3', displayName: 'Eski', isActive: false }]);
    if (call.url.endsWith('/branches')) return ok([{ id: 'branch-1', name: 'Kadıköy Şubesi' }]);
    return ok({});
  });
  render(
    <AuthProvider initialUser={{ userId: 'u', email: 'a@example.test', role: 'RestaurantAdmin', tenantId: 't', securityVersion: 1 }}>
      <AdminConfigProvider initialBranchId="branch-1" initialBranches={[{ id: 'branch-1', name: 'Kadıköy Şubesi', slug: 'k', brandId: 'b', isActive: true, status: 'Active' }]}>
        <PrintersView />
      </AdminConfigProvider>
    </AuthProvider>
  );
  return calls;
}

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('ADM-07 PrintersView', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('lists printers with their routing and sends a test page', async () => {
    const calls = renderView();
    const card = await screen.findByRole('article', { name: 'Mutfak yazıcısı' });
    for (const text of ['192.168.1.50:9100', 'Ana Mutfak', 'İstasyonu olmayan ürünler', 'Yedek: Kasa yazıcısı', 'Etkin']) expect(card.textContent).toContain(text);
    expect(screen.getByRole('article', { name: 'Kasa yazıcısı' }).textContent).toContain('Henüz bir fiş türü seçilmedi');
    fireEvent.click(within(card).getByRole('button', { name: 'Test Baskısı' }));
    expect(await screen.findByText(/test baskısı gönderildi/)).toBeDefined();
    expect(calls.find((c) => c.url.endsWith('/printers/p-1/test'))?.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('validates and creates a printer', async () => {
    const calls = renderView({ printers: [], bridges: [] });
    expect(await screen.findByText('Yazıcı yok')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Yazıcı Ekle' }));
    const form = screen.getByRole('form', { name: 'Yazıcı' });
    const save = () => fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    save();
    expect(within(form).getByRole('alert').textContent).toContain('adını');
    type('Ad', ' Bar ');
    for (const host of ['8.8.8.8', '192.168.1', 'yazici.local']) {
      type('IP adresi', host);
      save();
      expect(within(form).getByRole('alert').textContent).toContain('yerel ağ adresini');
    }
    type('IP adresi', '10.0.0.7');
    type('Port', '80');
    save();
    expect(within(form).getByRole('alert').textContent).toContain('Port');
    type('Port', '9100');
    type('Kâğıt genişliği', '32');
    type('Türkçe karakter tablosu', 'Windows1254');
    expect(screen.queryByLabelText('Eski fişleri')).toBeNull();
    fireEvent.click(screen.getByLabelText('Bar fişleri'));
    fireEvent.click(screen.getByLabelText('Ana Mutfak fişleri'));
    fireEvent.click(screen.getByLabelText('Ana Mutfak fişleri'));
    fireEvent.click(screen.getByLabelText('Hesap dökümü'));
    save();
    expect(await screen.findByText(/Yazıcı kaydedildi/)).toBeDefined();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Bar', host: '10.0.0.7', port: 9100, columns: 32, codePage: 'Windows1254', stationIds: ['s-2'],
      printsUnassigned: false, printsBills: true, backupPrinterId: null, isActive: true,
    });
  });

  it('updates with the concurrency token and explains conflicts', async () => {
    let status = 409;
    const calls = renderView({ respond: (c) => (c.method === 'PUT' ? new Response('{}', { status }) : undefined) });
    const edit = async () => {
      fireEvent.click(within(await screen.findByRole('article', { name: 'Mutfak yazıcısı' })).getByRole('button', { name: 'Düzenle' }));
      fireEvent.click(screen.getByLabelText('Etkin'));
      type('Yedek yazıcı', '');
      fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    };
    await edit();
    expect((await screen.findByRole('alert')).textContent).toContain('başka bir kullanıcı');
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.headers.get('If-Match')).toBe('"t-1"');
    expect(put?.body).toMatchObject({ isActive: false, backupPrinterId: null, stationIds: ['s-1'] });
    status = 400;
    await edit();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('kaydedilemedi'));
  });

  it('shows a new bridge token once and revokes only after confirmation', async () => {
    const calls = renderView({
      bridges: [bridge, { ...bridge, id: 'b-2', name: 'Yeni', isOnline: false, lastSeenAtUtc: null }, { ...bridge, id: 'b-3', name: 'Eski', isOnline: false }],
      respond: (c) => {
        if (c.method !== 'POST') return undefined;
        return c.url.endsWith('/revoke') ? new Response(null, { status: 204 }) : new Response(JSON.stringify({ bridge, token: 'gizli-anahtar' }), { status: 200 });
      },
    });
    const section = screen.getByRole('region', { name: 'Yazdırma köprüsü' });
    expect(await within(section).findByText('Henüz bağlanmadı')).toBeDefined();
    expect(within(section).getByText('Bağlı değil')).toBeDefined();
    type('Yeni köprü adı', 'Kasa');
    fireEvent.click(screen.getByRole('button', { name: 'Köprü Ekle' }));
    expect((await screen.findByTestId('bridge-token')).textContent).toBe('gizli-anahtar');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Yazıcı Ekle' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydettim, gizle' }));
    expect(screen.queryByTestId('bridge-token')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Kasa PC köprüsünü kaldır' }));
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(calls.some((c) => c.url.endsWith('/revoke'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Kasa PC köprüsünü kaldır' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Kaldırmayı onayla' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Kaldırmayı onayla' }));
    expect(await screen.findByText(/anahtarı artık çalışmaz/)).toBeDefined();
    expect(calls.some((c) => c.url.endsWith('/bridges/b-1/revoke'))).toBe(true);
  });

  it('reports loading errors', async () => {
    renderView({ respond: (c) => (c.url.endsWith('/printers') ? new Response('{}', { status: 500 }) : undefined) });
    expect((await screen.findByRole('alert')).textContent).toContain('yüklenemedi');
  });
});
