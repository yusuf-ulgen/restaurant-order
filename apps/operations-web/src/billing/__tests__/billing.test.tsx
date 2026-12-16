import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { BillDto, DayClosingDto, DayReportDto } from '@restaurant-order/contracts';
import { findCall, installFetchMock, json, makeSession, RecordedCall, RouteHandler } from '../../floor/__tests__/floorTestHarness';
import { DayClosingDrawer } from '../DayClosingDrawer';
import { SessionBillPanel } from '../SessionBillPanel';
import { formatMoney, nextEqualShare, parseMoney, percentOf, toMoneyInput } from '../money';

const makeBill = (overrides: Partial<BillDto> = {}): BillDto => ({
  diningSessionId: 'sess-1', tableNumber: 'B-1', sessionStatus: 'BillRequested', assignedWaiterId: 'waiter-1', status: 'Open', currency: 'TRY',
  grossMinorUnits: 10001, discount: null, discountMinorUnits: 0, netMinorUnits: 9092, taxMinorUnits: 909, serviceChargeMinorUnits: 0,
  totalMinorUnits: 10001, paidMinorUnits: 0, balanceMinorUnits: 10001,
  taxBreakdown: [{ taxRateBasisPoints: 1000, netMinorUnits: 9092, taxMinorUnits: 909 }],
  lines: [
    { orderItemId: 'i-1', itemName: 'Burger', quantity: 2, paidQuantity: 0, payableMinorUnits: 8001, remainingUnitAmounts: [4000, 4001] },
    { orderItemId: 'i-2', itemName: 'Kola', variantName: 'Büyük', quantity: 1, paidQuantity: 0, payableMinorUnits: 2000, remainingUnitAmounts: [2000] },
  ],
  payments: [], unservedItemCount: 0, tipsEnabled: true, splitEnabled: true, ...overrides,
});
const payment = {
  id: 'p-1', method: 'Cash' as const, amountMinorUnits: 4000, tipMinorUnits: 500, tipDestination: 'Pool' as const, refundedAmountMinorUnits: 0,
  refundedTipMinorUnits: 0, cashTenderedMinorUnits: 5000, changeMinorUnits: 500, reference: null, createdAtUtc: '2026-12-16T18:00:00Z', items: [],
};
const error = (status: number, errorCode?: string) => json({ status, detail: 'english detail', errorCode }, status);

function renderPanel(role: string, bill: BillDto, handler: RouteHandler = () => undefined, userId = 'waiter-1') {
  const state = { bill };
  const calls = installFetchMock((call) => handler(call) ?? (call.method === 'GET' && call.url.endsWith('/bill') ? json(state.bill) : undefined));
  const onSessionChanged = vi.fn().mockResolvedValue(undefined);
  const onClosed = vi.fn().mockResolvedValue(undefined);
  const element = (revision: number) => (
    <SessionBillPanel
      branchId="branch-1" session={makeSession({ status: 'BillRequested' })} revision={revision} onSessionChanged={onSessionChanged} onClosed={onClosed}
      staffUser={{ userId, email: 'a@example.test', role, securityVersion: 1 }}
    />
  );
  const view = render(element(0));
  return { calls, state, onSessionChanged, onClosed, refresh: () => view.rerender(element(1)) };
}

const submit = () => fireEvent.click(screen.getByRole('button', { name: /tahsil edildi olarak kaydet/ }));
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const payments = (calls: RecordedCall[]) => calls.filter((c) => c.method === 'POST' && c.url.endsWith('/payments'));

beforeEach(() => vi.restoreAllMocks());
afterEach(cleanup);

describe('para yardımcıları', () => {
  it('Türkçe yazımları kuruşa çevirir ve belirsiz girdiyi reddeder', () => {
    expect(['12,5', '1.250,50', '12.50', '1.250', '0', ' 7 '].map(parseMoney)).toEqual([1250, 125050, 1250, 125000, 0, 700]);
    expect(['', 'abc', '-5', '1,234', '1.2.3', '1e5'].map(parseMoney)).toEqual([null, null, null, null, null, null]);
    expect(toMoneyInput(1205)).toBe('12,05');
    expect(formatMoney(1205)).toContain('12,05');
    expect(percentOf(333, 15)).toBe(50);
  });

  it('eşit bölüşmede paylar toplamı korur', () => {
    let balance = 10001;
    const shares = [3, 2, 1].map((people) => {
      const share = nextEqualShare(balance, people);
      balance -= share;
      return share;
    });
    expect(shares).toEqual([3333, 3334, 3334]);
    expect(balance).toBe(0);
  });
});

describe('WAIT-06 SessionBillPanel', () => {
  it('kasiyer nakit ödemeyi bahşiş ve para üstüyle kaydeder', async () => {
    const { calls } = renderPanel('Cashier', makeBill(), (c) =>
      c.method === 'POST' ? json(makeBill({ status: 'Paid', paidMinorUnits: 10001, balanceMinorUnits: 0, payments: [payment] })) : undefined);
    expect(await screen.findByText('KDV %10')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '%10' }));
    type(/Alınan nakit/, '100');
    submit();
    expect((await screen.findByRole('alert')).textContent).toContain('Alınan nakit en az');
    type(/Alınan nakit/, '120');
    expect(screen.getByText(/Para üstü/).textContent).toContain('9,99');
    fireEvent.change(screen.getByLabelText('Bahşişin gideceği yer'), { target: { value: 'Pool' } });
    submit();
    expect(await screen.findByRole('button', { name: 'Masayı Kapat' })).toBeTruthy();
    expect(payments(calls)[0]?.body).toEqual({
      method: 'Cash', amountMinorUnits: 10001, tipMinorUnits: 1000, tipDestination: 'Pool', cashTenderedMinorUnits: 12000, reference: null, items: [],
    });
    expect(payments(calls)[0]?.headers['idempotency-key']).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Ödemeler' }).textContent).toContain('para üstü');
  });

  it('bağlantı koparsa aynı anahtarla yeniden dener, başarıdan sonra yeni anahtar kullanır', async () => {
    let attempt = 0;
    const { calls } = renderPanel('Cashier', makeBill(), (c) => {
      if (c.method !== 'POST') return undefined;
      attempt++;
      if (attempt === 1) throw new TypeError('network');
      return json(makeBill({ balanceMinorUnits: 5001, paidMinorUnits: 5000, status: 'PartiallyPaid' }));
    });
    fireEvent.change(await screen.findByLabelText('Ödenecek kısım'), { target: { value: 'custom' } });
    type('Tutar', '10');
    submit();
    expect((await screen.findByRole('alert')).textContent).toContain('Sunucuya ulaşılamadı');
    await waitFor(() => expect((screen.getByRole('button', { name: /tahsil edildi/ }) as HTMLButtonElement).disabled).toBe(false));
    submit();
    await screen.findByText('Kısmen ödendi');
    type('Tutar', '10');
    submit();
    await waitFor(() => expect(payments(calls)).toHaveLength(3));
    const keys = payments(calls).map((c) => c.headers['idempotency-key']);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it('eşit ve ürüne göre böler; kalan borcu aşan tutarı göndermez', async () => {
    const { calls } = renderPanel('Cashier', makeBill(), (c) => (c.method === 'POST' ? json(makeBill({ balanceMinorUnits: 6668, paidMinorUnits: 3333 })) : undefined));
    const mode = await screen.findByLabelText('Ödenecek kısım');
    fireEvent.change(mode, { target: { value: 'custom' } });
    type('Tutar', '999');
    submit();
    expect((await screen.findByRole('alert')).textContent).toContain('en çok');
    type('Tutar', 'x');
    submit();
    expect(payments(calls)).toHaveLength(0);

    fireEvent.change(mode, { target: { value: 'equal' } });
    type(/kişi sayısı/, '3');
    submit();
    await waitFor(() => expect((payments(calls)[0]?.body as { amountMinorUnits: number }).amountMinorUnits).toBe(3333));
    await waitFor(() => expect((screen.getByLabelText(/kişi sayısı/) as HTMLInputElement).value).toBe('2'));

    fireEvent.change(mode, { target: { value: 'items' } });
    fireEvent.click(screen.getByRole('button', { name: 'Burger artır' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kola artır' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kola azalt' }));
    submit();
    await waitFor(() => expect(payments(calls)[1]?.body).toMatchObject({ amountMinorUnits: 4000, items: [{ orderItemId: 'i-1', quantity: 1 }] }));
  });

  it('garson yalnızca kendi masasında kart ödemesi alır', async () => {
    const { calls } = renderPanel('Waiter', makeBill(), (c) => (c.method === 'POST' ? json(makeBill()) : undefined));
    expect(await screen.findByRole('button', { name: 'Kart (POS cihazı)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Nakit' })).toBeNull();
    type(/Slip/, ' 42 ');
    type('Özel bahşiş', '5');
    submit();
    await waitFor(() => expect(payments(calls)[0]?.body).toMatchObject({ method: 'ExternalPos', reference: '42', tipMinorUnits: 500, tipDestination: 'Waiter' }));
    cleanup();

    renderPanel('Waiter', makeBill(), undefined, 'baska-garson');
    expect(await screen.findByText(/sorumlu garson, kasa veya yönetici/)).toBeTruthy();
  });

  it('garson sahipsiz masayı üstlenir', async () => {
    const { calls, state, onSessionChanged } = renderPanel('Waiter', makeBill({ assignedWaiterId: null }), (c) => {
      if (!c.url.endsWith('/claim')) return undefined;
      state.bill = makeBill();
      return json(makeSession());
    });
    fireEvent.click(await screen.findByRole('button', { name: /masayı üstlen/ }));
    expect(await screen.findByRole('button', { name: 'Kart (POS cihazı)' })).toBeTruthy();
    expect(findCall(calls, 'POST', '/claim')).toBeTruthy();
    expect(onSessionChanged).toHaveBeenCalled();
  });

  it('çakışmada Türkçe açıklama gösterir ve hesabı yeniler; canlı yenileme formu silmez', async () => {
    const { state, refresh } = renderPanel('Cashier', makeBill({ tipsEnabled: false, assignedWaiterId: null }), (c) =>
      c.method === 'POST' ? error(409, 'BILL_BALANCE_EXCEEDED') : undefined);
    expect(await screen.findByText('Ödenmedi')).toBeTruthy();
    expect(screen.queryByText('Bahşiş')).toBeNull();
    type(/Alınan nakit/, '150');
    state.bill = makeBill({ balanceMinorUnits: 5000, paidMinorUnits: 5001, status: 'PartiallyPaid', tipsEnabled: false });
    submit();
    expect((await screen.findByRole('alert')).textContent).toContain('kalan borcu aşıyor');
    expect(screen.getByText('Kısmen ödendi')).toBeTruthy();
    refresh();
    expect((screen.getByLabelText(/Alınan nakit/) as HTMLInputElement).value).toBe('150');
  });

  it('indirim kasiyerden yönetici onayı ister ve hatada PIN alanını temizler', async () => {
    let allow = false;
    const { calls } = renderPanel('Cashier', makeBill(), (c) => {
      if (c.url.endsWith('/supervisors')) return json([{ userId: 'mgr-1', displayName: 'Zeynep' }]);
      if (!c.url.endsWith('/discount')) return undefined;
      return allow ? json(makeBill({ discount: { type: 'Percent', value: 1250, reason: 'İkram' }, discountMinorUnits: 1250 })) : error(403);
    });
    fireEvent.click(await screen.findByRole('button', { name: 'İndirim Uygula' }));
    const form = screen.getByRole('form', { name: 'İndirim' });
    const apply = () => fireEvent.click(within(form).getByRole('button', { name: 'İndirimi Uygula' }));
    apply();
    expect(within(form).getByRole('alert').textContent).toContain('Gerekçe');
    type('Gerekçe', 'İkram');
    apply();
    expect(within(form).getByRole('alert').textContent).toContain('PIN');
    await screen.findByRole('option', { name: 'Zeynep' });
    type('Onay verecek müdür', 'mgr-1');
    type("Yönetici PIN'i", '12a34');
    apply();
    expect(within(form).getByRole('alert').textContent).toContain('geçersiz');
    type('Yüzde', '12,5');
    apply();
    expect(await screen.findByText(/yönetici onayı geçersiz/)).toBeTruthy();
    expect((screen.getByLabelText("Yönetici PIN'i") as HTMLInputElement).value).toBe('');

    allow = true;
    type("Yönetici PIN'i", '1234');
    await waitFor(() => expect((within(form).getByRole('button', { name: 'İndirimi Uygula' }) as HTMLButtonElement).disabled).toBe(false));
    apply();
    expect(await screen.findByText('İndirim (İkram)')).toBeTruthy();
    expect(calls.filter((c) => c.url.endsWith('/discount')).at(-1)?.body).toEqual({
      type: 'Percent', value: 1250, reason: 'İkram', supervisorUserId: 'mgr-1', supervisorPin: '1234',
    });
    expect(screen.queryByRole('button', { name: 'İndirimi Kaldır' })).toBeNull();
  });

  it('müdür doğrudan iade eder ve indirimi kaldırır', async () => {
    const { calls } = renderPanel(
      'BranchManager',
      makeBill({ payments: [payment], paidMinorUnits: 4000, balanceMinorUnits: 6001, discount: { type: 'Amount', value: 100, reason: 'Gecikme' }, discountMinorUnits: 100 }),
      (c) => (c.method === 'POST' ? json(makeBill({ payments: [{ ...payment, refundedAmountMinorUnits: 4000, refundedTipMinorUnits: 500 }] })) : undefined)
    );
    fireEvent.click(await screen.findByRole('button', { name: 'İade' }));
    const form = screen.getByRole('form', { name: 'İade' });
    expect(screen.queryByLabelText("Yönetici PIN'i")).toBeNull();
    type('Gerekçe', 'Yanlış masa');
    type('İade tutarı', '41');
    fireEvent.click(within(form).getByRole('button', { name: 'İadeyi Kaydet' }));
    expect(within(form).getByRole('alert').textContent).toContain('En çok');
    type('İade tutarı', '40');
    fireEvent.click(within(form).getByRole('button', { name: 'İadeyi Kaydet' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'İade' })).toBeNull());
    expect(findCall(calls, 'POST', '/payments/p-1/refunds')?.body).toEqual({ amountMinorUnits: 4000, tipMinorUnits: 500, reason: 'Yanlış masa' });
    expect(screen.queryByRole('button', { name: 'İade' })).toBeNull();
  });

  it('müdür uygulanmış indirimi kaldırır, formdan vazgeçebilir', async () => {
    const { calls } = renderPanel('BranchManager', makeBill({ discount: { type: 'Amount', value: 100, reason: 'Gecikme' }, discountMinorUnits: 100 }),
      (c) => (c.method === 'POST' ? json(makeBill()) : undefined));
    fireEvent.click(await screen.findByRole('button', { name: 'İndirimi Kaldır' }));
    fireEvent.click(await screen.findByRole('button', { name: 'İndirim Uygula' }));
    expect(findCall(calls, 'POST', '/discount')?.body).toEqual({ type: 'None' });
    fireEvent.change(screen.getByLabelText('İndirim türü'), { target: { value: 'Amount' } });
    expect(screen.getByLabelText('İndirim tutarı')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(screen.queryByRole('form', { name: 'İndirim' })).toBeNull();
  });

  it('servis edilmemiş ürün varken kapatmaz; koşullar sağlanınca masayı kapatır', async () => {
    const paid = { status: 'Paid' as const, paidMinorUnits: 10001, balanceMinorUnits: 0 };
    renderPanel('Cashier', makeBill({ ...paid, unservedItemCount: 2 }));
    expect(await screen.findByText(/2 ürün henüz servis edilmedi/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Masayı Kapat' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();

    let fail = true;
    const { calls, onClosed, onSessionChanged } = renderPanel('Cashier', makeBill(paid), (c) => {
      if (!c.url.endsWith('/close')) return undefined;
      return fail ? error(409, 'SESSION_HAS_UNSERVED_ITEMS') : json(makeSession({ status: 'Closed' }));
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Masayı Kapat' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Servis edilmemiş');
    await waitFor(() => expect(onSessionChanged).toHaveBeenCalled());
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Masayı Kapat' }));
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
    expect(findCall(calls, 'POST', '/close')?.headers['if-match']).toBe('"sess-token-1"');
  });

  it('hesap yüklenemezse yeniden denenebilir', async () => {
    let ok = false;
    renderPanel('Cashier', makeBill(), (c) => (c.url.endsWith('/bill') && !ok ? error(500) : undefined));
    expect((await screen.findByRole('alert')).textContent).toContain('Hesap yüklenemedi');
    ok = true;
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar Dene' }));
    expect(await screen.findByText('Ödenmedi')).toBeTruthy();
  });
});

describe('gün sonu', () => {
  const method = (name: 'Cash' | 'ExternalPos', count: number, collected: number, tips: number) => ({
    method: name, paymentCount: count, collectedMinorUnits: collected, tipsMinorUnits: tips, refundedMinorUnits: 0, refundedTipsMinorUnits: 0, netMinorUnits: collected + tips,
  });
  const report: DayReportDto = {
    currency: 'TRY', closedBillCount: 3, voidedBillCount: 1, grossSalesMinorUnits: 10000, discountsMinorUnits: 0, netSalesMinorUnits: 9000, taxMinorUnits: 1000,
    serviceChargeMinorUnits: 0, totalSalesMinorUnits: 10000, taxBreakdown: [{ taxRateBasisPoints: 1000, netMinorUnits: 9000, taxMinorUnits: 1000 }],
    payments: [method('Cash', 2, 6000, 300), method('ExternalPos', 1, 4000, 200)], waiterTips: [{ staffUserId: 'u-1', tipsMinorUnits: 200 }],
    tipPoolMinorUnits: 300, tipPoolShares: [], cash: null,
  };
  const closing: DayClosingDto = {
    id: 'z-1', sequenceNumber: 7, periodStartUtc: null, closedAtUtc: '2026-12-15T22:00:00Z', closedByUserId: 'm-1',
    report: {
      ...report, tipPoolShares: [{ staffUserId: 'bilinmeyen-kisi', minutesWorked: 480, amountMinorUnits: 300 }],
      cash: { openingFloatMinorUnits: 0, expectedMinorUnits: 6300, countedMinorUnits: 6200, differenceMinorUnits: -100 },
    },
  };

  function renderDay(preview: DayReportDto, handler: RouteHandler = () => undefined) {
    const calls = installFetchMock((c) => {
      const custom = handler(c);
      if (custom) return custom;
      if (c.url.endsWith('/preview')) return json({ periodStartUtc: '2026-12-15T22:00:00Z', openSessionCount: 2, report: preview });
      if (c.url.includes('/day-closings')) return json([closing]);
      return json([{ userId: 'u-1', email: 'garson@example.test', role: 'Waiter' }, { userId: 'u-2', email: 'bar@example.test', role: 'Bar' }]);
    });
    render(<DayClosingDrawer isOpen onClose={vi.fn()} branchId="branch-1" />);
    return calls;
  }

  it('raporu gösterir, girdileri doğrular ve onaydan sonra günü kapatır', async () => {
    const calls = renderDay(report, (c) => (c.method === 'POST' ? json(closing) : undefined));
    expect(await screen.findByText(/2 masa hâlâ açık/)).toBeTruthy();
    expect(screen.getAllByText('Garson bahşişi · garson@example.test').length).toBeGreaterThan(0);
    expect(screen.getByText(/Z-7/)).toBeTruthy();
    expect(screen.getByText(/Havuz payı · Personel bilinmey/)).toBeTruthy();

    const review = () => fireEvent.click(screen.getByRole('button', { name: 'Kontrol Et ve Kapat' }));
    review();
    expect(screen.getByRole('alert').textContent).toContain('geçerli tutar');
    type('Sayılan nakit', '1.063,00');
    type('Güne başlarken kasadaki nakit', '1000');
    type('garson@example.test', '25');
    review();
    expect(screen.getByRole('alert').textContent).toContain('24 saat');
    type('garson@example.test', '7,5');
    review();
    fireEvent.click(screen.getByRole('button', { name: 'Geri Dön' }));
    review();
    fireEvent.click(screen.getByRole('button', { name: 'Günü Kapat' }));
    await waitFor(() => expect((screen.getByLabelText('Sayılan nakit') as HTMLInputElement).value).toBe(''));
    const call = findCall(calls, 'POST', '/day-closings');
    expect(call?.body).toEqual({ openingFloatMinorUnits: 100000, countedCashMinorUnits: 106300, tipPoolWork: [{ staffUserId: 'u-1', minutesWorked: 450 }] });
    expect(call?.headers['idempotency-key']).toBeTruthy();
  });

  it('kapanış hatasını ve boş dönemi bildirir', async () => {
    renderDay({ ...report, tipPoolMinorUnits: 0 }, (c) => (c.method === 'POST' ? error(409, 'DAY_HAS_NO_ACTIVITY') : undefined));
    expect(await screen.findByLabelText('Sayılan nakit')).toBeTruthy();
    type('Sayılan nakit', '0');
    fireEvent.click(screen.getByRole('button', { name: 'Kontrol Et ve Kapat' }));
    fireEvent.click(screen.getByRole('button', { name: 'Günü Kapat' }));
    expect((await screen.findByRole('alert')).textContent).toContain('raporlanacak işlem yok');
    cleanup();

    renderDay({ ...report, closedBillCount: 0, payments: [method('Cash', 0, 0, 0)] });
    expect(await screen.findByText('Raporlanacak işlem yok.')).toBeTruthy();
    cleanup();

    renderDay(report, (c) => (c.url.endsWith('/preview') ? error(500) : undefined));
    expect((await screen.findByRole('alert')).textContent).toContain('Gün sonu bilgileri alınamadı');
  });
});
