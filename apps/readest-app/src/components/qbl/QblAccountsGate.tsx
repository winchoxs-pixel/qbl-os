'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { isQblAccountsEnabled } from '@/services/qbl';

// QBL-OS has no accounts yet: the sign-in and account pages send whoever
// lands there, by a link or by chance, back to the library.
export default function QblAccountsGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const enabled = isQblAccountsEnabled();
  useEffect(() => {
    if (!enabled) router.replace('/library');
  }, [enabled, router]);
  return enabled ? <>{children}</> : null;
}
