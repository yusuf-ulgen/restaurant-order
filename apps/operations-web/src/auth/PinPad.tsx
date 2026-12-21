import React, { useState, useEffect } from 'react';
import { Button, Icon } from '@restaurant-order/ui';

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
  const isFull = pin.length >= 4;

  return (
    <div className="ops-pin">
      <h3 className="ops-pin__title">Personel PIN Girişi</h3>
      <p className="ops-pin__lead">4 haneli hızlı geçiş kodunuzu tuşlayın.</p>

      <div className="ops-pin__slots" aria-hidden="true">
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className="ops-pin__slot" data-filled={index < pin.length} />
        ))}
      </div>
      <span aria-live="polite" className="ops-visually-hidden">{`${pin.length} / 4 hane girildi`}</span>

      {errorMessage && (
        <div role="alert" className="ops-note ops-note--danger">
          <Icon name="alert" size={18} />
          <p className="ops-note__text">{errorMessage}</p>
        </div>
      )}

      <div className="ops-pin__pad">
        {digits.map((d) => (
          <button
            key={d}
            type="button"
            className="ops-pin__key ops-pin__key--digit"
            onClick={() => handleDigit(d)}
            disabled={isLoading || isFull}
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          className="ops-pin__key ops-pin__key--aux"
          onClick={handleClear}
          disabled={isLoading || pin.length === 0}
        >
          Temizle
        </button>
        <button
          type="button"
          className="ops-pin__key ops-pin__key--digit"
          onClick={() => handleDigit('0')}
          disabled={isLoading || isFull}
        >
          0
        </button>
        <button
          type="button"
          className="ops-pin__key ops-pin__key--aux"
          onClick={handleDelete}
          disabled={isLoading || pin.length === 0}
          aria-label="Sil"
        >
          <Icon name="arrowLeft" size={24} />
        </button>
      </div>

      {onCancel && (
        <Button type="button" variant="ghost" onClick={onCancel} disabled={isLoading} style={{ width: '100%', minHeight: '44px' }}>
          İptal
        </Button>
      )}
    </div>
  );
};
