import React from 'react';
import { Button, Icon, ShopCard, Storefront } from '@restaurant-order/ui';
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
    <Storefront mark={'Salon\nve mutfak'}>
      <ShopCard maxWidth={400}>
        <div className="ops-lock">
          <div className="ops-lock__head">
            <span className="ops-lock__terminal">
              <Icon name="lock" size={16} />
              {terminal.terminalName}
            </span>
            <h2 className="ops-lock__title">Terminal Kilitli</h2>
            <p className="ops-lock__lead">Vardiyayı açmak için personel PIN kodunuzu girin.</p>
          </div>

          <PinPad onSubmit={handlePinSubmit} isLoading={isLoading} errorMessage={error} />

          <div className="ops-lock__foot">
            <Button type="button" variant="ghost" size="sm" onClick={deactivateTerminal} disabled={isLoading}>
              Farklı Terminal / Cihazı Sıfırla
            </Button>
          </div>
        </div>
      </ShopCard>
    </Storefront>
  );
};
