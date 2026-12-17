import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { CustomerBillDto } from '@restaurant-order/contracts';
import { CustomerBillSheet } from '../components/service/CustomerBillSheet';

const bill: CustomerBillDto = {
  status: 'PartiallyPaid', currency: 'TRY', grossMinorUnits: 12000, discountMinorUnits: 1000, netMinorUnits: 10000, taxMinorUnits: 1000,
  serviceChargeMinorUnits: 0, totalMinorUnits: 11000, paidMinorUnits: 5000, balanceMinorUnits: 6000,
  lines: [{ itemName: 'Burger', variantName: 'Duble', quantity: 2, payableMinorUnits: 11000 }],
};
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const noOnlinePayment = { isEnabled: false, canPayNow: false, tipsEnabled: false, splitEnabled: false, availableMinorUnits: 0, pending: [] };
const answerBill = (body: unknown) => async (input: RequestInfo | URL) => respond(String(input).endsWith('/online-payments') ? noOnlinePayment : body);

describe('CustomerBillSheet', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the running bill and refreshes when the revision changes', async () => {
    const fetchMock = vi.spyOn(global, 'fetch').mockImplementation(answerBill(bill));
    const props = { isOpen: true, onClose: vi.fn(), onSessionExpired: vi.fn() };
    const view = render(<CustomerBillSheet {...props} revision={0} />);
    expect(await screen.findByText('2× Burger (Duble)')).toBeDefined();
    const text = screen.getByTestId('customer-bill').textContent ?? '';
    for (const part of ['İndirim', 'KDV', 'Ödenen', '60,00']) expect(text).toContain(part);
    expect(text).not.toContain('Servis ücreti');

    fetchMock.mockImplementation(answerBill({ ...bill, paidMinorUnits: 0, balanceMinorUnits: 11000 }));
    view.rerender(<CustomerBillSheet {...props} revision={1} />);
    await waitFor(() => expect(screen.getByTestId('customer-bill').textContent).not.toContain('Ödenen'));
  });

  it('does not load while closed and shows an empty bill', async () => {
    const fetchMock = vi.spyOn(global, 'fetch').mockImplementation(async () => respond({ ...bill, lines: [] }));
    const props = { onClose: vi.fn(), onSessionExpired: vi.fn(), revision: 0 };
    const view = render(<CustomerBillSheet {...props} isOpen={false} />);
    expect(fetchMock).not.toHaveBeenCalled();
    view.rerender(<CustomerBillSheet {...props} isOpen />);
    expect(await screen.findByText(/Henüz hesaba eklenen/)).toBeDefined();
  });

  it('offers a retry on network and server errors, and leaves when the session expired', async () => {
    const onSessionExpired = vi.fn();
    const fetchMock = vi.spyOn(global, 'fetch').mockRejectedValue(new TypeError('network'));
    render(<CustomerBillSheet isOpen onClose={vi.fn()} onSessionExpired={onSessionExpired} revision={0} />);
    expect((await screen.findByRole('alert')).textContent).toContain('Hesap bilgisi alınamadı');
    expect(onSessionExpired).not.toHaveBeenCalled();

    fetchMock.mockImplementation(async () => respond({}, 401));
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar Dene' }));
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalled());
  });
});
