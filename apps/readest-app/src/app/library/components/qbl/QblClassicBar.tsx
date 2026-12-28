import clsx from 'clsx';
import React from 'react';
import { useTranslation } from '@/hooks/useTranslation';
import { useThemeStore } from '@/store/themeStore';
import { qblThemes } from '@/styles/themes';

// QBL-OS: in the classic library view, a bar that stays in sight with the
// skins and the way back to the QBL-OS console.
const QblClassicBar: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const _ = useTranslation();
  const { getScopedTheme, setScopedThemeColor } = useThemeStore();
  const currentSkin = getScopedTheme('library').themeColor;
  const pickSkin = (name: string) => {
    setScopedThemeColor('reader', name);
    setScopedThemeColor('library', name);
  };

  return (
    <div className='qbl-classic-bar' role='toolbar' aria-label={_('QBL-OS console')}>
      <button type='button' className='qbl-classic-back' onClick={onBack}>
        ← {_('Back to the QBL-OS view')}
      </button>
      <span className='flex items-center gap-1.5'>
        {qblThemes.map((theme) => (
          <button
            key={theme.name}
            type='button'
            title={_(theme.label)}
            aria-label={_(theme.label)}
            aria-pressed={currentSkin === theme.name}
            onClick={() => pickSkin(theme.name)}
            className={clsx('qbl-swatch', currentSkin === theme.name && 'qbl-on')}
            style={{
              backgroundColor: theme.colors.dark['base-100'],
              color: theme.colors.dark['base-content'],
            }}
          >
            <span style={{ backgroundColor: theme.colors.dark['base-content'] }} />
          </button>
        ))}
      </span>
    </div>
  );
};

export default QblClassicBar;
