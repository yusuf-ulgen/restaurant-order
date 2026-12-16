import React, { useEffect, useState } from 'react';
import { fetchWithCsrf, SupervisorDto } from '@restaurant-order/contracts';
import { Select } from '@restaurant-order/ui';
import { handleResponse } from '../floor/api';

export interface SupervisorSelectProps {
  branchId: string;
  value: string;
  onChange: (userId: string) => void;
  id?: string;
  'aria-describedby'?: string;
}

/** Onay verecek müdürü adıyla seçtirir. Yalnızca PIN'i tanımlı, etkin müdürler listelenir. */
export const SupervisorSelect: React.FC<SupervisorSelectProps> = ({ branchId, value, onChange, ...field }) => {
  const [supervisors, setSupervisors] = useState<SupervisorDto[] | null>(null);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchWithCsrf(`/api/v1/staff/branches/${branchId}/supervisors`, { signal: controller.signal })
      .then((res) => handleResponse<SupervisorDto[]>(res))
      .then((list) => setSupervisors(Array.isArray(list) ? list : []))
      .catch(() => {
        if (!controller.signal.aborted) setHasError(true);
      });
    return () => controller.abort();
  }, [branchId]);

  const placeholder = hasError ? 'Müdür listesi alınamadı' : !supervisors ? 'Yükleniyor…' : supervisors.length === 0 ? "PIN'i tanımlı müdür yok" : 'Müdür seçin';
  return (
    <Select
      {...field} value={value} disabled={!supervisors?.length} onChange={(e) => onChange(e.target.value)}
      options={[{ value: '', label: placeholder }, ...(supervisors ?? []).map((s) => ({ value: s.userId, label: s.displayName }))]}
    />
  );
};
