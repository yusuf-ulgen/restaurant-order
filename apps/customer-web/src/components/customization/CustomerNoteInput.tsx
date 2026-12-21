import React from 'react';
import { CUSTOMER_NOTE_MAX_LENGTH } from '@restaurant-order/contracts';
import { stripControlCharacters } from '../../utils/customizationUtils';

export interface CustomerNoteInputProps {
  note: string;
  onChangeNote: (note: string) => void;
}

export const CustomerNoteInput: React.FC<CustomerNoteInputProps> = ({
  note,
  onChangeNote,
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const sanitized = stripControlCharacters(e.target.value);
    if (sanitized.length <= CUSTOMER_NOTE_MAX_LENGTH) {
      onChangeNote(sanitized);
    }
  };

  const charCount = note.length;

  return (
    <div className="cw-field" data-testid="customer-note-section">
      <div className="cw-field__head">
        <label htmlFor="customer-item-note">Mutfağa not</label>
        <span
          className="cw-field__count"
          data-full={charCount >= CUSTOMER_NOTE_MAX_LENGTH}
          data-testid="customer-note-counter"
        >
          {charCount} / {CUSTOMER_NOTE_MAX_LENGTH}
        </span>
      </div>
      <textarea
        id="customer-item-note"
        name="customerNote"
        className="cw-textarea"
        rows={2}
        value={note}
        onChange={handleChange}
        maxLength={CUSTOMER_NOTE_MAX_LENGTH}
        placeholder="İsteğe bağlı. Örn: sosu ayrı, acısız olsun"
        data-testid="customer-note-input"
      />
    </div>
  );
};
