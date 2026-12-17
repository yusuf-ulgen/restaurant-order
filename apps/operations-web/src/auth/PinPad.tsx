import React, { useState, useEffect } from 'react';
import { Button } from '@restaurant-order/ui';

interface PinPadProps {
  onSubmit: (pin: string) => Promise<void>;
  isLoading?: boolean;
  errorMessage?: string | null;
  onCancel?: () => void;
}

export const PinPad: React.FC<PinPadProps> = ({
  onSubmit,
  isLoading = false,
  errorMessage = null,
  onCancel,
}) => {
  const [pin, setPin] = useState('');

  const handleDigit = (digit: string) => {
    if (pin.length < 4 && !isLoading) {
      setPin((prev) => prev + digit);
    }
  };

  const handleDelete = () => {
    if (!isLoading) {
      setPin((prev) => prev.slice(0, -1));
    }
  };

  const handleClear = () => {
    if (!isLoading) {
      setPin('');
    }
  };

  useEffect(() => {
    if (pin.length === 4) {
      onSubmit(pin).then(() => {
        setPin('');
      });
    }
  }, [pin, onSubmit]);

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', maxWidth: '320px', margin: '0 auto' }}>
      <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.25rem', fontWeight: 600 }}>Personel PIN Girişi</h3>
      <p style={{ margin: '0 0 1.5rem 0', color: 'var(--ro-color-text-muted)', fontSize: '0.875rem' }}>
        4 haneli hızlı geçiş kodunuzu tuşlayın.
      </p>

      {/* 4-dot Visual Indicator */}
      <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem' }}>
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            style={{
              width: '18px',
              height: '18px',
              borderRadius: '50%',
              backgroundColor: index < pin.length ? 'var(--ro-color-primary)' : 'var(--ro-color-border)',
              border: '2px solid',
              borderColor: index < pin.length ? 'var(--ro-color-primary)' : 'var(--ro-color-border-strong)',
              transition: 'all 0.15s ease-in-out',
            }}
          />
        ))}
      </div>

      {errorMessage && (
        <div
          role="alert"
          style={{
            padding: '0.5rem 0.75rem',
            marginBottom: '1rem',
            backgroundColor: 'var(--ro-color-error-subtle)',
            color: 'var(--ro-color-error-text)',
            borderRadius: '0.375rem',
            fontSize: '0.875rem',
            textAlign: 'center',
            width: '100%',
          }}
        >
          {errorMessage}
        </div>
      )}

      {/* Numeric Keypad Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: '0.75rem',
          width: '100%',
          marginBottom: '1rem',
        }}
      >
        {digits.map((d) => (
          <Button
            key={d}
            type="button"
            variant="outline"
            size="lg"
            onClick={() => handleDigit(d)}
            disabled={isLoading || pin.length >= 4}
            style={{ fontSize: '1.375rem', height: '56px', fontWeight: 700, backgroundColor: 'var(--ro-color-primary-subtle)', borderColor: 'var(--ro-color-border-strong)' }}
          >
            {d}
          </Button>
        ))}

        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={handleClear}
          disabled={isLoading || pin.length === 0}
          style={{ fontSize: '0.875rem', height: '56px' }}
        >
          Temizle
        </Button>

        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={() => handleDigit('0')}
          disabled={isLoading || pin.length >= 4}
          style={{ fontSize: '1.375rem', height: '56px', fontWeight: 700, backgroundColor: 'var(--ro-color-primary-subtle)', borderColor: 'var(--ro-color-border-strong)' }}
        >
          0
        </Button>

        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={handleDelete}
          disabled={isLoading || pin.length === 0}
          style={{ fontSize: '1.25rem', height: '56px' }}
          aria-label="Sil"
        >
          ⌫
        </Button>
      </div>

      {onCancel && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onCancel}
          disabled={isLoading}
          style={{ width: '100%' }}
        >
          İptal
        </Button>
      )}
    </div>
  );
};
