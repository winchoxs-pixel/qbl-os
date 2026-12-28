/**
 * QBL-OS accounts: an email and a password, nothing else. No Google or other
 * provider, no magic link, no QR code, and the panel says the session stays
 * open on the device.
 */

import { cleanup, fireEvent, render } from '@testing-library/react';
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

describe('QBL-OS sign-up with an email that already has an account', () => {
  test('says to sign in instead of waiting for an email', async () => {
    const signUp = vi.fn(async () => ({
      data: { user: { id: 'u1', identities: [] }, session: null },
      error: null,
    }));
    const view = render(
      <AuthPanel
        supabaseClient={{ auth: { signUp } } as unknown as SupabaseClient}
        onProviderSignIn={vi.fn()}
      />,
    );
    fireEvent.click(view.getByText("Don't have an account? Sign up"));
    fireEvent.change(view.getByLabelText('Email address'), { target: { value: 'a@b.cl' } });
    fireEvent.change(view.getByLabelText('Create a Password'), {
      target: { value: 'secreta123' },
    });
    fireEvent.submit(view.container.querySelector('form')!);
    await view.findByText('This email already has an account. Sign in with your password.');
    expect(signUp).toHaveBeenCalled();
    expect(view.queryByText('Check your email for the confirmation link')).toBeNull();
  });
});

describe('QBL-OS sign-in errors', () => {
  test('says a wrong email or password in plain words', async () => {
    const signInWithPassword = vi.fn(async () => ({
      data: { user: null, session: null },
      error: { code: 'invalid_credentials', message: 'Invalid login credentials' },
    }));
    const view = render(
      <AuthPanel
        supabaseClient={{ auth: { signInWithPassword } } as unknown as SupabaseClient}
        onProviderSignIn={vi.fn()}
      />,
    );
    fireEvent.change(view.getByLabelText('Email address'), { target: { value: 'a@b.cl' } });
    fireEvent.change(view.getByLabelText('Your Password'), { target: { value: 'x' } });
    fireEvent.submit(view.container.querySelector('form')!);
    await view.findByText('The email or the password is not right.');
    expect(view.queryByText('Invalid login credentials')).toBeNull();
  });
});

describe('QBL-OS password box', () => {
  test('shows and hides the password', () => {
    const view = render(
      <AuthPanel supabaseClient={{} as SupabaseClient} onProviderSignIn={vi.fn()} />,
    );
    const input = view.getByLabelText('Your Password') as HTMLInputElement;
    expect(input.type).toBe('password');
    fireEvent.click(view.getByLabelText('Show password'));
    expect(input.type).toBe('text');
    fireEvent.click(view.getByLabelText('Hide password'));
    expect(input.type).toBe('password');
  });
});
