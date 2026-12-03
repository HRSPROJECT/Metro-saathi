import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { FoundItemPublic, FoundItemStaff, TicketRecord } from '../src/lib/supabase.ts';

export interface LostAlertRecord {
  id: string;
  query: string;
  contact_hint: string;
  created_at: string;
}

interface LocalDbState {
  tickets: TicketRecord[];
  found_items: (FoundItemStaff & { verification_question: string; counter_location: string })[];
  lost_alerts: LostAlertRecord[];
}

const STORE_FILE = path.resolve(process.cwd(), '.metroflow_store.json');

const SEEDED_ITEMS: (FoundItemStaff & { verification_question: string; counter_location: string })[] = [
  {
    id: 'item-wildcraft-01',
    staff_id: 'staff-demo-01',
    image_url: '/src/assets/images/lost_blue_backpack_1796276077641.jpg',
    station_name: 'Civil Court',
    category: 'Backpack',
    primary_color: 'Navy Blue',
    public_summary: 'Navy blue Wildcraft commuter backpack found on Platform 2 bench.',
    secret_verification_detail: 'Red metal bicycle keychain clipped to the front zipper',
    verification_question: 'What keychain is attached to the front zipper?',
    search_tags: ['bag', 'backpack', 'wildcraft', 'blue', 'navy', 'school bag', 'laptop bag', 'ruksak'],
    status: 'UNCLAIMED',
    claim_otp: '4829',
    counter_location: 'Civil Court Concourse · Lost & Found Desk B',
    created_at: new Date(Date.now() - 1000 * 60 * 95).toISOString(),
  },
  {
    id: 'item-wallet-02',
    staff_id: 'staff-demo-01',
    image_url: '/src/assets/images/lost_black_wallet_1796276077531.jpg',
    station_name: 'Deccan Gymkhana',
    category: 'Wallet',
    primary_color: 'Black',
    public_summary: 'Black bifold leather wallet turned in near AFC Exit Gate 1.',
    secret_verification_detail: 'Yellow sticky note reading Grocery List tucked inside the front card slot',
    verification_question: 'What colored note or paper is tucked inside the outer card slot?',
    search_tags: ['wallet', 'purse', 'black', 'leather', 'bifold', 'batwa', 'paise'],
    status: 'UNCLAIMED',
    claim_otp: '7314',
    counter_location: 'Deccan Gymkhana · Station Master Counter',
    created_at: new Date(Date.now() - 1000 * 60 * 180).toISOString(),
  },
  {
    id: 'item-earbuds-03',
    staff_id: 'staff-demo-01',
    image_url: '/src/assets/images/lost_earbuds_case_1796276079023.jpg',
    station_name: 'PMC Bhavan',
    category: 'Electronics',
    primary_color: 'Orange & White',
    public_summary: 'Wireless earbuds charging case in protective silicone sleeve found on Aqua Line train.',
    secret_verification_detail: 'Bright orange Soundcore silicone sleeve with a small metal carabiner clip',
    verification_question: 'What color is the silicone protective sleeve on the earbuds case?',
    search_tags: ['earbuds', 'airpods', 'soundcore', 'headphones', 'orange', 'white', 'case', 'earphones'],
    status: 'UNCLAIMED',
    claim_otp: '5902',
    counter_location: 'PMC Bhavan · Customer Care Desk 1',
    created_at: new Date(Date.now() - 1000 * 60 * 240).toISOString(),
  },
  {
    id: 'item-bottle-04',
    staff_id: 'staff-demo-01',
    image_url: '/src/assets/images/lost_steel_bottle_1796276078971.jpg',
    station_name: 'Vanaz',
    category: 'Water Bottle',
    primary_color: 'Silver',
    public_summary: 'Insulated brushed stainless steel water bottle with black cap left near Ticket Counter.',
    secret_verification_detail: 'Circular blue mountain and crescent moon sticker near the base',
    verification_question: 'What sticker is placed near the bottom of the bottle?',
    search_tags: ['bottle', 'water bottle', 'flask', 'steel', 'silver', 'thermos', 'paani'],
    status: 'UNCLAIMED',
    claim_otp: '1648',
    counter_location: 'Vanaz · Concourse Helpdesk',
    created_at: new Date(Date.now() - 1000 * 60 * 320).toISOString(),
  },
];

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (url && key && url.startsWith('http') && key.length > 10) {
    return createClient(url, key);
  }
  return null;
}

function loadLocalStore(): LocalDbState {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as LocalDbState;
      if (Array.isArray(parsed.found_items) && Array.isArray(parsed.tickets)) {
        return {
          tickets: parsed.tickets,
          found_items: parsed.found_items,
          lost_alerts: Array.isArray(parsed.lost_alerts) ? parsed.lost_alerts : [],
        };
      }
    }
  } catch {
    // Re-seed if store file is unreadable
  }
  const initial: LocalDbState = {
    tickets: [],
    found_items: SEEDED_ITEMS,
    lost_alerts: [],
  };
  saveLocalStore(initial);
  return initial;
}

function saveLocalStore(state: LocalDbState): void {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // Non-fatal in read-only containers
  }
}

export function sanitizeFoundItemForCommuter(
  item: FoundItemStaff & { verification_question?: string; counter_location?: string },
  revealSensitive: boolean
): FoundItemPublic {
  const base: FoundItemPublic = {
    id: item.id,
    station_name: item.station_name,
    category: item.category,
    primary_color: item.primary_color,
    public_summary: item.public_summary,
    verification_question:
      item.verification_question ||
      `Describe one unique identifying mark or accessory on this ${item.category.toLowerCase()}.`,
    search_tags: item.search_tags,
    status: item.status,
    created_at: item.created_at,
  };

  if (revealSensitive) {
    base.image_url = item.image_url;
    base.claim_otp = item.claim_otp;
    base.counter_location =
      item.counter_location || `${item.station_name} · Station Helpdesk Counter`;
  }

  return base;
}

export async function createTicketRecord(input: Omit<TicketRecord, 'id' | 'created_at'>): Promise<TicketRecord> {
  const supa = getSupabaseAdmin();
  if (supa) {
    const { data, error } = await supa
      .from('tickets')
      .insert(input)
      .select()
      .single();
    if (!error && data) {
      return data as TicketRecord;
    }
  }

  const db = loadLocalStore();
  const created: TicketRecord = {
    ...input,
    id: `tkt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    created_at: new Date().toISOString(),
  };
  db.tickets.unshift(created);
  saveLocalStore(db);
  return created;
}

export async function listTicketsForUser(userId: string): Promise<TicketRecord[]> {
  const supa = getSupabaseAdmin();
  if (supa) {
    const { data, error } = await supa
      .from('tickets')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(10);
    if (!error && data) {
      return data as TicketRecord[];
    }
  }
  const db = loadLocalStore();
  return db.tickets.filter((t) => t.user_id === userId).slice(0, 10);
}

export async function listUnclaimedFoundItems(): Promise<
  (FoundItemStaff & { verification_question: string; counter_location: string })[]
> {
  const supa = getSupabaseAdmin();
  if (supa) {
    const { data, error } = await supa
      .from('found_items')
      .select('*')
      .in('status', ['UNCLAIMED', 'VERIFIED'])
      .order('created_at', { ascending: false });
    if (!error && data && data.length > 0) {
      return data.map((row: any) => ({
        ...row,
        verification_question: deriveVerificationQuestion(row.category, row.secret_verification_detail),
        counter_location: `${row.station_name} · Station Helpdesk Counter`,
      }));
    }
  }
  const db = loadLocalStore();
  return db.found_items.filter((i) => i.status === 'UNCLAIMED' || i.status === 'VERIFIED');
}

export async function listAllFoundItemsStaff(): Promise<FoundItemStaff[]> {
  const supa = getSupabaseAdmin();
  if (supa) {
    const { data, error } = await supa
      .from('found_items')
      .select('*')
      .order('created_at', { ascending: false });
    if (!error && data) {
      return data as FoundItemStaff[];
    }
  }
  const db = loadLocalStore();
  return db.found_items;
}

export async function getFoundItemById(
  id: string
): Promise<(FoundItemStaff & { verification_question: string; counter_location: string }) | null> {
  const supa = getSupabaseAdmin();
  if (supa) {
    const { data, error } = await supa.from('found_items').select('*').eq('id', id).single();
    if (!error && data) {
      return {
        ...(data as FoundItemStaff),
        verification_question: deriveVerificationQuestion(
          data.category,
          data.secret_verification_detail
        ),
        counter_location: `${data.station_name} · Station Helpdesk Counter`,
      };
    }
  }
  const db = loadLocalStore();
  return db.found_items.find((i) => i.id === id) ?? null;
}

export async function updateFoundItemStatus(
  id: string,
  status: 'UNCLAIMED' | 'VERIFIED' | 'CLAIMED'
): Promise<FoundItemStaff | null> {
  const supa = getSupabaseAdmin();
  if (supa) {
    const { data, error } = await supa
      .from('found_items')
      .update({ status })
      .eq('id', id)
      .select()
      .single();
    if (!error && data) {
      return data as FoundItemStaff;
    }
  }
  const db = loadLocalStore();
  const idx = db.found_items.findIndex((i) => i.id === id);
  if (idx === -1) return null;
  db.found_items[idx].status = status;
  saveLocalStore(db);
  return db.found_items[idx];
}

export async function createFoundItemRecord(
  input: Omit<FoundItemStaff, 'id' | 'created_at' | 'claim_otp' | 'status'> & {
    verification_question?: string;
  }
): Promise<FoundItemStaff> {
  const otp = String(Math.floor(1000 + Math.random() * 9000));
  const supa = getSupabaseAdmin();
  if (supa) {
    const { data, error } = await supa
      .from('found_items')
      .insert({
        staff_id: input.staff_id,
        image_url: input.image_url,
        station_name: input.station_name,
        category: input.category,
        primary_color: input.primary_color,
        public_summary: input.public_summary,
        secret_verification_detail: input.secret_verification_detail,
        search_tags: input.search_tags,
        status: 'UNCLAIMED',
        claim_otp: otp,
      })
      .select()
      .single();
    if (!error && data) {
      return data as FoundItemStaff;
    }
  }

  const db = loadLocalStore();
  const created = {
    id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    staff_id: input.staff_id,
    image_url: input.image_url,
    station_name: input.station_name,
    category: input.category,
    primary_color: input.primary_color,
    public_summary: input.public_summary,
    secret_verification_detail: input.secret_verification_detail,
    verification_question:
      input.verification_question ||
      deriveVerificationQuestion(input.category, input.secret_verification_detail),
    search_tags: input.search_tags,
    status: 'UNCLAIMED' as const,
    claim_otp: otp,
    counter_location: `${input.station_name} · Station Helpdesk Counter`,
    created_at: new Date().toISOString(),
  };
  db.found_items.unshift(created);
  saveLocalStore(db);
  return created;
}

export async function saveLostAlert(query: string, contactHint: string): Promise<LostAlertRecord> {
  const db = loadLocalStore();
  const alert: LostAlertRecord = {
    id: `alert-${Date.now()}`,
    query,
    contact_hint: contactHint || 'App Session Alert',
    created_at: new Date().toISOString(),
  };
  db.lost_alerts.unshift(alert);
  saveLocalStore(db);
  return alert;
}

export function deriveVerificationQuestion(category: string, secretDetail: string): string {
  const lower = secretDetail.toLowerCase();
  if (lower.includes('keychain')) return 'What keychain or charm is attached to the item?';
  if (lower.includes('sticker')) return 'What sticker is placed on the item?';
  if (lower.includes('note') || lower.includes('paper')) return 'What colored note or paper is tucked inside?';
  if (lower.includes('sleeve') || lower.includes('cover')) return 'What color is the protective sleeve or cover?';
  return `What specific mark, accessory, or item is inside or attached to your ${category.toLowerCase()}?`;
}

export function scoreItemMatch(
  query: string,
  item: FoundItemStaff
): number {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return 0;

  const haystack = [
    item.category,
    item.primary_color,
    item.public_summary,
    item.station_name,
    ...item.search_tags,
  ]
    .join(' ')
    .toLowerCase();

  let score = 0;
  for (const token of tokens) {
    if (item.category.toLowerCase().includes(token)) score += 4;
    if (item.primary_color.toLowerCase().includes(token)) score += 3;
    if (item.search_tags.some((tag) => tag.toLowerCase().includes(token))) score += 3;
    if (haystack.includes(token)) score += 1;
  }
  return score;
}
