/**
 * Scanlines and phosphor glow for the QBL-OS phosphor skins. They are on
 * unless the reader turns them off; the choice stays in this browser.
 * globals.css draws them from the `data-qbl-crt` attribute on <html>.
 */
const QBL_CRT_KEY = 'qblCrtEffects';

export const getQblCrtEffects = () =>
  typeof window === 'undefined' || localStorage.getItem(QBL_CRT_KEY) !== 'off';

export const applyQblCrtEffects = (enabled: boolean) => {
  document.documentElement.setAttribute('data-qbl-crt', enabled ? 'on' : 'off');
};

export const setQblCrtEffects = (enabled: boolean) => {
  localStorage.setItem(QBL_CRT_KEY, enabled ? 'on' : 'off');
  applyQblCrtEffects(enabled);
};
