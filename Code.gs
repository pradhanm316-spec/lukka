const COLLECTIONS = ['Orders', 'Sales', 'Products', 'Returns', 'PurchaseOrders', 'Payments', 'BankDetails', 'PaymentAdvice', 'BankReco'];
const DEFAULT_CHANNELS = ['Amazon', 'Flipkart', 'Shopify', 'Myntra', 'AJIO', 'Meesho', 'Snapdeal', 'Manual'];
const DB_PREFIX = '_db_';
const STG_PREFIX = '_stg_';
const RAW_PAYMENTS_PREFIX = '_raw_Payments_';
const META_CACHE_KEY = 'LUAAK_META_V1';
const META_CACHE_TTL = 600;
const MAX_BUNDLE_ROWS = 2000;

const USER_ACCESS_PROP = 'USER_ACCESS_SETTINGS';
const USER_ROLES = ['Super Admin', 'Admin', 'User'];
const APP_TABS = ['Dashboard', 'Reconciliation', 'Sales', 'Returns', 'Payment received', 'Bank VS Payment Advice', 'Rate Card', 'Inventory', 'Setting'];
const APP_ACTIONS = ['upload', 'clearData', 'bankReco', 'updateStatus', 'syncSheets', 'manageSettings'];

const KEY_FIELDS = {
  Sales: ['lineId', 'id', 'invoiceNumber', 'sku'],
  Returns: ['lineId', 'orderId', 'creditNoteNumber', 'sku'],
  Payments: ['orderLineId', 'sellerOrderId', 'neftRef'],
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
// USER ACCESS & ROLE MANAGEMENT
// ============================================================
function getCurrentUserEmail_() {
  let email = '';
  try {
    email = Session.getActiveUser().getEmail() || '';
  } catch (e) {}
  if (!email) {
    try {
      email = Session.getEffectiveUser().getEmail() || '';
    } catch (e) {}
  }
  return String(email || '').trim().toLowerCase();
}

function normalizeAccessEntry_(u) {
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
  return {
    email: email,
    role: role,
    allowedTabs: allowedTabs,
    allowedActions: allowedActions
  };
}

function getUserAccessSettings_() {
  const raw = getProps_().getProperty(USER_ACCESS_PROP);
  if (!raw) return { users: [] };
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed && parsed.users) ? parsed.users : [];
    const seen = {};
    const users = [];
    list.forEach(function (u) {
      const clean = normalizeAccessEntry_(u);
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

function resolveUserPermissions_(settings, email) {
  const users = (settings && Array.isArray(settings.users)) ? settings.users : [];
  // When no users are configured yet, grant the active/deploying user Super Admin access
  if (users.length === 0) {
    return {
      email: email || '',
      role: 'Super Admin',
      authorized: true,
      isUnconfigured: true,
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

function saveUserAccessSettings(settingsObj) {
  const currentEmail = getCurrentUserEmail_();
  const existing = getUserAccessSettings_();
  const currentPerms = resolveUserPermissions_(existing, currentEmail);
  if (!currentPerms.canManageUsers) {
    throw new Error('Permission denied: Only a Super Admin can update User Access Settings.');
  }

  const rawUsers = settingsObj && Array.isArray(settingsObj.users) ? settingsObj.users : [];
  const seen = {};
  const cleanUsers = [];
  rawUsers.forEach(function (u) {
    const clean = normalizeAccessEntry_(u);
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
  invalidateMetaCache_();

  const savedView = { users: cleanUsers };
  return {
    ok: true,
    userAccessSettings: savedView,
    userPermissions: resolveUserPermissions_(savedView, currentEmail)
  };
}

function doGet(e) {
  if (e && e.parameter && e.parameter.fn) {
    return handleApiCall_(e.parameter.fn, []);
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
    return handleApiCall_(body.fn, body.args || []);
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function handleApiCall_(fn, args) {
  try {
    const a = Array.isArray(args) ? args : [];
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
      syncRawRowsToSheet: function () { return syncRawRowsToSheet(a[0], a[1], a[2], a[3]); },
      syncPaymentSheetChunk: function () { return syncPaymentSheetChunk(a[0], a[1], a[2], a[3]); },
      syncRawPaymentsStage1: function () { return syncRawPaymentsStage1(a[0], a[1], a[2], a[3]); },
      syncPaymentsFromSheetWithMapping: function () { return syncPaymentsFromSheetWithMapping(a[0], a[1]); },
      getPaymentAdviceSummary: function () { return getPaymentAdviceSummary(); },
      ping: function () { return { ok: true, time: new Date().toISOString() }; }
    };
    if (!handlers[fn]) {
      throw new Error('Unknown API function: ' + fn);
    }
    return jsonResponse_({ ok: true, result: handlers[fn]() });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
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
    const added = appendRawRowsToTargetSheet_(sh, rawData2D, isFirstChunk, true);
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
  let meta = null;
  try {
    const cached = cache.get(META_CACHE_KEY);
    if (cached) meta = JSON.parse(cached);
  } catch (e) {}

  if (!meta) {
    meta = {
      sheetUrl: getSpreadsheet_().getUrl(),
      channelSettings: getChannelSettings_(),
      channelSheets: getChannelSheetConfigs_(),
      tabSheets: getTabSheetConfigs_(),
      headerMappings: getHeaderMappings_()
    };
    try { cache.put(META_CACHE_KEY, JSON.stringify(meta), META_CACHE_TTL); } catch (e) {}
  }

  // Resolve user permissions per-request outside the shared cache
  const accessSettings = getUserAccessSettings_();
  const userPermissions = resolveUserPermissions_(accessSettings, getCurrentUserEmail_());
  meta.userPermissions = userPermissions;
  if (userPermissions.canManageUsers) {
    meta.userAccessSettings = accessSettings;
  }
  return meta;
}

function loadInitialBundle() {
  const meta = loadMeta();
  const priorityOrder = ['Sales', 'Returns', 'Products', 'Payments', 'RateCards', 'PurchaseOrders', 'BankDetails', 'PaymentAdvice', 'BankReco'];
  const data = {};
  const complete = {};
  const totals = {};
  let rowsLoaded = 0;

  for (let i = 0; i < priorityOrder.length; i++) {
    const name = priorityOrder[i];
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
