import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type UserRole = 'commuter' | 'staff';
export type PreferredLang = 'en' | 'hi' | 'mr';

export interface ProfileRecord {
  id: string;
  full_name: string;
  role: UserRole;
  preferred_lang: PreferredLang;
  created_at: string;
}

export interface TicketRecord {
  id: string;
  user_id: string;
  source_station: string;
  destination_station: string;
  destination_landmark: string | null;
  interchange_station: string | null;
  passenger_count: number;
  total_fare: number;
  qr_token: string;
  status: 'ACTIVE' | 'USED';
  created_at: string;
}

export interface FoundItemPublic {
  id: string;
  station_name: string;
  category: string;
  primary_color: string;
  public_summary: string;
  verification_question: string;
  search_tags: string[];
  status: 'UNCLAIMED' | 'VERIFIED' | 'CLAIMED';
  created_at: string;
  /** Revealed only after verification or in Staff Desk */
  image_url?: string;
  claim_otp?: string;
  counter_location?: string;
}

export interface FoundItemStaff extends FoundItemPublic {
  staff_id: string;
  image_url: string;
  secret_verification_detail: string;
  claim_otp: string;
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  supabaseUrl.startsWith('http') &&
  supabaseAnonKey.length > 10
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!)
  : null;

export async function signInWithEmail(email: string, password: string) {
  if (!supabase) {
    throw new Error('Supabase client is not configured; using instant demo mode.');
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail(email: string, password: string, fullName: string) {
  if (!supabase) {
    throw new Error('Supabase client is not configured; using instant demo mode.');
  }
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName } },
  });
  if (error) throw error;
  return data;
}

export async function signInWithGoogle() {
  if (!supabase) {
    throw new Error('Supabase client is not configured; using instant demo mode.');
  }
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  });
  if (error) throw error;
  return data;
}

export async function signOutSupabase() {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function uploadLostItemPhoto(file: File): Promise<string> {
  if (supabase) {
    const ext = file.name.split('.').pop() || 'jpg';
    const fileName = `item_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await supabase.storage.from('lost-items').upload(fileName, file, {
      contentType: file.type || 'image/jpeg',
      upsert: false,
    });
    if (!error) {
      const { data } = supabase.storage.from('lost-items').getPublicUrl(fileName);
      if (data?.publicUrl) return data.publicUrl;
    }
  }
  // Fallback: read as data URL so server persistence stores it cleanly
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}
