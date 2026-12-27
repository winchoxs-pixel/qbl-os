import type { PostProcessorModule } from 'i18next';

// QBL-OS: the app names itself QBL-OS everywhere. Readest is named only in
// the credits, whose sentence keeps the name of the app it is built on.
const CREDIT = '{{upstream}}';

export const replaceReadest = (value: string) =>
  value.replace(/Readest(?=[\s.,:;!?'"’)\]-]|$)/g, 'QBL-OS');

export const qblNamePostProcessor: PostProcessorModule = {
  type: 'postProcessor',
  name: 'qblName',
  process: (value: string, key: string | string[]) => {
    const keys = Array.isArray(key) ? key : [key];
    if (keys.some((k) => k?.includes(CREDIT))) return value;
    return typeof value === 'string' ? replaceReadest(value) : value;
  },
};
