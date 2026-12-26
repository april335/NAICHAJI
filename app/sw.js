// 绵绵机 · 离线缓存（网络优先 + 缓存兜底，便于更新即时生效）
// 说明：开发期经常改代码，若用「缓存优先」浏览器会一直喂旧文件。
// 这里改为「网络优先」：每次都先请求服务器最新文件，只有离线/失败才回退缓存，
// 既保证改动能立刻看到，又保留安装到主屏幕与离线打开的能力。
const CACHE = 'vpai-v208';
const ASSETS = [
  './', './index.html', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png',
  './css/app.css',
  './lib/mammoth.browser.min.js',
  './js/util.js', './js/appregistry.js', './js/customfont.js', './js/perf.js', './js/crypto.js', './js/prefs.js', './js/db.js', './js/media.js', './js/msgmodel.js', './js/msgmenu.js', './js/replyconfig.js', './js/rules/behavior.js', './js/apiclient.js',
  './js/store.js', './js/flow.js', './js/altspace.js', './js/voiceperm.js', './js/voicemodels.js', './js/voice.js', './js/beauty.js', './js/appbeauty.js', './js/clock.js', './js/chatsdata.js', './js/roledelete.js', './js/lovememory.js', './js/app.js',
  './js/views/desktop.js', './js/views/chatapp.js', './js/commstore.js', './js/views/chatsettings.js', './js/views/forum.js',
  './js/chatbg.js',
  './js/views/love.js', './js/views/lovechat.js', './js/views/profile.js', './js/views/replylen.js',
  './js/views/chat.js', './js/views/worldtree.js', './js/views/relationnet.js', './js/views/apiconfig.js',
  './js/views/apilogs.js', './js/views/album.js', './js/views/memory.js', './js/views/peek.js',
  './js/views/settings.js', './js/views/voicesettings.js', './js/views/call.js', './js/views/beauty.js', './js/views/beautyapps.js', './js/views/personalize.js', './js/views/clockstyle.js',
  './js/views/identity.js',
  './js/views/emotion.js',
  './js/wallet.js',
  './js/groupcore.js',
  './js/views/groupchat.js',
  './js/stagesvg.js',
  './js/views/offline.js'
];

self.addEventListener('install', e => {
  // 预缓存时强制绕过 HTTP 缓存（cache:'reload'），避免把浏览器里旧的 offline.js / app.css 装进新缓存
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(ASSETS.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // 网络优先：先尝试服务器最新文件，成功则顺手更新缓存；失败（离线）再回退缓存
  e.respondWith(
    fetch(req).then(r => {
      if (r.ok && /\.(js|css|png|webp|jpe?g|gif|webmanifest|html?)$/.test(url.pathname)) {
        const cp = r.clone();
        caches.open(CACHE).then(c => c.put(req, cp)).catch(() => {});
      }
      return r;
    }).catch(() => caches.match(req).then(m => m || caches.match('./index.html')))
  );
});
