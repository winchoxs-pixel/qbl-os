import React from 'react';
import { useTranslation } from '@/hooks/useTranslation';

// QBL-OS: in the classic library view, a bar that stays in sight with the
// way back to the QBL-OS library.
const QblClassicBar: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const _ = useTranslation();
  return (
    <div className='qbl-classic-bar' role='toolbar' aria-label={_('QBL-OS console')}>
      <button type='button' className='qbl-classic-back' onClick={onBack}>
        ← {_('Back to the QBL-OS view')}
      </button>
    </div>
  );
};

export default QblClassicBar;
