/**
 * QBL-OS accounts: an email and a password, nothing else. No Google or other
 * provider, no magic link, no QR code, and the panel says the session stays
 * open on the device.
 */

import { cleanup, render } from '@testing-library/react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string, params?: Record<string, string>) =>
    key.replace('{{provider}}', params?.['provider'] ?? ''),
}));
vi.mock('next/image', () => ({ default: () => null }));

import AuthPanel from '@/app/auth/components/AuthPanel';

afterEach(() => {
  cleanup();
});

describe('QBL-OS account panel', () => {
  test('signs in with an email and a password only', () => {
    const { queryByText, getByLabelText } = render(
      <AuthPanel supabaseClient={{} as SupabaseClient} magicLink onProviderSignIn={vi.fn()} />,
    );
    for (const provider of ['Google', 'Apple', 'GitHub', 'Discord']) {
      expect(queryByText(`Sign in with ${provider}`)).toBeNull();
    }
    expect(queryByText('Send a magic link email')).toBeNull();
    expect(queryByText('Sign in with a QR code')).toBeNull();
    expect(queryByText('or continue with email')).toBeNull();
    getByLabelText('Email address');
    getByLabelText('Your Password');
    expect(queryByText("Don't have an account? Sign up")).not.toBeNull();
    expect(queryByText('Forgot your password?')).not.toBeNull();
    expect(
      queryByText('Your session stays open on this device until you sign out.'),
    ).not.toBeNull();
  });
});
