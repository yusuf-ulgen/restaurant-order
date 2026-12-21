import React, { useState } from 'react';
import { Button, Checkbox, FormField, Input, Select } from '@restaurant-order/ui';
import { Note } from '../layout/AdminPage';
import { PreparationStationContract, PrinterCodePage, PrinterDto, SavePrinterRequest } from '@restaurant-order/contracts';

export interface PrinterFormProps {
  printer?: PrinterDto;
  printers: PrinterDto[];
  stations: PreparationStationContract[];
  isBusy: boolean;
  onSubmit: (request: SavePrinterRequest) => void;
}

const LOCAL_ADDRESS = /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))(\.\d{1,3}){2,3}$/;

export const PrinterForm: React.FC<PrinterFormProps> = ({ printer, printers, stations, isBusy, onSubmit }) => {
  const [form, setForm] = useState<SavePrinterRequest>(() => ({
    name: printer?.name ?? '',
    host: printer?.host ?? '',
    port: printer?.port ?? 9100,
    columns: printer?.columns ?? 48,
    codePage: printer?.codePage ?? 'Pc857',
    stationIds: printer?.stationIds ?? [],
    printsUnassigned: printer?.printsUnassigned ?? false,
    printsBills: printer?.printsBills ?? false,
    backupPrinterId: printer?.backupPrinterId ?? null,
    isActive: printer?.isActive ?? true,
  }));
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<SavePrinterRequest>) => setForm((f) => ({ ...f, ...patch }));

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const host = form.host.trim();
    if (!form.name.trim()) return setError('Yazıcı adını yazın.');
    if (!LOCAL_ADDRESS.test(host) || host.split('.').length !== 4) return setError('Yazıcının yerel ağ adresini yazın (örnek: 192.168.1.50).');
    if (!(form.port >= 1024 && form.port <= 65535)) return setError('Port 1024 ile 65535 arasında olmalıdır.');
    setError(null);
    onSubmit({ ...form, name: form.name.trim(), host });
  };

  return (
    <form onSubmit={handleSubmit} aria-label="Yazıcı" noValidate className="adm-sheet-form">
      <FormField id="printer-name" label="Ad"><Input maxLength={60} value={form.name} onChange={(e) => set({ name: e.target.value })} /></FormField>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: 'var(--ro-space-3)' }}>
        <FormField id="printer-host" label="IP adresi" description="Şube ağındaki sabit adres"><Input inputMode="decimal" value={form.host} onChange={(e) => set({ host: e.target.value })} /></FormField>
        <FormField id="printer-port" label="Port"><Input type="number" value={form.port} onChange={(e) => set({ port: parseInt(e.target.value, 10) || 0 })} /></FormField>
      </div>
      <FormField id="printer-columns" label="Kâğıt genişliği">
        <Select value={String(form.columns)} onChange={(e) => set({ columns: Number(e.target.value) })} options={[{ value: '48', label: '80 mm (48 karakter)' }, { value: '32', label: '58 mm (32 karakter)' }]} />
      </FormField>
      <FormField id="printer-code-page" label="Türkçe karakter tablosu" description="Test baskısında harfler bozuksa değiştirin">
        <Select
          value={form.codePage} onChange={(e) => set({ codePage: e.target.value as PrinterCodePage })}
          options={[{ value: 'Pc857', label: 'PC857 (en yaygın)' }, { value: 'Windows1254', label: 'Windows-1254' }, { value: 'Ascii', label: 'Türkçe harf yok (ş yerine s)' }]}
        />
      </FormField>
      <fieldset style={{ border: 0, borderTop: '1px solid var(--ro-color-border)', borderBottom: '1px solid var(--ro-color-border)', margin: '0 0 var(--ro-space-4)', padding: 'var(--ro-space-4) 0', display: 'grid', gap: 'var(--ro-space-1)' }}>
        <legend style={{ fontWeight: 600, padding: '0 var(--ro-space-2) 0 0' }}>Bu yazıcıda basılacaklar</legend>
        {stations.filter((s) => s.isActive || form.stationIds.includes(s.id)).map((s) => (
          <Checkbox
            key={s.id} id={`station-${s.id}`} label={`${s.displayName} fişleri`} checked={form.stationIds.includes(s.id)}
            onChange={(e) => set({ stationIds: e.target.checked ? [...form.stationIds, s.id] : form.stationIds.filter((id) => id !== s.id) })}
          />
        ))}
        <Checkbox id="printer-unassigned" label="İstasyonu olmayan ürünler" checked={form.printsUnassigned} onChange={(e) => set({ printsUnassigned: e.target.checked })} />
        <Checkbox id="printer-bills" label="Hesap dökümü" checked={form.printsBills} onChange={(e) => set({ printsBills: e.target.checked })} />
      </fieldset>
      <FormField id="printer-backup" label="Yedek yazıcı" description="Bu yazıcı üç denemede basamazsa kullanılır">
        <Select
          value={form.backupPrinterId ?? ''} onChange={(e) => set({ backupPrinterId: e.target.value || null })}
          options={[{ value: '', label: 'Yok' }, ...printers.filter((p) => p.id !== printer?.id).map((p) => ({ value: p.id, label: p.name }))]}
        />
      </FormField>
      <Checkbox id="printer-active" label="Etkin" checked={form.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
      {error && <Note tone="error" role="alert">{error}</Note>}
      <Button type="submit" variant="primary" loading={isBusy} disabled={isBusy} style={{ minHeight: '44px', width: '100%', marginTop: 'var(--ro-space-3)' }}>Kaydet</Button>
    </form>
  );
};
