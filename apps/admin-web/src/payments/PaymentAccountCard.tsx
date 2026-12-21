import React, { useCallback, useEffect, useState } from 'react';
import { Badge, Button, FormField, Input, Spinner } from '@restaurant-order/ui';
import { Note, Section } from '../layout/AdminPage';
import { fetchWithCsrf, PaymentAccountDto, SavePaymentAccountRequest } from '@restaurant-order/contracts';

const URL = '/api/v1/payments/account';

const MESSAGES: Record<string, string> = {
  PAYMENT_PROVIDER_REJECTED: 'iyzico bu anahtarları kabul etmedi. Panelden yeniden kopyalayın.',
  PAYMENT_PROVIDER_UNCERTAIN: 'iyzico yanıt vermedi, anahtarlar doğrulanamadı. Biraz sonra tekrar deneyin.',
  ONLINE_PAYMENT_IN_PROGRESS: 'Sonucu beklenen ödeme veya iade varken anahtar değiştirilemez. Bir süre sonra tekrar deneyin.',
};

type Form = { apiKey: string; secretKey: string; billingAddress: string; billingCity: string };

export const PaymentAccountCard: React.FC = () => {
  const [account, setAccount] = useState<PaymentAccountDto | null>(null);
  const [form, setForm] = useState<Form>({ apiKey: '', secretKey: '', billingAddress: '', billingCity: '' });
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const apply = useCallback((next: PaymentAccountDto) => {
    setAccount(next);
    // Anahtar alanları her yüklemede boşalır; kayıtlı anahtar ekrana gelmez.
    setForm({ apiKey: '', secretKey: '', billingAddress: next.billingAddress ?? '', billingCity: next.billingCity ?? '' });
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetchWithCsrf(URL);
      if (!res.ok) throw new Error(String(res.status));
      apply((await res.json()) as PaymentAccountDto);
    } catch {
      setMessage({ text: 'Ödeme hesabı okunamadı.', isError: true });
    }
  }, [apply]);

  useEffect(() => void load(), [load]);

  const save = async () => {
    const body: SavePaymentAccountRequest = { ...form, apiKey: form.apiKey.trim() || null, secretKey: form.secretKey.trim() || null };
    const res = await fetchWithCsrf(URL, {
      method: 'PUT', body: JSON.stringify(body), headers: account?.concurrencyToken ? { 'If-Match': `"${account.concurrencyToken}"` } : undefined,
    }).catch(() => null);
    if (res?.ok) {
      apply((await res.json()) as PaymentAccountDto);
      return { text: 'Ödeme hesabı doğrulandı ve kaydedildi.', isError: false };
    }
    const problem = (await res?.json().catch(() => null)) as { errorCode?: string } | null | undefined;
    const known = problem?.errorCode && MESSAGES[problem.errorCode];
    if (known) return { text: known, isError: true };
    if (res?.status !== 409) return { text: 'Kaydedilemedi. Bilgileri kontrol edip tekrar deneyin.', isError: true };
    await load();
    return { text: 'Hesap başka bir yönetici tarafından değiştirilmiş. Güncel bilgiler yüklendi.', isError: true };
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const hasApiKey = form.apiKey.trim() !== '';
    const hasSecret = form.secretKey.trim() !== '';
    if (hasApiKey !== hasSecret || (!account?.isConfigured && !hasApiKey)) return setMessage({ text: 'API anahtarını ve gizli anahtarı birlikte yazın.', isError: true });
    if (form.billingAddress.trim().length < 5 || form.billingCity.trim().length < 2) return setMessage({ text: 'İşletme adresini ve şehri yazın.', isError: true });
    setIsBusy(true);
    setMessage(null);
    setMessage(await save());
    setIsBusy(false);
  };

  const field = (key: keyof Form) => ({ value: form[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }) });

  return (
    <Section
      aria-label="iyzico hesabı"
      title={<>iyzico hesabı {account?.isConfigured && <Badge variant="success">Bağlı, anahtar sonu {account.apiKeyHint}</Badge>}</>}
      description="Anahtarlar iyzico üye işyeri panelinizde, Ayarlar altında bulunur. Şifreli saklanır ve bir daha gösterilmez."
    >
      {message && <Note tone={message.isError ? 'error' : 'success'} role={message.isError ? 'alert' : 'status'}>{message.text}</Note>}
      {!account ? !message && <Spinner label="Hesap yükleniyor..." /> : !account.isAvailable ? (
        <Note tone="info">Çevrim içi ödeme bu sunucuda henüz kurulmamış. Platform yöneticinizle görüşün.</Note>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} aria-label="iyzico hesabını kaydet" noValidate autoComplete="off" className="adm-panel adm-form" style={{ gap: 'var(--ro-space-2)' }}>
          {!account.isLive && <Note tone="warning">Bu bir deneme ortamıdır: iyzico deneme (sandbox) anahtarlarını kullanın, gerçek para çekilmez.</Note>}
          <div className="adm-grid-2" style={{ marginTop: 'var(--ro-space-3)' }}>
            <FormField id="iyzico-api-key" label="API anahtarı" description={account.isConfigured ? 'Boş bırakırsanız kayıtlı anahtar korunur' : undefined}><Input autoComplete="off" {...field('apiKey')} /></FormField>
            <FormField id="iyzico-secret" label="Gizli anahtar"><Input type="password" autoComplete="new-password" {...field('secretKey')} /></FormField>
          </div>
          <FormField id="iyzico-address" label="İşletme adresi" required description="Müşteriden adres istenmez; iyzico'ya bu adres bildirilir"><Input maxLength={250} {...field('billingAddress')} /></FormField>
          <FormField id="iyzico-city" label="Şehir" required style={{ maxWidth: '320px' }}><Input maxLength={60} {...field('billingCity')} /></FormField>
          <div className="adm-form-actions">
            <Button type="submit" variant="primary" loading={isBusy} disabled={isBusy} style={{ minHeight: '44px' }}>Doğrula ve Kaydet</Button>
          </div>
        </form>
      )}
    </Section>
  );
};
