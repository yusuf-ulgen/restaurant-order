import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, Icon, Spinner } from '@restaurant-order/ui';
import { BillDto, BillPaymentDto, DiningSessionDto, ManualPaymentMethod, PAYMENT_METHOD_LABELS, UserPrincipalDto } from '@restaurant-order/contracts';
import { applyDiscount, billingErrorMessage, claimSession, closeSession, fetchBill, recordPayment, refundPayment } from './api';
import { ManagerActionForm } from './ManagerActionForm';
import { PaymentForm } from './PaymentForm';
import { formatMoney } from './money';
import { useIdempotentKey } from './useIdempotentKey';
import { PrintBillButton } from '../printing/PrintBillButton';

export interface SessionBillPanelProps {
  branchId: string;
  session: DiningSessionDto;
  staffUser: UserPrincipalDto | null;
  /** Değiştiğinde hesap sessizce yenilenir; yarım kalan ödeme formu korunur. */
  revision: unknown;
  onSessionChanged: () => Promise<void>;
  onClosed: () => Promise<void>;
}

const MANAGER_ROLES = ['BranchManager', 'RestaurantAdmin'];
const STATUS: Record<BillDto['status'], { label: string; variant: 'warning' | 'success' | 'neutral' }> = {
  Open: { label: 'Ödenmedi', variant: 'warning' },
  PartiallyPaid: { label: 'Kısmen ödendi', variant: 'warning' },
  Paid: { label: 'Ödendi', variant: 'success' },
  Voided: { label: 'Tahsilat yok', variant: 'neutral' },
};

const Line: React.FC<{ label: React.ReactNode; value: string; strong?: boolean }> = ({ label, value, strong }) => (
  <div className={strong ? 'ops-row ops-row--strong' : 'ops-row'}>
    <span>{label}</span>
    <span>{value}</span>
  </div>
);

/** WAIT-06: hesap dökümü, tahsilat, indirim, iade ve masayı kapatma. */
export const SessionBillPanel: React.FC<SessionBillPanelProps> = ({ branchId, session, staffUser, revision, onSessionChanged, onClosed }) => {
  const [bill, setBill] = useState<BillDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [openForm, setOpenForm] = useState<'discount' | BillPaymentDto | null>(null);
  const generation = useRef(0);
  const { keyFor, reset } = useIdempotentKey();
  const sessionId = session.id;
  const role = staffUser?.role ?? '';

  const load = useCallback(async (signal?: AbortSignal) => {
    const current = ++generation.current;
    try {
      const next = await fetchBill(branchId, sessionId, signal);
      if (current === generation.current) setBill(next);
    } catch (err) {
      if (!signal?.aborted && current === generation.current) setError(billingErrorMessage(err, 'Hesap yüklenemedi.'));
    }
  }, [branchId, sessionId]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, revision]);

  /** Para işlemini çalıştırır; hata hesabın değişmiş olmasından kaynaklanabileceği için güncel hesabı yükler. */
  const run = async (action: () => Promise<BillDto | void>, fallback: string): Promise<boolean> => {
    setIsBusy(true);
    setError(null);
    try {
      const next = await action();
      if (next) {
        generation.current++;
        setBill(next);
      }
      reset();
      return true;
    } catch (err) {
      setError(billingErrorMessage(err, fallback));
      await load();
      return false;
    } finally {
      setIsBusy(false);
    }
  };

  if (!bill) {
    return error ? (
      <div role="alert" className="ops-note ops-note--danger">
        <Icon name="alert" size={18} />
        <p className="ops-note__text">{error}</p>
        <Button variant="outline" size="sm" onClick={() => { setError(null); void load(); }}>Tekrar Dene</Button>
      </div>
    ) : (
      <div className="ops-loading" style={{ minHeight: '120px' }}><Spinner size="md" /></div>
    );
  }

  const money = (value: number) => formatMoney(value, bill.currency);
  const isManager = MANAGER_ROLES.includes(role);
  const isOwnTable = !!staffUser && bill.assignedWaiterId === staffUser.userId;
  const methods: ManualPaymentMethod[] =
    isManager || role === 'Cashier' ? ['Cash', 'ExternalPos'] : role === 'Waiter' && isOwnTable ? ['ExternalPos'] : [];
  const canClose = bill.balanceMinorUnits === 0 && bill.unservedItemCount === 0;
  const closeForm = () => setOpenForm(null);

  return (
    <section aria-label="Hesap" className="ops-bill">
      <div className="ops-section__head">
        <h3 className="ops-section__title">
          <Icon name="receipt" size={20} />
          Hesap
        </h3>
        <Badge variant={STATUS[bill.status].variant}>{STATUS[bill.status].label}</Badge>
      </div>
      <div className="ops-rows">
        {bill.lines.map((l) => (
          <Line
            key={l.orderItemId}
            label={`${l.quantity}× ${l.itemName}${l.variantName ? ` (${l.variantName})` : ''}${l.paidQuantity > 0 ? ` · ${l.paidQuantity} ödendi` : ''}`}
            value={money(l.payableMinorUnits)}
          />
        ))}
      </div>
      <div className="ops-rows" style={{ paddingTop: 'var(--ro-space-3)', borderTop: '1px solid var(--ro-color-border)' }}>
        {bill.discount && <Line label={`İndirim (${bill.discount.reason})`} value={`−${money(bill.discountMinorUnits)}`} />}
        <Line label="Vergisiz tutar" value={money(bill.netMinorUnits)} />
        {bill.taxBreakdown.filter((t) => t.taxMinorUnits > 0).map((t) => (
          <Line key={t.taxRateBasisPoints} label={`KDV %${t.taxRateBasisPoints / 100}`} value={money(t.taxMinorUnits)} />
        ))}
        {bill.serviceChargeMinorUnits > 0 && <Line label="Servis ücreti" value={money(bill.serviceChargeMinorUnits)} />}
        <Line label="Toplam" value={money(bill.totalMinorUnits)} strong />
        {bill.paidMinorUnits > 0 && <Line label="Ödenen" value={money(bill.paidMinorUnits)} />}
      </div>
      <div className="ops-bill__balance">
        <span>Kalan</span>
        <strong className="ro-figure">{money(bill.balanceMinorUnits)}</strong>
      </div>

      {bill.lines.length > 0 && <PrintBillButton branchId={branchId} sessionId={sessionId} />}

      {bill.payments.length > 0 && (
        <ul aria-label="Ödemeler" className="ops-payments">
          {bill.payments.map((p) => {
            const refunded = p.refundedAmountMinorUnits + p.refundedTipMinorUnits;
            const isRefundable = refunded < p.amountMinorUnits + p.tipMinorUnits;
            return (
              <li key={p.id}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  <strong>{PAYMENT_METHOD_LABELS[p.method]} {money(p.amountMinorUnits)}</strong>
                  {p.tipMinorUnits > 0 && ` + ${money(p.tipMinorUnits)} bahşiş`}
                  {(p.changeMinorUnits > 0 || p.reference || refunded > 0) && (
                    <span className="ops-muted" style={{ display: 'block' }}>
                      {[
                        p.changeMinorUnits > 0 ? `para üstü ${money(p.changeMinorUnits)}` : null,
                        p.reference ? `slip ${p.reference}` : null,
                        refunded > 0 ? `${money(refunded)} iade edildi` : null,
                      ].filter(Boolean).join(', ')}
                    </span>
                  )}
                </span>
                {isRefundable && (
                  <Button variant="outline" size="sm" disabled={isBusy} onClick={() => setOpenForm(p)} style={{ minHeight: '44px', flexShrink: 0 }}>İade</Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {error && (
        <div role="alert" className="ops-note ops-note--danger">
          <Icon name="alert" size={18} />
          <p className="ops-note__text">{error}</p>
        </div>
      )}

      {openForm === 'discount' ? (
        <ManagerActionForm
          action="discount" needsApproval={!isManager} branchId={branchId} currency={bill.currency} isBusy={isBusy} onCancel={closeForm}
          onSubmit={async (request) => {
            const saved = await run(() => applyDiscount(branchId, sessionId, request), 'İndirim uygulanamadı.');
            if (saved) closeForm();
            return saved;
          }}
        />
      ) : openForm ? (
        <ManagerActionForm
          key={openForm.id} action="refund" payment={openForm} needsApproval={!isManager} branchId={branchId} currency={bill.currency} isBusy={isBusy} onCancel={closeForm}
          onSubmit={async ({ supervisorUserId, supervisorPin, ...request }) => {
            const key = keyFor({ paymentId: openForm.id, ...request });
            const saved = await run(
              () => refundPayment(branchId, sessionId, openForm.id, { ...request, supervisorUserId, supervisorPin }, key), 'İade kaydedilemedi.');
            if (saved) closeForm();
            return saved;
          }}
        />
      ) : bill.balanceMinorUnits > 0 && (
        <>
          {methods.length > 0 ? (
            <PaymentForm
              bill={bill} methods={methods} isBusy={isBusy}
              onSubmit={(request) => run(() => recordPayment(branchId, sessionId, request, keyFor(request)), 'Ödeme kaydedilemedi.')}
            />
          ) : role === 'Waiter' && !bill.assignedWaiterId ? (
            <Button
              variant="primary" loading={isBusy} disabled={isBusy} style={{ minHeight: '48px' }}
              onClick={() => void run(async () => {
                await claimSession(branchId, sessionId);
                await Promise.all([load(), onSessionChanged()]);
              }, 'Masa üstlenilemedi; başka bir garson almış olabilir.')}
            >
              Kart ödemesi için masayı üstlen
            </Button>
          ) : (
            <p className="ops-muted" style={{ margin: 0 }}>Bu masanın ödemesini sorumlu garson, kasa veya yönetici alabilir.</p>
          )}
          {methods.length > 0 && (bill.discount ? (
            isManager && (
              <Button variant="outline" disabled={isBusy} style={{ minHeight: '44px' }} onClick={() => void run(() => applyDiscount(branchId, sessionId, { type: 'None' }), 'İndirim kaldırılamadı.')}>
                İndirimi Kaldır
              </Button>
            )
          ) : (
            <Button variant="outline" disabled={isBusy} onClick={() => setOpenForm('discount')} style={{ minHeight: '44px' }}>İndirim Uygula</Button>
          ))}
        </>
      )}

      {bill.balanceMinorUnits === 0 && (
        <>
          {bill.unservedItemCount > 0 && (
            <p role="status" className="ops-note ops-note--warning">{bill.unservedItemCount} ürün henüz servis edilmedi. Masa, teslim veya iptalden sonra kapatılabilir.</p>
          )}
          <Button
            variant="primary" loading={isBusy} disabled={isBusy || !canClose} style={{ minHeight: '48px' }}
            onClick={() => void run(async () => {
              await closeSession(branchId, sessionId, session.concurrencyToken);
              await onClosed();
            }, 'Masa kapatılamadı. Bilgiler yenilendi, tekrar deneyin.').then((ok) => (ok ? undefined : onSessionChanged()))}
          >
            Masayı Kapat
          </Button>
        </>
      )}
    </section>
  );
};
