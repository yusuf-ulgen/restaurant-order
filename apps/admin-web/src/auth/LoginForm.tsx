import React, { useState } from 'react';
import { Button, Icon, Input, FormField, ShopCard, Storefront } from '@restaurant-order/ui';
import { useAuth } from './AuthContext';

export const LoginForm: React.FC = () => {
  const { login, isLoading, error } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tenantSlug, setTenantSlug] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    await login(email, password, tenantSlug.trim() || undefined);
  };

  return (
    <Storefront mark={'Yönetim\npaneli'}>
      <ShopCard>
        <h2 className="adm-login-title">Restoran Yönetim Girişi</h2>
        <p className="adm-login-lede">Menü, masa, personel ve raporlar için yönetici hesabınızla oturum açın.</p>

        {error && (
          <div role="alert" className="adm-note adm-note--error" style={{ marginBottom: 'var(--ro-space-5)' }}>
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column' }}>
          <FormField id="login-email" label="E-Posta Adresi" required>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ornek@restoran.com"
              required
              autoComplete="email"
            />
          </FormField>

          <FormField id="login-password" label="Şifre" required>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
          </FormField>

          <FormField id="login-tenant" label="Restoran Kodu / Slug (Opsiyonel)" description="Birden çok restoranda hesabınız varsa yazın.">
            <Input
              type="text"
              value={tenantSlug}
              onChange={(e) => setTenantSlug(e.target.value)}
              placeholder="kadikoy-lezzet"
              autoComplete="organization"
            />
          </FormField>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={isLoading || !email || !password}
            style={{ marginTop: 'var(--ro-space-2)', width: '100%' }}
          >
            {isLoading ? 'Giriş yapılıyor...' : 'Giriş Yap'}
          </Button>
          <a href="#/forgot-password" className="adm-login-link">Parolamı unuttum</a>
        </form>
      </ShopCard>
    </Storefront>
  );
};
