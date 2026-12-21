import React, { useState, useEffect } from 'react';
import { Button, Icon, Input, Switch, Badge, FormError } from '@restaurant-order/ui';
import {
  BranchOperatingHoursContract,
  OperatingDayScheduleContract,
  UpdateBranchOperatingHoursRequest,
} from '@restaurant-order/contracts';

const DAY_NAMES: { [key: number]: string } = {
  1: 'Pazartesi',
  2: 'Salı',
  3: 'Çarşamba',
  4: 'Perşembe',
  5: 'Cuma',
  6: 'Cumartesi',
  0: 'Pazar',
};

// Display sequence starting Monday to Sunday
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export interface BranchOperatingHoursFormProps {
  operatingHours: BranchOperatingHoursContract;
  isSubmitting: boolean;
  onSave: (payload: UpdateBranchOperatingHoursRequest) => Promise<void>;
  onReset: () => void;
  onHasUnsavedChanges?: (hasChanges: boolean) => void;
}

export const BranchOperatingHoursForm: React.FC<BranchOperatingHoursFormProps> = ({
  operatingHours,
  isSubmitting,
  onSave,
  onReset,
  onHasUnsavedChanges,
}) => {
  const [days, setDays] = useState<OperatingDayScheduleContract[]>(() =>
    JSON.parse(JSON.stringify(operatingHours.days))
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setDays(JSON.parse(JSON.stringify(operatingHours.days)));
    setValidationError(null);
  }, [operatingHours]);

  const hasChanges =
    JSON.stringify(days) !== JSON.stringify(operatingHours.days);

  useEffect(() => {
    onHasUnsavedChanges?.(hasChanges);
  }, [hasChanges, onHasUnsavedChanges]);

  const handleToggleClosed = (dayOfWeek: number, isClosed: boolean) => {
    setDays((prev) =>
      prev.map((d) => {
        if (d.dayOfWeek === dayOfWeek) {
          return {
            ...d,
            isClosed,
            slots: isClosed
              ? []
              : d.slots.length > 0
              ? d.slots
              : [{ openTime: '09:00', closeTime: '22:00' }],
          };
        }
        return d;
      })
    );
  };

  const handleSlotChange = (
    dayOfWeek: number,
    index: number,
    field: 'openTime' | 'closeTime',
    val: string
  ) => {
    setDays((prev) =>
      prev.map((d) => {
        if (d.dayOfWeek === dayOfWeek) {
          const current = d.slots[index];
          if (!current) return d;
          const openTime = field === 'openTime' ? val : current.openTime;
          const closeTime = field === 'closeTime' ? val : current.closeTime;
          const newSlots = [...d.slots];
          newSlots[index] = {
            openTime,
            closeTime,
            isOvernight: closeTime < openTime,
          };
          return { ...d, slots: newSlots };
        }
        return d;
      })
    );
  };

  const handleAddSlot = (dayOfWeek: number) => {
    setDays((prev) =>
      prev.map((d) => {
        if (d.dayOfWeek === dayOfWeek) {
          return {
            ...d,
            slots: [...d.slots, { openTime: '18:00', closeTime: '23:00' }],
          };
        }
        return d;
      })
    );
  };

  const handleRemoveSlot = (dayOfWeek: number, index: number) => {
    setDays((prev) =>
      prev.map((d) => {
        if (d.dayOfWeek === dayOfWeek) {
          const newSlots = d.slots.filter((_, i) => i !== index);
          return {
            ...d,
            slots: newSlots,
            isClosed: newSlots.length === 0 ? true : d.isClosed,
          };
        }
        return d;
      })
    );
  };

  const validate = (): boolean => {
    setValidationError(null);

    const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

    for (const day of days) {
      if (!day.isClosed) {
        if (day.slots.length === 0) {
          setValidationError(`${DAY_NAMES[day.dayOfWeek]} açık olarak işaretlenmiş ancak çalışma saati girilmemiş.`);
          return false;
        }

        for (const slot of day.slots) {
          if (!timeRegex.test(slot.openTime) || !timeRegex.test(slot.closeTime)) {
            setValidationError(`${DAY_NAMES[day.dayOfWeek]} için saatler HH:mm formatında olmalıdır.`);
            return false;
          }
          if (slot.openTime === slot.closeTime) {
            setValidationError(`${DAY_NAMES[day.dayOfWeek]} için başlangıç ve bitiş saati aynı olamaz (${slot.openTime}).`);
            return false;
          }
        }
      } else {
        if (day.slots.length > 0) {
          setValidationError(`${DAY_NAMES[day.dayOfWeek]} kapalı olarak ayarlanmışken saat aralığı içeremez.`);
          return false;
        }
      }
    }

    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    const payload: UpdateBranchOperatingHoursRequest = {
      days: days.map((d) => ({
        dayOfWeek: d.dayOfWeek,
        isClosed: d.isClosed,
        slots: d.slots.map((s) => ({ openTime: s.openTime, closeTime: s.closeTime })),
      })),
      concurrencyToken: operatingHours.concurrencyToken,
    };

    await onSave(payload);
  };

  const sortedDays = [...days].sort(
    (a, b) => DAY_ORDER.indexOf(a.dayOfWeek) - DAY_ORDER.indexOf(b.dayOfWeek)
  );

  return (
    <form onSubmit={handleSubmit} noValidate data-testid="branch-operating-hours-form" className="adm-form" style={{ maxWidth: 'none', gap: 'var(--ro-space-5)' }}>
      {(hasChanges || validationError) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ro-space-3)' }}>
          {hasChanges && <div><Badge variant="warning">Kaydedilmemiş çalışma saati değişiklikleri var</Badge></div>}
          {validationError && <FormError id="hours-form-error">{validationError}</FormError>}
        </div>
      )}

      <p className="adm-muted">Bir günü kapatmak için anahtarı kapatın. Gece yarısını geçen aralıklar ertesi güne sayılır; gün içinde birden çok aralık tanımlayabilirsiniz.</p>

      <ul className="adm-list" aria-label="Haftalık çalışma takvimi">
        {sortedDays.map((day) => {
          const dayName = DAY_NAMES[day.dayOfWeek] || `Gün ${day.dayOfWeek}`;

          return (
            <li key={day.dayOfWeek} data-testid={`day-row-${day.dayOfWeek}`} className="adm-hours-row">
              <div className="adm-hours-row__day">
                <span className="adm-hours-row__name">{dayName}</span>
                {day.isClosed ? <Badge variant="neutral">Kapalı</Badge> : <Badge variant="success">Açık</Badge>}
              </div>

              <div className="adm-hours-row__slots">
                {day.isClosed ? (
                  <span className="adm-muted">Bu gün sipariş alınmaz.</span>
                ) : (
                  <>
                    {day.slots.map((slot, idx) => {
                      const isOvernight = slot.closeTime < slot.openTime;

                      return (
                        <div key={idx} data-testid={`slot-${day.dayOfWeek}-${idx}`} className="adm-hours-slot">
                          <Input
                            type="time"
                            aria-label={`${dayName} açılış saati`}
                            data-testid={`input-open-${day.dayOfWeek}-${idx}`}
                            value={slot.openTime}
                            onChange={(e) => handleSlotChange(day.dayOfWeek, idx, 'openTime', e.target.value)}
                            style={{ width: 'var(--adm-hours-time-width, 128px)', fontVariantNumeric: 'tabular-nums' }}
                          />
                          <span aria-hidden="true" className="adm-muted">ile</span>
                          <Input
                            type="time"
                            aria-label={`${dayName} kapanış saati`}
                            data-testid={`input-close-${day.dayOfWeek}-${idx}`}
                            value={slot.closeTime}
                            onChange={(e) => handleSlotChange(day.dayOfWeek, idx, 'closeTime', e.target.value)}
                            style={{ width: 'var(--adm-hours-time-width, 128px)', fontVariantNumeric: 'tabular-nums' }}
                          />
                          {isOvernight && (
                            <Badge variant="warning" data-testid={`overnight-badge-${day.dayOfWeek}-${idx}`}>
                              Gece Yarısını Geçer (Ertesi Gün)
                            </Badge>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`${dayName} aralığını sil`}
                            data-testid={`btn-remove-slot-${day.dayOfWeek}-${idx}`}
                            onClick={() => handleRemoveSlot(day.dayOfWeek, idx)}
                          >
                            <Icon name="trash" size={16} />
                          </Button>
                        </div>
                      );
                    })}
                    <div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-testid={`btn-add-slot-${day.dayOfWeek}`}
                        onClick={() => handleAddSlot(day.dayOfWeek)}
                      >
                        <Icon name="plus" size={16} /> Aralık ekle
                      </Button>
                    </div>
                  </>
                )}
              </div>

              <Switch
                checked={!day.isClosed}
                data-testid={`switch-open-${day.dayOfWeek}`}
                onCheckedChange={(isOpen) => handleToggleClosed(day.dayOfWeek, !isOpen)}
                label={`${dayName} açık`}
              />
            </li>
          );
        })}
      </ul>

      <div className="adm-form-actions">
        <Button type="button" variant="outline" onClick={onReset} disabled={isSubmitting || !hasChanges}>
          Sıfırla
        </Button>
        <Button type="submit" variant="primary" loading={isSubmitting} disabled={isSubmitting} data-testid="btn-save-hours">
          Çalışma Saatlerini Kaydet
        </Button>
      </div>
    </form>
  );
};
