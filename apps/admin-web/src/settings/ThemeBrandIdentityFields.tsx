import React from 'react';
import { FormField, Input } from '@restaurant-order/ui';

export interface ThemeBrandIdentity {
  displayName: string;
  logoUrl: string;
  faviconUrl: string;
}

export interface ThemeBrandIdentityFieldsProps {
  values: ThemeBrandIdentity;
  onChange: (field: keyof ThemeBrandIdentity, value: string) => void;
}

export const ThemeBrandIdentityFields: React.FC<ThemeBrandIdentityFieldsProps> = ({ values, onChange }) => (
  <fieldset className="adm-fieldset">
    <legend>Marka</legend>
    <p className="adm-fieldset__desc">Müşteri menüsünde, fişlerde ve yönetim panelinde görünen ad ve logo.</p>
    <FormField id="displayName" label="Marka Görünen Adı" required>
      <Input
        value={values.displayName}
        onChange={(e) => onChange('displayName', e.target.value)}
        placeholder="Restoran Marka Adı"
        required
      />
    </FormField>
    <div className="adm-grid-2">
      <FormField id="logoUrl" label="Logo URL (HTTPS veya /...)" description="Kare, en az 128 piksel">
        <Input
          value={values.logoUrl}
          onChange={(e) => onChange('logoUrl', e.target.value)}
          placeholder="https://cdn.example.com/logo.png"
        />
      </FormField>
      <FormField id="faviconUrl" label="Favicon URL" description="Tarayıcı sekmesindeki küçük simge">
        <Input
          value={values.faviconUrl}
          onChange={(e) => onChange('faviconUrl', e.target.value)}
          placeholder="/favicon.ico"
        />
      </FormField>
    </div>
  </fieldset>
);
