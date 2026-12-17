import React, { useState } from 'react';
import { Button } from '@restaurant-order/ui';
import { useIdempotentKey } from '../billing/useIdempotentKey';
import { printBill, printRequestError } from './api';

export const PrintBillButton: React.FC<{ branchId: string; sessionId: string }> = ({ branchId, sessionId }) => {
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const { keyFor, reset } = useIdempotentKey();

  const handlePrint = async () => {
    setIsBusy(true);
    setMessage(null);
    try {
      await printBill(branchId, sessionId, keyFor(sessionId));
      reset();
      setMessage({ text: 'Hesap yazdırılıyor.', isError: false });
    } catch (err) {
      setMessage({ text: printRequestError(err), isError: true });
    }
    setIsBusy(false);
  };

  return (
    <div>
      <Button variant="outline" loading={isBusy} disabled={isBusy} onClick={() => void handlePrint()} style={{ minHeight: '44px', width: '100%' }}>Hesabı Yazdır</Button>
      {message && <p role={message.isError ? 'alert' : 'status'} style={{ margin: '6px 0 0', color: message.isError ? 'var(--ro-color-error-text)' : 'var(--ro-color-success-text)' }}>{message.text}</p>}
    </div>
  );
};
