import React from 'react';
import { Badge, Button, ShopCard, Storefront } from '@restaurant-order/ui';
import { TerminalContextDto } from '@restaurant-order/contracts';
import { PinPad } from './PinPad';
import { useTerminal } from './TerminalContext';

interface PinPadViewProps {
  terminal: TerminalContextDto;
}

export const PinPadView: React.FC<PinPadViewProps> = ({ terminal }) => {
  const { loginWithPin, deactivateTerminal, isLoading, error } = useTerminal();

  const handlePinSubmit = async (pin: string) => {
    await loginWithPin(pin);
  };

  return (
    <Storefront>
      <ShopCard sign="🔒" maxWidth={380}>
        <div style={{ marginBottom: '1rem', textAlign: 'center' }}>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <Badge variant="primary">{terminal.terminalName}</Badge>
            <Badge variant="neutral">Aktif Terminal</Badge>
          </div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: '0 0 0.25rem 0' }}>
            Terminal Kilitli
          </h2>
          <p style={{ color: 'var(--ro-color-text-muted)', fontSize: '0.875rem', margin: 0 }}>
            İşlem yapmak için 4 haneli personel PIN kodunuzu girin.
          </p>
        </div>

        <PinPad
          onSubmit={handlePinSubmit}
          isLoading={isLoading}
          errorMessage={error}
        />

        <div style={{ marginTop: '1.5rem', borderTop: '1px solid var(--ro-color-border)', paddingTop: '1rem', textAlign: 'center' }}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={deactivateTerminal}
            disabled={isLoading}
            style={{ color: 'var(--ro-color-text-muted)', fontSize: '0.75rem' }}
          >
            Farklı Terminal / Cihazı Sıfırla
          </Button>
        </div>
      </ShopCard>
    </Storefront>
  );
};
