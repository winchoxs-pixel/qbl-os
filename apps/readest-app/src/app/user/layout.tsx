import { Metadata } from 'next';
import QblAccountsGate from '@/components/qbl/QblAccountsGate';

export const metadata: Metadata = {
  title: 'Account & Sign In',
  description:
    'Sign in to your QBL-OS account or manage your subscription, cloud library storage, and account settings.',
};

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return <QblAccountsGate>{children}</QblAccountsGate>;
}
