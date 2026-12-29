import Image from 'next/image';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useTranslation } from '@/hooks/useTranslation';
import { type OAuthProvider } from './ProviderLogin';
import EmailPasswordAuth from './EmailPasswordAuth';
import { withBasePath } from '@/utils/basePath';
import { QBL_PRIVACY_URL, QBL_TERMS_URL } from '@/services/qbl';

interface AuthPanelProps {
  supabaseClient: SupabaseClient;
  redirectTo?: string;
  magicLink?: boolean;
  onProviderSignIn: (provider: OAuthProvider) => Promise<void>;
}

export default function AuthPanel({ supabaseClient, redirectTo }: AuthPanelProps) {
  const _ = useTranslation();
  // QBL-OS: a free account with an email and a password, nothing more. Reading
  // needs no account; the account is for sending to a reader and sharing. The
  // session stays on this device (Supabase keeps it and renews it) until the
  // person signs out, so they don't sign in again on every visit.
  return (
    <div className='flex w-full max-w-sm flex-col items-center gap-6'>
      <div className='flex flex-col items-center gap-3 text-center'>
        <Image
          src={withBasePath('/icon.png')}
          alt=''
          width={56}
          height={56}
          className='eink-bordered rounded-xl'
        />
        <div>
          <h1 className='text-xl font-semibold tracking-tight'>{_('Your free account')}</h1>
          <p className='text-base-content/70 mt-1.5 text-sm leading-relaxed'>
            {_(
              'You can read without an account. With one, free, you can send books to your reader and share them.',
            )}
          </p>
        </div>
      </div>
      <EmailPasswordAuth
        supabaseClient={supabaseClient}
        redirectTo={redirectTo}
        magicLink={false}
      />
      <p className='text-base-content/60 text-center text-xs leading-relaxed'>
        <span className='block'>
          {_('Your session stays open on this device until you sign out.')}
        </span>
        {_('By creating your account you accept our')}{' '}
        <a href={QBL_TERMS_URL} className='underline'>
          {_('terms of use')}
        </a>{' '}
        {_('and the')}{' '}
        <a href={QBL_PRIVACY_URL} className='underline'>
          {_('privacy policy')}
        </a>
        .
      </p>
    </div>
  );
}
