// Turns a Douyin share link into direct video / image URLs.
// Approach (late 2026, from public downloaders): the mobile share page
// www.iesdouyin.com/share/{video|note}/{id}/ embeds window._ROUTER_DATA;
// fallback is the web detail API. Both work better with an anonymous ttwid cookie.

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const HEADERS = { 'User-Agent': UA, Referer: 'https://www.douyin.com/' };

// Hosts the media proxy may fetch from. Keeps the proxy from being an open relay.
const MEDIA_HOSTS = /(^|\.)(douyin\.com|iesdouyin\.com|douyinvod\.com|douyinpic\.com|douyincdn\.com|douyinstatic\.com|zjcdn\.com|amemv\.com|snssdk\.com|bytecdn\.cn|byteimg\.com|pstatp\.com)$/;

function firstUrl(text) {
  const m = String(text).match(/https?:\/\/[^\s"'<>，。]+/);
  return m && m[0];
}

// Returns { id, type } from a final douyin URL, or null.
function parseId(url) {
  const u = new URL(url);
  const m = u.pathname.match(/\/(video|note|slides)\/(\d{6,})/);
  if (m) return { id: m[2], type: m[1] === 'video' ? 'video' : 'note' };
  for (const k of ['modal_id', 'aweme_id', 'item_id', 'note_id', 'video_id']) {
    const v = u.searchParams.get(k);
    if (/^\d{6,}$/.test(v || '')) return { id: v, type: 'video' };
  }
  const d = url.match(/\d{15,}/);
  return d ? { id: d[0], type: 'video' } : null;
}

function extractRouterData(html) {
  const m = html.match(/window\._ROUTER_DATA\s*=\s*([\s\S]*?)<\/script>/);
  if (!m) return null;
  try { return JSON.parse(m[1].trim().replace(/;$/, '')); } catch { return null; }
}

// Finds the aweme item anywhere in loaderData (the key name changes between page versions).
function findItem(router) {
  const ld = router && router.loaderData;
  if (!ld) return null;
  for (const page of Object.values(ld)) {
    if (!page || typeof page !== 'object') continue;
    for (const v of Object.values(page)) {
      if (v && Array.isArray(v.item_list) && v.item_list.length) return v.item_list[0];
    }
  }
  return null;
}

function pickImageUrl(list) {
  list = list || [];
  return list.find((u) => /\.jpe?g\?/.test(u)) || list[0] || null;
}

function toAuthor(a) {
  if (!a || !a.nickname) return null;
  return {
    name: a.nickname,
    douyinId: a.unique_id || a.short_id || '',
    avatar: (a.avatar_thumb && a.avatar_thumb.url_list && a.avatar_thumb.url_list[0]) || null,
    url: a.sec_uid ? `https://www.douyin.com/user/${encodeURIComponent(a.sec_uid)}` : null,
  };
}

// Normalises an aweme item into what the UI needs.
function toMedia(item) {
  const author = toAuthor(item.author);
  const images = (item.images || []).map((img) => ({
    url: pickImageUrl(img.url_list),
    width: img.width,
    height: img.height,
  })).filter((i) => i.url);
  if (images.length) return { kind: 'images', id: item.aweme_id, title: item.desc || '', author, images };

  const play = (item.video && item.video.play_addr) || {};
  const sources = [];
  // ratio=default returns the uploaded original (tested Dec 2026: 2880×2160 60fps vs 1440×1080 for 1080p);
  // 1080p and the page's own URLs are fallbacks.
  if (play.uri && !/^https?:/.test(play.uri)) {
    for (const ratio of ['default', '1080p']) {
      sources.push(`https://www.iesdouyin.com/aweme/v1/play/?video_id=${encodeURIComponent(play.uri)}&ratio=${ratio}&line=0`);
    }
  }
  for (const u of play.url_list || []) sources.push(u.replace('/playwm/', '/play/'));
  if (!sources.length) throw new Error('Không tìm thấy video hay ảnh trong bài này');
  const cover = item.video.cover && item.video.cover.url_list && item.video.cover.url_list[0];
  return { kind: 'video', id: item.aweme_id, title: item.desc || '', author, sources, cover,
    width: item.video.width, height: item.video.height };
}

async function getTtwid() {
  try {
    const r = await fetch('https://ttwid.bytedance.com/ttwid/union/register/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify({ region: 'cn', aid: 1768, needFid: false, service: 'www.ixigua.com',
        migrate_info: { ticket: '', source: 'node' }, cbUrlProtocol: 'https', union: true }),
    });
    const m = (r.headers.get('set-cookie') || '').match(/ttwid=([^;]+)/);
    return m ? `ttwid=${m[1]}` : '';
  } catch { return ''; }
}

async function resolve(input) {
  const link = firstUrl(input);
  if (!link || !MEDIA_HOSTS.test(new URL(link).hostname)) throw new Error('Không thấy link Douyin trong nội dung dán vào');
  const r = await fetch(link, { headers: HEADERS, redirect: 'follow' });
  const found = parseId(r.url) || parseId(link);
  if (!found) throw new Error('Không đọc được mã bài đăng từ link');

  const cookie = await getTtwid();
  const headers = cookie ? { ...HEADERS, Cookie: cookie } : HEADERS;
  const types = found.type === 'note' ? ['note', 'video'] : ['video', 'note'];
  for (const t of types) {
    const html = await (await fetch(`https://www.iesdouyin.com/share/${t}/${found.id}/`, { headers })).text();
    const item = findItem(extractRouterData(html));
    if (item) return toMedia(item);
  }
  // Fallback: web detail API (may be blocked by signature checks).
  const api = `https://www.douyin.com/aweme/v1/web/aweme/detail/?aweme_id=${found.id}&device_platform=webapp&aid=6383&channel=channel_pc_web`;
  const j = await fetch(api, { headers }).then((x) => x.json()).catch(() => null);
  if (j && j.aweme_detail) return toMedia(j.aweme_detail);
  throw new Error('Douyin không trả dữ liệu cho bài này (có thể bị chặn tạm thời, thử lại sau)');
}

module.exports = { UA, HEADERS, MEDIA_HOSTS, firstUrl, parseId, extractRouterData, findItem, toMedia, resolve };
