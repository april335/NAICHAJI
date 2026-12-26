/* ===== media.js · 统一图片处理与去重存储 =====
   目标：AI 生图 / 用户上传的图片落库前统一压缩（长边 ≤1280、JPEG 0.82），
   按内容哈希去重存进 mediaAssets，业务表只存短引用 `media:<id>`；
   旧数据里直存的 dataURL 继续原样可读，不需要迁移。
   渲染层用 MutationObserver 自动把 `img[src^="media:"]` 换成真实数据，
   业务代码不需要逐个改渲染逻辑。 */
VP.media = (() => {
  const TABLE = 'mediaAssets';
  const PREFIX = 'media:';
  const MAX_SIDE = 1280;
  const QUALITY = 0.82;
  const resolved = new Map();   // token / id → dataUrl
  const pending = new Map();    // token → Promise
  let observer = null;
  let quotaWarned = false;

  const isDataUrl = (v) => typeof v === 'string' && /^data:image\//i.test(v);
  const isToken = (v) => typeof v === 'string' && v.indexOf(PREFIX) === 0;

  /* 内容哈希（FNV-1a 双路，base36），用于同图去重；碰撞概率可忽略 */
  function hashOf(str) {
    const s = String(str);
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c; h1 = (h1 + ((h1 << 1) + (h1 << 4) + (h1 << 7) + (h1 << 8) + (h1 << 24))) >>> 0;
      h2 = (Math.imul(h2 ^ c, 0x85ebca6b) + i) >>> 0;
    }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length.toString(36);
  }

  /* 压缩：canvas 按长边缩放后导出 JPEG；解码失败原样返回，不阻断业务 */
  function compress(dataUrl, opts) {
    return new Promise((resolve) => {
      if (!isDataUrl(dataUrl) || typeof document === 'undefined') { resolve(dataUrl); return; }
      const maxSide = Number((opts && opts.maxSide) || MAX_SIDE);
      const q = Number((opts && opts.quality) || QUALITY);
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width || 1;
          const h = img.naturalHeight || img.height || 1;
          const scale = Math.min(1, maxSide / Math.max(w, h));
          const cw = Math.max(1, Math.round(w * scale));
          const ch = Math.max(1, Math.round(h * scale));
          const c = document.createElement('canvas');
          c.width = cw; c.height = ch;
          const ctx = c.getContext('2d');
          /* 透明 PNG 垫白底，避免转 JPEG 后透明区变黑 */
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          let out = c.toDataURL('image/jpeg', q);
          /* 小图/已压缩图：若 JPEG 反而更大就保留原图（但长边已受控） */
          if (out && out.length >= dataUrl.length && scale === 1 && /^data:image\/(jpeg|jpg|webp)/i.test(dataUrl)) out = dataUrl;
          resolve(out || dataUrl);
        } catch (e) { resolve(dataUrl); }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  async function checkQuota(incoming) {
    try {
      const meta = VP.db && VP.db.mode ? VP.db.mode : '';
      if (meta === 'ls') {
        let total = 0;
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          total += (localStorage.getItem(k) || '').length;
        }
        if (total + incoming > 4.2 * 1024 * 1024 && !quotaWarned) {
          quotaWarned = true;
          VP.toast('本地存储接近上限（约 5MB），建议导出备份或删除旧图片', true);
        }
        return;
      }
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        const quota = Number(est.quota) || 0;
        const usage = (Number(est.usage) || 0) + incoming;
        if (quota > 0 && usage / quota > 0.9 && !quotaWarned) {
          quotaWarned = true;
          VP.toast('存储空间接近上限，建议导出备份并清理旧图片', true);
        }
      }
    } catch (e) { /* 估算失败不影响写入 */ }
  }

  /* 存一张图：压缩 → 按 hash 去重写入 mediaAssets → 返回 `media:<id>` 引用。
     非图片 / 已是引用 / 特殊协议原样返回，重复调用安全。 */
  async function save(dataUrl, opts) {
    if (!dataUrl) return '';
    if (isToken(dataUrl)) return dataUrl;
    if (!isDataUrl(dataUrl)) return dataUrl;
    let small = dataUrl;
    try { small = await compress(dataUrl, opts); } catch (e) { small = dataUrl; }
    try {
      const id = 'm' + hashOf(small);
      const token = PREFIX + id;
      if (resolved.has(token)) return token;
      let row = await VP.db.get(TABLE, id);
      if (!row) {
        await checkQuota(small.length);
        row = { id, hash: id, dataUrl: small, size: small.length, mime: 'image/jpeg', createdAt: VP.now() };
        await VP.db.put(TABLE, row);
      }
      resolved.set(token, (row && row.dataUrl) || small);
      resolved.set(id, (row && row.dataUrl) || small);
      return token;
    } catch (e) {
      console.warn('[VP.media] 去重存储失败，退回压缩后的内联图', e);
      return small;
    }
  }

  /* 同步版本：整机导入 / 旧数据里已经是 dataURL 的，直接返回 */
  function saveRaw(dataUrl) { return isDataUrl(dataUrl) ? dataUrl : dataUrl; }

  async function getRow(id) {
    if (!id) return null;
    try { return await VP.db.get(TABLE, id); } catch (e) { return null; }
  }

  /* 解析引用为可直接放进 <img src> 的 dataURL */
  async function resolve(value) {
    if (!isToken(value)) return value || '';
    if (resolved.has(value)) return resolved.get(value);
    const id = value.slice(PREFIX.length);
    if (resolved.has(id)) return resolved.get(id);
    if (pending.has(value)) return pending.get(value);
    const p = (async () => {
      const row = await getRow(id);
      const url = (row && row.dataUrl) || '';
      if (url) { resolved.set(value, url); resolved.set(id, url); }
      return url;
    })();
    pending.set(value, p);
    try { return await p; } finally { pending.delete(value); }
  }

  function resolveSync(value) {
    if (!isToken(value)) return value || '';
    if (resolved.has(value)) return resolved.get(value);
    const id = value.slice(PREFIX.length);
    return resolved.get(id) || '';
  }

  /* DOM 兜底：自动把使用 media: 引用的图片 / 背景换成真实 dataURL */
  function hydrate(root) {
    const el = root || document;
    if (!el || !el.querySelectorAll) return;
    el.querySelectorAll('img[src^="media:"], [data-vpmedia^="media:"]').forEach((node) => {
      const attr = node.tagName === 'IMG' ? 'src' : 'data-vpmedia';
      const val = node.getAttribute(attr);
      if (!isToken(val)) return;
      node.setAttribute('data-vp-pending', '1');
      resolve(val).then((url) => {
        node.removeAttribute('data-vp-pending');
        if (!url) return;
        if (node.tagName === 'IMG') node.src = url;
        else node.style.backgroundImage = 'url("' + url.replace(/"/g, '\\"') + '")';
      });
    });
  }

  function observe() {
    if (observer || typeof MutationObserver === 'undefined' || !document.body) return;
    observer = new MutationObserver((mutations) => {
      let need = false;
      for (const m of mutations) {
        if (m.type === 'attributes') { need = true; break; }
        if (m.addedNodes && m.addedNodes.length) { need = true; break; }
      }
      if (need) hydrate(document);
    });
    observer.observe(document.body, {
      childList: true, subtree: true,
      attributes: true, attributeFilter: ['src', 'style', 'data-vpmedia']
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) hydrate(document);
    });
  }

  /* 删除角色后回收：扫描所有表，引用不到任何 media:<id> 的素材删除 */
  async function gc() {
    try {
      const rows = await VP.db.getAll(TABLE);
      if (!rows.length) return 0;
      const used = new Set();
      const tables = (VP.db.tables || []).filter(t => t !== TABLE);
      for (const t of tables) {
        if (/^apiLogs$/.test(t)) continue;     // 日志不改写，不参与引用判断
        const all = await VP.db.getAll(t);
        for (const row of all) {
          let s = '';
          try { s = JSON.stringify(row); } catch (e) { continue; }
          let idx = s.indexOf(PREFIX);
          while (idx >= 0) {
            let end = idx + PREFIX.length;
            while (end < s.length && /[A-Za-z0-9]/.test(s[end])) end++;
            used.add(s.slice(idx + PREFIX.length, end));
            idx = s.indexOf(PREFIX, end);
          }
        }
      }
      let removed = 0;
      for (const row of rows) {
        if (used.has(row.id)) continue;
        await VP.db.del(TABLE, row.id);
        resolved.delete(PREFIX + row.id);
        resolved.delete(row.id);
        removed++;
      }
      return removed;
    } catch (e) { return 0; }
  }

  /* 音频素材：blob / dataURL → 按内容 hash 去重写 mediaAssets（kind='audio'），
     业务正文只存短引用 media:<id>，不把 base64 塞进 chatMessages。
     默认不进整机备份（由 db.exportBackup 的 includeVoice 控制）。 */
  function blobToDataUrl(blob) {
    return new Promise((resolveFn, reject) => {
      try {
        const r = new FileReader();
        r.onload = () => resolveFn(String(r.result || ''));
        r.onerror = () => reject(r.error || new Error('音频读取失败'));
        r.readAsDataURL(blob);
      } catch (e) { reject(e); }
    });
  }
  async function saveAudio(blobOrUrl, opts) {
    opts = opts || {};
    if (!blobOrUrl) return '';
    if (isToken(blobOrUrl)) return blobOrUrl;
    let dataUrl = '';
    try {
      dataUrl = (typeof blobOrUrl === 'string') ? blobOrUrl : await blobToDataUrl(blobOrUrl);
    } catch (e) { return ''; }
    if (!/^data:audio\//i.test(dataUrl) && !/^data:application\/octet-stream/i.test(dataUrl)) return '';
    try {
      const id = 'a' + hashOf(dataUrl);
      const token = PREFIX + id;
      if (resolved.has(token)) return token;
      let row = await VP.db.get(TABLE, id);
      if (!row) {
        await checkQuota(dataUrl.length);
        row = {
          id, hash: id, kind: 'audio',
          mime: opts.mime || (dataUrl.match(/^data:([^;]+)/i) || [])[1] || 'audio/webm',
          dataUrl, size: dataUrl.length,
          durationSec: Number(opts.durationSec) || 0,
          createdAt: VP.now()
        };
        await VP.db.put(TABLE, row);
      }
      resolved.set(token, row.dataUrl);
      resolved.set(id, row.dataUrl);
      return token;
    } catch (e) {
      console.warn('[VP.media] 音频存储失败', e);
      return '';
    }
  }

  return { TABLE, PREFIX, isToken, isDataUrl, hashOf, compress, save, saveAudio, resolve, resolveSync, hydrate, observe, gc,
    get MAX_SIDE() { return MAX_SIDE; } };
})();
