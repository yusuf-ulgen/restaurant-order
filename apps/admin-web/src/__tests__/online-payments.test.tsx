import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as contracts from '@restaurant-order/contracts';
import type { OnlinePaymentListItemDto, PaymentAccountDto } from '@restaurant-order/contracts';
import { AuthProvider } from '../auth/AuthContext';
import { AdminConfigProvider } from '../config/AdminConfigContext';
import { OnlinePaymentsView } from '../payments/OnlinePaymentsView';

const account: PaymentAccountDto = { isAvailable: true, isLive: false, isConfigured: true, apiKeyHint: 'ab12', billingAddress: 'Deneme Cad. No:1', billingCity: 'İstanbul', concurrencyToken: 'v-1' };
const paid: OnlinePaymentListItemDto = { id: 'p-1', tableNumber: '7', status: 'Succeeded', amountMinorUnits: 15_000, tipMinorUnits: 1500, commissionMinorUnits: 375, currency: 'TRY', providerPaymentId: '123', needsAttention: false, createdAtUtc: '2026-12-17T10:00:00Z' };
const stuck: OnlinePaymentListItemDto = { ...paid, id: 'p-2', status: 'Reversing', tipMinorUnits: 0, commissionMinorUnits: 0, failureCode: 'UNAVAILABLE', needsAttention: true };

interface Call { method: string; url: string; body: unknown; ifMatch: string | null }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function mockApi(respond: (call: Call) => Response | undefined): Call[] {
  const calls: Call[] = [];
  vi.spyOn(contracts, 'fetchWithCsrf').mockImplementation(async (input, init) => {
    const call = { method: init?.method ?? 'GET', url: String(input), body: init?.body ? JSON.parse(String(init.body)) : undefined, ifMatch: new Headers(init?.headers).get('If-Match') };
    calls.push(call);
    const custom = respond(call);
    if (custom) return custom;
    if (call.url.endsWith('/restaurant-config/branches')) return json([{ id: 'b-1', name: 'Kadıköy' }]);
    if (call.url.endsWith('/payments/account')) return json(account);
    return call.url.endsWith('/online') ? json([paid, stuck]) : json({});
  });
  return calls;
}

const renderView = (role = 'RestaurantAdmin') => render(
  <AuthProvider initialUser={{ userId: 'u', email: 'a@example.test', role, tenantId: 't', branchId: role === 'BranchManager' ? 'b-1' : null, securityVersion: 1 }}>
    <AdminConfigProvider><OnlinePaymentsView /></AdminConfigProvider>
  </AuthProvider>
);
const change = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Doğrula ve Kaydet' }));

describe('OnlinePaymentsView', () => {
  beforeEach(() => vi.restoreAllMocks());
  afterEach(cleanup);

  it('lists payments with commission and points out the ones to check', async () => {
    mockApi(() => undefined);
    renderView('BranchManager');
    expect(await screen.findByText(/platform komisyonu/)).toBeDefined();
    expect(screen.getByText('İncelenmeli')).toBeDefined();
    expect(screen.getByText(/kod UNAVAILABLE/)).toBeDefined();
    expect(screen.queryByRole('region', { name: 'iyzico hesabı' })).toBeNull();
  });

  it('never shows stored keys and keeps them when left empty', async () => {
    const calls = mockApi((c) => (c.method === 'PUT' ? json({ ...account, billingCity: 'Ankara' }) : undefined));
    renderView();
    expect(await screen.findByText(/ab12/)).toBeDefined();
    expect((screen.getByLabelText('Gizli anahtar') as HTMLInputElement).value).toBe('');
    expect(screen.getByText(/deneme ortamıdır/)).toBeDefined();
    change(/Şehir/, 'Ankara');
    save();
    expect(await screen.findByText(/doğrulandı ve kaydedildi/)).toBeDefined();
    const put = calls.find((c) => c.method === 'PUT')!;
    expect([put.body, put.ifMatch]).toEqual([{ apiKey: null, secretKey: null, billingAddress: 'Deneme Cad. No:1', billingCity: 'Ankara' }, '"v-1"']);
  });

  it('validates the form and explains provider answers', async () => {
    let answer: () => Response = () => json({ errorCode: 'PAYMENT_PROVIDER_REJECTED' }, 409);
    const calls = mockApi((c) => {
      if (c.method === 'PUT') return answer();
      return c.url.endsWith('/payments/account') ? json({ isAvailable: true, isLive: true, isConfigured: false }) : undefined;
    });
    renderView();
    await screen.findByRole('form', { name: 'iyzico hesabını kaydet' });
    expect(screen.queryByText(/deneme ortamıdır/)).toBeNull();
    const expectAlert = async (text: RegExp) => waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(text));
    save();
    await expectAlert(/birlikte yazın/);
    change('API anahtarı', 'synthetic-api');
    change('Gizli anahtar', 'synthetic-secret');
    save();
    await expectAlert(/adresini ve şehri/);
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    change(/İşletme adresi/, 'Deneme Cad. No:1');
    change(/Şehir/, 'İzmir');
    for (const [next, text] of [
      [answer, /kabul etmedi/], [() => json({ errorCode: 'PAYMENT_PROVIDER_UNCERTAIN' }, 409), /doğrulanamadı/], [() => json({}, 400), /Kaydedilemedi/],
    ] as [() => Response, RegExp][]) {
      answer = next;
      save();
      await expectAlert(text);
      await waitFor(() => expect((screen.getByRole('button', { name: 'Doğrula ve Kaydet' }) as HTMLButtonElement).disabled).toBe(false));
    }
    answer = () => json({}, 409);
    save();
    await expectAlert(/başka bir yönetici/);
  });

  it('explains missing setup, empty lists and load errors', async () => {
    let isBroken = false;
    mockApi((c) => {
      if (c.url.endsWith('/payments/account')) return isBroken ? json({}, 500) : json({ isAvailable: false, isLive: true, isConfigured: false });
      return c.url.endsWith('/online') ? (isBroken ? json({}, 500) : json([])) : undefined;
    });
    renderView();
    expect(await screen.findByText(/henüz kurulmamış/)).toBeDefined();
    expect(await screen.findByText('Henüz ödeme yok')).toBeDefined();
    isBroken = true;
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    expect(await screen.findByText('Ödemeler yüklenemedi.')).toBeDefined();
    cleanup();
    renderView();
    expect(await screen.findByText('Ödeme hesabı okunamadı.')).toBeDefined();
  });
});
