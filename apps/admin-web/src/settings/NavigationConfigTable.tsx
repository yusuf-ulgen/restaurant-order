import React from 'react';
import { Icon, NavigationItemOverrideContract } from '@restaurant-order/ui';
import { NAVIGATION_REGISTRY, NavigationRegistryId } from '../navigation/navigationRegistry';

export interface NavigationConfigTableProps {
  navigationOverrides: NavigationItemOverrideContract[];
  onChange: (id: NavigationRegistryId, updates: Partial<NavigationItemOverrideContract>) => void;
}

export const NavigationConfigTable: React.FC<NavigationConfigTableProps> = ({
  navigationOverrides,
  onChange,
}) => {
  const registryItems = Object.values(NAVIGATION_REGISTRY);

  return (
    <fieldset className="adm-fieldset">
      <legend>Gezinti menüsü</legend>
      <p className="adm-fieldset__desc">Kenar çubuğunda hangi bölümlerin, hangi sırayla ve hangi adla görüneceği. Yetki kuralları bu ayarlardan etkilenmez.</p>
      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr>
              <th scope="col">Bölüm</th>
              <th scope="col">Görünür</th>
              <th scope="col">Sıra</th>
              <th scope="col">Özel ad</th>
            </tr>
          </thead>
          <tbody>
            {registryItems.map((item) => {
              const ov = navigationOverrides.find((o) => o.id === item.id);
              const isVisible = ov?.isVisible !== undefined && ov.isVisible !== null ? ov.isVisible : true;
              const orderVal = ov?.order || item.defaultOrder;
              const labelVal = ov?.labelOverride || '';

              return (
                <tr key={item.id}>
                  <td style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--ro-space-2)' }}>
                      <Icon name={item.icon} size={16} style={{ color: 'var(--ro-color-text-tertiary)' }} />
                      {item.defaultLabel}
                    </span>
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      checked={isVisible}
                      onChange={(e) =>
                        onChange(item.id, { isVisible: e.target.checked })
                      }
                      aria-label={`${item.defaultLabel} görünürlüğü`}
                    />
                  </td>
                  <td style={{ width: '96px' }}>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={orderVal}
                      onChange={(e) =>
                        onChange(item.id, {
                          order: parseInt(e.target.value, 10) || 1,
                        })
                      }
                      style={{ width: '72px' }}
                      aria-label={`${item.defaultLabel} sırası`}
                    />
                  </td>
                  <td style={{ minWidth: '180px' }}>
                    <input
                      type="text"
                      maxLength={50}
                      placeholder={item.defaultLabel}
                      value={labelVal}
                      onChange={(e) =>
                        onChange(item.id, {
                          labelOverride: e.target.value || null,
                        })
                      }
                      style={{ width: '100%' }}
                      aria-label={`${item.defaultLabel} özel etiketi`}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </fieldset>
  );
};
