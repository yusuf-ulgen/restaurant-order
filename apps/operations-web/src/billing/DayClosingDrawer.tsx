import React, { useCallback, useEffect, useState } from 'react';
import { Button, Drawer, FormField, Icon, Input, Spinner } from '@restaurant-order/ui';
import { CloseDayRequest, DayClosingDto, DayClosingPreviewDto, DayReportDto, PAYMENT_METHOD_LABELS } from '@restaurant-order/contracts';
import { billingErrorMessage, closeDay, fetchBranchStaff, fetchDayClosings, fetchDayPreview, StaffMember } from './api';
import { formatMoney, parseMoney } from './money';
import { useIdempotentKey } from './useIdempotentKey';

export interface DayClosingDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  branchId: string;
}

/** Raporda kalın gösterilen satırlar: gözün ilk arayacağı toplamlar. */
const EMPHASIS = new Set(['Toplam satış', 'Kasa farkı']);

const dateTime = (iso: string) => new Date(iso).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

const ReportTable: React.FC<{ report: DayReportDto; staffName: (id: string) => string }> = ({ report, staffName }) => {
  const money = (value: number) => formatMoney(value, report.currency);
  const rows: [string, string][] = [
    ['Kapanan hesap', `${report.closedBillCount}${report.voidedBillCount > 0 ? ` (${report.voidedBillCount} tahsilatsız)` : ''}`],
    ['İndirimler', money(report.discountsMinorUnits)],
    ['Vergisiz satış', money(report.netSalesMinorUnits)],
    ...report.taxBreakdown.filter((t) => t.taxMinorUnits > 0).map((t): [string, string] => [`KDV %${t.taxRateBasisPoints / 100}`, money(t.taxMinorUnits)]),
    ['Servis ücreti', money(report.serviceChargeMinorUnits)],
    ['Toplam satış', money(report.totalSalesMinorUnits)],
    ...report.payments.flatMap((p): [string, string][] => {
      const name = PAYMENT_METHOD_LABELS[p.method];
      return [
        [`${name} tahsilat (${p.paymentCount})`, money(p.collectedMinorUnits)],
        [`${name} bahşiş`, money(p.tipsMinorUnits)],
        [`${name} iade`, money(p.refundedMinorUnits + p.refundedTipsMinorUnits)],
      ];
    }),
    ...report.waiterTips.map((t): [string, string] => [`Garson bahşişi · ${staffName(t.staffUserId)}`, money(t.tipsMinorUnits)]),
    ['Ortak bahşiş havuzu', money(report.tipPoolMinorUnits)],
    ...report.tipPoolShares.map((s): [string, string] => [`Havuz payı · ${staffName(s.staffUserId)} (${s.minutesWorked} dk)`, money(s.amountMinorUnits)]),
    ...(report.cash
      ? ([
          ['Kasada beklenen', money(report.cash.expectedMinorUnits)],
          ['Sayılan', money(report.cash.countedMinorUnits)],
          ['Kasa farkı', money(report.cash.differenceMinorUnits)],
        ] as [string, string][])
      : []),
  ];
  return (
    <table className="ops-report">
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label} data-emphasis={EMPHASIS.has(label)}>
            <th scope="row">{label}</th>
            <td>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

/** Gün sonu: raporlanmamış işlemlerin önizlemesi, kasa sayımı, bahşiş havuzu ve geçmiş kapanışlar. */
export const DayClosingDrawer: React.FC<DayClosingDrawerProps> = ({ isOpen, onClose, branchId }) => {
  const [preview, setPreview] = useState<DayClosingPreviewDto | null>(null);
  const [closings, setClosings] = useState<DayClosingDto[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [openingFloat, setOpeningFloat] = useState('');
  const [counted, setCounted] = useState('');
  const [hours, setHours] = useState<Record<string, string>>({});
  const [isConfirming, setIsConfirming] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { keyFor, reset } = useIdempotentKey();

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const [nextPreview, nextClosings, nextStaff] = await Promise.all([
        fetchDayPreview(branchId, signal),
        fetchDayClosings(branchId, signal),
        fetchBranchStaff(branchId, signal),
      ]);
      if (signal?.aborted) return;
      setPreview(nextPreview);
      setClosings(nextClosings);
      setStaff(nextStaff);
    } catch (err) {
      if (!signal?.aborted) setError(billingErrorMessage(err, 'Gün sonu bilgileri alınamadı.'));
    }
  }, [branchId]);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setIsConfirming(false);
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [isOpen, load]);

  const staffName = (id: string) => {
    const member = staff.find((s) => s.userId === id);
    return member?.displayName || member?.email || `Personel ${id.slice(0, 8)}`;
  };
  const report = preview?.report;
  const pool = report?.tipPoolMinorUnits ?? 0;
  const hasActivity = !!report && (report.closedBillCount > 0 || report.payments.some((p) => p.paymentCount > 0 || p.refundedMinorUnits + p.refundedTipsMinorUnits > 0));

  const buildRequest = (): CloseDayRequest | string => {
    const opening = parseMoney(openingFloat || '0');
    const cash = parseMoney(counted);
    if (opening === null || cash === null) return 'Açılış kasası ve sayılan nakdi geçerli tutar olarak girin.';
    const tipPoolWork: { staffUserId: string; minutesWorked: number }[] = [];
    for (const [staffUserId, text] of pool > 0 ? Object.entries(hours) : []) {
      if (!text.trim()) continue;
      const value = Number(text.replace(',', '.'));
      if (!Number.isFinite(value) || value <= 0 || value > 24) return 'Çalışma süresi 0 ile 24 saat arasında olmalıdır.';
      tipPoolWork.push({ staffUserId, minutesWorked: Math.max(1, Math.round(value * 60)) });
    }
    return { openingFloatMinorUnits: opening, countedCashMinorUnits: cash, tipPoolWork };
  };

  const handleReview = () => {
    const request = buildRequest();
    setError(typeof request === 'string' ? request : null);
    setIsConfirming(typeof request !== 'string');
  };

  const handleClose = async () => {
    const request = buildRequest();
    if (typeof request === 'string') return;
    setIsBusy(true);
    setError(null);
    try {
      await closeDay(branchId, request, keyFor(request));
      reset();
      setOpeningFloat('');
      setCounted('');
      setHours({});
    } catch (err) {
      setError(billingErrorMessage(err, 'Gün kapatılamadı. Bilgileri kontrol edip yeniden deneyin.'));
    }
    setIsConfirming(false);
    await load();
    setIsBusy(false);
  };

  return (
    <Drawer isOpen={isOpen} onClose={onClose} title="Gün Sonu" size="lg" className="ops-drawer">
      <div className="ops-stack">
        {error && (
          <div role="alert" className="ops-note ops-note--danger">
            <Icon name="alert" size={18} />
            <p className="ops-note__text">{error}</p>
          </div>
        )}
        {!preview && !error && <div className="ops-loading" style={{ minHeight: '160px' }}><Spinner size="md" /></div>}
        {preview && report && (
          <section aria-label="Kapanmamış dönem" className="ops-section">
            <h3 className="ops-section__title">{preview.periodStartUtc ? `${dateTime(preview.periodStartUtc)} sonrasındaki işlemler` : 'Kapanmamış işlemler'}</h3>
            <div className="ops-bill__balance">
              <span>Toplam satış</span>
              <strong className="ro-figure">{formatMoney(report.totalSalesMinorUnits, report.currency)}</strong>
            </div>
            {preview.openSessionCount > 0 && (
              <p role="status" className="ops-note ops-note--warning">
                {preview.openSessionCount} masa hâlâ açık. Bu masaların satışı, kapandıktan sonraki rapora girer.
              </p>
            )}
            <ReportTable report={report} staffName={staffName} />
            {hasActivity ? (
              <>
                <FormField id="day-opening" label="Güne başlarken kasadaki nakit">
                  <Input inputMode="decimal" placeholder="0,00" value={openingFloat} disabled={isConfirming} onChange={(e) => setOpeningFloat(e.target.value)} />
                </FormField>
                <FormField id="day-counted" label="Sayılan nakit">
                  <Input inputMode="decimal" placeholder="0,00" value={counted} disabled={isConfirming} onChange={(e) => setCounted(e.target.value)} />
                </FormField>
                {pool > 0 && (
                  <fieldset className="ops-fieldset">
                    <legend>Bahşiş havuzu: çalışılan saat</legend>
                    <p className="ops-muted" style={{ margin: 0 }}>Boş bırakılanlar pay almaz. Hiç saat girilmezse havuz dağıtılmadan raporlanır.</p>
                    {staff.map((s) => (
                      <FormField key={s.userId} id={`hours-${s.userId}`} label={s.displayName || s.email}>
                        <Input inputMode="decimal" placeholder="Saat" value={hours[s.userId] ?? ''} disabled={isConfirming} onChange={(e) => setHours((h) => ({ ...h, [s.userId]: e.target.value }))} />
                      </FormField>
                    ))}
                  </fieldset>
                )}
                {isConfirming ? (
                  <div className="ops-approval">
                    <p className="ops-message" style={{ display: 'flex', gap: 'var(--ro-space-2)', color: 'var(--ro-color-warning-text)' }}>
                      <Icon name="alert" size={18} />
                      Kapanan gün sonradan değiştirilemez. Devam edilsin mi?
                    </p>
                    <div className="ops-actions">
                      <Button variant="outline" disabled={isBusy} onClick={() => setIsConfirming(false)} style={{ minHeight: '48px' }}>Geri Dön</Button>
                      <Button variant="danger" loading={isBusy} disabled={isBusy} onClick={() => void handleClose()} style={{ minHeight: '48px', flex: 1 }}>Günü Kapat</Button>
                    </div>
                  </div>
                ) : (
                  <Button variant="primary" size="lg" onClick={handleReview} style={{ minHeight: '52px' }}>Kontrol Et ve Kapat</Button>
                )}
              </>
            ) : (
              <p className="ops-empty-line">Raporlanacak işlem yok.</p>
            )}
          </section>
        )}
        {closings.length > 0 && (
          <section aria-label="Geçmiş kapanışlar" className="ops-section ops-z-list">
            <h3 className="ops-section__title">Geçmiş kapanışlar</h3>
            {closings.map((c) => (
              <details key={c.id}>
                <summary>
                  <span className="ro-figure">Z-{c.sequenceNumber}</span>
                  <span className="ops-muted">{dateTime(c.closedAtUtc)}</span>
                  <span className="ops-z-list__total">{formatMoney(c.report.totalSalesMinorUnits, c.report.currency)}</span>
                </summary>
                <ReportTable report={c.report} staffName={staffName} />
              </details>
            ))}
          </section>
        )}
      </div>
    </Drawer>
  );
};
