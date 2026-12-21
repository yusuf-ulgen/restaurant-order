import React, { useState } from 'react';
import {
  StaffOrderItemDto,
  StaffOrderResponseDto,
  CancelOrderItemRequest,
} from '@restaurant-order/contracts';
import { Button, Icon } from '@restaurant-order/ui';
import { cancelStaffOrderItem, ApiError } from './api';
import { TerminalContextValue } from '../auth/TerminalContext';
import { SupervisorSelect } from '../auth/SupervisorSelect';

export interface CancelItemModalProps {
  isOpen: boolean;
  branchId: string;
  sessionId: string;
  order: StaffOrderResponseDto;
  item: StaffOrderItemDto;
  terminalContext: TerminalContextValue;
  onClose: () => void;
  onItemCancelled: (updatedOrder: StaffOrderResponseDto) => void;
}

const COMMON_REASONS = [
  'Müşteri vazgeçti',
  'Hatalı sipariş girişi',
  'Alerjen / Özel istek değişikliği',
  'Masa değişikliği',
  'Hazırlanma süresi gecikti',
];

export const CancelItemModal: React.FC<CancelItemModalProps> = ({
  isOpen,
  branchId,
  sessionId,
  order,
  item,
  terminalContext,
  onClose,
  onItemCancelled,
}) => {
  const currentRole = terminalContext.staffUser?.role;
  const isDirectManager = currentRole === 'BranchManager' || currentRole === 'RestaurantAdmin';

  const isPrePrep = item.status === 'Submitted';
  const requiresSupervisor = !isPrePrep && !isDirectManager;

  const [selectedReason, setSelectedReason] = useState<string>(COMMON_REASONS[0] || 'Müşteri vazgeçti');
  const [customReason, setCustomReason] = useState<string>('');
  const [supervisorUserId, setSupervisorUserId] = useState<string>('');
  const [supervisorPin, setSupervisorPin] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  // "Diğer" seçildiğinde yalnızca yazılan özel gerekçe geçerlidir; boşsa denetim kaydına anlamsız
  // "other" değeri gönderilmez. Hazır gerekçe seçiliyken eski özel metin de kullanılmaz.
  const finalReason = selectedReason === 'other' ? customReason.trim() : selectedReason;

  const handleCancel = async () => {
    if (!finalReason) {
      setErrorMessage('Lütfen bir iptal gerekçesi belirtin.');
      return;
    }

    if (requiresSupervisor) {
      if (!supervisorUserId.trim()) {
        setErrorMessage('Lütfen onay verecek müdürü seçin.');
        return;
      }
      if (supervisorPin.length !== 4) {
        setErrorMessage('Lütfen 4 haneli yönetici PIN kodunu girin.');
        return;
      }
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const payload: CancelOrderItemRequest = {
        reason: finalReason,
        concurrencyToken: order.concurrencyToken,
      };

      if (requiresSupervisor) {
        payload.supervisorUserId = supervisorUserId.trim();
        payload.supervisorPin = supervisorPin.trim();
      }

      const updatedOrder = await cancelStaffOrderItem(
        branchId,
        sessionId,
        order.id,
        item.id,
        payload,
        order.concurrencyToken
      );

      // PIN memory'den anında temizlenir (güvenlik kuralı)
      setSupervisorPin('');
      setSupervisorUserId('');

      onItemCancelled(updatedOrder);
      onClose();
    } catch (err: unknown) {
      const apiErr = err as ApiError;
      if (apiErr.status === 409) {
        setErrorMessage(
          'Sipariş durumu başka bir işlem tarafından güncellenmiş (Hazırlığa alınmış veya değiştirilmiş olabilir). Lütfen ekranı yenileyiniz.'
        );
      } else if (apiErr.status === 403) {
        setErrorMessage(
          requiresSupervisor
            ? 'Yönetici doğrulaması başarısız: Geçersiz PIN veya yetkisiz yönetici kimliği.'
            : 'Bu kalemi iptal etme yetkiniz bulunmamaktadır.'
        );
      } else {
        setErrorMessage(apiErr.detail || apiErr.message || 'İptal işlemi sırasında hata oluştu.');
      }
      // Hata durumunda da PIN temizlenir
      setSupervisorPin('');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div role="dialog" aria-labelledby="cancel-item-modal-title" aria-modal="true" className="ops-backdrop ops-backdrop--center">
      <div className="ops-panel ops-panel--center">
        <div className="ops-panel__header">
          <div style={{ minWidth: 0 }}>
            <h3 id="cancel-item-modal-title" className="ops-panel__title">
              {isPrePrep ? 'Kalem İptali (Hazırlık Öncesi)' : 'Yönetici Kalem İptali (Supervisor Void)'}
            </h3>
            <p className="ops-panel__meta">
              {item.quantity}x {item.itemName} (Durum: {item.status})
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Kapat" className="ops-close">
            <Icon name="close" size={22} />
          </button>
        </div>

        <div className="ops-panel__body">
          <div className="ops-field">
            <label htmlFor="cancel-reason-select" className="ops-label">
              İptal Gerekçesi:
            </label>
            <select
              id="cancel-reason-select"
              className="ops-input"
              value={selectedReason}
              onChange={(e) => setSelectedReason(e.target.value)}
            >
              {COMMON_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              <option value="other">Diğer (özel gerekçe)</option>
            </select>

            {selectedReason === 'other' && (
              <input
                type="text"
                className="ops-input"
                aria-label="Özel gerekçe"
                placeholder="Özel gerekçe giriniz..."
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
              />
            )}
          </div>

          {requiresSupervisor && (
            <div className="ops-approval">
              <p className="ops-message" style={{ display: 'flex', gap: 'var(--ro-space-2)', color: 'var(--ro-color-warning-text)' }}>
                <Icon name="alert" size={18} />
                Kalem hazırlıkta veya hazır olduğu için yönetici onayı gerekir.
              </p>

              <div className="ops-field">
                <label htmlFor="supervisor-user-id" className="ops-label">
                  Onay Verecek Müdür:
                </label>
                <SupervisorSelect id="supervisor-user-id" branchId={branchId} value={supervisorUserId} onChange={setSupervisorUserId} />
              </div>

              <div className="ops-field">
                <label htmlFor="supervisor-pin-input" className="ops-label">
                  Yönetici PIN (4 hane):
                </label>
                <input
                  id="supervisor-pin-input"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={4}
                  placeholder="••••"
                  className="ops-input ops-input--pin"
                  value={supervisorPin}
                  onChange={(e) => setSupervisorPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                />
              </div>
            </div>
          )}

          {errorMessage && (
            <div role="alert" className="ops-note ops-note--danger">
              <Icon name="alert" size={18} />
              <p className="ops-note__text">{errorMessage}</p>
            </div>
          )}
        </div>

        <div className="ops-panel__footer" style={{ justifyContent: 'flex-end' }}>
          <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="button" variant="danger" disabled={isSubmitting} onClick={handleCancel}>
            {isSubmitting ? 'İptal ediliyor…' : 'Kalemi İptal Et'}
          </Button>
        </div>
      </div>
    </div>
  );
};
