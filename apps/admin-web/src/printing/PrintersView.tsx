import React, { useCallback, useEffect, useState } from 'react';
import { Badge, BottomSheet, Button, Card, EmptyState, FormField, Input, Spinner } from '@restaurant-order/ui';
import { PreparationStationContract, PrintBridgeDto, PrinterDto, SavePrinterRequest } from '@restaurant-order/contracts';
import { useAdminConfig } from '../config/AdminConfigContext';
import { PrinterForm } from './PrinterForm';
import { printingApi, PrintingApiError } from './printingApi';

const row: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--ro-space-3)' };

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ro-space-4)' }}>
      <div style={row}>
        <div>
          <h2 style={{ margin: 0 }}>Yazıcılar</h2>
          <p style={{ margin: 0, color: 'var(--ro-color-text-secondary)' }}>{selectedBranch?.name}</p>
        </div>
        <Button variant="primary" onClick={() => setEditing('new')} style={{ minHeight: '44px' }}>Yazıcı Ekle</Button>
      </div>
      {message && <p role={message.isError ? 'alert' : 'status'} style={{ margin: 0, color: message.isError ? 'var(--ro-color-error)' : undefined }}>{message.text}</p>}

      <Card padding="md">
        <section aria-label="Yazdırma köprüsü">
          <h3 style={{ marginTop: 0 }}>Yazdırma köprüsü</h3>
          <p>Yazıcılarla aynı ağdaki bir bilgisayarda çalışan küçük programdır. Fişler bu program üzerinden basılır.</p>
          {newToken && (
            <div role="status" style={{ border: '1px solid var(--ro-color-border)', borderRadius: '8px', padding: 'var(--ro-space-3)', marginBottom: 'var(--ro-space-3)' }}>
              <strong>Köprü anahtarı</strong>
              <p>Köprü bilgisayarında <code>PRINT_BRIDGE_TOKEN</code> olarak tanımlayın. Güvenlik nedeniyle bir daha gösterilmez.</p>
              <code data-testid="bridge-token" style={{ overflowWrap: 'anywhere', userSelect: 'all' }}>{newToken}</code>
              <div style={{ marginTop: 'var(--ro-space-3)' }}><Button variant="outline" onClick={() => setNewToken(null)} style={{ minHeight: '44px' }}>Kaydettim, gizle</Button></div>
            </div>
          )}
          {bridges.map((b) => (
            <div key={b.id} style={{ ...row, padding: 'var(--ro-space-2) 0' }}>
              <span>{b.name} <Badge variant={b.isOnline ? 'success' : 'danger'}>{b.isOnline ? 'Bağlı' : b.lastSeenAtUtc ? 'Bağlı değil' : 'Henüz bağlanmadı'}</Badge></span>
              {revoking === b.id ? (
                <span style={{ display: 'flex', gap: '8px' }}>
                  <Button variant="outline" onClick={() => setRevoking(null)} style={{ minHeight: '44px' }}>Vazgeç</Button>
                  <Button
                    variant="danger" disabled={isBusy} style={{ minHeight: '44px' }}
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
                <Button variant="outline" onClick={() => setRevoking(b.id)} style={{ minHeight: '44px' }} aria-label={`${b.name} köprüsünü kaldır`}>Kaldır</Button>
              )}
            </div>
          ))}
          <form onSubmit={(e) => void handleAddBridge(e)} style={{ display: 'flex', alignItems: 'flex-end', flexWrap: 'wrap', gap: 'var(--ro-space-2)' }}>
            <FormField id="bridge-name" label="Yeni köprü adı" style={{ marginBottom: 0, flex: '1 1 200px' }}>
              <Input maxLength={60} placeholder="Kasa bilgisayarı" value={bridgeName} onChange={(e) => setBridgeName(e.target.value)} />
            </FormField>
            <Button type="submit" variant="outline" disabled={isBusy || !bridgeName.trim()} style={{ minHeight: '44px' }}>Köprü Ekle</Button>
          </form>
        </section>
      </Card>

      {printers === null ? <Spinner size="md" /> : printers.length === 0 ? (
        <Card padding="md"><EmptyState title="Yazıcı yok" description="Mutfak, bar veya kasa yazıcınızı ekleyin. Yazıcı eklenmezse siparişler yalnızca ekranda görünür." /></Card>
      ) : printers.map((p) => (
        <Card key={p.id} padding="md">
          <article aria-label={p.name} style={row}>
            <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              <strong>{p.name}</strong> <Badge variant={p.isActive ? 'success' : 'neutral'}>{p.isActive ? 'Etkin' : 'Kapalı'}</Badge>
              <div>{p.host}:{p.port} · {describe(p)}</div>
              {p.backupPrinterId && <div>Yedek: {printerName(p.backupPrinterId) ?? 'Bilinmiyor'}</div>}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button
                variant="outline" disabled={isBusy} style={{ minHeight: '44px' }}
                onClick={() => void run(async (branchId) => {
                  await printingApi.test(branchId, p.id);
                  return `${p.name} için test baskısı gönderildi.`;
                }, 'Test baskısı gönderilemedi.')}
              >
                Test Baskısı
              </Button>
              <Button variant="outline" onClick={() => setEditing(p)} style={{ minHeight: '44px' }}>Düzenle</Button>
            </div>
          </article>
        </Card>
      ))}

      <BottomSheet isOpen={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Yazıcı Ekle' : 'Yazıcıyı Düzenle'}>
        {editing && (
          <PrinterForm printer={editing === 'new' ? undefined : editing} printers={printers ?? []} stations={stations} isBusy={isBusy} onSubmit={(r) => void handleSave(r)} />
        )}
      </BottomSheet>
    </div>
  );
};
