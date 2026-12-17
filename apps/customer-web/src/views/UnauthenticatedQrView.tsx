import React, { useState } from 'react';
import { Button, Input, FormField, ShopCard } from '@restaurant-order/ui';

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
    <div
      style={{ width: '100%', maxWidth: '440px' }}
      data-testid="unauthenticated-qr-view"
    >
      <ShopCard sign="🍽️" maxWidth={440} hasAwning={false}>
        <h2 className="customer-card-title customer-landing-title">Masadaki QR Kodu Okutun</h2>
        <p className="customer-card-text" style={{ textAlign: 'center' }}>
          Sipariş vermek, menüyü incelemek ve masanıza servis çağırmak için masanızda bulunan
          QR kodu telefonunuzun kamerasıyla tarayın.
        </p>

        {onTokenSubmit && (
          <form onSubmit={handleSubmit} style={{ marginTop: 'var(--ro-space-4)' }}>
            <FormField label="veya Test QR Kodu Girin" id="manual-qr-token">
              <Input
                id="manual-qr-token"
                placeholder="Örn: test-qr-token"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
              />
            </FormField>
            <div style={{ marginTop: 'var(--ro-space-3)' }}>
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={!manualToken.trim()}
              >
                Giriş Yap
              </Button>
            </div>
          </form>
        )}
      </ShopCard>
    </div>
  );
};
