import React, { useCallback, useEffect, useState } from 'react';
import { Badge, BottomSheet, Button, FormField, Icon, Input, Spinner } from '@restaurant-order/ui';
import { EmptyBlock, Note, PageHead, Section } from '../layout/AdminPage';
import { PreparationStationContract, PrintBridgeDto, PrinterDto, SavePrinterRequest } from '@restaurant-order/contracts';
import { useAdminConfig } from '../config/AdminConfigContext';
import { PrinterForm } from './PrinterForm';
import { printingApi, PrintingApiError } from './printingApi';

/** ADM-07: yazıcılar, istasyon yönlendirmesi ve şube yazdırma köprüsü. */
export const PrintersView: React.FC = () => {
  const { selectedBranchId, selectedBranch } = useAdminConfig();
  const [printers, setPrinters] = useState<PrinterDto[] | null>(null);
  const [bridges, setBridges] = useState<PrintBridgeDto[]>([]);
  const [stations, setStations] = useState<PreparationStationContract[]>([]);
  const [editing, setEditing] = useState<PrinterDto | 'new' | null>(null);
  const [bridgeName, setBridgeName] = useState('');
  const [newToken, setNewToken] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const load = useCallback(async () => {
    if (!selectedBranchId) return;
    try {
      const [nextPrinters, nextBridges, nextStations] = await Promise.all([
        printingApi.printers(selectedBranchId), printingApi.bridges(selectedBranchId), printingApi.stations(selectedBranchId),
      ]);
      setPrinters(nextPrinters);
      setBridges(nextBridges);
      setStations(nextStations);
    } catch {
      setPrinters((current) => current ?? []);
      setMessage({ text: 'Yazıcı bilgileri yüklenemedi.', isError: true });
    }
  }, [selectedBranchId]);

  useEffect(() => {
    setPrinters(null);
    setNewToken(null);
    setMessage(null);
    void load();
  }, [load]);

  const run = async (action: (branchId: string) => Promise<string | null>, failure: string): Promise<boolean> => {
    if (!selectedBranchId) return false;
    setIsBusy(true);
    setMessage(null);
    let ok = true;
    try {
      const text = await action(selectedBranchId);
      if (text) setMessage({ text, isError: false });
    } catch (err) {
      ok = false;
      const isConflict = err instanceof PrintingApiError && err.status === 409;
      setMessage({ text: isConflict ? 'Kayıt başka bir kullanıcı tarafından değiştirilmiş. Güncel bilgiler yüklendi.' : failure, isError: true });
    }
    await load();
    setIsBusy(false);
    return ok;
  };

  const handleSave = async (request: SavePrinterRequest) => {
    await run(async (branchId) => {
      await printingApi.save(branchId, request, editing === 'new' ? undefined : editing ?? undefined);
      return 'Yazıcı kaydedildi. Test baskısı alarak doğrulayın.';
    }, 'Yazıcı kaydedilemedi. Bilgileri kontrol edin.');
    setEditing(null);
  };

  const handleAddBridge = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!bridgeName.trim()) return;
    await run(async (branchId) => {
      setNewToken((await printingApi.addBridge(branchId, bridgeName.trim())).token);
      setBridgeName('');
      return null;
    }, 'Köprü eklenemedi.');
  };

  const printerName = (id?: string | null) => printers?.find((p) => p.id === id)?.name;
  const describe = (p: PrinterDto) => [
    ...stations.filter((s) => p.stationIds.includes(s.id)).map((s) => s.displayName),
    ...(p.printsUnassigned ? ['İstasyonu olmayan ürünler'] : []),
    ...(p.printsBills ? ['Hesap'] : []),
  ].join(', ') || 'Henüz bir fiş türü seçilmedi';

  return (
    <div className="adm-page">
      <PageHead
        title="Yazıcılar"
        description={`Mutfak, bar ve kasa fişlerinin hangi yazıcıdan çıkacağını belirleyin.${selectedBranch ? ` Şube: ${selectedBranch.name}.` : ''}`}
        actions={<Button variant="primary" onClick={() => setEditing('new')} style={{ minHeight: '44px' }}><Icon name="plus" size={18} /> Yazıcı Ekle</Button>}
      />
      {message && <Note tone={message.isError ? 'error' : 'success'} role={message.isError ? 'alert' : 'status'}>{message.text}</Note>}

      <Section title="Yazıcılar ve yönlendirme" description="Her yazıcıda hangi istasyonun fişinin basılacağı ve sorun olursa devreye girecek yedek yazıcı.">
        {printers === null ? <Spinner size="md" label="Yazıcılar yükleniyor..." /> : printers.length === 0 ? (
          <EmptyBlock title="Yazıcı yok" description="Mutfak, bar veya kasa yazıcınızı ekleyin. Yazıcı eklenmezse siparişler yalnızca ekranda görünür." />
        ) : (
          <ul className="adm-list">
            {printers.map((p) => (
              <li key={p.id}>
                <article aria-label={p.name} className="adm-row">
                  <div className="adm-row__main" style={{ display: 'flex', gap: 'var(--ro-space-4)', alignItems: 'flex-start' }}>
                    <span aria-hidden="true" style={{ color: p.isActive ? 'var(--ro-color-primary)' : 'var(--ro-color-text-tertiary)', paddingTop: '2px' }}><Icon name="printer" size={22} /></span>
                    <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                      <p className="adm-row__title">{p.name} <Badge variant={p.isActive ? 'success' : 'neutral'}>{p.isActive ? 'Etkin' : 'Kapalı'}</Badge></p>
                      <p className="adm-row__meta"><code style={{ fontFamily: 'var(--ro-font-mono)', fontSize: '0.8125rem' }}>{p.host}:{p.port}</code></p>
                      <p className="adm-row__meta">{describe(p)}</p>
                      {p.backupPrinterId && <p className="adm-row__meta">Yedek: {printerName(p.backupPrinterId) ?? 'Bilinmiyor'}</p>}
                    </div>
                  </div>
                  <div className="adm-row__actions">
                    <Button
                      variant="outline" size="sm" disabled={isBusy} style={{ minHeight: '44px' }}
                      onClick={() => void run(async (branchId) => {
                        await printingApi.test(branchId, p.id);
                        return `${p.name} için test baskısı gönderildi.`;
                      }, 'Test baskısı gönderilemedi.')}
                    >
                      Test Baskısı
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setEditing(p)} style={{ minHeight: '44px' }}><Icon name="pen" size={16} /> Düzenle</Button>
                  </div>
                </article>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section aria-label="Yazdırma köprüsü" title="Yazdırma köprüsü" description="Yazıcılarla aynı ağdaki bir bilgisayarda çalışan küçük programdır. Fişler bu program üzerinden basılır.">
        {newToken && (
          <div role="status" className="adm-note adm-note--warning" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <strong>Köprü anahtarı</strong>
            <p style={{ margin: 0 }}>Köprü bilgisayarında <code>PRINT_BRIDGE_TOKEN</code> olarak tanımlayın. Güvenlik nedeniyle bir daha gösterilmez.</p>
            <code data-testid="bridge-token" style={{ overflowWrap: 'anywhere', userSelect: 'all', padding: 'var(--ro-space-3)', background: 'var(--ro-color-surface)', borderRadius: 'var(--ro-radius-sm)', fontFamily: 'var(--ro-font-mono)' }}>{newToken}</code>
            <div><Button variant="outline" onClick={() => setNewToken(null)} style={{ minHeight: '44px' }}>Kaydettim, gizle</Button></div>
          </div>
        )}
        {bridges.length > 0 && (
          <ul className="adm-list">
            {bridges.map((b) => (
              <li key={b.id} className="adm-row">
                <span className="adm-row__main" style={{ display: 'flex', alignItems: 'center', gap: 'var(--ro-space-3)' }}>
                  <span className="adm-row__title">{b.name}</span>
                  <Badge variant={b.isOnline ? 'success' : 'danger'}>{b.isOnline ? 'Bağlı' : b.lastSeenAtUtc ? 'Bağlı değil' : 'Henüz bağlanmadı'}</Badge>
                </span>
                {revoking === b.id ? (
                  <span className="adm-row__actions">
                    <Button variant="outline" size="sm" onClick={() => setRevoking(null)} style={{ minHeight: '44px' }}>Vazgeç</Button>
                    <Button
                      variant="danger" size="sm" disabled={isBusy} style={{ minHeight: '44px' }}
                      onClick={() => void run(async (branchId) => {
                        await printingApi.revokeBridge(branchId, b.id);
                        setRevoking(null);
                        return 'Köprü kaldırıldı; anahtarı artık çalışmaz.';
                      }, 'Köprü kaldırılamadı.')}
                    >
                      Kaldırmayı onayla
                    </Button>
                  </span>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => setRevoking(b.id)} style={{ minHeight: '44px' }} aria-label={`${b.name} köprüsünü kaldır`}><Icon name="trash" size={16} /> Kaldır</Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={(e) => void handleAddBridge(e)} style={{ display: 'flex', alignItems: 'flex-end', flexWrap: 'wrap', gap: 'var(--ro-space-2)', maxWidth: '560px' }}>
          <FormField id="bridge-name" label="Yeni köprü adı" style={{ marginBottom: 0, flex: '1 1 220px' }}>
            <Input maxLength={60} placeholder="Kasa bilgisayarı" value={bridgeName} onChange={(e) => setBridgeName(e.target.value)} />
          </FormField>
          <Button type="submit" variant="outline" disabled={isBusy || !bridgeName.trim()} style={{ minHeight: '44px' }}>Köprü Ekle</Button>
        </form>
      </Section>

      <BottomSheet isOpen={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Yazıcı Ekle' : 'Yazıcıyı Düzenle'}>
        {editing && (
          <PrinterForm printer={editing === 'new' ? undefined : editing} printers={printers ?? []} stations={stations} isBusy={isBusy} onSubmit={(r) => void handleSave(r)} />
        )}
      </BottomSheet>
    </div>
  );
};
