import React from 'react';
import { FormField, Input } from '@restaurant-order/ui';

export interface ThemeTextHeaderFooter {
  shellTitle: string;
  shellSubtitle: string;
  footerText: string;
}

export interface ThemeTextHeaderFooterFieldsProps {
  values: ThemeTextHeaderFooter;
  onChange: (field: keyof ThemeTextHeaderFooter, value: string) => void;
}

export const ThemeTextHeaderFooterFields: React.FC<ThemeTextHeaderFooterFieldsProps> = ({ values, onChange }) => (
  <fieldset className="adm-fieldset">
    <legend>Başlık ve alt bilgi</legend>
    <p className="adm-fieldset__desc">Uygulamaların üst bilgisinde ve sayfa altında yazan metinler.</p>
    <div className="adm-grid-2">
      <FormField id="shellTitle" label="Üst bilgi başlığı">
        <Input
          value={values.shellTitle}
          onChange={(e) => onChange('shellTitle', e.target.value)}
          placeholder="Restoran Yönetim Paneli"
        />
      </FormField>
      <FormField id="shellSubtitle" label="Üst bilgi alt başlığı">
        <Input
          value={values.shellSubtitle}
          onChange={(e) => onChange('shellSubtitle', e.target.value)}
          placeholder="Şube ve Menü Yönetimi"
        />
      </FormField>
    </div>
    <FormField id="footerText" label="Alt bilgi metni">
      <Input
        value={values.footerText}
        onChange={(e) => onChange('footerText', e.target.value)}
        placeholder="Restoran Sipariş Sistemi"
      />
    </FormField>
  </fieldset>
);
