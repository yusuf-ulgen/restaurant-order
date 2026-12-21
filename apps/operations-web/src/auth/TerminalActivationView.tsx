import React, { useState } from 'react';
import { Button, FormField, Icon, Input, ShopCard, Storefront } from '@restaurant-order/ui';
import { useTerminal } from './TerminalContext';

export const TerminalActivationView: React.FC = () => {
  const { activateTerminal, isLoading, error } = useTerminal();
  const [enrollmentCode, setEnrollmentCode] = useState('');
  const [terminalName, setTerminalName] = useState('');

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollmentCode || !terminalName) return;

    await activateTerminal(enrollmentCode.trim().toUpperCase(), terminalName.trim());
  };

  return (
    <Storefront mark={'Salon\nve mutfak'}>
      <ShopCard maxWidth={440}>
        <div className="ops-lock">
          <div className="ops-lock__head">
            <span className="ops-lock__terminal">
              <Icon name="station" size={16} />
              Yeni cihaz
            </span>
            <h1 className="ops-lock__title">Cihaz Aktivasyonu</h1>
            <p className="ops-lock__lead">
              Bu cihaz henüz bir şube terminali değil. Yönetim panelinde oluşturulan tek kullanımlık kodu girip cihaza bir ad verin.
            </p>
          </div>

          {error && (
            <div role="alert" className="ops-note ops-note--danger">
              <Icon name="alert" size={18} />
              <p className="ops-note__text">{error}</p>
            </div>
          )}

          <form onSubmit={handleActivate} className="ops-stack">
            <FormField id="terminal-activation-code" label="Aktivasyon Kodu" required>
              <Input
                type="text"
                value={enrollmentCode}
                onChange={(e) => setEnrollmentCode(e.target.value.toUpperCase())}
                placeholder="ABCD-1234"
                required
                autoFocus
                autoComplete="off"
                maxLength={12}
                className="ops-code-input"
              />
            </FormField>

            <FormField id="terminal-name" label="Terminal Adı (İstasyon)" required>
              <Input
                type="text"
                value={terminalName}
                onChange={(e) => setTerminalName(e.target.value)}
                placeholder="Örn: Garson istasyonu 1, Bar kasası"
                required
              />
            </FormField>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={isLoading || !enrollmentCode || !terminalName}
              loading={isLoading}
              style={{ width: '100%' }}
            >
              {isLoading ? 'Aktifleştiriliyor…' : 'Terminali Aktifleştir'}
            </Button>
          </form>
        </div>
      </ShopCard>
    </Storefront>
  );
};
