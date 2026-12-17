import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { OnlinePaymentDto, OnlinePaymentOptionsDto, OnlinePaymentStatus } from '@restaurant-order/contracts';
import { onlinePaymentMessage, OnlinePaymentError, paymentNavigation, takeReturnedPaymentId } from '../api/onlinePaymentApi';
import { OnlinePaymentSection } from '../components/service/OnlinePaymentSection';
import { parseAmount } from '../components/service/PayOnlineForm';

const ID = '11111111-2222-3333-4444-555555555555';
const PAGE = 'https://sandbox-cpp.iyzipay.com/?token=t';
const payment = (status: OnlinePaymentStatus, id = ID): OnlinePaymentDto => ({ id, status, amountMinorUnits: 5000, tipMinorUnits: 500, currency: 'TRY', pageUrl: status === 'Pending' ? PAGE : null, expiresAtUtc: '2026-12-17T10:00:00Z' });
const options: OnlinePaymentOptionsDto = { isEnabled: true, canPayNow: true, tipsEnabled: true, splitEnabled: true, availableMinorUnits: 12_050, pending: [] };

interface Call { method: string; path: string; body: unknown; key: string | null }

function mockApi(respond: (call: Call) => { status?: number; body: unknown } | undefined): Call[] {
  const calls: Call[] = [];
  vi.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    const call = {
      method: init?.method ?? 'GET', path: String(input).replace('/api/v1/customer/bill/online-payments', ''),
      body: init?.body ? JSON.parse(String(init.body)) : undefined, key: new Headers(init?.headers).get('Idempotency-Key'),
    };
    calls.push(call);
    const { status = 200, body } = respond(call) ?? { body: options };
    return new Response(JSON.stringify(body), { status });
  });
  return calls;
}

const renderSection = (returnedPaymentId: string | null = null) => {
  const onChanged = vi.fn();
  render(<OnlinePaymentSection currency="TRY" revision={0} returnedPaymentId={returnedPaymentId} onChanged={onChanged} />);
  return onChanged;
};
const fill = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fillPayer = () => {
  fill(/^Ad/, 'Ayşe');
  fill(/^Soyad/, 'Yılmaz');
  fill(/E-posta/, 'ayse@example.test');
  fill(/Telefon/, '0532 000 00 00');
};

describe('online payment', () => {
  beforeEach(() => vi.restoreAllMocks());
  afterEach(cleanup);

  it('sends the chosen amount, tip and payer, then opens the provider page', async () => {
    const open = vi.spyOn(paymentNavigation, 'open').mockImplementation(() => undefined);
    const calls = mockApi((c) => (c.method === 'POST' ? { body: payment('Pending') } : undefined));
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: '%10' }));
    fill('Ödemek istediğiniz tutar', '50');
    fillPayer();
    fireEvent.click(screen.getByRole('button', { name: /55,00.*Öde/ }));
    await waitFor(() => expect(open).toHaveBeenCalledWith(PAGE));
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.body).toEqual({ amountMinorUnits: 5000, tipMinorUnits: 500, payer: { name: 'Ayşe', surname: 'Yılmaz', email: 'ayse@example.test', phone: '0532 000 00 00' } });
    expect(post.key).toBeTruthy();
  });

  it('validates before sending and explains a rejected start', async () => {
    let failure: { status: number; body: unknown } = { status: 409, body: { errorCode: 'ONLINE_PAYMENT_IN_PROGRESS' } };
    const calls = mockApi((c) => (c.method === 'POST' ? failure : undefined));
    renderSection();
    const submit = await screen.findByRole('button', { name: /Öde$/ });
    const expectError = async (text: RegExp) => expect((await screen.findByRole('alert')).textContent).toMatch(text);
    fill('Ödemek istediğiniz tutar', '500');
    fireEvent.click(submit);
    await expectError(/arasında bir tutar/);
    fill('Ödemek istediğiniz tutar', '120,50');
    fireEvent.click(submit);
    await expectError(/Adınızı ve soyadınızı/);
    fill(/^Ad/, 'Ayşe');
    fill(/^Soyad/, 'Yılmaz');
    fireEvent.click(submit);
    await expectError(/Geçerli bir e-posta/);
    fill(/E-posta/, 'ayse@example.test');
    fireEvent.click(submit);
    await expectError(/Telefon numaranızı/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    fill(/Telefon/, '05320000000');
    fireEvent.click(submit);
    await expectError(/başka bir telefondan ödeme sürüyor/);
    failure = { status: 200, body: { ...payment('Pending'), pageUrl: null } };
    await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(submit);
    await expectError(/Ödeme sayfası açılamadı/);
    const keys = calls.filter((c) => c.method === 'POST').map((c) => c.key);
    expect(new Set(keys).size).toBe(2);
  });

  it('hides amount and tips when the restaurant does not allow them', async () => {
    mockApi(() => ({ body: { ...options, tipsEnabled: false, splitEnabled: false } }));
    renderSection();
    expect(await screen.findByRole('button', { name: /120,50.*Öde/ })).toBeDefined();
    expect(screen.queryByLabelText('Ödemek istediğiniz tutar')).toBeNull();
    expect(screen.queryByText('Bahşiş')).toBeNull();
  });

  it('continues or releases an unfinished payment', async () => {
    const open = vi.spyOn(paymentNavigation, 'open').mockImplementation(() => undefined);
    let result: OnlinePaymentStatus = 'Abandoned';
    const calls = mockApi((c) => (c.method === 'POST' ? { body: payment(result) } : { body: { ...options, canPayNow: false, availableMinorUnits: 0, pending: [payment('Pending')] } }));
    const onChanged = renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Ödemeye Devam Et' }));
    expect(open).toHaveBeenCalledWith(PAGE);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(calls.some((c) => c.path === `/${ID}/abandon`)).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
    result = 'Succeeded';
    await waitFor(() => expect((screen.getByRole('button', { name: 'Vazgeç' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Ödemeniz alındı');
  });

  it('follows the returned payment until it is settled', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let step = 0;
      mockApi((c) => {
        if (c.path !== `/${ID}`) return { body: { ...options, canPayNow: false, availableMinorUnits: 0 } };
        step += 1;
        if (step === 1) return { status: 500, body: {} };
        return { body: payment(step === 2 ? 'Pending' : 'Succeeded') };
      });
      const onChanged = renderSection(ID);
      expect((await screen.findByRole('alert')).textContent).toContain('Sonucu görmeden tekrar ödemeyin');
      await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
      expect((await screen.findByTestId('payment-result')).textContent).toContain('sonucu bekleniyor');
      expect(onChanged).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
      await waitFor(() => expect(screen.getByTestId('payment-result').textContent).toContain('Ödemeniz alındı'));
      expect(onChanged).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('explains that the bill must be requested, and stays silent when the feature is off or unreachable', async () => {
    mockApi(() => ({ body: { ...options, canPayNow: false } }));
    renderSection();
    expect(await screen.findByText(/Hesabınızı istedikten sonra/)).toBeDefined();
    cleanup();
    mockApi(() => ({ status: 503, body: {} }));
    renderSection();
    expect(await screen.findByText(/görevli personele nakit/)).toBeDefined();
    expect(screen.queryByRole('form', { name: 'Kartla öde' })).toBeNull();
  });

  it('reads the returned payment once and cleans the address', () => {
    window.history.replaceState(null, '', `/?payment=${ID}&x=1`);
    expect(takeReturnedPaymentId()).toBe(ID);
    expect(window.location.search).toBe('?x=1');
    expect(takeReturnedPaymentId()).toBeNull();
    window.history.replaceState(null, '', '/?payment=kotu');
    expect(takeReturnedPaymentId()).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('maps errors and amounts', () => {
    expect(onlinePaymentMessage(new Error('x'))).toContain('Bağlantı');
    expect(onlinePaymentMessage(new OnlinePaymentError(400))).toContain('Bilgilerinizi');
    expect(onlinePaymentMessage(new OnlinePaymentError(500))).toContain('başlatılamadı');
    expect(['120', '120,5', '1.05', '1.200,00', ''].map(parseAmount)).toEqual([12_000, 12_050, 105, null, null]);
  });
});
