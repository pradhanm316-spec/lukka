const COLLECTIONS = ['Orders', 'Sales', 'Products', 'Returns', 'PurchaseOrders', 'Payments', 'Expenses', 'RateCards', 'BankDetails', 'PaymentAdvice', 'BankReco'];
const DEFAULT_CHANNELS = ['Amazon', 'Flipkart', 'Shopify', 'Myntra', 'AJIO', 'Meesho', 'Snapdeal', 'Manual'];
const DB_PREFIX = '_db_';
const STG_PREFIX = '_stg_';
const RAW_PAYMENTS_PREFIX = '_raw_Payments_';
const META_CACHE_KEY = 'LUAAK_META_V1';
const META_CACHE_TTL = 600;
const MAX_BUNDLE_ROWS = 2000;

const USER_ACCESS_PROP = 'USER_ACCESS_SETTINGS';
const APP_SECURITY_PROP = 'LUAAK_SECURITY_SETTINGS';
const SESSION_SIGNING_KEY_PROP = 'LUAAK_SESSION_SIGNING_KEY';
const API_SECRET_PROP = 'LUAAK_API_SECRET';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const USER_ROLES = ['Super Admin', 'Admin', 'User'];
const APP_TABS = ['Dashboard', 'Sales', 'Returns', 'Reconciliation', 'Payment received', 'Expenses', 'Bank VS Payment Advice', 'Rate Card', 'Inventory', 'Setting'];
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

const KEY_FIELDS = {
  Sales: ['lineId', 'id', 'invoiceNumber', 'sku'],
  Returns: ['lineId', 'orderId', 'creditNoteNumber', 'sku'],
  Payments: ['orderLineId', 'sellerOrderId', 'neftRef'],
  Expenses: ['channel', 'docNo', 'desc', 'total'],
  Products: ['sku', 'name'],
  RateCards: ['id', 'channel', 'category'],
  PurchaseOrders: ['id'],
  Orders: ['id'],
  BankDetails: ['utr', 'date', 'credit'],
  PaymentAdvice: ['utr', 'adviceNo', 'date', 'amount'],
  BankReco: ['utr', 'adviceNo', 'status']
};

const CHANNEL_TAB_SUFFIX = {
  Sales: '',
  Invoices: ' - Invoices',
  Returns: ' - Returns',
  'Credit Notes': ' - Credit Notes',
  Payments: ' - Payments',
  Expenses: ' - Expenses',
  PurchaseOrders: ' - Purchase',
  Products: ' - Inventory',
  RateCards: ' - Rate Card',
  BankDetails: ' - Bank Details',
  PaymentAdvice: ' - Payment Advice'
};

const PAYMENT_SCHEMA_FIELDS = [
  { key: 'neftRef',                    type: 'str', def: ['neft ref','neft id','utr','utr number','settlement ref','payout id','payment ref'] },
  { key: 'paymentDate',                type: 'str', def: ['payment date','settlement date','payout date','neft date','date'] },
  { key: 'orderLineId',                type: 'str', def: ['order line id','order release id','line id','order item id'] },
  { key: 'sellerOrderId',              type: 'str', def: ['seller order id','order id','order number'] },
  { key: 'orderType',                  type: 'str', def: ['order type','transaction type','payment type'] },
  { key: 'invoiceAmount',              type: 'num', def: ['invoice amount','order amount','sale amount','gross amount','total amount'] },
  { key: 'commission',                 type: 'num', def: ['commission','marketplace fee','platform commission'] },
  { key: 'shippingFee',                type: 'num', def: ['shipping fee','forward shipping fee','delivery fee'] },
  { key: 'pickAndPackFee',             type: 'num', def: ['pick and pack fee','pick pack fee','packaging fee'] },
  { key: 'fixedFee',                   type: 'num', def: ['fixed fee','closing fee'] },
  { key: 'paymentGatewayFee',          type: 'num', def: ['payment gateway fee','pg fee','collection charges'] },
  { key: 'logisticsCommission',        type: 'num', def: ['logistics commission','logistics fee'] },
  { key: 'nodComment',                 type: 'str', def: ['nod comment','comment','remarks','notes'] },
  { key: 'collectionFee',              type: 'num', def: ['collection fee'] },
  { key: 'reverseShippingFee',         type: 'num', def: ['reverse shipping fee','return shipping fee','rto fee'] },
  { key: 'noCostEmiFeeReimbursement',  type: 'num', def: ['no cost emi fee reimbursement','emi reimbursement'] },
  { key: 'installationFee',            type: 'num', def: ['installation fee'] },
  { key: 'techVisitFee',               type: 'num', def: ['tech visit fee'] },
  { key: 'uninstallationPackagingFee', type: 'num', def: ['uninstallation packaging fee','uninstallation fee'] },
  { key: 'customerAddonsRecovery',     type: 'num', def: ['customer add ons amount recovery','addons recovery'] },
  { key: 'franchiseFee',               type: 'num', def: ['franchise fee'] },
  { key: 'shopsyMarketingFee',         type: 'num', def: ['shopsy marketing fee','marketing fee','ads fee'] },
  { key: 'productCancellation',        type: 'num', def: ['product cancellation','cancellation fee'] },
  { key: 'settledAmount',              type: 'num', def: ['settled amount','net settlement','payout amount','bank settlement','total settled'] }
];

// Per-execution in-memory caches to avoid redundant SpreadsheetApp / PropertiesService calls
let _cachedSs = null;
let _cachedProps = null;
const _extSsCache = {};

function getProps_() {
  if (!_cachedProps) _cachedProps = PropertiesService.getScriptProperties();
  return _cachedProps;
}

function invalidateMetaCache_() {
  try { CacheService.getScriptCache().remove(META_CACHE_KEY); } catch (e) {}
}

// ============================================================
// CRYPTO, SECURITY & USER ACCESS / ROLE MANAGEMENT
// ============================================================
let _authContext = null;

function bytesToHex_(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += ('0' + (bytes[i] & 0xff).toString(16)).slice(-2);
  }
  return out;
}

function constantTimeEquals_(a, b) {
  const s1 = String(a === undefined || a === null ? '' : a);
  const s2 = String(b === undefined || b === null ? '' : b);
  const maxLen = Math.max(s1.length, s2.length);
  let diff = s1.length ^ s2.length;
  for (let i = 0; i < maxLen; i++) {
    const c1 = i < s1.length ? s1.charCodeAt(i) : 0;
    const c2 = i < s2.length ? s2.charCodeAt(i) : 0;
    diff |= (c1 ^ c2);
  }
  return diff === 0;
}

function getSigningKey_() {
  const props = getProps_();
  let key = props.getProperty(SESSION_SIGNING_KEY_PROP);
  if (!key) {
    key = Utilities.getUuid() + '-' + Utilities.getUuid();
    props.setProperty(SESSION_SIGNING_KEY_PROP, key);
  }
  return key;
}

function hashPassword_(password, salt) {
  const pwd = String(password || '');
  const slt = String(salt || '');
  let digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    'LUAAK_PW_V1:' + slt + ':' + pwd,
    Utilities.Charset.UTF_8
  );
  for (let i = 0; i < 99; i++) {
    digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, digest);
  }
  return bytesToHex_(digest);
}

function verifyPasswordHash_(password, salt, expectedHash) {
  if (!password || !salt || !expectedHash) return false;
  return constantTimeEquals_(hashPassword_(password, salt), expectedHash);
}

function signSessionToken_(email, role) {
  const now = Date.now();
  const payloadObj = {
    email: String(email || ''),
    role: String(role || 'User'),
    iat: now,
    exp: now + SESSION_TTL_MS,
    jti: Utilities.getUuid().slice(0, 8)
  };
  const payloadB64 = Utilities.base64EncodeWebSafe(JSON.stringify(payloadObj)).replace(/=+$/, '');
  const sigBytes = Utilities.computeHmacSha256Signature(payloadB64, getSigningKey_());
  const sigB64 = Utilities.base64EncodeWebSafe(sigBytes).replace(/=+$/, '');
  return payloadB64 + '.' + sigB64;
}

function verifySessionToken_(token) {
  const raw = String(token || '').trim();
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const payloadB64 = raw.substring(0, dot);
  const sigB64 = raw.substring(dot + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSigBytes = Utilities.computeHmacSha256Signature(payloadB64, getSigningKey_());
  const expectedSigB64 = Utilities.base64EncodeWebSafe(expectedSigBytes).replace(/=+$/, '');
  if (!constantTimeEquals_(sigB64, expectedSigB64)) return null;

  try {
    const pad = payloadB64.length % 4;
    const padded = pad ? payloadB64 + '===='.slice(pad) : payloadB64;
    const jsonStr = Utilities.newBlob(Utilities.base64DecodeWebSafe(padded)).getDataAsString('UTF-8');
    const claims = JSON.parse(jsonStr);
    if (!claims || typeof claims !== 'object') return null;
    if (!claims.exp || Number(claims.exp) <= Date.now()) return null;
    return claims;
  } catch (e) {
    return null;
  }
}

function getSecuritySettingsRaw_() {
  const raw = getProps_().getProperty(APP_SECURITY_PROP);
  if (!raw) {
    return { requireLogin: false, masterPassHash: '', masterPassSalt: '', requireApiSecret: false };
  }
  try {
    const parsed = JSON.parse(raw);
    return {
      requireLogin: !!(parsed && parsed.requireLogin),
      masterPassHash: String((parsed && parsed.masterPassHash) || ''),
      masterPassSalt: String((parsed && parsed.masterPassSalt) || ''),
      requireApiSecret: !!(parsed && parsed.requireApiSecret)
    };
  } catch (e) {
    return { requireLogin: false, masterPassHash: '', masterPassSalt: '', requireApiSecret: false };
  }
}

function getPublicSecuritySettings_() {
  const sec = getSecuritySettingsRaw_();
  const hasApiSecret = !!String(getProps_().getProperty(API_SECRET_PROP) || '').trim();
  return {
    requireLogin: !!sec.requireLogin,
    hasMasterPassword: !!(sec.masterPassHash && sec.masterPassSalt),
    requireApiSecret: !!sec.requireApiSecret,
    hasApiSecret: hasApiSecret
  };
}

function getActiveGasUserEmailOnly_() {
  let email = '';
  try {
    email = Session.getActiveUser().getEmail() || '';
  } catch (e) {}
  return String(email || '').trim().toLowerCase();
}

function getCurrentUserEmail_() {
  if (_authContext && _authContext.authenticated) {
    return String(_authContext.email || '').trim().toLowerCase();
  }
  if (_authContext && !_authContext.isGasNative) {
    return '';
  }
  return getActiveGasUserEmailOnly_();
}

function normalizeAccessEntry_(u, existingMatch) {
  if (!u || typeof u !== 'object') return null;
  const email = String(u.email || '').trim().toLowerCase();
  if (!email || email.indexOf('@') < 1) return null;
  const role = USER_ROLES.indexOf(u.role) >= 0 ? u.role : 'User';
  const rawTabs = Array.isArray(u.allowedTabs) ? u.allowedTabs : [];
  const rawActions = Array.isArray(u.allowedActions) ? u.allowedActions : [];
  const allowedTabs = role === 'Super Admin'
    ? APP_TABS.slice()
    : rawTabs.filter(function (t) { return APP_TABS.indexOf(t) >= 0; });
  const allowedActions = role === 'Super Admin'
    ? APP_ACTIONS.slice()
    : rawActions.filter(function (a) { return APP_ACTIONS.indexOf(a) >= 0; });

  let passHash = String((existingMatch && existingMatch.passHash) || u.passHash || '');
  let passSalt = String((existingMatch && existingMatch.passSalt) || u.passSalt || '');

  if (u.clearPassword) {
    passHash = '';
    passSalt = '';
  } else if (typeof u.newPassword === 'string' && u.newPassword.length > 0) {
    if (u.newPassword.length < 6) {
      throw new Error('Password for ' + email + ' must be at least 6 characters.');
    }
    passSalt = Utilities.getUuid();
    passHash = hashPassword_(u.newPassword, passSalt);
  }

  return {
    email: email,
    role: role,
    allowedTabs: allowedTabs,
    allowedActions: allowedActions,
    passHash: passHash,
    passSalt: passSalt
  };
}

function sanitizeUsersForClient_(users) {
  return (users || []).map(function (u) {
    return {
      email: u.email,
      role: u.role,
      allowedTabs: Array.isArray(u.allowedTabs) ? u.allowedTabs.slice() : [],
      allowedActions: Array.isArray(u.allowedActions) ? u.allowedActions.slice() : [],
      hasPassword: !!(u.passHash && u.passSalt)
    };
  });
}

function getUserAccessSettingsRaw_() {
  const raw = getProps_().getProperty(USER_ACCESS_PROP);
  if (!raw) return { users: [] };
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed && parsed.users) ? parsed.users : [];
    const seen = {};
    const users = [];
    list.forEach(function (u) {
      const clean = normalizeAccessEntry_(u, null);
      if (clean && !seen[clean.email]) {
        seen[clean.email] = true;
        users.push(clean);
      }
    });
    return { users: users };
  } catch (e) {
    return { users: [] };
  }
}

function getUserAccessSettings_() {
  return { users: sanitizeUsersForClient_(getUserAccessSettingsRaw_().users) };
}

function resolveUserPermissions_(settings, email, secSettings) {
  const users = (settings && Array.isArray(settings.users)) ? settings.users : [];
  const sec = secSettings || getSecuritySettingsRaw_();
  const hasSecurityLock = !!(sec.requireLogin || (sec.masterPassHash && sec.masterPassSalt));

  if (users.length === 0) {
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

  const match = email ? users.find(function (u) { return u.email === email; }) : null;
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
  return {
    email: match.email,
    role: match.role,
    authorized: true,
    isUnconfigured: false,
    canManageUsers: isSuper,
    allowedTabs: isSuper ? APP_TABS.slice() : match.allowedTabs.slice(),
    allowedActions: isSuper ? APP_ACTIONS.slice() : match.allowedActions.slice()
  };
}

function getCurrentCallerPermissions_() {
  const rawSettings = getUserAccessSettingsRaw_();
  const sec = getSecuritySettingsRaw_();
  return resolveUserPermissions_(rawSettings, getCurrentUserEmail_(), sec);
}

function hasPermAction_(perms, actionKey) {
  if (!perms || !perms.authorized) return false;
  if (perms.role === 'Super Admin') return true;
  return Array.isArray(perms.allowedActions) && perms.allowedActions.indexOf(actionKey) >= 0;
}

function canViewCollection_(perms, collectionName) {
  if (!perms || !perms.authorized) return false;
  if (perms.role === 'Super Admin') return true;
  const reqTabs = COLLECTION_VIEW_TABS[collectionName];
  if (!reqTabs || !reqTabs.length) return true;
  const allowed = Array.isArray(perms.allowedTabs) ? perms.allowedTabs : [];
  return reqTabs.some(function (t) { return allowed.indexOf(t) >= 0; });
}

function saveSecuritySettings_(secObj, currentEmail) {
  if (!secObj || typeof secObj !== 'object') return getPublicSecuritySettings_();
  const cur = getSecuritySettingsRaw_();
  const next = {
    requireLogin: secObj.requireLogin !== undefined ? !!secObj.requireLogin : cur.requireLogin,
    masterPassHash: cur.masterPassHash,
    masterPassSalt: cur.masterPassSalt,
    requireApiSecret: secObj.requireApiSecret !== undefined ? !!secObj.requireApiSecret : cur.requireApiSecret
  };

  if (secObj.clearMasterPassword) {
    next.masterPassHash = '';
    next.masterPassSalt = '';
  } else if (typeof secObj.masterPassword === 'string' && secObj.masterPassword.length > 0) {
    if (secObj.masterPassword.length < 6) {
      throw new Error('Master Password must be at least 6 characters.');
    }
    next.masterPassSalt = Utilities.getUuid();
    next.masterPassHash = hashPassword_(secObj.masterPassword, next.masterPassSalt);
    if (secObj.requireLogin === undefined) next.requireLogin = true;
  }

  if (secObj.clearApiSecret) {
    getProps_().deleteProperty(API_SECRET_PROP);
    next.requireApiSecret = false;
  } else if (typeof secObj.newApiSecret === 'string' && secObj.newApiSecret.trim().length > 0) {
    const trimmedSecret = secObj.newApiSecret.trim();
    if (trimmedSecret.length < 12) {
      throw new Error('API Bridge Secret must be at least 12 characters.');
    }
    getProps_().setProperty(API_SECRET_PROP, trimmedSecret);
  }

  if (next.requireApiSecret && !String(getProps_().getProperty(API_SECRET_PROP) || '').trim()) {
    throw new Error('Set an API Bridge Secret (12+ chars) before enabling API Secret enforcement.');
  }

  next.updatedAt = new Date().toISOString();
  next.updatedBy = currentEmail || '';
  getProps_().setProperty(APP_SECURITY_PROP, JSON.stringify(next));
  invalidateMetaCache_();
  return getPublicSecuritySettings_();
}

function saveSecuritySettings(secObj) {
  const perms = getCurrentCallerPermissions_();
  if (!perms.canManageUsers) {
    throw new Error('Permission denied: Only a Super Admin can update Security Settings.');
  }
  return { ok: true, securitySettings: saveSecuritySettings_(secObj, perms.email) };
}

function saveUserAccessSettings(settingsObj) {
  const currentEmail = getCurrentUserEmail_();
  const existingRaw = getUserAccessSettingsRaw_();
  const secRaw = getSecuritySettingsRaw_();
  const currentPerms = resolveUserPermissions_(existingRaw, currentEmail, secRaw);
  if (!currentPerms.canManageUsers) {
    throw new Error('Permission denied: Only a Super Admin can update User Access Settings.');
  }

  const existingByEmail = {};
  existingRaw.users.forEach(function (u) { existingByEmail[u.email] = u; });

  const rawUsers = settingsObj && Array.isArray(settingsObj.users) ? settingsObj.users : [];
  const seen = {};
  const cleanUsers = [];
  rawUsers.forEach(function (u) {
    const keyEmail = String((u && u.email) || '').trim().toLowerCase();
    const clean = normalizeAccessEntry_(u, existingByEmail[keyEmail]);
    if (clean && !seen[clean.email]) {
      seen[clean.email] = true;
      cleanUsers.push(clean);
    }
  });

  if (cleanUsers.length > 0 && !cleanUsers.some(function (u) { return u.role === 'Super Admin'; })) {
    throw new Error('At least one Super Admin is required when user access rules are active.');
  }

  const cleanSettings = {
    users: cleanUsers,
    updatedAt: new Date().toISOString(),
    updatedBy: currentEmail
  };
  getProps_().setProperty(USER_ACCESS_PROP, JSON.stringify(cleanSettings));

  let publicSec = getPublicSecuritySettings_();
  if (settingsObj && settingsObj.security && typeof settingsObj.security === 'object') {
    publicSec = saveSecuritySettings_(settingsObj.security, currentEmail);
  } else {
    invalidateMetaCache_();
  }

  const sanitizedUsers = sanitizeUsersForClient_(cleanUsers);
  const savedView = { users: sanitizedUsers };
  const effectiveCaller = currentEmail || (cleanUsers.length === 0 ? '__workspace_admin__' : '');
  const updatedSecRaw = getSecuritySettingsRaw_();
  return {
    ok: true,
    userAccessSettings: savedView,
    securitySettings: publicSec,
    userPermissions: resolveUserPermissions_(savedView, effectiveCaller, updatedSecRaw)
  };
}

function getAuthStatus(isGasNative) {
  const sec = getSecuritySettingsRaw_();
  const rawUsers = getUserAccessSettingsRaw_().users;
  const gasEmail = isGasNative ? getActiveGasUserEmailOnly_() : '';
  const authRequired = !!(sec.requireLogin || (sec.masterPassHash && sec.masterPassSalt) || rawUsers.length > 0);
  return {
    authRequired: authRequired,
    hasUsers: rawUsers.length > 0,
    hasMasterPassword: !!(sec.masterPassHash && sec.masterPassSalt),
    requireLogin: !!sec.requireLogin,
    requireApiSecret: !!sec.requireApiSecret,
    emailOtpSupported: true,
    activeGasUser: gasEmail
  };
}

function generateSixDigitOtp_() {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    Utilities.getUuid() + ':' + Date.now() + ':' + Math.random()
  );
  const val = ((digest[0] & 0xff) << 24) | ((digest[1] & 0xff) << 16) | ((digest[2] & 0xff) << 8) | (digest[3] & 0xff);
  const code = 100000 + (Math.abs(val) % 900000);
  return String(code);
}

function resolveOtpRecipient_(cleanEmail) {
  if (!cleanEmail || cleanEmail.indexOf('@') < 1) {
    throw new Error('Please enter a valid email address.');
  }
  const rawObj = getUserAccessSettingsRaw_();
  const rawUsers = rawObj.users;
  if (rawUsers.length > 0) {
    const matched = rawUsers.find(function (u) { return u.email === cleanEmail; });
    if (!matched) {
      throw new Error('This email is not registered. Ask your Super Admin to add it in Settings → User Access.');
    }
    return { kind: 'user', user: matched, rawObj: rawObj };
  }
  let ownerEmail = '';
  try { ownerEmail = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase(); } catch (e) {}
  if (ownerEmail && cleanEmail === ownerEmail) {
    return { kind: 'owner', user: null, rawObj: rawObj };
  }
  throw new Error('Add your email in Settings → User Access & Roles first before requesting an Email OTP.');
}

function requestEmailOtp(email, purpose) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  resolveOtpRecipient_(cleanEmail);

  const cache = CacheService.getScriptCache();
  const cdKey = 'LUAAK_OTP_CD_' + cleanEmail;
  if (cache.get(cdKey)) {
    throw new Error('OTP already sent recently. Please wait 60 seconds before requesting again.');
  }
  const sentAll = Number(cache.get('LUAAK_OTP_SENT_ALL') || '0');
  if (sentAll >= 25) {
    throw new Error('OTP send limit reached temporarily. Please try again in a few minutes.');
  }

  const otp = generateSixDigitOtp_();
  const salt = Utilities.getUuid();
  const rec = {
    codeHash: hashPassword_(otp, salt),
    salt: salt,
    exp: Date.now() + (10 * 60 * 1000),
    attempts: 0
  };

  const cleanPurpose = String(purpose || 'login').toLowerCase();
  const actionTitle = cleanPurpose === 'reset'
    ? 'Password Reset Verification'
    : (cleanPurpose === 'change' ? 'Password Change Verification' : 'Sign-In Verification');

  try {
    MailApp.sendEmail({
      to: cleanEmail,
      subject: 'Luaak Control Center — ' + actionTitle + ' OTP: ' + otp,
      body: 'Your Luaak Control Center OTP is: ' + otp + '\n\nThis code is valid for 10 minutes. Do not share it with anyone.',
      htmlBody: '<div style="font-family:Inter,Arial,sans-serif;max-width:460px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:12px;">'
        + '<h2 style="margin:0 0 8px;color:#0f172a;font-size:18px;">Luaak Control Center</h2>'
        + '<p style="margin:0 0 14px;color:#475569;font-size:13px;">' + actionTitle + ' code:</p>'
        + '<div style="font-size:28px;font-weight:800;letter-spacing:6px;color:#059669;background:#ecfdf5;padding:12px 18px;border-radius:10px;text-align:center;">' + otp + '</div>'
        + '<p style="margin:14px 0 0;color:#64748b;font-size:11px;">Valid for 10 minutes. If you did not request this code, please ignore this email.</p>'
        + '</div>'
    });
  } catch (err) {
    throw new Error('Could not send OTP email: ' + (err && err.message ? err.message : String(err)));
  }

  cache.put('LUAAK_OTP_' + cleanEmail, JSON.stringify(rec), 600);
  cache.put(cdKey, '1', 60);
  cache.put('LUAAK_OTP_SENT_ALL', String(sentAll + 1), 300);

  return { ok: true, sentTo: cleanEmail, expiresInMinutes: 10 };
}

function verifyOtpRecord_(cleanEmail, otp) {
  const code = String(otp || '').trim();
  if (!code) throw new Error('Please enter the 6-digit OTP sent to your email.');

  const cache = CacheService.getScriptCache();
  const key = 'LUAAK_OTP_' + cleanEmail;
  const raw = cache.get(key);
  if (!raw) throw new Error('OTP expired or not found. Please request a new OTP.');

  let rec = null;
  try { rec = JSON.parse(raw); } catch (e) {}
  if (!rec || !rec.exp || Number(rec.exp) <= Date.now()) {
    cache.remove(key);
    throw new Error('OTP expired. Please request a new OTP.');
  }
  if (Number(rec.attempts || 0) >= 5) {
    cache.remove(key);
    throw new Error('Too many wrong OTP attempts. Please request a new OTP.');
  }
  if (!verifyPasswordHash_(code, rec.salt, rec.codeHash)) {
    rec.attempts = Number(rec.attempts || 0) + 1;
    cache.put(key, JSON.stringify(rec), 600);
    throw new Error('Invalid OTP code.');
  }

  cache.remove(key);
  return true;
}

function verifyEmailOtpLogin(email, otp) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  checkAuthRateLimit_(cleanEmail);

  const info = resolveOtpRecipient_(cleanEmail);
  try {
    verifyOtpRecord_(cleanEmail, otp);
  } catch (err) {
    recordAuthFailure_(cleanEmail);
    throw err;
  }

  clearAuthFailures_(cleanEmail);
  const sec = getSecuritySettingsRaw_();
  const role = info.kind === 'user' ? info.user.role : 'Super Admin';
  const token = signSessionToken_(cleanEmail, role);
  const perms = info.kind === 'user'
    ? resolveUserPermissions_(info.rawObj, cleanEmail, sec)
    : resolveUserPermissions_(info.rawObj, '__workspace_admin__', sec);

  return {
    ok: true,
    token: token,
    userPermissions: perms
  };
}

function resetPasswordWithOtp(email, otp, newPassword) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const pwd = String(newPassword || '');
  if (pwd.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }
  checkAuthRateLimit_(cleanEmail);

  const info = resolveOtpRecipient_(cleanEmail);
  try {
    verifyOtpRecord_(cleanEmail, otp);
  } catch (err) {
    recordAuthFailure_(cleanEmail);
    throw err;
  }

  clearAuthFailures_(cleanEmail);
  const salt = Utilities.getUuid();
  const hash = hashPassword_(pwd, salt);

  if (info.kind === 'user') {
    const rawObj = getUserAccessSettingsRaw_();
    const updatedUsers = rawObj.users.map(function (u) {
      if (u.email === cleanEmail) {
        u.passSalt = salt;
        u.passHash = hash;
      }
      return u;
    });
    getProps_().setProperty(USER_ACCESS_PROP, JSON.stringify({
      users: updatedUsers,
      updatedAt: new Date().toISOString(),
      updatedBy: cleanEmail
    }));
    invalidateMetaCache_();

    const sec = getSecuritySettingsRaw_();
    const token = signSessionToken_(cleanEmail, info.user.role);
    return {
      ok: true,
      token: token,
      userPermissions: resolveUserPermissions_({ users: updatedUsers }, cleanEmail, sec),
      message: 'Password updated successfully.'
    };
  }

  const curSec = getSecuritySettingsRaw_();
  curSec.requireLogin = true;
  curSec.masterPassSalt = salt;
  curSec.masterPassHash = hash;
  curSec.updatedAt = new Date().toISOString();
  curSec.updatedBy = cleanEmail;
  getProps_().setProperty(APP_SECURITY_PROP, JSON.stringify(curSec));
  invalidateMetaCache_();

  const token = signSessionToken_(cleanEmail, 'Super Admin');
  return {
    ok: true,
    token: token,
    userPermissions: resolveUserPermissions_(info.rawObj, '__workspace_admin__', curSec),
    message: 'Workspace password updated successfully.'
  };
}

function changeMyPassword(currentPassword, newPassword, otp) {
  const perms = getCurrentCallerPermissions_();
  if (!perms || !perms.authorized) {
    throw new Error('Authentication required.');
  }
  const callerEmail = String(perms.email || '').trim().toLowerCase();
  const newPwd = String(newPassword || '');
  if (newPwd.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }

  const rawObj = getUserAccessSettingsRaw_();
  const sec = getSecuritySettingsRaw_();
  const hasMaster = !!(sec.masterPassHash && sec.masterPassSalt);

  if (rawObj.users.length > 0) {
    const matched = callerEmail ? rawObj.users.find(function (u) { return u.email === callerEmail; }) : null;
    if (!matched) {
      throw new Error('User record not found.');
    }
    let verified = false;
    if (otp && String(otp).trim()) {
      verified = verifyOtpRecord_(callerEmail, otp);
    } else if (matched.passHash && matched.passSalt) {
      verified = verifyPasswordHash_(String(currentPassword || ''), matched.passSalt, matched.passHash);
    } else if (hasMaster) {
      verified = verifyPasswordHash_(String(currentPassword || ''), sec.masterPassSalt, sec.masterPassHash);
    } else {
      throw new Error('Verify with Email OTP first to set your initial password.');
    }
    if (!verified) {
      throw new Error('Current password is incorrect.');
    }

    const salt = Utilities.getUuid();
    const hash = hashPassword_(newPwd, salt);
    const updatedUsers = rawObj.users.map(function (u) {
      if (u.email === callerEmail) {
        u.passSalt = salt;
        u.passHash = hash;
      }
      return u;
    });
    getProps_().setProperty(USER_ACCESS_PROP, JSON.stringify({
      users: updatedUsers,
      updatedAt: new Date().toISOString(),
      updatedBy: callerEmail
    }));
    invalidateMetaCache_();
    return { ok: true, message: 'Your password has been updated.' };
  }

  if (hasMaster) {
    let okMaster = false;
    if (otp && String(otp).trim() && callerEmail) {
      okMaster = verifyOtpRecord_(callerEmail, otp);
    } else {
      okMaster = verifyPasswordHash_(String(currentPassword || ''), sec.masterPassSalt, sec.masterPassHash);
    }
    if (!okMaster) {
      throw new Error('Current workspace password is incorrect.');
    }
  }
  const salt = Utilities.getUuid();
  sec.requireLogin = true;
  sec.masterPassSalt = salt;
  sec.masterPassHash = hashPassword_(newPwd, salt);
  sec.updatedAt = new Date().toISOString();
  sec.updatedBy = callerEmail || '__workspace_admin__';
  getProps_().setProperty(APP_SECURITY_PROP, JSON.stringify(sec));
  invalidateMetaCache_();
  return { ok: true, message: 'Workspace password updated.' };
}

function checkAuthRateLimit_(email) {
  const cache = CacheService.getScriptCache();
  const globalCount = Number(cache.get('LUAAK_AUTH_FAIL_ALL') || '0');
  const userKey = email ? ('LUAAK_AUTH_FAIL_' + email) : '';
  const userCount = userKey ? Number(cache.get(userKey) || '0') : 0;
  if (globalCount >= 20 || userCount >= 8) {
    throw new Error('Too many failed login attempts. Please wait 5 minutes and try again.');
  }
}

function recordAuthFailure_(email) {
  const cache = CacheService.getScriptCache();
  const globalCount = Number(cache.get('LUAAK_AUTH_FAIL_ALL') || '0') + 1;
  cache.put('LUAAK_AUTH_FAIL_ALL', String(globalCount), 300);
  if (email) {
    const userKey = 'LUAAK_AUTH_FAIL_' + email;
    const userCount = Number(cache.get(userKey) || '0') + 1;
    cache.put(userKey, String(userCount), 300);
  }
}

function clearAuthFailures_(email) {
  const cache = CacheService.getScriptCache();
  if (email) cache.remove('LUAAK_AUTH_FAIL_' + email);
}

function authenticateUser(email, password, isGasNative) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const pwd = String(password || '');
  checkAuthRateLimit_(cleanEmail);

  const rawObj = getUserAccessSettingsRaw_();
  const rawUsers = rawObj.users;
  const sec = getSecuritySettingsRaw_();
  const hasMaster = !!(sec.masterPassHash && sec.masterPassSalt);

  if (rawUsers.length > 0) {
    const matched = cleanEmail ? rawUsers.find(function (u) { return u.email === cleanEmail; }) : null;
    if (!matched) {
      recordAuthFailure_(cleanEmail);
      throw new Error('Invalid email or password.');
    }
    let valid = false;
    if (matched.passHash && matched.passSalt) {
      valid = verifyPasswordHash_(pwd, matched.passSalt, matched.passHash);
    } else if (hasMaster) {
      valid = verifyPasswordHash_(pwd, sec.masterPassSalt, sec.masterPassHash);
    } else if (isGasNative && getActiveGasUserEmailOnly_() === cleanEmail) {
      valid = true;
    } else {
      throw new Error('No password set for this user yet. Ask your Super Admin to set a password in Settings.');
    }
    if (!valid) {
      recordAuthFailure_(cleanEmail);
      throw new Error('Invalid email or password.');
    }
    clearAuthFailures_(cleanEmail);
    const token = signSessionToken_(matched.email, matched.role);
    return {
      ok: true,
      token: token,
      userPermissions: resolveUserPermissions_(rawObj, matched.email, sec)
    };
  }

  if (hasMaster) {
    if (!verifyPasswordHash_(pwd, sec.masterPassSalt, sec.masterPassHash)) {
      recordAuthFailure_(cleanEmail || '_master');
      throw new Error('Invalid workspace password.');
    }
    clearAuthFailures_(cleanEmail || '_master');
    const adminId = cleanEmail || '__workspace_admin__';
    return {
      ok: true,
      token: signSessionToken_(adminId, 'Super Admin'),
      userPermissions: resolveUserPermissions_(rawObj, adminId, sec)
    };
  }

  if (sec.requireLogin) {
    throw new Error('Login is required, but no Master Password or user password has been configured yet.');
  }

  const setupId = cleanEmail || '__setup__';
  return {
    ok: true,
    token: signSessionToken_(setupId, 'Super Admin'),
    userPermissions: resolveUserPermissions_(rawObj, setupId, sec)
  };
}

function assertAuthorizedForFn_(fn, a, perms) {
  if (!perms || !perms.authorized) {
    throw new Error('Authentication required: Unauthorized access. Please sign in.');
  }
  if (fn === 'saveUserAccessSettings' || fn === 'saveSecuritySettings') {
    if (!perms.canManageUsers) throw new Error('Permission denied: Super Admin access required.');
    return;
  }
  if (fn === 'clearCollectionDataCompletely' || fn === 'clearAllDataCompletely') {
    if (!hasPermAction_(perms, 'clearData')) throw new Error('Permission denied: Clear Data permission required.');
    return;
  }
  if (fn === 'connectChannelSheet' || fn === 'connectTabSheet' || fn === 'saveHeaderMappings' || fn === 'saveChannelSettings') {
    if (!hasPermAction_(perms, 'manageSettings')) throw new Error('Permission denied: Settings management permission required.');
    return;
  }
  if (fn === 'syncDeletionsFromSheets' || fn === 'syncTabSheetNow' || fn === 'syncRawRowsToSheet' ||
      fn === 'syncPaymentSheetChunk' || fn === 'syncRawPaymentsStage1' || fn === 'syncPaymentsFromSheetWithMapping' ||
      fn === 'uploadPdfToDrive' || fn === 'syncThreeBankSources') {
    if (!hasPermAction_(perms, 'syncSheets') && !hasPermAction_(perms, 'upload')) {
      throw new Error('Permission denied: Sync / Upload permission required.');
    }
    return;
  }
  if (fn === 'saveCollectionChunk') {
    const coll = a[0];
    if (coll === 'BankReco') {
      if (!hasPermAction_(perms, 'bankReco') && !hasPermAction_(perms, 'upload')) {
        throw new Error('Permission denied: Bank Reco permission required.');
      }
    } else if (coll === 'Sales') {
      if (!hasPermAction_(perms, 'upload') && !hasPermAction_(perms, 'updateStatus')) {
        throw new Error('Permission denied: Upload or Status Update permission required.');
      }
    } else if (!hasPermAction_(perms, 'upload')) {
      throw new Error('Permission denied: Upload permission required.');
    }
    return;
  }
  if (fn === 'loadCollectionChunk') {
    if (!canViewCollection_(perms, a[0])) {
      throw new Error('Permission denied: You do not have access to ' + a[0] + '.');
    }
    return;
  }
  if (fn === 'getPaymentAdviceSummary') {
    if (!canViewCollection_(perms, 'PaymentAdvice')) {
      throw new Error('Permission denied: You do not have access to Bank VS Payment Advice.');
    }
  }
}

function executeAuthorizedApi_(fn, args, token, apiSecret, isGasNative) {
  const a = Array.isArray(args) ? args : [];
  const sec = getSecuritySettingsRaw_();
  const storedApiSecret = String(getProps_().getProperty(API_SECRET_PROP) || '').trim();

  if (!isGasNative && sec.requireApiSecret && storedApiSecret) {
    if (!constantTimeEquals_(String(apiSecret || '').trim(), storedApiSecret)) {
      throw new Error('Unauthorized API bridge: Invalid or missing API Secret.');
    }
  }

  if (fn === 'ping') return { ok: true, time: new Date().toISOString() };
  if (fn === 'getAuthStatus') return getAuthStatus(!!isGasNative);
  if (fn === 'authenticateUser') return authenticateUser(a[0], a[1], !!isGasNative);
  if (fn === 'requestEmailOtp') return requestEmailOtp(a[0], a[1]);
  if (fn === 'verifyEmailOtpLogin') return verifyEmailOtpLogin(a[0], a[1]);
  if (fn === 'resetPasswordWithOtp') return resetPasswordWithOtp(a[0], a[1], a[2]);

  const prevCtx = _authContext;
  try {
    const cleanToken = String(token || '').trim();
    if (cleanToken) {
      const claims = verifySessionToken_(cleanToken);
      if (!claims) {
        throw new Error('Session expired or invalid. Please log in again.');
      }
      _authContext = {
        email: String(claims.email || '').trim().toLowerCase(),
        role: String(claims.role || ''),
        authenticated: true,
        isGasNative: !!isGasNative
      };
    } else if (isGasNative) {
      _authContext = {
        email: getActiveGasUserEmailOnly_(),
        authenticated: false,
        isGasNative: true
      };
    } else {
      _authContext = {
        email: '',
        authenticated: false,
        isGasNative: false
      };
    }

    const perms = getCurrentCallerPermissions_();
    assertAuthorizedForFn_(fn, a, perms);

    const handlers = {
      loadMeta: function () { return loadMeta(); },
      loadInitialBundle: function () { return loadInitialBundle(); },
      loadCollectionChunk: function () { return loadCollectionChunk(a[0], a[1], a[2]); },
      saveCollectionChunk: function () { return saveCollectionChunk(a[0], a[1], a[2], a[3]); },
      syncDeletionsFromSheets: function () { return syncDeletionsFromSheets(); },
      clearCollectionDataCompletely: function () { return clearCollectionDataCompletely(a[0]); },
      clearAllDataCompletely: function () { return clearAllDataCompletely(); },
      connectChannelSheet: function () { return connectChannelSheet(a[0], a[1]); },
      connectTabSheet: function () { return connectTabSheet(a[0], a[1], a[2]); },
      syncTabSheetNow: function () { return syncTabSheetNow(a[0]); },
      saveHeaderMappings: function () { return saveHeaderMappings(a[0]); },
      saveChannelSettings: function () { return saveChannelSettings(a[0]); },
      saveUserAccessSettings: function () { return saveUserAccessSettings(a[0]); },
      saveSecuritySettings: function () { return saveSecuritySettings(a[0]); },
      changeMyPassword: function () { return changeMyPassword(a[0], a[1], a[2]); },
      syncRawRowsToSheet: function () { return syncRawRowsToSheet(a[0], a[1], a[2], a[3]); },
      syncPaymentSheetChunk: function () { return syncPaymentSheetChunk(a[0], a[1], a[2], a[3]); },
      syncRawPaymentsStage1: function () { return syncRawPaymentsStage1(a[0], a[1], a[2], a[3]); },
      syncPaymentsFromSheetWithMapping: function () { return syncPaymentsFromSheetWithMapping(a[0], a[1]); },
      getPaymentAdviceSummary: function () { return getPaymentAdviceSummary(); },
      uploadPdfToDrive: function () { return uploadPdfToDrive(a[0], a[1]); },
      syncThreeBankSources: function () { return syncThreeBankSources(a[0]); }
    };
    if (!handlers[fn]) {
      throw new Error('Unknown API function: ' + fn);
    }
    return handlers[fn]();
  } finally {
    _authContext = prevCtx;
  }
}

function handleClientApi(fn, args, token) {
  return executeAuthorizedApi_(fn, args || [], token || '', '', true);
}

function doGet(e) {
  if (e && e.parameter && e.parameter.fn === 'ping') {
    return jsonResponse_({ ok: true, result: { ok: true, time: new Date().toISOString() } });
  }
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Luaak | Control Center')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const result = executeAuthorizedApi_(body.fn, body.args || [], body.token || '', body.apiSecret || '', false);
    return jsonResponse_({ ok: true, result: result });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSpreadsheet_() {
  if (_cachedSs) return _cachedSs;
  const props = getProps_();
  const id = props.getProperty('SSID');
  if (id) {
    _cachedSs = SpreadsheetApp.openById(id);
    return _cachedSs;
  }
  const ss = SpreadsheetApp.create('Luaak Data');
  props.setProperty('SSID', ss.getId());
  COLLECTIONS.forEach(function (n) { ss.insertSheet(n); });
  const def = ss.getSheetByName('Sheet1');
  if (def) ss.deleteSheet(def);
  _cachedSs = ss;
  return _cachedSs;
}

function openExtSpreadsheet_(sheetId) {
  if (!sheetId) return null;
  if (_extSsCache[sheetId]) return _extSsCache[sheetId];
  const ss = SpreadsheetApp.openById(sheetId);
  _extSsCache[sheetId] = ss;
  return ss;
}

function getSheet_(name) {
  const ss = getSpreadsheet_();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function extractSheetId_(urlOrId) {
  if (!urlOrId) return '';
  const str = String(urlOrId).trim();
  const match = str.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(str)) return str;
  return '';
}

function getChannelSettings_() {
  const raw = getProps_().getProperty('CHANNEL_SETTINGS');
  const saved = raw ? JSON.parse(raw) : {};
  const out = {};
  DEFAULT_CHANNELS.forEach(function (ch) {
    out[ch] = saved[ch] !== false;
  });
  return out;
}

function saveChannelSettings(settingsObj) {
  const clean = {};
  const src = settingsObj && typeof settingsObj === 'object' ? settingsObj : {};
  DEFAULT_CHANNELS.forEach(function (ch) {
    clean[ch] = src[ch] !== false;
  });
  getProps_().setProperty('CHANNEL_SETTINGS', JSON.stringify(clean));
  invalidateMetaCache_();
  return { ok: true, channelSettings: clean };
}

function getChannelSheetConfigs_() {
  const raw = getProps_().getProperty('CHANNEL_SHEETS');
  return raw ? JSON.parse(raw) : {};
}

function connectChannelSheet(channel, url) {
  const configs = getChannelSheetConfigs_();
  const trimmed = String(url || '').trim();
  if (!trimmed) {
    delete configs[channel];
    getProps_().setProperty('CHANNEL_SHEETS', JSON.stringify(configs));
    invalidateMetaCache_();
    return { ok: true, connected: false, channel: channel };
  }
  const sheetId = extractSheetId_(trimmed);
  if (!sheetId) {
    throw new Error('Invalid Google Sheet link');
  }
  const ss = SpreadsheetApp.openById(sheetId);
  const title = ss.getName();
  configs[channel] = {
    url: trimmed,
    sheetId: sheetId,
    title: title,
    connectedAt: new Date().toISOString()
  };
  getProps_().setProperty('CHANNEL_SHEETS', JSON.stringify(configs));
  invalidateMetaCache_();
  return {
    ok: true,
    connected: true,
    channel: channel,
    title: title,
    url: trimmed,
    sheetId: sheetId
  };
}

function getTabSheetConfigs_() {
  const raw = getProps_().getProperty('TAB_SHEETS');
  return raw ? JSON.parse(raw) : {};
}

function connectTabSheet(collectionName, url, destTabName) {
  if (COLLECTIONS.indexOf(collectionName) < 0) {
    throw new Error('Unknown collection: ' + collectionName);
  }
  const configs = getTabSheetConfigs_();
  const trimmed = String(url || '').trim();
  if (!trimmed) {
    delete configs[collectionName];
    getProps_().setProperty('TAB_SHEETS', JSON.stringify(configs));
    invalidateMetaCache_();
    return { ok: true, connected: false, collection: collectionName };
  }
  const sheetId = extractSheetId_(trimmed);
  if (!sheetId) {
    throw new Error('Invalid Google Sheet link or ID');
  }
  const ss = SpreadsheetApp.openById(sheetId);
  const title = ss.getName();
  const tabName = String(destTabName || '').trim() || collectionName;
  configs[collectionName] = {
    url: trimmed,
    sheetId: sheetId,
    title: title,
    tabName: tabName,
    connectedAt: new Date().toISOString()
  };
  getProps_().setProperty('TAB_SHEETS', JSON.stringify(configs));
  invalidateMetaCache_();
  return {
    ok: true,
    connected: true,
    collection: collectionName,
    title: title,
    url: trimmed,
    sheetId: sheetId,
    tabName: tabName
  };
}

function getHeaderMappings_() {
  const raw = getProps_().getProperty('HEADER_MAPPINGS_CHANNELS');
  return raw ? JSON.parse(raw) : null;
}

function saveHeaderMappings(mappingsObj) {
  getProps_().setProperty('HEADER_MAPPINGS_CHANNELS', JSON.stringify(mappingsObj || {}));
  invalidateMetaCache_();
  return { ok: true };
}

function getPushedMap_() {
  const raw = getProps_().getProperty('CHANNEL_PUSHED');
  return raw ? JSON.parse(raw) : {};
}
function setPushedMap_(m) {
  getProps_().setProperty('CHANNEL_PUSHED', JSON.stringify(m || {}));
}
function setMirrorFlag_(name) {
  const props = getProps_();
  if (props.getProperty('MIRRORED_' + name) !== '1') {
    props.setProperty('MIRRORED_' + name, '1');
  }
}
function hasMirrorFlag_(name) {
  return getProps_().getProperty('MIRRORED_' + name) === '1';
}

function resolveTabName_(cfg, tabName) {
  if (cfg.sheetId === getSpreadsheet_().getId() &&
      (tabName.indexOf(DB_PREFIX) === 0 || COLLECTIONS.indexOf(tabName) >= 0)) {
    return tabName + ' (upload)';
  }
  return tabName;
}

function appendRawRowsToTargetSheet_(sh, rawData2D, isFirstChunk, preserveFormat) {
  let rows = rawData2D;
  const lastRow = sh.getLastRow();

  if (isFirstChunk && lastRow > 0) {
    const incoming = rows[0];
    const existing = sh.getRange(1, 1, 1, Math.max(incoming.length, 1)).getValues()[0];
    const sameHeader = incoming.every(function (v, i) {
      return String(v).trim() === String(existing[i] === undefined ? '' : existing[i]).trim();
    });
    if (sameHeader) rows = rows.slice(1);
  }
  if (!rows.length) return 0;

  let maxCols = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].length > maxCols) maxCols = rows[i].length;
  }
  const normalized = rows.map(function (r) {
    const out = new Array(maxCols);
    for (let i = 0; i < maxCols; i++) {
      out[i] = r[i] !== undefined && r[i] !== null ? r[i] : '';
    }
    return out;
  });

  const startRow = lastRow + 1;
  const endRow = startRow + normalized.length - 1;
  const maxSheetRows = sh.getMaxRows();
  const maxSheetCols = sh.getMaxColumns();
  if (maxSheetRows < endRow) sh.insertRowsAfter(maxSheetRows, endRow - maxSheetRows);
  if (maxSheetCols < maxCols) sh.insertColumnsAfter(maxSheetCols, maxCols - maxSheetCols);

  const range = sh.getRange(startRow, 1, normalized.length, maxCols);
  if (preserveFormat) {
    range.setNumberFormat('@');
  }
  range.setValues(normalized);
  return normalized.length;
}

function syncRawRowsToSheet(channel, tabName, rawData2D, isFirstChunk) {
  const configs = getChannelSheetConfigs_();
  const cfg = configs[channel];
  if (!cfg || !cfg.sheetId) {
    return { synced: false, reason: 'No Google Sheet connected for ' + channel };
  }
  if (!rawData2D || !rawData2D.length) {
    return { synced: false, reason: 'No rows to sync' };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.openById(cfg.sheetId);
    tabName = resolveTabName_(cfg, tabName);
    let sh = ss.getSheetByName(tabName);
    if (!sh) sh = ss.insertSheet(tabName);

    const pm = getPushedMap_();
    const pmKey = cfg.sheetId + '|' + tabName;
    if (!pm[pmKey]) {
      pm[pmKey] = true;
      setPushedMap_(pm);
    }

    const added = appendRawRowsToTargetSheet_(sh, rawData2D, isFirstChunk, false);
    return {
      synced: true,
      channel: channel,
      tabName: tabName,
      sheetTitle: ss.getName(),
      rowCount: added
    };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================
// SHEET-WISE PAYMENT GOOGLE SHEET SYNC (EXACT FORMAT & SHEET NAMES)
// ============================================================
function syncPaymentSheetChunk(channel, excelSheetName, rawData2D, isFirstChunk) {
  const configs = getChannelSheetConfigs_();
  const cfg = configs[channel];
  if (!cfg || !cfg.sheetId) {
    return { synced: false, reason: 'No Google Sheet connected for ' + channel };
  }
  if (!rawData2D || !rawData2D.length) {
    return { synced: false, reason: 'No rows to sync' };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = openExtSpreadsheet_(cfg.sheetId);
    const isSharedSheetId = Object.keys(configs).some(function (c) {
      return c !== channel && configs[c] && configs[c].sheetId === cfg.sheetId;
    });
    const baseName = String(excelSheetName || 'Sheet1').trim() || 'Sheet1';
    const rawTabName = isSharedSheetId ? (channel + ' - ' + baseName) : baseName;
    const tabName = resolveTabName_(cfg, rawTabName);

    let sh = ss.getSheetByName(tabName);
    if (!sh) sh = ss.insertSheet(tabName);

    const pm = getPushedMap_();
    const pmKey = cfg.sheetId + '|' + tabName;
    if (!pm[pmKey]) {
      pm[pmKey] = true;
      setPushedMap_(pm);
    }

    // Preserve exact same-to-same formatting as Excel (@ text format before setValues)
    // Keep real numeric formatting for Flipkart Import Engine Consolidated_Data / Review_Queue
    const preserveFmt = !(channel === 'Flipkart' && (baseName === 'Consolidated_Data' || baseName === 'Review_Queue'));
    const added = appendRawRowsToTargetSheet_(sh, rawData2D, isFirstChunk, preserveFmt);
    if (isFirstChunk && sh.getLastRow() >= 1 && sh.getFrozenRows() !== 1) {
      try {
        sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold');
        sh.setFrozenRows(1);
      } catch (e) {}
    }

    return {
      synced: true,
      channel: channel,
      tabName: tabName,
      sheetTitle: ss.getName(),
      rowCount: added
    };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================
// TWO-STAGE PAYMENTS: STAGE 1 (RAW TO GOOGLE SHEET + STAGING)
// ============================================================
function syncRawPaymentsStage1(channel, tabName, rawData2D, isFirstChunk) {
  if (!rawData2D || !rawData2D.length) {
    return { ok: false, synced: false, reason: 'No rows to sync' };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    // 1. Save raw rows into hidden staging sheet (_raw_Payments_<Channel>)
    const mainSs = getSpreadsheet_();
    const stgName = RAW_PAYMENTS_PREFIX + channel;
    let stgSh = mainSs.getSheetByName(stgName);
    if (!stgSh) {
      stgSh = mainSs.insertSheet(stgName);
      try { stgSh.hideSheet(); } catch (e) {}
    }
    const stgAdded = appendRawRowsToTargetSheet_(stgSh, rawData2D, isFirstChunk, true);

    // 2. Sync exact raw rows directly to connected Channel Google Sheet (<Channel> - Payments)
    const configs = getChannelSheetConfigs_();
    const cfg = configs[channel];
    let sheetResult = { synced: false, reason: 'No Google Sheet connected for ' + channel };

    if (cfg && cfg.sheetId) {
      const extSs = openExtSpreadsheet_(cfg.sheetId);
      const resolvedTab = resolveTabName_(cfg, tabName || (channel + ' - Payments'));
      let extSh = extSs.getSheetByName(resolvedTab);
      if (!extSh) extSh = extSs.insertSheet(resolvedTab);

      const pm = getPushedMap_();
      const pmKey = cfg.sheetId + '|' + resolvedTab;
      if (!pm[pmKey]) {
        pm[pmKey] = true;
        setPushedMap_(pm);
      }

      const extAdded = appendRawRowsToTargetSheet_(extSh, rawData2D, isFirstChunk, true);
      sheetResult = {
        synced: true,
        channel: channel,
        tabName: resolvedTab,
        sheetTitle: extSs.getName(),
        rowCount: extAdded
      };
    }

    return {
      ok: true,
      stagedRows: stgAdded,
      sheetResult: sheetResult
    };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================
// TWO-STAGE PAYMENTS: STAGE 2 (READ GOOGLE SHEET + MAP + SHOW)
// ============================================================
function normalizeHeaderServer_(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
}

function getPaymentMappingKeywords_(mappingsObj, channel, key, fallbackDef) {
  if (mappingsObj && mappingsObj[channel] && mappingsObj[channel]['Payment received'] &&
      Array.isArray(mappingsObj[channel]['Payment received'][key])) {
    return mappingsObj[channel]['Payment received'][key];
  }
  if (mappingsObj && mappingsObj.ALL && mappingsObj.ALL['Payment received'] &&
      Array.isArray(mappingsObj.ALL['Payment received'][key])) {
    return mappingsObj.ALL['Payment received'][key];
  }
  return fallbackDef || [];
}

function buildPaymentSchemaForChannel_(mappingsObj, channel) {
  const schema = PAYMENT_SCHEMA_FIELDS.map(function (f) {
    return { key: f.key, type: f.type, def: f.def };
  });
  const customKeysSet = {};
  const addCustomFrom = function (tabMap) {
    if (!tabMap || typeof tabMap !== 'object') return;
    Object.keys(tabMap).forEach(function (k) {
      if (k.indexOf('custom_') === 0 && !customKeysSet[k]) {
        customKeysSet[k] = true;
        schema.push({ key: k, type: 'str', def: [k.replace(/^custom_/, '').replace(/_/g, ' ')] });
      }
    });
  };
  if (mappingsObj && mappingsObj.ALL) addCustomFrom(mappingsObj.ALL['Payment received']);
  if (mappingsObj && mappingsObj[channel]) addCustomFrom(mappingsObj[channel]['Payment received']);
  return schema;
}

function buildPaymentIndexMap_(mappingsObj, channel, schema, rows, headerRows) {
  const r0 = rows[0] || [];
  const r1 = headerRows === 2 ? (rows[1] || []) : [];
  const maxCols = Math.max(r0.length, r1.length);
  const labels = [];
  for (let i = 0; i < maxCols; i++) {
    const a = normalizeHeaderServer_(r0[i]);
    const b = headerRows === 2 ? normalizeHeaderServer_(r1[i]) : '';
    labels.push((a + ' ' + b).trim());
  }

  const used = {};
  const map = {};

  // Pass 1: exact normalized match
  schema.forEach(function (dst) {
    const kws = getPaymentMappingKeywords_(mappingsObj, channel, dst.key, dst.def);
    if (!kws.length) return;
    for (let i = 0; i < labels.length; i++) {
      if (used[i] || !labels[i]) continue;
      for (let j = 0; j < kws.length; j++) {
        const nk = normalizeHeaderServer_(kws[j]);
        if (nk && labels[i] === nk) {
          map[dst.key] = i;
          used[i] = true;
          return;
        }
      }
    }
  });

  // Pass 2: substring match
  schema.forEach(function (dst) {
    if (map[dst.key] !== undefined) return;
    const kws = getPaymentMappingKeywords_(mappingsObj, channel, dst.key, dst.def);
    if (!kws.length) return;
    for (let i = 0; i < labels.length; i++) {
      if (used[i] || !labels[i]) continue;
      for (let j = 0; j < kws.length; j++) {
        const nk = normalizeHeaderServer_(kws[j]);
        if (nk && labels[i].indexOf(nk) !== -1) {
          map[dst.key] = i;
          used[i] = true;
          return;
        }
      }
    }
  });

  return map;
}

function detectPaymentHeaderServer_(mappingsObj, channel, schema, rows) {
  let best = { count: -1, headerRows: 1, start: 0, dataStart: 1, map: {} };
  const limit = Math.min(12, rows.length);
  const hrs = [1, 2];
  for (let h = 0; h < hrs.length; h++) {
    const hr = hrs[h];
    for (let s = 0; s < limit; s++) {
      if (hr === 2 && s + 1 >= rows.length) continue;
      const map = buildPaymentIndexMap_(mappingsObj, channel, schema, rows.slice(s), hr);
      const count = Object.keys(map).length;
      if (count > best.count) {
        best = { count: count, headerRows: hr, start: s, dataStart: s + hr, map: map };
      }
    }
  }
  return best;
}

function transformRawPaymentSheetRows_(channel, rawValues, mappingsObj, tz) {
  if (!rawValues || rawValues.length < 2) return [];
  const schema = buildPaymentSchemaForChannel_(mappingsObj, channel);
  const best = detectPaymentHeaderServer_(mappingsObj, channel, schema, rawValues);
  const idxMap = best.map;
  const out = [];

  for (let r = best.dataStart; r < rawValues.length; r++) {
    const row = rawValues[r];
    if (!row) continue;
    let hasData = false;
    const rawKeys = [];
    for (let c = 0; c < row.length; c++) {
      const s = normalizeVal_(row[c], tz);
      if (s) {
        hasData = true;
        if (rawKeys.length < 6) rawKeys.push(s);
      }
    }
    if (!hasData) continue;

    const item = { channel: channel };
    schema.forEach(function (f) {
      const colIdx = idxMap[f.key];
      const hasCol = colIdx !== undefined;
      const rawVal = hasCol ? row[colIdx] : '';
      if (f.type === 'num') {
        item[f.key] = hasCol ? parseCleanNumberServer_(rawVal) : 0;
      } else {
        item[f.key] = hasCol ? normalizeVal_(rawVal, tz) : '';
      }
    });

    if (!item.neftRef) {
      item.neftRef = 'NEFT-' + Math.floor(10000 + Math.random() * 90000);
      item._autoKeys = ['neftRef'];
    }
    if (rawKeys.length) item._rawKeys = rawKeys;
    out.push(item);
  }
  return out;
}

function syncPaymentsFromSheetWithMapping(channelFilter, mappingsObj) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const mappings = mappingsObj || getHeaderMappings_() || {};
    const configs = getChannelSheetConfigs_();
    const mainSs = getSpreadsheet_();
    const tz = Session.getScriptTimeZone();

    let targetChannels = [];
    if (!channelFilter || channelFilter === 'ALL') {
      const chSet = {};
      Object.keys(configs).forEach(function (c) { chSet[c] = true; });
      mainSs.getSheets().forEach(function (sh) {
        const n = sh.getName();
        if (n.indexOf(RAW_PAYMENTS_PREFIX) === 0) {
          chSet[n.substring(RAW_PAYMENTS_PREFIX.length)] = true;
        }
      });
      targetChannels = Object.keys(chSet);
    } else {
      targetChannels = [channelFilter];
    }

    const processedSet = {};
    const processedChannels = [];
    const newItems = [];

    targetChannels.forEach(function (ch) {
      let sh = null;
      const cfg = configs[ch];
      if (cfg && cfg.sheetId) {
        try {
          const extSs = openExtSpreadsheet_(cfg.sheetId);
          const tabName = resolveTabName_(cfg, ch + CHANNEL_TAB_SUFFIX.Payments);
          sh = extSs.getSheetByName(tabName);
        } catch (e) {}
      }
      if (!sh) {
        sh = mainSs.getSheetByName(RAW_PAYMENTS_PREFIX + ch);
      }
      if (!sh) return;

      const lastRow = sh.getLastRow();
      const lastCol = sh.getLastColumn();
      if (lastRow <= 1 || lastCol < 1) {
        processedSet[ch] = true;
        processedChannels.push(ch);
        return;
      }

      const rawValues = sh.getRange(1, 1, lastRow, lastCol).getValues();
      const mapped = transformRawPaymentSheetRows_(ch, rawValues, mappings, tz);
      for (let i = 0; i < mapped.length; i++) {
        newItems.push(mapped[i]);
      }
      processedSet[ch] = true;
      processedChannels.push(ch);
    });

    const existing = readAllItems_('Payments');
    const kept = existing.filter(function (it) {
      return it && !processedSet[it.channel];
    });
    const updatedPayments = newItems.concat(kept);

    writeJson_(getDbSheet_('Payments'), updatedPayments);
    try { writeMirror_('Payments', updatedPayments); } catch (e) {}
    try { syncCollectionToTabSheet_('Payments', updatedPayments); } catch (e) {}

    return {
      ok: true,
      syncedCount: newItems.length,
      totalCount: updatedPayments.length,
      channels: processedChannels,
      items: updatedPayments.length <= MAX_BUNDLE_ROWS ? updatedPayments : null
    };
  } finally {
    lock.releaseLock();
  }
}

const SALES_COLUMNS = [
  ['Channel', 'channel'], ['Order Line ID', 'lineId'], ['Order ID', 'id'], ['Date', 'date'],
  ['SKU ID', 'sku'], ['SKU', 'skuName'], ['Total Amount', 'amount'], ['Status', 'status'],
  ['state', 'state'], ['Invoice Number', 'invoiceNumber'], ['Invoice Date', 'invoiceDate'],
  ['Without Tax', 'withoutTax'], ['IGST', 'igst'], ['CGST', 'cgst'], ['SGST', 'sgst'],
  ['Invoice Value', 'invoiceValue'], ['Invoice Status', 'invoiceStatus']
];

const RETURNS_COLUMNS = [
  ['Channel', 'channel'], ['Order Line ID', 'lineId'], ['Order ID', 'orderId'], ['Return date', 'returnDate'],
  ['SKU ID', 'sku'], ['SKU', 'skuName'], ['state', 'state'], ['Total Amount', 'amount'],
  ['Reason', 'reason'], ['Status', 'status'], ['Credit note Number', 'creditNoteNumber'],
  ['Credit note date', 'creditNoteDate'], ['Without Tax', 'withoutTax'], ['IGST', 'igst'],
  ['CGST', 'cgst'], ['SGST', 'sgst'], ['Credit note value', 'creditNoteValue'], ['Credit Note Status', 'creditNoteStatus']
];

const PRODUCTS_COLUMNS = [
  ['SL No.', 'slNo'], ['SKU ID', 'sku'], ['SKU', 'name'], ['HSN Code', 'hsn'],
  ['Product Cost', 'cost'], ['QTY', 'qty'], ['Total Product cost', 'totalCost'], ['Location', 'location']
];

const RATE_CARDS_COLUMNS = [
  ['Channel', 'channel'], ['Category / Tier', 'category'], ['Min Price', 'minPrice'], ['Max Price', 'maxPrice'],
  ['Commission %', 'commissionPct'], ['Fixed Fee', 'fixedFee'], ['Shipping Fee', 'shippingFee'],
  ['Reverse Shipping', 'reverseFee'], ['GST %', 'gstPct'], ['Effective From', 'effectiveFrom']
];

const EXPENSES_COLUMNS = [
  ['Channel', 'channel'], ['Month', 'month'], ['Document Type', 'type'], ['Document No', 'docNo'],
  ['Date', 'date'], ['Original Invoice No', 'origNo'], ['Description', 'desc'],
  ['Base Price', 'base'], ['IGST Amount', 'igst'], ['CGST Amount', 'cgst'], ['SGST Amount', 'sgst'],
  ['Total Amount', 'total'], ['PDF Link', 'pdfLink']
];

function parseJsonRows_(values) {
  const items = [];
  for (let i = 0; i < values.length; i++) {
    const raw = values[i][0];
    if (!raw) continue;
    try {
      const o = JSON.parse(raw);
      if (o && typeof o === 'object' && !Array.isArray(o)) items.push(o);
    } catch (e) {}
  }
  return items;
}

function writeJson_(sh, items) {
  const oldLast = sh.getLastRow();
  if (items.length) {
    const maxRows = sh.getMaxRows();
    if (maxRows < items.length) sh.insertRowsAfter(maxRows, items.length - maxRows);
    const rows = items.map(function (i) { return [JSON.stringify(i)]; });
    sh.getRange(1, 1, rows.length, 1).setValues(rows);
  }
  if (oldLast > items.length) {
    sh.getRange(items.length + 1, 1, oldLast - items.length, 1).clearContent();
  }
}

function getColsForCollection_(name) {
  if (name === 'Sales') return SALES_COLUMNS;
  if (name === 'Returns') return RETURNS_COLUMNS;
  if (name === 'Products') return PRODUCTS_COLUMNS;
  if (name === 'RateCards') return RATE_CARDS_COLUMNS;
  if (name === 'Expenses') return EXPENSES_COLUMNS;
  return null;
}

// Recover tabular rows from visible Mirror Sheet if _db_ sheet is empty
function recoverFromVisibleSheet_(ss, name) {
  const vis = ss.getSheetByName(name);
  if (!vis) return [];
  const lastRow = vis.getLastRow();
  const lastCol = vis.getLastColumn();
  if (lastRow < 1 || lastCol < 1) return [];

  // Single batch read of the visible sheet
  const allVals = vis.getRange(1, 1, lastRow, lastCol).getValues();

  // 1. Check if column A contains legacy JSON strings
  const jsonItems = [];
  for (let i = 0; i < allVals.length; i++) {
    const raw = allVals[i][0];
    if (typeof raw === 'string' && raw.charAt(0) === '{') {
      try {
        const o = JSON.parse(raw);
        if (o && typeof o === 'object' && !Array.isArray(o)) jsonItems.push(o);
      } catch (e) {}
    }
  }
  if (jsonItems.length > 0) return jsonItems;

  // 2. Otherwise parse tabular mirror rows using column definitions
  if (lastRow <= 1) return [];
  const cols = getColsForCollection_(name);
  const headers = allVals[0].map(function (h) { return String(h || '').trim().toLowerCase(); });

  const keyByIdx = [];
  headers.forEach(function (h, idx) {
    if (cols) {
      const found = cols.find(function (c) { return c[0].toLowerCase() === h; });
      keyByIdx[idx] = found ? found[1] : String(allVals[0][idx] || '').trim();
    } else {
      keyByIdx[idx] = String(allVals[0][idx] || '').trim();
    }
  });

  const numFields = {
    amount: 1, withoutTax: 1, igst: 1, cgst: 1, sgst: 1, invoiceValue: 1,
    creditNoteValue: 1, slNo: 1, cost: 1, qty: 1, totalCost: 1,
    minPrice: 1, maxPrice: 1, commissionPct: 1, fixedFee: 1, shippingFee: 1,
    reverseFee: 1, gstPct: 1, invoiceAmount: 1, commission: 1, settledAmount: 1,
    credit: 1, debit: 1, bankAmount: 1, adviceAmount: 1, diff: 1
  };
  const tz = Session.getScriptTimeZone();

  const out = [];
  for (let r = 1; r < allVals.length; r++) {
    const row = allVals[r];
    let hasData = false;
    const obj = {};
    for (let c = 0; c < keyByIdx.length; c++) {
      const k = keyByIdx[c];
      if (!k) continue;
      let val = row[c];
      if (val !== '' && val !== null && val !== undefined) hasData = true;
      if (val instanceof Date) {
        val = Utilities.formatDate(val, tz, 'yyyy-MM-dd');
      } else if (numFields[k]) {
        const cleaned = String(val ?? '').replace(/[₹$,%\s]/g, '').trim();
        const num = parseFloat(cleaned);
        val = isNaN(num) ? 0 : num;
      } else {
        val = val === null || val === undefined ? '' : String(val).trim();
      }
      obj[k] = val;
    }
    if (hasData) out.push(obj);
  }
  return out;
}

function getDbSheet_(name) {
  const ss = getSpreadsheet_();
  let sh = ss.getSheetByName(DB_PREFIX + name);
  if (!sh) {
    sh = ss.insertSheet(DB_PREFIX + name);
    try { sh.hideSheet(); } catch (e) {}
  }
  if (sh.getLastRow() === 0) {
    const recovered = recoverFromVisibleSheet_(ss, name);
    if (recovered.length) {
      writeJson_(sh, recovered);
      try { writeMirror_(name, recovered); } catch (e) {}
    }
  }
  return sh;
}

function readAllItems_(name) {
  const sh = getDbSheet_(name);
  const last = sh.getLastRow();
  return last === 0 ? [] : parseJsonRows_(sh.getRange(1, 1, last, 1).getValues());
}

function writeTableToSheet_(sh, name, items) {
  const oldLastRow = sh.getLastRow();
  const oldLastCol = sh.getLastColumn();

  if (!items.length) {
    if (oldLastRow > 0) sh.clearContents();
    return;
  }

  let cols;
  if (name === 'Sales') {
    cols = SALES_COLUMNS.slice();
  } else if (name === 'Returns') {
    cols = RETURNS_COLUMNS.slice();
  } else if (name === 'Products') {
    cols = PRODUCTS_COLUMNS.slice();
  } else if (name === 'RateCards') {
    cols = RATE_CARDS_COLUMNS.slice();
  } else if (name === 'Expenses') {
    cols = EXPENSES_COLUMNS.slice();
  } else {
    const keySet = {};
    const keys = [];
    for (let i = 0; i < items.length; i++) {
      const o = items[i];
      const oKeys = Object.keys(o);
      for (let j = 0; j < oKeys.length; j++) {
        const k = oKeys[j];
        if (k.charAt(0) !== '_' && !keySet[k]) {
          keySet[k] = true;
          keys.push(k);
        }
      }
    }
    cols = keys.map(function (k) { return [k, k]; });
  }

  const colCount = cols.length;
  const rowCount = items.length + 1;
  const table = new Array(rowCount);
  table[0] = cols.map(function (c) { return c[0]; });

  // Track which columns contain string values to apply '@' format in a single batch call
  const isTextCol = new Array(colCount).fill(false);

  for (let idx = 0; idx < items.length; idx++) {
    const o = items[idx];
    const row = new Array(colCount);
    for (let ci = 0; ci < colCount; ci++) {
      const key = cols[ci][1];
      let val;
      if (name === 'Products' && key === 'slNo') {
        val = o.slNo || (idx + 1);
      } else if (name === 'Products' && key === 'totalCost') {
        const q = Number(o.qty !== undefined ? o.qty : (o.stock || 0));
        const cst = Number(o.cost || 0);
        val = o.totalCost !== undefined ? o.totalCost : (cst * q);
      } else {
        const v = o[key];
        if (v === undefined || v === null) val = '';
        else val = typeof v === 'object' ? JSON.stringify(v) : v;
      }
      if (typeof val === 'string' && val !== '') isTextCol[ci] = true;
      row[ci] = val;
    }
    table[idx + 1] = row;
  }

  const maxRows = sh.getMaxRows();
  const maxCols = sh.getMaxColumns();
  if (maxRows < rowCount) sh.insertRowsAfter(maxRows, rowCount - maxRows);
  if (maxCols < colCount) sh.insertColumnsAfter(maxCols, colCount - maxCols);

  // Batch clear only leftover rows/columns outside the new table bounds
  if (oldLastRow > rowCount) {
    sh.getRange(rowCount + 1, 1, oldLastRow - rowCount, Math.max(oldLastCol, colCount)).clearContent();
  }
  if (oldLastCol > colCount) {
    sh.getRange(1, colCount + 1, Math.min(oldLastRow, rowCount), oldLastCol - colCount).clearContent();
  }

  // Batch setNumberFormats in one call instead of one call per column
  const fmtRow = isTextCol.map(function (t) { return t ? '@' : 'General'; });
  const formats = new Array(rowCount);
  for (let r = 0; r < rowCount; r++) formats[r] = fmtRow;
  const targetRange = sh.getRange(1, 1, rowCount, colCount);
  targetRange.setNumberFormats(formats);
  targetRange.setValues(table);

  if (oldLastRow === 0 || sh.getFrozenRows() !== 1) {
    sh.getRange(1, 1, 1, colCount).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
}

function writeMirror_(name, items) {
  const sh = getSheet_(name);
  writeTableToSheet_(sh, name, items);
  setMirrorFlag_(name);
}

function syncCollectionToTabSheet_(name, items) {
  const configs = getTabSheetConfigs_();
  const cfg = configs[name];
  if (!cfg || !cfg.sheetId) {
    return { synced: false, reason: 'No Google Sheet configured for ' + name };
  }
  const ss = openExtSpreadsheet_(cfg.sheetId);
  const tabName = resolveTabName_(cfg, cfg.tabName || name);
  const sh = ss.getSheetByName(tabName) || ss.insertSheet(tabName);
  writeTableToSheet_(sh, name, items || []);
  return {
    synced: true,
    collection: name,
    sheetTitle: ss.getName(),
    tabName: tabName,
    rowCount: (items || []).length
  };
}

function syncTabSheetNow(collectionName) {
  if (COLLECTIONS.indexOf(collectionName) < 0) {
    throw new Error('Unknown collection: ' + collectionName);
  }
  const cfg = getTabSheetConfigs_()[collectionName];
  if (!cfg || !cfg.sheetId) {
    throw new Error('No Google Sheet configured for ' + collectionName);
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const items = readAllItems_(collectionName);
    return syncCollectionToTabSheet_(collectionName, items);
  } finally {
    lock.releaseLock();
  }
}

function normalizeVal_(v, tz) {
  if (v === '' || v === null || v === undefined) return '';
  if (v instanceof Date) {
    return Utilities.formatDate(v, tz || Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(v).trim();
}

function itemCandidateKeys_(name, item, tz) {
  const keys = [];
  if (Array.isArray(item._rawKeys) && item._rawKeys.length) {
    item._rawKeys.forEach(function (k) {
      const s = normalizeVal_(k, tz);
      if (s && keys.indexOf(s) < 0) keys.push(s);
    });
  }
  const autoKeys = Array.isArray(item._autoKeys) ? item._autoKeys : [];
  const fields = KEY_FIELDS[name] || [];
  for (let i = 0; i < fields.length; i++) {
    if (autoKeys.indexOf(fields[i]) >= 0) continue;
    const s = normalizeVal_(item[fields[i]], tz);
    if (s && !/^(LN|ORD|NEFT|SKU|RC)-\d{5}$/.test(s) && keys.indexOf(s) < 0) {
      keys.push(s);
    }
  }
  if ((name === 'PaymentAdvice' || name === 'Payments') && !keys.length) {
    Object.keys(item).forEach(function (k) {
      if (k === 'channel' || k.charAt(0) === '_') return;
      const s = normalizeVal_(item[k], tz);
      if (s && keys.indexOf(s) < 0 && keys.length < 6) keys.push(s);
    });
  }
  return keys;
}

function readSheetKeys_(sh) {
  const last = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (last <= 1 || lastCol < 1) return { empty: true, set: {} };

  // Single batch read (getValues instead of double getDisplayValues + getValues)
  const rawValues = sh.getRange(2, 1, last - 1, lastCol).getValues();
  const tz = Session.getScriptTimeZone();
  const set = {};
  let hasAnyDataRow = false;

  for (let r = 0; r < rawValues.length; r++) {
    let rowHasValue = false;
    const row = rawValues[r];
    for (let c = 0; c < row.length; c++) {
      const val = normalizeVal_(row[c], tz);
      if (val) {
        set[val] = true;
        rowHasValue = true;
      }
    }
    if (rowHasValue) hasAnyDataRow = true;
  }

  return { empty: !hasAnyDataRow, set: set };
}

function itemExistsInSheetInfo_(name, item, info, tz) {
  if (info.empty) return false;
  const candidates = itemCandidateKeys_(name, item, tz);
  if (!candidates.length) return true;
  return candidates.some(function (k) {
    return info.set[k] === true;
  });
}

function reconcileWithSheets_(name, items) {
  if (!items || !items.length) return items;
  let out = items;
  const tz = Session.getScriptTimeZone();

  const suffix = CHANNEL_TAB_SUFFIX[name];
  if (suffix !== undefined) {
    const configs = getChannelSheetConfigs_();
    Object.keys(configs).forEach(function (ch) {
      const cfg = configs[ch];
      if (!cfg || !cfg.sheetId || !out.length) return;
      const tabName = resolveTabName_(cfg, ch + suffix);
      try {
        const ss = openExtSpreadsheet_(cfg.sheetId);
        const sh = ss.getSheetByName(tabName);
        if (!sh) return;
        const info = readSheetKeys_(sh);
        if (info.empty) {
          out = out.filter(function (it) {
            return it.channel && it.channel !== ch;
          });
        } else {
          out = out.filter(function (it) {
            if (it.channel && it.channel !== ch) return true;
            return itemExistsInSheetInfo_(name, it, info, tz);
          });
        }
      } catch (e) {}
    });
  }

  const tabCfg = getTabSheetConfigs_()[name];
  if (tabCfg && tabCfg.sheetId && out.length) {
    try {
      const ss = openExtSpreadsheet_(tabCfg.sheetId);
      const tabName = resolveTabName_(tabCfg, tabCfg.tabName || name);
      const sh = ss.getSheetByName(tabName);
      if (sh) {
        const info = readSheetKeys_(sh);
        if (info.empty) {
          out = [];
        } else {
          out = out.filter(function (it) {
            return itemExistsInSheetInfo_(name, it, info, tz);
          });
        }
      }
    } catch (e) {}
  }

  if (hasMirrorFlag_(name) && out.length) {
    try {
      const sh = getSpreadsheet_().getSheetByName(name);
      if (sh) {
        const info = readSheetKeys_(sh);
        if (info.empty) {
          out = [];
        } else {
          out = out.filter(function (it) {
            return itemExistsInSheetInfo_(name, it, info, tz);
          });
        }
      }
    } catch (e) {}
  }
  return out;
}

function reconcileAndPersist_(name, items) {
  if (!items || !items.length) return items || [];
  const cleaned = reconcileWithSheets_(name, items);
  if (cleaned.length !== items.length) {
    writeJson_(getDbSheet_(name), cleaned);
    try { writeMirror_(name, cleaned); } catch (e) {}
    try { syncCollectionToTabSheet_(name, cleaned); } catch (e) {}
  }
  return cleaned;
}

// ============================================================
// PAYMENT ADVICE GROUPING & SUMMARY HELPERS
// ============================================================
function parseCleanNumberServer_(v) {
  if (typeof v === 'number') return isNaN(v) ? 0 : v;
  const cleaned = String(v === null || v === undefined ? '' : v).replace(/[₹$,%\s]/g, '').trim();
  const n = parseFloat(cleaned);
  return isNaN(n) ? 0 : n;
}

function extractAdviceSummaryFields_(item, tz) {
  if (!item || typeof item !== 'object') {
    return { paymentId: '', paymentDate: '', amount: 0, sheetName: 'Sheet1' };
  }
  const keys = Object.keys(item).filter(function (k) {
    return k !== 'channel' && k.charAt(0) !== '_';
  });

  function findByPatterns(patterns) {
    for (let p = 0; p < patterns.length; p++) {
      const rx = patterns[p];
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const v = item[k];
        if (v !== undefined && v !== null && String(v).trim() !== '' && rx.test(k)) {
          return v;
        }
      }
    }
    return '';
  }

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
    paymentId: normalizeVal_(paymentIdRaw, tz),
    paymentDate: normalizeVal_(paymentDateRaw, tz),
    amount: parseCleanNumberServer_(amountRaw),
    sheetName: String(item._sheetName || 'Sheet1').trim() || 'Sheet1'
  };
}

function groupPaymentAdviceItems_(items) {
  const tz = Session.getScriptTimeZone();
  const groupMap = {};
  const ordered = [];

  (items || []).forEach(function (item) {
    if (!item || typeof item !== 'object') return;
    const f = extractAdviceSummaryFields_(item, tz);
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

function getPaymentAdviceSummary() {
  const items = readAllItems_('PaymentAdvice');
  return groupPaymentAdviceItems_(items);
}

// ============================================================
// LOADING (cached metadata + single-call initial bundle + chunked fallback)
// ============================================================
function loadMeta() {
  const cache = CacheService.getScriptCache();
  let baseMeta = null;
  try {
    const cached = cache.get(META_CACHE_KEY);
    if (cached) baseMeta = JSON.parse(cached);
  } catch (e) {}

  if (!baseMeta) {
    baseMeta = {
      sheetUrl: getSpreadsheet_().getUrl(),
      channelSettings: getChannelSettings_(),
      channelSheets: getChannelSheetConfigs_(),
      tabSheets: getTabSheetConfigs_(),
      headerMappings: getHeaderMappings_()
    };
    try { cache.put(META_CACHE_KEY, JSON.stringify(baseMeta), META_CACHE_TTL); } catch (e) {}
  }

  const userPermissions = getCurrentCallerPermissions_();
  const meta = {
    channelSettings: baseMeta.channelSettings,
    channelSheets: baseMeta.channelSheets,
    tabSheets: baseMeta.tabSheets,
    headerMappings: baseMeta.headerMappings,
    userPermissions: userPermissions
  };
  if (hasPermAction_(userPermissions, 'syncSheets')) {
    meta.sheetUrl = baseMeta.sheetUrl;
  }
  if (userPermissions.canManageUsers) {
    meta.userAccessSettings = getUserAccessSettings_();
    meta.securitySettings = getPublicSecuritySettings_();
  }
  return meta;
}

function loadInitialBundle() {
  const meta = loadMeta();
  const perms = meta.userPermissions;
  const priorityOrder = ['Sales', 'Returns', 'Products', 'Payments', 'RateCards', 'PurchaseOrders', 'BankDetails', 'PaymentAdvice', 'BankReco'];
  const data = {};
  const complete = {};
  const totals = {};
  let rowsLoaded = 0;

  for (let i = 0; i < priorityOrder.length; i++) {
    const name = priorityOrder[i];
    if (!canViewCollection_(perms, name)) {
      totals[name] = 0;
      data[name] = [];
      complete[name] = true;
      continue;
    }
    const sh = getDbSheet_(name);
    const total = sh.getLastRow();

    if (total === 0) {
      totals[name] = 0;
      data[name] = [];
      complete[name] = true;
    } else if (rowsLoaded + total <= MAX_BUNDLE_ROWS) {
      const rawItems = parseJsonRows_(sh.getRange(1, 1, total, 1).getValues());
      const cleaned = reconcileAndPersist_(name, rawItems);
      totals[name] = cleaned.length;
      data[name] = cleaned;
      complete[name] = true;
      rowsLoaded += cleaned.length;
    } else {
      totals[name] = total;
      complete[name] = false;
    }
  }

  return {
    meta: meta,
    data: data,
    complete: complete,
    totals: totals
  };
}

function loadCollectionChunk(name, offset, limit) {
  if (COLLECTIONS.indexOf(name) < 0) throw new Error('Unknown collection: ' + name);
  offset = Number(offset) || 0;
  limit = Math.max(1, Math.min(Number(limit) || 2000, 3000));
  if (offset === 0) {
    const rawItems = readAllItems_(name);
    const cleaned = reconcileAndPersist_(name, rawItems);
    const slice = cleaned.slice(0, limit);
    return { items: slice, total: cleaned.length, next: slice.length };
  }
  const sh = getDbSheet_(name);
  const total = sh.getLastRow();
  const n = Math.min(limit, total - offset);
  if (n <= 0) return { items: [], total: total, next: total };
  const items = parseJsonRows_(sh.getRange(offset + 1, 1, n, 1).getValues());
  return { items: items, total: total, next: offset + n };
}

// ============================================================
// SAVING (direct batch write for single-chunk, staging sheet for multi-chunk)
// ============================================================
function saveCollectionChunk(name, items, isFirst, isLast) {
  if (COLLECTIONS.indexOf(name) < 0) throw new Error('Unknown collection: ' + name);
  items = items || [];
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = getSpreadsheet_();

    // Fast path: single-chunk save writes directly to _db_ sheet without insert/delete sheet overhead
    if (isFirst && isLast) {
      const dbSh = getDbSheet_(name);
      writeJson_(dbSh, items);
      try { writeMirror_(name, items); } catch (e) {}
      try { syncCollectionToTabSheet_(name, items); } catch (e) {}
      return { ok: true };
    }

    const stgName = STG_PREFIX + name;
    let stg = ss.getSheetByName(stgName);

    if (isFirst) {
      if (stg) ss.deleteSheet(stg);
      stg = ss.insertSheet(stgName);
    } else if (!stg) {
      throw new Error('Staging sheet missing - please save again');
    }

    if (items.length) {
      const startRow = stg.getLastRow() + 1;
      const endRow = startRow + items.length - 1;
      const maxRows = stg.getMaxRows();
      if (maxRows < endRow) stg.insertRowsAfter(maxRows, endRow - maxRows);
      stg.getRange(startRow, 1, items.length, 1).setValues(items.map(function (i) { return [JSON.stringify(i)]; }));
    }

    if (isLast) {
      const total = stg.getLastRow();
      const allItems = total > 0 ? parseJsonRows_(stg.getRange(1, 1, total, 1).getValues()) : [];
      const old = ss.getSheetByName(DB_PREFIX + name);
      if (old) ss.deleteSheet(old);
      stg.setName(DB_PREFIX + name);
      try { stg.hideSheet(); } catch (e) {}
      try { writeMirror_(name, allItems); } catch (e) {}
      try { syncCollectionToTabSheet_(name, allItems); } catch (e) {}
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================
// PDF DRIVE UPLOAD (EXPENSES) & 3-BANK SHEET AUTO-MERGE
// ============================================================
const PDF_DRIVE_FOLDER_NAME = 'Expenses PDFs';
const PDF_SHARE_ANYONE_WITH_LINK = true;

const THREE_BANK_DEFAULT_SOURCES = [
  { name: 'Bank 1', id: '1czB1iieFXBi-bu_ovUKB9hYs9_VUM7cIOuuWpWcNUqM', gid: 1951151529, headerRow: 1 },
  { name: 'Bank 2', id: '1PjYlwbXs4NprjsZE3M7Dlg5bmmNjwVe0K8gY0Ah1K2Q', gid: 0, headerRow: 1 },
  { name: 'Bank 3', id: '1vazmYPlGuMF5CxC_3jyqY0E7dAn5z_oaZ2CMijJuSCc', gid: 55444123, headerRow: 1 }
];
const BANK_MONTH_NAMES_ = ['January', 'February', 'March', 'April', 'May', 'June',
                           'July', 'August', 'September', 'October', 'November', 'December'];

function getPdfFolder_() {
  const it = DriveApp.getFoldersByName(PDF_DRIVE_FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(PDF_DRIVE_FOLDER_NAME);
}

function uploadPdfToDrive(name, base64) {
  let safeName = String(name || 'file.pdf').replace(/[\\\/:*?"<>|]+/g, '__');
  if (!/\.pdf$/i.test(safeName)) safeName += '.pdf';

  const folder = getPdfFolder_();
  const existing = folder.getFilesByName(safeName);
  let file;
  let reused = false;
  if (existing.hasNext()) {
    file = existing.next();
    reused = true;
  } else {
    const bytes = Utilities.base64Decode(String(base64 || ''));
    const blob = Utilities.newBlob(bytes, 'application/pdf', safeName);
    file = folder.createFile(blob);
  }

  if (PDF_SHARE_ANYONE_WITH_LINK) {
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (e) {}
  }

  const id = file.getId();
  return {
    ok: true,
    id: id,
    reused: reused,
    downloadUrl: 'https://drive.google.com/uc?export=download&id=' + id,
    viewUrl: 'https://drive.google.com/file/d/' + id + '/view'
  };
}

function validDate_(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y: y, m: mo, d: d };
}

function parseBankDate_(v, dateOrder) {
  if (v === null || v === undefined || v === '') return null;
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return null;
    return { y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate() };
  }
  if (typeof v === 'number') {
    if (v > 20000 && v < 80000) {
      const dt = new Date(Math.round((v - 25569) * 86400 * 1000));
      return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
    }
    return null;
  }
  const s = String(v).trim();
  const order = dateOrder || 'MDY';
  let m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
  if (m) return validDate_(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));

  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (m) {
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    let yy = parseInt(m[3], 10);
    if (yy < 100) yy += 2000;
    let mon, day;
    if (a > 12 && b <= 12) { day = a; mon = b; }
    else if (b > 12 && a <= 12) { mon = a; day = b; }
    else if (order === 'DMY') { day = a; mon = b; }
    else { mon = a; day = b; }
    return validDate_(yy, mon, day);
  }

  m = s.match(/^(\d{1,2})[ \-\/]([A-Za-z]{3,})[ \-\/,]*(\d{2,4})/);
  if (m) {
    const mi = BANK_MONTH_NAMES_.map(function (x) { return x.slice(0, 3).toLowerCase(); }).indexOf(m[2].slice(0, 3).toLowerCase());
    if (mi >= 0) {
      let y2 = parseInt(m[3], 10);
      if (y2 < 100) y2 += 2000;
      return validDate_(y2, mi + 1, parseInt(m[1], 10));
    }
  }
  return null;
}

function findBankDateCol_(headers, targetHeader) {
  function clean(s) { return String(s).toLowerCase().replace(/[^a-z0-9]/g, ''); }
  const target = clean(targetHeader || 'Bank Entry Date');
  for (let i = 0; i < headers.length; i++) if (clean(headers[i]) === target) return i;
  for (let i = 0; i < headers.length; i++) {
    const c = clean(headers[i]);
    if (c.indexOf('entry') >= 0 && c.indexOf('date') >= 0) return i;
  }
  for (let i = 0; i < headers.length; i++) if (clean(headers[i]).indexOf('date') >= 0) return i;
  return -1;
}

function numFromBankCell_(v) {
  if (typeof v === 'number') return isNaN(v) ? 0 : v;
  const s = String(v === undefined || v === null ? '' : v).replace(/[\u20B9,\s]/g, '').trim();
  if (!s) return 0;
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

function findColIdx_(headers, patterns) {
  const cleaned = headers.map(function (h) { return String(h).toLowerCase().replace(/[^a-z0-9]/g, ''); });
  for (let p = 0; p < patterns.length; p++) {
    const pat = patterns[p];
    const exact = cleaned.indexOf(pat);
    if (exact >= 0) return exact;
  }
  for (let p = 0; p < patterns.length; p++) {
    const pat = patterns[p];
    for (let i = 0; i < cleaned.length; i++) {
      if (cleaned[i].indexOf(pat) >= 0) return i;
    }
  }
  return -1;
}

function syncThreeBankSources(sourcesConfig) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    throw new Error('Another Bank Sync is already running, please try again shortly.');
  }
  try {
    const opts = (sourcesConfig && !Array.isArray(sourcesConfig) && typeof sourcesConfig === 'object') ? sourcesConfig : {};
    const sources = Array.isArray(sourcesConfig)
      ? sourcesConfig
      : (Array.isArray(opts.sources) && opts.sources.length ? opts.sources : THREE_BANK_DEFAULT_SOURCES);
    const dateHeader = String(opts.dateHeader || 'Bank Entry Date');
    const dateOrder = String(opts.dateOrder || 'MDY');
    const monthWithYear = !!opts.monthWithYear;

    const notes = [];
    const allHeaders = [];
    const perSource = [];

    sources.forEach(function (src) {
      if (!src || !src.id) return;
      const srcName = String(src.name || 'Bank');
      const headerRow = Math.max(1, parseInt(src.headerRow, 10) || 1);
      let book;
      try {
        book = SpreadsheetApp.openById(extractSheetId_(src.id));
      } catch (e) {
        notes.push(srcName + ': sheet access failed (' + (e && e.message ? e.message : e) + ')');
        return;
      }
      const targetGid = src.gid !== undefined && src.gid !== null && src.gid !== '' ? Number(src.gid) : null;
      const sh = targetGid !== null
        ? book.getSheets().filter(function (s) { return s.getSheetId() === targetGid; })[0]
        : book.getSheets()[0];
      if (!sh) {
        notes.push(srcName + ': tab (gid ' + targetGid + ') not found');
        return;
      }

      const vals = sh.getDataRange().getValues();
      if (vals.length < headerRow) {
        notes.push(srcName + ': no data rows found');
        return;
      }

      const seen = {};
      const hdr = vals[headerRow - 1].map(function (h, i) {
        let n = String(h).trim();
        if (n === '') n = 'Column ' + (i + 1);
        if (seen[n]) { seen[n]++; n = n + ' (' + seen[n] + ')'; } else { seen[n] = 1; }
        return n;
      });
      hdr.forEach(function (n) { if (allHeaders.indexOf(n) < 0) allHeaders.push(n); });

      const rows = [];
      for (let r = headerRow; r < vals.length; r++) {
        const row = vals[r];
        const empty = row.every(function (c) { return String(c).trim() === ''; });
        if (!empty) rows.push(row);
      }
      perSource.push({ name: srcName, hdr: hdr, rows: rows });
    });

    if (!perSource.length) {
      return { synced: false, rows: [], count: 0, notes: notes, summary: 'No bank data found. ' + notes.join('; ') };
    }

    const width = allHeaders.length;
    const dateCol = findBankDateCol_(allHeaders, dateHeader);
    if (dateCol < 0) notes.push('"' + dateHeader + '" column not found, Month could not be extracted');

    const utrCol = findColIdx_(allHeaders, ['utr', 'utrno', 'utrnumber', 'neftref', 'refno', 'referenceno', 'chequerefno', 'transactionid']);
    const descCol = findColIdx_(allHeaders, ['description', 'narration', 'particulars', 'remarks', 'details']);
    const creditCol = findColIdx_(allHeaders, ['credit', 'creditamount', 'deposit', 'depositamount', 'cr', 'amount']);
    const debitCol = findColIdx_(allHeaders, ['debit', 'debitamount', 'withdrawal', 'withdrawalamount', 'dr']);
    const bankNameCol = findColIdx_(allHeaders, ['bankname', 'bank', 'accountno', 'account']);

    const items = [];
    let noDate = 0;
    const tz = Session.getScriptTimeZone();

    perSource.forEach(function (p) {
      p.rows.forEach(function (row) {
        const line = new Array(width);
        for (let i = 0; i < width; i++) line[i] = '';
        p.hdr.forEach(function (n, ci) {
          line[allHeaders.indexOf(n)] = row[ci];
        });

        const dt = dateCol >= 0 ? parseBankDate_(line[dateCol], dateOrder) : null;
        let monthName = '';
        let key = 99999999;
        let dateIso = dateCol >= 0 ? String(line[dateCol] || '').trim() : '';
        if (dt) {
          monthName = BANK_MONTH_NAMES_[dt.m - 1] + (monthWithYear ? ' ' + dt.y : '');
          key = dt.y * 10000 + dt.m * 100 + dt.d;
          dateIso = dt.y + '-' + ('0' + dt.m).slice(-2) + '-' + ('0' + dt.d).slice(-2);
        } else if (dateCol >= 0) {
          noDate++;
          if (Object.prototype.toString.call(line[dateCol]) === '[object Date]' && !isNaN(line[dateCol].getTime())) {
            dateIso = Utilities.formatDate(line[dateCol], tz, 'yyyy-MM-dd');
          }
        }

        const mappedObj = {
          channel: 'Manual',
          date: dateIso,
          month: monthName,
          utr: utrCol >= 0 ? String(line[utrCol] || '').trim() : '',
          description: descCol >= 0 ? String(line[descCol] || '').trim() : '',
          credit: creditCol >= 0 ? numFromBankCell_(line[creditCol]) : 0,
          debit: debitCol >= 0 ? numFromBankCell_(line[debitCol]) : 0,
          bankName: bankNameCol >= 0 && String(line[bankNameCol] || '').trim() ? String(line[bankNameCol]).trim() : p.name
        };

        items.push({ line: line, month: monthName, key: key, idx: items.length, mapped: mappedObj });
      });
    });

    items.sort(function (a, b) { return a.key - b.key || a.idx - b.idx; });

    const insertAt = dateCol >= 0 ? dateCol + 1 : width;
    const finalHeaders = allHeaders.slice();
    finalHeaders.splice(insertAt, 0, 'Month');
    const finalWidth = finalHeaders.length;

    const out = items.map(function (it) {
      const l = it.line.slice();
      l.splice(insertAt, 0, it.month);
      return l;
    });

    try {
      const ss = getSpreadsheet_();
      const tab = ss.getSheetByName('Bank Data') || ss.insertSheet('Bank Data');
      tab.clearContents();
      const maxR = tab.getMaxRows();
      const maxC = tab.getMaxColumns();
      if (maxR < out.length + 2) tab.insertRowsAfter(maxR, (out.length + 2) - maxR);
      if (maxC < finalWidth + 2) tab.insertColumnsAfter(maxC, (finalWidth + 2) - maxC);
      tab.getRange(1, 1, 1, finalWidth).setValues([finalHeaders]).setFontWeight('bold');
      if (out.length) tab.getRange(2, 1, out.length, finalWidth).setValues(out);
      tab.setFrozenRows(1);
    } catch (e) {}

    if (noDate) notes.push(noDate + ' rows had missing/unparsed dates');
    const mappedRows = items.map(function (it) { return it.mapped; });
    return {
      synced: true,
      count: mappedRows.length,
      headers: finalHeaders,
      rows: mappedRows,
      notes: notes,
      summary: mappedRows.length + ' rows synced across ' + perSource.length + ' bank sheet(s).' + (notes.length ? ' ' + notes.join('; ') : '')
    };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================
// OPTIONAL: remove rows that were deleted in the Google Sheets
// ============================================================
function syncDeletionsFromSheets() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  const removed = {};
  try {
    COLLECTIONS.forEach(function (name) {
      const items = readAllItems_(name);
      const cleaned = reconcileAndPersist_(name, items);
      removed[name] = items.length - cleaned.length;
    });
    invalidateMetaCache_();
  } finally {
    lock.releaseLock();
  }
  return { ok: true, removed: removed };
}

function clearCollectionDataCompletely(name) {
  if (COLLECTIONS.indexOf(name) < 0) throw new Error('Unknown collection: ' + name);
  const ss = getSpreadsheet_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const dbSh = ss.getSheetByName(DB_PREFIX + name);
    if (dbSh && dbSh.getLastRow() > 0) dbSh.clearContents();
    const visSh = ss.getSheetByName(name);
    if (visSh && visSh.getLastRow() > 0) visSh.clearContents();
    if (name === 'Payments') {
      ss.getSheets().forEach(function (sh) {
        if (sh.getName().indexOf(RAW_PAYMENTS_PREFIX) === 0 && sh.getLastRow() > 0) {
          sh.clearContents();
        }
      });
    }
    setMirrorFlag_(name);
    try { syncCollectionToTabSheet_(name, []); } catch (e) {}
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

function clearAllDataCompletely() {
  const ss = getSpreadsheet_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    COLLECTIONS.forEach(function (name) {
      const dbSh = ss.getSheetByName(DB_PREFIX + name);
      if (dbSh && dbSh.getLastRow() > 0) dbSh.clearContents();
      const visSh = ss.getSheetByName(name);
      if (visSh && visSh.getLastRow() > 0) visSh.clearContents();
      setMirrorFlag_(name);
      try { syncCollectionToTabSheet_(name, []); } catch (e) {}
    });
    ss.getSheets().forEach(function (sh) {
      if (sh.getName().indexOf(RAW_PAYMENTS_PREFIX) === 0 && sh.getLastRow() > 0) {
        sh.clearContents();
      }
    });
    getProps_().deleteProperty('CHANNEL_PUSHED');
    invalidateMetaCache_();
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}
