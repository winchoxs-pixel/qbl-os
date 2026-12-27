import type { User } from '@supabase/supabase-js';
import { supabase } from '@/utils/supabase';
import { isQblAccountsEnabled } from '@/services/qbl';

// QBL-OS: one row per reader in qbl_profiles, kept by the app itself when a
// reader signs in (the table has no trigger on sign-ups, so other apps on the
// same project never get rows). It holds no books and nothing of what they read.
export const touchQblProfile = async (user: User | null) => {
  if (!user || !isQblAccountsEnabled()) return;
  const meta = (user.user_metadata ?? {}) as { full_name?: string; name?: string };
  const { error } = await supabase.from('qbl_profiles').upsert(
    {
      id: user.id,
      email: user.email ?? null,
      name: meta.full_name ?? meta.name ?? null,
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: 'id' },
  );
  if (error) console.warn('QBL-OS profile not saved:', error.message);
};
