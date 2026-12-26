/* ===== customfont.js · 自定义字体（纯本地上传 / 预览 / 持久化 / 全局应用） =====
   文件只在本机读取与保存，不发起任何网络请求。
   二进制优先存独立 IndexedDB（VpCustomFontDB），不改主库版本与备份结构；
   IndexedDB 不可用且文件较小时降级 localStorage（base64）。
   本文件为新增能力，不修改任何既有业务链路。 */
(() => {
  const FAMILY = 'custom-user-font';
  const PREVIEW_FAMILY = 'custom-user-font-preview';
  const STYLE_ID = 'vpCustomFontFace';
  const PREVIEW_STYLE_ID = 'vpCustomFontPreviewFace';
  const DB_NAME = 'VpCustomFontDB';
  const DB_STORE = 'userFont';
  const ROW_ID = 'font';
  const META_KEY = 'vp.customFont.meta';
  const DATA_KEY = 'vp.customFont.data';
  const MAX_BYTES = 12 * 1024 * 1024;
  const LS_LIMIT = 1.5 * 1024 * 1024;
  const EXT = ['woff2', 'woff', 'ttf'];
  const FORMAT = { woff2: 'woff2', woff: 'woff', ttf: 'truetype' };

  let state = readMeta();
  let objectUrl = '';
  let previewUrl = '';
  let dbPromise = null;

  function readMeta() {
    try {
      const o = JSON.parse(localStorage.getItem(META_KEY) || 'null');
      return o && o.name ? o : null;
    } catch (e) { return null; }
  }
  function metaOf(o) {
    return { name: o.name || '', size: Number(o.size) || 0, type: o.type || '', format: o.format || '', savedAt: o.savedAt || 0 };
  }
  function fmtSize(n) {
    return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  }
  function extOf(name) { return String(name || '').split('.').pop().toLowerCase(); }
  function formatOf(name) { return FORMAT[extOf(name)] || ''; }
  function validate(file) {
    if (!file) return '未选择字体文件';
    if (EXT.indexOf(extOf(file.name)) < 0) return '仅支持 woff2 / woff / ttf 字体文件';
    if (!file.size) return '字体文件为空';
    if (file.size > MAX_BYTES) return '字体文件不能超过 12 MB';
    return '';
  }
  function fmtDescriptor(fmt) {
    const v = Object.keys(FORMAT).map(k => FORMAT[k]).indexOf(fmt) >= 0 ? fmt : (FORMAT[fmt] || '');
    return v ? ' format("' + v + '")' : '';
  }

  /* ---- 独立字体库 ---- */
  function openDB() {
    if (dbPromise) return dbPromise;
    const p = new Promise((resolve, reject) => {
      let req;
      try { req = indexedDB.open(DB_NAME, 1); } catch (e) { reject(e); return; }
      const timer = setTimeout(() => {
        try { req.onsuccess = null; req.onerror = null; } catch (e) {}
        reject(new Error('字体库打开超时'));
      }, 2500);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => { clearTimeout(timer); resolve(req.result); };
      req.onerror = () => { clearTimeout(timer); reject(req.error || new Error('字体库打开失败')); };
      req.onblocked = () => { clearTimeout(timer); reject(new Error('字体库被占用')); };
    });
    dbPromise = p;
    p.catch(() => { if (dbPromise === p) dbPromise = null; });
    return p;
  }
  function tx(mode, fn) {
    return openDB().then(db => new Promise((resolve, reject) => {
      let t;
      try { t = db.transaction(DB_STORE, mode); } catch (e) { reject(e); return; }
      const os = t.objectStore(DB_STORE);
      let out;
      try { out = fn(os); } catch (e) { reject(e); return; }
      t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
      t.onerror = () => reject(t.error || new Error('字体库事务失败'));
      t.onabort = () => reject(t.error || new Error('字体库事务中止'));
    }));
  }
  function readDataFallback() {
    try { const o = JSON.parse(localStorage.getItem(DATA_KEY) || 'null'); return o && o.dataUrl ? o : null; }
    catch (e) { return null; }
  }
  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(fr.error || new Error('读取字体文件失败'));
      fr.readAsDataURL(blob);
    });
  }
  function dataURLToBlob(url) {
    const parts = String(url).split(',');
    const mime = (parts[0].match(/:(.*?);/) || [])[1] || 'application/octet-stream';
    const bin = atob(parts[1] || '');
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }
  async function loadRecord() {
    try {
      const row = await tx('readonly', os => os.get(ROW_ID));
      if (row && row.blob) return { blob: row.blob, meta: metaOf(row) };
    } catch (e) {}
    const raw = readDataFallback();
    if (raw) {
      try { return { blob: dataURLToBlob(raw.dataUrl), meta: metaOf(raw) }; } catch (e) {}
    }
    return null;
  }

  /* ---- @font-face：全局与预览各一条，blob URL 只在本机进程内有效 ---- */
  function ensureStyle(id) {
    let s = document.getElementById(id);
    if (!s) { s = document.createElement('style'); s.id = id; document.head.appendChild(s); }
    return s;
  }
  function dropStyle(id) { const s = document.getElementById(id); if (s && s.parentNode) s.parentNode.removeChild(s); }
  function apply(blob, fmt) {
    try { if (objectUrl) URL.revokeObjectURL(objectUrl); } catch (e) {}
    objectUrl = '';
    if (!blob) { dropStyle(STYLE_ID); return; }
    objectUrl = URL.createObjectURL(blob);
    ensureStyle(STYLE_ID).textContent =
      '@font-face{font-family:"' + FAMILY + '";src:url("' + objectUrl + '")' + fmtDescriptor(fmt) + ';font-display:swap}';
  }
  function setPreview(file, fmt) {
    clearPreview();
    previewUrl = URL.createObjectURL(file);
    ensureStyle(PREVIEW_STYLE_ID).textContent =
      '@font-face{font-family:"' + PREVIEW_FAMILY + '";src:url("' + previewUrl + '")' + fmtDescriptor(fmt) + ';font-display:swap}';
  }
  function clearPreview() {
    try { if (previewUrl) URL.revokeObjectURL(previewUrl); } catch (e) {}
    previewUrl = '';
    dropStyle(PREVIEW_STYLE_ID);
  }

  async function save(file, fmt) {
    const meta = { name: file.name, size: file.size, type: file.type || '', format: fmt || formatOf(file.name), savedAt: Date.now() };
    let stored = false;
    try {
      await tx('readwrite', os => os.put(Object.assign({ id: ROW_ID, blob: file }, meta)));
      stored = true;
    } catch (e) {}
    if (!stored) {
      if (file.size > LS_LIMIT) throw new Error('浏览器数据库不可用，且文件超过本地存储上限');
      const dataUrl = await blobToDataURL(file);
      try { localStorage.setItem(DATA_KEY, JSON.stringify(Object.assign({}, meta, { dataUrl }))); }
      catch (e) { throw new Error('本地存储空间不足，请更换更小的字体文件'); }
    } else {
      try { localStorage.removeItem(DATA_KEY); } catch (e) {}
    }
    try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch (e) {}
    state = meta;
    apply(file, meta.format);
    return meta;
  }
  async function reset() {
    try { await tx('readwrite', os => os.delete(ROW_ID)); } catch (e) {}
    try { localStorage.removeItem(DATA_KEY); } catch (e) {}
    try { localStorage.removeItem(META_KEY); } catch (e) {}
    state = null;
    apply(null);
  }
  async function boot() {
    const rec = await loadRecord();
    if (!rec) {
      if (state) { try { localStorage.removeItem(META_KEY); } catch (e) {} state = null; }
      return;
    }
    if (!state) {
      state = rec.meta;
      try { localStorage.setItem(META_KEY, JSON.stringify(state)); } catch (e) {}
    }
    apply(rec.blob, rec.meta.format);
  }
  boot().catch(() => {});

  VP.customFont = {
    boot, save, reset, validate, formatOf, fmtSize, setPreview, clearPreview,
    getState: () => (state ? Object.assign({}, state) : null)
  };

  /* ===== 设置面板：新增视图，不复用也不改动任何既有视图 ===== */
  function renderCustomFont() {
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">自定义字体</div></div>
      <div class="body">
        <div class="card">
          <div class="hd">当前字体</div>
          <div class="kv"><div class="k">状态</div><div class="v" id="cfState"></div></div>
          <div class="note">未上传时自动回退到「源泉圆体」；系统未安装该字体时使用系统字体。</div>
        </div>
        <div class="card">
          <div class="hd">字体预览</div>
          <div class="cf-preview" id="cfPreview">绵绵机 · 可爱字体预览<br>ABCDEFG abcdefg 0123456789<br>这是正文、聊天与说明小字的预览效果</div>
        </div>
        <div class="btns">
          <button class="btn" id="cfPick">选择字体文件</button>
          <button class="btn primary" id="cfSave" disabled>保存并应用</button>
          <button class="btn" id="cfReset">重置为默认</button>
        </div>
        <input type="file" id="cfFile" accept=".woff2,.woff,.ttf" hidden>
        <div class="note">支持 woff2 / woff / ttf，单个文件不超过 12 MB。字体文件只在你的设备本地读取与保存，不会上传服务器，也不占用服务端存储。清除浏览器数据会一并删除已上传字体。</div>
      </div>`;

    const stateEl = view.querySelector('#cfState');
    const previewEl = view.querySelector('#cfPreview');
    const saveBtn = view.querySelector('#cfSave');
    const resetBtn = view.querySelector('#cfReset');
    const input = view.querySelector('#cfFile');
    let pending = null;
    let pendingFmt = '';

    function refresh() {
      const st = VP.customFont.getState();
      stateEl.textContent = st ? '已启用 · ' + st.name + ' · ' + VP.customFont.fmtSize(st.size) : '未上传 · 使用默认字体';
      resetBtn.disabled = !st;
    }
    refresh();

    view.querySelector('[data-back]').onclick = () => VP.back();
    view.querySelector('#cfPick').onclick = () => input.click();
    input.onchange = () => {
      const f = input.files && input.files[0];
      if (!f) return;
      const err = VP.customFont.validate(f);
      if (err) { VP.toast(err, true); input.value = ''; return; }
      pending = f;
      pendingFmt = VP.customFont.formatOf(f.name);
      VP.customFont.setPreview(f, pendingFmt);
      previewEl.classList.add('is-temp');
      stateEl.textContent = '待保存 · ' + f.name + ' · ' + VP.customFont.fmtSize(f.size);
      saveBtn.disabled = false;
    };
    saveBtn.onclick = async () => {
      if (!pending) return;
      saveBtn.disabled = true;
      try {
        await VP.customFont.save(pending, pendingFmt);
        VP.customFont.clearPreview();
        previewEl.classList.remove('is-temp');
        VP.toast('字体已保存并应用');
        refresh();
      } catch (e) {
        VP.toast('保存失败：' + (e && e.message ? e.message : '未知错误'), true);
        saveBtn.disabled = false;
        return;
      }
      pending = null;
      input.value = '';
    };
    resetBtn.onclick = () => {
      VP.confirm('重置为默认字体', '将删除本机已上传的字体文件，恢复默认字体。', async () => {
        await VP.customFont.reset();
        VP.customFont.clearPreview();
        previewEl.classList.remove('is-temp');
        pending = null;
        input.value = '';
        saveBtn.disabled = true;
        refresh();
        VP.toast('已恢复默认字体');
      });
    };
    return view;
  }
  VP.registerView('customFont', renderCustomFont);
})();
