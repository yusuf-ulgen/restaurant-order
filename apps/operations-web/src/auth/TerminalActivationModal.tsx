import React, { useState } from 'react';
import { Modal, FormField, Input, Button, Icon } from '@restaurant-order/ui';
import { useTerminal } from './TerminalContext';

interface TerminalActivationModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const TerminalActivationModal: React.FC<TerminalActivationModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { activateTerminal, isLoading, error } = useTerminal();
  const [enrollmentCode, setEnrollmentCode] = useState('');
  const [terminalName, setTerminalName] = useState('');

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollmentCode || !terminalName) return;

    const success = await activateTerminal(enrollmentCode.trim().toUpperCase(), terminalName.trim());
    if (success) {
      onClose();
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Cihaz Aktivasyonu (Terminal Kaydı)"
      description="Yönetici panelinden oluşturulan 8 haneli tek kullanımlık aktivasyon kodunu girin."
      size="sm"
      className="ops-sheet-modal"
    >
      {error && (
        <div role="alert" className="ops-note ops-note--danger" style={{ marginBottom: 'var(--ro-space-4)' }}>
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
            maxLength={12}
            autoComplete="off"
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

        <div className="ops-actions ops-actions--end">
          <Button type="button" variant="outline" size="md" onClick={onClose} disabled={isLoading}>
            İptal
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={isLoading || !enrollmentCode || !terminalName}
          >
            {isLoading ? 'Aktifleştiriliyor…' : 'Terminali Aktifleştir'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
