import React from 'react';

export interface LiveThemePreviewProps {
  backgroundColor: string;
  surfaceColor: string;
  primaryColor: string;
  accentColor: string;
  logoUrl?: string;
  shellTitle?: string;
  displayName?: string;
  shellSubtitle?: string;
  footerBranchInfo?: string;
  footerText?: string;
}

/**
 * Temanın küçük ölçekli kabuk önizlemesi. Kullanıcının seçtiği renkler dışında
 * her renk tasarım belirteçlerinden gelir; sabit hex yoktur.
 */
export const LiveThemePreview: React.FC<LiveThemePreviewProps> = ({
  backgroundColor,
  surfaceColor,
  primaryColor,
  accentColor,
  logoUrl,
  shellTitle,
  displayName,
  shellSubtitle,
  footerBranchInfo,
  footerText,
}) => {
  const title = shellTitle || displayName || 'Restoran Yönetim Paneli';
  const initial = (displayName || shellTitle || 'R').trim().charAt(0).toLocaleUpperCase('tr-TR');

  return (
    <div data-testid="branding-preview" className="adm-theme-preview" style={{ backgroundColor }}>
      <div className="adm-theme-preview__bar ro-on-chrome">
        {logoUrl ? (
          <img src={logoUrl} alt="Logo" className="adm-theme-preview__logo" />
        ) : (
          <span className="adm-theme-preview__mark ro-figure" style={{ backgroundColor: primaryColor }} aria-hidden="true">
            {initial}
          </span>
        )}
        <div style={{ minWidth: 0 }}>
          <div className="adm-theme-preview__title">{title}</div>
          {shellSubtitle && <div className="adm-theme-preview__subtitle">{shellSubtitle}</div>}
        </div>
      </div>

      <div className="adm-theme-preview__body">
        <div className="adm-theme-preview__surface" style={{ backgroundColor: surfaceColor }}>
          <span className="adm-theme-preview__label">Bugünkü satış</span>
          <span className="ro-figure adm-theme-preview__figure">₺18.420</span>
          <div className="adm-theme-preview__actions">
            <button type="button" tabIndex={-1} className="adm-theme-preview__primary" style={{ backgroundColor: primaryColor }}>
              Ana düğme
            </button>
            <span className="adm-theme-preview__accent" style={{ backgroundColor: accentColor }}>
              Vurgu
            </span>
          </div>
        </div>
      </div>

      <div className="adm-theme-preview__footer" style={{ backgroundColor: surfaceColor }}>
        {footerBranchInfo || footerText || '© 2026 Restaurant Order Platform'}
      </div>
    </div>
  );
};
