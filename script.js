/**
 * কৃষি প্যাকেজিং হিসাব (Agricultural Packaging Inventory & POS)
 * Clean, Production-Ready Standalone Vanilla JavaScript (script.js)
 * Features:
 * - Live Supabase PostgreSQL sync (products & sales) + localStorage offline fallback
 * - Toggle Cart Logic (1st click adds, 2nd click removes) + (+/-) quantity controls
 * - 10 Regular Customers Avatar Grid + Photo Upload & Profile Editor
 * - Dark/Light Mode Toggle + Font Size/Weight/Family Customization (SutonnyMJ)
 * - Date-Isolated POS Sessions, Sales History, Restock Audit & Full Analytics
 */

const SUPABASE_URL = 'https://mbjgvsivtkavpvtqwhsb.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_satWtSpdLxBaJ2FgXY3GJg_co5w-3ZD';
const SUPABASE_STORAGE_BUCKET = '01';
const ALL_CUSTOMERS_VALUE = '__ALL__';
const PURCHASE_UNITS = ['পিস', 'কেজি', 'জোড়া', 'রিম', 'বান্ডিল', 'বস্তা'];

const PURCHASES_TABLE_SETUP_SQL = [
  'CREATE TABLE IF NOT EXISTS public.purchases (',
  '  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,',
  '  product_id BIGINT,',
  '  product_name TEXT NOT NULL,',
  "  category TEXT NOT NULL DEFAULT 'অন্যান্য',",
  '  purchase_date TEXT NOT NULL,',
  "  unit TEXT NOT NULL DEFAULT 'পিস',",
  '  quantity NUMERIC NOT NULL DEFAULT 0 CHECK (quantity > 0),',
  '  unit_buy_price NUMERIC NOT NULL DEFAULT 0 CHECK (unit_buy_price >= 0),',
  '  total_buy_price NUMERIC NOT NULL DEFAULT 0 CHECK (total_buy_price >= 0),',
  "  supplier_name TEXT DEFAULT '',",
  "  note TEXT DEFAULT '',",
  '  created_at TIMESTAMPTZ DEFAULT NOW()',
  ');',
  'CREATE INDEX IF NOT EXISTS idx_purchases_date ON public.purchases (purchase_date DESC);',
  'ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;',
  'DROP POLICY IF EXISTS "Purchases public read" ON public.purchases;',
  'DROP POLICY IF EXISTS "Purchases supervisor insert" ON public.purchases;',
  'DROP POLICY IF EXISTS "Purchases supervisor update" ON public.purchases;',
  'DROP POLICY IF EXISTS "Purchases supervisor delete" ON public.purchases;',
  'CREATE POLICY "Purchases public read" ON public.purchases FOR SELECT TO anon, authenticated USING (true);',
  'CREATE POLICY "Purchases supervisor insert" ON public.purchases FOR INSERT TO authenticated WITH CHECK (public.is_supervisor());',
  'CREATE POLICY "Purchases supervisor update" ON public.purchases FOR UPDATE TO authenticated USING (public.is_supervisor()) WITH CHECK (public.is_supervisor());',
  'CREATE POLICY "Purchases supervisor delete" ON public.purchases FOR DELETE TO authenticated USING (public.is_supervisor());',
  "NOTIFY pgrst, 'reload schema';",
].join('\n');

const STORAGE_RLS_FIX_SQL = [
  "CREATE TABLE IF NOT EXISTS public.supervisors (email TEXT PRIMARY KEY, role TEXT NOT NULL DEFAULT 'supervisor', created_at TIMESTAMPTZ DEFAULT NOW());",
  "ALTER TABLE public.supervisors ENABLE ROW LEVEL SECURITY;",
  'DROP POLICY IF EXISTS "Supervisor read own record" ON public.supervisors;',
  `CREATE POLICY "Supervisor read own record" ON public.supervisors FOR SELECT TO authenticated USING (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));`,
  `CREATE OR REPLACE FUNCTION public.is_supervisor() RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS (SELECT 1 FROM public.supervisors s WHERE lower(s.email) = lower(coalesce(auth.jwt() ->> 'email', ''))); $$;`,
  "INSERT INTO public.supervisors (email, role) VALUES ('mdroufbd11@gmail.com', 'owner') ON CONFLICT (email) DO NOTHING;",
  "INSERT INTO storage.buckets (id, name, public) VALUES ('01', '01', true) ON CONFLICT (id) DO UPDATE SET public = true;",
  'DROP POLICY IF EXISTS "Public read bucket 01" ON storage.objects;',
  'DROP POLICY IF EXISTS "Public insert bucket 01" ON storage.objects;',
  'DROP POLICY IF EXISTS "Public update bucket 01" ON storage.objects;',
  'DROP POLICY IF EXISTS "Allow all bucket 01" ON storage.objects;',
  'DROP POLICY IF EXISTS "Bucket 01 select" ON storage.objects;',
  'DROP POLICY IF EXISTS "Bucket 01 insert" ON storage.objects;',
  'DROP POLICY IF EXISTS "Bucket 01 update" ON storage.objects;',
  'DROP POLICY IF EXISTS "Bucket 01 delete" ON storage.objects;',
  `CREATE POLICY "Bucket 01 select" ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = '01');`,
  `CREATE POLICY "Bucket 01 insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = '01' AND public.is_supervisor());`,
  `CREATE POLICY "Bucket 01 update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = '01' AND public.is_supervisor()) WITH CHECK (bucket_id = '01' AND public.is_supervisor());`,
  `CREATE POLICY "Bucket 01 delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = '01' AND public.is_supervisor());`,
  'DROP POLICY IF EXISTS "Bucket 01 read" ON storage.buckets;',
  `CREATE POLICY "Bucket 01 read" ON storage.buckets FOR SELECT TO anon, authenticated USING (id = '01');`,
  'ALTER TABLE public.products ADD COLUMN IF NOT EXISTS "Image" TEXT;',
  PURCHASES_TABLE_SETUP_SQL,
].join('\n');

function normalizeImageUrl(val) {
  if (typeof val !== 'string') return '';
  var trimmed = val.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return '';

  // Reject temporary browser-local URLs (blob:, data:, file:, filesystem:)
  var lower = trimmed.toLowerCase();
  if (
    lower.indexOf('blob:') === 0 ||
    lower.indexOf('data:') === 0 ||
    lower.indexOf('file:') === 0 ||
    lower.indexOf('filesystem:') === 0
  ) {
    return '';
  }

  var baseUrl = SUPABASE_URL.replace(/\/+$/, '');
  var cleanBucket = String(SUPABASE_STORAGE_BUCKET || '01').replace(/^\/+|\/+$/g, '');

  // Convert relative Supabase Storage object paths to full permanent Public URLs
  if (trimmed.indexOf('/storage/v1/') === 0) {
    trimmed = baseUrl + trimmed;
  } else if (trimmed.indexOf('storage/v1/') === 0) {
    trimmed = baseUrl + '/' + trimmed;
  } else if (trimmed.indexOf(cleanBucket + '/') === 0) {
    trimmed = baseUrl + '/storage/v1/object/public/' + trimmed;
  } else if (trimmed.indexOf('products/') === 0 || trimmed.indexOf('customers/') === 0) {
    trimmed = baseUrl + '/storage/v1/object/public/' + cleanBucket + '/' + trimmed;
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    return '';
  }

  try {
    var parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.href;
  } catch (err) {
    return '';
  }
}

let supabaseClient = null;
try {
  if (typeof window !== 'undefined' && window.supabase && typeof window.supabase.createClient === 'function') {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
} catch (err) {
  console.warn('Supabase SDK init failed, using localStorage fallback:', err);
}

// ----------------- IN-MEMORY SUPERVISOR AUTH GUARD -----------------
let cachedSupToken = null;
let cachedSupUser = null;
let cachedSupCheckedAt = 0;

window.isSupervisorUser = function() {
  return Boolean(state && state.supervisor && state.supervisor.email);
};

function clearSupervisorAuthCache() {
  cachedSupToken = null;
  cachedSupUser = null;
  cachedSupCheckedAt = 0;
  if (typeof state !== 'undefined') {
    state.supervisor = null;
  }
}

async function verifyUserInSupervisorsTable(user) {
  if (!supabaseClient || !user || !user.email) return null;
  const email = String(user.email).trim().toLowerCase();
  if (!email) return null;
  const { data, error } = await supabaseClient
    .from('supervisors')
    .select('email, role')
    .ilike('email', email)
    .maybeSingle();

  if (error) {
    // Do not fall back to granting access when supervisors table check fails
    return null;
  }
  if (!data || !data.email) return null;
  return {
    id: String(user.id || ''),
    email: String(data.email || email).trim(),
    role: String(data.role || 'supervisor'),
  };
}

async function refreshSupervisorSession() {
  if (!supabaseClient || !supabaseClient.auth) {
    clearSupervisorAuthCache();
    if (typeof state !== 'undefined') state.authChecking = false;
    return null;
  }
  try {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error || !data || !data.session || !data.session.access_token || !data.session.user) {
      clearSupervisorAuthCache();
      return null;
    }
    const verified = await verifyUserInSupervisorsTable(data.session.user);
    if (!verified) {
      clearSupervisorAuthCache();
      return null;
    }
    cachedSupToken = data.session.access_token;
    cachedSupUser = verified;
    cachedSupCheckedAt = Date.now();
    if (typeof state !== 'undefined') state.supervisor = verified;
    return verified;
  } catch (err) {
    clearSupervisorAuthCache();
    return null;
  } finally {
    if (typeof state !== 'undefined') state.authChecking = false;
  }
}

async function verifyActiveSupervisorSession() {
  if (!supabaseClient || !supabaseClient.auth) {
    clearSupervisorAuthCache();
    return {
      ok: false,
      error: 'সুপারভাইজার অনুমোদনের জন্য Supabase Auth সংযোগ প্রয়োজন।',
    };
  }
  try {
    const { data } = await supabaseClient.auth.getSession();
    const session = data && data.session ? data.session : null;
    if (!session || !session.access_token || !session.user || !session.user.email) {
      clearSupervisorAuthCache();
      return {
        ok: false,
        error: 'রিড-অনলি মোড: ছবি আপলোড বা তথ্য পরিবর্তন করতে অনুগ্রহ করে সুপারভাইজার হিসেবে লগইন করুন।',
      };
    }

    const now = Date.now();
    if (
      cachedSupToken === session.access_token &&
      cachedSupUser &&
      now - cachedSupCheckedAt < 120000
    ) {
      if (typeof state !== 'undefined') state.supervisor = cachedSupUser;
      return { ok: true, user: cachedSupUser };
    }

    const verified = await verifyUserInSupervisorsTable(session.user);
    if (!verified) {
      clearSupervisorAuthCache();
      return {
        ok: false,
        error: 'এই ইমেইলটি অনুমোদিত সুপারভাইজার তালিকায় নেই (শুধু রিড-অনলি অনুমোদিত)।',
      };
    }

    cachedSupToken = session.access_token;
    cachedSupUser = verified;
    cachedSupCheckedAt = now;
    if (typeof state !== 'undefined') state.supervisor = verified;
    return { ok: true, user: verified };
  } catch (err) {
    clearSupervisorAuthCache();
    return {
      ok: false,
      error: 'সুপারভাইজার সেশন যাচাই করা যায়নি। আবার লগইন করুন।',
    };
  }
}

async function requireSupervisorAccess() {
  const check = await verifyActiveSupervisorSession();
  if (!check.ok) {
    showToast(check.error, 'error');
    openSupervisorLoginModal();
    updateSupervisorAuthUI();
    return false;
  }
  return true;
}

function updateSupervisorAuthUI() {
  const isSup = isSupervisorUser();
  const isBn = !state || state.lang === 'bn';
  const authBtn = document.getElementById('supervisor-auth-btn');
  if (authBtn) {
    if (isSup) {
      authBtn.textContent = isBn ? '🛡️ সুপারভাইজার' : '🛡️ Supervisor';
      authBtn.title = state.supervisor.email;
      authBtn.style.backgroundColor = 'rgba(16, 185, 129, 0.16)';
      authBtn.style.borderColor = 'rgba(16, 185, 129, 0.5)';
      authBtn.style.color = '#34d399';
    } else {
      authBtn.textContent = isBn ? '🔒 লগইন' : '🔒 Login';
      authBtn.title = isBn ? 'সুপারভাইজার লগইন' : 'Supervisor Login';
      authBtn.style.backgroundColor = '';
      authBtn.style.borderColor = '';
      authBtn.style.color = '';
    }
  }
  const resetBtn = document.getElementById('reset-data-btn');
  if (resetBtn) {
    resetBtn.style.display = isSup ? 'inline-flex' : 'none';
  }
  const newSaleBtn = document.getElementById('header-new-sale-btn');
  if (newSaleBtn) {
    if (isSup) {
      newSaleBtn.innerHTML = `<span>+</span><span>${isBn ? 'নতুন বিক্রি' : 'New Sale'}</span>`;
    } else {
      newSaleBtn.innerHTML = `<span>🔒</span><span>${isBn ? 'সুপারভাইজার লগইন' : 'Supervisor Login'}</span>`;
    }
  }
}

window.renderSupervisorLoginModal = function() {
  const body = document.getElementById('supervisor-login-modal-body');
  if (!body) return;
  const isBn = state.lang === 'bn';
  if (isSupervisorUser()) {
    body.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <div style="padding:14px; border-radius:12px; border:1px solid rgba(16,185,129,0.4); background:rgba(16,185,129,0.12); display:flex; align-items:center; gap:12px;">
          <div style="width:42px; height:42px; border-radius:9999px; background:#059669; color:#fff; display:flex; align-items:center; justify-content:center; font-size:1.2rem; flex-shrink:0;">🛡️</div>
          <div style="min-width:0;">
            <div style="font-weight:800; color:var(--color-primary);">${isBn ? 'সুপারভাইজার সেশন সক্রিয়' : 'Supervisor Session Active'}</div>
            <div class="font-mono" style="font-size:0.86rem; word-break:break-all;">${esc(state.supervisor.email)}</div>
          </div>
        </div>
        <p style="font-size:0.86rem; color:var(--color-text-muted); margin:0;">
          ${isBn ? 'এই ব্রাউজারে ছবি আপলোড, পণ্য/গ্রাহক এডিট, রিস্টক এবং বিক্রি এন্ট্রি করার সম্পূর্ণ অনুমোদন চালু রয়েছে।' : 'Full edit, photo upload, and sale entry access is enabled on this browser.'}
        </p>
        <div style="display:flex; gap:10px; justify-content:flex-end;">
          <button type="button" class="btn btn-outline" onclick="closeSupervisorLoginModal()">${isBn ? 'বন্ধ করুন' : 'Close'}</button>
          <button type="button" class="btn btn-primary" style="background:var(--color-danger); border-color:var(--color-danger);" onclick="handleSupervisorLogout()">🚪 ${isBn ? 'লগআউট করুন' : 'Sign Out'}</button>
        </div>
      </div>
    `;
    return;
  }

  body.innerHTML = `
    <form id="supervisor-login-form" onsubmit="handleSupervisorLoginSubmit(event)" style="display:flex; flex-direction:column; gap:14px;">
      <div style="padding:10px 12px; border-radius:10px; border:1px solid rgba(245,158,11,0.35); background:rgba(245,158,11,0.1); font-size:0.84rem;">
        ${isBn ? 'বর্তমানে অ্যাপটি <strong>রিড-অনলি</strong> অবস্থায় রয়েছে। শুধুমাত্র অনুমোদিত সুপারভাইজার লগইন করে ছবি বা তথ্য পরিবর্তন করতে পারবেন।' : 'Read-Only mode active. Sign in with an authorized supervisor account to edit or upload.'}
      </div>
      <div>
        <label class="form-label">${isBn ? 'সুপারভাইজার ইমেইল *' : 'Supervisor Email *'}</label>
        <input type="email" id="sup-login-email" class="form-control font-mono" placeholder="example@gmail.com" autocomplete="email" required ${state.isLoggingIn ? 'disabled' : ''} />
      </div>
      <div>
        <label class="form-label">${isBn ? 'পাসওয়ার্ড *' : 'Password *'}</label>
        <input type="password" id="sup-login-password" class="form-control font-mono" placeholder="••••••••" autocomplete="current-password" required ${state.isLoggingIn ? 'disabled' : ''} />
      </div>
      ${state.authError ? `<div style="padding:10px 12px; border-radius:10px; border:1px solid rgba(225,29,72,0.4); background:rgba(225,29,72,0.1); color:var(--color-danger); font-size:0.85rem; font-weight:700;">${esc(state.authError)}</div>` : ''}
      <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:4px;">
        <button type="button" class="btn btn-outline" onclick="closeSupervisorLoginModal()">${isBn ? 'বাতিল' : 'Cancel'}</button>
        <button type="submit" class="btn btn-primary" ${state.isLoggingIn ? 'disabled' : ''}>
          ${state.isLoggingIn ? (isBn ? '⏳ যাচাই হচ্ছে...' : 'Signing in...') : (isBn ? '🔓 লগইন করুন' : 'Sign In')}
        </button>
      </div>
    </form>
  `;
};

window.openSupervisorLoginModal = function() {
  state.authError = '';
  const overlay = document.getElementById('supervisor-login-modal-overlay');
  if (!overlay) return;
  renderSupervisorLoginModal();
  overlay.classList.add('active');
};

window.closeSupervisorLoginModal = function() {
  document.getElementById('supervisor-login-modal-overlay')?.classList.remove('active');
  state.authError = '';
};

window.handleSupervisorLoginSubmit = async function(e) {
  if (e && e.preventDefault) e.preventDefault();
  if (state.isLoggingIn) return;
  const email = (document.getElementById('sup-login-email')?.value || '').trim().toLowerCase();
  const password = document.getElementById('sup-login-password')?.value || '';
  if (!email || !password) {
    state.authError = 'ইমেইল এবং পাসওয়ার্ড দিন।';
    renderSupervisorLoginModal();
    return;
  }
  if (!supabaseClient || !supabaseClient.auth) {
    state.authError = 'Supabase Auth সংযুক্ত নয়।';
    renderSupervisorLoginModal();
    return;
  }

  state.isLoggingIn = true;
  state.authError = '';
  renderSupervisorLoginModal();

  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error || !data || !data.session || !data.user) {
      const msg = (error && error.message) || '';
      state.authError = msg.toLowerCase().includes('invalid login')
        ? 'ইমেইল বা পাসওয়ার্ড সঠিক নয়।'
        : (msg || 'লগইন ব্যর্থ হয়েছে।');
      return;
    }

    const verified = await verifyUserInSupervisorsTable(data.user);
    if (!verified) {
      await supabaseClient.auth.signOut().catch(() => {});
      clearSupervisorAuthCache();
      state.authError = 'এই ইমেইলটি সুপারভাইজার হিসেবে অনুমোদিত নয়। শুধুমাত্র অনুমোদিত মালিক/সুপারভাইজার এডিট করতে পারবেন।';
      return;
    }

    cachedSupToken = data.session.access_token;
    cachedSupUser = verified;
    cachedSupCheckedAt = Date.now();
    state.supervisor = verified;
    closeSupervisorLoginModal();
    showToast(`সুপারভাইজার লগইন সফল (${verified.email})!`, 'success');
    render();
  } catch (err) {
    state.authError = (err && err.message) || 'লগইন করতে সমস্যা হয়েছে।';
  } finally {
    state.isLoggingIn = false;
    if (document.getElementById('supervisor-login-modal-overlay')?.classList.contains('active')) {
      renderSupervisorLoginModal();
    }
    updateSupervisorAuthUI();
  }
};

window.handleSupervisorLogout = async function() {
  if (supabaseClient && supabaseClient.auth) {
    try { await supabaseClient.auth.signOut(); } catch (e) {}
  }
  clearSupervisorAuthCache();
  state.showAddCustomerForm = false;
  state.cart = [];
  closeProductModal();
  closeCustomerSettingsModal();
  closeSupervisorLoginModal();
  showToast(state.lang === 'bn' ? 'সুপারভাইজার লগআউট সম্পন্ন — এখন রিড-অনলি মোড।' : 'Signed out — Read-Only mode active.', 'info');
  render();
};

const STORAGE_KEYS = {
  PRODUCTS: 'standalone_agri_products',
  SALES: 'standalone_agri_sales',
  PURCHASES: 'standalone_agri_purchases',
  CUSTOMERS: 'standalone_agri_customers',
  LANG: 'standalone_agri_lang',
  THEME: 'standalone_agri_theme',
  TYPOGRAPHY: 'standalone_agri_typography',
};

const CATEGORIES = ['সব', 'ক্যারেট', 'কাগজ', 'অন্যান্য', 'বস্তা (পানি)', 'বস্তা (সাদা)', 'বস্তা (নিল)', 'বস্তা (নেট)'];

const DEFAULT_TYPOGRAPHY = { sizeScale: 'large', weight: '700', family: 'sutonny' };
const FONT_SIZE_MAP = { normal: '16.5px', large: '18px', xlarge: '20px' };
const FONT_FAMILY_MAP = {
  sutonny: "'SutonnyMJ', 'Noto Sans Bengali', 'Hind Siliguri', 'Outfit', system-ui, sans-serif",
  noto: "'Noto Sans Bengali', 'Hind Siliguri', 'Outfit', system-ui, sans-serif",
  hind: "'Hind Siliguri', 'Noto Sans Bengali', 'Outfit', system-ui, sans-serif",
};

const INITIAL_REGULAR_CUSTOMERS = [
  { id: 'cust_1', name: 'সাইফুল ইসলাম', shopName: 'মেসার্স সাইফুল ট্রেডার্স', phone: '01711-223344', shirtColor: '#059669', skinTone: '#d99b72', hairColor: '#1e293b', hasBeard: true },
  { id: 'cust_2', name: 'কামাল ইসলাম', shopName: 'কামাল ফল আড়ত', phone: '01812-334455', shirtColor: '#4f46e5', skinTone: '#c6865c', hairColor: '#0f172a', hasGlasses: true },
  { id: 'cust_3', name: 'মাসুদ রানা', shopName: 'মাসুদ এন্টারপ্রাইজ', phone: '01913-445566', shirtColor: '#d97706', skinTone: '#e2ab82', hairColor: '#27272a' },
  { id: 'cust_4', name: 'হাজী রফিকুল ইসলাম', shopName: 'রফিকুল অ্যান্ড সন্স', phone: '01714-556677', shirtColor: '#0d9488', skinTone: '#cf916a', hairColor: '#cbd5e1', hasBeard: true, hasCap: true },
  { id: 'cust_5', name: 'আব্দুল করিম', shopName: 'করিম সবজি ভান্ডার', phone: '01615-667788', shirtColor: '#2563eb', skinTone: '#b8764c', hairColor: '#18181b', hasBeard: true },
  { id: 'cust_6', name: 'জসিম উদ্দিন', shopName: 'জসিম বাণিজ্যালয়', phone: '01716-778899', shirtColor: '#e11d48', skinTone: '#dfa37a', hairColor: '#334155', hasGlasses: true },
  { id: 'cust_7', name: 'মিজানুর রহমান', shopName: 'মিজান ট্রেডিং', phone: '01817-889900', shirtColor: '#7c3aed', skinTone: '#c88a62', hairColor: '#0f172a' },
  { id: 'cust_8', name: 'তারেক আহমেদ', shopName: 'তারেক এগ্রো সাপ্লাই', phone: '01918-990011', shirtColor: '#0891b2', skinTone: '#e5b088', hairColor: '#1e293b', hasGlasses: true },
  { id: 'cust_9', name: 'ফারুক হোসেন', shopName: 'ফারুক কৃষি বাজার', phone: '01719-112233', shirtColor: '#ea580c', skinTone: '#bd7c52', hairColor: '#27272a', hasBeard: true },
  { id: 'cust_10', name: 'সোহেল মিয়া', shopName: 'সোহেল আড়তদারি', phone: '01511-224466', shirtColor: '#c026d3', skinTone: '#d6976e', hairColor: '#18181b' },
];

const INITIAL_PRODUCTS = [
  { id: 1, name: 'ক্যারেট - ১নং', category: 'ক্যারেট', buy_price: 260, sell_price: 300, unit: 'পিস', stock: 50, minStockAlert: 15 },
  { id: 2, name: 'ক্যারেট - ২নং', category: 'ক্যারেট', buy_price: 180, sell_price: 200, unit: 'পিস', stock: 50, minStockAlert: 15 },
  { id: 3, name: 'রিম (বড় সাদা কাগজ)', category: 'কাগজ', buy_price: 50, sell_price: 68, unit: 'কেজি', stock: 100, minStockAlert: 20 },
  { id: 4, name: 'কফি রিম (ছোট সাদা কাগজ)', category: 'কাগজ', buy_price: 60, sell_price: 80, unit: 'কেজি', stock: 100, minStockAlert: 20 },
  { id: 5, name: 'পেপার', category: 'কাগজ', buy_price: 55, sell_price: 70, unit: 'কেজি', stock: 100, minStockAlert: 20 },
  { id: 6, name: 'ফরমা', category: 'কাগজ', buy_price: 50, sell_price: 70, unit: 'কেজি', stock: 100, minStockAlert: 20 },
  { id: 7, name: 'সুতলি', category: 'অন্যান্য', buy_price: 210, sell_price: 240, unit: 'কেজি', stock: 100, minStockAlert: 20 },
  { id: 8, name: 'কাকড়া', category: 'অন্যান্য', buy_price: 117, sell_price: 150, unit: 'কেজি', stock: 100, minStockAlert: 20 },
  { id: 9, name: 'চান্দি', category: 'অন্যান্য', buy_price: 9, sell_price: 15, unit: 'পিস', stock: 200, minStockAlert: 30 },
  { id: 10, name: 'বেল্ট', category: 'অন্যান্য', buy_price: 32, sell_price: 42, unit: 'পিস', stock: 200, minStockAlert: 30 },
  { id: 11, name: 'ফম', category: 'অন্যান্য', buy_price: 1, sell_price: 2, unit: 'পিস', stock: 500, minStockAlert: 50 },
  { id: 12, name: 'কাটুন', category: 'অন্যান্য', buy_price: 65, sell_price: 70, unit: 'জোড়া', stock: 50, minStockAlert: 15 },
  { id: 13, name: 'পানি - ২৪/৪২', category: 'বস্তা (পানি)', buy_price: 21, sell_price: 28, unit: 'পিস', stock: 150, minStockAlert: 25 },
  { id: 14, name: 'পানি - ২৮/৪৫', category: 'বস্তা (পানি)', buy_price: 26, sell_price: 33, unit: 'পিস', stock: 150, minStockAlert: 25 },
  { id: 15, name: 'পানি - ২৮/৪৪', category: 'বস্তা (পানি)', buy_price: 26, sell_price: 33, unit: 'পিস', stock: 150, minStockAlert: 25 },
  { id: 16, name: 'পানি - ২৮/৪৮', category: 'বস্তা (পানি)', buy_price: 28, sell_price: 34, unit: 'পিস', stock: 150, minStockAlert: 25 },
  { id: 17, name: 'পানি - ৩০/৫২', category: 'বস্তা (পানি)', buy_price: 0, sell_price: 0, unit: 'পিস', stock: 0, minStockAlert: 20 },
  { id: 18, name: 'সাদা - ২৮/৪৬', category: 'বস্তা (সাদা)', buy_price: 0, sell_price: 0, unit: 'পিস', stock: 0, minStockAlert: 20 },
  { id: 19, name: 'সাদা - ২৮/৪৮', category: 'বস্তা (সাদা)', buy_price: 0, sell_price: 0, unit: 'পিস', stock: 0, minStockAlert: 20 },
  { id: 20, name: 'সাদা - ৩০/৫২', category: 'বস্তা (সাদা)', buy_price: 32, sell_price: 38, unit: 'পিস', stock: 150, minStockAlert: 25 },
  { id: 21, name: 'সাদা - ৩২/৫৬', category: 'বস্তা (সাদা)', buy_price: 30, sell_price: 40, unit: 'পিস', stock: 150, minStockAlert: 25 },
  { id: 22, name: 'নিল - ২৮/৪৮', category: 'বস্তা (নিল)', buy_price: 27, sell_price: 34, unit: 'পিস', stock: 150, minStockAlert: 25 },
  { id: 23, name: 'নিল - ৩০/৫২', category: 'বস্তা (নিল)', buy_price: 0, sell_price: 0, unit: 'পিস', stock: 0, minStockAlert: 20 },
  { id: 24, name: 'নেট - ২২/৩৮', category: 'বস্তা (নেট)', buy_price: 21, sell_price: 26, unit: 'পিস', stock: 150, minStockAlert: 25 },
  { id: 25, name: 'নেট - ২৪/৩৬', category: 'বস্তা (নেট)', buy_price: 0, sell_price: 0, unit: 'পিস', stock: 0, minStockAlert: 20 },
  { id: 26, name: 'নেট - ২৪/৪০', category: 'বস্তা (নেট)', buy_price: 24, sell_price: 28, unit: 'পিস', stock: 150, minStockAlert: 25 },
  { id: 27, name: 'নেট - ২৮/৪৬', category: 'বস্তা (নেট)', buy_price: 25, sell_price: 30, unit: 'পিস', stock: 150, minStockAlert: 25 },
  { id: 28, name: 'নেট - ৩০/৫২', category: 'বস্তা (নেট)', buy_price: 26, sell_price: 34, unit: 'পিস', stock: 150, minStockAlert: 25 },
  { id: 29, name: 'নেট - ৩২/৫৬', category: 'বস্তা (নেট)', buy_price: 34, sell_price: 40, unit: 'পিস', stock: 150, minStockAlert: 25 },
];

// ----------------- DATE, STORAGE & UI HELPERS -----------------
function getLocalDateKey(dateObj) {
  const d = dateObj || new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function getLocalMonthKey(dateObj) {
  const d = dateObj || new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function getLocalDateTimeForDate(dateKey, optionalTime) {
  const now = new Date();
  const todayKey = getLocalDateKey(now);
  const base =
    dateKey && /^\d{4}-\d{2}-\d{2}$/.test(String(dateKey).trim())
      ? String(dateKey).trim()
      : todayKey;
  const trimmedTime = String(optionalTime || '').trim();
  const timeMatch = trimmedTime.match(/^(\d{1,2}):(\d{2})/);
  if (timeMatch) {
    const h = Number(timeMatch[1]);
    const m = Number(timeMatch[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${base} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  if (base === todayKey) {
    return `${base} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
  return base;
}
function getSaleSortTimestamp(dateStr) {
  const raw = String(dateStr || '').trim();
  if (!raw) return 0;
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const hour = match[4] !== undefined ? Number(match[4]) : 0;
    const minute = match[5] !== undefined ? Number(match[5]) : 0;
    const second = match[6] !== undefined ? Number(match[6]) : 0;
    const dt = new Date(year, month, day, hour, minute, second);
    return isNaN(dt.getTime()) ? 0 : dt.getTime();
  }
  const parsed = new Date(raw).getTime();
  return isNaN(parsed) ? 0 : parsed;
}
function sortSalesByDate(list, order) {
  const dir = order === 'asc' ? 1 : -1;
  return [...(list || [])].sort((a, b) => {
    const ta = getSaleSortTimestamp(a && a.date);
    const tb = getSaleSortTimestamp(b && b.date);
    if (ta !== tb) return (ta - tb) * dir;
    const cmpDate = String((a && a.date) || '').localeCompare(String((b && b.date) || ''));
    if (cmpDate !== 0) return cmpDate * dir;
    return String((a && a.id) || '').localeCompare(String((b && b.id) || '')) * dir;
  });
}
function extractSaleDateKey(rawDate) {
  if (!rawDate) return '';
  const s = String(rawDate).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return isNaN(d.getTime()) ? '' : getLocalDateKey(d);
}
function isDateWithinLastDays(dateKey, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const todayKey = getLocalDateKey();
  const end = new Date(`${todayKey}T23:59:59`).getTime();
  const start = new Date(`${todayKey}T00:00:00`);
  start.setDate(start.getDate() - Math.max(0, days - 1));
  const target = new Date(`${dateKey}T12:00:00`).getTime();
  return target >= start.getTime() && target <= end;
}

// ----------------- REVISED BANGLADESH BENGALI CALENDAR HELPERS -----------------
const BN_DIGITS_MAP = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBengaliDigits(value) {
  return String(value).replace(/\d/g, (d) => BN_DIGITS_MAP[Number(d)]);
}

const BN_WEEKDAYS = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];

function parseSaleDateParts(dateStr) {
  const raw = String(dateStr || '').trim();
  if (!raw) return { dateKey: '', dateBn: '-', weekdayBn: '', timeBn: '', hasTime: false };

  let gYear = 0, gMonth = 0, gDay = 0, hour = null, minute = null;
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s]+(\d{1,2}):(\d{2}))?/);
  if (isoMatch) {
    gYear = Number(isoMatch[1]);
    gMonth = Number(isoMatch[2]);
    gDay = Number(isoMatch[3]);
    if (isoMatch[4] !== undefined && isoMatch[5] !== undefined) {
      hour = Number(isoMatch[4]);
      minute = Number(isoMatch[5]);
    }
  } else {
    const parsed = new Date(raw);
    if (!isNaN(parsed.getTime())) {
      gYear = parsed.getFullYear();
      gMonth = parsed.getMonth() + 1;
      gDay = parsed.getDate();
      hour = parsed.getHours();
      minute = parsed.getMinutes();
    }
  }

  if (!gYear || !gMonth || !gDay) {
    return { dateKey: '', dateBn: raw, weekdayBn: '', timeBn: '', hasTime: false };
  }

  const dObj = new Date(gYear, gMonth - 1, gDay);
  const weekdayBn = BN_WEEKDAYS[dObj.getDay()] || '';
  const monthName = GREG_MONTHS_BN[gMonth - 1] || '';
  const dateBn = `${toBengaliDigits(gDay)} ${monthName} ${toBengaliDigits(gYear)}`;
  const dateKey = `${gYear}-${String(gMonth).padStart(2, '0')}-${String(gDay).padStart(2, '0')}`;

  let timeBn = '';
  let hasTime = false;
  if (hour !== null && minute !== null && !isNaN(hour) && !isNaN(minute)) {
    hasTime = true;
    const period = hour < 4 ? 'রাত' : hour < 12 ? 'সকাল' : hour < 15 ? 'দুপুর' : hour < 18 ? 'বিকাল' : hour < 20 ? 'সন্ধ্যা' : 'রাত';
    const hour12 = hour % 12 === 0 ? 12 : hour % 12;
    timeBn = `${period} ${toBengaliDigits(String(hour12).padStart(2, '0'))}:${toBengaliDigits(String(minute).padStart(2, '0'))}`;
  }
  return { dateKey, dateBn, weekdayBn, timeBn, hasTime };
}

function getProductChipClass(productName, category) {
  const text = `${String(category || '')} ${String(productName || '')}`.toLowerCase();
  if (text.includes('ক্যারেট') || text.includes('crate')) return 'prod-chip-crate';
  if (text.includes('কার্টুন') || text.includes('কার্টন') || text.includes('carton')) return 'prod-chip-carton';
  if (text.includes('বেল্ট') || text.includes('belt') || text.includes('রশি') || text.includes('সুতলি')) return 'prod-chip-belt';
  if (text.includes('কাগজ') || text.includes('পেপার') || text.includes('নিউজপ্রিন্ট') || text.includes('রিম') || text.includes('paper') || text.includes('newsprint')) return 'prod-chip-paper';
  if (text.includes('পানি') || text.includes('water')) return 'prod-chip-sack-water';
  if (text.includes('নেট') || text.includes('net')) return 'prod-chip-sack-net';
  if (text.includes('নিল') || text.includes('নীল') || text.includes('blue')) return 'prod-chip-sack-blue';
  if (text.includes('বস্তা') || text.includes('sack')) return 'prod-chip-sack-white';
  return 'prod-chip-other';
}

function renderSaleDateMetaHtml(dateStr) {
  const p = parseSaleDateParts(dateStr);
  return `<div class="sale-date-stack">
    <span class="meta-chip meta-chip-date">📅 ${esc(p.dateBn)}</span>
    <div class="sale-date-subrow">
      ${p.weekdayBn ? `<span class="meta-chip meta-chip-day">${esc(p.weekdayBn)}</span>` : ''}
      ${p.timeBn ? `<span class="meta-chip meta-chip-time">🕒 ${esc(p.timeBn)}</span>` : ''}
    </div>
  </div>`;
}

function renderSaleProductChipsHtml(items) {
  const list = items || [];
  if (list.length === 0) return '<span style="color:var(--color-text-muted)">-</span>';
  return `<div class="sale-product-chips">${list.map((it) => {
    const title = cleanProductTitle(it.productName) || String(it.productName || 'পণ্য');
    const cls = getProductChipClass(title, it.category);
    const qtyStr = toBengaliDigits(Number(Number(it.quantity || 0).toFixed(2)));
    const priceStr = Number(it.totalAmount || 0) > 0 ? `৳ ${toBengaliDigits(Math.round(Number(it.totalAmount)).toLocaleString('en-US'))}` : '';
    return `<span class="prod-chip ${cls}"><span class="prod-chip-dot"></span><span class="prod-chip-name">${esc(title)}</span><span class="prod-chip-qty">${esc(qtyStr)} ${esc(it.unit || 'পিস')}</span>${priceStr ? `<span class="prod-chip-price">${esc(priceStr)}</span>` : ''}</span>`;
  }).join('')}</div>`;
}

const BN_MONTHS = [
  'বৈশাখ', 'জ্যৈষ্ঠ', 'আষাঢ়', 'শ্রাবণ', 'ভাদ্র', 'আশ্বিন',
  'কার্তিক', 'অগ্রহায়ণ', 'পৌষ', 'মাঘ', 'ফাল্গুন', 'চৈত্র',
];
const BN_MONTHS_EN = [
  'Boishakh', 'Jyoishtho', 'Asharh', 'Shrabon', 'Bhadro', 'Ashwin',
  'Kartik', 'Agrahayan', 'Poush', 'Magh', 'Falgun', 'Chaitra',
];
const GREG_MONTHS_BN = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
];

function formatBengaliOrdinalDay(day) {
  if (day === 1) return 'পহেলা';
  if (day === 2) return 'দোসরা';
  if (day === 3) return 'তেসরা';
  if (day === 4) return 'চৌঠা';
  const dStr = toBengaliDigits(day);
  return day <= 18 ? `${dStr}ই` : `${dStr}শে`;
}

function getBengaliDateInfo(dateInput) {
  let gYear;
  let gMonth; // 1-12
  let gDay;
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateInput)) {
    const parts = dateInput.slice(0, 10).split('-').map(Number);
    gYear = parts[0];
    gMonth = parts[1];
    gDay = parts[2];
  } else {
    const d = dateInput instanceof Date && !isNaN(dateInput.getTime()) ? dateInput : new Date();
    gYear = d.getFullYear();
    gMonth = d.getMonth() + 1;
    gDay = d.getDate();
  }

  const targetUtc = Date.UTC(gYear, gMonth - 1, gDay);
  const currentPohelaBoishakhUtc = Date.UTC(gYear, 3, 14);
  const bnStartGregYear = targetUtc >= currentPohelaBoishakhUtc ? gYear : gYear - 1;
  const pohelaBoishakhUtc = Date.UTC(bnStartGregYear, 3, 14);
  let remainingDays = Math.floor((targetUtc - pohelaBoishakhUtc) / 86400000);

  const febGregYear = bnStartGregYear + 1;
  const isBanglaLeapYear = (febGregYear % 4 === 0 && febGregYear % 100 !== 0) || (febGregYear % 400 === 0);
  const monthLengths = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, isBanglaLeapYear ? 30 : 29, 30];

  let monthIdx = 0;
  while (monthIdx < 11 && remainingDays >= monthLengths[monthIdx]) {
    remainingDays -= monthLengths[monthIdx];
    monthIdx += 1;
  }

  const day = remainingDays + 1;
  const year = bnStartGregYear - 593;
  const monthNameBn = BN_MONTHS[monthIdx];
  const monthNameEn = BN_MONTHS_EN[monthIdx];
  const ordinalDayBn = formatBengaliOrdinalDay(day);
  const yearBn = toBengaliDigits(year);
  const gregorianBn = `${toBengaliDigits(gDay)} ${GREG_MONTHS_BN[gMonth - 1]} ${toBengaliDigits(gYear)}`;
  const fullBn = `${ordinalDayBn} ${monthNameBn}, ${yearBn} বঙ্গাব্দ (${monthNameBn} মাস)`;
  const fullEn = `${day} ${monthNameEn}, ${year} BS (${monthNameEn} Month)`;

  return { day, monthIdx, monthNameBn, monthNameEn, year, ordinalDayBn, yearBn, gregorianBn, fullBn, fullEn };
}
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
function cleanProductTitle(name) {
  return String(name || '').replace(/\s*\(🟢 উপলব্ধ\)/g, '').replace(/\s*\(🔴 স্টক নেই\)/g, '').trim();
}
function formatTaka(num) {
  return '৳ ' + (Math.round((Number(num) || 0) * 100) / 100).toLocaleString('en-US');
}
function formatProfitValue(num) {
  if (!state || !state.showProfit) return '৳ •••';
  return formatTaka(num);
}
function formatProfitMargin(marginPct) {
  if (!state || !state.showProfit) return '••%';
  return `${marginPct}%`;
}
function normalizeCustomerPhoneKey(phone) {
  return String(phone || '').replace(/[\s\-+()]/g, '').trim();
}
function buildCombinedInvoiceItems(salesList) {
  const map = new Map();
  for (const sale of salesList) {
    for (const it of (sale.items || [])) {
      const title = cleanProductTitle(it.productName) || String(it.productName || '').trim() || 'পণ্য';
      const unit = String(it.unit || 'পিস').trim();
      const sellPrice = Number(it.sellPrice || 0);
      const qty = Number(it.quantity || 0);
      const amount = Number(it.totalAmount ?? qty * sellPrice);
      const cost = Number(it.totalCost ?? qty * Number(it.buyPrice || 0));
      const profit = Number(it.profit ?? (amount - cost));
      const key = `${title.toLowerCase()}__${unit.toLowerCase()}__${sellPrice}`;
      if (map.has(key)) {
        const ex = map.get(key);
        ex.quantity = Number((ex.quantity + qty).toFixed(2));
        ex.totalAmount = Number((ex.totalAmount + amount).toFixed(2));
        ex.totalCost = Number((ex.totalCost + cost).toFixed(2));
        ex.profit = Number((ex.profit + profit).toFixed(2));
      } else {
        map.set(key, {
          productId: it.productId,
          productName: title,
          category: it.category || '',
          quantity: Number(qty.toFixed(2)),
          unit,
          buyPrice: Number(it.buyPrice || 0),
          sellPrice,
          totalAmount: Number(amount.toFixed(2)),
          totalCost: Number(cost.toFixed(2)),
          profit: Number(profit.toFixed(2)),
        });
      }
    }
  }
  return Array.from(map.values());
}
function groupSalesByCustomer(salesList, sortOrder) {
  const activeSort = sortOrder === 'asc' ? 'asc' : 'desc';
  const groups = [];
  const indexed = (salesList || []).map((sale, idx) => ({ sale, idx }));

  for (const entry of indexed) {
    const { sale } = entry;
    const rawName = String(sale.customerName || '').trim() || 'সাধারণ কাস্টমার';
    const nameKey = rawName.toLowerCase().replace(/\s+/g, ' ');
    const rawPhone = String(sale.customerPhone || '').trim();
    const phoneKey = normalizeCustomerPhoneKey(rawPhone);

    let target = groups.find(
      (g) =>
        g.nameKey === nameKey &&
        (!phoneKey || !g.phoneKey || g.phoneKey === phoneKey)
    );

    if (!target) {
      const baseKey = phoneKey ? `${nameKey}::${phoneKey}` : nameKey;
      const groupKey = groups.some((g) => g.groupKey === baseKey)
        ? `${baseKey}__${groups.length}`
        : baseKey;
      target = {
        groupKey,
        nameKey,
        phoneKey,
        customerName: rawName,
        customerPhone: rawPhone,
        Image: sale.Image || null,
        entries: [],
      };
      groups.push(target);
    } else {
      if (!target.phoneKey && phoneKey) {
        target.phoneKey = phoneKey;
        target.customerPhone = rawPhone;
      }
      if (!target.Image && sale.Image) {
        target.Image = sale.Image;
      }
    }

    target.entries.push(entry);
  }

  const groupedList = groups.map((g) => {
    const chronological = [...g.entries]
      .sort((a, b) => {
        const ta = getSaleSortTimestamp(a.sale.date);
        const tb = getSaleSortTimestamp(b.sale.date);
        if (ta !== tb) return ta - tb;
        const cmp = String(a.sale.date || '').localeCompare(String(b.sale.date || ''));
        if (cmp !== 0) return cmp;
        return a.idx - b.idx;
      })
      .map((e) => e.sale);
    const earliestSale = chronological[0];
    const newestSale = chronological[chronological.length - 1];

    const itemMap = new Map();
    let totalAmount = 0;
    let totalCost = 0;
    let profit = 0;
    let discount = 0;
    let netPayable = 0;
    let paidAmount = 0;
    let dueAmount = 0;
    const paymentSet = new Set();

    for (const s of chronological) {
      totalAmount += Number(s.totalAmount || 0);
      totalCost += Number(s.totalCost || 0);
      profit += Number(s.profit || 0);
      discount += Number(s.discount || 0);
      netPayable += Number(s.netPayable || 0);
      paidAmount += Number(s.paidAmount || 0);
      dueAmount += Number(s.dueAmount || 0);
      if (s.paymentMethod) paymentSet.add(s.paymentMethod);

      for (const it of (s.items || [])) {
        const title = cleanProductTitle(it.productName) || String(it.productName || '').trim() || 'পণ্য';
        const unit = String(it.unit || 'পিস').trim();
        const qty = Number(it.quantity || 0);
        const key = `${title.toLowerCase()}__${unit.toLowerCase()}`;
        if (itemMap.has(key)) {
          const ex = itemMap.get(key);
          ex.quantity = Number((ex.quantity + qty).toFixed(2));
          ex.totalAmount = Number((ex.totalAmount + Number(it.totalAmount || 0)).toFixed(2));
          ex.profit = Number((ex.profit + Number(it.profit || 0)).toFixed(2));
        } else {
          itemMap.set(key, {
            productName: title,
            category: it.category || '',
            unit,
            quantity: Number(qty.toFixed(2)),
            totalAmount: Number(it.totalAmount || 0),
            profit: Number(it.profit || 0),
          });
        }
      }
    }

    const saleIds = g.entries.map((e) => String(e.sale.id));
    const memoNos = chronological.map((s) => s.memoNo).filter(Boolean);

    return {
      groupKey: g.groupKey,
      customerName: g.customerName,
      customerPhone: g.customerPhone,
      Image: g.Image,
      earliestDate: earliestSale.date || '',
      latestDate: newestSale.date || '',
      latestMemoNo: newestSale.memoNo || memoNos[memoNos.length - 1] || '',
      memoNos,
      saleIds,
      salesCount: chronological.length,
      mergedItems: Array.from(itemMap.values()),
      invoiceItems: buildCombinedInvoiceItems(chronological),
      totalAmount: Number(totalAmount.toFixed(2)),
      totalCost: Number(totalCost.toFixed(2)),
      profit: Number(profit.toFixed(2)),
      discount: Number(discount.toFixed(2)),
      netPayable: Number(netPayable.toFixed(2)),
      paidAmount: Number(paidAmount.toFixed(2)),
      dueAmount: Number(dueAmount.toFixed(2)),
      paymentMethodLabel: Array.from(paymentSet).join(', ') || newestSale.paymentMethod || 'ক্যাশ (Cash)',
    };
  });

  const dir = activeSort === 'asc' ? 1 : -1;
  return groupedList.sort((a, b) => {
    const ta = getSaleSortTimestamp(activeSort === 'asc' ? a.earliestDate : a.latestDate);
    const tb = getSaleSortTimestamp(activeSort === 'asc' ? b.earliestDate : b.latestDate);
    if (ta !== tb) return (ta - tb) * dir;
    return a.customerName.localeCompare(b.customerName) * dir;
  });
}
window.toggleProfitVisibility = function() {
  state.showProfit = !state.showProfit;
  render();
};
function renderProfitEyeBtn(size) {
  const isVisible = Boolean(state && state.showProfit);
  const isBn = !state || state.lang === 'bn';
  const label = isVisible
    ? (isBn ? 'লাভ লুকান' : 'Hide Profit')
    : (isBn ? 'লাভ দেখান' : 'Show Profit');
  const sizeCls = size === 'sm' ? ' sm' : '';
  const iconW = size === 'sm' ? 13 : 15;
  const eyeSvg = isVisible
    ? `<svg width="${iconW}" height="${iconW}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
    : `<svg width="${iconW}" height="${iconW}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
  return `<button type="button" class="profit-eye-btn${sizeCls}" onclick="event.stopPropagation(); toggleProfitVisibility();" title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="${isVisible ? 'true' : 'false'}">${eyeSvg}</button>`;
}
function getCategoryCardClass(cat) {
  const map = {
    'ক্যারেট': 'cat-crate',
    'কাগজ': 'cat-paper',
    'বস্তা (পানি)': 'cat-water',
    'বস্তা (সাদা)': 'cat-white',
    'বস্তা (নিল)': 'cat-blue',
    'বস্তা (নেট)': 'cat-net',
  };
  return map[cat] || 'cat-other';
}
function loadJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}
function saveJsonStorage(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}

function loadSavedTheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME) || localStorage.getItem('theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch (e) {}
  return document.documentElement.getAttribute('data-theme') === 'dark' || document.documentElement.classList.contains('dark')
    ? 'dark'
    : 'light';
}

// ----------------- APPLICATION STATE -----------------
const state = {
  products: [],
  sales: [],
  purchases: [],
  purchasesTableMissing: false,
  purchasesSyncError: '',
  purchasePeriodFilter: 'month',
  purchaseMonth: getLocalMonthKey(),
  purchaseSearchTerm: '',
  purchaseFormProductId: '',
  purchaseFormName: '',
  purchaseFormCategory: 'অন্যান্য',
  purchaseFormDate: getLocalDateKey(),
  purchaseFormUnit: 'পিস',
  purchaseFormQty: '',
  purchaseFormUnitPrice: '',
  purchaseFormSupplier: '',
  purchaseFormNote: '',
  purchaseFormAddToStock: false,
  isSavingPurchase: false,
  customers: JSON.parse(JSON.stringify(INITIAL_REGULAR_CUSTOMERS)),
  currentTab: 'dashboard',
  lang: 'bn',
  theme: loadSavedTheme(),
  typography: Object.assign({}, DEFAULT_TYPOGRAPHY, loadJsonStorage(STORAGE_KEYS.TYPOGRAPHY, {})),
  sessionDate: getLocalDateKey(),
  sessionTime: '',
  selectedCustomerId: 'cust_1',
  posCustomerName: 'সাইফুল ইসলাম',
  posCustomerPhone: '01711-223344',
  customerSearchTerm: '',
  showAddCustomerForm: false,
  showProfit: false,
  posCategoryFilter: 'সব',
  posProductSearch: '',
  cart: [],
  posDiscount: 0,
  posPaidAmount: '',
  posPaymentMethod: 'ক্যাশ (Cash)',
  posNote: '',
  editingCustomerId: null,
  productSearchTerm: '',
  productCategoryFilter: 'সব',
  productStockFilter: 'all',
  salesSearchTerm: '',
  salesDueFilter: 'all',
  salesDateMode: 'today',
  salesFilterDate: getLocalDateKey(),
  salesSortOrder: 'desc',
  analyticsMode: 'daily',
  analyticsDailyDate: getLocalDateKey(),
  analyticsMonth: getLocalMonthKey(),
  analyticsPeriodCustomer: ALL_CUSTOMERS_VALUE,
  analyticsCustomerName: ALL_CUSTOMERS_VALUE,
  analyticsCustRange: '30d',
  analyticsCustDate: getLocalDateKey(),
  editingProductId: null,
  modalProductImage: '',
  modalProductUploading: false,
  newCustomerPhotoUrl: '',
  newCustomerUploading: false,
  isSavingCustomer: false,
  isSavingCustomerEdit: false,
  uploadingCustomerId: null,
  uploadingProductId: null,
  isLoading: true,
  isSubmitting: false,
  syncMode: 'connecting',
  syncMessage: '',
  customersSyncError: '',
  storageRlsBlocked: false,
  storageRlsDismissed: false,
  supervisor: null,
  authChecking: true,
  isLoggingIn: false,
  authError: '',
};

// ----------------- THEME, TYPOGRAPHY & TOAST -----------------
function applyTypographySettings(cfg) {
  const t = cfg || state.typography || DEFAULT_TYPOGRAPHY;
  const root = document.documentElement;
  root.style.setProperty('--app-font-size', FONT_SIZE_MAP[t.sizeScale] || '18px');
  root.style.setProperty('--app-font-weight', t.weight || '700');
  root.style.setProperty('--app-font-family', FONT_FAMILY_MAP[t.family] || FONT_FAMILY_MAP.sutonny);
}

function applyTheme(theme, persist) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  const isDark = state.theme === 'dark';
  const root = document.documentElement;
  if (isDark) {
    root.setAttribute('data-theme', 'dark');
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
  } else {
    root.removeAttribute('data-theme');
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
  }
  if (persist !== false) {
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, state.theme);
      localStorage.setItem('theme', state.theme);
    } catch (e) {}
  }
  const btn = document.getElementById('theme-toggle-btn');
  if (btn) {
    const isBn = state.lang === 'bn';
    btn.textContent = isDark ? (isBn ? '☀️ লাইট' : '☀️ Light') : (isBn ? '🌙 ডার্ক' : '🌙 Dark');
    btn.setAttribute('aria-pressed', String(isDark));
  }
}

applyTheme(state.theme, false);

function showToast(message, type) {
  let box = document.getElementById('agri-toast-box');
  if (!box) {
    box = document.createElement('div');
    box.id = 'agri-toast-box';
    document.body.appendChild(box);
  }
  const bg = type === 'error' ? '#e11d48' : type === 'info' ? '#2563eb' : '#059669';
  const toast = document.createElement('div');
  toast.style.cssText = `background:${bg}; color:#fff; padding:12px 18px; border-radius:12px; font-weight:700; box-shadow:0 10px 25px rgba(0,0,0,0.22); max-width:360px; font-size:0.95rem; transition:opacity 0.25s ease;`;
  toast.textContent = message;
  box.appendChild(toast);
  const delayMs = type === 'error' ? 5800 : 3200;
  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 260);
  }, delayMs);
}

// ----------------- DATA NORMALIZATION & SUPABASE SYNC -----------------
let detectedProductCols = null;

function recordProductColumns(rows) {
  if (Array.isArray(rows) && rows.length > 0 && rows[0] && typeof rows[0] === 'object') {
    const next = new Set(detectedProductCols ? Array.from(detectedProductCols) : []);
    Object.keys(rows[0]).forEach((k) => next.add(k));
    detectedProductCols = next;
  }
}

function getPreferredProductImageCol() {
  if (detectedProductCols && detectedProductCols.size > 0) {
    const found = ['Image', 'image', 'image_url', 'photo_url'].find((k) => detectedProductCols.has(k));
    if (found) return found;
  }
  return 'Image';
}

function getPreferredMinStockCol() {
  if (detectedProductCols && detectedProductCols.size > 0) {
    const found = ['minStockAlert', 'min_stock_alert'].find((k) => detectedProductCols.has(k));
    if (found) return found;
  }
  return 'minStockAlert';
}

const PRODUCT_SCHEMA_CACHE_HINT =
  'Supabase products টেবিলে "Image" কলামটি schema cache-এ পাওয়া যাচ্ছে না। SQL Editor-এ Run করুন: ALTER TABLE public.products ADD COLUMN IF NOT EXISTS "Image" TEXT; NOTIFY pgrst, \'reload schema\';';

function toSafeNumber(raw, fallback) {
  const fb = typeof fallback === 'number' && Number.isFinite(fallback) ? fallback : 0;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : fb;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return fb;
    const parsed = parseFloat(trimmed);
    return Number.isFinite(parsed) ? parsed : fb;
  }
  return fb;
}

function toSafeIntId(raw, fallback) {
  const fb = typeof fallback === 'number' && Number.isSafeInteger(fallback) ? fallback : 0;
  if (typeof raw === 'number') {
    const t = Math.trunc(raw);
    return Number.isSafeInteger(t) && t > 0 ? t : fb;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+(\.\d+)?$/.test(trimmed)) return fb;
    const parsed = parseInt(trimmed, 10);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fb;
  }
  return fb;
}

async function resolveNextNumericTableId(tableName) {
  if (supabaseClient) {
    try {
      const { data } = await supabaseClient.from(tableName).select('id').limit(500);
      if (Array.isArray(data) && data.length > 0) {
        const nums = data.map((r) => toSafeIntId(r.id, 0)).filter((n) => n > 0);
        if (nums.length > 0) return Math.max(...nums) + 1;
      }
    } catch (e) {}
  }
  return Math.floor(Date.now() % 2147483647) || 1;
}

function normalizeProduct(raw) {
  const r = raw || {};
  return {
    id: toSafeIntId(r.id, 1),
    name: String(r.name || ''),
    category: String(r.category || 'অন্যান্য'),
    buy_price: Math.max(0, toSafeNumber(r.buy_price ?? r.buyPrice, 0)),
    sell_price: Math.max(0, toSafeNumber(r.sell_price ?? r.sellPrice, 0)),
    unit: String(r.unit || 'পিস'),
    stock: Math.max(0, toSafeNumber(r.stock, 0)),
    minStockAlert: Math.max(1, toSafeIntId(r.minStockAlert ?? r.min_stock_alert, 15)),
    Image: normalizeImageUrl(r.Image ?? r.image ?? r.image_url ?? r.photo_url),
  };
}

function normalizeSale(raw) {
  const r = raw || {};
  let items = [];
  if (Array.isArray(r.items)) items = r.items;
  else if (typeof r.items === 'string') {
    try { const parsed = JSON.parse(r.items); if (Array.isArray(parsed)) items = parsed; } catch (e) {}
  }
  const totalAmount = toSafeNumber(r.totalAmount ?? r.total_amount, 0);
  const discount = toSafeNumber(r.discount, 0);
  const netPayable = toSafeNumber(r.netPayable ?? r.net_payable, Math.max(0, totalAmount - discount));
  const paidAmount = toSafeNumber(r.paidAmount ?? r.paid_amount, netPayable);
  const dueAmount = toSafeNumber(r.dueAmount ?? r.due_amount, Math.max(0, netPayable - paidAmount));
  const totalCost = toSafeNumber(r.totalCost ?? r.total_cost, 0);
  const profit = toSafeNumber(r.profit, netPayable - totalCost);
  return {
    id: String(r.id),
    memoNo: String(r.memoNo ?? r.memo_no ?? ('MEMO-' + String(r.id).slice(-4))),
    customerName: String(r.customerName ?? r.customer_name ?? 'অজানা কাস্টমার'),
    customerPhone: String(r.customerPhone ?? r.customer_phone ?? r.phone ?? ''),
    Image: normalizeImageUrl(r.Image ?? r.image),
    items,
    totalAmount,
    totalCost,
    profit,
    discount,
    netPayable,
    paidAmount,
    dueAmount,
    paymentMethod: String(r.paymentMethod ?? r.payment_method ?? 'ক্যাশ (Cash)'),
    date: String(r.date || getLocalDateTimeForDate(getLocalDateKey())),
    note: String(r.note || ''),
  };
}

let detectedCustomerCols = null;
let detectedCustomerIdIsNumeric = false;

function recordCustomerColumns(rows) {
  if (Array.isArray(rows) && rows.length > 0 && rows[0] && typeof rows[0] === 'object') {
    const first = rows[0];
    const next = new Set(detectedCustomerCols ? Array.from(detectedCustomerCols) : []);
    Object.keys(first).forEach((k) => next.add(k));
    detectedCustomerCols = next;
    if (
      typeof first.id === 'number' ||
      (typeof first.id === 'string' && /^\d+$/.test(first.id.trim()))
    ) {
      detectedCustomerIdIsNumeric = true;
    }
  }
}

function normalizeCustomer(raw, fallbackVisuals) {
  const r = raw || {};
  const rawId = r.id !== undefined && r.id !== null ? String(r.id) : '';
  const name = String(r.name ?? r.customerName ?? r.customer_name ?? r.full_name ?? (fallbackVisuals && fallbackVisuals.name) ?? '').trim();
  const matchedInit = INITIAL_REGULAR_CUSTOMERS.find(
    (c) => (rawId && c.id === rawId) || (name && c.name.trim() === name)
  );
  const visuals = fallbackVisuals || matchedInit || {};
  const colors = ['#059669', '#4f46e5', '#d97706', '#0891b2', '#e11d48'];
  return {
    id: rawId || visuals.id || ('cust_' + Date.now()),
    name,
    shopName: String(r.shopName ?? r.shop_name ?? r.shop ?? r.business_name ?? visuals.shopName ?? 'নিয়মিত ক্রেতা').trim() || 'নিয়মিত ক্রেতা',
    phone: String(r.phone ?? r.customerPhone ?? r.customer_phone ?? r.mobile ?? visuals.phone ?? '').trim(),
    Image: normalizeImageUrl(r.Image ?? r.image ?? r.image_url ?? r.photo_url ?? r.avatar_url ?? visuals.Image),
    customPhoto: '',
    shirtColor: visuals.shirtColor || colors[Math.abs(name.length) % colors.length],
    skinTone: visuals.skinTone || '#d99b72',
    hairColor: visuals.hairColor || '#1e293b',
    hasBeard: Boolean(visuals.hasBeard),
    hasGlasses: Boolean(visuals.hasGlasses),
    hasCap: Boolean(visuals.hasCap),
  };
}

function mergeFetchedCustomersWithVisuals(rows, cachedCustomers) {
  recordCustomerColumns(rows);
  const cachedById = {};
  const cachedByName = {};
  (cachedCustomers || []).forEach((c) => {
    if (c && c.id) cachedById[String(c.id)] = c;
    if (c && c.name) cachedByName[String(c.name).trim()] = c;
  });
  return (rows || [])
    .map((row) => {
      const rId = row.id !== undefined && row.id !== null ? String(row.id) : '';
      const rName = String(row.name ?? row.customerName ?? row.customer_name ?? row.full_name ?? '').trim();
      const cachedMatch = (rId && cachedById[rId]) || (rName && cachedByName[rName]) || null;
      const initMatch = INITIAL_REGULAR_CUSTOMERS.find((c) => (rId && c.id === rId) || (rName && c.name.trim() === rName)) || null;
      return normalizeCustomer(row, cachedMatch || initMatch);
    })
    .filter((c) => Boolean(c.name));
}

function buildAdaptiveCustomerPayload(cust, includeId) {
  const cleanImage = normalizeImageUrl(cust.Image) || null;
  const cleanName = String(cust.name || '').trim();
  const cleanShop = String(cust.shopName || '').trim() || 'নিয়মিত ক্রেতা';
  const cleanPhone = String(cust.phone || '').trim();
  const rawCustId = String(cust.id || '').trim();
  const isNumericId = /^\d+$/.test(rawCustId);
  const allowId = includeId && Boolean(rawCustId) && (!detectedCustomerIdIsNumeric || isNumericId);

  if (detectedCustomerCols && detectedCustomerCols.size > 0) {
    const payload = {};
    if (allowId && detectedCustomerCols.has('id')) {
      payload.id = detectedCustomerIdIsNumeric ? toSafeIntId(rawCustId, 0) : rawCustId;
    }
    const nameCol = ['name', 'customerName', 'customer_name', 'full_name'].find((k) => detectedCustomerCols.has(k));
    if (nameCol) payload[nameCol] = cleanName;
    const shopCol = ['shopName', 'shop_name', 'shop', 'business_name'].find((k) => detectedCustomerCols.has(k));
    if (shopCol) payload[shopCol] = cleanShop;
    const phoneCol = ['phone', 'customerPhone', 'customer_phone', 'mobile'].find((k) => detectedCustomerCols.has(k));
    if (phoneCol) payload[phoneCol] = cleanPhone;
    const imgCol = ['Image', 'image', 'image_url', 'photo_url', 'avatar_url'].find((k) => detectedCustomerCols.has(k));
    if (imgCol) payload[imgCol] = cleanImage;
    return payload;
  }

  const base = {
    name: cleanName,
    shopName: cleanShop,
    phone: cleanPhone,
    Image: cleanImage,
  };
  if (allowId) {
    base.id = detectedCustomerIdIsNumeric ? toSafeIntId(rawCustId, 0) : rawCustId;
  }
  return base;
}

function extractMissingCustomerColumn(errMsg) {
  const m1 = String(errMsg || '').match(/Could not find the '([^']+)' column/i);
  if (m1 && m1[1]) return m1[1];
  const m2 = String(errMsg || '').match(/column "([^"]+)" of relation/i);
  if (m2 && m2[1]) return m2[1];
  const m3 = String(errMsg || '').match(/column [a-z0-9_]+\.([a-zA-Z0-9_]+) does not exist/i);
  if (m3 && m3[1]) return m3[1];
  return null;
}

function adaptCustomerPayloadOnError(payload, errMsg, cust, triedKeys) {
  const missingCol = extractMissingCustomerColumn(errMsg);
  if (!missingCol) return null;
  const next = Object.assign({}, payload);
  const cleanImage = normalizeImageUrl(cust.Image) || null;
  const swapOrDrop = (currKey, candidates, val) => {
    if (!(currKey in next)) return false;
    delete next[currKey];
    triedKeys.add(currKey);
    for (let i = 0; i < candidates.length; i++) {
      if (!triedKeys.has(candidates[i])) {
        next[candidates[i]] = val;
        triedKeys.add(candidates[i]);
        return true;
      }
    }
    return true;
  };
  if (['shopName', 'shop_name', 'shop', 'business_name'].includes(missingCol)) {
    swapOrDrop(missingCol, ['shop_name', 'shop', 'business_name'], String(cust.shopName || '').trim() || 'নিয়মিত ক্রেতা');
    return next;
  }
  if (['Image', 'image', 'image_url', 'photo_url', 'avatar_url'].includes(missingCol)) {
    swapOrDrop(missingCol, ['image', 'image_url', 'photo_url'], cleanImage);
    return next;
  }
  if (['phone', 'customerPhone', 'customer_phone', 'mobile'].includes(missingCol)) {
    swapOrDrop(missingCol, ['customerPhone', 'customer_phone', 'mobile'], String(cust.phone || '').trim());
    return next;
  }
  if (['name', 'customerName', 'customer_name', 'full_name'].includes(missingCol)) {
    swapOrDrop(missingCol, ['customerName', 'customer_name', 'full_name'], String(cust.name || '').trim());
    return next;
  }
  if (missingCol in next) {
    delete next[missingCol];
    triedKeys.add(missingCol);
    return next;
  }
  return null;
}

function formatCustomerDbError(err, actionLabel) {
  const msg = (err && err.message) ? err.message : 'Supabase customers query failed';
  const code = (err && err.code) ? err.code : '';
  if (code === '42501' || msg.toLowerCase().includes('row-level security')) {
    return `customers টেবিলে RLS পলিসি ব্লক করেছে (${actionLabel})। anon/authenticated রোলের জন্য SELECT, INSERT ও UPDATE পলিসি চালু আছে কিনা যাচাই করুন: ${msg}`;
  }
  return msg;
}

async function insertCustomerToDb(cust) {
  const authCheck = await verifyActiveSupervisorSession();
  if (!authCheck.ok) return { ok: false, error: authCheck.error };
  if (!supabaseClient) return { ok: false, error: 'Supabase ক্লায়েন্ট সংযুক্ত নয়।' };
  let payload = buildAdaptiveCustomerPayload(cust, true);
  const triedKeys = new Set(Object.keys(payload));
  try {
    let res = await supabaseClient.from('customers').insert([payload]).select();
    for (let attempt = 0; attempt < 6 && res.error; attempt++) {
      const code = res.error.code || '';
      const msg = res.error.message || '';
      const lower = msg.toLowerCase();
      if (code === '22P02' && 'id' in payload) {
        if (lower.includes('bigint') || lower.includes('integer')) {
          detectedCustomerIdIsNumeric = true;
        }
        const clone = Object.assign({}, payload);
        delete clone.id;
        payload = clone;
        res = await supabaseClient.from('customers').insert([payload]).select();
        continue;
      }
      if ((code === '23502' || lower.includes('null value in column "id"')) && !('id' in payload)) {
        if (detectedCustomerIdIsNumeric) {
          const nextNumId = await resolveNextNumericTableId('customers');
          payload = Object.assign({}, payload, { id: nextNumId });
          res = await supabaseClient.from('customers').insert([payload]).select();
          continue;
        }
        const fallbackTextId = cust.id && !detectedCustomerIdIsNumeric ? cust.id : generateFallbackUuid();
        payload = Object.assign({}, payload, { id: fallbackTextId });
        res = await supabaseClient.from('customers').insert([payload]).select();
        if (res.error && res.error.code === '22P02') {
          const lower2 = (res.error.message || '').toLowerCase();
          if (lower2.includes('bigint') || lower2.includes('integer')) {
            detectedCustomerIdIsNumeric = true;
            const nextNumId = await resolveNextNumericTableId('customers');
            payload = Object.assign({}, payload, { id: nextNumId });
          } else {
            payload = Object.assign({}, payload, { id: generateFallbackUuid() });
          }
          res = await supabaseClient.from('customers').insert([payload]).select();
        }
        continue;
      }
      if (code === 'PGRST204' || code === '42703' || lower.includes('column')) {
        const adapted = adaptCustomerPayloadOnError(payload, msg, cust, triedKeys);
        if (adapted) {
          payload = adapted;
          res = await supabaseClient.from('customers').insert([payload]).select();
          continue;
        }
      }
      break;
    }
    if (res.error) return { ok: false, error: formatCustomerDbError(res.error, 'INSERT') };
    if (Array.isArray(res.data) && res.data.length > 0) {
      recordCustomerColumns(res.data);
      return { ok: true, customer: normalizeCustomer(res.data[0], cust) };
    }
    return { ok: true, customer: cust };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Network error' };
  }
}

async function updateCustomerInDb(cust, previousName) {
  const authCheck = await verifyActiveSupervisorSession();
  if (!authCheck.ok) return { ok: false, error: authCheck.error };
  if (!supabaseClient) return { ok: false, error: 'Supabase ক্লায়েন্ট সংযুক্ত নয়।' };
  let payload = buildAdaptiveCustomerPayload(cust, false);
  const triedKeys = new Set(Object.keys(payload));

  async function runUpdate(matchCol, matchVal) {
    let res = await supabaseClient.from('customers').update(payload).eq(matchCol, matchVal).select();
    for (let attempt = 0; attempt < 6 && res.error; attempt++) {
      const code = res.error.code || '';
      const msg = res.error.message || '';
      const lower = msg.toLowerCase();
      if (code === 'PGRST204' || code === '42703' || lower.includes('column')) {
        const adapted = adaptCustomerPayloadOnError(payload, msg, cust, triedKeys);
        if (adapted) {
          payload = adapted;
          res = await supabaseClient.from('customers').update(payload).eq(matchCol, matchVal).select();
          continue;
        }
      }
      break;
    }
    return res;
  }

  try {
    const canMatchById = Boolean(cust.id) && (!detectedCustomerIdIsNumeric || /^\d+$/.test(String(cust.id).trim()));
    let res = canMatchById ? await runUpdate('id', cust.id) : { data: [], error: null };
    if (res.error && res.error.code === '22P02') {
      const lowerErr = (res.error.message || '').toLowerCase();
      if (lowerErr.includes('bigint') || lowerErr.includes('integer')) {
        detectedCustomerIdIsNumeric = true;
      }
    }
    const notMatched = (res.error && res.error.code === '22P02') || (!res.error && (!res.data || res.data.length === 0));
    if (notMatched) {
      const nameCol = (detectedCustomerCols && ['name', 'customerName', 'customer_name', 'full_name'].find((k) => detectedCustomerCols.has(k))) || 'name';
      const searchName = String(previousName || cust.name || '').trim();
      if (searchName) res = await runUpdate(nameCol, searchName);
    }
    if (!res.error && (!res.data || res.data.length === 0)) {
      return await insertCustomerToDb(cust);
    }
    if (res.error) return { ok: false, error: formatCustomerDbError(res.error, 'UPDATE') };
    if (Array.isArray(res.data) && res.data.length > 0) {
      recordCustomerColumns(res.data);
      return { ok: true, customer: normalizeCustomer(res.data[0], cust) };
    }
    return { ok: true, customer: cust };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Network error' };
  }
}

window.loadState = async function() {
  try {
    const savedLang = localStorage.getItem(STORAGE_KEYS.LANG);
    if (savedLang === 'bn' || savedLang === 'en') state.lang = savedLang;
    applyTheme(loadSavedTheme(), false);
    state.typography = Object.assign({}, DEFAULT_TYPOGRAPHY, loadJsonStorage(STORAGE_KEYS.TYPOGRAPHY, {}));
    applyTypographySettings(state.typography);
  } catch (e) {}

  state.isLoading = true;
  render();
  await refreshSupervisorSession();

  const savedCust = loadJsonStorage(STORAGE_KEYS.CUSTOMERS, null);
  const cachedCustomers = Array.isArray(savedCust) && savedCust.length > 0 ? savedCust : JSON.parse(JSON.stringify(INITIAL_REGULAR_CUSTOMERS));
  state.customers = cachedCustomers;
  const fallbackProducts = (loadJsonStorage(STORAGE_KEYS.PRODUCTS, []) || []).map(normalizeProduct);
  const fallbackSales = (loadJsonStorage(STORAGE_KEYS.SALES, []) || []).map(normalizeSale);
  const fallbackPurchases = dedupePurchasesById((loadJsonStorage(STORAGE_KEYS.PURCHASES, []) || []).map(normalizePurchase));

  if (!supabaseClient) {
    state.products = fallbackProducts.length > 0 ? fallbackProducts : JSON.parse(JSON.stringify(INITIAL_PRODUCTS));
    state.sales = sortSalesByDate(fallbackSales, 'desc');
    state.purchases = fallbackPurchases;
    state.syncMode = 'local';
    state.syncMessage = 'Supabase SDK লোড হয়নি, লোকাল স্টোরেজে চলছে';
    state.isLoading = false;
    render();
    return;
  }

  try {
    const [prodRes, salesRes, custRes, purRes] = await Promise.all([
      supabaseClient.from('products').select('*').order('id', { ascending: true }),
      supabaseClient.from('sales').select('*').order('date', { ascending: false }),
      supabaseClient.from('customers').select('*'),
      fetchPurchasesFromSupabase(),
    ]);

    if (purRes && purRes.ok) {
      const localOnly = fallbackPurchases.filter((p) => String(p.id).startsWith('local_pur_'));
      state.purchases = dedupePurchasesById([...(purRes.purchases || []), ...localOnly]);
      state.purchasesTableMissing = false;
      state.purchasesSyncError = '';
      saveJsonStorage(STORAGE_KEYS.PURCHASES, state.purchases);
    } else if (purRes) {
      state.purchases = fallbackPurchases;
      state.purchasesTableMissing = Boolean(purRes.missingTable);
      state.purchasesSyncError = purRes.error || '';
    }

    if (!custRes.error && Array.isArray(custRes.data) && custRes.data.length > 0) {
      state.customers = mergeFetchedCustomersWithVisuals(custRes.data, cachedCustomers);
      state.customersSyncError = '';
      saveJsonStorage(STORAGE_KEYS.CUSTOMERS, state.customers);
    } else if (custRes.error) {
      state.customersSyncError = formatCustomerDbError(custRes.error, 'SELECT');
      console.warn('Supabase customers select error:', custRes.error);
    } else {
      state.customersSyncError = '';
    }

    if (prodRes.error || salesRes.error) {
      const errObj = prodRes.error || salesRes.error;
      state.products = fallbackProducts.length > 0 ? fallbackProducts : JSON.parse(JSON.stringify(INITIAL_PRODUCTS));
      state.sales = sortSalesByDate(fallbackSales, 'desc');
      state.syncMode = 'local';
      state.syncMessage = errObj.message || 'Supabase fetch error';
    } else {
      const cachedProdImgMap = {};
      fallbackProducts.forEach((fp) => {
        const img = normalizeImageUrl(fp.Image);
        if (fp.id && img) cachedProdImgMap[String(fp.id)] = img;
      });
      const cachedSaleImgMap = {};
      fallbackSales.forEach((fs) => {
        const img = normalizeImageUrl(fs.Image);
        if (fs.id && img) cachedSaleImgMap[String(fs.id)] = img;
      });

      recordProductColumns(prodRes.data);
      const rawProducts = (prodRes.data || []).map((row) => {
        const p = normalizeProduct(row);
        if (!normalizeImageUrl(p.Image) && cachedProdImgMap[String(p.id)]) {
          p.Image = cachedProdImgMap[String(p.id)];
        }
        return p;
      });
      const seenProdIds = new Set();
      let maxProdId = rawProducts.reduce((m, p) => Math.max(m, Number(p.id) || 0), 0);
      const dedupedProducts = [];
      rawProducts.forEach((p) => {
        if (!seenProdIds.has(p.id)) {
          seenProdIds.add(p.id);
          dedupedProducts.push(p);
        } else {
          const existing = dedupedProducts.find((x) => x.id === p.id);
          if (existing && existing.name.trim() === String(p.name || '').trim()) {
            if (!existing.Image && p.Image) existing.Image = p.Image;
          } else {
            maxProdId += 1;
            dedupedProducts.push(Object.assign({}, p, { id: maxProdId }));
          }
        }
      });
      state.products = dedupedProducts.sort((a, b) => a.id - b.id);

      const seenSaleIds = new Set();
      state.sales = [];
      (salesRes.data || []).forEach((row) => {
        const s = normalizeSale(row);
        if (!normalizeImageUrl(s.Image) && cachedSaleImgMap[String(s.id)]) {
          s.Image = cachedSaleImgMap[String(s.id)];
        }
        if (!seenSaleIds.has(s.id)) {
          seenSaleIds.add(s.id);
          state.sales.push(s);
        }
      });
      state.sales = sortSalesByDate(state.sales, 'desc');
      syncCustomerImagesFromSales();

      if (state.customers.length > 0) {
        const currentSelected = state.customers.find((c) => c.id === state.selectedCustomerId) || state.customers.find((c) => c.name === state.posCustomerName);
        if (!currentSelected) {
          state.selectedCustomerId = state.customers[0].id;
          state.posCustomerName = state.customers[0].name;
          state.posCustomerPhone = state.customers[0].phone || '';
        }
      }

      state.syncMode = 'supabase';
      state.syncMessage = state.customersSyncError ? ('customers: ' + state.customersSyncError) : '';
      saveJsonStorage(STORAGE_KEYS.PRODUCTS, state.products);
      saveJsonStorage(STORAGE_KEYS.SALES, state.sales);
    }
  } catch (err) {
    state.products = fallbackProducts.length > 0 ? fallbackProducts : JSON.parse(JSON.stringify(INITIAL_PRODUCTS));
    state.sales = sortSalesByDate(fallbackSales, 'desc');
    state.purchases = fallbackPurchases;
    syncCustomerImagesFromSales();
    state.syncMode = 'local';
    state.syncMessage = err && err.message ? err.message : 'Network error';
  }

  state.isLoading = false;
  render();
};

function syncCustomerImagesFromSales() {
  const map = {};
  (state.sales || []).forEach((s) => {
    const key = String(s.customerName || '').trim();
    const img = normalizeImageUrl(s.Image);
    if (key && img && !map[key]) map[key] = img;
  });
  let changed = false;
  state.customers = (state.customers || []).map((c) => {
    const directImg = normalizeImageUrl(c.Image);
    if (directImg) return c;
    const key = String(c.name || '').trim();
    const fromSale = map[key];
    if (fromSale) {
      changed = true;
      return Object.assign({}, c, { Image: fromSale });
    }
    return c;
  });
  if (changed) saveJsonStorage(STORAGE_KEYS.CUSTOMERS, state.customers);
}

function getCustomerImageUrl(customerName, custObj) {
  const c = custObj || (state.customers || []).find((cu) => cu.name === customerName);
  const directCust = normalizeImageUrl(c && (c.Image || c.customPhoto));
  if (directCust) return directCust;
  const key = String(customerName || (c && c.name) || '').trim();
  if (key) {
    const foundSale = (state.sales || []).find((s) => String(s.customerName || '').trim() === key && normalizeImageUrl(s.Image));
    if (foundSale) return normalizeImageUrl(foundSale.Image);
  }
  return '';
}

function getProductByTitle(title) {
  const clean = cleanProductTitle(title);
  return (state.products || []).find((p) => cleanProductTitle(p.name) === clean) || null;
}

async function saveProductToDb(product) {
  const authCheck = await verifyActiveSupervisorSession();
  if (!authCheck.ok) return { ok: false, error: authCheck.error };
  saveJsonStorage(STORAGE_KEYS.PRODUCTS, state.products);
  if (!supabaseClient) return { ok: false, error: 'Offline mode' };

  const cleanImage = normalizeImageUrl(product.Image) || null;
  const imgCol = getPreferredProductImageCol();
  const minStockCol = getPreferredMinStockCol();

  let safeId = toSafeIntId(product.id, 0);
  if (safeId <= 0) {
    safeId = await resolveNextNumericTableId('products');
  }
  let safeBuy = Math.max(0, toSafeNumber(product.buy_price, 0));
  let safeSell = Math.max(0, toSafeNumber(product.sell_price, 0));
  let safeStock = Math.max(0, toSafeNumber(product.stock, 0));
  let safeMinAlert = Math.max(1, Math.round(toSafeNumber(product.minStockAlert, 15)));

  const payload = {
    id: safeId,
    name: String(product.name || '').trim(),
    category: String(product.category || 'অন্যান্য'),
    buy_price: safeBuy,
    sell_price: safeSell,
    unit: String(product.unit || 'পিস'),
    stock: safeStock,
  };
  payload[minStockCol] = safeMinAlert;
  payload[imgCol] = cleanImage;

  const triedImgCols = new Set([imgCol]);
  const triedMinCols = new Set([minStockCol]);
  const imgCandidates = ['Image', 'image', 'image_url', 'photo_url'];
  const minCandidates = ['minStockAlert', 'min_stock_alert'];

  try {
    let res = await supabaseClient.from('products').upsert([payload]).select();

    for (let attempt = 0; attempt < 6 && res.error; attempt++) {
      const code = res.error.code || '';
      const errMsg = res.error.message || '';
      const lower = errMsg.toLowerCase();

      if (code === '22P02' || lower.includes('invalid input syntax for type bigint') || lower.includes('invalid input syntax for type integer')) {
        safeBuy = Math.round(safeBuy);
        safeSell = Math.round(safeSell);
        safeStock = Math.round(safeStock);
        safeMinAlert = Math.round(safeMinAlert);
        payload.buy_price = safeBuy;
        payload.sell_price = safeSell;
        payload.stock = safeStock;
        minCandidates.forEach((mk) => {
          if (mk in payload) payload[mk] = safeMinAlert;
        });
        if (lower.includes('uuid') && 'id' in payload) {
          delete payload.id;
        } else {
          payload.id = toSafeIntId(payload.id, safeId);
        }
        res = await supabaseClient.from('products').upsert([payload]).select();
        continue;
      }

      if ((code === '23502' || lower.includes('null value in column "id"')) && !('id' in payload)) {
        payload.id = await resolveNextNumericTableId('products');
        res = await supabaseClient.from('products').upsert([payload]).select();
        continue;
      }

      const isColErr = code === 'PGRST204' || code === '42703' || lower.includes('schema cache') || lower.includes('column');
      if (!isColErr) break;

      const missing = extractMissingCustomerColumn(errMsg);
      if (missing && imgCandidates.includes(missing) && (missing in payload)) {
        delete payload[missing];
        const nextImg = imgCandidates.find((c) => !triedImgCols.has(c));
        if (nextImg) {
          triedImgCols.add(nextImg);
          payload[nextImg] = cleanImage;
          res = await supabaseClient.from('products').upsert([payload]).select();
          continue;
        }
        if (cleanImage) {
          return { ok: false, error: PRODUCT_SCHEMA_CACHE_HINT };
        }
        res = await supabaseClient.from('products').upsert([payload]).select();
        continue;
      }

      if (missing && minCandidates.includes(missing) && (missing in payload)) {
        delete payload[missing];
        const nextMin = minCandidates.find((c) => !triedMinCols.has(c));
        if (nextMin) {
          triedMinCols.add(nextMin);
          payload[nextMin] = safeMinAlert;
        }
        res = await supabaseClient.from('products').upsert([payload]).select();
        continue;
      }

      if (missing && (missing in payload)) {
        delete payload[missing];
        res = await supabaseClient.from('products').upsert([payload]).select();
        continue;
      }
      break;
    }

    if (res.error) {
      const code = res.error.code || '';
      const msg = res.error.message || '';
      if (code === '42501' || msg.toLowerCase().includes('row-level security')) {
        return {
          ok: false,
          error: `products টেবিলে RLS পলিসি ব্লক করেছে (INSERT/UPDATE)। SQL Editor থেকে "Allow public read/write on products" পলিসি চালু করুন: ${msg}`,
        };
      }
      return { ok: false, error: msg };
    }
    if (Array.isArray(res.data) && res.data.length > 0) {
      recordProductColumns(res.data);
      state.syncMode = 'supabase';
      return { ok: true, product: normalizeProduct(res.data[0]) };
    }
    state.syncMode = 'supabase';
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Network error' };
  }
}

async function updateProductImageInDb(prodId, imageUrl, fallbackProd) {
  const authCheck = await verifyActiveSupervisorSession();
  if (!authCheck.ok) return { ok: false, error: authCheck.error };
  const safeProdId = toSafeIntId(prodId, 0);
  if (safeProdId <= 0) {
    return { ok: false, error: 'পণ্যের ID সঠিক সংখ্যা (bigint) নয়।' };
  }
  const cleanUrl = normalizeImageUrl(imageUrl) || null;
  saveJsonStorage(STORAGE_KEYS.PRODUCTS, state.products);
  if (!supabaseClient) return { ok: true, localOnly: true };

  const preferred = getPreferredProductImageCol();
  const candidates = Array.from(new Set([preferred, 'Image', 'image', 'image_url', 'photo_url']));

  try {
    for (let i = 0; i < candidates.length; i++) {
      const col = candidates[i];
      const patch = {};
      patch[col] = cleanUrl;
      const res = await supabaseClient.from('products').update(patch).eq('id', safeProdId).select();

      if (res.error) {
        const code = res.error.code || '';
        const msg = res.error.message || '';
        const lower = msg.toLowerCase();
        if (code === 'PGRST204' || code === '42703' || lower.includes('schema cache') || (lower.includes('column') && lower.includes(col.toLowerCase()))) {
          continue;
        }
        if (code === '42501' || lower.includes('row-level security')) {
          return { ok: false, error: `products টেবিলে RLS পলিসি ব্লক করেছে (UPDATE): ${msg}` };
        }
        return { ok: false, error: msg };
      }

      if (Array.isArray(res.data) && res.data.length > 0) {
        recordProductColumns(res.data);
        return { ok: true };
      }

      const targetProd = fallbackProd || (state.products || []).find((p) => p.id === safeProdId);
      if (targetProd) {
        return await saveProductToDb(Object.assign({}, targetProd, { id: safeProdId, Image: cleanUrl || '' }));
      }
      return { ok: true };
    }

    return { ok: false, error: PRODUCT_SCHEMA_CACHE_HINT };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Network error' };
  }
}

async function updateCustomerSalesImageInDb(customerName, imageUrl) {
  const authCheck = await verifyActiveSupervisorSession();
  if (!authCheck.ok) return { ok: false, error: authCheck.error };
  const cleanName = String(customerName || '').trim();
  const cleanUrl = normalizeImageUrl(imageUrl) || null;
  state.sales = (state.sales || []).map((s) =>
    String(s.customerName || '').trim() === cleanName ? Object.assign({}, s, { Image: cleanUrl || '' }) : s
  );
  saveJsonStorage(STORAGE_KEYS.SALES, state.sales);
  if (!supabaseClient || !cleanName) return { ok: true, localOnly: true };
  try {
    const { error } = await supabaseClient.from('sales').update({ Image: cleanUrl }).eq('customerName', cleanName);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Network error' };
  }
}

async function updateProductStockInDb(prodId, newStock) {
  const authCheck = await verifyActiveSupervisorSession();
  if (!authCheck.ok) return { ok: false, error: authCheck.error };
  saveJsonStorage(STORAGE_KEYS.PRODUCTS, state.products);
  if (!supabaseClient) return { ok: false };
  const safeProdId = toSafeIntId(prodId, 0);
  if (safeProdId <= 0) return { ok: false, error: 'পণ্যের ID সঠিক সংখ্যা (bigint) নয়।' };
  const safeStock = Math.max(0, toSafeNumber(newStock, 0));
  try {
    let { error } = await supabaseClient.from('products').update({ stock: safeStock }).eq('id', safeProdId);
    if (error && (error.code === '22P02' || (error.message || '').toLowerCase().includes('bigint') || (error.message || '').toLowerCase().includes('integer'))) {
      const retry = await supabaseClient.from('products').update({ stock: Math.round(safeStock) }).eq('id', safeProdId);
      error = retry.error;
    }
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function deleteProductFromDb(prodId) {
  const authCheck = await verifyActiveSupervisorSession();
  if (!authCheck.ok) return;
  saveJsonStorage(STORAGE_KEYS.PRODUCTS, state.products);
  if (!supabaseClient) return;
  const safeProdId = toSafeIntId(prodId, 0);
  if (safeProdId <= 0) return;
  try { await supabaseClient.from('products').delete().eq('id', safeProdId); } catch (e) {}
}

function generateFallbackUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function resolveNextFallbackSaleId() {
  if (!supabaseClient) return generateFallbackUuid();
  try {
    const { data } = await supabaseClient.from('sales').select('id').limit(100);
    if (Array.isArray(data) && data.length > 0) {
      const numericIds = data
        .map((r) => r.id)
        .filter((v) => typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v.trim())))
        .map((v) => Number(v))
        .filter((n) => Number.isFinite(n));
      if (numericIds.length > 0 && numericIds.length === data.length) {
        return Math.max(...numericIds) + 1;
      }
    }
  } catch (e) {}
  return generateFallbackUuid();
}

async function insertSaleToDb(saleRecord) {
  const authCheck = await verifyActiveSupervisorSession();
  if (!authCheck.ok) return { ok: false, error: authCheck.error };
  if (!supabaseClient) {
    saveJsonStorage(STORAGE_KEYS.SALES, [saleRecord, ...state.sales]);
    return { ok: true, localOnly: true, sale: saleRecord };
  }
  const totalQty = (saleRecord.items || []).reduce((s, it) => s + Number(it.quantity || 0), 0);
  const summaryNames = (saleRecord.items || []).map((it) => `${cleanProductTitle(it.productName)} (${it.quantity} ${it.unit})`).join(', ');

  // Strip client-side `id` so Supabase DB default (gen_random_uuid() / identity) assigns a unique PK
  const corePayload = {
    memoNo: saleRecord.memoNo,
    customerName: saleRecord.customerName,
    customerPhone: saleRecord.customerPhone || '',
    Image: normalizeImageUrl(saleRecord.Image) || null,
    items: saleRecord.items,
    totalAmount: saleRecord.totalAmount,
    totalCost: saleRecord.totalCost,
    profit: saleRecord.profit,
    discount: saleRecord.discount,
    netPayable: saleRecord.netPayable,
    paidAmount: saleRecord.paidAmount,
    dueAmount: saleRecord.dueAmount,
    paymentMethod: saleRecord.paymentMethod,
    date: saleRecord.date,
    note: saleRecord.note || '',
  };

  const extendedPayload = Object.assign({}, corePayload, {
    phone: saleRecord.customerPhone || '',
    quantity: toSafeNumber(totalQty.toFixed(2), 0),
    productId: (saleRecord.items || []).length === 1 ? (toSafeIntId(saleRecord.items[0].productId, 0) || null) : null,
    productName: summaryNames,
    unit: (saleRecord.items || []).length === 1 ? saleRecord.items[0].unit : 'মিশ্র',
    buyPrice: (saleRecord.items || []).length === 1 ? toSafeNumber(saleRecord.items[0].buyPrice, 0) : null,
    sellPrice: (saleRecord.items || []).length === 1 ? toSafeNumber(saleRecord.items[0].sellPrice, 0) : null,
  });

  try {
    let activePayload = extendedPayload;
    let res = await supabaseClient.from('sales').insert([activePayload]).select();
    if (res.error) {
      const msg = (res.error.message || '').toLowerCase();
      if (
        res.error.code === 'PGRST204' ||
        res.error.code === '42703' ||
        res.error.code === '22P02' ||
        msg.includes('column') ||
        msg.includes('numeric')
      ) {
        activePayload = corePayload;
        res = await supabaseClient.from('sales').insert([activePayload]).select();
        if (res.error) {
          const coreErrMsg = (res.error.message || '').toLowerCase();
          if (
            res.error.code === 'PGRST204' ||
            res.error.code === '42703' ||
            res.error.code === '22P02' ||
            coreErrMsg.includes('image') ||
            coreErrMsg.includes('column') ||
            coreErrMsg.includes('numeric')
          ) {
            const minimalPayload = Object.assign({}, corePayload);
            delete minimalPayload.Image;
            activePayload = minimalPayload;
            res = await supabaseClient.from('sales').insert([activePayload]).select();
          }
        }
      }
    }

    if (res.error) {
      const errCode = res.error.code || '';
      const errMsg = (res.error.message || '').toLowerCase();
      const isPkOrNullIdIssue =
        errCode === '23505' ||
        errCode === '23502' ||
        errMsg.includes('duplicate key') ||
        errMsg.includes('sales_pkey') ||
        errMsg.includes('null value in column "id"');

      if (isPkOrNullIdIssue) {
        let fallbackId = await resolveNextFallbackSaleId();
        res = await supabaseClient.from('sales').insert([Object.assign({}, activePayload, { id: fallbackId })]).select();
        if (res.error && res.error.code === '22P02') {
          fallbackId = await resolveNextNumericTableId('sales');
          res = await supabaseClient.from('sales').insert([Object.assign({}, activePayload, { id: fallbackId })]).select();
        }
        if (res.error && res.error.code === '23505') {
          const secondId = typeof fallbackId === 'number' ? fallbackId + 1 : generateFallbackUuid();
          res = await supabaseClient.from('sales').insert([Object.assign({}, activePayload, { id: secondId })]).select();
        }
      }
    }

    if (res.error) {
      const errCode = res.error.code || '';
      const errMsg = (res.error.message || '').toLowerCase();
      if (errCode === '23505' || errMsg.includes('sales_pkey')) {
        try {
          const { data: dupCust } = await supabaseClient
            .from('sales')
            .select('id')
            .eq('customerName', saleRecord.customerName)
            .limit(1);
          if (Array.isArray(dupCust) && dupCust.length > 0) {
            return {
              ok: false,
              error: `Supabase sales টেবিলে "customerName" কলামে Primary Key ("Sales_pkey") রয়েছে, তাই "${saleRecord.customerName}"-এর নতুন বিক্রি আটকে যাচ্ছে। Supabase SQL Editor-এ Run করুন: ALTER TABLE public.sales DROP CONSTRAINT IF EXISTS "Sales_pkey"; ALTER TABLE public.sales ALTER COLUMN id SET DEFAULT gen_random_uuid()::text; ALTER TABLE public.sales ADD PRIMARY KEY (id);`,
            };
          }
        } catch (e) {}
      }
      return { ok: false, error: res.error.message || 'Supabase insert error' };
    }

    state.syncMode = 'supabase';
    state.syncMessage = '';
    const insertedRow = Array.isArray(res.data) && res.data.length > 0 ? normalizeSale(res.data[0]) : saleRecord;
    return { ok: true, sale: insertedRow };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Network error' };
  }
}

async function deleteSaleFromDb(saleId) {
  const authCheck = await verifyActiveSupervisorSession();
  if (!authCheck.ok) return;
  saveJsonStorage(STORAGE_KEYS.SALES, state.sales);
  if (!supabaseClient) return;
  try { await supabaseClient.from('sales').delete().eq('id', saleId); } catch (e) {}
}

function generateMemoNo() {
  const rand = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `MEMO-${String(state.sales.length + 101).padStart(4, '0')}-${Date.now().toString(36).slice(-4).toUpperCase()}${rand}`;
}

// ----------------- AVATAR, PRODUCT THUMBNAIL & SUPABASE STORAGE HELPERS -----------------
window.handleImgFallbackError = function(imgEl) {
  if (!imgEl) return;
  imgEl.style.display = 'none';
  const sibling = imgEl.nextElementSibling;
  if (sibling) sibling.classList.remove('img-fallback-hidden');
};

function compressImageToBlob(file, maxSize) {
  return new Promise((resolve) => {
    if (!file) { resolve({ blob: null, ext: 'jpg', contentType: 'image/jpeg' }); return; }
    if (file.type === 'image/svg+xml') {
      resolve({ blob: file, ext: 'svg', contentType: 'image/svg+xml' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let w = img.width || maxSize;
        let h = img.height || maxSize;
        if (w > h && w > maxSize) { h = Math.round((h * maxSize) / w); w = maxSize; }
        else if (h >= w && h > maxSize) { w = Math.round((w * maxSize) / h); h = maxSize; }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx && typeof canvas.toBlob === 'function') {
          ctx.drawImage(img, 0, 0, w, h);
          canvas.toBlob((blob) => {
            if (blob) resolve({ blob, ext: 'jpg', contentType: 'image/jpeg' });
            else resolve({ blob: file, ext: 'jpg', contentType: file.type || 'image/jpeg' });
          }, 'image/jpeg', 0.85);
        } else {
          resolve({ blob: file, ext: 'jpg', contentType: file.type || 'image/jpeg' });
        }
      };
      img.onerror = () => resolve({ blob: file, ext: 'jpg', contentType: file.type || 'image/jpeg' });
      img.src = reader.result;
    };
    reader.onerror = () => resolve({ blob: file, ext: 'jpg', contentType: file.type || 'image/jpeg' });
    reader.readAsDataURL(file);
  });
}

async function verifyPublicUrlAccessible(publicUrl) {
  try {
    var res = await fetch(publicUrl, { method: 'HEAD', cache: 'no-store' });
    if (res.status === 405) {
      res = await fetch(publicUrl, {
        method: 'GET',
        headers: { Range: 'bytes=0-0' },
        cache: 'no-store',
      });
    }
    if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) {
      return { ok: false, status: res.status };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    // Do not block a valid https:// Public URL if CORS/network proxy restricts HEAD
    return { ok: true };
  }
}

async function uploadImageToSupabaseStorage(file, folder, recordKey) {
  const authCheck = await verifyActiveSupervisorSession();
  if (!authCheck.ok) {
    return { ok: false, error: authCheck.error };
  }
  if (!file) {
    return { ok: false, error: 'কোনো ছবি ফাইল নির্বাচন করা হয়নি।' };
  }
  if (file.type && file.type.indexOf('image/') !== 0) {
    return { ok: false, error: 'দয়া করে একটি সঠিক ছবির ফাইল (JPG/PNG/WebP) নির্বাচন করুন।' };
  }

  var bucketName = (typeof SUPABASE_STORAGE_BUCKET === 'string' && SUPABASE_STORAGE_BUCKET.trim())
    ? SUPABASE_STORAGE_BUCKET.trim()
    : '01';

  if (!supabaseClient || !supabaseClient.storage) {
    return { ok: false, error: 'Supabase Storage ক্লায়েন্ট সংযুক্ত নয়।' };
  }

  var rawKey = String(recordKey || 'item').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  var safeKey = (rawKey || 'item').slice(0, 36);
  var cleanFolder = String(folder || 'uploads').replace(/[^a-zA-Z0-9_-]/g, '').trim();

  var prepared = await compressImageToBlob(file, 800);
  if (!prepared || !prepared.blob) {
    return { ok: false, error: 'ছবি প্রক্রিয়াকরণ ব্যর্থ হয়েছে।' };
  }

  var ext = String(prepared.ext || 'jpg').replace(/[^a-zA-Z0-9]/g, '') || 'jpg';
  var contentType = prepared.contentType || 'image/jpeg';
  var uniqueTag = Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  var fileName = safeKey + '_' + uniqueTag + '.' + ext;
  var filePath = cleanFolder ? (cleanFolder + '/' + fileName) : fileName;

  var uploadBody = prepared.blob;
  try {
    if (typeof File === 'function' && !(prepared.blob instanceof File)) {
      uploadBody = new File([prepared.blob], fileName, { type: contentType });
    }
  } catch (wrapErr) {
    uploadBody = prepared.blob;
  }

  try {
    var uploadRes = await supabaseClient.storage
      .from(bucketName)
      .upload(filePath, uploadBody, {
        cacheControl: '3600',
        upsert: false,
        contentType: contentType,
      });

    // Retry at bucket root without folder if subfolder path triggers 400 or 403
    const firstStatus = uploadRes.error ? String(uploadRes.error.statusCode || uploadRes.error.status || '') : '';
    if (uploadRes.error && cleanFolder && (firstStatus === '400' || firstStatus === '403')) {
      filePath = fileName;
      uploadRes = await supabaseClient.storage
        .from(bucketName)
        .upload(filePath, uploadBody, {
          cacheControl: '3600',
          upsert: false,
          contentType: contentType,
        });
    }

    if (uploadRes.error) {
      var errMsg = uploadRes.error.message || 'Unknown storage error';
      var statusStr = String(uploadRes.error.statusCode || uploadRes.error.status || '');
      var lowerMsg = errMsg.toLowerCase();

      if (lowerMsg.indexOf('bucket') !== -1 && lowerMsg.indexOf('not found') !== -1) {
        state.storageRlsBlocked = true;
        state.storageRlsDismissed = false;
        return {
          ok: false,
          isRlsOrBucketError: true,
          error: 'Supabase Storage-এ "' + bucketName + '" নামের Public Bucket পাওয়া যায়নি। Dashboard → Storage-এ Bucket "' + bucketName + '" তৈরি করে Public চালু করুন।',
        };
      }

      if (
        lowerMsg.indexOf('row-level security') !== -1 ||
        lowerMsg.indexOf('policy') !== -1 ||
        lowerMsg.indexOf('unauthorized') !== -1 ||
        lowerMsg.indexOf('permission') !== -1 ||
        statusStr === '403' ||
        statusStr === '401'
      ) {
        state.storageRlsBlocked = true;
        state.storageRlsDismissed = false;
        return {
          ok: false,
          isRlsOrBucketError: true,
          error: 'Storage RLS পলিসি ব্লক করেছে (Bucket "' + bucketName + '")। SQL Editor-এ storage.objects-এর SELECT/INSERT/UPDATE পলিসি চালু করুন: ' + errMsg,
        };
      }

      return {
        ok: false,
        error: 'Storage আপলোড ব্যর্থ (Bucket "' + bucketName + '"): ' + errMsg,
      };
    }

    var pubRes = supabaseClient.storage.from(bucketName).getPublicUrl(filePath);
    var encodedPath = filePath.split('/').map(function(seg) { return encodeURIComponent(seg); }).join('/');
    var fallbackPublicUrl = SUPABASE_URL.replace(/\/+$/, '') + '/storage/v1/object/public/' + bucketName + '/' + encodedPath;
    var rawPublicUrl = (pubRes && pubRes.data && pubRes.data.publicUrl) ? pubRes.data.publicUrl : fallbackPublicUrl;
    var publicUrl = normalizeImageUrl(rawPublicUrl) || normalizeImageUrl(fallbackPublicUrl);

    if (!publicUrl || !/^https?:\/\//i.test(publicUrl)) {
      return { ok: false, error: 'Supabase Storage থেকে স্থায়ী Public URL (https://) তৈরি করা যায়নি।' };
    }

    var accessCheck = await verifyPublicUrlAccessible(publicUrl);
    if (!accessCheck.ok) {
      state.storageRlsBlocked = true;
      state.storageRlsDismissed = false;
      return {
        ok: false,
        isRlsOrBucketError: true,
        error: 'ছবিটি আপলোড হয়েছে, কিন্তু Bucket "' + bucketName + '" Public নয় অথবা Public Read (SELECT) পলিসি চালু নেই (HTTP ' + accessCheck.status + ')। Dashboard → Storage → "' + bucketName + '" → Public ON করুন এবং RLS SQL রান করুন।',
      };
    }

    state.storageRlsBlocked = false;
    return { ok: true, publicUrl: publicUrl };
  } catch (err) {
    var exMsg = (err && err.message) ? err.message : 'Storage network error';
    return { ok: false, error: 'Storage আপলোড ব্যর্থ (Bucket "' + bucketName + '"): ' + exMsg };
  }
}

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #059669, #0d9488)',
  'linear-gradient(135deg, #4f46e5, #2563eb)',
  'linear-gradient(135deg, #d97706, #ea580c)',
  'linear-gradient(135deg, #e11d48, #db2777)',
  'linear-gradient(135deg, #7c3aed, #6366f1)',
  'linear-gradient(135deg, #0891b2, #0284c7)',
];

function getAvatarGradient(name) {
  const s = String(name || 'গ');
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

function getCustomerInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'গ';
  if (parts.length === 1) return parts[0].slice(0, 2);
  return (parts[0][0] || '') + (parts[parts.length - 1][0] || '');
}

function buildAvatarFallbackContent(c, displayName, hidden, sizePx) {
  const hiddenCls = hidden ? ' img-fallback-hidden' : '';
  if (c && c.skinTone) {
    const skin = c.skinTone || '#d99b72';
    const hair = c.hairColor || '#1e293b';
    const shirt = c.shirtColor || '#059669';
    return `<svg class="${hiddenCls.trim()}" viewBox="0 0 64 64" width="100%" height="100%" style="background:${shirt}33; display:block;">
      <circle cx="32" cy="32" r="32" fill="${shirt}" opacity="0.22" />
      <path d="M10 64 C10 48, 20 43, 32 43 C44 43, 54 48, 54 64 Z" fill="${shirt}" />
      <rect x="27" y="36" width="10" height="10" rx="4" fill="${skin}" />
      <rect x="20" y="14" width="24" height="26" rx="12" fill="${skin}" />
      ${c.hasCap
        ? '<path d="M19 20 C19 10, 45 10, 45 20 Z" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1" />'
        : `<path d="M20 22 C20 12, 44 12, 44 22 C41 16, 23 16, 20 22 Z" fill="${hair}" />`}
      <circle cx="26.5" cy="26.5" r="1.7" fill="#0f172a" />
      <circle cx="37.5" cy="26.5" r="1.7" fill="#0f172a" />
      ${c.hasGlasses ? '<g stroke="#0f172a" stroke-width="1.5" fill="rgba(255,255,255,0.25)"><rect x="22" y="23.5" width="8.5" height="6" rx="2"/><rect x="33.5" y="23.5" width="8.5" height="6" rx="2"/><line x1="30.5" y1="26" x2="33.5" y2="26"/></g>' : ''}
      ${c.hasBeard ? `<path d="M20 28 C20 38, 26 42, 32 42 C38 42, 44 38, 44 28 C42 32, 38 35, 32 35 C26 35, 22 32, 20 28 Z" fill="${hair}" opacity="0.9" />` : ''}
      <path d="M28 33.5 Q32 36.5 36 33.5" fill="none" stroke="${c.hasBeard ? '#ffffff' : '#7c2d12'}" stroke-width="1.6" stroke-linecap="round" />
    </svg>`;
  }
  const fontPx = sizePx ? Math.max(11, Math.round(sizePx * 0.36)) : 16;
  return `<div class="customer-initials-badge${hiddenCls}" style="background:${getAvatarGradient(displayName)}; font-size:${fontPx}px;">${esc(getCustomerInitials(displayName))}</div>`;
}

function renderAvatarSvg(cust, sizePx, overrideName, overrideImageUrl) {
  const c = cust || {};
  const displayName = overrideName || c.name || 'কাস্টমার';
  const matchedCust = c.name ? c : (state.customers || []).find((cu) => cu.name === displayName);
  const resolvedUrl = normalizeImageUrl(overrideImageUrl) || getCustomerImageUrl(displayName, matchedCust || c);
  const sizeStyle = sizePx ? `width:${sizePx}px; height:${sizePx}px; flex-shrink:0;` : '';

  if (resolvedUrl) {
    return `<div class="customer-avatar-wrap" style="${sizeStyle}">
      <img src="${esc(resolvedUrl)}" alt="${esc(displayName)}" loading="lazy" referrerpolicy="no-referrer" style="width:100%; height:100%; object-fit:cover; display:block;" onerror="handleImgFallbackError(this)" />
      ${buildAvatarFallbackContent(matchedCust || c, displayName, true, sizePx)}
    </div>`;
  }
  return `<div class="customer-avatar-wrap" style="${sizeStyle}">
    ${buildAvatarFallbackContent(matchedCust || c, displayName, false, sizePx)}
  </div>`;
}

function getCategoryFallbackSvg(category) {
  const cat = String(category || '');
  if (cat === 'ক্যারেট') {
    return '<svg width="56%" height="56%" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="9" y1="10" x2="9" y2="19"/><line x1="15" y1="10" x2="15" y2="19"/></svg>';
  }
  if (cat === 'কাগজ') {
    return '<svg width="56%" height="56%" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="14" y2="17"/></svg>';
  }
  if (cat.includes('বস্তা')) {
    return '<svg width="56%" height="56%" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l1 13H5L6 7z"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/></svg>';
  }
  return '<svg width="56%" height="56%" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>';
}

function renderProductThumbHtml(prod, sizeClass, fallbackName, fallbackCat) {
  const p = prod || (fallbackName ? getProductByTitle(fallbackName) : null);
  const name = cleanProductTitle((p && p.name) || fallbackName || 'পণ্য');
  const category = (p && p.category) || fallbackCat || '';
  const imgUrl = normalizeImageUrl(p && p.Image);
  const catCls = getCategoryCardClass(category);
  const szCls = sizeClass || 'thumb-sm';
  const iconSvg = getCategoryFallbackSvg(category);

  if (imgUrl) {
    return `<div class="product-thumb-wrap ${szCls}" title="${esc(name)}">
      <img class="product-thumb-img" src="${esc(imgUrl)}" alt="${esc(name)}" loading="lazy" referrerpolicy="no-referrer" onerror="handleImgFallbackError(this)" />
      <div class="product-thumb-fallback img-fallback-hidden ${catCls}">${iconSvg}</div>
    </div>`;
  }
  return `<div class="product-thumb-wrap ${szCls}" title="${esc(name)}">
    <div class="product-thumb-fallback ${catCls}">${iconSvg}</div>
  </div>`;
}

// ----------------- CORE RENDER & SYNC BANNER -----------------
function updateFooterSyncStatus() {
  const footer = document.getElementById('db-sync-footer');
  if (!footer) return;
  const isBn = state.lang === 'bn';
  const syncText = state.syncMode === 'supabase' ? (isBn ? 'Supabase লাইভ সংযুক্ত' : 'Supabase Live') : (isBn ? 'লোকাল ব্যাকআপ মোড' : 'Local Backup');
  footer.textContent = `${isBn ? 'মুদ্রা: ৳ (টাকা)' : 'Currency: ৳ (BDT)'} · ${state.products.length} ${isBn ? 'টি পণ্য' : 'products'} · ${syncText}`;
}

window.copyStorageRlsSql = function() {
  const isBn = state.lang === 'bn';
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(STORAGE_RLS_FIX_SQL).then(() => {
      showToast(isBn ? 'Storage RLS SQL কপি হয়েছে! Supabase SQL Editor-এ পেস্ট করে Run করুন।' : 'Storage RLS SQL copied!', 'success');
    }).catch(() => {
      showToast(isBn ? 'SQL কপি করা যায়নি, standalone/supabase_schema.sql থেকে নিন।' : 'Copy failed.', 'info');
    });
  } else {
    showToast(isBn ? 'standalone/supabase_schema.sql ফাইলের Section 5 SQL কপি করুন।' : 'Check standalone/supabase_schema.sql', 'info');
  }
};

window.dismissStorageRlsBanner = function() {
  state.storageRlsDismissed = true;
  render();
};

function renderSyncNoticeBanner() {
  const isBn = state.lang === 'bn';
  let html = '';
  if (!state.authChecking && !isSupervisorUser()) {
    html += `<div class="sync-banner" style="background:rgba(245,158,11,0.1); border-color:rgba(245,158,11,0.45);">
      <div style="flex:1; min-width:220px;">
        <strong>🔒 ${isBn ? 'রিড-অনলি ভিউ (Read-Only):' : 'Read-Only View:'}</strong>
        <span>${isBn ? 'আপনি সকল পণ্য, গ্রাহক ও বিক্রয় রিপোর্ট দেখতে পারবেন। ছবি আপলোড বা তথ্য পরিবর্তন করতে সুপারভাইজার লগইন প্রয়োজন।' : 'You can view all products, customers, and sales reports. Supervisor login is required to upload photos or edit records.'}</span>
      </div>
      <button type="button" class="btn btn-primary btn-sm" onclick="openSupervisorLoginModal()">🛡️ ${isBn ? 'সুপারভাইজার লগইন' : 'Supervisor Login'}</button>
    </div>`;
  }
  if (state.syncMode === 'local' && state.syncMessage) {
    html += `<div class="sync-banner">
      <div><strong>${isBn ? 'লোকাল ব্যাকআপ মোড:' : 'Local Backup Mode:'}</strong> <span>${esc(state.syncMessage)}</span></div>
      <button type="button" class="btn btn-outline btn-sm" onclick="loadState()">🔄 ${isBn ? 'আবার সিঙ্ক করুন' : 'Retry Sync'}</button>
    </div>`;
  }
  if (state.storageRlsBlocked && !state.storageRlsDismissed) {
    html += `<div class="sync-banner" style="background:var(--color-warning-light, #fffbeb); border-color:var(--color-warning, #f59e0b);">
      <div style="flex:1; min-width:220px;">
        <strong>${isBn ? 'Bucket "01" Public বা RLS পলিসি সমস্যা:' : 'Bucket "01" Public / RLS Policy Issue:'}</strong>
        <span>${isBn ? 'স্থায়ী Public URL তৈরি ও অন্য ব্রাউজারে ছবি দেখতে Dashboard → Storage → "01" Public চালু করুন এবং SQL Editor-এ RLS পলিসি রান করুন।' : 'Enable Public access on Bucket "01" and run the Storage RLS policy in SQL Editor for cross-browser Public URLs.'}</span>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button type="button" class="btn btn-primary btn-sm" onclick="copyStorageRlsSql()">📋 ${isBn ? 'SQL কপি করুন' : 'Copy SQL'}</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="dismissStorageRlsBanner()">✕ ${isBn ? 'লুকান' : 'Hide'}</button>
      </div>
    </div>`;
  }
  return html;
}

window.render = function() {
  document.querySelectorAll('.nav-item, .mobile-nav-item, [data-tab]').forEach((el) => {
    el.classList.toggle('active', el.dataset.tab === state.currentTab);
  });
  const langBtn = document.getElementById('lang-toggle-btn');
  if (langBtn) langBtn.textContent = state.lang === 'bn' ? 'English' : 'বাংলা';

  applyTheme(state.theme, false);
  applyTypographySettings(state.typography);
  updateSupervisorAuthUI();
  updateFooterSyncStatus();

  const main = document.getElementById('app-main-content');
  if (!main) return;
  if (state.isLoading) {
    main.innerHTML = `<div class="loading-state"><div class="spinner"></div><div>${state.lang === 'bn' ? 'ডাটাবেজ থেকে তথ্য লোড হচ্ছে...' : 'Loading data from Supabase...'}</div></div>`;
    return;
  }
  if (state.currentTab === 'dashboard') renderDashboard(main);
  else if (state.currentTab === 'products') renderProducts(main);
  else if (state.currentTab === 'purchases') renderPurchases(main);
  else if (state.currentTab === 'history') renderHistory(main);
  else if (state.currentTab === 'restock') renderRestock(main);
  else if (state.currentTab === 'analytics') renderAnalytics(main);
};

// ----------------- 1. DASHBOARD & POS VIEW -----------------
function renderCustomerGridHtml() {
  const isBn = state.lang === 'bn';
  const q = state.customerSearchTerm.trim().toLowerCase();
  const filtered = state.customers.filter((c) => !q || c.name.toLowerCase().includes(q) || (c.shopName || '').toLowerCase().includes(q) || (c.phone || '').includes(q));
  if (filtered.length === 0) {
    return `<div style="grid-column:1/-1; text-align:center; padding:18px; color:var(--color-text-subtle);">${isBn ? 'কোনো গ্রাহক পাওয়া যায়নি' : 'No matching customers'}</div>`;
  }
  const canEdit = isSupervisorUser();
  return filtered.map((c) => {
    const isSelected = state.selectedCustomerId === c.id && state.posCustomerName === c.name;
    return `<div class="customer-card ${isSelected ? 'selected' : ''}" onclick="selectRegularCustomer('${esc(c.id)}')" title="${esc(c.name)}${c.shopName ? ' — ' + esc(c.shopName) : ''}">
      <div class="customer-avatar-ring">
        ${renderAvatarSvg(c)}
        ${isSelected ? '<span class="customer-check-badge">✓</span>' : ''}
        ${canEdit ? `<span class="customer-edit-badge" title="${isBn ? 'ছবি পরিবর্তন' : 'Edit Photo'}" onclick="event.stopPropagation(); openCustomerSettingsModal('${esc(c.id)}')">📷</span>` : ''}
      </div>
      <div class="customer-name-text">${esc(c.name)}</div>
    </div>`;
  }).join('');
}

function renderPosProductGridHtml() {
  const isBn = state.lang === 'bn';
  const canEdit = isSupervisorUser();
  const available = state.products.filter((p) => p.stock > 0 && p.sell_price > 0);
  const q = state.posProductSearch.trim().toLowerCase();
  const filtered = available.filter((p) => {
    const catOk = state.posCategoryFilter === 'সব' || p.category === state.posCategoryFilter;
    const qOk = !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
    return catOk && qOk;
  });

  if (state.products.length === 0) {
    return `<div style="grid-column:1/-1; text-align:center; padding:24px;">
      <p style="margin-bottom:10px; color:var(--color-text-muted);">${isBn ? 'ডাটাবেজে কোনো পণ্য পাওয়া যায়নি।' : 'No products in database.'}</p>
      ${canEdit ? `<button type="button" class="btn btn-primary btn-sm" onclick="seedDefaultProductsToSupabase()">📦 ${isBn ? 'প্রাথমিক ২৯টি পণ্য যোগ করুন' : 'Seed 29 Default Products'}</button>` : ''}
    </div>`;
  }
  if (filtered.length === 0) {
    return `<div style="grid-column:1/-1; text-align:center; padding:24px; color:var(--color-text-subtle);">${isBn ? 'এই ক্যাটাগরিতে উপলব্ধ পণ্য নেই' : 'No available products in this category'}</div>`;
  }
  return filtered.map((p) => {
    const cartEntry = state.cart.find((item) => item.productId === p.id);
    const inCartQty = cartEntry ? cartEntry.quantity : 0;
    const isLow = p.stock <= (p.minStockAlert || 15);
    return `<button type="button" class="product-card ${getCategoryCardClass(p.category)} ${inCartQty > 0 ? 'selected' : ''}" title="${esc(p.category)} — ${inCartQty > 0 ? (isBn ? 'কার্ট থেকে সরাতে আবার ক্লিক করুন' : 'Click again to remove') : (isBn ? 'কার্টে যোগ করতে ক্লিক করুন' : 'Click to add')}" onclick="toggleProductInCart(${p.id})">
      <div class="product-card-top">
        <div style="display:flex; align-items:center; gap:8px; min-width:0; flex:1;">
          ${renderProductThumbHtml(p, 'thumb-sm')}
          <div class="product-card-title" style="min-width:0;">${esc(cleanProductTitle(p.name))}</div>
        </div>
        ${inCartQty > 0 ? `<span class="in-cart-pill">✓ ${inCartQty}</span>` : '<span class="product-card-add">+</span>'}
      </div>
      <div class="product-card-meta">
        <span class="product-card-price font-mono">৳${p.sell_price}<small>/${esc(p.unit)}</small></span>
        <span class="product-card-stock font-mono ${isLow ? 'low' : ''}">${p.stock} ${esc(p.unit)}</span>
      </div>
    </button>`;
  }).join('');
}

function renderDashboard(container) {
  const isBn = state.lang === 'bn';
  const todayKey = getLocalDateKey();
  const sessionDate = state.sessionDate || todayKey;
  const sessionTime = state.sessionTime || '';
  const bnDateInfo = getBengaliDateInfo(sessionDate);
  const availableProducts = state.products.filter((p) => p.stock > 0 && p.sell_price > 0);
  const sessionSales = sortSalesByDate(
    state.sales.filter((s) => extractSaleDateKey(s.date) === sessionDate),
    'desc'
  );
  const groupedSessionSales = groupSalesByCustomer(sessionSales, 'desc');

  // Sync cart items with current stock
  state.cart = state.cart.filter((item) => {
    const fresh = state.products.find((p) => p.id === item.productId);
    return fresh && fresh.stock > 0;
  });

  const totalStockUnits = state.products.reduce((acc, p) => acc + p.stock, 0);
  const totalRevenue = sessionSales.reduce((acc, s) => acc + s.netPayable, 0);
  const totalProfit = sessionSales.reduce((acc, s) => acc + s.profit, 0);
  const totalDue = sessionSales.reduce((acc, s) => acc + s.dueAmount, 0);
  const lowStockCount = state.products.filter((p) => p.stock <= (p.minStockAlert || 15)).length;

  container.innerHTML = `
    ${renderSyncNoticeBanner()}

    <div class="session-strip">
      <div style="display:flex; flex-wrap:wrap; align-items:center; gap:10px;">
        <span style="font-weight:800;">📅 ${isBn ? 'বিক্রি সেশনের তারিখ:' : 'Session Date:'}</span>
        <input type="date" class="form-control font-mono" style="width:auto; padding:6px 12px; font-weight:800;" value="${sessionDate}" onchange="if(this.value){state.sessionDate=this.value; render();}" />
        <div class="session-time-wrap">
          <label for="pos-top-session-time" style="font-size:0.8rem; font-weight:800; color:var(--color-text-muted); white-space:nowrap;">${isBn ? 'সময় (ঐচ্ছিক):' : 'Time (opt):'}</label>
          <input id="pos-top-session-time" type="time" class="form-control font-mono" style="width:auto; padding:6px 10px; font-weight:800;" value="${esc(sessionTime)}" onchange="state.sessionTime=this.value; render();" />
          ${sessionTime ? `<button type="button" class="btn btn-outline btn-sm" style="padding:4px 8px;" title="${isBn ? 'সময় মুছুন' : 'Clear time'}" onclick="state.sessionTime=''; render();">✕</button>` : ''}
        </div>
        <div class="session-date-meta">
          <span class="session-greg-date">${isBn ? bnDateInfo.gregorianBn : sessionDate}</span>
          <span class="session-meta-dot" aria-hidden="true">·</span>
          <span class="session-bengali-date">${isBn ? bnDateInfo.fullBn : bnDateInfo.fullEn}</span>
        </div>
        ${sessionDate === todayKey
          ? ''
          : `<button type="button" class="btn btn-outline btn-sm" onclick="state.sessionDate='${todayKey}'; state.sessionTime=''; render();">${isBn ? 'আজকের তারিখে ফিরুন' : 'Reset Today'}</button>`}
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:8px;">
        <button type="button" class="btn btn-outline btn-sm" onclick="openFontSettingsModal()">🔤 ${isBn ? 'ফন্ট ও স্টাইল' : 'Font & Style'}</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="state.currentTab='analytics'; render();">📊 ${isBn ? 'হিসাব ও রিপোর্ট' : 'Analytics'}</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card kpi-sky"><div class="kpi-header"><span>${isBn ? 'মোট পণ্যের ধরন' : 'Product Types'}</span><span>📦</span></div><div class="kpi-value tabular-nums">${state.products.length} <small style="font-size:0.9rem">${isBn ? 'টি' : 'items'}</small></div><div class="kpi-subtext">${isBn ? 'উপলব্ধ:' : 'In stock:'} ${availableProducts.length} ${isBn ? 'টি' : ''}</div></div>
      <div class="kpi-card kpi-teal"><div class="kpi-header"><span>${isBn ? 'মোট স্টক মজুদ' : 'Total Stock'}</span><span>📊</span></div><div class="kpi-value tabular-nums">${totalStockUnits.toLocaleString()}</div><div class="kpi-subtext">${isBn ? 'সকল আইটেম মিলিয়ে' : 'All items'}</div></div>
      <div class="kpi-card kpi-violet"><div class="kpi-header"><span>${sessionDate === todayKey ? (isBn ? 'আজকের বিক্রি' : "Today's Sales") : (isBn ? 'সেশনের বিক্রি' : 'Session Sales')}</span><span>🧾</span></div><div class="kpi-value tabular-nums">${sessionSales.length} <small style="font-size:0.9rem">${isBn ? 'বার' : 'txns'}</small></div><div class="kpi-subtext">${sessionDate}</div></div>
      <div class="kpi-card kpi-emerald"><div class="kpi-header"><span>${sessionDate === todayKey ? (isBn ? 'আজকের বিক্রয়মূল্য' : "Today's Revenue") : (isBn ? 'সেশনের বিক্রয়মূল্য' : 'Session Revenue')}</span><span>📈</span></div><div class="kpi-value tabular-nums" style="color:var(--color-primary)">${formatTaka(totalRevenue)}</div><div class="kpi-subtext">${isBn ? 'মোট ক্যাশ ও পাওনা' : 'Gross sales'}</div></div>
      <div class="kpi-card kpi-indigo"><div class="kpi-header"><span>${sessionDate === todayKey ? (isBn ? 'আজকের নীট লাভ' : "Today's Profit") : (isBn ? 'সেশনের লাভ' : 'Session Profit')}</span>${renderProfitEyeBtn()}</div><div class="kpi-value tabular-nums" style="color:#6366f1">${formatProfitValue(totalProfit)}</div><div class="kpi-subtext">${totalRevenue > 0 ? formatProfitMargin(((totalProfit / totalRevenue) * 100).toFixed(1)) : formatProfitMargin('0')} ${isBn ? 'মার্জিন' : 'margin'}</div></div>
      <div class="kpi-card kpi-amber"><div class="kpi-header"><span>${isBn ? 'বাকি পাওনা টাকা' : 'Due Receivables'}</span><span>⚠️</span></div><div class="kpi-value tabular-nums" style="color:${totalDue > 0 ? 'var(--color-warning)' : 'inherit'}">${formatTaka(totalDue)}</div><div class="kpi-subtext">${lowStockCount > 0 ? lowStockCount + ' ' + (isBn ? 'আইটেমে কম স্টক' : 'low stock') : (isBn ? 'স্টক সন্তোষজনক' : 'Healthy')}</div></div>
    </div>

    <div class="pos-layout">
      <div class="panel">
        <div class="panel-header panel-header-gradient">
          <div class="panel-title"><span>🛒</span><span>${isBn ? 'মাল্টি-প্রোডাক্ট সেলস এন্ট্রি (POS)' : 'Multi-Product Sale Entry (POS)'}</span></div>
          <span id="pos-header-cart-count" style="font-size:0.9rem; font-weight:700;">${state.cart.length > 0 ? `${isBn ? 'কার্টে' : 'Cart:'} ${state.cart.length}${isBn ? 'টি পণ্য' : ''}` : (isBn ? 'স্বয়ংক্রিয় স্টক সমন্বয়' : 'Auto Stock Sync')}</span>
        </div>

        <div class="panel-body">
          <form id="pos-sale-form">
            <div class="pos-step-header">
              <div class="pos-step-title"><span class="step-badge">১</span><span>${isBn ? 'নিয়মিত গ্রাহক নির্বাচন করুন' : 'Select Regular Customer'}</span></div>
              <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                <input type="text" class="form-control" style="width:160px; padding:7px 12px; font-size:0.9rem;" placeholder="${isBn ? 'গ্রাহক খুঁজুন...' : 'Search...'}" value="${esc(state.customerSearchTerm)}" oninput="handleCustomerSearch(this.value)" />
                ${isSupervisorUser() ? `
                  <button type="button" class="btn btn-outline btn-sm" onclick="openCustomerSettingsModal()">📷 ${isBn ? 'ছবি ও প্রোফাইল' : 'Photos'}</button>
                  <button type="button" class="btn btn-outline btn-sm" onclick="toggleAddCustomerForm()">${state.showAddCustomerForm ? '✕ ' + (isBn ? 'বন্ধ' : 'Close') : '+ ' + (isBn ? 'নতুন গ্রাহক' : 'Add')}</button>
                ` : ''}
              </div>
            </div>

            ${(isSupervisorUser() && state.showAddCustomerForm) ? `
              <div style="padding:14px; border:1px solid var(--color-primary-border); background:var(--color-primary-light); border-radius:12px; margin-bottom:14px;">
                <div class="grid-3 form-group">
                  <input type="text" id="new-cust-name" class="form-control" placeholder="${isBn ? 'গ্রাহকের নাম *' : 'Name *'}" />
                  <input type="text" id="new-cust-shop" class="form-control" placeholder="${isBn ? 'দোকানের নাম (ঐচ্ছিক)' : 'Shop Name'}" />
                  <input type="text" id="new-cust-phone" class="form-control" placeholder="017xxxxxxxx" />
                </div>
                <div style="display:flex; flex-wrap:wrap; align-items:center; gap:10px; justify-content:space-between;">
                  <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <label class="btn btn-outline btn-sm" style="cursor:pointer;">
                      📷 ${state.newCustomerUploading ? (isBn ? 'আপলোড হচ্ছে...' : 'Uploading...') : (isBn ? 'গ্রাহকের ছবি দিন (Bucket 01)' : 'Upload Photo')}
                      <input type="file" id="new-cust-photo-file" accept="image/*" style="display:none" onchange="handleNewCustomerPhotoUpload(this)" />
                    </label>
                    ${state.newCustomerPhotoUrl ? `<span style="font-size:0.82rem; font-weight:700; color:var(--color-primary);">✓ ${isBn ? 'ছবি সংযুক্ত' : 'Photo attached'}</span>` : ''}
                  </div>
                  <button type="button" class="btn btn-primary btn-sm" ${(state.newCustomerUploading || state.isSavingCustomer) ? 'disabled' : ''} onclick="saveNewCustomer()">${state.isSavingCustomer ? (isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...') : (isBn ? 'গ্রাহক সংরক্ষণ ও সিলেক্ট' : 'Save & Select')}</button>
                </div>
              </div>` : ''}

            <div id="pos-customer-grid" class="customer-grid">${renderCustomerGridHtml()}</div>

            <div id="selected-customer-banner-wrap">${renderSelectedCustomerBannerHtml()}</div>

            <div class="grid-2 form-group">
              <div><label class="form-label">${isBn ? 'কাস্টমারের নাম' : 'Customer Name'} *</label><input type="text" id="pos-customer-name" class="form-control" style="font-weight:700" value="${esc(state.posCustomerName)}" ${isSupervisorUser() ? '' : 'disabled'} oninput="state.posCustomerName=this.value; updateSelectedCustomerBanner();" required /></div>
              <div><label class="form-label">${isBn ? 'মোবাইল নম্বর (ঐচ্ছিক)' : 'Phone Number'}</label><input type="text" id="pos-customer-phone" class="form-control font-mono" style="font-weight:700" value="${esc(state.posCustomerPhone)}" ${isSupervisorUser() ? '' : 'disabled'} oninput="state.posCustomerPhone=this.value; updateSelectedCustomerBanner();" placeholder="017xxxxxxxx" /></div>
            </div>

            <div style="border-top:1px solid var(--color-border); padding-top:20px; margin-top:20px;">
              <div class="pos-step-header">
                <div class="pos-step-title"><span class="step-badge" style="background:#059669">২</span><span>${isBn ? 'পণ্যে ক্লিক করে কার্টে যোগ/রিমুভ করুন' : 'Click Product to Toggle in Cart'}</span></div>
                <input type="text" class="form-control" style="width:195px; padding:7px 12px; font-size:0.9rem;" placeholder="${isBn ? 'পণ্য বা সাইজ খুঁজুন...' : 'Search product...'}" value="${esc(state.posProductSearch)}" oninput="handlePosProductSearch(this.value)" />
              </div>
              <div id="pos-category-chips" class="chip-group">
                ${CATEGORIES.map((c) => `<button type="button" class="chip ${state.posCategoryFilter === c ? 'active' : ''}" onclick="setPosCategory('${esc(c)}')">${esc(c)}</button>`).join('')}
              </div>
              <div id="pos-product-grid" class="product-grid">${renderPosProductGridHtml()}</div>
            </div>

            <div style="border-top:1px solid var(--color-border); padding-top:20px; margin-top:14px;">
              <div class="pos-step-header">
                <div class="pos-step-title"><span class="step-badge" style="background:#d97706">৩</span><span>${isBn ? 'সক্রিয় কার্ট ও পরিমাণ (+/-)' : 'Active Cart & Quantity (+/-)'}</span></div>
                <button type="button" id="clear-cart-btn" class="btn btn-outline btn-sm" style="color:var(--color-danger); display:${(isSupervisorUser() && state.cart.length > 0) ? 'inline-flex' : 'none'};" onclick="clearPosCart()">🗑️ ${isBn ? 'কার্ট খালি করুন' : 'Clear Cart'}</button>
              </div>
              <div id="pos-cart-container"></div>
            </div>

            <div style="border-top:1px solid var(--color-border); padding-top:20px; margin-top:14px;">
              <div class="pos-step-header"><div class="pos-step-title"><span class="step-badge" style="background:#0d9488">৪</span><span>${isBn ? 'পেমেন্ট ও বিক্রয় চূড়ান্ত করুন' : 'Payment & Checkout'}</span></div></div>
              <div class="grid-3 form-group">
                <div>
                  <label class="form-label">${isBn ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}</label>
                  <select id="pos-payment-method" class="form-control" ${isSupervisorUser() ? '' : 'disabled'} onchange="state.posPaymentMethod=this.value; updatePosCalculations()">
                    ${['ক্যাশ (Cash)', 'বিকাশ (bKash)', 'নগদ (Nagad)', 'ব্যাংক (Bank)', 'বাকি (Due)'].map((pm) => `<option value="${pm}" ${state.posPaymentMethod === pm ? 'selected' : ''}>${pm}</option>`).join('')}
                  </select>
                </div>
                <div><label class="form-label">${isBn ? 'ছাড় / ডিসকাউন্ট (৳)' : 'Discount (৳)'}</label><input type="number" id="pos-discount" class="form-control font-mono" value="${state.posDiscount || ''}" ${isSupervisorUser() ? '' : 'disabled'} placeholder="0" min="0" oninput="state.posDiscount=parseFloat(this.value)||0; updatePosCalculations()" /></div>
                <div><label class="form-label">${isBn ? 'পরিশোধিত টাকা (৳)' : 'Paid Amount (৳)'}</label><input type="number" id="pos-paid" class="form-control font-mono" value="${esc(state.posPaidAmount)}" ${isSupervisorUser() ? '' : 'disabled'} placeholder="${isBn ? 'পূর্ণ টাকা' : 'Full amount'}" oninput="state.posPaidAmount=this.value; updatePosCalculations()" /></div>
              </div>
              <div class="form-group"><label class="form-label">${isBn ? 'চালানের নোট (ঐচ্ছিক)' : 'Note'}</label><input type="text" id="pos-note" class="form-control" value="${esc(state.posNote)}" ${isSupervisorUser() ? '' : 'disabled'} oninput="state.posNote=this.value" placeholder="${isBn ? 'যেমন: আড়তে ডেলিভারি দেওয়া হয়েছে' : 'Delivery note...'}" /></div>
              <div class="session-inline-datetime ${sessionDate !== todayKey ? 'is-backdated' : ''}">
                <div class="grid-2" style="gap:10px;">
                  <div>
                    <label class="form-label" style="font-size:0.82rem; margin-bottom:4px;">${isBn ? 'বিক্রি সেশনের তারিখ' : 'Sale Session Date'}</label>
                    <input type="date" class="form-control font-mono" style="font-weight:800;" value="${sessionDate}" ${isSupervisorUser() ? '' : 'disabled'} onchange="if(this.value){state.sessionDate=this.value; render();}" />
                  </div>
                  <div>
                    <label class="form-label" style="font-size:0.82rem; margin-bottom:4px;">${isBn ? 'সময় (ঐচ্ছিক)' : 'Time (Optional)'}</label>
                    <div style="display:flex; gap:6px; align-items:center;">
                      <input type="time" class="form-control font-mono" style="font-weight:800;" value="${esc(sessionTime)}" ${isSupervisorUser() ? '' : 'disabled'} onchange="state.sessionTime=this.value; render();" />
                      ${(sessionTime && isSupervisorUser()) ? `<button type="button" class="btn btn-outline btn-sm" style="padding:8px 10px;" onclick="state.sessionTime=''; render();">✕</button>` : ''}
                    </div>
                  </div>
                </div>
                <div class="session-inline-hint">
                  <span>${sessionDate !== todayKey
                    ? (isBn ? `পুরনো তারিখ নির্বাচিত (${bnDateInfo.gregorianBn}) — এই তারিখেই বিক্রি সেভ হবে। সময় ফাঁকা রাখলে শুধু তারিখ সেভ হবে।` : `Backdated entry (${sessionDate}) — sale will be saved to this date.`)
                    : (isBn ? 'সময় ফাঁকা রাখলে আজকের বর্তমান সময় স্বয়ংক্রিয়ভাবে যুক্ত হবে।' : 'Leave time blank to use current local time.')}</span>
                  ${(sessionDate !== todayKey && isSupervisorUser()) ? `<button type="button" class="btn-link-reset" onclick="state.sessionDate='${todayKey}'; state.sessionTime=''; render();">${isBn ? 'আজকের তারিখে ফিরুন' : 'Reset Today'}</button>` : ''}
                </div>
              </div>
              ${isSupervisorUser() ? `
                <button type="submit" class="btn btn-primary" style="width:100%; padding:15px; font-size:1.1rem; font-weight:800;" ${state.isSubmitting ? 'disabled' : ''}>
                  <span>✓</span><span>${isBn ? 'বিক্রি নিশ্চিত করুন ও রসিদ তৈরি করুন' : 'Confirm Sale & Create Receipt'}</span>
                </button>
              ` : `
                <button type="button" class="btn btn-outline" style="width:100%; padding:15px; font-size:1.02rem; font-weight:800; border-color:rgba(245,158,11,0.5); color:#d97706;" onclick="openSupervisorLoginModal()">
                  <span>🔒</span><span>${isBn ? 'বিক্রি এন্ট্রি করতে সুপারভাইজার লগইন করুন' : 'Supervisor Login Required to Record Sale'}</span>
                </button>
              `}
            </div>
          </form>
        </div>
      </div>

      <div style="position:sticky; top:90px;">
        <div class="panel" style="margin-bottom:20px;">
          <div class="panel-header panel-header-indigo">
            <span class="panel-title">${isBn ? 'লাইভ কার্ট সামারি' : 'Live Cart Summary'}</span>
            <span id="summary-item-badge" style="font-size:0.85rem; font-weight:800; background:rgba(255,255,255,0.22); padding:4px 10px; border-radius:10px;"></span>
          </div>
          <div class="panel-body" id="pos-calculations-box"></div>
        </div>

        <div class="panel">
          <div class="panel-header"><span class="panel-title">${isBn ? 'জনপ্রিয় আইটেম স্টক' : 'Popular Items Stock'}</span></div>
          <div class="panel-body" style="padding:12px 18px;">
            ${state.products.slice(0, 6).map((p) => `
              <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:9px 0; border-bottom:1px solid var(--color-border-subtle); font-size:0.95rem;">
                <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                  ${renderProductThumbHtml(p, 'thumb-xs')}
                  <div style="min-width:0;"><div style="font-weight:700">${esc(cleanProductTitle(p.name))}</div><div style="color:var(--color-text-subtle); font-size:0.85rem">৳${p.sell_price} / ${esc(p.unit)}</div></div>
                </div>
                <div class="font-mono" style="font-weight:800; white-space:nowrap; color:${p.stock === 0 ? 'var(--color-danger)' : p.stock < 20 ? 'var(--color-warning)' : 'var(--color-primary)'}">${p.stock} ${esc(p.unit)}</div>
              </div>`).join('')}
          </div>
        </div>
      </div>
    </div>

    <div class="panel" style="margin-top:24px;">
      <div class="panel-header" style="flex-wrap:wrap; gap:8px;">
        <div>
          <span class="panel-title">${sessionDate === todayKey ? (isBn ? 'আজকের বিক্রয়সমূহ (পৃথক সেশন)' : "Today's Sales") : `${sessionDate} ${isBn ? 'তারিখের বিক্রয়সমূহ' : 'Sales'}`}</span>
          <div style="font-size:0.85rem; color:var(--color-text-subtle); font-weight:600;">${isBn ? 'পূর্বের বা অন্য দিনের হিসাব এখানে মিশবে না · প্রতি কাস্টমারের সব পণ্য ১ সারিতে' : 'Isolated by date · Merged per customer'}</div>
        </div>
        <span style="font-size:0.9rem; font-weight:700; color:var(--color-text-subtle)">${groupedSessionSales.length} ${isBn ? 'জন কাস্টমার' : 'customers'} · ${sessionSales.length} ${isBn ? 'টি বিক্রি' : 'sales'}</span>
      </div>
      ${groupedSessionSales.length === 0
        ? `<div style="padding:32px; text-align:center; color:var(--color-text-muted); font-weight:700;">${isBn ? `${sessionDate} তারিখে এখনো কোনো বিক্রি রেকর্ড হয়নি।` : `No sales recorded on ${sessionDate}.`}</div>`
        : `<div class="table-responsive sales-card-wrap"><table class="data-table sales-card-table"><thead><tr><th>${isBn ? 'তারিখ · বার · সময়' : 'Date · Day · Time'}</th><th>${isBn ? 'কাস্টমার' : 'Customer'}</th><th>${isBn ? 'বিক্রিত পণ্য ও পরিমাণ' : 'Items'}</th><th class="text-right">${isBn ? 'মোট টাকা' : 'Total'}</th><th class="text-right"><span class="profit-th-inline"><span>${isBn ? 'লাভ' : 'Profit'}</span>${renderProfitEyeBtn('sm')}</span></th><th class="text-center">${isBn ? 'পেমেন্ট অবস্থা' : 'Payment'}</th><th class="text-center">${isBn ? 'রসিদ' : 'Receipt'}</th></tr></thead><tbody>
          ${groupedSessionSales.slice(0, 25).map((group) => {
            const memoClick = group.saleIds.length > 1
              ? `showCombinedInvoiceModal('${esc(group.saleIds.join(','))}')`
              : `showInvoiceModal('${esc(group.saleIds[0])}')`;
            return `<tr style="vertical-align:top;">
            <td class="nowrap-cell card-cell-meta" data-label="${isBn ? 'তারিখ ও সময়' : 'Date'}">${renderSaleDateMetaHtml(group.latestDate)}</td>
            <td class="card-cell-customer" data-label="${isBn ? 'কাস্টমার' : 'Customer'}"><div style="display:flex; align-items:center; gap:9px; min-width:0;">${renderAvatarSvg(null, 32, group.customerName, group.Image)}<div style="min-width:0;"><div style="font-weight:800">${esc(group.customerName)}</div>${group.customerPhone ? `<div class="font-mono" style="font-size:0.78rem; color:var(--color-text-subtle)">${esc(group.customerPhone)}</div>` : ''}</div></div></td>
            <td class="card-cell-items" data-label="${isBn ? 'পণ্য' : 'Items'}">${renderSaleProductChipsHtml(group.mergedItems)}</td>
            <td class="text-right font-mono nowrap-cell tabular-nums card-cell-stat" data-label="${isBn ? 'মোট টাকা' : 'Total'}" style="font-weight:800">${formatTaka(group.netPayable)}</td>
            <td class="text-right font-mono nowrap-cell tabular-nums card-cell-stat" data-label="${isBn ? 'লাভ' : 'Profit'}" style="font-weight:800; color:var(--color-primary)">${formatProfitValue(group.profit)}</td>
            <td class="text-center nowrap-cell card-cell-stat" data-label="${isBn ? 'পেমেন্ট' : 'Payment'}"><div>${esc(group.paymentMethodLabel)}</div>${group.dueAmount > 0 ? `<div style="color:var(--color-danger); font-size:0.82rem; font-weight:800">${isBn ? 'বাকি:' : 'Due:'} ৳${group.dueAmount}</div>` : `<div style="color:var(--color-primary); font-size:0.78rem; font-weight:800">${isBn ? 'পরিশোধিত' : 'Paid'}</div>`}</td>
            <td class="text-center nowrap-cell card-cell-action"><button type="button" class="btn btn-outline btn-sm" onclick="${memoClick}">👁️ ${isBn ? 'রসিদ' : 'Receipt'}</button></td>
          </tr>`;
          }).join('')}
        </tbody></table></div>`}
    </div>
  `;

  const form = document.getElementById('pos-sale-form');
  if (form) form.onsubmit = handlePosSubmit;
  renderCartSection();
}

function renderSelectedCustomerBannerHtml() {
  const isBn = state.lang === 'bn';
  const cName = (state.posCustomerName || '').trim();
  if (!cName) return '';
  const cust = (state.customers || []).find((c) => c.id === state.selectedCustomerId) || (state.customers || []).find((c) => c.name === cName);
  const phone = state.posCustomerPhone || (cust && cust.phone) || '';
  const isBusy = state.uploadingCustomerId && cust && state.uploadingCustomerId === cust.id;
  const canEdit = isSupervisorUser();
  return `<div class="selected-customer-banner">
    <div class="selected-customer-banner-left">
      ${renderAvatarSvg(cust, 44, cName)}
      <div style="min-width:0;">
        <div style="font-weight:800; font-size:0.98rem;">${esc(cName)}${cust && cust.shopName ? ` <span style="font-size:0.82rem; color:var(--color-text-muted); font-weight:600;">· ${esc(cust.shopName)}</span>` : ''}</div>
        <div class="font-mono" style="font-size:0.82rem; color:var(--color-text-muted);">${phone ? esc(phone) : (isBn ? 'নির্বাচিত গ্রাহক' : 'Selected customer')}</div>
      </div>
    </div>
    ${canEdit ? `<label class="btn btn-outline btn-sm" style="cursor:pointer;">
      📷 ${isBusy ? (isBn ? 'আপলোড হচ্ছে...' : 'Uploading...') : (isBn ? 'ছবি আপলোড' : 'Upload Photo')}
      <input type="file" accept="image/*" style="display:none" onchange="uploadSelectedBannerCustomerPhoto(this)" />
    </label>` : ''}
  </div>`;
}

window.updateSelectedCustomerBanner = function() {
  const wrap = document.getElementById('selected-customer-banner-wrap');
  if (wrap) wrap.innerHTML = renderSelectedCustomerBannerHtml();
};

// ----------------- POS INTERACTIONS (FOCUS-SAFE & TOGGLE CART) -----------------
window.handleCustomerSearch = function(val) {
  state.customerSearchTerm = val;
  const grid = document.getElementById('pos-customer-grid');
  if (grid) grid.innerHTML = renderCustomerGridHtml();
};

window.toggleAddCustomerForm = async function() {
  if (!(await requireSupervisorAccess())) return;
  state.showAddCustomerForm = !state.showAddCustomerForm;
  state.newCustomerPhotoUrl = '';
  render();
};

window.handleNewCustomerPhotoUpload = async function(inputEl) {
  if (!(await requireSupervisorAccess())) { if (inputEl) inputEl.value = ''; return; }
  const file = inputEl.files && inputEl.files[0];
  if (!file) return;
  state.newCustomerUploading = true;
  render();
  const cName = (document.getElementById('new-cust-name')?.value || 'customer').trim();
  const res = await uploadImageToSupabaseStorage(file, 'customers', cName || 'new_customer');
  state.newCustomerUploading = false;
  const validUrl = normalizeImageUrl(res.publicUrl);
  if (res.ok && validUrl) {
    state.newCustomerPhotoUrl = validUrl;
    showToast(state.lang === 'bn' ? 'গ্রাহকের স্থায়ী Public URL তৈরি ও সংযুক্ত হয়েছে!' : 'Public photo URL ready!', 'success');
  } else {
    showToast(res.error || 'Storage upload failed', 'error');
  }
  render();
};

window.uploadSelectedBannerCustomerPhoto = async function(inputEl) {
  if (!(await requireSupervisorAccess())) { if (inputEl) inputEl.value = ''; return; }
  const file = inputEl.files && inputEl.files[0];
  if (!file) return;
  const cName = (state.posCustomerName || '').trim();
  if (!cName) return;
  const cust = (state.customers || []).find((c) => c.id === state.selectedCustomerId) || (state.customers || []).find((c) => c.name === cName);
  state.uploadingCustomerId = (cust && cust.id) || 'banner';
  updateSelectedCustomerBanner();
  const res = await uploadImageToSupabaseStorage(file, 'customers', cName);
  state.uploadingCustomerId = null;
  const validUrl = normalizeImageUrl(res.publicUrl);
  if (res.ok && validUrl) {
    let custDbRes = { ok: true };
    if (cust) {
      cust.Image = validUrl;
      cust.customPhoto = '';
      custDbRes = await updateCustomerInDb(cust, cName);
      if (custDbRes.ok && custDbRes.customer && custDbRes.customer.id) {
        cust.id = custDbRes.customer.id;
        state.selectedCustomerId = cust.id;
      }
      saveJsonStorage(STORAGE_KEYS.CUSTOMERS, state.customers);
    }
    const salesDbRes = await updateCustomerSalesImageInDb(cName, validUrl);
    if (!custDbRes.ok) {
      showToast(`${cName}-এর ছবি Bucket 01-এ আপলোড হয়েছে, তবে customers টেবিলে সেভ হয়নি: ${custDbRes.error}`, 'error');
    } else if (!salesDbRes.ok) {
      showToast(`${cName}-এর ছবি customers টেবিলে সেভ হয়েছে! (sales সতর্কতা: ${salesDbRes.error})`, 'info');
    } else {
      showToast(`${cName}-এর স্থায়ী Public ছবির লিংক customers ও sales টেবিলে আপডেট হয়েছে!`, 'success');
    }
    const grid = document.getElementById('pos-customer-grid');
    if (grid) grid.innerHTML = renderCustomerGridHtml();
  } else {
    showToast(res.error || 'Storage upload failed', 'error');
    if (res.isRlsOrBucketError) {
      render();
      return;
    }
  }
  updateSelectedCustomerBanner();
};

window.saveNewCustomer = async function() {
  if (!(await requireSupervisorAccess())) return;
  if (state.isSavingCustomer) return;
  const name = (document.getElementById('new-cust-name')?.value || '').trim();
  const shop = (document.getElementById('new-cust-shop')?.value || '').trim();
  const phone = (document.getElementById('new-cust-phone')?.value || '').trim();
  if (!name) { showToast(state.lang === 'bn' ? 'দয়া করে গ্রাহকের নাম লিখুন!' : 'Enter customer name!', 'error'); return; }
  const colors = ['#059669', '#4f46e5', '#d97706', '#0891b2', '#e11d48'];
  const photoUrl = normalizeImageUrl(state.newCustomerPhotoUrl);
  const draftCust = {
    id: 'cust_' + Date.now(),
    name,
    shopName: shop || 'নিয়মিত ক্রেতা',
    phone,
    Image: photoUrl || '',
    customPhoto: '',
    shirtColor: colors[state.customers.length % colors.length],
    skinTone: '#d99b72',
    hairColor: '#1e293b',
  };
  state.isSavingCustomer = true;
  render();
  const dbRes = await insertCustomerToDb(draftCust);
  state.isSavingCustomer = false;
  if (!dbRes.ok) {
    showToast(dbRes.error || (state.lang === 'bn' ? 'Supabase customers টেবিলে সেভ ব্যর্থ হয়েছে!' : 'Customer save failed!'), 'error');
    render();
    return;
  }
  const savedCust = dbRes.customer || draftCust;
  state.customers.unshift(savedCust);
  saveJsonStorage(STORAGE_KEYS.CUSTOMERS, state.customers);
  if (photoUrl) await updateCustomerSalesImageInDb(savedCust.name, photoUrl);
  state.selectedCustomerId = savedCust.id;
  state.posCustomerName = savedCust.name;
  state.posCustomerPhone = savedCust.phone || '';
  state.showAddCustomerForm = false;
  state.newCustomerPhotoUrl = '';
  showToast(state.lang === 'bn' ? 'নতুন গ্রাহক Supabase customers টেবিলে যুক্ত হয়েছে!' : 'Customer saved to Supabase!', 'success');
  render();
};

window.selectRegularCustomer = function(custId) {
  const cust = state.customers.find((c) => c.id === custId);
  if (!cust) return;
  state.selectedCustomerId = cust.id;
  state.posCustomerName = cust.name;
  state.posCustomerPhone = cust.phone || '';
  const nameInput = document.getElementById('pos-customer-name');
  const phoneInput = document.getElementById('pos-customer-phone');
  if (nameInput) nameInput.value = cust.name;
  if (phoneInput) phoneInput.value = cust.phone || '';
  const grid = document.getElementById('pos-customer-grid');
  if (grid) grid.innerHTML = renderCustomerGridHtml();
  updateSelectedCustomerBanner();
};

window.setPosCategory = function(cat) {
  state.posCategoryFilter = cat;
  const chips = document.getElementById('pos-category-chips');
  if (chips) chips.innerHTML = CATEGORIES.map((c) => `<button type="button" class="chip ${state.posCategoryFilter === c ? 'active' : ''}" onclick="setPosCategory('${esc(c)}')">${esc(c)}</button>`).join('');
  const grid = document.getElementById('pos-product-grid');
  if (grid) grid.innerHTML = renderPosProductGridHtml();
};

window.handlePosProductSearch = function(val) {
  state.posProductSearch = val;
  const grid = document.getElementById('pos-product-grid');
  if (grid) grid.innerHTML = renderPosProductGridHtml();
};

function syncPosGridAndCartUI() {
  const grid = document.getElementById('pos-product-grid');
  if (grid) grid.innerHTML = renderPosProductGridHtml();
  const clearBtn = document.getElementById('clear-cart-btn');
  if (clearBtn) clearBtn.style.display = state.cart.length > 0 ? 'inline-flex' : 'none';
  const hdrCount = document.getElementById('pos-header-cart-count');
  if (hdrCount) {
    const isBn = state.lang === 'bn';
    hdrCount.textContent = state.cart.length > 0 ? `${isBn ? 'কার্টে' : 'Cart:'} ${state.cart.length}${isBn ? 'টি পণ্য' : ''}` : (isBn ? 'স্বয়ংক্রিয় স্টক সমন্বয়' : 'Auto Stock Sync');
  }
  renderCartSection();
}

// Toggle Cart Logic: 1st click adds, 2nd click removes completely
window.toggleProductInCart = async function(prodId) {
  if (!(await requireSupervisorAccess())) return;
  const prod = state.products.find((p) => p.id === prodId);
  if (!prod || prod.stock <= 0) return;
  const idx = state.cart.findIndex((item) => item.productId === prodId);
  if (idx !== -1) state.cart.splice(idx, 1);
  else state.cart.push({ productId: prodId, quantity: 1, customRate: null });
  syncPosGridAndCartUI();
};
window.addToCart = window.toggleProductInCart;

window.adjustCartQty = function(prodId, delta) {
  if (!isSupervisorUser()) { requireSupervisorAccess(); return; }
  const prod = state.products.find((p) => p.id === prodId);
  const item = state.cart.find((c) => c.productId === prodId);
  if (!prod || !item) return;
  item.quantity = Math.max(1, Math.min(prod.stock, Number(((item.quantity || 1) + delta).toFixed(2))));
  syncPosGridAndCartUI();
};

window.setCartQtyDirect = function(prodId, rawVal) {
  if (!isSupervisorUser()) { requireSupervisorAccess(); return; }
  const prod = state.products.find((p) => p.id === prodId);
  const item = state.cart.find((c) => c.productId === prodId);
  if (!prod || !item) return;
  const parsed = parseFloat(rawVal);
  item.quantity = rawVal === '' || isNaN(parsed) ? 0 : Math.max(0, Math.min(prod.stock, parsed));
  const grid = document.getElementById('pos-product-grid');
  if (grid) grid.innerHTML = renderPosProductGridHtml();
  updatePosCalculations();
};

window.setCartRateDirect = function(prodId, rawVal) {
  if (!isSupervisorUser()) { requireSupervisorAccess(); return; }
  const item = state.cart.find((c) => c.productId === prodId);
  if (!item) return;
  const parsed = parseFloat(rawVal);
  item.customRate = rawVal.trim() === '' || isNaN(parsed) ? null : Math.max(0, parsed);
  updatePosCalculations();
};

window.removeFromCart = function(prodId) {
  if (!isSupervisorUser()) { requireSupervisorAccess(); return; }
  state.cart = state.cart.filter((c) => c.productId !== prodId);
  syncPosGridAndCartUI();
};

window.clearPosCart = function() {
  if (!isSupervisorUser()) { requireSupervisorAccess(); return; }
  state.cart = [];
  state.posDiscount = 0;
  state.posPaidAmount = '';
  syncPosGridAndCartUI();
};

window.renderCartSection = function() {
  const container = document.getElementById('pos-cart-container');
  const isBn = state.lang === 'bn';
  if (!container) { updatePosCalculations(); return; }
  if (state.cart.length === 0) {
    container.innerHTML = `<div class="cart-empty-box">${isBn ? 'এখনো কোনো পণ্য কার্টে যোগ করা হয়নি — উপরের তালিকা থেকে পণ্যের কার্ডে ক্লিক করুন' : 'Cart is empty — click any product card above'}</div>`;
    updatePosCalculations();
    return;
  }

  container.innerHTML = `<div class="cart-list">${state.cart.map((item, idx) => {
    const prod = state.products.find((p) => p.id === item.productId);
    if (!prod) return '';
    const rate = item.customRate !== null && item.customRate !== undefined ? item.customRate : prod.sell_price;
    const lineTotal = (item.quantity || 0) * rate;
    const lineProfit = lineTotal - (item.quantity || 0) * prod.buy_price;
    return `<div class="cart-item-row">
      <div class="cart-item-top">
        <div style="display:flex; align-items:center; gap:10px; min-width:0;">
          ${renderProductThumbHtml(prod, 'thumb-sm')}
          <div style="min-width:0;">
            <div style="font-size:1.05rem; font-weight:800;">#${idx + 1} ${esc(cleanProductTitle(prod.name))} <span style="font-size:0.85rem; color:var(--color-text-subtle);">(${esc(prod.category)})</span></div>
            <div style="font-size:0.875rem; color:var(--color-text-muted);">${isBn ? 'মজুদ:' : 'Stock:'} <strong class="font-mono">${prod.stock} ${esc(prod.unit)}</strong> · ${isBn ? 'ক্রয়:' : 'Buy:'} ৳${prod.buy_price}</div>
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:10px; flex-shrink:0;">
          <div class="text-right">
            <div class="font-mono nowrap-cell tabular-nums" id="cart-line-total-${prod.id}" style="font-size:1.1rem; font-weight:800;">${formatTaka(lineTotal)}</div>
            <div class="font-mono nowrap-cell tabular-nums" id="cart-line-profit-${prod.id}" style="font-size:0.85rem; font-weight:700; color:var(--color-primary);">${isBn ? 'লাভ:' : 'Profit:'} ${formatProfitValue(lineProfit)}</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" style="color:var(--color-danger)" onclick="removeFromCart(${prod.id})">✕</button>
        </div>
      </div>
      <div class="cart-item-controls">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <label class="form-label" style="margin:0">${isBn ? 'পরিমাণ' : 'Qty'} (${esc(prod.unit)})</label>
            <div style="display:flex; gap:4px;">
              <button type="button" class="btn btn-outline btn-sm" style="padding:2px 8px;" onclick="adjustCartQty(${prod.id}, 5)">+5</button>
              <button type="button" class="btn btn-outline btn-sm" style="padding:2px 8px;" onclick="adjustCartQty(${prod.id}, 10)">+10</button>
            </div>
          </div>
          <div class="qty-stepper">
            <button type="button" class="qty-btn" onclick="adjustCartQty(${prod.id}, -1)">-</button>
            <input type="number" class="form-control qty-input font-mono" value="${item.quantity === 0 ? '' : item.quantity}" min="0.1" max="${prod.stock}" step="any" oninput="setCartQtyDirect(${prod.id}, this.value)" />
            <button type="button" class="qty-btn" onclick="adjustCartQty(${prod.id}, 1)">+</button>
          </div>
        </div>
        <div>
          <label class="form-label">${isBn ? 'বিক্রয় দর (৳)' : 'Sell Rate (৳)'}</label>
          <input type="number" class="form-control font-mono" style="font-weight:800" value="${item.customRate !== null && item.customRate !== undefined ? item.customRate : ''}" placeholder="৳${prod.sell_price}" min="0" step="any" oninput="setCartRateDirect(${prod.id}, this.value)" />
        </div>
      </div>
    </div>`;
  }).join('')}</div>`;

  updatePosCalculations();
};

window.updatePosCalculations = function() {
  const calcBox = document.getElementById('pos-calculations-box');
  const itemBadge = document.getElementById('summary-item-badge');
  const isBn = state.lang === 'bn';
  if (itemBadge) itemBadge.textContent = `${state.cart.length} ${isBn ? 'টি পণ্য' : 'items'}`;
  if (!calcBox) return;

  let totalAmount = 0;
  let totalCost = 0;
  const unitTotals = {};
  let summaryRowsHtml = '';

  state.cart.forEach((item) => {
    const prod = state.products.find((p) => p.id === item.productId);
    if (!prod) return;
    const qty = Math.max(0, item.quantity || 0);
    const rate = item.customRate !== null && item.customRate !== undefined ? item.customRate : prod.sell_price;
    const lineTotal = qty * rate;
    const lineCost = qty * prod.buy_price;
    totalAmount += lineTotal;
    totalCost += lineCost;
    unitTotals[prod.unit] = (unitTotals[prod.unit] || 0) + qty;

    const lineTotalEl = document.getElementById(`cart-line-total-${prod.id}`);
    const lineProfitEl = document.getElementById(`cart-line-profit-${prod.id}`);
    if (lineTotalEl) lineTotalEl.textContent = formatTaka(lineTotal);
    if (lineProfitEl) lineProfitEl.textContent = `${isBn ? 'লাভ: ' : 'Profit: '}${formatProfitValue(lineTotal - lineCost)}`;

    summaryRowsHtml += `<div class="summary-cart-row"><div style="display:flex; align-items:center; gap:8px; min-width:0">${renderProductThumbHtml(prod, 'thumb-xs')}<div style="min-width:0"><div style="font-weight:700">${esc(cleanProductTitle(prod.name))}</div><div class="font-mono" style="font-size:0.82rem; color:var(--color-text-subtle)">${qty} ${esc(prod.unit)} × ৳${rate}</div></div></div><div class="font-mono" style="font-weight:800">${formatTaka(lineTotal)}</div></div>`;
  });

  const unitBreakdown = Object.keys(unitTotals).map((u) => `${Math.round(unitTotals[u] * 100) / 100} ${u}`).join(' + ');
  const discount = Number(state.posDiscount) || 0;
  const netPayable = Math.max(0, totalAmount - discount);
  const paid = state.posPaidAmount !== '' && !isNaN(Number(state.posPaidAmount))
    ? Number(state.posPaidAmount)
    : (state.posPaymentMethod === 'বাকি (Due)' ? 0 : netPayable);
  const due = Math.max(0, netPayable - paid);
  const profit = netPayable - totalCost;
  const marginPct = netPayable > 0 ? ((profit / netPayable) * 100).toFixed(1) : '0';

  const summaryCustomerName = (state.posCustomerName || '').trim();
  const summaryCustObj = (state.customers || []).find((c) => c.id === state.selectedCustomerId) || (state.customers || []).find((c) => c.name === summaryCustomerName);
  calcBox.innerHTML = `
    ${summaryCustomerName ? `<div style="display:flex; align-items:center; gap:10px; padding:8px 10px; border-radius:10px; background:var(--color-surface-muted); border:1px solid var(--color-border); margin-bottom:12px;">${renderAvatarSvg(summaryCustObj, 34, summaryCustomerName)}<div style="min-width:0;"><div style="font-weight:800; font-size:0.92rem;">${esc(summaryCustomerName)}</div>${state.posCustomerPhone ? `<div class="font-mono" style="font-size:0.78rem; color:var(--color-text-muted);">${esc(state.posCustomerPhone)}</div>` : ''}</div></div>` : ''}
    ${state.cart.length === 0
      ? `<div style="padding:14px; text-align:center; border:1px dashed var(--color-border); border-radius:10px; color:var(--color-text-subtle); margin-bottom:14px;">${isBn ? 'কার্টে পণ্য যোগ করলে এখানে রিয়েল-টাইম হিসাব দেখাবে' : 'Add products for real-time summary'}</div>`
      : `<div class="summary-cart-items">${summaryRowsHtml}</div>`}
    <div class="calc-row"><span>${isBn ? 'মোট পরিমাণ:' : 'Total Qty:'}</span><span class="font-mono" style="font-weight:800; color:var(--color-text-main)">${esc(unitBreakdown) || '0'}</span></div>
    <div class="calc-row"><span>${isBn ? 'মোট বিক্রয়মূল্য:' : 'Subtotal:'}</span><span class="font-mono" style="font-weight:800; color:var(--color-text-main)">${formatTaka(totalAmount)}</span></div>
    ${discount > 0 ? `<div class="calc-row" style="color:var(--color-danger)"><span>${isBn ? 'ছাড়:' : 'Discount:'}</span><span class="font-mono">- ${formatTaka(discount)}</span></div>` : ''}
    <div class="calc-row total"><span>${isBn ? 'সর্বমোট প্রদেয় টাকা:' : 'Net Payable:'}</span><span class="font-mono" style="color:var(--color-primary)">${formatTaka(netPayable)}</span></div>
    <div class="calc-row"><span>${isBn ? 'আসল ক্রয় খরচ:' : 'Total Cost:'}</span><span class="font-mono">${formatTaka(totalCost)}</span></div>
    <div class="profit-badge-box" style="gap:12px;">
      <div style="min-width:0;"><div style="display:flex; align-items:center; gap:6px; font-weight:800; white-space:nowrap;"><span>${isBn ? 'সম্ভাব্য নীট লাভ:' : 'Net Profit:'}</span>${renderProfitEyeBtn('sm')}</div><div style="font-size:0.85rem; font-weight:700; color:var(--color-primary); white-space:nowrap;">${formatProfitMargin(marginPct)} ${isBn ? 'মার্জিন' : 'margin'}</div></div>
      <div class="font-mono nowrap-cell tabular-nums" style="font-size:1.35rem; font-weight:800; color:var(--color-primary); flex-shrink:0;">${formatProfitValue(profit)}</div>
    </div>
    ${due > 0 ? `<div class="due-warning-box"><span style="font-weight:800;">${isBn ? 'বাকি থাকবে (Due):' : 'Due:'}</span><span class="font-mono" style="font-weight:800; color:var(--color-warning)">${formatTaka(due)}</span></div>` : ''}
    ${isSupervisorUser() ? `
      <button type="button" class="btn btn-primary" style="width:100%; margin-top:14px; padding:12px; font-weight:800;" ${state.cart.length === 0 || state.isSubmitting ? 'disabled' : ''} onclick="handlePosSubmit()">
        ✓ ${isBn ? 'বিক্রি নিশ্চিত করুন ও মেমো' : 'Confirm Sale & Memo'}
      </button>
    ` : `
      <button type="button" class="btn btn-outline" style="width:100%; margin-top:14px; padding:12px; font-weight:800; border-color:rgba(245,158,11,0.5); color:#d97706;" onclick="openSupervisorLoginModal()">
        🔒 ${isBn ? 'বিক্রি করতে লগইন করুন' : 'Login to Checkout'}
      </button>
    `}
  `;
};

window.handlePosSubmit = async function(e) {
  if (e && e.preventDefault) e.preventDefault();
  if (!(await requireSupervisorAccess())) return;
  if (state.isSubmitting) return;
  const isBn = state.lang === 'bn';
  const customerName = (document.getElementById('pos-customer-name')?.value || state.posCustomerName || '').trim();
  const customerPhone = (document.getElementById('pos-customer-phone')?.value || state.posCustomerPhone || '').trim();

  if (!customerName) { showToast(isBn ? 'দয়া করে কাস্টমারের নাম লিখুন!' : 'Enter customer name!', 'error'); return; }
  if (state.cart.length === 0) { showToast(isBn ? 'কার্টে কোনো পণ্য নেই!' : 'Cart is empty!', 'error'); return; }

  const saleItems = [];
  let totalAmount = 0;
  let totalCost = 0;

  for (const cartItem of state.cart) {
    const prod = state.products.find((p) => p.id === cartItem.productId);
    if (!prod) continue;
    const qty = Number(cartItem.quantity) || 0;
    if (qty <= 0) { showToast(`${cleanProductTitle(prod.name)} — ${isBn ? 'পরিমাণ ০ এর বেশি হতে হবে!' : 'Qty must be > 0!'}`, 'error'); return; }
    if (qty > prod.stock) { showToast(`${cleanProductTitle(prod.name)} — ${isBn ? 'অপর্যাপ্ত স্টক!' : 'Insufficient stock!'}`, 'error'); return; }
    const rate = cartItem.customRate !== null && cartItem.customRate !== undefined ? cartItem.customRate : prod.sell_price;
    const itemTotal = qty * rate;
    const itemCost = qty * prod.buy_price;
    totalAmount += itemTotal;
    totalCost += itemCost;
    saleItems.push({
      productId: prod.id,
      productName: prod.name,
      category: prod.category,
      quantity: qty,
      unit: prod.unit,
      buyPrice: prod.buy_price,
      sellPrice: rate,
      totalCost: itemCost,
      totalAmount: itemTotal,
      profit: itemTotal - itemCost,
    });
  }

  const discount = Number(state.posDiscount) || 0;
  const netPayable = Math.max(0, totalAmount - discount);
  const paid = state.posPaidAmount !== '' && !isNaN(Number(state.posPaidAmount))
    ? Number(state.posPaidAmount)
    : (state.posPaymentMethod === 'বাকি (Due)' ? 0 : netPayable);
  const due = Math.max(0, netPayable - paid);
  const profit = netPayable - totalCost;

  const matchedCustomer = (state.customers || []).find((c) => c.id === state.selectedCustomerId && c.name === customerName) || (state.customers || []).find((c) => c.name === customerName);
  const resolvedCustomerImage = getCustomerImageUrl(customerName, matchedCustomer);

  const saleRecord = {
    id: generateFallbackUuid(),
    memoNo: generateMemoNo(),
    customerName,
    customerPhone,
    Image: resolvedCustomerImage || '',
    items: saleItems,
    totalAmount,
    totalCost,
    profit,
    discount,
    netPayable,
    paidAmount: paid,
    dueAmount: due,
    paymentMethod: state.posPaymentMethod,
    date: getLocalDateTimeForDate(state.sessionDate, state.sessionTime),
    note: (state.posNote || '').trim(),
  };

  state.isSubmitting = true;
  document.querySelectorAll('#pos-sale-form button[type="submit"], #pos-calculations-box button[type="button"]').forEach((btn) => {
    btn.disabled = true;
  });
  updatePosCalculations();

  let pendingInvoiceId = null;
  try {
    const insertRes = await insertSaleToDb(saleRecord);

    if (!insertRes.ok) {
      state.syncMessage = insertRes.error || 'Supabase insert error';
      showToast(`${isBn ? 'বিক্রি সংরক্ষণ ব্যর্থ:' : 'Save failed:'} ${state.syncMessage}`, 'error');
      return;
    }

    const savedSale = insertRes.sale || saleRecord;

    for (const sold of saleItems) {
      const pObj = state.products.find((p) => p.id === sold.productId);
      if (pObj) {
        pObj.stock = Math.max(0, Number((pObj.stock - sold.quantity).toFixed(2)));
        await updateProductStockInDb(pObj.id, pObj.stock);
      }
    }

    state.sales = sortSalesByDate([savedSale, ...state.sales.filter((s) => s.id !== savedSale.id)], 'desc');
    saveJsonStorage(STORAGE_KEYS.SALES, state.sales);
    state.cart = [];
    state.posDiscount = 0;
    state.posPaidAmount = '';
    state.posNote = '';
    state.sessionTime = '';

    showToast(`${isBn ? 'বিক্রি সফলভাবে সংরক্ষিত হয়েছে!' : 'Sale confirmed!'}`, 'success');
    pendingInvoiceId = savedSale.id;
  } finally {
    state.isSubmitting = false;
    render();
    if (pendingInvoiceId) showInvoiceModal(pendingInvoiceId);
  }
};

// ----------------- 2. PRODUCTS MANAGEMENT VIEW -----------------
function renderProducts(container) {
  const isBn = state.lang === 'bn';
  const totalCostVal = state.products.reduce((acc, p) => acc + p.stock * p.buy_price, 0);
  const totalRetailVal = state.products.reduce((acc, p) => acc + p.stock * p.sell_price, 0);
  const inStockCount = state.products.filter((p) => p.stock > 0).length;
  const outOfStockCount = state.products.filter((p) => p.stock === 0).length;

  const filtered = state.products.filter((p) => {
    const q = state.productSearchTerm.toLowerCase();
    const mSearch = !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
    const mCat = state.productCategoryFilter === 'সব' || p.category === state.productCategoryFilter;
    const mStock = state.productStockFilter === 'all' ? true : state.productStockFilter === 'in_stock' ? p.stock > 0 : p.stock === 0;
    return mSearch && mCat && mStock;
  });

  container.innerHTML = `
    ${renderSyncNoticeBanner()}
    <div class="kpi-grid">
      <div class="kpi-card kpi-sky"><div class="kpi-header"><span>${isBn ? 'মোট ক্রয়মূল্য' : 'Stock Cost'}</span></div><div class="kpi-value tabular-nums">${formatTaka(totalCostVal)}</div></div>
      <div class="kpi-card kpi-emerald"><div class="kpi-header"><span>${isBn ? 'মোট বিক্রয়মূল্য' : 'Retail Value'}</span></div><div class="kpi-value tabular-nums" style="color:var(--color-primary)">${formatTaka(totalRetailVal)}</div></div>
      <div class="kpi-card kpi-indigo"><div class="kpi-header"><span>${isBn ? 'সম্ভাব্য লাভ' : 'Potential Profit'}</span>${renderProfitEyeBtn()}</div><div class="kpi-value tabular-nums" style="color:#6366f1">${formatProfitValue(totalRetailVal - totalCostVal)}</div></div>
      <div class="kpi-card kpi-amber"><div class="kpi-header"><span>${isBn ? 'মজুদ অবস্থা' : 'Stock Health'}</span></div><div class="kpi-value tabular-nums">${inStockCount} / <span style="color:var(--color-danger)">${outOfStockCount}</span></div></div>
    </div>
    <div class="panel">
      <div class="panel-header" style="flex-wrap:wrap; gap:10px;">
        <input type="text" class="form-control" style="max-width:320px;" placeholder="${isBn ? 'পণ্যের নাম বা সাইজ খুঁজুন...' : 'Search product...'}" value="${esc(state.productSearchTerm)}" oninput="state.productSearchTerm=this.value; renderProductsTableOnly()" />
        <div style="display:flex; gap:8px;">
          <button type="button" class="btn btn-outline" onclick="exportProductsCSV()">📥 ${isBn ? 'CSV ডাউনলোড' : 'Export CSV'}</button>
          ${isSupervisorUser() ? `<button type="button" class="btn btn-primary" onclick="showProductModal(null)">+ ${isBn ? 'নতুন পণ্য' : 'Add Product'}</button>` : ''}
        </div>
      </div>
      <div style="padding:12px 20px; border-bottom:1px solid var(--color-border); display:flex; flex-wrap:wrap; justify-content:space-between; gap:10px;">
        <div class="chip-group" style="margin:0">${CATEGORIES.map((c) => `<button type="button" class="chip ${state.productCategoryFilter === c ? 'active' : ''}" onclick="state.productCategoryFilter='${esc(c)}'; render()">${esc(c)}</button>`).join('')}</div>
        <div style="display:flex; gap:6px;">
          <button type="button" class="chip ${state.productStockFilter === 'all' ? 'active' : ''}" onclick="state.productStockFilter='all'; render()">${isBn ? 'সব' : 'All'}</button>
          <button type="button" class="chip ${state.productStockFilter === 'in_stock' ? 'active' : ''}" onclick="state.productStockFilter='in_stock'; render()">${isBn ? 'উপলব্ধ' : 'In Stock'}</button>
          <button type="button" class="chip ${state.productStockFilter === 'out_of_stock' ? 'active' : ''}" onclick="state.productStockFilter='out_of_stock'; render()">${isBn ? 'স্টক শেষ' : 'Empty'}</button>
        </div>
      </div>
      <div class="table-responsive" id="products-table-wrap">${buildProductsTableHtml(filtered)}</div>
    </div>
  `;
}

function buildProductsTableHtml(filtered) {
  const isBn = state.lang === 'bn';
  const canEdit = isSupervisorUser();
  return `<table class="data-table"><thead><tr><th class="text-center">ID</th><th>${isBn ? 'পণ্যের ছবি ও নাম' : 'Product'}</th><th>${isBn ? 'ক্যাটাগরি' : 'Category'}</th><th class="text-right">${isBn ? 'ক্রয়' : 'Buy'}</th><th class="text-right">${isBn ? 'বিক্রয়' : 'Sell'}</th><th class="text-center">${isBn ? 'স্টক' : 'Stock'}</th><th class="text-center">${isBn ? 'স্ট্যাটাস' : 'Status'}</th><th class="text-right">${isBn ? 'অ্যাকশন' : 'Actions'}</th></tr></thead><tbody>
    ${filtered.length === 0 ? `<tr><td colspan="8" style="text-align:center; padding:28px; color:var(--color-text-muted);">${isBn ? 'কোনো পণ্য পাওয়া যায়নি' : 'No products found'}</td></tr>` : filtered.map((p) => {
      const isZero = p.stock === 0;
      const isLow = p.stock > 0 && p.stock <= (p.minStockAlert || 15);
      const isUploading = state.uploadingProductId === p.id;
      return `<tr>
        <td class="text-center font-mono">${p.id}</td>
        <td>
          <div class="product-name-flex">
            <div class="prod-photo-wrap">
              ${renderProductThumbHtml(p, 'thumb-md')}
              ${canEdit ? `<label class="prod-row-upload-btn" title="${isBn ? 'ছবি আপলোড (Bucket 01)' : 'Upload Photo'}">${isUploading ? '⏳' : '📷'}<input type="file" accept="image/*" style="display:none" ${isUploading ? 'disabled' : ''} onchange="uploadQuickProductPhoto(${p.id}, this)" /></label>` : ''}
            </div>
            <span style="font-weight:700">${esc(cleanProductTitle(p.name))}</span>
          </div>
        </td>
        <td>${esc(p.category)}</td>
        <td class="text-right font-mono">৳${p.buy_price}</td>
        <td class="text-right font-mono" style="font-weight:700">৳${p.sell_price}</td>
        <td class="text-center font-mono" style="font-weight:800">${p.stock} ${esc(p.unit)}</td>
        <td class="text-center">${isZero ? `<span class="status-pill status-out-stock">${isBn ? 'স্টক শেষ' : 'Out'}</span>` : isLow ? `<span class="status-pill status-low-stock">${isBn ? 'কম স্টক' : 'Low'}</span>` : `<span class="status-pill status-in-stock">${isBn ? 'উপলব্ধ' : 'In Stock'}</span>`}</td>
        <td class="text-right">${canEdit ? `<div style="display:inline-flex; gap:6px;">
          <button type="button" class="btn btn-outline btn-sm" onclick="quickRestockItem(${p.id}, 20)">+20</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="quickRestockItem(${p.id}, 50)">+50</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="showProductModal(${p.id})">✏️</button>
          <button type="button" class="btn btn-outline btn-sm" style="color:var(--color-danger)" onclick="deleteProductItem(${p.id})">🗑️</button>
        </div>` : `<button type="button" class="btn btn-outline btn-sm" onclick="openSupervisorLoginModal()">🔒 ${isBn ? 'রিড-অনলি' : 'Read-Only'}</button>`}</td>
      </tr>`;
    }).join('')}
  </tbody></table>`;
}

window.uploadQuickProductPhoto = async function(prodId, inputEl) {
  if (!(await requireSupervisorAccess())) { if (inputEl) inputEl.value = ''; return; }
  const file = inputEl.files && inputEl.files[0];
  if (!file) return;
  const prod = state.products.find((p) => p.id === prodId);
  if (!prod) return;
  state.uploadingProductId = prodId;
  renderProductsTableOnly();
  const upRes = await uploadImageToSupabaseStorage(file, 'products', `prod_${prodId}_${prod.name}`);
  state.uploadingProductId = null;
  const validUrl = normalizeImageUrl(upRes.publicUrl);
  if (!upRes.ok || !validUrl) {
    showToast(upRes.error || 'Storage upload failed', 'error');
    if (upRes.isRlsOrBucketError) {
      render();
    } else {
      renderProductsTableOnly();
    }
    return;
  }
  prod.Image = validUrl;
  const dbRes = await updateProductImageInDb(prodId, validUrl, prod);
  if (!dbRes.ok) {
    showToast(`ছবি Bucket 01-এ আপলোড হয়েছে, তবে products টেবিলে সেভ হয়নি: ${dbRes.error}`, 'error');
  } else {
    showToast(`${cleanProductTitle(prod.name)}-এর ছবি Bucket 01 ও products.Image-এ সেভ হয়েছে!`, 'success');
  }
  renderProductsTableOnly();
};

window.renderProductsTableOnly = function() {
  const wrap = document.getElementById('products-table-wrap');
  if (!wrap) return;
  const q = state.productSearchTerm.toLowerCase();
  const filtered = state.products.filter((p) => (!q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)) && (state.productCategoryFilter === 'সব' || p.category === state.productCategoryFilter) && (state.productStockFilter === 'all' ? true : state.productStockFilter === 'in_stock' ? p.stock > 0 : p.stock === 0));
  wrap.innerHTML = buildProductsTableHtml(filtered);
};

window.quickRestockItem = async function(prodId, qty) {
  if (!(await requireSupervisorAccess())) return;
  const prod = state.products.find((p) => p.id === prodId);
  if (!prod) return;
  prod.stock += qty;
  const dbRes = await updateProductStockInDb(prod.id, prod.stock);
  if (dbRes && !dbRes.ok) {
    prod.stock = Math.max(0, prod.stock - qty);
    showToast(dbRes.error || 'স্টক আপডেট ব্যর্থ হয়েছে!', 'error');
    render();
    return;
  }
  showToast(`${cleanProductTitle(prod.name)} +${qty} ${prod.unit}`, 'success');
  render();
};

window.deleteProductItem = async function(prodId) {
  if (!(await requireSupervisorAccess())) return;
  const prod = state.products.find((p) => p.id === prodId);
  if (!prod) return;
  state.products = state.products.filter((p) => p.id !== prodId);
  await deleteProductFromDb(prodId);
  showToast(`${cleanProductTitle(prod.name)} ${state.lang === 'bn' ? 'মুছে ফেলা হয়েছে' : 'deleted'}`, 'info');
  render();
};

window.exportProductsCSV = function() {
  const headers = ['ID', 'Name', 'Category', 'Buy Price', 'Sell Price', 'Unit', 'Stock'];
  const rows = state.products.map((p) => [p.id, `"${p.name}"`, `"${p.category}"`, p.buy_price, p.sell_price, p.unit, p.stock]);
  const csv = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const a = document.createElement('a');
  a.href = encodeURI(csv);
  a.download = 'agri_products.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
};

// ----------------- 3. SALES HISTORY VIEW -----------------
function getFilteredSortedHistorySales() {
  const todayKey = getLocalDateKey();
  const q = String(state.salesSearchTerm || '').toLowerCase();
  const order = state.salesSortOrder === 'asc' ? 'asc' : 'desc';
  const matched = state.sales.filter((s) => {
    const mSearch =
      !q ||
      String(s.customerName || '').toLowerCase().includes(q) ||
      String(s.memoNo || '').toLowerCase().includes(q) ||
      (s.customerPhone && String(s.customerPhone).includes(q)) ||
      (s.items || []).some((it) => String(it.productName || '').toLowerCase().includes(q));
    const mDue =
      state.salesDueFilter === 'all'
        ? true
        : state.salesDueFilter === 'due_only'
        ? s.dueAmount > 0
        : s.dueAmount === 0;
    const sDate = extractSaleDateKey(s.date);
    const mDate =
      state.salesDateMode === 'all'
        ? true
        : state.salesDateMode === 'today'
        ? sDate === todayKey
        : sDate === state.salesFilterDate;
    return mSearch && mDue && mDate;
  });
  return sortSalesByDate(matched, order);
}

function renderHistory(container) {
  const isBn = state.lang === 'bn';
  const sortOrder = state.salesSortOrder === 'asc' ? 'asc' : 'desc';
  const filtered = getFilteredSortedHistorySales();
  const grouped = groupSalesByCustomer(filtered, sortOrder);
  const totalRev = filtered.reduce((acc, s) => acc + s.netPayable, 0);
  const totalProf = filtered.reduce((acc, s) => acc + s.profit, 0);
  const totalDue = filtered.reduce((acc, s) => acc + s.dueAmount, 0);

  const marginPct = totalRev > 0 ? ((totalProf / totalRev) * 100).toFixed(1) : '0';

  container.innerHTML = `
    ${renderSyncNoticeBanner()}
    <div class="kpi-grid">
      <div class="kpi-card kpi-sky"><div class="kpi-header"><span>${isBn ? 'মোট বিক্রি' : 'Revenue'}</span></div><div class="kpi-value tabular-nums">${formatTaka(totalRev)}</div><div class="kpi-subtext">${grouped.length} ${isBn ? 'জন কাস্টমার' : 'customers'} · ${filtered.length} ${isBn ? 'টি বিক্রি' : 'sales'}</div></div>
      <div class="kpi-card kpi-emerald"><div class="kpi-header"><span>${isBn ? 'নীট লাভ' : 'Profit'}</span>${renderProfitEyeBtn()}</div><div class="kpi-value tabular-nums" style="color:var(--color-primary)">${formatProfitValue(totalProf)}</div><div class="kpi-subtext">${formatProfitMargin(marginPct)} ${isBn ? 'মার্জিন' : 'margin'}</div></div>
      <div class="kpi-card kpi-amber"><div class="kpi-header"><span>${isBn ? 'বাকি পাওনা' : 'Due'}</span></div><div class="kpi-value tabular-nums" style="color:${totalDue > 0 ? 'var(--color-warning)' : 'inherit'}">${formatTaka(totalDue)}</div><div class="kpi-subtext">${isBn ? 'ফিল্টারকৃত বকেয়া' : 'Filtered due'}</div></div>
    </div>
    <div class="panel">
      <div class="panel-header" style="flex-wrap:wrap; gap:10px;">
        <input type="text" class="form-control" style="max-width:260px;" placeholder="${isBn ? 'কাস্টমার বা পণ্যের নাম দিয়ে খুঁজুন...' : 'Search customer or product...'}" value="${esc(state.salesSearchTerm)}" oninput="state.salesSearchTerm=this.value; renderHistoryTableOnly()" />
        <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
          <button type="button" class="chip ${state.salesDateMode === 'today' ? 'active' : ''}" onclick="state.salesDateMode='today'; render()">${isBn ? 'আজকের সেশন' : 'Today'}</button>
          <button type="button" class="chip ${state.salesDateMode === 'date' ? 'active' : ''}" onclick="state.salesDateMode='date'; render()">${isBn ? 'তারিখ অনুযায়ী' : 'By Date'}</button>
          ${state.salesDateMode === 'date' ? `<input type="date" class="form-control font-mono" style="width:auto; padding:6px 10px;" value="${state.salesFilterDate}" onchange="state.salesFilterDate=this.value; render()" />` : ''}
          <button type="button" class="chip ${state.salesDateMode === 'all' ? 'active' : ''}" onclick="state.salesDateMode='all'; render()">${isBn ? 'সব তারিখ' : 'All Dates'}</button>
          <button type="button" class="chip ${state.salesDueFilter === 'all' ? 'active' : ''}" onclick="state.salesDueFilter='all'; render()">${isBn ? 'সব' : 'All'}</button>
          <button type="button" class="chip ${state.salesDueFilter === 'due_only' ? 'active' : ''}" onclick="state.salesDueFilter='due_only'; render()">${isBn ? 'বাকি' : 'Due'}</button>
          <button type="button" class="chip ${state.salesDueFilter === 'paid_only' ? 'active' : ''}" onclick="state.salesDueFilter='paid_only'; render()">${isBn ? 'পরিশোধিত' : 'Paid'}</button>
          <select class="form-control history-sort-select" aria-label="${isBn ? 'তারিখ অনুযায়ী সাজানোর ক্রম' : 'Sort order'}" onchange="state.salesSortOrder=this.value==='asc'?'asc':'desc'; renderHistoryTableOnly();">
            <option value="desc" ${sortOrder === 'desc' ? 'selected' : ''}>↕ ${isBn ? 'নতুন থেকে পুরনো' : 'Newest First'}</option>
            <option value="asc" ${sortOrder === 'asc' ? 'selected' : ''}>↕ ${isBn ? 'পুরনো থেকে নতুন' : 'Oldest First'}</option>
          </select>
          <button type="button" class="btn btn-outline" onclick="exportSalesCSV()">📥 CSV</button>
        </div>
      </div>
      <div class="table-responsive" id="history-table-wrap">${buildHistoryTableHtml(filtered)}</div>
    </div>
  `;
}

function buildHistoryTableHtml(filtered) {
  const isBn = state.lang === 'bn';
  const sortOrder = state.salesSortOrder === 'asc' ? 'asc' : 'desc';
  const grouped = groupSalesByCustomer(filtered, sortOrder);
  return `<div class="sales-card-wrap"><table class="data-table sales-card-table"><thead><tr><th>${isBn ? 'তারিখ · বার · সময়' : 'Date · Day · Time'}</th><th>${isBn ? 'কাস্টমার' : 'Customer'}</th><th>${isBn ? 'বিক্রিত পণ্য ও পরিমাণ' : 'Items'}</th><th class="text-right">${isBn ? 'মোট টাকা' : 'Amount'}</th><th class="text-right"><span class="profit-th-inline"><span>${isBn ? 'লাভ' : 'Profit'}</span>${renderProfitEyeBtn('sm')}</span></th><th class="text-right">${isBn ? 'রসিদ' : 'Receipt'}</th></tr></thead><tbody>
    ${grouped.length === 0 ? `<tr><td colspan="6" style="text-align:center; padding:32px; color:var(--color-text-muted)">${isBn ? 'নির্বাচিত ফিল্টারে কোনো বিক্রি পাওয়া যায়নি' : 'No matching sales'}</td></tr>` : grouped.map((group) => {
      const displayDate = sortOrder === 'asc' ? group.earliestDate : group.latestDate;
      const memoClick = group.saleIds.length > 1
        ? `showCombinedInvoiceModal('${esc(group.saleIds.join(','))}')`
        : `showInvoiceModal('${esc(group.saleIds[0])}')`;
      const deleteClick = group.saleIds.length > 1
        ? `revertSalesGroup('${esc(group.saleIds.join(','))}')`
        : `revertSaleRecord('${esc(group.saleIds[0])}')`;
      return `<tr style="vertical-align:top;">
      <td class="nowrap-cell card-cell-meta" data-label="${isBn ? 'তারিখ ও সময়' : 'Date'}">${renderSaleDateMetaHtml(displayDate)}</td>
      <td class="card-cell-customer" data-label="${isBn ? 'কাস্টমার' : 'Customer'}"><div style="display:flex; align-items:center; gap:9px; min-width:0;">${renderAvatarSvg(null, 32, group.customerName, group.Image)}<div style="min-width:0;"><div style="font-weight:800">${esc(group.customerName)}</div>${group.customerPhone ? `<div class="font-mono" style="font-size:0.78rem; color:var(--color-text-subtle)">${esc(group.customerPhone)}</div>` : ''}</div></div></td>
      <td class="card-cell-items" data-label="${isBn ? 'পণ্য' : 'Items'}">${renderSaleProductChipsHtml(group.mergedItems)}</td>
      <td class="text-right font-mono nowrap-cell tabular-nums card-cell-stat" data-label="${isBn ? 'মোট টাকা' : 'Amount'}" style="font-weight:800">
        <div>${formatTaka(group.netPayable)}</div>
        ${group.dueAmount > 0 ? `<div style="color:var(--color-danger); font-size:0.78rem; font-weight:800">${isBn ? 'বাকি:' : 'Due:'} ৳${group.dueAmount}</div>` : `<div style="color:var(--color-primary); font-size:0.76rem; font-weight:800">${isBn ? 'পরিশোধিত' : 'Paid'}</div>`}
      </td>
      <td class="text-right font-mono nowrap-cell tabular-nums card-cell-stat" data-label="${isBn ? 'লাভ' : 'Profit'}" style="font-weight:700; color:var(--color-primary)">${formatProfitValue(group.profit)}</td>
      <td class="text-right nowrap-cell card-cell-action">
        <div style="display:inline-flex; align-items:center; justify-content:flex-end; gap:6px; width:100%;">
          <button type="button" class="btn btn-outline btn-sm" onclick="${memoClick}">👁️ ${isBn ? 'রসিদ' : 'Receipt'}</button>
          ${isSupervisorUser() ? `<button type="button" class="btn btn-outline btn-sm" style="color:var(--color-danger)" onclick="${deleteClick}">🗑️</button>` : ''}
        </div>
      </td>
    </tr>`;
    }).join('')}
  </tbody></table></div>`;
}

window.renderHistoryTableOnly = function() {
  const wrap = document.getElementById('history-table-wrap');
  if (!wrap) return;
  wrap.innerHTML = buildHistoryTableHtml(getFilteredSortedHistorySales());
};

window.revertSaleRecord = async function(saleId) {
  if (!(await requireSupervisorAccess())) return;
  const sale = state.sales.find((s) => s.id === String(saleId));
  if (!sale) return;
  for (const it of sale.items || []) {
    const prod = state.products.find((p) => p.id === it.productId);
    if (prod) { prod.stock += Number(it.quantity || 0); await updateProductStockInDb(prod.id, prod.stock); }
  }
  state.sales = state.sales.filter((s) => s.id !== String(saleId));
  await deleteSaleFromDb(saleId);
  showToast(`${state.lang === 'bn' ? 'বিক্রি বাতিল ও স্টক ফেরত সম্পন্ন' : 'Sale reverted & restocked'}`, 'info');
  render();
};

window.revertSalesGroup = async function(saleIdsCsv) {
  if (!(await requireSupervisorAccess())) return;
  const idSet = new Set(String(saleIdsCsv || '').split(',').map((id) => id.trim()).filter(Boolean));
  const targetSales = state.sales.filter((s) => idSet.has(String(s.id)));
  if (targetSales.length === 0) return;
  for (const sale of targetSales) {
    for (const it of sale.items || []) {
      const prod = state.products.find((p) => p.id === it.productId);
      if (prod) { prod.stock += Number(it.quantity || 0); await updateProductStockInDb(prod.id, prod.stock); }
    }
    await deleteSaleFromDb(sale.id);
  }
  state.sales = state.sales.filter((s) => !idSet.has(String(s.id)));
  showToast(`${targetSales.length} ${state.lang === 'bn' ? 'টি বিক্রি বাতিল ও স্টক ফেরত সম্পন্ন' : 'sales reverted & restocked'}`, 'info');
  render();
};

window.exportSalesCSV = function() {
  const headers = ['Memo No', 'Date', 'Customer', 'Amount', 'Profit', 'Paid', 'Due'];
  const rows = state.sales.map((s) => [s.memoNo, s.date, `"${s.customerName}"`, s.netPayable, s.profit, s.paidAmount, s.dueAmount]);
  const csv = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const a = document.createElement('a');
  a.href = encodeURI(csv);
  a.download = 'sales_ledger.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
};

// ----------------- 4. RESTOCK & AUDIT VIEW -----------------
function renderRestock(container) {
  const isBn = state.lang === 'bn';
  const outOfStock = state.products.filter((p) => p.stock === 0);
  const lowStock = state.products.filter((p) => p.stock > 0 && p.stock <= (p.minStockAlert || 15));
  const optimal = state.products.filter((p) => p.stock > (p.minStockAlert || 15));

  container.innerHTML = `
    ${renderSyncNoticeBanner()}
    <div class="kpi-grid">
      <div class="kpi-card" style="background:var(--color-danger-bg)"><div class="kpi-header" style="color:var(--color-danger)"><span>${isBn ? 'স্টক শেষ' : 'Out of Stock'}</span></div><div class="kpi-value tabular-nums">${outOfStock.length}</div></div>
      <div class="kpi-card" style="background:var(--color-warning-bg)"><div class="kpi-header" style="color:var(--color-warning)"><span>${isBn ? 'কম স্টক' : 'Low Stock'}</span></div><div class="kpi-value tabular-nums">${lowStock.length}</div></div>
      <div class="kpi-card" style="background:var(--color-primary-light)"><div class="kpi-header" style="color:var(--color-primary)"><span>${isBn ? 'পর্যাপ্ত মজুদ' : 'Optimal'}</span></div><div class="kpi-value tabular-nums">${optimal.length}</div></div>
    </div>
    <div class="panel">
      <div class="panel-header"><span class="panel-title">${isBn ? 'দ্রুত স্টক রিস্টক প্যানেল' : 'Restock Panel'}</span></div>
      <div class="table-responsive"><table class="data-table"><thead><tr><th>${isBn ? 'পণ্য' : 'Product'}</th><th class="text-center">${isBn ? 'বর্তমান স্টক' : 'Stock'}</th><th class="text-center">${isBn ? 'নতুন ক্রয়দর' : 'Buy Rate'}</th><th class="text-center">${isBn ? 'যোগ পরিমাণ' : 'Add Qty'}</th><th class="text-right">${isBn ? 'অ্যাকশন' : 'Action'}</th></tr></thead><tbody>
        ${[...outOfStock, ...lowStock, ...optimal].map((p) => `<tr>
          <td><div class="product-name-flex">${renderProductThumbHtml(p, 'thumb-sm')}<div><strong>${esc(cleanProductTitle(p.name))}</strong><div style="font-size:0.8rem; color:var(--color-text-subtle)">${esc(p.category)}</div></div></div></td>
          <td class="text-center font-mono" style="font-weight:800">${p.stock} ${esc(p.unit)}</td>
          <td class="text-center"><input type="number" id="restock-price-${p.id}" class="form-control font-mono" style="width:95px; text-align:center; display:inline-block" value="${p.buy_price}" ${isSupervisorUser() ? '' : 'disabled'} /></td>
          <td class="text-center"><input type="number" id="restock-qty-${p.id}" class="form-control font-mono" style="width:90px; text-align:center; display:inline-block" value="${p.stock === 0 ? 100 : 50}" min="1" ${isSupervisorUser() ? '' : 'disabled'} /></td>
          <td class="text-right">${isSupervisorUser()
            ? `<button type="button" class="btn btn-primary btn-sm" onclick="submitRestock(${p.id})">+ ${isBn ? 'রিস্টক' : 'Restock'}</button>`
            : `<button type="button" class="btn btn-outline btn-sm" onclick="openSupervisorLoginModal()">🔒 ${isBn ? 'লগইন প্রয়োজন' : 'Login'}</button>`}</td>
        </tr>`).join('')}
      </tbody></table></div>
    </div>
  `;
}

window.submitRestock = async function(prodId) {
  if (!(await requireSupervisorAccess())) return;
  const prod = state.products.find((p) => p.id === prodId);
  if (!prod) return;
  const qty = Math.max(0, toSafeNumber(document.getElementById(`restock-qty-${prodId}`)?.value, 0));
  const price = Math.max(0, toSafeNumber(document.getElementById(`restock-price-${prodId}`)?.value, prod.buy_price));
  if (qty <= 0) return;
  prod.stock = Math.max(0, toSafeNumber((prod.stock + qty).toFixed(2), prod.stock));
  if (price > 0) prod.buy_price = price;
  const dbRes = await saveProductToDb(prod);
  if (dbRes && !dbRes.ok) {
    showToast(dbRes.error || 'Supabase products আপডেট ব্যর্থ হয়েছে!', 'error');
  } else {
    showToast(`${cleanProductTitle(prod.name)} +${qty} ${prod.unit} রিস্টক সম্পন্ন`, 'success');
  }
  render();
};

// ----------------- 4.5 PURCHASE LEDGER & SUMMARY (ক্রয় খতিয়ান) -----------------
function isMissingPurchasesTableError(err) {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String((err.message || '') + ' ' + (err.details || '')).toLowerCase();
  if (code === '42P01' || code === 'PGRST205') return true;
  return msg.includes('purchases') && (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('not found'));
}

function normalizePurchase(row) {
  const r = row || {};
  const qty = Math.max(0, toSafeNumber(r.quantity != null ? r.quantity : r.qty, 0));
  const unitPrice = Math.max(0, toSafeNumber(r.unit_buy_price != null ? r.unit_buy_price : r.unitBuyPrice, 0));
  const rawTotal = toSafeNumber(r.total_buy_price != null ? r.total_buy_price : r.totalBuyPrice, 0);
  const totalPrice = rawTotal > 0 ? rawTotal : Number((qty * unitPrice).toFixed(2));
  const rawDate = String(r.purchase_date || r.purchaseDate || r.date || getLocalDateKey()).trim();
  const cleanDate = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : extractSaleDateKey(rawDate);
  const prodIdRaw = r.product_id != null ? r.product_id : r.productId;
  const prodIdNum = prodIdRaw != null && prodIdRaw !== '' ? toSafeIntId(prodIdRaw, 0) : 0;

  return {
    id: String(r.id || `pur_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
    productId: prodIdNum > 0 ? prodIdNum : null,
    productName: String(r.product_name || r.productName || r.name || 'পণ্য').trim() || 'পণ্য',
    category: String(r.category || 'অন্যান্য').trim() || 'অন্যান্য',
    purchaseDate: cleanDate || getLocalDateKey(),
    unit: String(r.unit || 'পিস').trim() || 'পিস',
    quantity: qty,
    unitBuyPrice: unitPrice,
    totalBuyPrice: totalPrice,
    supplierName: String(r.supplier_name || r.supplierName || r.supplier || '').trim(),
    note: String(r.note || '').trim(),
    createdAt: r.created_at || r.createdAt || '',
  };
}

function dedupePurchasesById(list) {
  const seen = new Set();
  const out = [];
  (list || []).forEach((item) => {
    if (!item || !item.id || seen.has(item.id)) return;
    seen.add(item.id);
    out.push(item);
  });
  return out.sort((a, b) => {
    const dCmp = String(b.purchaseDate || '').localeCompare(String(a.purchaseDate || ''));
    if (dCmp !== 0) return dCmp;
    return String(b.createdAt || b.id).localeCompare(String(a.createdAt || a.id));
  });
}

async function fetchPurchasesFromSupabase() {
  if (!supabaseClient) return { ok: false, missingTable: false, error: 'Supabase SDK not loaded', purchases: [] };
  try {
    const { data, error } = await supabaseClient
      .from('purchases')
      .select('*')
      .order('purchase_date', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) {
      return {
        ok: false,
        missingTable: isMissingPurchasesTableError(error),
        error: error.message || 'Could not fetch purchases',
        purchases: [],
      };
    }
    return {
      ok: true,
      missingTable: false,
      purchases: dedupePurchasesById((data || []).map(normalizePurchase)),
    };
  } catch (err) {
    return {
      ok: false,
      missingTable: isMissingPurchasesTableError(err),
      error: (err && err.message) || 'Network error',
      purchases: [],
    };
  }
}

async function insertPurchaseToDb(input) {
  const authCheck = await verifyActiveSupervisorSession();
  if (!authCheck.ok) return { ok: false, missingTable: false, error: authCheck.error };

  const cleanName = String(input.productName || '').trim();
  const safeQty = Math.max(0, toSafeNumber(input.quantity, 0));
  const safeUnitPrice = Math.max(0, toSafeNumber(input.unitBuyPrice, 0));
  if (!cleanName) return { ok: false, error: 'পণ্যের নাম লিখুন।' };
  if (safeQty <= 0) return { ok: false, error: 'পরিমাণ ০ এর বেশি হতে হবে।' };
  const safeTotal = Number((safeQty * safeUnitPrice).toFixed(2));
  const cleanDate = /^\d{4}-\d{2}-\d{2}/.test(String(input.purchaseDate || '')) ? String(input.purchaseDate).slice(0, 10) : getLocalDateKey();
  const safeProdId = input.productId != null && Number(input.productId) > 0 ? toSafeIntId(input.productId, 0) : null;

  const payload = {
    product_id: safeProdId && safeProdId > 0 ? safeProdId : null,
    product_name: cleanName,
    category: String(input.category || 'অন্যান্য').trim() || 'অন্যান্য',
    purchase_date: cleanDate,
    unit: String(input.unit || 'পিস').trim() || 'পিস',
    quantity: safeQty,
    unit_buy_price: safeUnitPrice,
    total_buy_price: safeTotal,
    supplier_name: String(input.supplierName || '').trim(),
    note: String(input.note || '').trim(),
  };

  if (!supabaseClient) {
    return { ok: false, missingTable: false, error: 'Supabase SDK লোড হয়নি।' };
  }

  try {
    const { data, error } = await supabaseClient.from('purchases').insert([payload]).select();
    if (error) {
      return {
        ok: false,
        missingTable: isMissingPurchasesTableError(error),
        error: error.message || 'Purchase insert failed',
      };
    }
    const row = Array.isArray(data) && data.length > 0 ? data[0] : Object.assign({ id: `pur_${Date.now()}` }, payload);
    return { ok: true, missingTable: false, purchase: normalizePurchase(row) };
  } catch (err) {
    return {
      ok: false,
      missingTable: isMissingPurchasesTableError(err),
      error: (err && err.message) || 'Network error',
    };
  }
}

async function deletePurchaseFromDb(id) {
  const authCheck = await verifyActiveSupervisorSession();
  if (!authCheck.ok) return { ok: false, error: authCheck.error };
  if (!supabaseClient) return { ok: false, error: 'Supabase SDK লোড হয়নি।' };
  try {
    const { error } = await supabaseClient.from('purchases').delete().eq('id', String(id));
    if (error) {
      return { ok: false, missingTable: isMissingPurchasesTableError(error), error: error.message || 'Delete failed' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, missingTable: isMissingPurchasesTableError(err), error: (err && err.message) || 'Network error' };
  }
}

function summarizePurchases(list) {
  let totalSpent = 0;
  const prodMap = {};
  const unitMap = {};
  (list || []).forEach((p) => {
    totalSpent += Number(p.totalBuyPrice || 0);
    const title = cleanProductTitle(p.productName);
    const key = `${title.toLowerCase()}__${p.unit}`;
    if (!prodMap[key]) prodMap[key] = { name: title, unit: p.unit, qty: 0, totalSpent: 0, count: 0 };
    prodMap[key].qty += Number(p.quantity || 0);
    prodMap[key].totalSpent += Number(p.totalBuyPrice || 0);
    prodMap[key].count += 1;
    unitMap[p.unit] = (unitMap[p.unit] || 0) + Number(p.quantity || 0);
  });
  return {
    count: (list || []).length,
    totalSpent,
    productBreakdown: Object.values(prodMap).sort((a, b) => b.totalSpent - a.totalSpent),
    unitBreakdown: Object.keys(unitMap).map((unit) => ({ unit, qty: unitMap[unit] })),
  };
}

function getFilteredPurchases() {
  const q = String(state.purchaseSearchTerm || '').trim().toLowerCase();
  return (state.purchases || []).filter((p) => {
    if (state.purchasePeriodFilter === 'week' && !isDateWithinLastDays(p.purchaseDate, 7)) return false;
    if (state.purchasePeriodFilter === 'month' && String(p.purchaseDate || '').slice(0, 7) !== state.purchaseMonth) return false;
    if (q) {
      const hay = `${p.productName} ${p.supplierName} ${p.category} ${p.note} ${p.purchaseDate}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderPurchasesRowsHtml(list, isBn) {
  const canEdit = isSupervisorUser();
  if (list.length === 0) {
    return `<div style="padding:36px 16px; text-align:center; color:var(--color-text-muted);">${isBn ? 'নির্বাচিত সময়ে কোনো ক্রয়ের হিসাব পাওয়া যায়নি।' : 'No purchase entries found for this filter.'}</div>`;
  }
  return `<table class="data-table"><thead><tr>
    <th>${isBn ? 'তারিখ' : 'Date'}</th>
    <th>${isBn ? 'পণ্যের নাম' : 'Product'}</th>
    <th class="text-right">${isBn ? 'পরিমাণ' : 'Qty'}</th>
    <th class="text-right">${isBn ? 'একক ক্রয়দর' : 'Unit Cost'}</th>
    <th class="text-right">${isBn ? 'মোট ক্রয়মূল্য' : 'Total Cost'}</th>
    <th>${isBn ? 'সরবরাহকারী / নোট' : 'Supplier / Note'}</th>
    ${canEdit ? `<th class="text-right">${isBn ? 'মুছুন' : 'Delete'}</th>` : ''}
  </tr></thead><tbody>${list.map((p) => `
    <tr>
      <td class="font-mono nowrap-cell" style="font-weight:700;">${esc(p.purchaseDate)}</td>
      <td><div class="product-name-flex">${renderProductThumbHtml(null, 'thumb-xs', p.productName)}<div><strong>${esc(cleanProductTitle(p.productName))}</strong><div style="font-size:0.78rem; color:var(--color-text-subtle);">${esc(p.category)}</div></div></div></td>
      <td class="text-right font-mono nowrap-cell" style="font-weight:800; color:var(--color-primary);">${Number(Number(p.quantity || 0).toFixed(2))} ${esc(p.unit)}</td>
      <td class="text-right font-mono nowrap-cell">${formatTaka(p.unitBuyPrice)}</td>
      <td class="text-right font-mono nowrap-cell" style="font-weight:800;">${formatTaka(p.totalBuyPrice)}</td>
      <td style="font-size:0.86rem; color:var(--color-text-muted);">${p.supplierName ? `<strong>${esc(p.supplierName)}</strong>` : ''}${p.note ? `<div style="font-size:0.8rem;">${esc(p.note)}</div>` : (!p.supplierName ? '—' : '')}</td>
      ${canEdit ? `<td class="text-right"><button type="button" class="btn btn-outline btn-sm" style="color:var(--color-danger);" onclick="deletePurchaseEntry('${esc(p.id)}')" title="${isBn ? 'মুছে ফেলুন' : 'Delete'}">🗑️</button></td>` : ''}
    </tr>`).join('')}</tbody></table>`;
}

function renderPurchases(container) {
  const isBn = state.lang === 'bn';
  const canEdit = isSupervisorUser();
  const weeklyList = (state.purchases || []).filter((p) => isDateWithinLastDays(p.purchaseDate, 7));
  const monthlyList = (state.purchases || []).filter((p) => String(p.purchaseDate || '').slice(0, 7) === state.purchaseMonth);
  const ws = summarizePurchases(weeklyList);
  const ms = summarizePurchases(monthlyList);
  const filtered = getFilteredPurchases();
  const previewQty = Math.max(0, toSafeNumber(state.purchaseFormQty, 0));
  const previewPrice = Math.max(0, toSafeNumber(state.purchaseFormUnitPrice, 0));
  const previewTotal = previewQty * previewPrice;

  const missingBanner = state.purchasesTableMissing ? `
    <div class="sync-banner" style="flex-direction:column; align-items:stretch;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
        <div>
          <strong>⚠️ ${isBn ? 'Supabase-এ purchases টেবিলটি এখনও তৈরি হয়নি' : 'Supabase purchases table missing'}</strong>
          <div style="font-size:0.84rem; color:var(--color-text-muted); margin-top:2px;">${isBn ? 'আপাতত ক্রয় খতিয়ানের তথ্য এই ব্রাউজারে (localStorage) সংরক্ষিত হচ্ছে। স্থায়ী ক্লাউড সিঙ্কের জন্য SQL Editor-এ নিচের স্ক্রিপ্টটি রান করুন।' : 'Entries are saved locally until public.purchases is created in Supabase.'}</div>
        </div>
        <button type="button" class="btn btn-primary btn-sm" onclick="copyPurchasesSetupSql()">📋 ${isBn ? 'SQL কপি করুন' : 'Copy SQL'}</button>
      </div>
    </div>` : '';

  const formHtml = canEdit ? `
    <div class="panel" style="margin-bottom:22px;">
      <div class="panel-header panel-header-indigo" style="color:#fff;">
        <span class="panel-title">🧾 ${isBn ? 'নতুন ক্রয় এন্ট্রি যুক্ত করুন' : 'Add New Purchase Entry'}</span>
        <span style="font-size:0.85rem; opacity:0.9;">${isBn ? 'মোট ক্রয়মূল্য স্বয়ংক্রিয়ভাবে হিসাব হবে' : 'Total auto-calculated'}</span>
      </div>
      <form class="panel-body" onsubmit="handlePurchaseSubmit(event)">
        <div class="grid-3 form-group">
          <div>
            <label class="form-label">${isBn ? 'তালিকা থেকে পণ্য বাছাই (ঐচ্ছিক)' : 'Pick from Catalog (optional)'}</label>
            <select class="form-control" onchange="handlePurchaseCatalogSelect(this.value)">
              <option value="">${isBn ? '— কাস্টম / নতুন পণ্য —' : '— Custom Product —'}</option>
              ${state.products.map((p) => `<option value="${esc(p.id)}" ${String(state.purchaseFormProductId) === String(p.id) ? 'selected' : ''}>${esc(cleanProductTitle(p.name))} (${esc(p.unit)})</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="form-label">${isBn ? 'পণ্যের নাম / আইটেম *' : 'Product Name *'}</label>
            <input type="text" class="form-control" required placeholder="${isBn ? 'যেমন: ক্যারেট - ১নং, রিম কাগজ' : 'e.g. Crate - #1'}" value="${esc(state.purchaseFormName)}" oninput="state.purchaseFormName=this.value" />
          </div>
          <div>
            <label class="form-label">${isBn ? 'ক্রয়ের তারিখ *' : 'Purchase Date *'}</label>
            <input type="date" class="form-control font-mono" required value="${esc(state.purchaseFormDate)}" onchange="state.purchaseFormDate=this.value" />
          </div>
        </div>
        <div class="grid-3 form-group">
          <div>
            <label class="form-label">${isBn ? 'একক (Unit) *' : 'Unit *'}</label>
            <select class="form-control" onchange="state.purchaseFormUnit=this.value">
              ${PURCHASE_UNITS.map((u) => `<option value="${esc(u)}" ${state.purchaseFormUnit === u ? 'selected' : ''}>${esc(u)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="form-label">${isBn ? 'পরিমাণ *' : 'Quantity *'}</label>
            <input type="number" step="any" min="0.01" class="form-control font-mono" required placeholder="0" value="${esc(state.purchaseFormQty)}" oninput="state.purchaseFormQty=this.value; updatePurchaseTotalPreview();" />
          </div>
          <div>
            <label class="form-label">${isBn ? 'একক ক্রয়দর (৳) *' : 'Unit Buy Price (৳) *'}</label>
            <input type="number" step="any" min="0" class="form-control font-mono" required placeholder="0" value="${esc(state.purchaseFormUnitPrice)}" oninput="state.purchaseFormUnitPrice=this.value; updatePurchaseTotalPreview();" />
          </div>
        </div>
        <div class="grid-3 form-group">
          <div>
            <label class="form-label">${isBn ? 'সরবরাহকারী / মহাজন (ঐচ্ছিক)' : 'Supplier (optional)'}</label>
            <input type="text" class="form-control" placeholder="${isBn ? 'যেমন: করিম এন্টারপ্রাইজ' : 'Supplier name'}" value="${esc(state.purchaseFormSupplier)}" oninput="state.purchaseFormSupplier=this.value" />
          </div>
          <div>
            <label class="form-label">${isBn ? 'মন্তব্য / নোট (ঐচ্ছিক)' : 'Note (optional)'}</label>
            <input type="text" class="form-control" placeholder="${isBn ? 'চালান বা অতিরিক্ত তথ্য' : 'Invoice/note'}" value="${esc(state.purchaseFormNote)}" oninput="state.purchaseFormNote=this.value" />
          </div>
          <div>
            <label class="form-label">${isBn ? 'মোট ক্রয়মূল্য (স্বয়ংক্রিয়)' : 'Total Buy Price (Auto)'}</label>
            <div id="purchase-total-preview" class="form-control font-mono" style="background:var(--color-primary-light); border-color:var(--color-primary-border); color:var(--color-primary); font-weight:800; font-size:1.1rem;">${formatTaka(previewTotal)}</div>
          </div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <label style="display:inline-flex; align-items:center; gap:8px; cursor:pointer; font-size:0.9rem; color:var(--color-text-muted);">
            <input type="checkbox" ${state.purchaseFormAddToStock ? 'checked' : ''} ${state.purchaseFormProductId ? '' : 'disabled'} onchange="state.purchaseFormAddToStock=this.checked" />
            <span>${isBn ? 'এই পরিমাণটি পণ্যের মূল স্টকেও যোগ করুন (তালিকা থেকে পণ্য বাছলে সক্রিয় হবে)' : 'Also add this quantity to product stock'}</span>
          </label>
          <button type="submit" class="btn btn-primary" ${state.isSavingPurchase ? 'disabled' : ''}>${state.isSavingPurchase ? (isBn ? '⏳ সংরক্ষণ হচ্ছে...' : 'Saving...') : (isBn ? '✓ ক্রয় সংরক্ষণ করুন' : '✓ Save Purchase')}</button>
        </div>
      </form>
    </div>` : `
    <div class="sync-banner" style="background:var(--color-info-bg); border-color:rgba(37,99,235,0.28);">
      <span>🔒 ${isBn ? 'রিড-অনলি মোড: নতুন ক্রয় এন্ট্রি যোগ বা মুছে ফেলতে সুপারভাইজার লগইন করুন।' : 'Read-Only Mode: Sign in as supervisor to add or delete purchases.'}</span>
      <button type="button" class="btn btn-primary btn-sm" onclick="openSupervisorLoginModal()">${isBn ? 'লগইন করুন' : 'Sign In'}</button>
    </div>`;

  const renderSummaryTable = (s, titleText, emptyText) => `
    <div class="panel">
      <div class="panel-header">
        <span class="panel-title">${titleText}</span>
        <span class="font-mono" style="font-weight:800; color:var(--color-primary);">${formatTaka(s.totalSpent)}</span>
      </div>
      <div class="panel-body">
        ${s.unitBreakdown.length > 0 ? `<div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px;">${s.unitBreakdown.map((u) => `<span class="status-pill status-in-stock font-mono">${Number(u.qty.toFixed(2))} ${esc(u.unit)}</span>`).join('')}</div>` : ''}
        ${s.productBreakdown.length === 0 ? `<p style="color:var(--color-text-muted);">${emptyText}</p>` : `<div class="table-responsive"><table class="data-table"><thead><tr><th>${isBn ? 'পণ্য' : 'Product'}</th><th class="text-right">${isBn ? 'মোট পরিমাণ' : 'Qty'}</th><th class="text-right">${isBn ? 'মোট খরচ' : 'Spent'}</th></tr></thead><tbody>${s.productBreakdown.map((it) => `<tr><td><strong>${esc(it.name)}</strong></td><td class="text-right font-mono" style="font-weight:800; color:var(--color-primary);">${Number(it.qty.toFixed(2))} ${esc(it.unit)}</td><td class="text-right font-mono" style="font-weight:800;">${formatTaka(it.totalSpent)}</td></tr>`).join('')}</tbody></table></div>`}
      </div>
    </div>`;

  container.innerHTML = `
    ${renderSyncNoticeBanner()}
    ${missingBanner}
    <div class="kpi-grid">
      <div class="kpi-card kpi-amber"><div class="kpi-header"><span>${isBn ? 'এই সপ্তাহে (গত ৭ দিন)' : 'This Week (7d)'}</span></div><div class="kpi-value tabular-nums">${formatTaka(ws.totalSpent)}</div><div class="kpi-subtext">${ws.count} ${isBn ? 'টি ক্রয় এন্ট্রি' : 'entries'}</div></div>
      <div class="kpi-card kpi-indigo"><div class="kpi-header"><span>${isBn ? 'এই মাসে (' + state.purchaseMonth + ')' : 'This Month'}</span></div><div class="kpi-value tabular-nums" style="color:#6366f1;">${formatTaka(ms.totalSpent)}</div><div class="kpi-subtext">${ms.count} ${isBn ? 'টি ক্রয় এন্ট্রি' : 'entries'}</div></div>
      <div class="kpi-card kpi-teal"><div class="kpi-header"><span>${isBn ? 'মোট সংরক্ষিত ক্রয় এন্ট্রি' : 'Total Entries'}</span></div><div class="kpi-value tabular-nums">${state.purchases.length}</div><div class="kpi-subtext">${state.purchasesTableMissing ? (isBn ? 'লোকাল স্টোরেজ মোড' : 'Local storage') : (isBn ? 'Supabase সিঙ্কড' : 'Supabase synced')}</div></div>
    </div>

    ${formHtml}

    <div class="grid-2" style="margin-bottom:22px;">
      ${renderSummaryTable(ws, isBn ? '📅 এই সপ্তাহে (গত ৭ দিন) পণ্যভিত্তিক ক্রয়' : '📅 Weekly Product Summary', isBn ? 'গত ৭ দিনে কোনো পণ্য ক্রয়ের হিসাব নেই।' : 'No purchases in last 7 days.')}
      ${renderSummaryTable(ms, isBn ? `🗓️ এই মাসে (${esc(state.purchaseMonth)}) পণ্যভিত্তিক ক্রয়` : `🗓️ Monthly Summary (${esc(state.purchaseMonth)})`, isBn ? 'এই মাসে কোনো পণ্য ক্রয়ের হিসাব নেই।' : 'No purchases this month.')}
    </div>

    <div class="panel">
      <div class="panel-header" style="flex-wrap:wrap; gap:10px;">
        <span class="panel-title">📋 ${isBn ? 'ক্রয় খতিয়ান ও ইতিহাস' : 'Purchase History'} (${filtered.length})</span>
        <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
          <button type="button" class="chip ${state.purchasePeriodFilter === 'week' ? 'active' : ''}" onclick="state.purchasePeriodFilter='week'; render()">${isBn ? 'এই সপ্তাহে' : '7 Days'}</button>
          <button type="button" class="chip ${state.purchasePeriodFilter === 'month' ? 'active' : ''}" onclick="state.purchasePeriodFilter='month'; render()">${isBn ? 'এই মাসে' : 'Month'}</button>
          <button type="button" class="chip ${state.purchasePeriodFilter === 'all' ? 'active' : ''}" onclick="state.purchasePeriodFilter='all'; render()">${isBn ? 'সব সময়' : 'All'}</button>
          <input type="month" class="form-control font-mono" style="width:auto;" value="${esc(state.purchaseMonth)}" onchange="state.purchaseMonth=this.value; render()" />
          <input type="search" class="form-control" style="width:190px;" placeholder="${isBn ? 'পণ্য বা মহাজন খুঁজুন...' : 'Search...'}" value="${esc(state.purchaseSearchTerm)}" oninput="state.purchaseSearchTerm=this.value; renderPurchasesTableOnly();" />
          <button type="button" class="btn btn-outline btn-sm" onclick="exportPurchasesCSV()">⬇️ CSV</button>
        </div>
      </div>
      <div id="purchases-table-container" class="table-responsive">
        ${renderPurchasesRowsHtml(filtered, isBn)}
      </div>
    </div>
  `;
}

window.updatePurchaseTotalPreview = function() {
  const el = document.getElementById('purchase-total-preview');
  if (!el) return;
  const total = Math.max(0, toSafeNumber(state.purchaseFormQty, 0)) * Math.max(0, toSafeNumber(state.purchaseFormUnitPrice, 0));
  el.textContent = formatTaka(total);
};

window.renderPurchasesTableOnly = function() {
  const el = document.getElementById('purchases-table-container');
  if (!el) return;
  el.innerHTML = renderPurchasesRowsHtml(getFilteredPurchases(), state.lang === 'bn');
};

window.handlePurchaseCatalogSelect = function(prodId) {
  state.purchaseFormProductId = prodId || '';
  if (!prodId) {
    state.purchaseFormAddToStock = false;
    render();
    return;
  }
  const prod = state.products.find((p) => String(p.id) === String(prodId));
  if (prod) {
    state.purchaseFormName = cleanProductTitle(prod.name);
    state.purchaseFormCategory = prod.category || 'অন্যান্য';
    state.purchaseFormUnit = PURCHASE_UNITS.includes(prod.unit) ? prod.unit : 'পিস';
    if (Number(prod.buy_price) > 0) state.purchaseFormUnitPrice = String(prod.buy_price);
  }
  render();
};

window.handlePurchaseSubmit = async function(ev) {
  if (ev) ev.preventDefault();
  if (!(await requireSupervisorAccess())) return;
  if (state.isSavingPurchase) return;

  const qty = Math.max(0, toSafeNumber(state.purchaseFormQty, 0));
  const unitPrice = Math.max(0, toSafeNumber(state.purchaseFormUnitPrice, 0));
  const name = String(state.purchaseFormName || '').trim();
  if (!name || qty <= 0) {
    showToast(state.lang === 'bn' ? 'সঠিক পণ্যের নাম এবং পরিমাণ দিন।' : 'Enter a valid product name and quantity.', 'error');
    return;
  }

  state.isSavingPurchase = true;
  render();

  const payload = {
    productId: state.purchaseFormProductId ? toSafeIntId(state.purchaseFormProductId, 0) : null,
    productName: name,
    category: state.purchaseFormCategory || 'অন্যান্য',
    purchaseDate: state.purchaseFormDate || getLocalDateKey(),
    unit: state.purchaseFormUnit || 'পিস',
    quantity: qty,
    unitBuyPrice: unitPrice,
    totalBuyPrice: Number((qty * unitPrice).toFixed(2)),
    supplierName: state.purchaseFormSupplier || '',
    note: state.purchaseFormNote || '',
  };

  let savedPurchase = null;
  if (supabaseClient) {
    const res = await insertPurchaseToDb(payload);
    if (res.ok && res.purchase) {
      savedPurchase = res.purchase;
      state.purchasesTableMissing = false;
      state.purchasesSyncError = '';
      showToast(state.lang === 'bn' ? 'ক্রয় হিসাব Supabase-এ সংরক্ষিত হয়েছে!' : 'Purchase saved to Supabase!', 'success');
    } else if (res.missingTable) {
      state.purchasesTableMissing = true;
      state.purchasesSyncError = res.error || '';
      savedPurchase = normalizePurchase(Object.assign({ id: `local_pur_${Date.now()}`, created_at: new Date().toISOString() }, payload));
      showToast(state.lang === 'bn' ? 'লোকালি সেভ হয়েছে (SQL রান করলে ক্লাউডে সিঙ্ক হবে)।' : 'Saved locally (run SQL to sync).', 'info');
    } else {
      state.isSavingPurchase = false;
      showToast(res.error || 'ক্রয় সেভ করতে সমস্যা হয়েছে।', 'error');
      render();
      return;
    }
  } else {
    savedPurchase = normalizePurchase(Object.assign({ id: `local_pur_${Date.now()}`, created_at: new Date().toISOString() }, payload));
    showToast(state.lang === 'bn' ? 'ক্রয় লোকাল স্টোরেজে সংরক্ষিত হয়েছে।' : 'Purchase saved locally.', 'info');
  }

  state.purchases = dedupePurchasesById([savedPurchase, ...(state.purchases || [])]);
  saveJsonStorage(STORAGE_KEYS.PURCHASES, state.purchases);

  if (state.purchaseFormAddToStock && payload.productId) {
    const prod = state.products.find((p) => Number(p.id) === Number(payload.productId));
    if (prod) {
      const nextStock = Number((Number(prod.stock || 0) + qty).toFixed(2));
      prod.stock = nextStock;
      await updateProductStockInDb(prod.id, nextStock);
      showToast(state.lang === 'bn' ? `${cleanProductTitle(prod.name)} এর স্টক +${qty} ${payload.unit} বাড়ানো হয়েছে।` : 'Stock updated.', 'success');
    }
  }

  state.purchaseFormProductId = '';
  state.purchaseFormName = '';
  state.purchaseFormQty = '';
  state.purchaseFormUnitPrice = '';
  state.purchaseFormSupplier = '';
  state.purchaseFormNote = '';
  state.purchaseFormAddToStock = false;
  state.isSavingPurchase = false;
  render();
};

window.deletePurchaseEntry = async function(id) {
  if (!(await requireSupervisorAccess())) return;
  if (!window.confirm(state.lang === 'bn' ? 'আপনি কি নিশ্চিত যে এই ক্রয় এন্ট্রিটি মুছে ফেলবেন?' : 'Delete this purchase entry?')) return;
  const target = (state.purchases || []).find((p) => p.id === String(id));
  if (!target) return;
  if (!String(id).startsWith('local_pur_') && supabaseClient) {
    const res = await deletePurchaseFromDb(id);
    if (!res.ok && !res.missingTable) {
      showToast(res.error || 'মুছতে সমস্যা হয়েছে।', 'error');
      return;
    }
  }
  state.purchases = (state.purchases || []).filter((p) => p.id !== String(id));
  saveJsonStorage(STORAGE_KEYS.PURCHASES, state.purchases);
  showToast(state.lang === 'bn' ? 'ক্রয় এন্ট্রি মুছে ফেলা হয়েছে।' : 'Purchase deleted.', 'info');
  render();
};

window.copyPurchasesSetupSql = function() {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(PURCHASES_TABLE_SETUP_SQL).then(() => {
      showToast(state.lang === 'bn' ? 'purchases টেবিলের SQL কপি হয়েছে!' : 'Purchases SQL copied!', 'success');
    }).catch(() => {
      showToast('SQL কপি করা যায়নি।', 'error');
    });
  }
};

window.exportPurchasesCSV = function() {
  const rows = getFilteredPurchases();
  const header = ['Date', 'Product', 'Category', 'Quantity', 'Unit', 'UnitBuyPrice', 'TotalBuyPrice', 'Supplier', 'Note'];
  const csvLines = [header.join(',')];
  rows.forEach((p) => {
    const vals = [p.purchaseDate, p.productName, p.category, p.quantity, p.unit, p.unitBuyPrice, p.totalBuyPrice, p.supplierName, p.note]
      .map((v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`);
    csvLines.push(vals.join(','));
  });
  const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `purchases_${getLocalDateKey()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(link.href);
};

// ----------------- 5. ANALYTICS VIEW -----------------
function summarizeSales(salesList) {
  let totalRevenue = 0, totalCost = 0, totalProfit = 0, totalPaid = 0, totalDue = 0;
  const itemMap = {};
  const customerSet = new Set();
  const unitMap = {};
  salesList.forEach((s) => {
    totalRevenue += Number(s.netPayable || 0);
    totalCost += Number(s.totalCost || 0);
    totalProfit += Number(s.profit || 0);
    totalPaid += Number(s.paidAmount || 0);
    totalDue += Number(s.dueAmount || 0);
    const cname = String(s.customerName || '').trim();
    if (cname) customerSet.add(cname.toLowerCase());
    (s.items || []).forEach((it) => {
      const title = cleanProductTitle(it.productName);
      const unit = String(it.unit || 'পিস');
      const qty = Number(it.quantity || 0);
      const amount = Number(it.totalAmount || 0);
      const cost = Number(it.buyPrice || 0) * qty;
      const profit = it.profit != null ? Number(it.profit) : (amount - cost);
      const key = `${title}__${unit}`;
      if (!itemMap[key]) itemMap[key] = { name: title, unit, qty: 0, amount: 0, profit: 0 };
      itemMap[key].qty += qty;
      itemMap[key].amount += amount;
      itemMap[key].profit += profit;
      unitMap[unit] = (unitMap[unit] || 0) + qty;
    });
  });
  return {
    count: salesList.length,
    uniqueCustomersCount: customerSet.size,
    totalRevenue,
    totalCost,
    totalProfit,
    totalPaid,
    totalDue,
    profitMargin: totalRevenue > 0 ? ((totalProfit / totalRevenue) * 100).toFixed(1) : '0',
    itemBreakdown: Object.values(itemMap).sort((a, b) => b.amount - a.amount),
    unitBreakdown: Object.keys(unitMap).map((unit) => ({ unit, qty: unitMap[unit] })),
  };
}

function renderAnalytics(container) {
  const isBn = state.lang === 'bn';
  const mode = state.analyticsMode || 'daily';
  const namesSet = new Set([...state.customers.map((c) => c.name), ...state.sales.map((s) => s.customerName).filter(Boolean)]);
  const customerNames = Array.from(namesSet);
  let bodyHtml = '';

  const renderProductBreakdownTable = (summary, emptyMsg) => {
    if (summary.itemBreakdown.length === 0) {
      return `<p style="color:var(--color-text-muted); margin-bottom:14px;">${emptyMsg}</p>`;
    }
    const unitBadges = summary.unitBreakdown && summary.unitBreakdown.length > 0
      ? `<div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;">${summary.unitBreakdown.map((u) => `<span class="status-pill status-in-stock font-mono">${Number(u.qty.toFixed(2))} ${esc(u.unit)}</span>`).join('')}</div>`
      : '';
    return `${unitBadges}<div class="table-responsive" style="margin-bottom:18px;"><table class="data-table"><thead><tr><th>${isBn ? 'পণ্য' : 'Product'}</th><th class="text-right">${isBn ? 'মোট পরিমাণ' : 'Total Qty'}</th><th class="text-right">${isBn ? 'মোট বিক্রি' : 'Total Sales'}</th><th class="text-right"><span class="profit-th-inline"><span>${isBn ? 'লাভ' : 'Profit'}</span>${renderProfitEyeBtn('sm')}</span></th></tr></thead><tbody>${summary.itemBreakdown.map((it) => `<tr><td><div class="product-name-flex">${renderProductThumbHtml(null, 'thumb-xs', it.name)}<strong>${esc(it.name)}</strong></div></td><td class="text-right font-mono" style="font-weight:800; color:var(--color-primary)">${Number(it.qty.toFixed(2))} ${esc(it.unit)}</td><td class="text-right font-mono" style="font-weight:800">${formatTaka(it.amount)}</td><td class="text-right font-mono" style="font-weight:800; color:#6366f1;">${formatProfitValue(it.profit)}</td></tr>`).join('')}</tbody></table></div>`;
  };

  if (mode === 'daily') {
    const dailySales = sortSalesByDate(
      state.sales.filter((s) => extractSaleDateKey(s.date) === state.analyticsDailyDate),
      'desc'
    );
    const ds = summarizeSales(dailySales);
    bodyHtml = `
      <div class="panel">
        <div class="panel-header" style="flex-wrap:wrap; gap:10px;">
          <span class="panel-title">📅 ${isBn ? 'দৈনিক বিক্রয় ও লাভের হিসাব' : 'Daily Breakdown'}</span>
          <div style="display:flex; gap:8px; align-items:center;">
            <input type="date" class="form-control font-mono" style="width:auto;" value="${state.analyticsDailyDate}" onchange="state.analyticsDailyDate=this.value; render()" />
            <button type="button" class="btn btn-outline btn-sm" onclick="state.analyticsDailyDate='${getLocalDateKey()}'; render()">${isBn ? 'আজকে' : 'Today'}</button>
          </div>
        </div>
        <div class="panel-body">
          <div class="kpi-grid" style="margin-bottom:18px;">
            <div class="kpi-card kpi-violet"><div class="kpi-header"><span>${isBn ? 'মোট লেনদেন' : 'Transactions'}</span></div><div class="kpi-value tabular-nums">${ds.count}</div></div>
            <div class="kpi-card kpi-emerald"><div class="kpi-header"><span>${isBn ? 'মোট বিক্রি' : 'Revenue'}</span></div><div class="kpi-value tabular-nums" style="color:var(--color-primary)">${formatTaka(ds.totalRevenue)}</div></div>
            <div class="kpi-card kpi-indigo"><div class="kpi-header"><span>${isBn ? 'নীট লাভ' : 'Profit'}</span>${renderProfitEyeBtn()}</div><div class="kpi-value tabular-nums" style="color:#6366f1">${formatProfitValue(ds.totalProfit)}</div><div class="kpi-subtext">${formatProfitMargin(ds.profitMargin)} ${isBn ? 'মার্জিন' : 'margin'}</div></div>
            <div class="kpi-card kpi-amber"><div class="kpi-header"><span>${isBn ? 'বাকি পাওনা' : 'Due'}</span></div><div class="kpi-value tabular-nums">${formatTaka(ds.totalDue)}</div></div>
          </div>
          <div class="grid-2">
            <div>
              <h4 style="margin-bottom:10px; font-weight:800;">${isBn ? 'পণ্য অনুযায়ী বিক্রয়' : 'Items Sold'}</h4>
              ${ds.itemBreakdown.length === 0 ? `<p style="color:var(--color-text-muted)">${isBn ? 'এই দিনে কোনো পণ্য বিক্রি হয়নি' : 'No items sold'}</p>` : `<table class="data-table"><thead><tr><th>${isBn ? 'পণ্য' : 'Product'}</th><th class="text-right">${isBn ? 'পরিমাণ' : 'Qty'}</th><th class="text-right">${isBn ? 'টাকা' : 'Total'}</th></tr></thead><tbody>${ds.itemBreakdown.map((it) => `<tr><td><div class="product-name-flex">${renderProductThumbHtml(null, 'thumb-xs', it.name)}<strong>${esc(it.name)}</strong></div></td><td class="text-right font-mono">${Number(it.qty.toFixed(2))} ${esc(it.unit)}</td><td class="text-right font-mono" style="font-weight:800">${formatTaka(it.amount)}</td></tr>`).join('')}</tbody></table>`}
            </div>
            <div>
              <h4 style="margin-bottom:10px; font-weight:800;">${isBn ? 'গ্রাহক ও বিক্রয় তালিকা' : 'Sales List'}</h4>
              ${dailySales.length === 0 ? `<p style="color:var(--color-text-muted)">${isBn ? 'কোনো বিক্রয় নেই' : 'No sales'}</p>` : dailySales.map((s) => `<div style="padding:12px; margin-bottom:8px; border:1px solid var(--color-border); border-radius:12px; display:flex; justify-content:space-between; align-items:flex-start; gap:10px;"><div style="display:flex; align-items:flex-start; gap:10px; min-width:0; flex:1;">${renderAvatarSvg(null, 36, s.customerName, s.Image)}<div style="min-width:0; flex:1;"><div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-bottom:6px;"><strong>${esc(s.customerName)}</strong>${renderSaleDateMetaHtml(s.date)}</div>${renderSaleProductChipsHtml(s.items)}</div></div><div class="text-right" style="flex-shrink:0;"><div class="font-mono" style="font-weight:800; margin-bottom:6px;">${formatTaka(s.netPayable)}</div><button type="button" class="btn btn-outline btn-sm" onclick="showInvoiceModal('${esc(s.id)}')">👁️ ${isBn ? 'রসিদ' : 'Receipt'}</button></div></div>`).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  } else if (mode === 'period') {
    const selectedCust = state.analyticsPeriodCustomer || ALL_CUSTOMERS_VALUE;
    const isAll = selectedCust === ALL_CUSTOMERS_VALUE;
    const matchCustomer = (s) => isAll || String(s.customerName || '').trim() === selectedCust;

    const weeklySales = state.sales.filter((s) => matchCustomer(s) && isDateWithinLastDays(extractSaleDateKey(s.date), 7));
    const ws = summarizeSales(weeklySales);
    const monthlySales = state.sales.filter((s) => matchCustomer(s) && extractSaleDateKey(s.date).slice(0, 7) === state.analyticsMonth);
    const ms = summarizeSales(monthlySales);
    const dayMap = {};
    monthlySales.forEach((s) => { const dk = extractSaleDateKey(s.date); if (!dayMap[dk]) dayMap[dk] = []; dayMap[dk].push(s); });
    const monthDays = Object.keys(dayMap).sort().reverse().map((dk) => ({ dateKey: dk, summary: summarizeSales(dayMap[dk]) }));

    const filterLabel = isAll ? (isBn ? 'সকল গ্রাহক (সম্মিলিত)' : 'All Customers (Combined)') : esc(selectedCust);

    bodyHtml = `
      <div class="panel" style="margin-bottom:20px;">
        <div class="panel-body" style="padding:14px 20px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px;">
          <div style="font-weight:800;">👥 ${isBn ? 'গ্রাহক ফিল্টার:' : 'Customer Filter:'} <span style="color:var(--color-primary);">${filterLabel}</span></div>
          <select class="form-control" style="width:auto; min-width:220px; font-weight:800;" onchange="state.analyticsPeriodCustomer=this.value; render()">
            <option value="${ALL_CUSTOMERS_VALUE}" ${isAll ? 'selected' : ''}>👥 ${isBn ? 'সকল গ্রাহক (All Customers)' : 'All Customers'}</option>
            ${customerNames.map((cn) => `<option value="${esc(cn)}" ${cn === selectedCust ? 'selected' : ''}>${esc(cn)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="panel" style="margin-bottom:20px;">
        <div class="panel-header panel-header-indigo" style="color:#fff; flex-wrap:wrap; gap:8px;">
          <span class="panel-title">📈 ${isBn ? 'গত ৭ দিনের সারসংক্ষেপ' : 'Weekly (7 Days)'} — ${filterLabel}</span>
          <span style="font-weight:800;">${isAll ? `${ws.uniqueCustomersCount} ${isBn ? 'জন গ্রাহক · ' : 'customers · '}` : ''}${ws.count} ${isBn ? 'টি বিক্রি' : 'sales'}</span>
        </div>
        <div class="panel-body">
          <div class="kpi-grid" style="margin-bottom:18px;">
            <div class="kpi-card kpi-emerald"><div class="kpi-header"><span>${isBn ? '৭ দিনের বিক্রি' : '7-Day Sales'}</span></div><div class="kpi-value tabular-nums" style="color:var(--color-primary)">${formatTaka(ws.totalRevenue)}</div></div>
            <div class="kpi-card kpi-sky"><div class="kpi-header"><span>${isBn ? 'ক্রয় খরচ' : 'Cost'}</span></div><div class="kpi-value tabular-nums">${formatTaka(ws.totalCost)}</div></div>
            <div class="kpi-card kpi-indigo"><div class="kpi-header"><span>${isBn ? 'সাপ্তাহিক লাভ' : 'Weekly Profit'}</span>${renderProfitEyeBtn()}</div><div class="kpi-value tabular-nums" style="color:#6366f1">${formatProfitValue(ws.totalProfit)}</div></div>
            <div class="kpi-card kpi-amber"><div class="kpi-header"><span>${isBn ? '৭ দিনের বাকি' : 'Due'}</span></div><div class="kpi-value tabular-nums">${formatTaka(ws.totalDue)}</div></div>
          </div>
          <h4 style="margin-bottom:10px; font-weight:800;">📦 ${isBn ? 'সাপ্তাহিক পণ্যভিত্তিক সম্মিলিত বিক্রি' : 'Weekly Product Breakdown'} (${filterLabel})</h4>
          ${renderProductBreakdownTable(ws, isBn ? 'গত ৭ দিনে কোনো পণ্য বিক্রি হয়নি।' : 'No items sold in the last 7 days.')}
        </div>
      </div>

      <div class="panel">
        <div class="panel-header" style="flex-wrap:wrap; gap:10px;">
          <span class="panel-title">🗓️ ${isBn ? 'মাসিক হিসাব' : 'Monthly Summary'} — ${filterLabel}</span>
          <input type="month" class="form-control font-mono" style="width:auto;" value="${state.analyticsMonth}" onchange="state.analyticsMonth=this.value; render()" />
        </div>
        <div class="panel-body">
          <div class="kpi-grid">
            <div class="kpi-card kpi-emerald"><div class="kpi-header"><span>${isBn ? 'মাসিক বিক্রি' : 'Monthly Revenue'}</span></div><div class="kpi-value tabular-nums" style="color:var(--color-primary)">${formatTaka(ms.totalRevenue)}</div>${isAll ? `<div class="kpi-subtext">${ms.uniqueCustomersCount} ${isBn ? 'জন গ্রাহক' : 'customers'}</div>` : ''}</div>
            <div class="kpi-card kpi-indigo"><div class="kpi-header"><span>${isBn ? 'মাসিক লাভ' : 'Monthly Profit'}</span>${renderProfitEyeBtn()}</div><div class="kpi-value tabular-nums" style="color:#6366f1">${formatProfitValue(ms.totalProfit)}</div></div>
            <div class="kpi-card kpi-amber"><div class="kpi-header"><span>${isBn ? 'মাসিক বাকি' : 'Monthly Due'}</span></div><div class="kpi-value tabular-nums">${formatTaka(ms.totalDue)}</div></div>
          </div>
          <h4 style="margin-bottom:10px; font-weight:800;">📦 ${isBn ? 'মাসিক পণ্যভিত্তিক সম্মিলিত বিক্রি' : 'Monthly Product Breakdown'} (${filterLabel})</h4>
          ${renderProductBreakdownTable(ms, isBn ? 'এই মাসে কোনো পণ্য বিক্রি হয়নি।' : 'No items sold this month.')}
          <h4 style="margin-bottom:10px; font-weight:800;">📅 ${isBn ? 'তারিখ অনুযায়ী বিক্রয় তালিকা' : 'Daily Breakdown'}</h4>
          ${monthDays.length === 0 ? `<p style="color:var(--color-text-muted)">${isBn ? 'এই মাসে কোনো বিক্রয়ের তথ্য নেই' : 'No sales this month'}</p>` : `<div class="table-responsive"><table class="data-table"><thead><tr><th>${isBn ? 'তারিখ' : 'Date'}</th><th class="text-center">${isBn ? 'সংখ্যা' : 'Count'}</th><th class="text-right">${isBn ? 'বিক্রি' : 'Revenue'}</th><th class="text-right"><span class="profit-th-inline"><span>${isBn ? 'লাভ' : 'Profit'}</span>${renderProfitEyeBtn('sm')}</span></th><th class="text-right">${isBn ? 'বাকি' : 'Due'}</th></tr></thead><tbody>${monthDays.map((r) => `<tr><td class="font-mono nowrap-cell" style="font-weight:800">${r.dateKey}</td><td class="text-center font-mono nowrap-cell">${r.summary.count}</td><td class="text-right font-mono nowrap-cell tabular-nums" style="font-weight:800">${formatTaka(r.summary.totalRevenue)}</td><td class="text-right font-mono nowrap-cell tabular-nums" style="font-weight:800; color:var(--color-primary)">${formatProfitValue(r.summary.totalProfit)}</td><td class="text-right font-mono nowrap-cell tabular-nums">${formatTaka(r.summary.totalDue)}</td></tr>`).join('')}</tbody></table></div>`}
        </div>
      </div>
    `;
  } else {
    if (!state.analyticsCustomerName) state.analyticsCustomerName = ALL_CUSTOMERS_VALUE;
    const isAll = state.analyticsCustomerName === ALL_CUSTOMERS_VALUE;
    const displayLabel = isAll ? (isBn ? 'সকল গ্রাহক (সম্মিলিত)' : 'All Customers') : state.analyticsCustomerName;
    const custSales = sortSalesByDate(
      state.sales.filter((s) => {
        if (!isAll && s.customerName !== state.analyticsCustomerName) return false;
        const dk = extractSaleDateKey(s.date);
        if (state.analyticsCustRange === 'specific') return dk === state.analyticsCustDate;
        if (state.analyticsCustRange === '7d') return isDateWithinLastDays(dk, 7);
        if (state.analyticsCustRange === '30d') return isDateWithinLastDays(dk, 30);
        return true;
      }),
      'desc'
    );
    const cs = summarizeSales(custSales);

    bodyHtml = `
      <div class="panel">
        <div class="panel-header" style="flex-wrap:wrap; gap:10px;">
          <div style="display:flex; align-items:center; gap:10px;">
            ${isAll ? `<div style="width:36px; height:36px; border-radius:9999px; background:linear-gradient(135deg,#059669,#0891b2); color:#fff; display:flex; align-items:center; justify-content:center; font-size:1.1rem;">👥</div>` : renderAvatarSvg(null, 36, state.analyticsCustomerName)}
            <span class="panel-title">${esc(displayLabel)} — ${isBn ? 'খতিয়ান ও রিপোর্ট' : 'Report'}</span>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
            <select class="form-control" style="width:auto; font-weight:800;" onchange="state.analyticsCustomerName=this.value; render()">
              <option value="${ALL_CUSTOMERS_VALUE}" ${isAll ? 'selected' : ''}>👥 ${isBn ? 'সকল গ্রাহক (All Customers)' : 'All Customers'}</option>
              ${customerNames.map((cn) => `<option value="${esc(cn)}" ${cn === state.analyticsCustomerName ? 'selected' : ''}>${esc(cn)}</option>`).join('')}
            </select>
            <button type="button" class="chip ${state.analyticsCustRange === 'specific' ? 'active' : ''}" onclick="state.analyticsCustRange='specific'; render()">${isBn ? 'নির্দিষ্ট দিন' : 'Day'}</button>
            ${state.analyticsCustRange === 'specific' ? `<input type="date" class="form-control font-mono" style="width:auto;" value="${state.analyticsCustDate}" onchange="state.analyticsCustDate=this.value; render()" />` : ''}
            <button type="button" class="chip ${state.analyticsCustRange === '7d' ? 'active' : ''}" onclick="state.analyticsCustRange='7d'; render()">৭ দিন</button>
            <button type="button" class="chip ${state.analyticsCustRange === '30d' ? 'active' : ''}" onclick="state.analyticsCustRange='30d'; render()">১ মাস</button>
            <button type="button" class="chip ${state.analyticsCustRange === 'all' ? 'active' : ''}" onclick="state.analyticsCustRange='all'; render()">সব সময়</button>
          </div>
        </div>
        <div class="panel-body">
          <div class="kpi-grid">
            <div class="kpi-card kpi-sky"><div class="kpi-header"><span>${isAll ? (isBn ? 'গ্রাহক ও বিক্রি' : 'Customers & Sales') : (isBn ? 'মোট বিক্রি সংখ্যা' : 'Orders')}</span></div><div class="kpi-value tabular-nums">${cs.count}</div>${isAll ? `<div class="kpi-subtext">${cs.uniqueCustomersCount} ${isBn ? 'জন গ্রাহক' : 'customers'}</div>` : ''}</div>
            <div class="kpi-card kpi-emerald"><div class="kpi-header"><span>${isBn ? 'মোট বিক্রি' : 'Total Sales'}</span></div><div class="kpi-value tabular-nums" style="color:var(--color-primary)">${formatTaka(cs.totalRevenue)}</div></div>
            <div class="kpi-card kpi-indigo"><div class="kpi-header"><span>${isBn ? 'মোট লাভ' : 'Total Profit'}</span>${renderProfitEyeBtn()}</div><div class="kpi-value tabular-nums" style="color:#6366f1">${formatProfitValue(cs.totalProfit)}</div></div>
            <div class="kpi-card kpi-amber"><div class="kpi-header"><span>${isBn ? 'মোট বাকি' : 'Due'}</span></div><div class="kpi-value tabular-nums" style="color:${cs.totalDue > 0 ? 'var(--color-danger)' : 'inherit'}">${formatTaka(cs.totalDue)}</div></div>
          </div>
          <h4 style="margin-bottom:10px; font-weight:800;">${esc(displayLabel)} — ${isBn ? 'পণ্য অনুযায়ী মোট বিক্রির হিসাব' : 'Combined Item Breakdown'}</h4>
          ${renderProductBreakdownTable(cs, isBn ? 'এই সময়ে কোনো পণ্য বিক্রির তথ্য নেই।' : 'No items sold in this period.')}
          <h4 style="margin-bottom:10px; font-weight:800;">${isBn ? 'বিক্রয় তালিকা' : 'Sales List'} (${custSales.length})</h4>
          ${custSales.length === 0 ? `<p style="color:var(--color-text-muted);">${isBn ? 'কোনো বিক্রয় পাওয়া যায়নি' : 'No sales found'}</p>` : custSales.map((s) => `<div style="padding:12px 14px; margin-bottom:8px; border:1px solid var(--color-border); border-radius:12px; display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;"><div style="flex:1; min-width:220px;"><div style="display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-bottom:8px;">${isAll ? `<strong>${esc(s.customerName)}</strong>` : ''}${renderSaleDateMetaHtml(s.date)}</div>${renderSaleProductChipsHtml(s.items)}</div><div class="text-right" style="flex-shrink:0;"><div class="font-mono" style="font-weight:800; font-size:1.02rem;">${formatTaka(s.netPayable)}</div><button type="button" class="btn btn-outline btn-sm" style="margin-top:6px;" onclick="showInvoiceModal('${esc(s.id)}')">👁️ ${isBn ? 'রসিদ' : 'Receipt'}</button></div></div>`).join('')}
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    ${renderSyncNoticeBanner()}
    <div class="analytics-mode-tabs">
      <button type="button" class="chip ${mode === 'daily' ? 'active' : ''}" onclick="state.analyticsMode='daily'; render()">📅 ${isBn ? 'দৈনিক (আজকের) হিসাব' : 'Daily'}</button>
      <button type="button" class="chip ${mode === 'period' ? 'active' : ''}" onclick="state.analyticsMode='period'; render()">📈 ${isBn ? 'সাপ্তাহিক ও মাসিক রিপোর্ট' : 'Weekly & Monthly'}</button>
      <button type="button" class="chip ${mode === 'customer' ? 'active' : ''}" onclick="state.analyticsMode='customer'; render()">👤 ${isBn ? 'গ্রাহকভিত্তিক বিস্তারিত' : 'Customer-Specific'}</button>
    </div>
    ${bodyHtml}
  `;
}

// ----------------- MODALS: INVOICE, PRODUCT, CUSTOMER PHOTOS, FONT -----------------
function renderInvoiceModalHtml(sale) {
  const overlay = document.getElementById('invoice-modal-overlay');
  const box = document.getElementById('printable-cash-memo');
  if (!overlay || !box) return;

  const dp = parseSaleDateParts(sale.date);
  const isPaidFull = Number(sale.dueAmount || 0) <= 0;
  const items = sale.items || [];

  box.innerHTML = `
    <div class="clean-receipt-wrap">
      <div class="clean-receipt-customer">
        <div class="no-print">${renderAvatarSvg(null, 44, sale.customerName, sale.Image)}</div>
        <div style="min-width:0;">
          <div style="font-size:0.75rem; font-weight:700; color:var(--color-text-subtle);">ক্রেতা</div>
          <div style="font-size:1.2rem; font-weight:800; color:var(--color-text-main);">${esc(sale.customerName)}</div>
          ${sale.customerPhone ? `<div class="font-mono" style="font-size:0.84rem; color:var(--color-text-muted);">${esc(sale.customerPhone)}</div>` : ''}
        </div>
      </div>

      <div class="clean-receipt-meta-grid">
        <div class="clean-receipt-meta-box meta-chip-date">
          <span class="clean-receipt-meta-label">তারিখ</span>
          <span class="clean-receipt-meta-value">${esc(dp.dateBn)}</span>
        </div>
        <div class="clean-receipt-meta-box meta-chip-day">
          <span class="clean-receipt-meta-label">বার</span>
          <span class="clean-receipt-meta-value">${esc(dp.weekdayBn || '-')}</span>
        </div>
        <div class="clean-receipt-meta-box meta-chip-time">
          <span class="clean-receipt-meta-label">সময়</span>
          <span class="clean-receipt-meta-value">${esc(dp.timeBn || '-')}</span>
        </div>
      </div>

      <div class="clean-receipt-items">
        <div style="font-size:0.78rem; font-weight:800; color:var(--color-text-subtle);">পণ্যের তালিকা (${esc(toBengaliDigits(items.length))})</div>
        ${items.map((it) => {
          const title = cleanProductTitle(it.productName) || String(it.productName || 'পণ্য');
          const cls = getProductChipClass(title, it.category);
          const qtyStr = toBengaliDigits(Number(Number(it.quantity || 0).toFixed(2)));
          const rateStr = formatTaka(Number(it.sellPrice || 0), true);
          const totalStr = formatTaka(Number(it.totalAmount || 0), true);
          return `<div class="clean-receipt-item-row ${cls}">
            <div style="display:flex; align-items:center; gap:9px; min-width:0;">
              <span class="prod-chip-dot"></span>
              <div style="min-width:0;">
                <div style="font-weight:800; font-size:0.95rem;">${esc(title)}</div>
                <div style="font-size:0.78rem; opacity:0.84; font-weight:700;">${esc(qtyStr)} ${esc(it.unit || 'পিস')} × ${esc(rateStr)}</div>
              </div>
            </div>
            <div class="tabular-nums" style="font-weight:800; font-size:0.98rem; white-space:nowrap;">${esc(totalStr)}</div>
          </div>`;
        }).join('')}
      </div>

      <div class="clean-receipt-totals">
        ${Number(sale.discount || 0) > 0 ? `<div class="clean-receipt-total-row"><span>ছাড়</span><span class="tabular-nums">- ${esc(formatTaka(sale.discount, true))}</span></div>` : ''}
        <div class="clean-receipt-total-row grand"><span>মোট টাকা</span><span class="tabular-nums">${esc(formatTaka(sale.netPayable, true))}</span></div>
        <div class="clean-receipt-total-row divider"><span>পরিশোধিত</span><span class="tabular-nums" style="color:var(--color-primary); font-weight:800;">${esc(formatTaka(sale.paidAmount, true))}</span></div>
        ${!isPaidFull ? `<div class="clean-receipt-total-row" style="color:var(--color-danger); font-weight:800;"><span>বাকি টাকা</span><span class="tabular-nums">${esc(formatTaka(sale.dueAmount, true))}</span></div>` : ''}
        <div class="clean-receipt-total-row divider">
          <span>পেমেন্ট অবস্থা</span>
          <span class="clean-receipt-status-badge ${isPaidFull ? 'paid' : 'due'}">${isPaidFull ? 'পরিশোধিত' : 'বাকি আছে'}</span>
        </div>
      </div>

      ${sale.note ? `<div style="padding:10px 13px; border-radius:10px; background:var(--color-warning-bg); border:1px solid rgba(217,119,6,0.28); font-size:0.86rem; font-weight:700;">${esc(sale.note)}</div>` : ''}
    </div>
  `;
  overlay.classList.add('active');
}
window.showInvoiceModal = function(saleId) {
  const sale = state.sales.find((s) => s.id === String(saleId));
  if (!sale) return;
  renderInvoiceModalHtml(sale);
};
window.showCombinedInvoiceModal = function(saleIdsCsv) {
  const idSet = new Set(String(saleIdsCsv || '').split(',').map((id) => id.trim()).filter(Boolean));
  const matched = state.sales.filter((s) => idSet.has(String(s.id)));
  if (matched.length === 0) return;
  if (matched.length === 1) {
    renderInvoiceModalHtml(matched[0]);
    return;
  }
  const grouped = groupSalesByCustomer(matched);
  const g = grouped[0];
  if (!g) return;
  renderInvoiceModalHtml({
    id: g.saleIds[0],
    memoNo: g.memoNos.join(', '),
    customerName: g.customerName,
    customerPhone: g.customerPhone,
    Image: g.Image,
    date: g.latestDate,
    paymentMethod: g.paymentMethodLabel,
    items: g.invoiceItems,
    totalAmount: g.totalAmount,
    discount: g.discount,
    netPayable: g.netPayable,
    paidAmount: g.paidAmount,
    dueAmount: g.dueAmount,
  });
};
window.closeInvoiceModal = () => document.getElementById('invoice-modal-overlay')?.classList.remove('active');
window.printInvoice = () => window.print();

function refreshModalProductImagePreview() {
  const prev = document.getElementById('modal-prod-image-preview');
  const removeBtn = document.getElementById('modal-prod-image-remove');
  const statusEl = document.getElementById('modal-prod-image-status');
  const nameVal = (document.getElementById('modal-prod-name')?.value || '').trim();
  const catVal = document.getElementById('modal-prod-category')?.value || 'অন্যান্য';
  if (prev) {
    prev.innerHTML = renderProductThumbHtml({ name: nameVal || 'পণ্য', category: catVal, Image: state.modalProductImage }, 'thumb-xl');
  }
  if (removeBtn) removeBtn.style.display = state.modalProductImage ? 'inline-flex' : 'none';
  if (statusEl) {
    statusEl.textContent = state.modalProductUploading
      ? '⏳ Supabase Storage Bucket "01"-এ আপলোড হচ্ছে...'
      : state.modalProductImage
        ? '✓ ছবির লিংক সংযুক্ত (products.Image-এ সেভ হবে)'
        : 'ছবি না দিলে ক্যাটাগরির আইকন দেখাবে';
  }
}

window.handleModalProductImageUpload = async function(inputEl) {
  if (!(await requireSupervisorAccess())) { if (inputEl) inputEl.value = ''; return; }
  const file = inputEl.files && inputEl.files[0];
  if (!file) return;
  state.modalProductUploading = true;
  refreshModalProductImagePreview();
  const prodName = (document.getElementById('modal-prod-name')?.value || '').trim();
  const res = await uploadImageToSupabaseStorage(file, 'products', prodName || (state.editingProductId ? `prod_${state.editingProductId}` : 'product'));
  state.modalProductUploading = false;
  const validUrl = normalizeImageUrl(res.publicUrl);
  if (res.ok && validUrl) {
    state.modalProductImage = validUrl;
    const urlInput = document.getElementById('modal-prod-image-url');
    if (urlInput) urlInput.value = validUrl;
    showToast(state.lang === 'bn' ? 'পণ্যের ছবি Bucket 01-এ আপলোড হয়েছে!' : 'Product photo uploaded!', 'success');
  } else {
    showToast(res.error || 'Storage upload failed', 'error');
  }
  refreshModalProductImagePreview();
};

window.syncModalProductImageUrl = function(val) {
  state.modalProductImage = normalizeImageUrl(val);
  refreshModalProductImagePreview();
};

window.clearModalProductImage = function() {
  state.modalProductImage = '';
  const urlInput = document.getElementById('modal-prod-image-url');
  if (urlInput) urlInput.value = '';
  const fileInput = document.getElementById('modal-prod-image-file');
  if (fileInput) fileInput.value = '';
  refreshModalProductImagePreview();
};

window.showProductModal = async function(prodId) {
  if (!(await requireSupervisorAccess())) return;
  state.editingProductId = prodId;
  const overlay = document.getElementById('product-modal-overlay');
  if (!overlay) return;
  const prod = prodId ? state.products.find((p) => p.id === prodId) : null;
  state.modalProductImage = normalizeImageUrl(prod && prod.Image);
  state.modalProductUploading = false;
  document.getElementById('modal-prod-name').value = prod ? prod.name : '';
  document.getElementById('modal-prod-category').value = prod ? prod.category : 'ক্যারেট';
  document.getElementById('modal-prod-buy').value = prod ? prod.buy_price : 0;
  document.getElementById('modal-prod-sell').value = prod ? prod.sell_price : 0;
  document.getElementById('modal-prod-unit').value = prod ? prod.unit : 'পিস';
  document.getElementById('modal-prod-stock').value = prod ? prod.stock : 100;
  document.getElementById('modal-prod-alert').value = prod ? (prod.minStockAlert || 20) : 20;
  const urlInput = document.getElementById('modal-prod-image-url');
  if (urlInput) urlInput.value = state.modalProductImage;
  refreshModalProductImagePreview();
  overlay.classList.add('active');
};
window.closeProductModal = () => {
  document.getElementById('product-modal-overlay')?.classList.remove('active');
  state.editingProductId = null;
  state.modalProductImage = '';
};

window.handleSaveProductModal = async function(e) {
  e.preventDefault();
  if (!(await requireSupervisorAccess())) return;
  if (state.modalProductUploading || state.isSavingProductModal) return;
  const name = document.getElementById('modal-prod-name').value.trim();
  if (!name) return;
  const rawImgUrl = document.getElementById('modal-prod-image-url')?.value;
  const finalImg = normalizeImageUrl(rawImgUrl !== undefined ? rawImgUrl : state.modalProductImage);
  const payload = {
    name,
    category: document.getElementById('modal-prod-category').value,
    buy_price: Math.max(0, toSafeNumber(document.getElementById('modal-prod-buy').value, 0)),
    sell_price: Math.max(0, toSafeNumber(document.getElementById('modal-prod-sell').value, 0)),
    unit: document.getElementById('modal-prod-unit').value,
    stock: Math.max(0, toSafeNumber(document.getElementById('modal-prod-stock').value, 0)),
    minStockAlert: Math.max(1, toSafeIntId(document.getElementById('modal-prod-alert').value, 20)),
    Image: finalImg || '',
  };
  const existing = state.editingProductId
    ? state.products.find((p) => p.id === state.editingProductId)
    : null;
  const existingIds = state.products.map((p) => toSafeIntId(p.id, 0)).filter((n) => n > 0);
  const nextId = existing
    ? toSafeIntId(existing.id, 1)
    : (existingIds.length > 0 ? Math.max(...existingIds) + 1 : 1);
  const candidateProd = Object.assign({}, existing || {}, { id: nextId }, payload);

  const submitBtn = document.querySelector('#product-modal-overlay button[type="submit"]');
  state.isSavingProductModal = true;
  if (submitBtn) submitBtn.disabled = true;
  try {
    const dbRes = await saveProductToDb(candidateProd);
    if (!dbRes.ok) {
      showToast(dbRes.error || 'Supabase products টেবিলে সেভ হয়নি!', 'error');
      return;
    }
    const savedProd = dbRes.product || candidateProd;
    if (existing) {
      Object.assign(existing, savedProd);
    } else {
      state.products.push(savedProd);
    }
    saveJsonStorage(STORAGE_KEYS.PRODUCTS, state.products);
    closeProductModal();
    showToast(state.lang === 'bn' ? 'পণ্য সংরক্ষণ সম্পন্ন হয়েছে!' : 'Product saved!', 'success');
    render();
  } finally {
    state.isSavingProductModal = false;
    if (submitBtn) submitBtn.disabled = false;
  }
};

window.openCustomerSettingsModal = async function(targetCustId) {
  if (!(await requireSupervisorAccess())) return;
  const overlay = document.getElementById('customer-settings-modal-overlay');
  if (!overlay) return;
  if (targetCustId) state.editingCustomerId = targetCustId;
  renderCustomerSettingsModal();
  overlay.classList.add('active');
};
window.closeCustomerSettingsModal = () => { state.editingCustomerId = null; document.getElementById('customer-settings-modal-overlay')?.classList.remove('active'); render(); };

window.renderCustomerSettingsModal = function() {
  const body = document.getElementById('customer-settings-body');
  if (!body) return;
  const isBn = state.lang === 'bn';
  body.innerHTML = `<div class="customer-settings-grid">${state.customers.map((c) => {
    const isEditing = state.editingCustomerId === c.id;
    const resolvedPhoto = getCustomerImageUrl(c.name, c);
    const isUploading = state.uploadingCustomerId === c.id;
    return `<div class="customer-settings-card">
      <div>${renderAvatarSvg(c, 64, c.name, resolvedPhoto)}</div>
      <div style="flex:1; min-width:0;">
        ${isEditing ? `
          <input type="text" id="edit-cust-name-${esc(c.id)}" class="form-control" style="margin-bottom:6px; padding:6px 10px;" value="${esc(c.name)}" />
          <input type="text" id="edit-cust-shop-${esc(c.id)}" class="form-control" style="margin-bottom:6px; padding:6px 10px;" value="${esc(c.shopName)}" />
          <input type="text" id="edit-cust-phone-${esc(c.id)}" class="form-control font-mono" style="margin-bottom:6px; padding:6px 10px;" value="${esc(c.phone || '')}" />
          <input type="url" id="edit-cust-image-${esc(c.id)}" class="form-control font-mono" style="margin-bottom:8px; padding:6px 10px; font-size:0.82rem;" placeholder="https://.../storage/v1/object/public/01/..." value="${esc(resolvedPhoto)}" />
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <label class="btn btn-outline btn-sm" style="cursor:pointer;">📷 ${isUploading ? (isBn ? 'আপলোড হচ্ছে...' : 'Uploading...') : (isBn ? 'ছবি দিন (Bucket 01)' : 'Upload Photo')}<input type="file" accept="image/*" style="display:none" ${isUploading ? 'disabled' : ''} onchange="uploadCustomerPhoto('${esc(c.id)}', this)" /></label>
            <button type="button" class="btn btn-primary btn-sm" ${state.isSavingCustomerEdit ? 'disabled' : ''} onclick="saveCustomerProfileEdit('${esc(c.id)}')">${state.isSavingCustomerEdit ? (isBn ? 'সেভ হচ্ছে...' : 'Saving...') : (isBn ? 'সংরক্ষণ' : 'Save')}</button>
            <button type="button" class="btn btn-outline btn-sm" onclick="state.editingCustomerId=null; renderCustomerSettingsModal()">${isBn ? 'বাতিল' : 'Cancel'}</button>
          </div>
        ` : `
          <div style="font-size:1.05rem; font-weight:800;">${esc(c.name)}</div>
          <div style="font-size:0.875rem; color:var(--color-text-muted);">${esc(c.shopName)}</div>
          <div class="font-mono" style="font-size:0.85rem; color:var(--color-text-subtle); margin-bottom:10px;">${esc(c.phone || '')}</div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            <label class="btn btn-outline btn-sm" style="cursor:pointer;">📷 ${isUploading ? (isBn ? 'আপলোড হচ্ছে...' : 'Uploading...') : resolvedPhoto ? (isBn ? 'ছবি বদলান' : 'Change') : (isBn ? 'ছবি আপলোড' : 'Upload')}<input type="file" accept="image/*" style="display:none" ${isUploading ? 'disabled' : ''} onchange="uploadCustomerPhoto('${esc(c.id)}', this)" /></label>
            ${resolvedPhoto ? `<button type="button" class="btn btn-outline btn-sm" onclick="resetCustomerPhoto('${esc(c.id)}')">↩️ ${isBn ? 'অবতার' : 'Avatar'}</button>` : ''}
            <button type="button" class="btn btn-outline btn-sm" onclick="state.editingCustomerId='${esc(c.id)}'; renderCustomerSettingsModal()">✏️ ${isBn ? 'এডিট' : 'Edit'}</button>
          </div>
        `}
      </div>
    </div>`;
  }).join('')}</div>`;
};

window.uploadCustomerPhoto = async function(custId, inputEl) {
  if (!(await requireSupervisorAccess())) { if (inputEl) inputEl.value = ''; return; }
  const file = inputEl.files && inputEl.files[0];
  if (!file) return;
  const cust = state.customers.find((c) => c.id === custId);
  if (!cust) return;
  state.uploadingCustomerId = custId;
  renderCustomerSettingsModal();
  const res = await uploadImageToSupabaseStorage(file, 'customers', cust.name || custId);
  state.uploadingCustomerId = null;
  const validUrl = normalizeImageUrl(res.publicUrl);
  if (!res.ok || !validUrl) {
    showToast(res.error || 'Storage upload failed', 'error');
    renderCustomerSettingsModal();
    return;
  }
  cust.Image = validUrl;
  cust.customPhoto = '';
  const custDbRes = await updateCustomerInDb(cust, cust.name);
  if (custDbRes.ok && custDbRes.customer && custDbRes.customer.id) {
    const oldId = cust.id;
    cust.id = custDbRes.customer.id;
    if (state.selectedCustomerId === oldId) state.selectedCustomerId = cust.id;
    if (state.editingCustomerId === oldId) state.editingCustomerId = cust.id;
  }
  saveJsonStorage(STORAGE_KEYS.CUSTOMERS, state.customers);
  const salesDbRes = await updateCustomerSalesImageInDb(cust.name, validUrl);
  if (!custDbRes.ok) {
    showToast(`${cust.name}-এর ছবি Bucket 01-এ আপলোড হয়েছে, তবে customers টেবিলে সেভ হয়নি: ${custDbRes.error}`, 'error');
  } else if (!salesDbRes.ok) {
    showToast(`${cust.name}-এর ছবি Bucket 01 ও customers.Image-এ আপডেট হয়েছে!`, 'success');
  } else {
    showToast(`${cust.name}-এর ছবি Bucket 01, customers ও sales.Image-এ আপডেট হয়েছে!`, 'success');
  }
  renderCustomerSettingsModal();
};

window.resetCustomerPhoto = async function(custId) {
  if (!(await requireSupervisorAccess())) return;
  const cust = state.customers.find((c) => c.id === custId);
  if (!cust) return;
  delete cust.customPhoto;
  delete cust.Image;
  const custDbRes = await updateCustomerInDb(cust, cust.name);
  saveJsonStorage(STORAGE_KEYS.CUSTOMERS, state.customers);
  await updateCustomerSalesImageInDb(cust.name, null);
  if (!custDbRes.ok) {
    showToast(`customers টেবিল আপডেট ব্যর্থ: ${custDbRes.error}`, 'error');
  } else {
    showToast(`${cust.name}-এর ডিফল্ট অবতার ফেরানো হয়েছে`, 'info');
  }
  renderCustomerSettingsModal();
};

window.saveCustomerProfileEdit = async function(custId) {
  if (!(await requireSupervisorAccess())) return;
  if (state.isSavingCustomerEdit) return;
  const cust = state.customers.find((c) => c.id === custId);
  if (!cust) return;
  const prevName = cust.name;
  const n = document.getElementById(`edit-cust-name-${custId}`)?.value.trim();
  const s = document.getElementById(`edit-cust-shop-${custId}`)?.value.trim();
  const p = document.getElementById(`edit-cust-phone-${custId}`)?.value.trim();
  const imgUrl = normalizeImageUrl(document.getElementById(`edit-cust-image-${custId}`)?.value);
  if (!n) return;

  const updatedObj = Object.assign({}, cust, {
    name: n,
    shopName: s || 'নিয়মিত ক্রেতা',
    phone: p || '',
    Image: imgUrl || '',
    customPhoto: '',
  });
  state.isSavingCustomerEdit = true;
  renderCustomerSettingsModal();
  const custDbRes = await updateCustomerInDb(updatedObj, prevName);
  state.isSavingCustomerEdit = false;
  if (!custDbRes.ok) {
    showToast(custDbRes.error || 'customers টেবিলে তথ্য আপডেট ব্যর্থ হয়েছে!', 'error');
    renderCustomerSettingsModal();
    return;
  }

  const savedCust = custDbRes.customer || updatedObj;
  Object.assign(cust, savedCust);
  if (!imgUrl) delete cust.Image;
  delete cust.customPhoto;
  if (state.selectedCustomerId === custId) {
    state.selectedCustomerId = cust.id;
    state.posCustomerName = cust.name;
    state.posCustomerPhone = cust.phone || '';
  }
  saveJsonStorage(STORAGE_KEYS.CUSTOMERS, state.customers);
  await updateCustomerSalesImageInDb(cust.name, imgUrl || null);
  state.editingCustomerId = null;
  showToast(`${cust.name}-এর তথ্য Supabase customers টেবিলে সংরক্ষণ হয়েছে!`, 'success');
  renderCustomerSettingsModal();
};

window.resetCustomersDefault = async function() {
  if (!(await requireSupervisorAccess())) return;
  state.customers = JSON.parse(JSON.stringify(INITIAL_REGULAR_CUSTOMERS));
  saveJsonStorage(STORAGE_KEYS.CUSTOMERS, state.customers);
  showToast('১০ জন নিয়মিত গ্রাহকের তালিকা রিসেট হয়েছে', 'info');
  renderCustomerSettingsModal();
};

window.openFontSettingsModal = function() {
  const overlay = document.getElementById('font-settings-modal-overlay');
  if (!overlay) return;
  renderFontSettingsModal();
  overlay.classList.add('active');
};
window.closeFontSettingsModal = () => { document.getElementById('font-settings-modal-overlay')?.classList.remove('active'); render(); };
window.updateTypographyField = function(field, value) {
  state.typography[field] = value;
  applyTypographySettings(state.typography);
  saveJsonStorage(STORAGE_KEYS.TYPOGRAPHY, state.typography);
  renderFontSettingsModal();
};
window.resetTypographyDefault = function() {
  state.typography = Object.assign({}, DEFAULT_TYPOGRAPHY);
  applyTypographySettings(state.typography);
  saveJsonStorage(STORAGE_KEYS.TYPOGRAPHY, state.typography);
  renderFontSettingsModal();
};

window.renderFontSettingsModal = function() {
  const body = document.getElementById('font-settings-body');
  if (!body) return;
  const t = state.typography || DEFAULT_TYPOGRAPHY;
  const isBn = state.lang === 'bn';
  body.innerHTML = `<div style="display:flex; flex-direction:column; gap:18px;">
    <div>
      <label class="form-label">${isBn ? 'লেখার আকার (Font Size)' : 'Font Size'}</label>
      <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:10px;">
        <button type="button" class="chip ${t.sizeScale === 'normal' ? 'active' : ''}" onclick="updateTypographyField('sizeScale','normal')">স্বাভাবিক (১৬.৫px)</button>
        <button type="button" class="chip ${t.sizeScale === 'large' ? 'active' : ''}" onclick="updateTypographyField('sizeScale','large')">বড় (১৮px)</button>
        <button type="button" class="chip ${t.sizeScale === 'xlarge' ? 'active' : ''}" onclick="updateTypographyField('sizeScale','xlarge')">আরও বড় (২০px)</button>
      </div>
    </div>
    <div>
      <label class="form-label">${isBn ? 'লেখার পুরুত্ব (Boldness)' : 'Font Weight'}</label>
      <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:8px;">
        <button type="button" class="chip ${t.weight === '500' ? 'active' : ''}" onclick="updateTypographyField('weight','500')">হালকা (500)</button>
        <button type="button" class="chip ${t.weight === '600' ? 'active' : ''}" onclick="updateTypographyField('weight','600')">মাঝারি (600)</button>
        <button type="button" class="chip ${t.weight === '700' ? 'active' : ''}" onclick="updateTypographyField('weight','700')">বোল্ড (700)</button>
        <button type="button" class="chip ${t.weight === '800' ? 'active' : ''}" onclick="updateTypographyField('weight','800')">গাঢ় (800)</button>
      </div>
    </div>
    <div>
      <label class="form-label">${isBn ? 'বাংলা ফন্টের ধরন' : 'Font Family'}</label>
      <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:10px;">
        <button type="button" class="chip ${t.family === 'sutonny' ? 'active' : ''}" onclick="updateTypographyField('family','sutonny')">সুতনি এমজে (SutonnyMJ)</button>
        <button type="button" class="chip ${t.family === 'noto' ? 'active' : ''}" onclick="updateTypographyField('family','noto')">নোটো বাংলা (Noto)</button>
        <button type="button" class="chip ${t.family === 'hind' ? 'active' : ''}" onclick="updateTypographyField('family','hind')">হিন্দ শিলিগুড়ি (Hind)</button>
      </div>
    </div>
    <div style="padding:16px; border-radius:12px; background:var(--color-surface-muted); border:1px solid var(--color-border);">
      <div style="font-size:0.85rem; color:var(--color-text-subtle); margin-bottom:4px;">লাইভ প্রিভিউ:</div>
      <div style="font-size:1.2rem; font-weight:800;">সুতলি · বস্তা (পানি/নেট) · ক্যারেট - ১নং · কাগজ</div>
      <div style="margin-top:4px;">আজকের মোট বিক্রি ৳ ১৫,৪৫০ — সব বাংলা লেখা স্পষ্ট ও বোল্ড দেখাচ্ছে।</div>
    </div>
  </div>`;
};

function buildCleanProductUpsertList(items) {
  return (items || []).map((p, idx) => ({
    id: toSafeIntId(p.id, idx + 1),
    name: String(p.name || ''),
    category: String(p.category || 'অন্যান্য'),
    buy_price: Math.max(0, toSafeNumber(p.buy_price, 0)),
    sell_price: Math.max(0, toSafeNumber(p.sell_price, 0)),
    unit: String(p.unit || 'পিস'),
    stock: Math.max(0, toSafeNumber(p.stock, 0)),
    minStockAlert: Math.max(1, toSafeIntId(p.minStockAlert, 15)),
    Image: normalizeImageUrl(p.Image) || null,
  }));
}

window.seedDefaultProductsToSupabase = async function() {
  if (!(await requireSupervisorAccess())) return;
  state.products = JSON.parse(JSON.stringify(INITIAL_PRODUCTS));
  saveJsonStorage(STORAGE_KEYS.PRODUCTS, state.products);
  if (supabaseClient) {
    try { await supabaseClient.from('products').upsert(buildCleanProductUpsertList(state.products)); } catch (e) {}
  }
  showToast('প্রাথমিক ২৯টি পণ্য লোড হয়েছে!', 'success');
  render();
};

window.resetAllData = async function() {
  if (!(await requireSupervisorAccess())) return;
  state.products = JSON.parse(JSON.stringify(INITIAL_PRODUCTS));
  state.sales = [];
  saveJsonStorage(STORAGE_KEYS.PRODUCTS, state.products);
  saveJsonStorage(STORAGE_KEYS.SALES, state.sales);
  if (supabaseClient) {
    try {
      await supabaseClient.from('sales').delete().neq('id', '');
      await supabaseClient.from('products').upsert(buildCleanProductUpsertList(state.products));
    } catch (e) {}
  }
  showToast('প্রাথমিক ২৯টি পণ্যের ডেটা রিসেট হয়েছে', 'info');
  render();
};

// ----------------- AUTO DOM ENHANCEMENT & INITIALIZATION -----------------
function ensureStandaloneEnhancements() {
  if (!document.getElementById('agri-standalone-enhancements-css')) {
    const styleEl = document.createElement('style');
    styleEl.id = 'agri-standalone-enhancements-css';
    styleEl.textContent = `
      :root { color-scheme: light; --app-font-size: 18px; --app-font-weight: 700; --app-font-family: 'SutonnyMJ', 'Noto Sans Bengali', 'Hind Siliguri', 'Outfit', system-ui, sans-serif; }
      [data-theme="dark"], html.dark { color-scheme: dark; }
      html { font-family: var(--app-font-family); font-size: var(--app-font-size); }
      body { font-family: var(--app-font-family); font-weight: var(--app-font-weight); }
      #agri-toast-box { position: fixed; bottom: 22px; right: 22px; z-index: 9999; display: flex; flex-direction: column; gap: 10px; }
      .session-strip { background-color: var(--color-surface, #fff); border: 1px solid var(--color-border, #e2e8f0); border-radius: 14px; padding: 12px 16px; margin-bottom: 18px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
      .session-date-meta { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 0.9rem; line-height: 1.35; }
      .session-greg-date { font-weight: 700; color: var(--color-text-main); }
      .session-meta-dot { color: var(--color-text-subtle); font-weight: 800; }
      .session-bengali-date { font-weight: 800; color: var(--color-primary, #059669); }
      .analytics-mode-tabs { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 20px; }
      .customer-grid { display: grid !important; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)) !important; gap: 14px 10px !important; padding: 6px 4px; }
      .customer-card { background: transparent !important; border: none !important; padding: 4px 2px !important; gap: 7px !important; box-shadow: none !important; }
      .customer-card.selected { background: transparent !important; border: none !important; box-shadow: none !important; }
      .customer-avatar-ring { position: relative; width: 64px; height: 64px; border-radius: 9999px; padding: 3px; border: 2px solid var(--color-border, #e2e8f0); background-color: var(--color-surface, #fff); box-shadow: 0 2px 6px rgba(0,0,0,0.08); flex-shrink: 0; }
      .customer-card.selected .customer-avatar-ring { border-color: var(--color-primary, #059669); box-shadow: 0 0 0 3px rgba(16,185,129,0.25); }
      .customer-avatar-wrap { width: 100%; height: 100%; border-radius: 9999px; overflow: hidden; display: block; }
      .customer-name-text { font-size: 0.86rem !important; font-weight: 800; line-height: 1.25; max-width: 96px; }
      .customer-card.selected .customer-name-text { color: var(--color-primary, #059669); }
      .customer-edit-badge { position: absolute; bottom: -2px; right: -2px; width: 23px; height: 23px; border-radius: 9999px; background: var(--color-surface, #fff); border: 1px solid var(--color-border, #e2e8f0); display: flex; align-items: center; justify-content: center; font-size: 0.7rem; cursor: pointer; z-index: 2; }
      .customer-check-badge { position: absolute; top: -2px; right: -2px; width: 21px; height: 21px; border-radius: 9999px; background: var(--color-primary, #059669); color: #fff; border: 2px solid var(--color-surface, #fff); display: flex; align-items: center; justify-content: center; font-size: 0.7rem; font-weight: 800; z-index: 2; }
      .top-header { background: radial-gradient(ellipse 60% 120% at 15% 50%, rgba(217,119,6,0.16), transparent 65%), linear-gradient(180deg, #09090b 0%, #141418 55%, #0c0a09 100%) !important; border-bottom: 1px solid rgba(245,158,11,0.35) !important; box-shadow: 0 8px 28px -6px rgba(0,0,0,0.55); }
      .brand-zone span, .cinematic-jackal-title { font-family: 'Cinzel', Georgia, serif !important; font-size: 1.75rem !important; font-weight: 900 !important; letter-spacing: 0.08em; font-variant-caps: small-caps; line-height: 1.05; background-image: repeating-linear-gradient(125deg, rgba(255,255,255,0.22) 0px, rgba(255,255,255,0.22) 1px, rgba(69,26,3,0.14) 1px, rgba(69,26,3,0.14) 3px), linear-gradient(180deg, #fffbeb 0%, #fde047 18%, #eab308 42%, #a16207 52%, #facc15 74%, #fef08a 88%, #b45309 100%) !important; -webkit-background-clip: text !important; background-clip: text !important; color: transparent !important; -webkit-text-fill-color: transparent !important; filter: drop-shadow(0 1px 0 rgba(69,26,3,0.95)) drop-shadow(0 4px 10px rgba(0,0,0,0.78)); }
      .top-header .nav-item { color: #cbd5e1; }
      .top-header .nav-item.active { color: #fcd34d; border-bottom-color: #f59e0b; }
      .top-header .btn-outline { background-color: rgba(24,24,27,0.92); color: #fef3c7; border-color: rgba(245,158,11,0.32); }
      .product-grid { display: grid !important; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)) !important; gap: 8px !important; }
      .product-card { padding: 9px 11px !important; gap: 7px !important; border-radius: 12px !important; }
      .product-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 6px; }
      .product-card-title { font-size: 0.96rem !important; font-weight: 800 !important; line-height: 1.25 !important; }
      .product-card-add { font-size: 0.9rem; font-weight: 800; color: var(--color-text-subtle); flex-shrink: 0; }
      .product-card-meta { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; padding-top: 6px; border-top: 1px solid var(--color-border, #e2e8f0); }
      .product-card-price { font-weight: 800; font-size: 0.96rem; color: var(--color-primary, #059669); font-variant-numeric: tabular-nums; }
      .product-card-price small { font-size: 0.76rem; color: var(--color-text-subtle); }
      .product-card-stock { font-size: 0.8rem; font-weight: 700; color: var(--color-text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
      .product-card-stock.low { color: #d97706; }
      .img-fallback-hidden { display: none !important; }
      .customer-initials-badge { width: 100%; height: 100%; border-radius: 9999px; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 800; user-select: none; text-shadow: 0 1px 2px rgba(0,0,0,0.28); }
      .selected-customer-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 14px; margin-bottom: 14px; border-radius: 12px; border: 1px solid var(--color-primary-border, rgba(16,185,129,0.35)); background-color: var(--color-primary-light, rgba(16,185,129,0.08)); }
      .selected-customer-banner-left { display: flex; align-items: center; gap: 12px; min-width: 0; }
      .product-thumb-wrap { position: relative; border-radius: 10px; overflow: hidden; flex-shrink: 0; border: 1px solid var(--color-border, #e2e8f0); background-color: var(--color-surface, #fff); display: inline-flex; align-items: center; justify-content: center; }
      .product-thumb-wrap.thumb-xs { width: 28px; height: 28px; border-radius: 7px; }
      .product-thumb-wrap.thumb-sm { width: 38px; height: 38px; border-radius: 9px; }
      .product-thumb-wrap.thumb-md { width: 44px; height: 44px; border-radius: 10px; }
      .product-thumb-wrap.thumb-lg { width: 56px; height: 56px; border-radius: 12px; }
      .product-thumb-wrap.thumb-xl { width: 76px; height: 76px; border-radius: 14px; }
      .product-thumb-img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .product-thumb-fallback { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; color: var(--color-primary, #059669); background-color: var(--color-surface-muted, #f8fafc); }
      .product-thumb-fallback.cat-crate { background: rgba(217,119,6,0.14); color: #d97706; }
      .product-thumb-fallback.cat-paper { background: rgba(14,165,233,0.14); color: #0284c7; }
      .product-thumb-fallback.cat-water { background: rgba(6,182,212,0.14); color: #0891b2; }
      .product-thumb-fallback.cat-white { background: rgba(100,116,139,0.14); color: #475569; }
      .product-thumb-fallback.cat-blue { background: rgba(37,99,235,0.14); color: #2563eb; }
      .product-thumb-fallback.cat-net { background: rgba(16,185,129,0.14); color: #059669; }
      .product-thumb-fallback.cat-other { background: rgba(139,92,246,0.14); color: #7c3aed; }
      .product-name-flex { display: inline-flex; align-items: center; gap: 10px; min-width: 0; }
      .prod-photo-wrap { position: relative; display: inline-flex; flex-shrink: 0; }
      .prod-row-upload-btn { position: absolute; bottom: -4px; right: -4px; width: 21px; height: 21px; border-radius: 9999px; background: var(--color-surface, #fff); border: 1px solid var(--color-border, #e2e8f0); display: flex; align-items: center; justify-content: center; font-size: 0.65rem; cursor: pointer; }
      .modal-image-box { background-color: var(--color-surface-muted, #f8fafc); border: 1px solid var(--color-border, #e2e8f0); border-radius: 12px; padding: 12px 14px; margin-bottom: 14px; display: flex; gap: 14px; align-items: center; flex-wrap: wrap; }
      .kpi-header { min-height: 28px; gap: 8px; }
      .kpi-value { white-space: nowrap; }
      .nowrap-cell { white-space: nowrap; }
      .profit-th-inline { display: inline-flex; align-items: center; justify-content: flex-end; gap: 6px; white-space: nowrap; }
      .profit-eye-btn { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border-radius: 7px; border: 1px solid transparent; background-color: transparent; color: var(--color-text-muted, #475569); cursor: pointer; transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease; flex-shrink: 0; vertical-align: middle; }
      .profit-eye-btn.sm { width: 22px; height: 22px; border-radius: 6px; }
      .profit-eye-btn:hover { background-color: var(--color-primary-light, #ecfdf5); color: var(--color-primary, #059669); border-color: var(--color-primary-border, #a7f3d0); }
      .profit-eye-btn[aria-pressed="true"] { background-color: var(--color-primary-light, #ecfdf5); color: var(--color-primary, #059669); border-color: transparent; }
      .sale-date-stack { display: flex; flex-direction: column; align-items: flex-start; gap: 5px; white-space: nowrap; }
      .sale-date-subrow { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
      .meta-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 9px; border-radius: 8px; font-size: 0.78rem; font-weight: 800; border: 1px solid transparent; white-space: nowrap; }
      .meta-chip-date { background: #f0f9ff; color: #0c4a6e; border-color: #bae6fd; }
      .meta-chip-day { background: #f5f3ff; color: #4c1d95; border-color: #ddd6fe; }
      .meta-chip-time { background: #fffbeb; color: #78350f; border-color: #fde68a; }
      [data-theme="dark"] .meta-chip-date, html.dark .meta-chip-date { background: rgba(14,165,233,0.16); color: #bae6fd; border-color: rgba(56,189,248,0.35); }
      [data-theme="dark"] .meta-chip-day, html.dark .meta-chip-day { background: rgba(139,92,246,0.16); color: #ddd6fe; border-color: rgba(167,139,250,0.35); }
      [data-theme="dark"] .meta-chip-time, html.dark .meta-chip-time { background: rgba(245,158,11,0.16); color: #fde68a; border-color: rgba(251,191,36,0.35); }
      .sale-product-chips { display: flex; flex-wrap: wrap; gap: 6px; min-width: 240px; max-width: 520px; }
      .prod-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 10px; border: 1px solid var(--color-border, #e2e8f0); font-size: 0.8rem; font-weight: 700; line-height: 1.35; }
      .prod-chip-dot { width: 7px; height: 7px; border-radius: 9999px; flex-shrink: 0; }
      .prod-chip-name { font-weight: 800; }
      .prod-chip-qty { opacity: 0.84; font-weight: 700; }
      .prod-chip-price { font-weight: 800; font-variant-numeric: tabular-nums; }
      .prod-chip-crate { background: #fffbeb; color: #78350f; border-color: #fde68a; } .prod-chip-crate .prod-chip-dot { background: #f59e0b; }
      .prod-chip-carton { background: #fff7ed; color: #7c2d12; border-color: #fed7aa; } .prod-chip-carton .prod-chip-dot { background: #f97316; }
      .prod-chip-belt { background: #f5f3ff; color: #4c1d95; border-color: #ddd6fe; } .prod-chip-belt .prod-chip-dot { background: #8b5cf6; }
      .prod-chip-paper { background: #f0f9ff; color: #0c4a6e; border-color: #bae6fd; } .prod-chip-paper .prod-chip-dot { background: #0ea5e9; }
      .prod-chip-sack-water { background: #ecfeff; color: #164e63; border-color: #a5f3fc; } .prod-chip-sack-water .prod-chip-dot { background: #06b6d4; }
      .prod-chip-sack-net { background: #ecfdf5; color: #064e3b; border-color: #a7f3d0; } .prod-chip-sack-net .prod-chip-dot { background: #10b981; }
      .prod-chip-sack-blue { background: #eff6ff; color: #1e3a8a; border-color: #bfdbfe; } .prod-chip-sack-blue .prod-chip-dot { background: #3b82f6; }
      .prod-chip-sack-white { background: #eef2ff; color: #312e81; border-color: #c7d2fe; } .prod-chip-sack-white .prod-chip-dot { background: #6366f1; }
      .prod-chip-other { background: #f0fdfa; color: #134e4a; border-color: #99f6e4; } .prod-chip-other .prod-chip-dot { background: #14b8a6; }
      [data-theme="dark"] .prod-chip-crate, html.dark .prod-chip-crate { background: rgba(245,158,11,0.14); color: #fde68a; border-color: rgba(245,158,11,0.35); }
      [data-theme="dark"] .prod-chip-carton, html.dark .prod-chip-carton { background: rgba(249,115,22,0.14); color: #fed7aa; border-color: rgba(249,115,22,0.35); }
      [data-theme="dark"] .prod-chip-belt, html.dark .prod-chip-belt { background: rgba(139,92,246,0.14); color: #ddd6fe; border-color: rgba(139,92,246,0.35); }
      [data-theme="dark"] .prod-chip-paper, html.dark .prod-chip-paper { background: rgba(14,165,233,0.14); color: #bae6fd; border-color: rgba(14,165,233,0.35); }
      [data-theme="dark"] .prod-chip-sack-water, html.dark .prod-chip-sack-water { background: rgba(6,182,212,0.14); color: #a5f3fc; border-color: rgba(6,182,212,0.35); }
      [data-theme="dark"] .prod-chip-sack-net, html.dark .prod-chip-sack-net { background: rgba(16,185,129,0.14); color: #a7f3d0; border-color: rgba(16,185,129,0.35); }
      [data-theme="dark"] .prod-chip-sack-blue, html.dark .prod-chip-sack-blue { background: rgba(59,130,246,0.14); color: #bfdbfe; border-color: rgba(59,130,246,0.35); }
      [data-theme="dark"] .prod-chip-sack-white, html.dark .prod-chip-sack-white { background: rgba(99,102,241,0.14); color: #c7d2fe; border-color: rgba(99,102,241,0.35); }
      [data-theme="dark"] .prod-chip-other, html.dark .prod-chip-other { background: rgba(20,184,166,0.14); color: #99f6e4; border-color: rgba(20,184,166,0.35); }
      .clean-receipt-wrap { display: flex; flex-direction: column; gap: 16px; }
      .clean-receipt-customer { display: flex; align-items: center; gap: 12px; padding-bottom: 14px; border-bottom: 1px solid var(--color-border, #e2e8f0); }
      .clean-receipt-meta-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
      .clean-receipt-meta-box { padding: 10px 12px; border-radius: 12px; border: 1px solid transparent; display: flex; flex-direction: column; gap: 2px; }
      .clean-receipt-meta-label { font-size: 0.72rem; font-weight: 700; opacity: 0.8; }
      .clean-receipt-meta-value { font-size: 0.9rem; font-weight: 800; }
      .clean-receipt-items { display: flex; flex-direction: column; gap: 8px; }
      .clean-receipt-item-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 13px; border-radius: 12px; border: 1px solid var(--color-border, #e2e8f0); }
      .clean-receipt-totals { background: var(--color-surface-muted, #f8fafc); border: 1px solid var(--color-border, #e2e8f0); border-radius: 12px; padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; }
      .clean-receipt-total-row { display: flex; justify-content: space-between; align-items: center; font-size: 0.92rem; font-weight: 700; }
      .clean-receipt-total-row.grand { font-size: 1.15rem; font-weight: 800; color: var(--color-text-main, #0f172a); }
      .clean-receipt-total-row.divider { padding-top: 8px; border-top: 1px solid var(--color-border, #e2e8f0); }
      .clean-receipt-status-badge { display: inline-flex; align-items: center; padding: 3px 12px; border-radius: 9999px; font-size: 0.8rem; font-weight: 800; border: 1px solid transparent; }
      .clean-receipt-status-badge.paid { background: #ecfdf5; color: #065f46; border-color: #a7f3d0; }
      .clean-receipt-status-badge.due { background: #fff1f2; color: #9f1239; border-color: #fecdd3; }
      @media (max-width: 600px) {
        .customer-grid { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 12px 6px !important; }
        .customer-avatar-ring { width: 58px; height: 58px; }
        .product-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 7px !important; }
        .clean-receipt-meta-grid { grid-template-columns: 1fr; }
      }
    `;
    document.head.appendChild(styleEl);
  }

  if (!document.getElementById('cinzel-poster-font')) {
    const linkEl = document.createElement('link');
    linkEl.id = 'cinzel-poster-font';
    linkEl.rel = 'stylesheet';
    linkEl.href = 'https://fonts.googleapis.com/css2?family=Cinzel:wght@700;800;900&display=swap';
    document.head.appendChild(linkEl);
  }

  document.title = 'My Business - POS ও ইনভেন্টরি ম্যানেজমেন্ট';
  const brandTitleSpan = document.querySelector('.brand-zone span');
  if (brandTitleSpan) {
    brandTitleSpan.textContent = 'My Business';
    brandTitleSpan.classList.add('cinematic-jackal-title');
  }

  const navLinks = document.querySelector('.nav-links');
  if (navLinks && !navLinks.querySelector('[data-tab="purchases"]')) {
    const b = document.createElement('button');
    b.className = 'nav-item';
    b.dataset.tab = 'purchases';
    b.textContent = 'ক্রয় খতিয়ান';
    const historyBtn = navLinks.querySelector('[data-tab="history"]');
    if (historyBtn) navLinks.insertBefore(b, historyBtn);
    else navLinks.appendChild(b);
  }
  if (navLinks && !navLinks.querySelector('[data-tab="analytics"]')) {
    const b = document.createElement('button');
    b.className = 'nav-item';
    b.dataset.tab = 'analytics';
    b.textContent = 'হিসাব ও রিপোর্ট';
    navLinks.appendChild(b);
  }
  const mobileNav = document.querySelector('.mobile-nav');
  if (mobileNav && !mobileNav.querySelector('[data-tab="purchases"]')) {
    const b = document.createElement('button');
    b.className = 'mobile-nav-item';
    b.dataset.tab = 'purchases';
    b.textContent = 'ক্রয় খতিয়ান';
    const historyBtn = mobileNav.querySelector('[data-tab="history"]');
    if (historyBtn) mobileNav.insertBefore(b, historyBtn);
    else mobileNav.appendChild(b);
  }
  if (mobileNav && !mobileNav.querySelector('[data-tab="analytics"]')) {
    const b = document.createElement('button');
    b.className = 'mobile-nav-item';
    b.dataset.tab = 'analytics';
    b.textContent = 'হিসাব ও রিপোর্ট';
    mobileNav.appendChild(b);
  }
  const actionZone = document.querySelector('.action-zone');
  if (actionZone && !document.getElementById('font-settings-btn')) {
    const b = document.createElement('button');
    b.id = 'font-settings-btn';
    b.type = 'button';
    b.className = 'btn btn-outline btn-sm';
    b.textContent = '🔤 ফন্ট';
    b.onclick = () => window.openFontSettingsModal();
    actionZone.insertBefore(b, actionZone.firstChild);
  }
  if (actionZone && !document.getElementById('supervisor-auth-btn')) {
    const b = document.createElement('button');
    b.id = 'supervisor-auth-btn';
    b.type = 'button';
    b.className = 'btn btn-outline btn-sm';
    b.textContent = '🔒 লগইন';
    b.onclick = () => window.openSupervisorLoginModal();
    const resetEl = document.getElementById('reset-data-btn');
    if (resetEl && resetEl.parentNode === actionZone) {
      actionZone.insertBefore(b, resetEl);
    } else {
      actionZone.appendChild(b);
    }
  }
  if (!document.getElementById('supervisor-login-modal-overlay')) {
    const m = document.createElement('div');
    m.id = 'supervisor-login-modal-overlay';
    m.className = 'modal-overlay';
    m.innerHTML = `<div class="modal-card" style="max-width:440px;"><div class="modal-header panel-header-indigo" style="color:#fff;"><div><h3 style="font-size:1.1rem; font-weight:800;">🛡️ সুপারভাইজার অ্যাক্সেস</h3><div style="font-size:0.82rem; opacity:0.9;">ছবি, তথ্য পরিবর্তন ও বিক্রি এন্ট্রির জন্য লগইন করুন</div></div><button type="button" class="btn-icon" style="color:#fff;" onclick="closeSupervisorLoginModal()">✕</button></div><div class="modal-body" id="supervisor-login-modal-body"></div></div>`;
    document.body.appendChild(m);
  }
  if (!document.getElementById('customer-settings-modal-overlay')) {
    const m = document.createElement('div');
    m.id = 'customer-settings-modal-overlay';
    m.className = 'modal-overlay';
    m.innerHTML = `<div class="modal-card" style="max-width:780px;"><div class="modal-header panel-header-indigo" style="color:#fff;"><div><h3 style="font-size:1.15rem; font-weight:800;">নিয়মিত গ্রাহক প্রোফাইল ও ছবি সেটিংস</h3><div style="font-size:0.85rem; opacity:0.9;">ছবি আপলোড, পরিবর্তন বা তথ্য এডিট করুন</div></div><button class="btn-icon" style="color:#fff;" onclick="closeCustomerSettingsModal()">✕</button></div><div class="modal-body" id="customer-settings-body"></div><div class="modal-footer" style="justify-content:space-between;"><button type="button" class="btn btn-outline btn-sm" onclick="resetCustomersDefault()">ডিফল্ট ১০ গ্রাহক রিসেট</button><button type="button" class="btn btn-primary" onclick="closeCustomerSettingsModal()">সম্পন্ন</button></div></div>`;
    document.body.appendChild(m);
  }
  if (!document.getElementById('font-settings-modal-overlay')) {
    const m = document.createElement('div');
    m.id = 'font-settings-modal-overlay';
    m.className = 'modal-overlay';
    m.innerHTML = `<div class="modal-card" style="max-width:600px;"><div class="modal-header panel-header-indigo" style="color:#fff;"><div><h3 style="font-size:1.15rem; font-weight:800;">ফন্ট সাইজ ও বোল্ড কাস্টমাইজেশন</h3><div style="font-size:0.85rem; opacity:0.9;">বাংলা লেখার সাইজ, পুরুত্ব ও ফন্ট স্টাইল নির্ধারণ করুন</div></div><button class="btn-icon" style="color:#fff;" onclick="closeFontSettingsModal()">✕</button></div><div class="modal-body" id="font-settings-body"></div><div class="modal-footer" style="justify-content:space-between;"><button type="button" class="btn btn-outline btn-sm" onclick="resetTypographyDefault()">ডিফল্ট সেটিংস</button><button type="button" class="btn btn-primary" onclick="closeFontSettingsModal()">সম্পন্ন</button></div></div>`;
    document.body.appendChild(m);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  ensureStandaloneEnhancements();
  updateSupervisorAuthUI();

  if (supabaseClient && supabaseClient.auth && typeof supabaseClient.auth.onAuthStateChange === 'function') {
    supabaseClient.auth.onAuthStateChange(async (event, session) => {
      if (!session || !session.user) {
        clearSupervisorAuthCache();
        updateSupervisorAuthUI();
        render();
        return;
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        const verified = await verifyUserInSupervisorsTable(session.user);
        if (verified) {
          cachedSupToken = session.access_token;
          cachedSupUser = verified;
          cachedSupCheckedAt = Date.now();
          state.supervisor = verified;
        } else {
          clearSupervisorAuthCache();
        }
        updateSupervisorAuthUI();
        render();
      }
    });
  }

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.currentTab = btn.dataset.tab;
      render();
    });
  });

  window.toggleTheme = () => {
    const nextTheme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme, true);
  };

  const themeBtn = document.getElementById('theme-toggle-btn');
  if (themeBtn) {
    themeBtn.addEventListener('click', window.toggleTheme);
  }

  window.addEventListener('storage', (ev) => {
    if (ev.key === STORAGE_KEYS.THEME || ev.key === 'theme') {
      applyTheme(ev.newValue === 'dark' ? 'dark' : 'light', false);
    }
  });

  const langBtn = document.getElementById('lang-toggle-btn');
  if (langBtn) {
    langBtn.addEventListener('click', () => {
      state.lang = state.lang === 'bn' ? 'en' : 'bn';
      try { localStorage.setItem(STORAGE_KEYS.LANG, state.lang); } catch (e) {}
      render();
    });
  }

  const resetBtn = document.getElementById('reset-data-btn');
  if (resetBtn) resetBtn.addEventListener('click', window.resetAllData);

  const modalForm = document.getElementById('product-modal-form');
  if (modalForm) modalForm.onsubmit = window.handleSaveProductModal;

  window.loadState();
});
