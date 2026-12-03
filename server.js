const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const INDEX_PATH = path.join(__dirname, 'index.html');
const ENV_GAS_URL = String(process.env.GAS_WEBAPP_URL || '').trim();
const MAX_BODY_BYTES = 25 * 1024 * 1024; // 25 MB for chunked uploads

function sendJson(res, status, obj) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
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
      hasEnvGasUrl: isAllowedGasUrl(ENV_GAS_URL)
    });
    return;
  }

  if (req.method === 'POST' && reqUrl === '/api/gas') {
    try {
      const raw = await readRequestBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const targetUrl = isAllowedGasUrl(ENV_GAS_URL) ? ENV_GAS_URL : String(body.targetUrl || '').trim();

      if (!isAllowedGasUrl(targetUrl)) {
        sendJson(res, 400, {
          ok: false,
          error: 'Valid Google Apps Script Web App URL (https://script.google.com/...) is required.'
        });
        return;
      }

      const upstreamRes = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ fn: body.fn, args: body.args || [] }),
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
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Failed to load index.html');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache'
      });
      res.end(html);
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Luaak Control Center running on http://0.0.0.0:' + PORT);
});
