import QblAccountsGate from '@/components/qbl/QblAccountsGate';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <QblAccountsGate>{children}</QblAccountsGate>;
}
