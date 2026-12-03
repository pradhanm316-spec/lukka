const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const INDEX_PATH = path.join(__dirname, 'index.html');
const ENV_GAS_URL = String(process.env.GAS_WEBAPP_URL || '').trim();
const ENV_GAS_SECRET = String(process.env.GAS_API_SECRET || '').trim();
const MAX_BODY_BYTES = 25 * 1024 * 1024; // 25 MB for chunked uploads

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};

const rateBuckets = new Map();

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

  if (rateBuckets.size > 2000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (now >= v.resetAt) rateBuckets.delete(k);
    }
  }
  return rec.count <= maxReq;
}

function sendJson(res, status, obj) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, Object.assign({}, SECURITY_HEADERS, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }));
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

const server = http.createServer(async (req, res) => {
  const reqUrl = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && reqUrl === '/healthz') {
    sendJson(res, 200, { ok: true, status: 'healthy' });
    return;
  }

  if (req.method === 'GET' && reqUrl === '/api/config') {
    sendJson(res, 200, {
      ok: true,
      hasEnvGasUrl: isAllowedGasUrl(ENV_GAS_URL),
      hasApiSecret: !!ENV_GAS_SECRET
    });
    return;
  }

  if (req.method === 'POST' && reqUrl === '/api/gas') {
    try {
      const ip = getClientIp(req);
      if (!checkRateLimit(ip, 'gas', 180, 60 * 1000)) {
        sendJson(res, 429, { ok: false, error: 'Too many requests. Please slow down and try again shortly.' });
        return;
      }

      const raw = await readRequestBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const fn = String(body.fn || '').trim();
      if (!/^[a-zA-Z0-9_]{1,64}$/.test(fn)) {
        sendJson(res, 400, { ok: false, error: 'Invalid API function name.' });
        return;
      }

      const isAuthCall = (fn === 'authenticateUser' || fn === 'requestEmailOtp' || fn === 'verifyEmailOtpLogin' || fn === 'resetPasswordWithOtp');
      if (isAuthCall && !checkRateLimit(ip, 'auth', 15, 5 * 60 * 1000)) {
        sendJson(res, 429, { ok: false, error: 'Too many authentication attempts. Please wait 5 minutes.' });
        return;
      }

      const targetUrl = isAllowedGasUrl(ENV_GAS_URL) ? ENV_GAS_URL : String(body.targetUrl || '').trim();

      if (!isAllowedGasUrl(targetUrl)) {
        sendJson(res, 400, {
          ok: false,
          error: 'Valid Google Apps Script Web App URL (https://script.google.com/...) is required.'
        });
        return;
      }

      const forwardPayload = {
        fn: fn,
        args: Array.isArray(body.args) ? body.args : [],
        token: String(body.token || '')
      };
      if (ENV_GAS_SECRET) {
        forwardPayload.apiSecret = ENV_GAS_SECRET;
      }

      const upstreamRes = await fetch(targetUrl, {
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
        });
        return;
      }

      sendJson(res, 200, parsed);
    } catch (err) {
      sendJson(res, 500, {
        ok: false,
        error: err && err.message ? err.message : 'Proxy request failed'
      });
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
      res.writeHead(200, Object.assign({}, SECURITY_HEADERS, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache'
      }));
      res.end(html);
    });
    return;
  }

  res.writeHead(404, Object.assign({}, SECURITY_HEADERS, { 'Content-Type': 'text/plain; charset=utf-8' }));
  res.end('Not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Luaak Control Center running on http://0.0.0.0:' + PORT);
});
