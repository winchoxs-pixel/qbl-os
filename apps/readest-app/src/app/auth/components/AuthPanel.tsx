import Image from 'next/image';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FcGoogle } from 'react-icons/fc';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { ProviderLogin, type OAuthProvider } from './ProviderLogin';
import EmailPasswordAuth from './EmailPasswordAuth';

interface AuthPanelProps {
  supabaseClient: SupabaseClient;
  redirectTo?: string;
  magicLink?: boolean;
  onProviderSignIn: (provider: OAuthProvider) => Promise<void>;
}

export default function AuthPanel({
  supabaseClient,
  redirectTo,
  magicLink = false,
  onProviderSignIn,
}: AuthPanelProps) {
  const _ = useTranslation();
  const { appService } = useEnv();
  // Provider sign-in opens the provider's page in a browser, and a magic link signs in the
  // browser that opens it: without a browser (Readest Lite) the password and the QR code,
  // approved on another device, are what work.
  const hasBrowser = appService?.isBrowserSupported !== false;
  // QBL-OS: a free account with Google or an email link, nothing more. Reading
  // needs no account; the account is for sending to a reader and sharing.
  return (
    <div className='flex w-full max-w-sm flex-col items-center gap-6'>
      <div className='flex flex-col items-center gap-3 text-center'>
        <Image src='/icon.png' alt='' width={56} height={56} className='eink-bordered rounded-xl' />
        <div>
          <h1 className='text-xl font-semibold tracking-tight'>{_('Create your free account')}</h1>
          <p className='text-base-content/70 mt-1.5 text-sm leading-relaxed'>
            {_(
              'You can read without an account. With one, free, you can send books to your reader and share them.',
            )}
          </p>
        </div>
      </div>
      <div className='flex w-full flex-col gap-2.5'>
        {hasBrowser && (
          <ProviderLogin
            provider='google'
            handleSignIn={onProviderSignIn}
            Icon={FcGoogle}
            label={_('Sign in with {{provider}}', { provider: 'Google' })}
          />
        )}
      </div>
      <div className='flex w-full items-center gap-3' aria-hidden='true'>
        <hr className='border-base-300 flex-1 border-t' />
        <span className='text-base-content/50 text-xs'>{_('or continue with email')}</span>
        <hr className='border-base-300 flex-1 border-t' />
      </div>
      <EmailPasswordAuth
        supabaseClient={supabaseClient}
        redirectTo={redirectTo}
        magicLink={magicLink && hasBrowser}
      />
      <p className='text-base-content/60 text-center text-xs leading-relaxed'>
        {_('By creating your account you accept the')}{' '}
        <a href='/privacidad' className='underline'>
          {_('privacy policy')}
        </a>
        .
      </p>
    </div>
  );
}
