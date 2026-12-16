import { expect } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';

/**
 * Düğmeye ancak etkin olunca basar. Sipariş düğmeleri menü yenilenirken veya istek sürerken kilitlidir;
 * kilitliyken yapılan tıklama yok sayılır ve test yavaş makinede rastgele düşer.
 */
export async function clickWhenEnabled(testId: string): Promise<void> {
  await waitFor(() => {
    expect((screen.getByTestId(testId) as HTMLButtonElement).disabled).toBe(false);
  });
  fireEvent.click(screen.getByTestId(testId));
}
