const COLLECTIONS = ['Orders', 'Sales', 'Products', 'Returns', 'PurchaseOrders', 'Payments', 'RateCards'];
const CHANNELS = ['Amazon', 'Flipkart', 'Shopify', 'Myntra', 'AJIO', 'Meesho', 'Snapdeal', 'Manual'];
const DB_PREFIX = '_db_';
const LUAAK_FOLDER_NAME = 'Luaak';

const COLLECTION_TAB_NAME = {
  Sales: 'Sales',
  Returns: 'Returns',
  Payments: 'Payments',
  Products: 'Inventory',
  RateCards: 'Rate Card',
  Orders: 'Orders',
  PurchaseOrders: 'PurchaseOrders'
};

const KEY_FIELDS = {
  Sales: ['lineId', 'id', 'invoiceNumber', 'sku'],
  Returns: ['lineId', 'orderId', 'creditNoteNumber', 'sku'],
  Payments: ['orderLineId', 'sellerOrderId', 'neftRef'],
  Products: ['sku', 'name'],
  RateCards: ['id', 'channel', 'category'],
  PurchaseOrders: ['id'],
  Orders: ['id']
};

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

const PAYMENTS_COLUMNS = [
  ['Channel', 'channel'], ['NEFT_Ref', 'neftRef'], ['Payment_Date', 'paymentDate'],
  ['order_line_id', 'orderLineId'], ['seller_order_id', 'sellerOrderId'], ['Order_Type', 'orderType'],
  ['invoice Amount', 'invoiceAmount'], ['Commission', 'commission'], ['Shipping_Fee', 'shippingFee'],
  ['pick_and_pack_fee', 'pickAndPackFee'], ['fixed_fee', 'fixedFee'], ['Payment_Gateway_Fee', 'paymentGatewayFee'],
  ['Logistics_Commission', 'logisticsCommission'], ['NOD_Comment', 'nodComment'], ['Collection Fee', 'collectionFee'],
  ['Reverse Shipping Fee', 'reverseShippingFee'], ['No Cost Emi Fee Reimbursement', 'noCostEmiFeeReimbursement'],
  ['Installation Fee', 'installationFee'], ['Tech Visit Fee', 'techVisitFee'],
  ['Uninstallation & Packaging Fee', 'uninstallationPackagingFee'],
  ['Customer Add-ons Amount Recovery', 'customerAddonsRecovery'], ['Franchise Fee', 'franchiseFee'],
  ['Shopsy Marketing Fee', 'shopsyMarketingFee'], ['Product Cancellation', 'productCancellation'],
  ['Settled_Amount', 'settledAmount']
];

const PRODUCTS_COLUMNS = [
  ['Channel', 'channel'], ['SL No.', 'slNo'], ['SKU ID', 'sku'], ['SKU', 'name'], ['HSN Code', 'hsn'],
  ['Product Cost', 'cost'], ['QTY', 'qty'], ['Total Product cost', 'totalCost'], ['Location', 'location']
];

const RATE_CARDS_COLUMNS = [
  ['Channel', 'channel'], ['Category / Tier', 'category'], ['Min Price', 'minPrice'], ['Max Price', 'maxPrice'],
  ['Commission %', 'commissionPct'], ['Fixed Fee', 'fixedFee'], ['Shipping Fee', 'shippingFee'],
  ['Reverse Shipping', 'reverseFee'], ['GST %', 'gstPct'], ['Effective From', 'effectiveFrom']
];

const COLLECTION_COLUMNS = {
  Sales: SALES_COLUMNS,
  Returns: RETURNS_COLUMNS,
  Payments: PAYMENTS_COLUMNS,
  Products: PRODUCTS_COLUMNS,
  RateCards: RATE_CARDS_COLUMNS
};

const COLLECTION_NUM_FIELDS = {
  Sales: ['amount', 'withoutTax', 'igst', 'cgst', 'sgst', 'invoiceValue', 'qty'],
  Returns: ['amount', 'withoutTax', 'igst', 'cgst', 'sgst', 'creditNoteValue'],
  Payments: [
    'invoiceAmount', 'commission', 'shippingFee', 'pickAndPackFee', 'fixedFee',
    'paymentGatewayFee', 'logisticsCommission', 'collectionFee', 'reverseShippingFee',
    'noCostEmiFeeReimbursement', 'installationFee', 'techVisitFee',
    'uninstallationPackagingFee', 'customerAddonsRecovery', 'franchiseFee',
    'shopsyMarketingFee', 'productCancellation', 'settledAmount'
  ],
  Products: ['slNo', 'cost', 'qty', 'totalCost'],
  RateCards: ['minPrice', 'maxPrice', 'commissionPct', 'fixedFee', 'shippingFee', 'reverseFee', 'gstPct']
};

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
    let result;
    if (fn === 'loadAll') result = loadAll();
    else if (fn === 'saveCollection') result = saveCollection(args[0], args[1], args[2]);
    else if (fn === 'connectChannelSheet') result = connectChannelSheet(args[0], args[1]);
    else if (fn === 'saveHeaderMappings') result = saveHeaderMappings(args[0]);
    else if (fn === 'syncRawRowsToSheet') result = syncRawRowsToSheet(args[0], args[1], args[2], args[3]);
    else if (fn === 'clearCollectionDataCompletely') result = clearCollectionDataCompletely(args[0]);
    else if (fn === 'clearAllDataCompletely') result = clearAllDataCompletely();
    else if (fn === 'ping') result = { ok: true, time: new Date().toISOString() };
    else throw new Error('Unknown API function: ' + fn);
    return jsonResponse_({ ok: true, result: result });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function getOrCreateLuaakFolder_() {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty('LUAAK_FOLDER_ID');
  if (savedId) {
    try {
      const f = DriveApp.getFolderById(savedId);
      if (f && !f.isTrashed()) return f;
    } catch (e) {}
  }
  const it = DriveApp.getFoldersByName(LUAAK_FOLDER_NAME);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) {
      props.setProperty('LUAAK_FOLDER_ID', f.getId());
      return f;
    }
  }
  const created = DriveApp.createFolder(LUAAK_FOLDER_NAME);
  props.setProperty('LUAAK_FOLDER_ID', created.getId());
  return created;
}

function moveFileToLuaakFolder_(fileId) {
  try {
    const folder = getOrCreateLuaakFolder_();
    const file = DriveApp.getFileById(fileId);
    const parents = file.getParents();
    let alreadyInFolder = false;
    while (parents.hasNext()) {
      if (parents.next().getId() === folder.getId()) {
        alreadyInFolder = true;
        break;
      }
    }
    if (!alreadyInFolder) file.moveTo(folder);
  } catch (e) {}
}

function getSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SSID');
  if (id) {
    try {
      const ss = SpreadsheetApp.openById(id);
      if (!DriveApp.getFileById(id).isTrashed()) return ss;
    } catch (e) {}
  }
  const folder = getOrCreateLuaakFolder_();
  const existing = folder.getFilesByName('Luaak Data');
  while (existing.hasNext()) {
    const f = existing.next();
    if (!f.isTrashed() && f.getMimeType() === MimeType.GOOGLE_SHEETS) {
      props.setProperty('SSID', f.getId());
      return SpreadsheetApp.openById(f.getId());
    }
  }
  const ss = SpreadsheetApp.create('Luaak Data');
  props.setProperty('SSID', ss.getId());
  moveFileToLuaakFolder_(ss.getId());
  COLLECTIONS.forEach(function (n) { ss.insertSheet(n); });
  const def = ss.getSheetByName('Sheet1');
  if (def) ss.deleteSheet(def);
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

function getChannelSheetConfigs_() {
  const raw = PropertiesService.getScriptProperties().getProperty('CHANNEL_SHEETS');
  return raw ? JSON.parse(raw) : {};
}

function saveChannelSheetConfigs_(configs) {
  PropertiesService.getScriptProperties().setProperty('CHANNEL_SHEETS', JSON.stringify(configs || {}));
}

function discoverChannelSheetsInFolder_() {
  const folder = getOrCreateLuaakFolder_();
  const configs = getChannelSheetConfigs_();
  let changed = false;

  // Validate existing configs are not trashed
  Object.keys(configs).forEach(function (ch) {
    const cfg = configs[ch];
    if (!cfg || !cfg.sheetId) return;
    try {
      if (DriveApp.getFileById(cfg.sheetId).isTrashed()) {
        delete configs[ch];
        changed = true;
      }
    } catch (e) {}
  });

  // Scan spreadsheets inside Luaak folder matching channel names
  const files = folder.getFilesByType(MimeType.GOOGLE_SHEETS);
  while (files.hasNext()) {
    const f = files.next();
    if (f.isTrashed()) continue;
    const fname = String(f.getName() || '').trim();
    const matchedCh = CHANNELS.find(function (c) {
      return c.toLowerCase() === fname.toLowerCase();
    });
    if (matchedCh && (!configs[matchedCh] || configs[matchedCh].sheetId !== f.getId())) {
      const id = f.getId();
      configs[matchedCh] = {
        url: 'https://docs.google.com/spreadsheets/d/' + id + '/edit',
        sheetId: id,
        title: fname,
        folderId: folder.getId(),
        connectedAt: configs[matchedCh] ? configs[matchedCh].connectedAt : new Date().toISOString()
      };
      changed = true;
    }
  }

  if (changed) saveChannelSheetConfigs_(configs);
  return configs;
}

function getOrCreateChannelSheet_(channel) {
  const ch = String(channel || 'Manual').trim() || 'Manual';
  const configs = getChannelSheetConfigs_();
  const cfg = configs[ch];

  if (cfg && cfg.sheetId) {
    try {
      const f = DriveApp.getFileById(cfg.sheetId);
      if (f && !f.isTrashed()) {
        return { ss: SpreadsheetApp.openById(cfg.sheetId), cfg: cfg };
      }
    } catch (e) {}
  }

  const folder = getOrCreateLuaakFolder_();
  const existing = folder.getFilesByName(ch);
  while (existing.hasNext()) {
    const f = existing.next();
    if (!f.isTrashed() && f.getMimeType() === MimeType.GOOGLE_SHEETS) {
      const id = f.getId();
      const newCfg = {
        url: 'https://docs.google.com/spreadsheets/d/' + id + '/edit',
        sheetId: id,
        title: f.getName(),
        folderId: folder.getId(),
        connectedAt: new Date().toISOString()
      };
      configs[ch] = newCfg;
      saveChannelSheetConfigs_(configs);
      return { ss: SpreadsheetApp.openById(id), cfg: newCfg };
    }
  }

  const ss = SpreadsheetApp.create(ch);
  const newId = ss.getId();
  moveFileToLuaakFolder_(newId);
  const newCfg = {
    url: ss.getUrl(),
    sheetId: newId,
    title: ch,
    folderId: folder.getId(),
    connectedAt: new Date().toISOString()
  };
  configs[ch] = newCfg;
  saveChannelSheetConfigs_(configs);
  return { ss: ss, cfg: newCfg };
}

function connectChannelSheet(channel, url) {
  const configs = getChannelSheetConfigs_();
  const trimmed = String(url || '').trim();
  if (!trimmed) {
    delete configs[channel];
    saveChannelSheetConfigs_(configs);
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
  saveChannelSheetConfigs_(configs);
  return {
    ok: true,
    connected: true,
    channel: channel,
    title: title,
    url: trimmed,
    sheetId: sheetId
  };
}

function getHeaderMappings_() {
  const raw = PropertiesService.getScriptProperties().getProperty('HEADER_MAPPINGS_CHANNELS');
  return raw ? JSON.parse(raw) : null;
}

function saveHeaderMappings(mappingsObj) {
  PropertiesService.getScriptProperties().setProperty('HEADER_MAPPINGS_CHANNELS', JSON.stringify(mappingsObj || {}));
  return { ok: true };
}

function getPushedMap_() {
  const raw = PropertiesService.getScriptProperties().getProperty('CHANNEL_PUSHED');
  return raw ? JSON.parse(raw) : {};
}
function setPushedMap_(m) {
  PropertiesService.getScriptProperties().setProperty('CHANNEL_PUSHED', JSON.stringify(m || {}));
}
function setMirrorFlag_(name) {
  PropertiesService.getScriptProperties().setProperty('MIRRORED_' + name, '1');
}
function hasMirrorFlag_(name) {
  return PropertiesService.getScriptProperties().getProperty('MIRRORED_' + name) === '1';
}

function resolveTabName_(cfg, tabName) {
  if (cfg.sheetId === getSpreadsheet_().getId() &&
      (tabName.indexOf(DB_PREFIX) === 0 || COLLECTIONS.indexOf(tabName) >= 0)) {
    return tabName + ' (upload)';
  }
  return tabName;
}

function syncRawRowsToSheet(channel, tabName, rawData2D, isFirstChunk) {
  if (!rawData2D || !rawData2D.length) {
    return { synced: false, reason: 'No rows to sync' };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const resolved = getOrCreateChannelSheet_(channel);
    const ss = resolved.ss;
    const cfg = resolved.cfg;
    tabName = resolveTabName_(cfg, tabName);
    let sh = ss.getSheetByName(tabName);
    if (!sh) sh = ss.insertSheet(tabName);

    const pm = getPushedMap_();
    pm[cfg.sheetId + '|' + tabName] = true;
    setPushedMap_(pm);

    let rows = rawData2D;

    if (isFirstChunk && sh.getLastRow() > 0) {
      const incoming = rows[0];
      const existing = sh.getRange(1, 1, 1, Math.max(incoming.length, 1)).getValues()[0];
      const sameHeader = incoming.every(function (v, i) {
        return String(v).trim() === String(existing[i] === undefined ? '' : existing[i]).trim();
      });
      if (sameHeader) rows = rows.slice(1);
    }
    if (!rows.length) {
      return { synced: true, channel: channel, tabName: tabName, sheetTitle: ss.getName(), rowCount: 0 };
    }

    let maxCols = 0;
    rows.forEach(function (r) { if (r.length > maxCols) maxCols = r.length; });
    const normalized = rows.map(function (r) {
      const out = [];
      for (let i = 0; i < maxCols; i++) {
        out.push(r[i] !== undefined && r[i] !== null ? r[i] : '');
      }
      return out;
    });

    const startRow = sh.getLastRow() + 1;
    const endRow = startRow + normalized.length - 1;
    if (sh.getMaxRows() < endRow) sh.insertRowsAfter(sh.getMaxRows(), endRow - sh.getMaxRows());
    if (sh.getMaxColumns() < maxCols) sh.insertColumnsAfter(sh.getMaxColumns(), maxCols - sh.getMaxColumns());

    sh.getRange(startRow, 1, normalized.length, maxCols).setValues(normalized);
    SpreadsheetApp.flush();

    return {
      synced: true,
      channel: channel,
      tabName: tabName,
      sheetTitle: ss.getName(),
      sheetUrl: cfg.url,
      rowCount: normalized.length
    };
  } finally {
    lock.releaseLock();
  }
}

function getColsForCollection_(name, items) {
  if (COLLECTION_COLUMNS[name]) return COLLECTION_COLUMNS[name].slice();
  const keys = [];
  (items || []).forEach(function (o) {
    Object.keys(o).forEach(function (k) {
      if (k.indexOf('_') !== 0 && keys.indexOf(k) < 0) keys.push(k);
    });
  });
  return keys.map(function (k) { return [k, k]; });
}

function writeTableToSheet_(sh, cols, items, name) {
  sh.clearContents();
  if (!items || !items.length) return;
  const table = [cols.map(function (c) { return c[0]; })];
  items.forEach(function (o, idx) {
    table.push(cols.map(function (c) {
      if (name === 'Products' && c[1] === 'slNo') return o.slNo || (idx + 1);
      if (name === 'Products' && c[1] === 'totalCost') {
        const q = Number(o.qty !== undefined ? o.qty : (o.stock || 0));
        const cst = Number(o.cost || 0);
        return o.totalCost !== undefined ? o.totalCost : (cst * q);
      }
      const v = o[c[1]];
      if (v === undefined || v === null) return '';
      return typeof v === 'object' ? JSON.stringify(v) : v;
    }));
  });

  if (sh.getMaxRows() < table.length) sh.insertRowsAfter(sh.getMaxRows(), table.length - sh.getMaxRows());
  if (sh.getMaxColumns() < cols.length) sh.insertColumnsAfter(sh.getMaxColumns(), cols.length - sh.getMaxColumns());

  cols.forEach(function (c, ci) {
    const hasText = items.some(function (o) { return typeof o[c[1]] === 'string'; });
    if (hasText) sh.getRange(1, ci + 1, table.length, 1).setNumberFormat('@');
  });
  sh.getRange(1, 1, table.length, cols.length).setValues(table);
  sh.getRange(1, 1, 1, cols.length).setFontWeight('bold');
  sh.setFrozenRows(1);
}

function readItemsFromSheet_(sh, cols, numFields, fallbackChannel) {
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow <= 1 || lastCol < 1) return [];

  const values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(function (h) { return String(h || '').trim().toLowerCase(); });

  const keyByColIdx = {};
  headers.forEach(function (hdr, ci) {
    if (!hdr) return;
    const found = cols.find(function (c) {
      return c[0].toLowerCase() === hdr || c[1].toLowerCase() === hdr;
    });
    if (found) keyByColIdx[ci] = found[1];
  });

  const numSet = {};
  (numFields || []).forEach(function (k) { numSet[k] = true; });

  const tz = Session.getScriptTimeZone();
  const items = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    let hasData = false;
    const obj = {};
    Object.keys(keyByColIdx).forEach(function (ciStr) {
      const ci = Number(ciStr);
      const key = keyByColIdx[ci];
      let val = row[ci];
      if (val !== '' && val !== null && val !== undefined) hasData = true;
      if (val instanceof Date) {
        const hhmmss = Utilities.formatDate(val, tz, 'HH:mm:ss');
        val = hhmmss === '00:00:00'
          ? Utilities.formatDate(val, tz, 'yyyy-MM-dd')
          : Utilities.formatDate(val, tz, 'yyyy-MM-dd HH:mm:ss');
      }
      if (numSet[key]) {
        const n = typeof val === 'number'
          ? val
          : parseFloat(String(val || '0').replace(/[₹$,%\s,]/g, ''));
        obj[key] = isNaN(n) ? 0 : n;
      } else {
        obj[key] = (val === null || val === undefined) ? '' : String(val).trim();
      }
    });
    if (!hasData) continue;
    if (!obj.channel && fallbackChannel) obj.channel = fallbackChannel;
    items.push(obj);
  }
  return items;
}

function parseJsonRows_(values) {
  const items = [];
  values.forEach(function (r) {
    try {
      const o = JSON.parse(r[0]);
      if (o && typeof o === 'object' && !Array.isArray(o)) items.push(o);
    } catch (e) {}
  });
  return items;
}

function writeJson_(sh, items) {
  sh.clearContents();
  if (items.length) {
    sh.getRange(1, 1, items.length, 1).setValues(items.map(function (i) { return [JSON.stringify(i)]; }));
  }
}

function getDbSheet_(name) {
  const ss = getSpreadsheet_();
  let sh = ss.getSheetByName(DB_PREFIX + name);
  if (sh) return sh;
  sh = ss.insertSheet(DB_PREFIX + name);
  const legacy = ss.getSheetByName(name);
  if (legacy && legacy.getLastRow() > 0) {
    const items = parseJsonRows_(legacy.getRange(1, 1, legacy.getLastRow(), 1).getValues());
    if (items.length) {
      writeJson_(sh, items);
      try { writeMirror_(name, items); } catch (e) {}
    }
  }
  try { sh.hideSheet(); } catch (e) {}
  return sh;
}

function writeMirror_(name, items) {
  const sh = getSheet_(name);
  const cols = getColsForCollection_(name, items);
  writeTableToSheet_(sh, cols, items, name);
  setMirrorFlag_(name);
}

function fetchCollectionFromChannelSheets_(name, configs) {
  const tabName = COLLECTION_TAB_NAME[name];
  const cols = COLLECTION_COLUMNS[name];
  if (!tabName || !cols) return { foundAnyTab: false, items: [] };

  const numFields = COLLECTION_NUM_FIELDS[name] || [];
  let foundAnyTab = false;
  const allItems = [];

  Object.keys(configs).forEach(function (ch) {
    const cfg = configs[ch];
    if (!cfg || !cfg.sheetId) return;
    try {
      const ss = SpreadsheetApp.openById(cfg.sheetId);
      const sh = ss.getSheetByName(tabName);
      if (!sh) return;
      foundAnyTab = true;
      const rows = readItemsFromSheet_(sh, cols, numFields, ch);
      rows.forEach(function (it) { allItems.push(it); });
    } catch (e) {}
  });

  return { foundAnyTab: foundAnyTab, items: allItems };
}

function writeCollectionToChannelSheets_(name, items) {
  const tabName = COLLECTION_TAB_NAME[name];
  const cols = COLLECTION_COLUMNS[name];
  if (!tabName || !cols) return;

  const byChannel = {};
  (items || []).forEach(function (it) {
    const ch = String((it && it.channel) ? it.channel : 'Manual').trim() || 'Manual';
    if (!byChannel[ch]) byChannel[ch] = [];
    byChannel[ch].push(it);
  });

  // Auto-create Luaak folder + channel Google Sheet for every channel present in items
  Object.keys(byChannel).forEach(function (ch) {
    const resolved = getOrCreateChannelSheet_(ch);
    const ss = resolved.ss;
    let sh = ss.getSheetByName(tabName);
    if (!sh) sh = ss.insertSheet(tabName);
    writeTableToSheet_(sh, cols, byChannel[ch], name);
    const def = ss.getSheetByName('Sheet1');
    if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) {
      try { ss.deleteSheet(def); } catch (e) {}
    }
  });

  // Clear this collection tab in any connected channel sheet that no longer has items
  const configs = getChannelSheetConfigs_();
  Object.keys(configs).forEach(function (ch) {
    if (byChannel[ch]) return;
    const cfg = configs[ch];
    if (!cfg || !cfg.sheetId) return;
    try {
      const ss = SpreadsheetApp.openById(cfg.sheetId);
      const sh = ss.getSheetByName(tabName);
      if (sh) sh.clearContents();
    } catch (e) {}
  });
}

function loadAll() {
  const out = {};
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const folder = getOrCreateLuaakFolder_();
    const configs = discoverChannelSheetsInFolder_();

    COLLECTIONS.forEach(function (name) {
      const fromChannels = fetchCollectionFromChannelSheets_(name, configs);
      let items;
      if (fromChannels.foundAnyTab) {
        items = fromChannels.items;
        writeJson_(getDbSheet_(name), items);
        try { writeMirror_(name, items); } catch (e) {}
      } else {
        const sh = getDbSheet_(name);
        const last = sh.getLastRow();
        items = last === 0 ? [] : parseJsonRows_(sh.getRange(1, 1, last, 1).getValues());
      }
      out[name] = items.length ? items : null;
    });

    out.folderUrl = folder.getUrl();
    out.folderId = folder.getId();
  } finally {
    lock.releaseLock();
  }
  out.sheetUrl = getSpreadsheet_().getUrl();
  out.channelSheets = getChannelSheetConfigs_();
  out.headerMappings = getHeaderMappings_();
  return out;
}

function saveCollection(name, items, skipReconcile) {
  if (COLLECTIONS.indexOf(name) < 0) throw new Error('Unknown collection: ' + name);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const finalItems = items || [];
    writeCollectionToChannelSheets_(name, finalItems);
    writeJson_(getDbSheet_(name), finalItems);
    try { writeMirror_(name, finalItems); } catch (e) {}
    SpreadsheetApp.flush();
    return {
      ok: true,
      items: finalItems,
      removed: 0,
      channelSheets: getChannelSheetConfigs_(),
      folderUrl: getOrCreateLuaakFolder_().getUrl()
    };
  } finally {
    lock.releaseLock();
  }
}

function clearCollectionDataCompletely(name) {
  if (COLLECTIONS.indexOf(name) < 0) throw new Error('Unknown collection: ' + name);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = getSpreadsheet_();
    const dbSh = ss.getSheetByName(DB_PREFIX + name);
    if (dbSh) dbSh.clearContents();
    const visSh = ss.getSheetByName(name);
    if (visSh) visSh.clearContents();
    setMirrorFlag_(name);

    const tabName = COLLECTION_TAB_NAME[name];
    if (tabName) {
      const configs = getChannelSheetConfigs_();
      Object.keys(configs).forEach(function (ch) {
        const cfg = configs[ch];
        if (!cfg || !cfg.sheetId) return;
        try {
          const css = SpreadsheetApp.openById(cfg.sheetId);
          const sh = css.getSheetByName(tabName);
          if (sh) sh.clearContents();
        } catch (e) {}
      });
    }
    SpreadsheetApp.flush();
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
    const configs = getChannelSheetConfigs_();
    COLLECTIONS.forEach(function (name) {
      const dbSh = ss.getSheetByName(DB_PREFIX + name);
      if (dbSh) dbSh.clearContents();
      const visSh = ss.getSheetByName(name);
      if (visSh) visSh.clearContents();
      setMirrorFlag_(name);

      const tabName = COLLECTION_TAB_NAME[name];
      if (tabName) {
        Object.keys(configs).forEach(function (ch) {
          const cfg = configs[ch];
          if (!cfg || !cfg.sheetId) return;
          try {
            const css = SpreadsheetApp.openById(cfg.sheetId);
            const sh = css.getSheetByName(tabName);
            if (sh) sh.clearContents();
          } catch (e) {}
        });
      }
    });
    const props = PropertiesService.getScriptProperties();
    props.deleteProperty('CHANNEL_PUSHED');
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}
