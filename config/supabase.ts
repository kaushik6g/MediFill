import { Platform } from 'react-native';
import { sessionStorage } from './sessionStorage';
import { createClient } from '@supabase/supabase-js';

// Keys are loaded from environment variables (.env file, git-ignored).
// See .env.example for the required variable names.
const SUPABASE_URL      = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    ...(Platform.OS === 'web' ? {} : { storage: sessionStorage }),
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});
