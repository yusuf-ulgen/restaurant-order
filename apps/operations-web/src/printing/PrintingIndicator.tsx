import React, { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Drawer, Icon } from '@restaurant-order/ui';
import { PrintingStatusDto, PrintJobDto } from '@restaurant-order/contracts';
import { useIdempotentKey } from '../billing/useIdempotentKey';
import { fetchPrintingStatus, fetchProblemJobs, jobErrorText, printRequestError, reprintJob, resolveJob } from './api';

export interface PrintingIndicatorProps {
  branchId: string;
  /** Yeni bir yazdırma sorunu bildirildiğinde değişir. */
  revision?: string;
}

const POLL_MS = 60_000;

/** Yazdırma durumu düğmesi ve sorunlu fişler çekmecesi. Yazıcı tanımlı olmayan şubede görünmez. */
export const PrintingIndicator: React.FC<PrintingIndicatorProps> = ({ branchId, revision }) => {
  const [status, setStatus] = useState<PrintingStatusDto | null>(null);
  const [jobs, setJobs] = useState<PrintJobDto[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { keyFor, reset } = useIdempotentKey();

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const [nextStatus, nextJobs] = await Promise.all([fetchPrintingStatus(branchId, signal), fetchProblemJobs(branchId, signal)]);
      if (signal?.aborted) return;
      setStatus(nextStatus);
      setJobs(Array.isArray(nextJobs) ? nextJobs : []);
    } catch {
      // Son bilinen durum korunur; bağlantı sorunu ana ekranda ayrıca gösterilir.
    }
  }, [branchId]);

  // Köprü kapalıyken olay gelmez; bu yüzden durum ayrıca düzenli sorulur.
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const timer = setInterval(() => void load(controller.signal), POLL_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [load, revision]);

  if (!status?.isConfigured) return null;

  const run = async (job: PrintJobDto, action: () => Promise<unknown>) => {
    setBusyId(job.id);
    setError(null);
    try {
      await action();
      reset();
    } catch (err) {
      setError(printRequestError(err));
    }
    await load();
    setBusyId(null);
  };

  const problemCount = status.problemJobCount + status.waitingJobCount;
  const hasProblem = problemCount > 0 || !status.isBridgeOnline;

  return (
    <>
      <Button variant={hasProblem ? 'danger' : 'outline'} size="sm" onClick={() => setIsOpen(true)} title="Yazdırma durumu">
        <Icon name={hasProblem ? 'alert' : 'printer'} size={18} />
        <span className="ops-header-label">
          {hasProblem ? `Yazıcı sorunu${problemCount > 0 ? ` (${problemCount})` : ''}` : 'Yazıcılar'}
        </span>
      </Button>
      <Drawer isOpen={isOpen} onClose={() => setIsOpen(false)} title="Yazdırma" className="ops-drawer">
        <div className="ops-stack">
          {status.isBridgeOnline ? (
            <div className="ops-note ops-note--success">
              <Icon name="check" size={18} />
              <p className="ops-note__text">Yazdırma köprüsü bağlı.</p>
            </div>
          ) : (
            <div role="alert" className="ops-note ops-note--danger">
              <Icon name="wifiOff" size={18} />
              <p className="ops-note__text">
                Yazdırma köprüsü bağlı değil. Köprünün çalıştığı bilgisayarın açık ve internete bağlı olduğunu kontrol edin. Siparişler kaydedilmeye devam eder.
              </p>
            </div>
          )}
          {status.waitingJobCount > 0 && <p role="status" className="ops-message">{status.waitingJobCount} fiş basılmayı bekliyor.</p>}
          {error && <p role="alert" className="ops-message ops-message--error">{error}</p>}
          {jobs.length === 0 && <p className="ops-empty-line">Basılamayan fiş yok.</p>}
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {jobs.map((job) => (
              <li key={job.id} aria-label={job.title} className="ops-print-job">
                <div className="ops-section__head">
                  <strong style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{job.title}</strong>
                  <Badge variant={job.status === 'Uncertain' ? 'warning' : 'danger'}>{job.status === 'Uncertain' ? 'Belirsiz' : 'Basılamadı'}</Badge>
                </div>
                <span className="ops-muted">
                  <span style={{ display: 'block' }}>
                    <strong>{job.printerName}</strong>, {new Date(job.createdAtUtc).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  {jobErrorText(job)}
                  {job.status === 'Uncertain' && ' Fiş çıkmış olabilir; yeniden basmadan önce yazıcıya bakın.'}
                </span>
                <div className="ops-actions">
                  <Button
                    variant="primary" loading={busyId === job.id} disabled={busyId !== null} style={{ minHeight: '44px' }}
                    onClick={() => void run(job, () => reprintJob(branchId, job.id, keyFor(job.id)))}
                  >
                    Yeniden Bas
                  </Button>
                  <Button variant="outline" disabled={busyId !== null} style={{ minHeight: '44px' }} onClick={() => void run(job, () => resolveJob(branchId, job.id))}>
                    {job.status === 'Uncertain' ? 'Fiş çıktı, kapat' : 'Listeden kaldır'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </Drawer>
    </>
  );
};
