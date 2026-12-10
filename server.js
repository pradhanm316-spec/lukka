const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const PORT = Number(process.env.PORT) || 3000;
const INDEX_PATH = path.join(__dirname, 'index.html');
const ENV_GAS_URL = String(process.env.GAS_WEBAPP_URL || '').trim();
const ENV_GAS_SECRET = String(process.env.GAS_API_SECRET || '').trim();
const SUPABASE_URL = String(process.env.SUPABASE_URL || 'https://ilkresscykajtaulifhj.supabase.co').trim().replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();
const RESEND_API_KEY = String(process.env.RESEND_API_KEY || '').trim();
const RESEND_FROM_EMAIL = String(process.env.RESEND_FROM_EMAIL || 'Luaak Control Center <onboarding@resend.dev>').trim();

const TIDB_URL = String(process.env.TIDB_URL || process.env.TIDB_CONNECTION_URL || '').trim();
const TIDB_HOST = String(process.env.TIDB_HOST || '').trim();
const TIDB_PORT = Number(process.env.TIDB_PORT || 4000) || 4000;
const TIDB_USER = String(process.env.TIDB_USER || '').trim();
const TIDB_PASSWORD = String(process.env.TIDB_PASSWORD || '').trim();
const TIDB_DATABASE = String(process.env.TIDB_DATABASE || 'test').trim();
const MAX_PDF_BYTES = 12 * 1024 * 1024; // 12 MB safe limit per PDF binary in TiDB LONGBLOB

const MAX_BODY_BYTES = 25 * 1024 * 1024; // 25 MB for chunked uploads
const MAX_BUNDLE_ROWS = 25000;
const POSTGREST_PAGE_LIMIT = 1000;
const INSERT_BATCH_SIZE = 500;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const COLLECTIONS = [
  'Orders', 'Sales', 'Products', 'Returns', 'PurchaseOrders',
  'Payments', 'Expenses', 'RateCards', 'BankDetails', 'PaymentAdvice', 'BankReco'
];
const DEFAULT_CHANNELS = ['Amazon', 'Flipkart', 'Shopify', 'Myntra', 'AJIO', 'Meesho', 'Snapdeal', 'Manual'];
const USER_ROLES = ['Super Admin', 'Admin', 'User'];
const APP_TABS = ['Dashboard', 'Sales', 'Returns', 'Payment received', 'Reconciliation', 'Expenses', 'Bank VS Payment Advice', 'Rate Card', 'Inventory', 'Setting'];
const APP_ACTIONS = ['upload', 'clearData', 'bankReco', 'updateStatus', 'syncSheets', 'manageSettings'];
const COLLECTION_VIEW_TABS = {
  Sales: ['Dashboard', 'Reconciliation', 'Sales'],
  Returns: ['Dashboard', 'Returns'],
  Products: ['Dashboard', 'Reconciliation', 'Inventory'],
  Payments: ['Payment received'],
  Expenses: ['Dashboard', 'Expenses'],
  RateCards: ['Rate Card'],
  BankDetails: ['Bank VS Payment Advice'],
  PaymentAdvice: ['Bank VS Payment Advice'],
  BankReco: ['Bank VS Payment Advice'],
  PurchaseOrders: ['Dashboard', 'Inventory', 'Sales'],
  Orders: ['Dashboard', 'Sales', 'Reconciliation']
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};

const rateBuckets = new Map();
const pendingUploadBatches = new Map();
let cachedSigningKey = String(process.env.SESSION_SIGNING_KEY || '').trim();

function hasSupabaseBackend() {
  return !!(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
}

function hasTidbBackend() {
  return !!(TIDB_URL || (TIDB_HOST && TIDB_USER && TIDB_PASSWORD));
}

let tidbPool = null;
let tidbSchemaReady = false;
function getTidbPool() {
  if (!hasTidbBackend()) return null;
  if (tidbPool) return tidbPool;
  const mysql = require('mysql2/promise');
  const sanitizeDb = db => {
    const d = String(db || '').replace(/^\//, '').trim();
    if (!d || /^(sys|mysql|information_schema|performance_schema)$/i.test(d)) return 'test';
    return d;
  };
  let cfg;
  if (TIDB_URL) {
    const u = new URL(TIDB_URL);
    const sslParam = u.searchParams.get('ssl');
    const disableSsl = sslParam === 'false' || sslParam === '0' || process.env.TIDB_SSL === 'false';
    const rawPathDb = (u.pathname || '').replace(/^\//, '').trim();
    const targetDb = sanitizeDb(rawPathDb || TIDB_DATABASE);
    cfg = {
      host: u.hostname,
      port: Number(u.port || 4000),
      user: decodeURIComponent(u.username || ''),
      password: decodeURIComponent(u.password || ''),
      database: targetDb,
      waitForConnections: true,
      connectionLimit: 5,
      maxAllowedPacket: 16 * 1024 * 1024,
      ssl: disableSsl ? undefined : { minVersion: 'TLSv1.2', rejectUnauthorized: true }
    };
  } else {
    const disableSsl = process.env.TIDB_SSL === 'false';
    cfg = {
      host: TIDB_HOST,
      port: TIDB_PORT,
      user: TIDB_USER,
      password: TIDB_PASSWORD,
      database: sanitizeDb(TIDB_DATABASE),
      waitForConnections: true,
      connectionLimit: 5,
      maxAllowedPacket: 16 * 1024 * 1024,
      ssl: disableSsl ? undefined : { minVersion: 'TLSv1.2', rejectUnauthorized: true }
    };
  }
  tidbPool = mysql.createPool(cfg);
  return tidbPool;
}

async function ensureTidbPdfTable() {
  const pool = getTidbPool();
  if (!pool) throw new Error('TiDB Cloud is not configured (set TIDB_URL or TIDB_HOST/TIDB_USER/TIDB_PASSWORD).');
  if (tidbSchemaReady) return pool;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS expense_pdfs (
      id VARCHAR(64) PRIMARY KEY,
      sha256 VARCHAR(64) NOT NULL,
      file_name VARCHAR(255) NOT NULL,
      channel VARCHAR(64) NOT NULL DEFAULT '',
      mime_type VARCHAR(100) NOT NULL DEFAULT 'application/pdf',
      size_bytes INT NOT NULL DEFAULT 0,
      pdf_data LONGBLOB NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_expense_pdf_sha256 (sha256)
    )
  `);
  tidbSchemaReady = true;
  return pool;
}

async function saveExpensePdfToTidb({ fileName, channel, base64 }) {
  const cleanB64 = String(base64 || '').replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!cleanB64) throw new Error('Empty PDF payload.');
  const buf = Buffer.from(cleanB64, 'base64');
  if (!buf.length) throw new Error('Invalid PDF data.');
  if (buf.length > MAX_PDF_BYTES) {
    throw new Error('PDF file exceeds 12 MB storage limit (' + (buf.length / (1024 * 1024)).toFixed(1) + ' MB).');
  }
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const id = 'pdf_' + sha256.slice(0, 24);
  const safeName = String(fileName || 'expense.pdf').replace(/[^\w.\-() ]+/g, '_').slice(0, 240) || 'expense.pdf';
  const safeChannel = String(channel || '').trim().slice(0, 60);

  const pool = await ensureTidbPdfTable();
  await pool.query(
    `INSERT INTO expense_pdfs (id, sha256, file_name, channel, mime_type, size_bytes, pdf_data)
     VALUES (?, ?, ?, ?, 'application/pdf', ?, ?)
     ON DUPLICATE KEY UPDATE file_name = VALUES(file_name), channel = VALUES(channel)`,
    [id, sha256, safeName, safeChannel, buf.length, buf]
  );
  return {
    ok: true,
    id,
    sha256,
    fileName: safeName,
    sizeBytes: buf.length,
    viewUrl: '/api/expense-pdf/' + id,
    downloadUrl: '/api/expense-pdf/' + id + '?download=1'
  };
}

async function getExpensePdfFromTidb(id) {
  const pool = await ensureTidbPdfTable();
  const [rows] = await pool.query(
    'SELECT id, file_name, mime_type, size_bytes, pdf_data FROM expense_pdfs WHERE id = ? LIMIT 1',
    [id]
  );
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

function getClientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function checkRateLimit(ip, bucket, maxReq, windowMs) {
  const now = Date.now();
  const key = bucket + ':' + ip;
  let rec = rateBuckets.get(key);
  if (!rec || now >= rec.resetAt) {
    rec = { count: 0, resetAt: now + windowMs };
  }
  rec.count += 1;
  rateBuckets.set(key, rec);

  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (now >= v.resetAt) rateBuckets.delete(k);
    }
  }
  return rec.count <= maxReq;
}

function sendJson(res, status, obj, req) {
  const payload = JSON.stringify(obj);
  const headers = Object.assign({}, SECURITY_HEADERS, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  const ae = req && req.headers ? String(req.headers['accept-encoding'] || '') : '';
  if (payload.length > 1024 && ae.includes('gzip')) {
    zlib.gzip(Buffer.from(payload, 'utf8'), (err, gz) => {
      if (err) {
        res.writeHead(status, headers);
        res.end(payload);
        return;
      }
      headers['Content-Encoding'] = 'gzip';
      headers['Vary'] = 'Accept-Encoding';
      res.writeHead(status, headers);
      res.end(gz);
    });
    return;
  }
  res.writeHead(status, headers);
  res.end(payload);
}

function isAllowedGasUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:' && (u.hostname === 'script.google.com' || u.hostname === 'script.googleusercontent.com');
  } catch (e) {
    return false;
  }
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// ============================================================
// SUPABASE REST CLIENT (ZERO-DEPENDENCY, POOLED VIA POSTGREST)
// ============================================================
async function sbRequest(method, pathAndQuery, body, extraHeaders) {
  const url = SUPABASE_URL + pathAndQuery;
  const baseHeaders = {
    'apikey': SUPABASE_SERVICE_ROLE_KEY,
    'Content-Type': 'application/json'
  };
  if (!SUPABASE_SERVICE_ROLE_KEY.startsWith('sb_secret_')) {
    baseHeaders['Authorization'] = 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY;
  }
  const headers = Object.assign(baseHeaders, extraHeaders || {});

  const res = await fetch(url, {
    method: method,
    headers: headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (e) {
      data = text;
    }
  }

  if (!res.ok) {
    const msg = (data && (data.message || data.error_description || data.error || data.hint)) || ('Supabase HTTP ' + res.status);
    throw new Error(msg);
  }

  let totalCount = null;
  const contentRange = res.headers.get('content-range');
  if (contentRange && contentRange.indexOf('/') >= 0) {
    const rawTotal = contentRange.split('/')[1];
    const parsed = Number(rawTotal);
    if (Number.isFinite(parsed)) totalCount = parsed;
  }

  return { data, totalCount };
}

async function getSettingValue(key, fallback) {
  const q = '/rest/v1/app_settings?key=eq.' + encodeURIComponent(key) + '&select=value';
  const { data } = await sbRequest('GET', q);
  if (Array.isArray(data) && data.length > 0 && data[0].value !== undefined) {
    return data[0].value;
  }
  return fallback;
}

async function getSettingsMap(keys) {
  const inList = keys.map(k => '"' + String(k).replace(/"/g, '') + '"').join(',');
  const q = '/rest/v1/app_settings?key=in.(' + encodeURIComponent(inList) + ')&select=key,value';
  const { data } = await sbRequest('GET', q);
  const out = {};
  (data || []).forEach(row => {
    if (row && row.key) out[row.key] = row.value;
  });
  return out;
}

async function setSettingValue(key, value, updatedBy) {
  await sbRequest(
    'POST',
    '/rest/v1/app_settings?on_conflict=key',
    [{
      key: String(key),
      value: value,
      updated_at: new Date().toISOString(),
      updated_by: String(updatedBy || '')
    }],
    { 'Prefer': 'resolution=merge-duplicates,return=minimal' }
  );
}

// ============================================================
// CRYPTO, PASSWORD HASHING & SESSION TOKENS
// ============================================================
function constantTimeEquals(a, b) {
  const b1 = Buffer.from(String(a === undefined || a === null ? '' : a), 'utf8');
  const b2 = Buffer.from(String(b === undefined || b === null ? '' : b), 'utf8');
  if (b1.length !== b2.length) return false;
  return crypto.timingSafeEqual(b1, b2);
}

function hashPassword(password, salt) {
  const derived = crypto.scryptSync(String(password || ''), String(salt || ''), 64).toString('hex');
  return 'scrypt:' + derived;
}

function hashLegacyGasPassword(password, salt) {
  let digest = crypto.createHash('sha256')
    .update('LUAAK_PW_V1:' + String(salt || '') + ':' + String(password || ''), 'utf8')
    .digest();
  for (let i = 0; i < 99; i++) {
    digest = crypto.createHash('sha256').update(digest).digest();
  }
  return digest.toString('hex');
}

function verifyPasswordHash(password, salt, expectedHash) {
  if (!password || !salt || !expectedHash) return false;
  if (String(expectedHash).startsWith('scrypt:')) {
    return constantTimeEquals(hashPassword(password, salt), expectedHash);
  }
  return constantTimeEquals(hashLegacyGasPassword(password, salt), expectedHash);
}

async function getSigningKey() {
  if (cachedSigningKey) return cachedSigningKey;
  const stored = await getSettingValue('session_signing_key', null);
  if (stored && typeof stored.key === 'string' && stored.key.length >= 32) {
    cachedSigningKey = stored.key;
    return cachedSigningKey;
  }
  const fresh = crypto.randomBytes(48).toString('hex');
  await setSettingValue('session_signing_key', { key: fresh }, 'system');
  cachedSigningKey = fresh;
  return cachedSigningKey;
}

function toBase64Url(bufOrStr) {
  const b = Buffer.isBuffer(bufOrStr) ? bufOrStr : Buffer.from(String(bufOrStr), 'utf8');
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64) {
  const pad = b64.length % 4;
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/') + (pad ? '===='.slice(pad) : '');
  return Buffer.from(norm, 'base64').toString('utf8');
}

async function signSessionToken(email, role) {
  const now = Date.now();
  const payloadObj = {
    email: String(email || ''),
    role: String(role || 'User'),
    iat: now,
    exp: now + SESSION_TTL_MS,
    jti: crypto.randomUUID().slice(0, 8)
  };
  const payloadB64 = toBase64Url(JSON.stringify(payloadObj));
  const key = await getSigningKey();
  const sig = crypto.createHmac('sha256', key).update(payloadB64).digest();
  return payloadB64 + '.' + toBase64Url(sig);
}

async function verifySessionToken(token) {
  const raw = String(token || '').trim();
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const payloadB64 = raw.substring(0, dot);
  const sigB64 = raw.substring(dot + 1);
  if (!payloadB64 || !sigB64) return null;

  const key = await getSigningKey();
  const expectedSig = toBase64Url(crypto.createHmac('sha256', key).update(payloadB64).digest());
  if (!constantTimeEquals(sigB64, expectedSig)) return null;

  try {
    const claims = JSON.parse(fromBase64Url(payloadB64));
    if (!claims || typeof claims !== 'object') return null;
    if (!claims.exp || Number(claims.exp) <= Date.now()) return null;
    return claims;
  } catch (e) {
    return null;
  }
}

// ============================================================
// USER ACCESS, SECURITY & PERMISSIONS
// ============================================================
function normalizeSecuritySettings(raw) {
  if (!raw || typeof raw !== 'object') {
    return { requireLogin: false, masterPassHash: '', masterPassSalt: '', requireApiSecret: false };
  }
  return {
    requireLogin: !!raw.requireLogin,
    masterPassHash: String(raw.masterPassHash || ''),
    masterPassSalt: String(raw.masterPassSalt || ''),
    requireApiSecret: !!raw.requireApiSecret
  };
}

function getPublicSecuritySettings(sec) {
  return {
    requireLogin: !!sec.requireLogin,
    hasMasterPassword: !!(sec.masterPassHash && sec.masterPassSalt),
    requireApiSecret: !!sec.requireApiSecret,
    hasApiSecret: !!ENV_GAS_SECRET
  };
}

function normalizeUserRow(u, existingMatch) {
  if (!u || typeof u !== 'object') return null;
  const email = String(u.email || '').trim().toLowerCase();
  if (!email || email.indexOf('@') < 1) return null;
  const role = USER_ROLES.indexOf(u.role) >= 0 ? u.role : 'User';
  const rawTabs = Array.isArray(u.allowedTabs) ? u.allowedTabs : (Array.isArray(u.allowed_tabs) ? u.allowed_tabs : []);
  const rawActions = Array.isArray(u.allowedActions) ? u.allowedActions : (Array.isArray(u.allowed_actions) ? u.allowed_actions : []);

  const allowedTabs = role === 'Super Admin' ? APP_TABS.slice() : rawTabs.filter(t => APP_TABS.indexOf(t) >= 0);
  const allowedActions = role === 'Super Admin' ? APP_ACTIONS.slice() : rawActions.filter(a => APP_ACTIONS.indexOf(a) >= 0);

  let passHash = String((existingMatch && existingMatch.pass_hash) || u.pass_hash || u.passHash || '');
  let passSalt = String((existingMatch && existingMatch.pass_salt) || u.pass_salt || u.passSalt || '');

  if (u.clearPassword) {
    passHash = '';
    passSalt = '';
  } else if (typeof u.newPassword === 'string' && u.newPassword.length > 0) {
    if (u.newPassword.length < 6) {
      throw new Error('Password for ' + email + ' must be at least 6 characters.');
    }
    passSalt = crypto.randomUUID();
    passHash = hashPassword(u.newPassword, passSalt);
  }

  return {
    email,
    role,
    allowed_tabs: allowedTabs,
    allowed_actions: allowedActions,
    pass_hash: passHash,
    pass_salt: passSalt
  };
}

function sanitizeUsersForClient(users) {
  return (users || []).map(u => ({
    email: u.email,
    role: u.role,
    allowedTabs: Array.isArray(u.allowed_tabs) ? u.allowed_tabs.slice() : [],
    allowedActions: Array.isArray(u.allowed_actions) ? u.allowed_actions.slice() : [],
    hasPassword: !!(u.pass_hash && u.pass_salt)
  }));
}

async function getAllAppUsers() {
  const { data } = await sbRequest('GET', '/rest/v1/app_users?select=*&order=id.asc');
  return Array.isArray(data) ? data : [];
}

function resolveUserPermissions(users, email, sec) {
  const hasSecurityLock = !!(sec.requireLogin || (sec.masterPassHash && sec.masterPassSalt));

  if (!users || users.length === 0) {
    if (hasSecurityLock && !email) {
      return {
        email: '',
        role: 'Unauthorized',
        authorized: false,
        isUnconfigured: false,
        canManageUsers: false,
        allowedTabs: [],
        allowedActions: []
      };
    }
    return {
      email: email === '__workspace_admin__' || email === '__setup__' ? '' : (email || ''),
      role: 'Super Admin',
      authorized: true,
      isUnconfigured: !hasSecurityLock,
      canManageUsers: true,
      allowedTabs: APP_TABS.slice(),
      allowedActions: APP_ACTIONS.slice()
    };
  }

  const match = email ? users.find(u => u.email === email) : null;
  if (!match) {
    return {
      email: email || '',
      role: 'Unauthorized',
      authorized: false,
      isUnconfigured: false,
      canManageUsers: false,
      allowedTabs: [],
      allowedActions: []
    };
  }

  const isSuper = match.role === 'Super Admin';
  const tabs = Array.isArray(match.allowed_tabs) ? match.allowed_tabs : [];
  const actions = Array.isArray(match.allowed_actions) ? match.allowed_actions : [];
  return {
    email: match.email,
    role: match.role,
    authorized: true,
    isUnconfigured: false,
    canManageUsers: isSuper,
    allowedTabs: isSuper ? APP_TABS.slice() : tabs.slice(),
    allowedActions: isSuper ? APP_ACTIONS.slice() : actions.slice()
  };
}

function hasPermAction(perms, action) {
  if (!perms || !perms.authorized) return false;
  if (perms.role === 'Super Admin') return true;
  return Array.isArray(perms.allowedActions) && perms.allowedActions.indexOf(action) >= 0;
}

function canViewCollection(perms, collectionName) {
  if (!perms || !perms.authorized) return false;
  if (perms.role === 'Super Admin') return true;
  const allowedTabs = Array.isArray(perms.allowedTabs) ? perms.allowedTabs : [];
  const viewTabs = COLLECTION_VIEW_TABS[collectionName] || [];
  return viewTabs.some(t => allowedTabs.indexOf(t) >= 0);
}

function assertAuthorizedForFn(fn, a, perms) {
  if (!perms || !perms.authorized) {
    throw new Error('Authentication required: Unauthorized access. Please sign in.');
  }
  if (fn === 'saveUserAccessSettings' || fn === 'saveSecuritySettings') {
    if (!perms.canManageUsers) throw new Error('Permission denied: Super Admin access required.');
    return;
  }
  if (fn === 'clearCollectionDataCompletely' || fn === 'clearAllDataCompletely') {
    if (!hasPermAction(perms, 'clearData')) throw new Error('Permission denied: Clear Data permission required.');
    return;
  }
  if (fn === 'connectChannelSheet' || fn === 'connectTabSheet' || fn === 'saveHeaderMappings' || fn === 'saveChannelSettings') {
    if (!hasPermAction(perms, 'manageSettings')) throw new Error('Permission denied: Settings management permission required.');
    return;
  }
  if (fn === 'syncDeletionsFromSheets' || fn === 'syncTabSheetNow' || fn === 'syncRawRowsToSheet' ||
      fn === 'syncPaymentSheetChunk' || fn === 'syncRawPaymentsStage1' || fn === 'syncPaymentsFromSheetWithMapping' ||
      fn === 'saveFlipkartReviewQueue' || fn === 'uploadPdfToDrive' || fn === 'syncThreeBankSources') {
    if (!hasPermAction(perms, 'syncSheets') && !hasPermAction(perms, 'upload') && !hasPermAction(perms, 'bankReco')) {
      throw new Error('Permission denied: Sync / Upload permission required.');
    }
    return;
  }
  if (fn === 'saveCollectionChunk') {
    const coll = a[0];
    if (coll === 'BankReco') {
      if (!hasPermAction(perms, 'bankReco') && !hasPermAction(perms, 'upload')) {
        throw new Error('Permission denied: Bank Reco permission required.');
      }
    } else if (coll === 'Sales') {
      if (!hasPermAction(perms, 'upload') && !hasPermAction(perms, 'updateStatus')) {
        throw new Error('Permission denied: Upload or Status Update permission required.');
      }
    } else if (!hasPermAction(perms, 'upload')) {
      throw new Error('Permission denied: Upload permission required.');
    }
    return;
  }
  if (fn === 'loadCollectionChunk' || fn === 'getCollectionBounds' || fn === 'loadCollectionCursor') {
    if (!canViewCollection(perms, a[0])) {
      throw new Error('Permission denied: You do not have access to ' + a[0] + '.');
    }
    return;
  }
  if (fn === 'getPaymentAdviceSummary') {
    if (!canViewCollection(perms, 'PaymentAdvice')) {
      throw new Error('Permission denied: You do not have access to Bank VS Payment Advice.');
    }
  }
}

// ============================================================
// AUTH RATE LIMITS & EMAIL OTP
// ============================================================
async function checkAuthRateLimitDb(email) {
  const keys = ['__all__'];
  if (email) keys.push('user:' + email);
  const inList = keys.map(k => '"' + k.replace(/"/g, '') + '"').join(',');
  const { data } = await sbRequest('GET', '/rest/v1/auth_rate_limits?bucket_key=in.(' + encodeURIComponent(inList) + ')&select=*');
  const now = Date.now();
  let globalCount = 0;
  let userCount = 0;
  (data || []).forEach(r => {
    if (new Date(r.expires_at).getTime() <= now) return;
    if (r.bucket_key === '__all__') globalCount = Number(r.fail_count || 0);
    else userCount = Number(r.fail_count || 0);
  });
  if (globalCount >= 20 || userCount >= 8) {
    throw new Error('Too many failed login attempts. Please wait 5 minutes and try again.');
  }
}

async function recordAuthFailureDb(email) {
  const keys = ['__all__'];
  if (email) keys.push('user:' + email);
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const inList = keys.map(k => '"' + k.replace(/"/g, '') + '"').join(',');
  const { data } = await sbRequest('GET', '/rest/v1/auth_rate_limits?bucket_key=in.(' + encodeURIComponent(inList) + ')&select=*');
  const existing = {};
  const now = Date.now();
  (data || []).forEach(r => {
    if (new Date(r.expires_at).getTime() > now) existing[r.bucket_key] = Number(r.fail_count || 0);
  });
  const rows = keys.map(k => ({
    bucket_key: k,
    fail_count: (existing[k] || 0) + 1,
    expires_at: expiresAt
  }));
  await sbRequest('POST', '/rest/v1/auth_rate_limits?on_conflict=bucket_key', rows, { 'Prefer': 'resolution=merge-duplicates,return=minimal' });
}

async function clearAuthFailuresDb(email) {
  if (!email) return;
  await sbRequest('DELETE', '/rest/v1/auth_rate_limits?bucket_key=eq.' + encodeURIComponent('user:' + email));
}

async function resolveOtpRecipient(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || cleanEmail.indexOf('@') < 1) {
    throw new Error('Please enter a valid email address.');
  }
  const users = await getAllAppUsers();
  if (users.length > 0) {
    const matched = users.find(u => u.email === cleanEmail);
    if (!matched) throw new Error('This email is not registered in User Access.');
    return { kind: 'user', email: cleanEmail, user: matched, users };
  }
  return { kind: 'workspace', email: cleanEmail, users };
}

async function requestEmailOtp(email, purpose) {
  if (!RESEND_API_KEY) {
    throw new Error('Email OTP on Render requires RESEND_API_KEY env var. Please sign in with your password or contact your Super Admin.');
  }
  const info = await resolveOtpRecipient(email);
  const code = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomUUID();
  const codeHash = hashPassword(code, salt);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  await sbRequest('POST', '/rest/v1/auth_otps?on_conflict=email', [{
    email: info.email,
    code_hash: codeHash,
    salt: salt,
    purpose: String(purpose || 'login'),
    attempts: 0,
    expires_at: expiresAt
  }], { 'Prefer': 'resolution=merge-duplicates,return=minimal' });

  const mailRes = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + RESEND_API_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: RESEND_FROM_EMAIL,
      to: [info.email],
      subject: 'Luaak Control Center - Verification OTP (' + code + ')',
      text: 'Your Luaak Control Center OTP is: ' + code + '\nValid for 10 minutes. Do not share this code.'
    })
  });
  if (!mailRes.ok) {
    throw new Error('Failed to send OTP email (HTTP ' + mailRes.status + ').');
  }
  return { ok: true, email: info.email, message: 'OTP sent to ' + info.email + ' (valid for 10 minutes).' };
}

async function verifyOtpRecord(email, otp) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const code = String(otp || '').trim();
  if (!/^\d{6}$/.test(code)) throw new Error('Please enter a valid 6-digit OTP.');

  const { data } = await sbRequest('GET', '/rest/v1/auth_otps?email=eq.' + encodeURIComponent(cleanEmail) + '&select=*');
  if (!data || !data.length) throw new Error('OTP expired or not found. Please request a new OTP.');
  const rec = data[0];
  if (new Date(rec.expires_at).getTime() <= Date.now()) {
    await sbRequest('DELETE', '/rest/v1/auth_otps?email=eq.' + encodeURIComponent(cleanEmail));
    throw new Error('OTP expired. Please request a new OTP.');
  }
  if (Number(rec.attempts || 0) >= 5) {
    await sbRequest('DELETE', '/rest/v1/auth_otps?email=eq.' + encodeURIComponent(cleanEmail));
    throw new Error('Too many wrong OTP attempts. Please request a new OTP.');
  }
  if (!verifyPasswordHash(code, rec.salt, rec.code_hash)) {
    await sbRequest('PATCH', '/rest/v1/auth_otps?email=eq.' + encodeURIComponent(cleanEmail), {
      attempts: Number(rec.attempts || 0) + 1
    });
    throw new Error('Invalid OTP code.');
  }
  await sbRequest('DELETE', '/rest/v1/auth_otps?email=eq.' + encodeURIComponent(cleanEmail));
  return true;
}

// ============================================================
// COLLECTION DATA OPERATIONS (SUPABASE POSTGRES)
// ============================================================
function getDefaultChannelSettings() {
  const out = {};
  DEFAULT_CHANNELS.forEach(c => { out[c] = true; });
  return out;
}

async function getActiveBatches() {
  const val = await getSettingValue('active_batches', {});
  return (val && typeof val === 'object') ? val : {};
}

function buildCollectionRestBase_(name, batchId) {
  if (name === 'Expenses') {
    return '/rest/v1/expenses?batch_id=eq.' + encodeURIComponent(batchId || '');
  }
  return '/rest/v1/collection_items?collection=eq.' + encodeURIComponent(name) +
    '&batch_id=eq.' + encodeURIComponent(batchId || '');
}

async function fetchCollectionSlice(name, batchId, offset, limit, knownTotal) {
  const startOffset = Number(offset) || 0;
  const target = Math.max(1, Number(limit) || 2000);
  const baseQ = buildCollectionRestBase_(name, batchId);

  if (knownTotal !== undefined && knownTotal !== null) {
    const remaining = Math.max(0, Math.min(target, knownTotal - startOffset));
    if (remaining === 0) return { items: [], total: knownTotal };
    const offsets = [];
    for (let cur = startOffset; cur < startOffset + remaining; cur += POSTGREST_PAGE_LIMIT) {
      offsets.push(cur);
    }
    const pageResults = new Array(offsets.length);
    for (let i = 0; i < offsets.length; i += 5) {
      const batch = offsets.slice(i, i + 5);
      await Promise.all(batch.map(async (off, bIdx) => {
        const step = Math.min(POSTGREST_PAGE_LIMIT, startOffset + remaining - off);
        const q = baseQ + '&select=data&order=row_order.asc,id.asc&offset=' + off + '&limit=' + step;
        const { data } = await sbRequest('GET', q);
        pageResults[i + bIdx] = Array.isArray(data) ? data.map(r => r && r.data).filter(Boolean) : [];
      }));
    }
    const items = [].concat(...pageResults);
    return { items, total: knownTotal };
  }

  // Unknown total: fetch first page with exact count, then remaining pages in parallel
  const firstStep = Math.min(POSTGREST_PAGE_LIMIT, target);
  const firstQ = baseQ + '&select=data&order=row_order.asc,id.asc&offset=' + startOffset + '&limit=' + firstStep;
  const { data: firstData, totalCount } = await sbRequest('GET', firstQ, undefined, { 'Prefer': 'count=exact' });
  const firstItems = Array.isArray(firstData) ? firstData.map(r => r && r.data).filter(Boolean) : [];
  const total = totalCount !== null ? totalCount : (startOffset + firstItems.length);

  if (firstItems.length < firstStep || firstItems.length >= target || startOffset + firstItems.length >= total) {
    return { items: firstItems, total };
  }

  const maxEnd = Math.min(startOffset + target, total);
  const offsets = [];
  for (let cur = startOffset + firstItems.length; cur < maxEnd; cur += POSTGREST_PAGE_LIMIT) {
    offsets.push(cur);
  }
  const restPages = new Array(offsets.length);
  for (let i = 0; i < offsets.length; i += 5) {
    const batch = offsets.slice(i, i + 5);
    await Promise.all(batch.map(async (off, bIdx) => {
      const step = Math.min(POSTGREST_PAGE_LIMIT, maxEnd - off);
      const q = baseQ + '&select=data&order=row_order.asc,id.asc&offset=' + off + '&limit=' + step;
      const { data } = await sbRequest('GET', q);
      restPages[i + bIdx] = Array.isArray(data) ? data.map(r => r && r.data).filter(Boolean) : [];
    }));
  }
  return { items: firstItems.concat(...restPages), total };
}

async function fetchAllCollectionItems(name, batchId) {
  const out = [];
  let offset = 0;
  while (true) {
    const { items, total } = await fetchCollectionSlice(name, batchId, offset, 5000);
    if (!items.length) break;
    items.forEach(it => out.push(it));
    offset += items.length;
    if (offset >= total) break;
  }
  return out;
}

async function loadMetaForCaller(callerEmail) {
  const [settingsMap, users] = await Promise.all([
    getSettingsMap(['channel_settings', 'channel_sheets', 'tab_sheets', 'header_mappings', 'security_settings']),
    getAllAppUsers()
  ]);
  const sec = normalizeSecuritySettings(settingsMap.security_settings);
  const perms = resolveUserPermissions(users, callerEmail, sec);
  const meta = {
    channelSettings: settingsMap.channel_settings || getDefaultChannelSettings(),
    channelSheets: settingsMap.channel_sheets || {},
    tabSheets: settingsMap.tab_sheets || {},
    headerMappings: settingsMap.header_mappings || null,
    userPermissions: perms
  };
  if (perms.canManageUsers) {
    meta.userAccessSettings = { users: sanitizeUsersForClient(users) };
    meta.securitySettings = getPublicSecuritySettings(sec);
  }
  return meta;
}

async function loadInitialBundleForCaller(callerEmail) {
  const [meta, activeBatches] = await Promise.all([
    loadMetaForCaller(callerEmail),
    getActiveBatches()
  ]);
  const perms = meta.userPermissions;
  const { data: countRows } = await sbRequest('POST', '/rest/v1/rpc/get_collection_counts', { p_batches: activeBatches });
  const countMap = {};
  (countRows || []).forEach(r => { if (r && r.collection) countMap[r.collection] = Number(r.total || 0); });

  const priorityOrder = ['Sales', 'Returns', 'Products', 'Payments', 'Expenses', 'RateCards', 'PurchaseOrders', 'BankDetails', 'PaymentAdvice', 'BankReco'];
  const data = {};
  const complete = {};
  const totals = {};
  let rowsLoaded = 0;
  const toFetch = [];

  for (let i = 0; i < priorityOrder.length; i++) {
    const name = priorityOrder[i];
    if (!canViewCollection(perms, name)) {
      totals[name] = 0;
      data[name] = [];
      complete[name] = true;
      continue;
    }
    const total = countMap[name] || 0;
    if (total === 0) {
      totals[name] = 0;
      data[name] = [];
      complete[name] = true;
    } else if (rowsLoaded + total <= MAX_BUNDLE_ROWS) {
      rowsLoaded += total;
      toFetch.push({ name, total });
    } else {
      totals[name] = total;
      complete[name] = false;
    }
  }

  await Promise.all(toFetch.map(async entry => {
    const slice = await fetchCollectionSlice(entry.name, activeBatches[entry.name] || '', 0, entry.total, entry.total);
    totals[entry.name] = slice.items.length;
    data[entry.name] = slice.items;
    complete[entry.name] = true;
  }));

  return { meta, data, complete, totals };
}

async function getCollectionBounds(name) {
  if (COLLECTIONS.indexOf(name) < 0) throw new Error('Unknown collection: ' + name);
  const activeBatches = await getActiveBatches();
  const batchId = activeBatches[name] || '';
  const { data } = name === 'Expenses'
    ? await sbRequest('POST', '/rest/v1/rpc/get_expenses_id_bounds', { p_batch_id: batchId })
    : await sbRequest('POST', '/rest/v1/rpc/get_collection_id_bounds', { p_collection: name, p_batch_id: batchId });
  const row = Array.isArray(data) && data[0] ? data[0] : { min_id: null, max_id: null, total: 0 };
  return {
    collection: name,
    batchId: batchId,
    minId: row.min_id !== null && row.min_id !== undefined ? Number(row.min_id) : 0,
    maxId: row.max_id !== null && row.max_id !== undefined ? Number(row.max_id) : 0,
    total: Number(row.total || 0)
  };
}

async function loadCollectionCursor(name, batchId, afterId, maxId, limit) {
  if (COLLECTIONS.indexOf(name) < 0) throw new Error('Unknown collection: ' + name);
  let resolvedBatch = batchId;
  if (resolvedBatch === undefined || resolvedBatch === null) {
    const activeBatches = await getActiveBatches();
    resolvedBatch = activeBatches[name] || '';
  }
  const cleanLimit = Math.max(1, Math.min(Number(limit) || 10000, 10000));
  const { data } = name === 'Expenses'
    ? await sbRequest('POST', '/rest/v1/rpc/get_expenses_cursor_page', {
        p_batch_id: String(resolvedBatch || ''),
        p_after_id: Number(afterId || 0),
        p_max_id: (maxId !== undefined && maxId !== null && maxId !== '') ? Number(maxId) : null,
        p_limit: cleanLimit
      })
    : await sbRequest('POST', '/rest/v1/rpc/get_collection_cursor_page', {
        p_collection: name,
        p_batch_id: String(resolvedBatch || ''),
        p_after_id: Number(afterId || 0),
        p_max_id: (maxId !== undefined && maxId !== null && maxId !== '') ? Number(maxId) : null,
        p_limit: cleanLimit
      });
  return {
    items: (data && Array.isArray(data.items)) ? data.items : [],
    lastId: Number((data && data.last_id) || afterId || 0),
    count: Number((data && data.count) || 0)
  };
}

async function loadCollectionChunk(name, offset, limit) {
  if (COLLECTIONS.indexOf(name) < 0) throw new Error('Unknown collection: ' + name);
  const activeBatches = await getActiveBatches();
  const batchId = activeBatches[name] || '';
  const cleanOffset = Math.max(0, Number(offset) || 0);
  const cleanLimit = Math.max(1, Math.min(Number(limit) || 5000, 10000));
  const res = await fetchCollectionSlice(name, batchId, cleanOffset, cleanLimit);
  return {
    items: res.items,
    total: res.total,
    next: cleanOffset + res.items.length
  };
}

async function cleanupOldBatchRows(name, keepBatchId) {
  const table = name === 'Expenses' ? 'expenses' : 'collection_items';
  const collFilter = name === 'Expenses' ? '' : ('collection=eq.' + encodeURIComponent(name) + '&');
  for (let round = 0; round < 100; round++) {
    const q = '/rest/v1/' + table + '?' + collFilter +
      'batch_id=neq.' + encodeURIComponent(keepBatchId) +
      '&select=id&order=id.asc&offset=9999&limit=1';
    const { data } = await sbRequest('GET', q);
    if (Array.isArray(data) && data.length > 0 && data[0].id) {
      await sbRequest(
        'DELETE',
        '/rest/v1/' + table + '?' + collFilter +
        'batch_id=neq.' + encodeURIComponent(keepBatchId) +
        '&id=lte.' + Number(data[0].id)
      );
    } else {
      await sbRequest(
        'DELETE',
        '/rest/v1/' + table + '?' + collFilter +
        'batch_id=neq.' + encodeURIComponent(keepBatchId)
      );
      break;
    }
  }
}

async function saveCollectionChunk(name, items, isFirst, isLast, callerEmail) {
  if (COLLECTIONS.indexOf(name) < 0) throw new Error('Unknown collection: ' + name);
  const list = Array.isArray(items) ? items : [];
  const isExp = (name === 'Expenses');
  const tablePath = isExp ? '/rest/v1/expenses' : '/rest/v1/collection_items';

  let state = pendingUploadBatches.get(name);
  if (isFirst || !state) {
    state = { batchId: crypto.randomUUID(), rowOffset: 0 };
    pendingUploadBatches.set(name, state);
  }

  const subBatches = [];
  for (let i = 0; i < list.length; i += 1000) {
    subBatches.push(list.slice(i, i + 1000).map((item, idx) => {
      const rowObj = {
        channel: String((item && item.channel) || ''),
        batch_id: state.batchId,
        row_order: state.rowOffset + i + idx,
        data: item || {}
      };
      if (!isExp) rowObj.collection = name;
      return rowObj;
    }));
  }
  for (let i = 0; i < subBatches.length; i += 2) {
    await Promise.all(subBatches.slice(i, i + 2).map(batch =>
      sbRequest('POST', tablePath, batch, { 'Prefer': 'return=minimal' })
    ));
  }
  state.rowOffset += list.length;

  if (isLast) {
    const activeBatches = await getActiveBatches();
    activeBatches[name] = state.batchId;
    await setSettingValue('active_batches', activeBatches, callerEmail);
    pendingUploadBatches.delete(name);
    cleanupOldBatchRows(name, state.batchId).catch(() => {});
  }
  return { ok: true };
}

async function clearCollectionDataCompletely(name, callerEmail) {
  if (COLLECTIONS.indexOf(name) < 0) throw new Error('Unknown collection: ' + name);
  const activeBatches = await getActiveBatches();
  activeBatches[name] = crypto.randomUUID();
  await setSettingValue('active_batches', activeBatches, callerEmail);
  if (name === 'Expenses') {
    await sbRequest('DELETE', '/rest/v1/expenses?id=gt.0');
  } else {
    await sbRequest('DELETE', '/rest/v1/collection_items?collection=eq.' + encodeURIComponent(name));
  }
  return { ok: true, cleared: name };
}

async function clearAllDataCompletely(callerEmail) {
  await setSettingValue('active_batches', {}, callerEmail);
  await Promise.all([
    sbRequest('DELETE', '/rest/v1/collection_items?id=gt.0'),
    sbRequest('DELETE', '/rest/v1/expenses?id=gt.0')
  ]);
  return { ok: true };
}

// ============================================================
// PAYMENT ADVICE GROUPING (SERVER-SIDE PARITY WITH CODE.GS)
// ============================================================
function parseCleanNumberServer(v) {
  if (typeof v === 'number') return isNaN(v) ? 0 : v;
  const cleaned = String(v === null || v === undefined ? '' : v).replace(/[₹$,%\s]/g, '').trim();
  const n = parseFloat(cleaned);
  return isNaN(n) ? 0 : n;
}

function extractAdviceSummaryFields(item) {
  if (!item || typeof item !== 'object') return { paymentId: '', paymentDate: '', amount: 0, sheetName: 'Sheet1' };
  const keys = Object.keys(item).filter(k => k !== 'channel' && k.charAt(0) !== '_');
  const findByPatterns = patterns => {
    for (const rx of patterns) {
      for (const k of keys) {
        const v = item[k];
        if (v !== undefined && v !== null && String(v).trim() !== '' && rx.test(k)) return v;
      }
    }
    return '';
  };

  const paymentIdRaw = item.utr || findByPatterns([
    /^(neft[\s_]*id|neft[\s_]*ref|clearing[\s_]*doc|utr|payment[\s_]*id)$/i,
    /neft[\s_]*id|neft[\s_]*ref|clearing[\s_]*doc|utr[\s_]*(no|number)?|payment[\s_]*id/i,
    /settlement[\s_]*(id|ref)|payout[\s_]*id|advice[\s_]*(no|number)|bank[\s_]*ref/i,
    /ref[\s_]*no|reference[\s_]*no|transaction[\s_]*id|txn[\s_]*id/i
  ]);
  const paymentDateRaw = item.date || findByPatterns([
    /^(payment[\s_]*date|settlement[\s_]*date|payout[\s_]*date|neft[\s_]*date|advice[\s_]*date|clearing[\s_]*date)$/i,
    /payment[\s_]*date|settlement[\s_]*date|payout[\s_]*date|neft[\s_]*date|advice[\s_]*date|clearing[\s_]*date/i,
    /^(txn[\s_]*date|posting[\s_]*date|date)$/i
  ]);
  const amountRaw = (item.amount !== undefined && item.amount !== '') ? item.amount : findByPatterns([
    /bank[\s_]*settlement|settled[\s_]*amount|net[\s_]*settlement|payout[\s_]*amount|net[\s_]*payable|advice[\s_]*amount|settlement[\s_]*amount/i,
    /net[\s_]*amount|clearing[\s_]*amount|payable[\s_]*amount|total[\s_]*settled/i,
    /^(total[\s_]*amount|amount|total)$/i,
    /\bamount\b/i
  ]);

  return {
    paymentId: String(paymentIdRaw || '').trim(),
    paymentDate: String(paymentDateRaw || '').trim(),
    amount: parseCleanNumberServer(amountRaw),
    sheetName: String(item._sheetName || 'Sheet1').trim() || 'Sheet1'
  };
}

async function getPaymentAdviceSummary() {
  const activeBatches = await getActiveBatches();
  const items = await fetchAllCollectionItems('PaymentAdvice', activeBatches.PaymentAdvice || '');
  const groupMap = {};
  const ordered = [];

  items.forEach(item => {
    if (!item || typeof item !== 'object') return;
    const f = extractAdviceSummaryFields(item);
    const ch = String(item.channel || 'Manual').trim() || 'Manual';
    const normId = f.paymentId ? f.paymentId.toUpperCase().replace(/\s+/g, '') : '__BLANK__';
    const key = ch + '||' + normId;
    if (!groupMap[key]) {
      const g = {
        groupKey: key,
        channel: ch,
        paymentId: f.paymentId || '-',
        paymentDate: f.paymentDate || '',
        paymentAmount: 0,
        rowCount: 0,
        sheetNames: []
      };
      groupMap[key] = g;
      ordered.push(g);
    }
    const g = groupMap[key];
    if (!g.paymentDate && f.paymentDate) g.paymentDate = f.paymentDate;
    g.paymentAmount = Number((g.paymentAmount + f.amount).toFixed(2));
    g.rowCount += 1;
    if (g.sheetNames.indexOf(f.sheetName) < 0) g.sheetNames.push(f.sheetName);
  });
  return ordered;
}

// ============================================================
// SUPABASE RPC DISPATCHER
// ============================================================
async function forwardToOptionalGas(targetUrl, fn, args, token) {
  const forwardPayload = {
    fn: fn,
    args: Array.isArray(args) ? args : [],
    token: String(token || '')
  };
  if (ENV_GAS_SECRET) forwardPayload.apiSecret = ENV_GAS_SECRET;

  const upstreamRes = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(forwardPayload),
    redirect: 'follow'
  });
  const text = await upstreamRes.text();
  return JSON.parse(text);
}

async function executeSupabaseApi(fn, args, token, targetGasUrl) {
  const a = Array.isArray(args) ? args : [];

  if (fn === 'ping') {
    return { ok: true, time: new Date().toISOString(), backend: 'supabase' };
  }

  if (fn === 'getAuthStatus') {
    const [secRaw, users] = await Promise.all([
      getSettingValue('security_settings', null),
      getAllAppUsers()
    ]);
    const sec = normalizeSecuritySettings(secRaw);
    let callerEmail = '';
    let authenticated = false;
    if (token) {
      const claims = await verifySessionToken(token);
      if (claims) {
        callerEmail = String(claims.email || '').trim().toLowerCase();
        authenticated = true;
      }
    }
    const perms = authenticated
      ? resolveUserPermissions(users, callerEmail, sec)
      : (!users.length && !sec.requireLogin && !(sec.masterPassHash && sec.masterPassSalt)
          ? resolveUserPermissions(users, '__setup__', sec)
          : { email: '', role: 'Unauthorized', authorized: false, isUnconfigured: false, canManageUsers: false, allowedTabs: [], allowedActions: [] });

    const authRequired = !!(sec.requireLogin || (sec.masterPassHash && sec.masterPassSalt) || users.length > 0);
    return {
      authRequired,
      hasUsers: users.length > 0,
      hasMasterPassword: !!(sec.masterPassHash && sec.masterPassSalt),
      requireLogin: !!sec.requireLogin,
      requireApiSecret: !!sec.requireApiSecret,
      emailOtpSupported: !!RESEND_API_KEY,
      activeGasUser: '',
      authenticated,
      email: perms.email,
      userPermissions: perms,
      securitySettings: getPublicSecuritySettings(sec),
      isGasNative: false,
      backend: 'supabase'
    };
  }

  if (fn === 'authenticateUser') {
    const cleanEmail = String(a[0] || '').trim().toLowerCase();
    const pwd = String(a[1] || '');
    await checkAuthRateLimitDb(cleanEmail);

    const [secRaw, users] = await Promise.all([
      getSettingValue('security_settings', null),
      getAllAppUsers()
    ]);
    const sec = normalizeSecuritySettings(secRaw);
    const hasMaster = !!(sec.masterPassHash && sec.masterPassSalt);

    if (users.length > 0) {
      const matched = cleanEmail ? users.find(u => u.email === cleanEmail) : null;
      if (!matched) {
        await recordAuthFailureDb(cleanEmail);
        throw new Error('Invalid email or password.');
      }
      let valid = false;
      if (matched.pass_hash && matched.pass_salt) {
        valid = verifyPasswordHash(pwd, matched.pass_salt, matched.pass_hash);
      } else if (hasMaster) {
        valid = verifyPasswordHash(pwd, sec.masterPassSalt, sec.masterPassHash);
      } else {
        throw new Error('No password set for this user yet. Ask your Super Admin to set a password in Settings.');
      }
      if (!valid) {
        await recordAuthFailureDb(cleanEmail);
        throw new Error('Invalid email or password.');
      }
      await clearAuthFailuresDb(cleanEmail);
      const tok = await signSessionToken(matched.email, matched.role);
      return { ok: true, token: tok, userPermissions: resolveUserPermissions(users, matched.email, sec) };
    }

    if (hasMaster) {
      if (!verifyPasswordHash(pwd, sec.masterPassSalt, sec.masterPassHash)) {
        await recordAuthFailureDb(cleanEmail || '_master');
        throw new Error('Invalid workspace password.');
      }
      await clearAuthFailuresDb(cleanEmail || '_master');
      const adminId = cleanEmail || '__workspace_admin__';
      const tok = await signSessionToken(adminId, 'Super Admin');
      return { ok: true, token: tok, userPermissions: resolveUserPermissions(users, adminId, sec) };
    }

    if (sec.requireLogin) {
      throw new Error('Login is required, but no Master Password or user password has been configured yet.');
    }

    const setupId = cleanEmail || '__setup__';
    const tok = await signSessionToken(setupId, 'Super Admin');
    return { ok: true, token: tok, userPermissions: resolveUserPermissions(users, setupId, sec) };
  }

  if (fn === 'requestEmailOtp') return await requestEmailOtp(a[0], a[1]);

  if (fn === 'verifyEmailOtpLogin') {
    const cleanEmail = String(a[0] || '').trim().toLowerCase();
    await checkAuthRateLimitDb(cleanEmail);
    const info = await resolveOtpRecipient(cleanEmail);
    try {
      await verifyOtpRecord(cleanEmail, a[1]);
    } catch (err) {
      await recordAuthFailureDb(cleanEmail);
      throw err;
    }
    await clearAuthFailuresDb(cleanEmail);
    const sec = normalizeSecuritySettings(await getSettingValue('security_settings', null));
    const role = info.kind === 'user' ? info.user.role : 'Super Admin';
    const tok = await signSessionToken(cleanEmail, role);
    const perms = info.kind === 'user'
      ? resolveUserPermissions(info.users, cleanEmail, sec)
      : resolveUserPermissions(info.users, '__workspace_admin__', sec);
    return { ok: true, token: tok, userPermissions: perms };
  }

  if (fn === 'resetPasswordWithOtp') {
    const cleanEmail = String(a[0] || '').trim().toLowerCase();
    const pwd = String(a[2] || '');
    if (pwd.length < 6) throw new Error('New password must be at least 6 characters.');
    await checkAuthRateLimitDb(cleanEmail);
    const info = await resolveOtpRecipient(cleanEmail);
    try {
      await verifyOtpRecord(cleanEmail, a[1]);
    } catch (err) {
      await recordAuthFailureDb(cleanEmail);
      throw err;
    }
    await clearAuthFailuresDb(cleanEmail);
    const salt = crypto.randomUUID();
    const hash = hashPassword(pwd, salt);

    if (info.kind === 'user') {
      await sbRequest('PATCH', '/rest/v1/app_users?email=eq.' + encodeURIComponent(cleanEmail), {
        pass_salt: salt,
        pass_hash: hash,
        updated_at: new Date().toISOString()
      });
      const updatedUsers = await getAllAppUsers();
      const sec = normalizeSecuritySettings(await getSettingValue('security_settings', null));
      const tok = await signSessionToken(cleanEmail, info.user.role);
      return {
        ok: true,
        token: tok,
        userPermissions: resolveUserPermissions(updatedUsers, cleanEmail, sec),
        message: 'Password updated successfully.'
      };
    }

    const curSec = normalizeSecuritySettings(await getSettingValue('security_settings', null));
    curSec.requireLogin = true;
    curSec.masterPassSalt = salt;
    curSec.masterPassHash = hash;
    await setSettingValue('security_settings', curSec, cleanEmail);
    const tok = await signSessionToken(cleanEmail, 'Super Admin');
    return {
      ok: true,
      token: tok,
      userPermissions: resolveUserPermissions(info.users, '__workspace_admin__', curSec),
      message: 'Workspace password updated successfully.'
    };
  }

  // Protected endpoints: verify session token
  let callerEmail = '';
  if (token) {
    const claims = await verifySessionToken(token);
    if (!claims) throw new Error('Session expired or invalid. Please log in again.');
    callerEmail = String(claims.email || '').trim().toLowerCase();
  }
  const [secRaw, users] = await Promise.all([
    getSettingValue('security_settings', null),
    getAllAppUsers()
  ]);
  const sec = normalizeSecuritySettings(secRaw);
  const perms = resolveUserPermissions(users, callerEmail, sec);
  assertAuthorizedForFn(fn, a, perms);

  switch (fn) {
    case 'loadMeta':
      return await loadMetaForCaller(callerEmail);

    case 'loadInitialBundle':
      return await loadInitialBundleForCaller(callerEmail);

    case 'getCollectionBounds':
      return await getCollectionBounds(a[0]);

    case 'loadCollectionCursor':
      return await loadCollectionCursor(a[0], a[1], a[2], a[3], a[4]);

    case 'loadCollectionChunk':
      return await loadCollectionChunk(a[0], a[1], a[2]);

    case 'saveCollectionChunk':
      return await saveCollectionChunk(a[0], a[1], !!a[2], !!a[3], callerEmail);

    case 'clearCollectionDataCompletely':
      return await clearCollectionDataCompletely(a[0], callerEmail);

    case 'clearAllDataCompletely':
      return await clearAllDataCompletely(callerEmail);

    case 'saveChannelSettings':
      await setSettingValue('channel_settings', a[0] || {}, callerEmail);
      return { ok: true };

    case 'saveHeaderMappings':
      await setSettingValue('header_mappings', a[0] || {}, callerEmail);
      return { ok: true };

    case 'connectChannelSheet': {
      const ch = String(a[0] || '').trim();
      const rawUrl = String(a[1] || '').trim();
      const configs = await getSettingValue('channel_sheets', {});
      if (!rawUrl) {
        delete configs[ch];
        await setSettingValue('channel_sheets', configs, callerEmail);
        if (isAllowedGasUrl(targetGasUrl)) {
          try { await forwardToOptionalGas(targetGasUrl, fn, args, token); } catch (e) {}
        }
        return { connected: false, channel: ch };
      }
      const m = rawUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
      const sheetId = m ? m[1] : (/^[a-zA-Z0-9-_]{20,}$/.test(rawUrl) ? rawUrl : '');
      if (!sheetId) throw new Error('Invalid Google Sheet URL.');
      const url = 'https://docs.google.com/spreadsheets/d/' + sheetId + '/edit';
      let title = ch + ' Google Sheet';
      if (isAllowedGasUrl(targetGasUrl)) {
        try {
          const gasRes = await forwardToOptionalGas(targetGasUrl, fn, args, token);
          if (gasRes && gasRes.result && gasRes.result.title) title = gasRes.result.title;
        } catch (e) {}
      }
      configs[ch] = { sheetId, url, title, connectedAt: new Date().toISOString() };
      await setSettingValue('channel_sheets', configs, callerEmail);
      return { connected: true, channel: ch, sheetId, url, title };
    }

    case 'connectTabSheet': {
      const coll = String(a[0] || '').trim();
      const rawUrl = String(a[1] || '').trim();
      const tabName = String(a[2] || '').trim();
      const configs = await getSettingValue('tab_sheets', {});
      if (!rawUrl) {
        delete configs[coll];
        await setSettingValue('tab_sheets', configs, callerEmail);
        if (isAllowedGasUrl(targetGasUrl)) {
          try { await forwardToOptionalGas(targetGasUrl, fn, args, token); } catch (e) {}
        }
        return { connected: false, collection: coll };
      }
      const m = rawUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
      const sheetId = m ? m[1] : (/^[a-zA-Z0-9-_]{20,}$/.test(rawUrl) ? rawUrl : '');
      if (!sheetId) throw new Error('Invalid Google Sheet URL.');
      const url = 'https://docs.google.com/spreadsheets/d/' + sheetId + '/edit';
      let title = coll + ' Google Sheet';
      if (isAllowedGasUrl(targetGasUrl)) {
        try {
          const gasRes = await forwardToOptionalGas(targetGasUrl, fn, args, token);
          if (gasRes && gasRes.result && gasRes.result.title) title = gasRes.result.title;
        } catch (e) {}
      }
      configs[coll] = { sheetId, url, tabName: tabName || coll, title, connectedAt: new Date().toISOString() };
      await setSettingValue('tab_sheets', configs, callerEmail);
      return { connected: true, collection: coll, sheetId, url, tabName: configs[coll].tabName, title };
    }

    case 'saveSecuritySettings': {
      const incoming = a[0] || {};
      const next = Object.assign({}, sec);
      if (incoming.requireLogin !== undefined) next.requireLogin = !!incoming.requireLogin;
      if (incoming.requireApiSecret !== undefined) next.requireApiSecret = !!incoming.requireApiSecret;
      if (incoming.clearMasterPassword) {
        next.masterPassHash = '';
        next.masterPassSalt = '';
      } else if (typeof incoming.newMasterPassword === 'string' && incoming.newMasterPassword.length > 0) {
        if (incoming.newMasterPassword.length < 6) throw new Error('Master password must be at least 6 characters.');
        next.masterPassSalt = crypto.randomUUID();
        next.masterPassHash = hashPassword(incoming.newMasterPassword, next.masterPassSalt);
      }
      await setSettingValue('security_settings', next, callerEmail);
      return { ok: true, securitySettings: getPublicSecuritySettings(next) };
    }

    case 'saveUserAccessSettings': {
      const payload = a[0] || {};
      const list = Array.isArray(payload.users) ? payload.users : [];
      const existingByEmail = {};
      users.forEach(u => { existingByEmail[u.email] = u; });

      const cleanUsers = [];
      const seen = {};
      list.forEach(u => {
        const clean = normalizeUserRow(u, existingByEmail[String((u && u.email) || '').trim().toLowerCase()]);
        if (clean && !seen[clean.email]) {
          seen[clean.email] = true;
          cleanUsers.push(clean);
        }
      });

      if (cleanUsers.length > 0 && !cleanUsers.some(u => u.role === 'Super Admin')) {
        throw new Error('At least one Super Admin must remain in User Access Settings.');
      }

      if (cleanUsers.length > 0) {
        const upsertRows = cleanUsers.map(u => Object.assign({}, u, { updated_at: new Date().toISOString() }));
        await sbRequest('POST', '/rest/v1/app_users?on_conflict=email', upsertRows, { 'Prefer': 'resolution=merge-duplicates,return=minimal' });
        const keepEmails = new Set(cleanUsers.map(u => u.email));
        const toDelete = users.filter(u => !keepEmails.has(u.email)).map(u => u.email);
        for (const delEmail of toDelete) {
          await sbRequest('DELETE', '/rest/v1/app_users?email=eq.' + encodeURIComponent(delEmail));
        }
      } else {
        await sbRequest('DELETE', '/rest/v1/app_users?id=gt.0');
      }

      let nextSec = sec;
      if (payload.security && typeof payload.security === 'object') {
        nextSec = Object.assign({}, sec);
        if (payload.security.requireLogin !== undefined) nextSec.requireLogin = !!payload.security.requireLogin;
        if (payload.security.requireApiSecret !== undefined) nextSec.requireApiSecret = !!payload.security.requireApiSecret;
        if (payload.security.clearMasterPassword) {
          nextSec.masterPassHash = '';
          nextSec.masterPassSalt = '';
        } else if (typeof payload.security.newMasterPassword === 'string' && payload.security.newMasterPassword.length > 0) {
          if (payload.security.newMasterPassword.length < 6) throw new Error('Master password must be at least 6 characters.');
          nextSec.masterPassSalt = crypto.randomUUID();
          nextSec.masterPassHash = hashPassword(payload.security.newMasterPassword, nextSec.masterPassSalt);
        }
        await setSettingValue('security_settings', nextSec, callerEmail);
      }

      const freshUsers = await getAllAppUsers();
      return {
        ok: true,
        userAccessSettings: { users: sanitizeUsersForClient(freshUsers) },
        securitySettings: getPublicSecuritySettings(nextSec),
        userPermissions: resolveUserPermissions(freshUsers, callerEmail, nextSec)
      };
    }

    case 'changeMyPassword': {
      const currentPwd = String(a[0] || '');
      const newPwd = String(a[1] || '');
      const otp = String(a[2] || '').trim();
      if (newPwd.length < 6) throw new Error('New password must be at least 6 characters.');

      if (users.length > 0) {
        const matched = callerEmail ? users.find(u => u.email === callerEmail) : null;
        if (!matched) throw new Error('User record not found.');
        let verified = false;
        if (otp) verified = await verifyOtpRecord(callerEmail, otp);
        else if (matched.pass_hash && matched.pass_salt) verified = verifyPasswordHash(currentPwd, matched.pass_salt, matched.pass_hash);
        else if (sec.masterPassHash && sec.masterPassSalt) verified = verifyPasswordHash(currentPwd, sec.masterPassSalt, sec.masterPassHash);
        else throw new Error('Verify with Email OTP first or ask Super Admin to set an initial password.');
        if (!verified) throw new Error('Current password is incorrect.');

        const salt = crypto.randomUUID();
        await sbRequest('PATCH', '/rest/v1/app_users?email=eq.' + encodeURIComponent(callerEmail), {
          pass_salt: salt,
          pass_hash: hashPassword(newPwd, salt),
          updated_at: new Date().toISOString()
        });
        return { ok: true, message: 'Your password has been updated.' };
      }

      if (sec.masterPassHash && sec.masterPassSalt) {
        const okMaster = otp && callerEmail
          ? await verifyOtpRecord(callerEmail, otp)
          : verifyPasswordHash(currentPwd, sec.masterPassSalt, sec.masterPassHash);
        if (!okMaster) throw new Error('Current workspace password is incorrect.');
      }
      const salt = crypto.randomUUID();
      const nextSec = Object.assign({}, sec, {
        requireLogin: true,
        masterPassSalt: salt,
        masterPassHash: hashPassword(newPwd, salt)
      });
      await setSettingValue('security_settings', nextSec, callerEmail || '__workspace_admin__');
      return { ok: true, message: 'Workspace password updated.' };
    }

    case 'getPaymentAdviceSummary':
      return await getPaymentAdviceSummary();

    case 'saveFlipkartReviewQueue': {
      const rows = Array.isArray(a[0]) ? a[0] : [];
      if (!rows.length) return { ok: true, saved: 0 };
      const payload = rows.slice(0, 500).map(rv => ({
        source_file: String((rv && rv[1]) || a[1] || ''),
        sheet_name: String((rv && rv[2]) || ''),
        issue_type: String((rv && rv[3]) || ''),
        detected_signature: String((rv && rv[4]) || ''),
        sample_value: String((rv && rv[5]) || '').slice(0, 500),
        status: String((rv && rv[6]) || 'PENDING_REVIEW')
      }));
      await sbRequest('POST', '/rest/v1/fk_review_queue', payload, { 'Prefer': 'return=minimal' });
      return { ok: true, saved: payload.length };
    }

    case 'getFlipkartReviewQueue': {
      const { data } = await sbRequest('GET', '/rest/v1/fk_review_queue?select=*&order=created_at.desc&limit=200');
      return Array.isArray(data) ? data : [];
    }

    case 'syncPaymentSheetChunk':
    case 'syncRawRowsToSheet':
    case 'syncTabSheetNow':
    case 'syncDeletionsFromSheets':
    case 'uploadPdfToDrive':
    case 'syncThreeBankSources': {
      if (isAllowedGasUrl(targetGasUrl)) {
        const gasRes = await forwardToOptionalGas(targetGasUrl, fn, args, token);
        if (gasRes && gasRes.ok === false) throw new Error(gasRes.error || 'Apps Script sync error');
        return gasRes && gasRes.result !== undefined ? gasRes.result : gasRes;
      }
      return { synced: false, skipped: true, reason: 'Saved in Supabase (Google Sheet/Drive bridge optional)' };
    }

    default:
      if (isAllowedGasUrl(targetGasUrl)) {
        const gasRes = await forwardToOptionalGas(targetGasUrl, fn, args, token);
        if (gasRes && gasRes.ok === false) throw new Error(gasRes.error || 'Apps Script API error');
        return gasRes && gasRes.result !== undefined ? gasRes.result : gasRes;
      }
      throw new Error('Unknown API function: ' + fn);
  }
}

// ============================================================
// HTTP SERVER
// ============================================================
const server = http.createServer(async (req, res) => {
  const reqUrl = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && reqUrl === '/healthz') {
    sendJson(res, 200, {
      ok: true,
      status: 'healthy',
      backend: hasSupabaseBackend() ? 'supabase' : (isAllowedGasUrl(ENV_GAS_URL) ? 'gas' : 'unconfigured'),
      pdfStorage: hasTidbBackend() ? 'tidb' : 'none'
    }, req);
    return;
  }

  if (req.method === 'GET' && reqUrl === '/api/config') {
    sendJson(res, 200, {
      ok: true,
      hasSupabase: hasSupabaseBackend(),
      hasTidb: hasTidbBackend(),
      supabaseUrl: hasSupabaseBackend() ? SUPABASE_URL : '',
      hasEnvGasUrl: isAllowedGasUrl(ENV_GAS_URL),
      hasApiSecret: !!ENV_GAS_SECRET
    }, req);
    return;
  }

  if (req.method === 'POST' && reqUrl === '/api/expense-pdf') {
    try {
      const ip = getClientIp(req);
      if (!checkRateLimit(ip, 'pdf_upload', 240, 60 * 1000)) {
        sendJson(res, 429, { ok: false, error: 'Too many PDF uploads. Please wait a moment.' }, req);
        return;
      }
      if (!hasTidbBackend()) {
        sendJson(res, 400, { ok: false, error: 'TiDB Cloud PDF storage is not configured. Set TIDB_URL (or TIDB_HOST, TIDB_USER, TIDB_PASSWORD) on Render.' }, req);
        return;
      }
      const raw = await readRequestBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const saved = await saveExpensePdfToTidb({
        fileName: body.fileName,
        channel: body.channel,
        base64: body.base64
      });
      sendJson(res, 200, saved, req);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err && err.message ? err.message : 'PDF save failed' }, req);
    }
    return;
  }

  if (req.method === 'GET' && reqUrl.startsWith('/api/expense-pdf/')) {
    try {
      const id = decodeURIComponent(reqUrl.slice('/api/expense-pdf/'.length)).trim();
      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
        sendJson(res, 400, { ok: false, error: 'Invalid PDF id.' }, req);
        return;
      }
      if (!hasTidbBackend()) {
        sendJson(res, 404, { ok: false, error: 'TiDB Cloud PDF storage is not configured.' }, req);
        return;
      }
      const rec = await getExpensePdfFromTidb(id);
      if (!rec || !rec.pdf_data) {
        sendJson(res, 404, { ok: false, error: 'PDF not found in TiDB Cloud.' }, req);
        return;
      }
      const queryPart = (req.url || '').split('?')[1] || '';
      const isDownload = /(?:^|&)download=(?:1|true)(?:&|$)/i.test(queryPart);
      const safeFile = String(rec.file_name || (id + '.pdf')).replace(/["\r\n]/g, '_');
      const bin = Buffer.isBuffer(rec.pdf_data) ? rec.pdf_data : Buffer.from(rec.pdf_data);
      const headers = Object.assign({}, SECURITY_HEADERS, {
        'Content-Type': rec.mime_type || 'application/pdf',
        'Content-Length': String(bin.length),
        'Content-Disposition': (isDownload ? 'attachment' : 'inline') + '; filename="' + safeFile + '"',
        'Cache-Control': 'private, max-age=86400'
      });
      res.writeHead(200, headers);
      res.end(bin);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err && err.message ? err.message : 'PDF fetch failed' }, req);
    }
    return;
  }

  if (req.method === 'POST' && (reqUrl === '/api/gas' || reqUrl === '/api/rpc')) {
    try {
      const ip = getClientIp(req);
      if (!checkRateLimit(ip, 'gas', 600, 60 * 1000)) {
        sendJson(res, 429, { ok: false, error: 'Too many requests. Please slow down and try again shortly.' }, req);
        return;
      }

      const raw = await readRequestBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const fn = String(body.fn || '').trim();
      if (!/^[a-zA-Z0-9_]{1,64}$/.test(fn)) {
        sendJson(res, 400, { ok: false, error: 'Invalid API function name.' }, req);
        return;
      }

      const isAuthCall = (fn === 'authenticateUser' || fn === 'requestEmailOtp' || fn === 'verifyEmailOtpLogin' || fn === 'resetPasswordWithOtp');
      if (isAuthCall && !checkRateLimit(ip, 'auth', 30, 5 * 60 * 1000)) {
        sendJson(res, 429, { ok: false, error: 'Too many authentication attempts. Please wait 5 minutes.' }, req);
        return;
      }

      const targetGasUrl = isAllowedGasUrl(ENV_GAS_URL) ? ENV_GAS_URL : String(body.targetUrl || '').trim();

      if (hasSupabaseBackend() && !body.forceGas) {
        try {
          const result = await executeSupabaseApi(fn, body.args || [], body.token || '', targetGasUrl);
          sendJson(res, 200, { ok: true, result }, req);
        } catch (err) {
          sendJson(res, 200, { ok: false, error: err && err.message ? err.message : String(err) }, req);
        }
        return;
      }

      if (!isAllowedGasUrl(targetGasUrl)) {
        sendJson(res, 400, {
          ok: false,
          error: 'Backend not configured. Set SUPABASE_SERVICE_ROLE_KEY on Render (or provide a Google Apps Script URL).'
        }, req);
        return;
      }

      const forwardPayload = {
        fn: fn,
        args: Array.isArray(body.args) ? body.args : [],
        token: String(body.token || '')
      };
      if (ENV_GAS_SECRET) forwardPayload.apiSecret = ENV_GAS_SECRET;

      const upstreamRes = await fetch(targetGasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(forwardPayload),
        redirect: 'follow'
      });

      const text = await upstreamRes.text();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        sendJson(res, 502, {
          ok: false,
          error: 'Apps Script returned non-JSON response (HTTP ' + upstreamRes.status + '). Check Web App deployment access ("Anyone").'
        }, req);
        return;
      }

      sendJson(res, 200, parsed, req);
    } catch (err) {
      sendJson(res, 500, {
        ok: false,
        error: err && err.message ? err.message : 'Proxy request failed'
      }, req);
    }
    return;
  }

  if (req.method === 'GET' && (reqUrl === '/' || reqUrl === '/index.html')) {
    fs.readFile(INDEX_PATH, 'utf8', (err, html) => {
      if (err) {
        res.writeHead(500, Object.assign({}, SECURITY_HEADERS, { 'Content-Type': 'text/plain; charset=utf-8' }));
        res.end('Failed to load index.html');
        return;
      }
      const headers = Object.assign({}, SECURITY_HEADERS, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache'
      });
      const ae = String(req.headers['accept-encoding'] || '');
      if (ae.includes('gzip')) {
        zlib.gzip(Buffer.from(html, 'utf8'), (zErr, gz) => {
          if (zErr) {
            res.writeHead(200, headers);
            res.end(html);
            return;
          }
          headers['Content-Encoding'] = 'gzip';
          headers['Vary'] = 'Accept-Encoding';
          res.writeHead(200, headers);
          res.end(gz);
        });
        return;
      }
      res.writeHead(200, headers);
      res.end(html);
    });
    return;
  }

  res.writeHead(404, Object.assign({}, SECURITY_HEADERS, { 'Content-Type': 'text/plain; charset=utf-8' }));
  res.end('Not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Luaak Control Center running on http://0.0.0.0:' + PORT + ' (backend: ' + (hasSupabaseBackend() ? 'Supabase' : 'GAS Proxy') + ')');
});
