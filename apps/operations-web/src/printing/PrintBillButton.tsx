import React, { useState } from 'react';
import { Button, Icon } from '@restaurant-order/ui';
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
      <Button variant="outline" loading={isBusy} disabled={isBusy} onClick={() => void handlePrint()} style={{ minHeight: '44px', width: '100%' }}>
        {!isBusy && <Icon name="printer" size={18} />}
        Hesabı Yazdır
      </Button>
      {message && (
        <p role={message.isError ? 'alert' : 'status'} className={`ops-message ${message.isError ? 'ops-message--error' : 'ops-message--success'}`} style={{ marginTop: 'var(--ro-space-2)' }}>
          {message.text}
        </p>
      )}
    </div>
  );
};
