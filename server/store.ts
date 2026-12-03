import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  FoundItemPublic,
  FoundItemStaff,
  LostClaimRequest,
  TicketRecord,
} from '../src/lib/supabase.ts';
import { hashPassword, timingSafeStringMatch, verifyPassword } from './auth.ts';

export interface LostAlertRecord {
  id: string;
  query: string;
  contact_hint: string;
  created_at: string;
}

export interface AdminAccountRecord {
  id: 'admin-root';
  username: string;
  fullName: string;
  passwordHash: string;
  createdAt: string;
}

export interface StaffUserRecord {
  id: string;
  username: string;
  fullName: string;
  stationName: string;
  passwordHash: string;
  active: boolean;
  createdAt: string;
}

export interface StaffUserPublic {
  id: string;
  username: string;
  fullName: string;
  stationName: string;
  active: boolean;
  createdAt: string;
}

export interface CommuterUserRecord {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string;
  createdAt: string;
}

interface LocalDbState {
  tickets: TicketRecord[];
  found_items: (FoundItemStaff & { verification_question: string; counter_location: string })[];
  claim_requests: LostClaimRequest[];
  lost_alerts: LostAlertRecord[];
  admin_account: AdminAccountRecord | null;
  staff_users: StaffUserRecord[];
  commuter_users: CommuterUserRecord[];
}

const BUNDLED_STORE_FILE = path.resolve(process.cwd(), '.metroflow_store.json');
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const STORE_FILE = IS_SERVERLESS ? '/tmp/.metroflow_store.json' : BUNDLED_STORE_FILE;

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
  const candidates =
    STORE_FILE !== BUNDLED_STORE_FILE ? [STORE_FILE, BUNDLED_STORE_FILE] : [STORE_FILE];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<LocalDbState>;
        if (Array.isArray(parsed.found_items) && Array.isArray(parsed.tickets)) {
          const loaded: LocalDbState = {
            tickets: parsed.tickets,
            found_items: parsed.found_items,
            claim_requests: Array.isArray(parsed.claim_requests) ? parsed.claim_requests : [],
            lost_alerts: Array.isArray(parsed.lost_alerts) ? parsed.lost_alerts : [],
            admin_account: parsed.admin_account ?? null,
            staff_users: Array.isArray(parsed.staff_users) ? parsed.staff_users : [],
            commuter_users: Array.isArray(parsed.commuter_users) ? parsed.commuter_users : [],
          };
          if (filePath !== STORE_FILE) {
            saveLocalStore(loaded);
          }
          return loaded;
        }
      }
    } catch {
      // Try next source or re-seed
    }
  }
  const initial: LocalDbState = {
    tickets: [],
    found_items: SEEDED_ITEMS,
    claim_requests: [],
    lost_alerts: [],
    admin_account: null,
    staff_users: [],
    commuter_users: [],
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
  pendingClaimsCount = 0
): FoundItemPublic {
  return {
    id: item.id,
    station_name: item.station_name,
    category: item.category,
    primary_color: item.primary_color,
    public_summary: item.public_summary,
    search_tags: item.search_tags,
    status: item.status,
    created_at: item.created_at,
    counter_location:
      item.counter_location || `${item.station_name} · Station Helpdesk Counter`,
    pending_claims_count: pendingClaimsCount,
  };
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

export async function listPublicFoundItems(query?: string): Promise<FoundItemPublic[]> {
  const items = await listUnclaimedFoundItems();
  const db = loadLocalStore();
  const pendingByItem = new Map<string, number>();
  for (const c of db.claim_requests) {
    if (c.status === 'PENDING_STAFF') {
      pendingByItem.set(c.item_id, (pendingByItem.get(c.item_id) || 0) + 1);
    }
  }

  const trimmed = (query || '').trim();
  if (!trimmed) {
    return items.map((item) =>
      sanitizeFoundItemForCommuter(item, pendingByItem.get(item.id) || 0)
    );
  }

  return items
    .map((item) => ({ item, score: scoreItemMatch(trimmed, item) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) =>
      sanitizeFoundItemForCommuter(entry.item, pendingByItem.get(entry.item.id) || 0)
    );
}

export async function listAllFoundItemsStaff(): Promise<FoundItemStaff[]> {
  const db = loadLocalStore();
  const claimsByItem = new Map<string, LostClaimRequest[]>();
  for (const claim of db.claim_requests) {
    const arr = claimsByItem.get(claim.item_id) || [];
    arr.push(claim);
    claimsByItem.set(claim.item_id, arr);
  }

  const supa = getSupabaseAdmin();
  if (supa) {
    const { data, error } = await supa
      .from('found_items')
      .select('*')
      .order('created_at', { ascending: false });
    if (!error && data) {
      return (data as FoundItemStaff[]).map((item) => ({
        ...item,
        counter_location: item.counter_location || `${item.station_name} · Station Helpdesk Counter`,
        claims: claimsByItem.get(item.id) || [],
      }));
    }
  }

  return db.found_items.map((item) => ({
    ...item,
    claims: claimsByItem.get(item.id) || [],
  }));
}

export async function createLostClaimRequest(input: {
  itemId: string;
  claimantName: string;
  claimantPhone: string;
  submittedDetail: string;
}): Promise<{ claim: LostClaimRequest; item: FoundItemPublic }> {
  const item = await getFoundItemById(input.itemId);
  if (!item) {
    throw new Error('NOT_FOUND:Found item record was not found.');
  }
  if (item.status === 'CLAIMED') {
    throw new Error('CONFLICT:This item has already been claimed at the station.');
  }

  const claimantName = input.claimantName.trim();
  const claimantPhone = input.claimantPhone.trim();
  const submittedDetail = input.submittedDetail.trim();
  if (claimantName.length < 2) {
    throw new Error('VALIDATION:Please enter your full name.');
  }
  if (claimantPhone.replace(/\D/g, '').length < 8) {
    throw new Error('VALIDATION:Please enter a valid phone number.');
  }
  if (submittedDetail.length < 3) {
    throw new Error('VALIDATION:Please enter an identifying detail (brand, mark, sticker, or contents).');
  }

  const refCode = `CLM-${Math.floor(1000 + Math.random() * 9000)}`;
  const claim: LostClaimRequest = {
    id: `claim-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    item_id: item.id,
    claimant_name: claimantName,
    claimant_phone: claimantPhone,
    submitted_detail: submittedDetail,
    reference_code: refCode,
    status: 'PENDING_STAFF',
    created_at: new Date().toISOString(),
  };

  const db = loadLocalStore();
  db.claim_requests.unshift(claim);
  saveLocalStore(db);

  const pendingCount = db.claim_requests.filter(
    (c) => c.item_id === item.id && c.status === 'PENDING_STAFF'
  ).length;

  return {
    claim,
    item: sanitizeFoundItemForCommuter(item, pendingCount),
  };
}

export async function reviewLostClaimRequest(input: {
  claimId: string;
  decision: 'APPROVED' | 'REJECTED';
  staffNote?: string;
}): Promise<{ claim: LostClaimRequest; item: FoundItemStaff | null }> {
  const db = loadLocalStore();
  const idx = db.claim_requests.findIndex((c) => c.id === input.claimId);
  if (idx === -1) {
    throw new Error('NOT_FOUND:Claim request not found.');
  }

  const target = db.claim_requests[idx];
  target.status = input.decision;
  if (input.staffNote?.trim()) {
    target.staff_note = input.staffNote.trim();
  }

  let updatedItem: FoundItemStaff | null = null;
  if (input.decision === 'APPROVED') {
    for (const c of db.claim_requests) {
      if (c.item_id === target.item_id && c.id !== target.id && c.status === 'PENDING_STAFF') {
        c.status = 'REJECTED';
        c.staff_note = 'Item released to verified claimant at station counter.';
      }
    }
    saveLocalStore(db);
    updatedItem = await updateFoundItemStatus(target.item_id, 'CLAIMED');
  } else {
    saveLocalStore(db);
    updatedItem = await getFoundItemById(target.item_id);
  }

  const refreshedDb = loadLocalStore();
  const attachedClaims = refreshedDb.claim_requests.filter((c) => c.item_id === target.item_id);

  return {
    claim: target,
    item: updatedItem ? { ...updatedItem, claims: attachedClaims } : null,
  };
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
  input: Omit<FoundItemStaff, 'id' | 'created_at' | 'claim_otp' | 'status' | 'counter_location'> & {
    verification_question?: string;
    counter_location?: string;
  }
): Promise<FoundItemStaff> {
  const otp = String(Math.floor(1000 + Math.random() * 9000));
  const counterLocation =
    input.counter_location || `${input.station_name} · Station Helpdesk Counter`;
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
      return {
        ...(data as FoundItemStaff),
        counter_location: counterLocation,
      };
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
    counter_location: counterLocation,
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

function sanitizeStaffUser(user: StaffUserRecord): StaffUserPublic {
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    stationName: user.stationName,
    active: user.active,
    createdAt: user.createdAt,
  };
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUsername(username: string): boolean {
  return /^[a-z0-9._-]{3,32}$/.test(username);
}

export function getAdminBootstrapStatus(): {
  adminClaimed: boolean;
  usingEnvAdminPasscode: boolean;
  adminUsername: string | null;
} {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    return {
      adminClaimed: true,
      usingEnvAdminPasscode: true,
      adminUsername: normalizeUsername(process.env.ADMIN_USERNAME || 'admin'),
    };
  }
  const db = loadLocalStore();
  return {
    adminClaimed: Boolean(db.admin_account),
    usingEnvAdminPasscode: false,
    adminUsername: db.admin_account ? db.admin_account.username : null,
  };
}

export function claimInitialAdmin(input: {
  username: string;
  password: string;
  fullName?: string;
}): { id: 'admin-root'; username: string; fullName: string } {
  if (process.env.ADMIN_PASSCODE?.trim()) {
    throw new Error('CONFLICT:Admin credentials are locked via environment configuration.');
  }
  const db = loadLocalStore();
  if (db.admin_account) {
    throw new Error('CONFLICT:Single admin account is already initialized. Only one admin user is allowed.');
  }

  const username = normalizeUsername(input.username);
  if (!isValidUsername(username)) {
    throw new Error('VALIDATION:Username must be 3–32 characters (letters, numbers, ., _, -).');
  }
  if (!input.password || input.password.length < 8) {
    throw new Error('VALIDATION:Admin password must be at least 8 characters.');
  }

  const fullName = (input.fullName || 'Metro System Admin').trim() || 'Metro System Admin';
  db.admin_account = {
    id: 'admin-root',
    username,
    fullName,
    passwordHash: hashPassword(input.password),
    createdAt: new Date().toISOString(),
  };
  saveLocalStore(db);

  return {
    id: db.admin_account.id,
    username: db.admin_account.username,
    fullName: db.admin_account.fullName,
  };
}

export function authenticateAdmin(
  usernameRaw: string,
  password: string
): { id: string; username: string; fullName: string } | null {
  const username = normalizeUsername(usernameRaw);
  const envPass = process.env.ADMIN_PASSCODE?.trim();

  if (envPass) {
    const expectedUsername = normalizeUsername(process.env.ADMIN_USERNAME || 'admin');
    if (timingSafeStringMatch(username, expectedUsername) && timingSafeStringMatch(password, envPass)) {
      return {
        id: 'admin-root',
        username: expectedUsername,
        fullName: 'Metro System Admin',
      };
    }
    return null;
  }

  const db = loadLocalStore();
  if (!db.admin_account) return null;
  if (!timingSafeStringMatch(username, db.admin_account.username)) return null;
  if (!verifyPassword(password, db.admin_account.passwordHash)) return null;

  return {
    id: db.admin_account.id,
    username: db.admin_account.username,
    fullName: db.admin_account.fullName,
  };
}

export function listStaffUsersPublic(): StaffUserPublic[] {
  const db = loadLocalStore();
  return db.staff_users.map(sanitizeStaffUser);
}

export function createStaffUser(input: {
  username: string;
  password: string;
  fullName: string;
  stationName: string;
}): StaffUserPublic {
  const username = normalizeUsername(input.username);
  if (!isValidUsername(username)) {
    throw new Error('VALIDATION:Staff username must be 3–32 characters (letters, numbers, ., _, -).');
  }
  if (!input.password || input.password.length < 6) {
    throw new Error('VALIDATION:Staff password must be at least 6 characters.');
  }
  const fullName = input.fullName.trim();
  const stationName = input.stationName.trim();
  if (!fullName || !stationName) {
    throw new Error('VALIDATION:Staff full name and assigned station are required.');
  }

  const db = loadLocalStore();
  if (db.staff_users.some((s) => s.username === username)) {
    throw new Error(`CONFLICT:Staff username "${username}" already exists.`);
  }
  if (db.admin_account && db.admin_account.username === username) {
    throw new Error('CONFLICT:Staff username cannot match the system admin username.');
  }

  const created: StaffUserRecord = {
    id: `staff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    username,
    fullName,
    stationName,
    passwordHash: hashPassword(input.password),
    active: true,
    createdAt: new Date().toISOString(),
  };

  db.staff_users.unshift(created);
  saveLocalStore(db);
  return sanitizeStaffUser(created);
}

export function updateStaffUser(
  id: string,
  patch: {
    active?: boolean;
    stationName?: string;
    fullName?: string;
    password?: string;
  }
): StaffUserPublic | null {
  const db = loadLocalStore();
  const idx = db.staff_users.findIndex((s) => s.id === id);
  if (idx === -1) return null;

  const target = db.staff_users[idx];
  if (typeof patch.active === 'boolean') {
    target.active = patch.active;
  }
  if (typeof patch.stationName === 'string' && patch.stationName.trim()) {
    target.stationName = patch.stationName.trim();
  }
  if (typeof patch.fullName === 'string' && patch.fullName.trim()) {
    target.fullName = patch.fullName.trim();
  }
  if (typeof patch.password === 'string' && patch.password.length > 0) {
    if (patch.password.length < 6) {
      throw new Error('VALIDATION:Staff password must be at least 6 characters.');
    }
    target.passwordHash = hashPassword(patch.password);
  }

  saveLocalStore(db);
  return sanitizeStaffUser(target);
}

export function deleteStaffUser(id: string): boolean {
  const db = loadLocalStore();
  const before = db.staff_users.length;
  db.staff_users = db.staff_users.filter((s) => s.id !== id);
  if (db.staff_users.length === before) return false;
  saveLocalStore(db);
  return true;
}

export function authenticateStaff(
  usernameRaw: string,
  password: string
): { staff: StaffUserPublic | null; disabled: boolean } {
  const username = normalizeUsername(usernameRaw);
  const db = loadLocalStore();
  const found = db.staff_users.find((s) => timingSafeStringMatch(username, s.username));
  if (!found) {
    return { staff: null, disabled: false };
  }
  if (!verifyPassword(password, found.passwordHash)) {
    return { staff: null, disabled: false };
  }
  if (!found.active) {
    return { staff: null, disabled: true };
  }
  return { staff: sanitizeStaffUser(found), disabled: false };
}

export function registerCommuterUser(input: {
  email: string;
  password: string;
  fullName: string;
}): { id: string; email: string; fullName: string } {
  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new Error('VALIDATION:Valid email address is required.');
  }
  if (!input.password || input.password.length < 6) {
    throw new Error('VALIDATION:Password must be at least 6 characters.');
  }
  const fullName = input.fullName.trim() || email.split('@')[0] || 'Pune Commuter';

  const db = loadLocalStore();
  if (db.commuter_users.some((u) => u.email === email)) {
    throw new Error('CONFLICT:An account with this email already exists.');
  }

  const created: CommuterUserRecord = {
    id: `comm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    email,
    fullName,
    passwordHash: hashPassword(input.password),
    createdAt: new Date().toISOString(),
  };
  db.commuter_users.unshift(created);
  saveLocalStore(db);
  return { id: created.id, email: created.email, fullName: created.fullName };
}

export function authenticateCommuterUser(
  emailRaw: string,
  password: string
): { id: string; email: string; fullName: string } | null {
  const email = emailRaw.trim().toLowerCase();
  const db = loadLocalStore();
  const found = db.commuter_users.find((u) => timingSafeStringMatch(email, u.email));
  if (!found) return null;
  if (!verifyPassword(password, found.passwordHash)) return null;
  return { id: found.id, email: found.email, fullName: found.fullName };
}

