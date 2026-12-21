import React from 'react';
import { FormField, Input } from '@restaurant-order/ui';

export interface ThemeColors {
  primaryColor: string;
  primaryHoverColor: string;
  secondaryColor: string;
  accentColor: string;
  surfaceColor: string;
  backgroundColor: string;
}

export interface ThemeColorFieldsProps {
  colors: ThemeColors;
  onChange: (field: keyof ThemeColors, value: string) => void;
}

const FIELDS: { key: keyof ThemeColors; label: string; description: string }[] = [
  { key: 'primaryColor', label: 'Ana renk', description: 'Düğmeler, bağlantılar ve seçili öğeler' },
  { key: 'primaryHoverColor', label: 'Ana renk (üzerine gelince)', description: 'Ana rengin bir ton koyusu' },
  { key: 'secondaryColor', label: 'İkincil renk', description: 'Yardımcı göstergeler' },
  { key: 'accentColor', label: 'Vurgu rengi', description: 'Yalnızca dikkat isteyen anlar: çağrı, yeni sipariş' },
  { key: 'surfaceColor', label: 'Yüzey', description: 'Kartlar ve formların zemini' },
  { key: 'backgroundColor', label: 'Sayfa zemini', description: 'Yüzeylerin arkasındaki zemin' },
];

const HEX = /^#[0-9a-fA-F]{6}$/;

export const ThemeColorFields: React.FC<ThemeColorFieldsProps> = ({ colors, onChange }) => (
  <fieldset className="adm-fieldset">
    <legend>Renkler</legend>
    <p className="adm-fieldset__desc">Altı haneli hex değeri yazın (ör. #rrggbb) veya renk kutusundan seçin. Kontrast düşükse metin okunmaz; önizlemeden denetleyin.</p>
    <div className="adm-grid-2">
      {FIELDS.map(({ key, label, description }) => (
        <div key={key} className="adm-color-field">
          {HEX.test(colors[key]) ? (
            <input
              type="color"
              className="adm-color-swatch"
              value={colors[key].toLowerCase()}
              onChange={(e) => onChange(key, e.target.value)}
              aria-label={`${label} seçici`}
            />
          ) : (
            <span className="adm-color-swatch adm-color-swatch--empty" aria-hidden="true" />
          )}
          <FormField id={key} label={label} description={description} required style={{ flex: 1, marginBottom: 0 }}>
            <Input
              value={colors[key]}
              onChange={(e) => onChange(key, e.target.value)}
              placeholder="#rrggbb"
              spellCheck={false}
              required
              style={{ fontFamily: 'var(--ro-font-mono)', fontSize: 'var(--ro-font-size-sm)' }}
            />
          </FormField>
        </div>
      ))}
    </div>
  </fieldset>
);
