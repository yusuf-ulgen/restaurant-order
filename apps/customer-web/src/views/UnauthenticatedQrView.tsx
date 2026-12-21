import React, { useState } from 'react';
import { Button, Icon, Input, FormField, ShopCard } from '@restaurant-order/ui';

export interface UnauthenticatedQrViewProps {
  onTokenSubmit?: (token: string) => void;
}

export const UnauthenticatedQrView: React.FC<UnauthenticatedQrViewProps> = ({
  onTokenSubmit,
}) => {
  const [manualToken, setManualToken] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (manualToken.trim() && onTokenSubmit) {
      onTokenSubmit(manualToken.trim());
    }
  };

  return (
    <div style={{ width: '100%', maxWidth: '440px' }} data-testid="unauthenticated-qr-view">
      <ShopCard maxWidth={440}>
        <div className="cw-landing">
          <h2>Masadaki QR Kodu Okutun</h2>
          <p className="cw-muted">
            Telefonunuzun kamerasını masadaki koda tutun. Menü açılır, siparişiniz doğrudan bu masaya gelir.
          </p>
          <ul className="cw-landing__steps">
            <li><Icon name="qr" size={20} />Kamerayı açın ve koda tutun.</li>
            <li><Icon name="utensils" size={20} />Menüden seçin, sepete ekleyin.</li>
            <li><Icon name="serviceBell" size={20} />Garson, su veya hesabı tek dokunuşla isteyin.</li>
          </ul>

          {onTokenSubmit && (
            <form onSubmit={handleSubmit} style={{ marginTop: 'var(--ro-space-6)' }}>
              <FormField label="veya Test QR Kodu Girin" id="manual-qr-token">
                <Input
                  id="manual-qr-token"
                  placeholder="Örn: test-qr-token"
                  value={manualToken}
                  onChange={(e) => setManualToken(e.target.value)}
                />
              </FormField>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="cw-block"
                disabled={!manualToken.trim()}
              >
                Giriş Yap
              </Button>
            </form>
          )}
        </div>
      </ShopCard>
    </div>
  );
};
