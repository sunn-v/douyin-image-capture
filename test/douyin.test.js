const test = require('node:test');
const assert = require('node:assert');
const { firstUrl, parseId, extractRouterData, findItem, toMedia, MEDIA_HOSTS } = require('../douyin');

const page = (item) => `<html><script>window._ROUTER_DATA = ${JSON.stringify({
  loaderData: { 'video_(id)/page': { videoInfoRes: { item_list: [item] } } },
})}</script></html>`;

test('finds the share link inside pasted share text', () => {
  assert.equal(firstUrl('7.43 复制打开抖音 https://v.douyin.com/iABcDeF/ abc'), 'https://v.douyin.com/iABcDeF/');
});

test('reads id and type from the final URL', () => {
  assert.deepEqual(parseId('https://www.douyin.com/video/7312345678901234567'), { id: '7312345678901234567', type: 'video' });
  assert.deepEqual(parseId('https://www.iesdouyin.com/share/note/7312345678901234567/?x=1'), { id: '7312345678901234567', type: 'note' });
  assert.deepEqual(parseId('https://www.douyin.com/discover?modal_id=7312345678901234567'), { id: '7312345678901234567', type: 'video' });
});

test('video post: no-watermark sources', () => {
  const item = { aweme_id: '1', desc: 'x', images: null, video: { width: 1080, height: 1920,
    play_addr: { uri: 'v0200fg', url_list: ['https://aweme.snssdk.com/aweme/v1/playwm/?video_id=v0200fg'] }, cover: { url_list: ['https://p3.douyinpic.com/c.jpeg'] } } };
  const m = toMedia(findItem(extractRouterData(page(item))));
  assert.equal(m.kind, 'video');
  assert.match(m.sources[0], /iesdouyin\.com\/aweme\/v1\/play\/\?video_id=v0200fg&ratio=default/);
  assert.match(m.sources[1], /ratio=1080p/);
  assert.equal(m.sources[2], 'https://aweme.snssdk.com/aweme/v1/play/?video_id=v0200fg');
});

test('slide post: one jpeg per image', () => {
  const item = { aweme_id: '2', images: [
    { width: 1440, height: 1920, url_list: ['https://p3.douyinpic.com/a.webp?x', 'https://p3.douyinpic.com/a.jpeg?x'] },
    { url_list: ['https://p3.douyinpic.com/b.webp?x'] },
  ] };
  const m = toMedia(findItem(extractRouterData(page(item))));
  assert.equal(m.kind, 'images');
  assert.deepEqual(m.images.map((i) => i.url), ['https://p3.douyinpic.com/a.jpeg?x', 'https://p3.douyinpic.com/b.webp?x']);
});

test('media proxy only allows Douyin hosts', () => {
  assert.ok(MEDIA_HOSTS.test('v26-web.douyinvod.com'));
  assert.ok(MEDIA_HOSTS.test('p3-pc-sign.douyinpic.com'));
  assert.ok(!MEDIA_HOSTS.test('evil.com'));
  assert.ok(!MEDIA_HOSTS.test('notdouyin.com'));
  assert.ok(!MEDIA_HOSTS.test('localhost'));
});

test('post carries channel name, id, avatar and link', () => {
  const item = { aweme_id: '3', images: [{ url_list: ['https://p3.douyinpic.com/a.jpeg?x'] }],
    author: { nickname: 'Kênh A', unique_id: 'abc', sec_uid: 'MS4w+x', avatar_thumb: { url_list: ['https://p11.douyinpic.com/av.jpeg'] } } };
  assert.deepEqual(toMedia(item).author, { name: 'Kênh A', douyinId: 'abc', avatar: 'https://p11.douyinpic.com/av.jpeg',
    url: 'https://www.douyin.com/user/MS4w%2Bx' });
  assert.equal(toMedia({ ...item, author: null }).author, null);
});
