import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
const supabaseEnvironment = import.meta.env.VITE_SUPABASE_ENVIRONMENT?.trim().toLowerCase();

export const supabaseConfigured = Boolean(supabaseUrl && supabaseKey);
export const supabaseAdminWritesEnabled = supabaseEnvironment === 'staging' || supabaseEnvironment === 'production';

export const supabase = supabaseConfigured
  ? createClient(supabaseUrl!, supabaseKey!, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
      },
    })
  : null;
