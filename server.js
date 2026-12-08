const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { HEADERS, MEDIA_HOSTS, resolve, firstUrl } = require('./douyin');

// Some Douyin CDN hosts (e.g. p5-ex-gddgtc-sign.douyinpic.com) take >250ms to accept a
// connection from outside China; Node's default per-address timeout then fails the fetch.
require('node:net').setDefaultAutoSelectFamilyAttemptTimeout?.(3000);

const PORT = Number(process.env.PORT) || 8787;
const INDEX = path.join(__dirname, 'public', 'index.html');
const HISTORY = process.env.HISTORY_FILE || path.join(__dirname, 'history.json');
// Douyin's image links expire after a couple of weeks, so history thumbnails are kept locally.
const THUMBS = HISTORY.replace(/\.json$/, '') + '-thumbs';
const thumbPath = (id) => path.join(THUMBS, String(id).replace(/\D/g, ''));

// Opened posts, newest first, shared by every device that uses this server.
function readHistory() {
  try { return JSON.parse(fs.readFileSync(HISTORY, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; } // a damaged file is kept, never overwritten
}

function addHistory(media, input) {
  const entry = { id: media.id, kind: media.kind, title: media.title, author: media.author,
    link: firstUrl(input), at: new Date().toISOString() };
  const all = [entry, ...readHistory().filter((h) => h.id !== media.id)];
  fs.writeFileSync(HISTORY + '.tmp', JSON.stringify(all.slice(0, 500), null, 1));
  fs.renameSync(HISTORY + '.tmp', HISTORY); // rename so a crash mid-write can't corrupt the file
  for (const old of all.slice(500)) fs.rmSync(thumbPath(old.id), { force: true });
  saveThumb(media).catch((e) => console.error('thumbnail not saved:', e.message));
}

async function saveThumb(media) {
  const url = media.cover || (media.images && media.images[0] && media.images[0].url);
  if (!url || fs.existsSync(thumbPath(media.id))) return;
  const r = await fetchMedia(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  fs.mkdirSync(THUMBS, { recursive: true });
  fs.writeFileSync(thumbPath(media.id) + '.tmp', Buffer.from(await r.arrayBuffer()));
  fs.renameSync(thumbPath(media.id) + '.tmp', thumbPath(media.id));
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function allowed(u) {
  try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? MEDIA_HOSTS.test(x.hostname) : false; }
  catch { return false; }
}

// fetch() that gives up if response headers don't arrive in 15s. The body may take longer (videos).
async function fetchWithin(url, headers) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 15000);
  try { return await fetch(url, { headers, redirect: 'manual', signal: ac.signal }); }
  finally { clearTimeout(timer); }
}

// Fetches a Douyin CDN URL, following redirects only to allowed hosts.
async function fetchMedia(url, range, withReferer = true) {
  const headers = withReferer ? { ...HEADERS } : { 'User-Agent': HEADERS['User-Agent'] };
  if (range) headers.Range = range;
  for (let hop = 0; hop < 5; hop++) {
    if (!allowed(url)) throw new Error('host not allowed');
    // CDN requests from outside China sometimes fail or hang with no response; retry once.
    const r = await fetchWithin(url, headers).catch(() => fetchWithin(url, headers));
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
    if (pathname === '/zip.js') return send(res, 200, fs.readFileSync(path.join(__dirname, 'public', 'zip.js')), 'text/javascript; charset=utf-8');
    if (pathname === '/api/resolve') {
      const m = await resolve(q.get('url') || '');
      try { addHistory(m, q.get('url')); } catch (e) { console.error('history not saved:', e.message); }
      return send(res, 200, m);
    }
    if (pathname === '/api/history' && req.method === 'DELETE') {
      fs.rmSync(HISTORY, { force: true });
      fs.rmSync(THUMBS, { recursive: true, force: true });
      return send(res, 200, []);
    }
    if (pathname === '/api/history') return send(res, 200, readHistory());
    if (/^\/api\/thumb\/\d+$/.test(pathname)) {
      const file = thumbPath(pathname.slice(11));
      if (!fs.existsSync(file)) return send(res, 404, { error: 'not found' });
      const data = fs.readFileSync(file);
      return send(res, 200, data, data.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : 'image/jpeg');
    }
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
