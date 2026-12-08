const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { HEADERS, MEDIA_HOSTS, resolve } = require('./douyin');

// Some Douyin CDN hosts (e.g. p5-ex-gddgtc-sign.douyinpic.com) take >250ms to accept a
// connection from outside China; Node's default per-address timeout then fails the fetch.
require('node:net').setDefaultAutoSelectFamilyAttemptTimeout?.(3000);

const PORT = Number(process.env.PORT) || 8787;
const INDEX = path.join(__dirname, 'public', 'index.html');

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function allowed(u) {
  try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? MEDIA_HOSTS.test(x.hostname) : false; }
  catch { return false; }
}

// Fetches a Douyin CDN URL, following redirects only to allowed hosts.
async function fetchMedia(url, range, withReferer = true) {
  const headers = withReferer ? { ...HEADERS } : { 'User-Agent': HEADERS['User-Agent'] };
  if (range) headers.Range = range;
  for (let hop = 0; hop < 5; hop++) {
    if (!allowed(url)) throw new Error('host not allowed');
    // CDN connects from outside China fail now and then; one retry clears most of them.
    const r = await fetch(url, { headers, redirect: 'manual' })
      .catch(() => fetch(url, { headers, redirect: 'manual' }));
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      url = new URL(r.headers.get('location'), url).href;
      continue;
    }
    if (r.status === 403 && withReferer) return fetchMedia(url, range, false);
    return r;
  }
  throw new Error('too many redirects');
}

async function proxy(req, res, q) {
  const u = q.get('u');
  if (!allowed(u)) return send(res, 400, { error: 'URL không hợp lệ' });
  const r = await fetchMedia(u, req.headers.range);
  const out = {};
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    if (r.headers.get(h)) out[h] = r.headers.get(h);
  }
  out['cache-control'] = 'private, max-age=3600';
  const name = q.get('dl');
  if (name) out['content-disposition'] = `attachment; filename="${name.replace(/[^\w.-]/g, '_')}"`;
  res.writeHead(r.status, out);
  if (!r.body || req.method === 'HEAD') return res.end();
  Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const { pathname, searchParams: q } = new URL(req.url, 'http://x');
  try {
    if (pathname === '/') return send(res, 200, fs.readFileSync(INDEX), 'text/html; charset=utf-8');
    if (pathname === '/api/resolve') return send(res, 200, await resolve(q.get('url') || ''));
    if (pathname === '/api/media') return await proxy(req, res, q);
    send(res, 404, { error: 'not found' });
  } catch (e) {
    if (!res.headersSent) send(res, 502, { error: e.message });
    else res.destroy();
  }
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => console.log(`Douyin capture: http://localhost:${PORT}`));
}
module.exports = server;
