/* ===== chatbg.js · 线上聊天对话背景（增量模块） =====
   与线下邂逅的 globalBackground / sessionBackground 使用同一套数据结构：
     { type: 'color' | 'image', value: string, opacity: 0~100 }
   存储：
     · 全局默认背景 → localStorage: vp_chat_bg_global
     · 本会话背景   → chat_setting_{chatId}.background（沿用 VP.saveChatSetting，
                      删除会话时随 chat_setting 一并清理，不新增数据表）
   只做「读配置 + 算 CSS + 选色/选图」，不接触消息、人设与线下邂逅数据。 */
VP.chatBg = (() => {
  const GKEY = 'vp_chat_bg_global';
  const DEFAULT_COLOR = '#dfe9f2';

  function normalize(bg) {
    if (!bg || !bg.value) return null;
    const type = bg.type === 'image' ? 'image' : 'color';
    const n = Number(bg.opacity == null ? 100 : bg.opacity);
    return {
      type,
      value: String(bg.value),
      opacity: Math.max(0, Math.min(100, isFinite(n) ? n : 100))
    };
  }

  /* 与线下 .ol-bg 同一套写法：背景铺在独立图层上，透明度只作用于图层 */
  function css(bg) {
    const b = normalize(bg);
    if (!b) return '';
    const op = b.opacity / 100;
    /* 用单引号包 url()：这段 CSS 会写进 style="..." 属性里，
       双引号会提前截断属性（dataURL 里没有单引号，安全） */
    if (b.type === 'image') {
      return `background-image:url('${b.value}');background-size:cover;background-position:center;background-repeat:no-repeat;opacity:${op}`;
    }
    return `background:${b.value};opacity:${op}`;
  }

  function globalBg() {
    try { return normalize(JSON.parse(localStorage.getItem(GKEY) || 'null')); }
    catch (e) { return null; }
  }

  function saveGlobal(bg) {
    const b = normalize(bg);
    try {
      if (b) localStorage.setItem(GKEY, JSON.stringify(b));
      else localStorage.removeItem(GKEY);
    } catch (e) { /* 隐私模式忽略 */ }
    return b;
  }

  /* 本会话背景：null 表示跟随全局 */
  function get(chatId) {
    if (!chatId) return null;
    return normalize(VP.chatSetting(chatId).background);
  }

  function save(chatId, bg) {
    if (!chatId) return;
    VP.saveChatSetting(chatId, { background: normalize(bg) });
  }

  /* 生效背景：本会话优先，其次全局默认 */
  function effective(chatId) {
    return get(chatId) || globalBg() || null;
  }

  function pickColor(initial, cb) {
    const inp = document.createElement('input');
    inp.type = 'color';
    inp.value = /^#[0-9a-f]{6}$/i.test(String(initial || '')) ? initial : DEFAULT_COLOR;
    inp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0';
    document.body.appendChild(inp);
    const done = () => { try { inp.remove(); } catch (e) { /* 忽略 */ } };
    inp.addEventListener('change', () => { const v = inp.value; done(); cb(v); });
    inp.addEventListener('cancel', done);
    try { inp.click(); } catch (e) { done(); }
  }

  function pickImage(cb) {
    VP.pickImageFile((file, dataUrl) => {
      if (!dataUrl) return;
      VP.shrinkImage(dataUrl, 1080, out => cb(out || dataUrl));
    });
  }

  return {
    DEFAULT_COLOR, normalize, css,
    globalBg, saveGlobal,
    get, save, effective,
    pickColor, pickImage
  };
})();
