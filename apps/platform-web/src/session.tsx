import React, { useCallback, useEffect, useState } from 'react';
import { clearClientCookies, UserPrincipalDto } from '@restaurant-order/contracts';
import { Button, FormField, Input, ShopCard, Storefront } from '@restaurant-order/ui';
import { api, ApiError, SESSION_ENDED } from './api';
import { ErrorText } from './Feedback';

type SessionUser = Pick<UserPrincipalDto, 'role'> & { email?: string };

export function useSession() {
  const [user, setUser] = useState<SessionUser | null>();

  useEffect(() => {
    // Yalnızca platform oturumu kabul edilir; aynı tarayıcıdaki restoran oturumu bu uygulamayı açmaz.
    api<SessionUser>('/auth/me').then((me) => setUser(me.role === 'SuperAdmin' ? me : null), () => setUser(null));
    const handleEnd = () => setUser(null);
    window.addEventListener(SESSION_ENDED, handleEnd);
    return () => window.removeEventListener(SESSION_ENDED, handleEnd);
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await api<{ user: SessionUser }>('/auth/login', { method: 'POST', body: { email, password } });
    setUser(result.user);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // Sunucuya ulaşılamasa da ekran kapanır.
    } finally {
      clearClientCookies();
      setUser(null);
    }
  }, []);

  return { user, signIn, signOut };
}

const signInError = (error: unknown) => {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 401) return 'E-posta veya parola hatalı.';
  return status === 429 ? 'Çok fazla deneme yapıldı. Bir dakika sonra tekrar deneyin.' : 'Sunucuya ulaşılamadı. Biraz sonra tekrar deneyin.';
};

export const SignInForm: React.FC<{ onSignIn: (email: string, password: string) => Promise<void> }> = ({ onSignIn }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    try {
      await onSignIn(email.trim(), password);
    } catch (e) {
      setError(signInError(e));
      setIsBusy(false);
    }
  };

  return (
    <Storefront as="main" mark="Platform">
      <ShopCard>
        <div className="pc-signin">
          <h1>Platform yönetimi</h1>
          <p>Süper yönetici hesabıyla girin. Restoran personeli kendi uygulamasından giriş yapar.</p>
          <form onSubmit={handleSubmit}>
            <FormField id="email" label="E-posta" required><Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></FormField>
            <FormField id="password" label="Parola" required><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></FormField>
            {error && <ErrorText>{error}</ErrorText>}
            <Button type="submit" variant="primary" loading={isBusy} disabled={isBusy} style={{ width: '100%', marginTop: 'var(--ro-space-2)' }}>Giriş yap</Button>
          </form>
        </div>
      </ShopCard>
    </Storefront>
  );
};
