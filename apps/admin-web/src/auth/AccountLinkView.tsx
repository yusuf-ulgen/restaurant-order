import React, { useState } from 'react';
import { Button, Card, FormField, Input } from '@restaurant-order/ui';
import { apiRequest, ApiRequestError } from '../apiRequest';

export type AccountLink = { kind: 'invitation' | 'reset'; token: string } | { kind: 'forgot' };

/**
 * E-postadaki bağlantıyı okur: `#/accept-invitation?token=…`, `#/reset-password?token=…`, `#/forgot-password`.
 * Anahtar, sunucu günlüklerine ve yönlendirme başlıklarına düşmemesi için `#` sonrasında taşınır.
 */
export function readAccountLink(hash: string): AccountLink | null {
  const [path, query = ''] = hash.replace(/^#/, '').split('?');
  const token = new URLSearchParams(query).get('token')?.trim() ?? '';
  if (path === '/accept-invitation') return { kind: 'invitation', token };
  if (path === '/reset-password') return { kind: 'reset', token };
  return path === '/forgot-password' ? { kind: 'forgot' } : null;
}

const TEXT = {
  invitation: { title: 'Hesabınızı oluşturun', intro: 'Davetinizi kabul etmek için bir parola belirleyin.', submit: 'Hesabı Oluştur', done: 'Hesabınız hazır. Artık giriş yapabilirsiniz.' },
  reset: { title: 'Yeni parola belirleyin', intro: 'Yeni parolanız kaydedilince diğer oturumlarınız kapanır.', submit: 'Parolayı Kaydet', done: 'Parolanız değişti. Yeni parolanızla giriş yapabilirsiniz.' },
  forgot: { title: 'Parolamı unuttum', intro: 'E-posta adresinizi yazın; hesabınız varsa sıfırlama bağlantısı gönderilir.', submit: 'Bağlantı Gönder', done: 'Hesabınız varsa sıfırlama bağlantısı e-posta adresinize gönderildi. Bağlantı 1 saat geçerlidir.' },
};

export const AccountLinkView: React.FC<{ link: AccountLink; onDone: () => void }> = ({ link, onDone }) => {
  const [email, setEmail] = useState('');
  const [tenantSlug, setTenantSlug] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = TEXT[link.kind];
  const isMissingToken = link.kind !== 'forgot' && !link.token;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (link.kind === 'forgot' ? !email.trim() : password.length < 8) {
      return setError(link.kind === 'forgot' ? 'E-posta adresinizi yazın.' : 'Parola en az 8 karakter olmalıdır.');
    }
    if (link.kind !== 'forgot' && password !== repeat) return setError('Parolalar aynı değil.');

    setIsBusy(true);
    setError(null);
    try {
      if (link.kind === 'invitation') await apiRequest('/api/v1/staff/accept-invitation', { method: 'POST', body: { invitationToken: link.token, password } });
      else if (link.kind === 'reset') await apiRequest('/api/v1/staff/reset-password', { method: 'POST', body: { resetToken: link.token, newPassword: password } });
      else await apiRequest('/api/v1/staff/forgot-password', { method: 'POST', body: { email: email.trim(), tenantSlug: tenantSlug.trim() || null } });
      setPassword('');
      setRepeat('');
      setIsDone(true);
    } catch (err) {
      const isInvalidLink = err instanceof ApiRequestError && err.status === 400 && link.kind !== 'forgot';
      setError(isInvalidLink ? 'Bağlantı geçersiz, süresi dolmuş veya daha önce kullanılmış. Yeni bağlantı isteyin.' : 'İşlem tamamlanamadı. Biraz sonra yeniden deneyin.');
    }
    setIsBusy(false);
  };

  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', padding: '1rem' }}>
      <Card padding="lg" style={{ width: '100%', maxWidth: '420px' }}>
        <h1 style={{ margin: '0 0 0.5rem', fontSize: '1.5rem' }}>{text.title}</h1>
        {isDone ? (
          <p role="status">{text.done}</p>
        ) : isMissingToken ? (
          <p role="alert">Bağlantı eksik. E-postadaki bağlantının tamamını açın.</p>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} noValidate>
            <p>{text.intro}</p>
            {link.kind === 'forgot' ? (
              <>
                <FormField id="account-email" label="E-posta"><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></FormField>
                <FormField id="account-tenant" label="Restoran kodu (isteğe bağlı)" description="Birden çok restoranda çalışıyorsanız gereklidir"><Input value={tenantSlug} onChange={(e) => setTenantSlug(e.target.value)} /></FormField>
              </>
            ) : (
              <>
                <FormField id="account-password" label="Parola" description="En az 8 karakter"><Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></FormField>
                <FormField id="account-repeat" label="Parola (tekrar)"><Input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} /></FormField>
              </>
            )}
            {error && <p role="alert" style={{ color: 'var(--ro-color-error)' }}>{error}</p>}
            <Button type="submit" variant="primary" loading={isBusy} disabled={isBusy} style={{ width: '100%', minHeight: '44px' }}>{text.submit}</Button>
          </form>
        )}
        <Button variant="outline" onClick={onDone} style={{ width: '100%', minHeight: '44px', marginTop: 'var(--ro-space-3)' }}>Giriş ekranına git</Button>
      </Card>
    </div>
  );
};
