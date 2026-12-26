/* 对话通讯 · 设置独立 store
   说明：
   1. 本 store 只服务于【对话通讯 - 我的 → 设置】三页（/settings、/settings/notify、/settings/ai-proactive）；
   2. 与桌面设置页（views/settings.js）、会话设置页（chat_setting_*）完全隔离，
      不读取、不写入任何其他模块的存储键；
   3. 持久化到 localStorage['comm_settings_v1']，刷新后保留。 */
(function () {
  'use strict';

  const KEY = 'comm_settings_v1';
  const DEFAULTS = {
    notifyEnabled: true,      /* 新消息通知总开关 */
    soundEnabled: true,       /* 声音提醒 */
    quietStart: '22:00',      /* 免打扰开始 */
    quietEnd: '08:00',        /* 免打扰结束 */
    aiEnabled: false,         /* AI 主动消息总开关 */
    intervalMin: 30,          /* 触发间隔（分钟） */
    dailyLimit: 3             /* 每日上限（条） */
  };

  function load() {
    try {
      const o = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
      return Object.assign({}, DEFAULTS, o);
    } catch (e) {
      return Object.assign({}, DEFAULTS);
    }
  }

  let state = load();

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* 写失败保持内存态 */ }
  }

  function toMin(t) {
    const p = String(t || '00:00').split(':');
    return (Number(p[0]) || 0) * 60 + (Number(p[1]) || 0);
  }

  /* 免打扰判断：支持跨零点（如 22:00 - 08:00） */
  function inQuiet(d) {
    const a = toMin(state.quietStart), b = toMin(state.quietEnd);
    if (a === b) return false;
    const dt = d || new Date();
    const cur = dt.getHours() * 60 + dt.getMinutes();
    return a < b ? (cur >= a && cur < b) : (cur >= a || cur < b);
  }

  const store = {
    KEY,
    DEFAULTS,
    get state() { return Object.assign({}, state); },
    get(key) { return state[key]; },
    set(key, val) { state[key] = val; persist(); return val; },
    patch(obj) { Object.assign(state, obj || {}); persist(); },
    reset() { state = Object.assign({}, DEFAULTS); persist(); },

    /* UI 展示用：免打扰时段文本 */
    quietText() { return `${state.quietStart} - ${state.quietEnd}`; },
    inQuietNow() { return inQuiet(new Date()); },

    /* 新消息是否允许提醒：通知关闭或处于免打扰时段 → 不提醒（消息仍照常接收落库） */
    canNotify() { return !!state.notifyEnabled && !inQuiet(new Date()); },
    /* 是否允许播放提示音：声音开关 + 通知总开关 + 免打扰 */
    canPlaySound() { return !!state.soundEnabled && !!state.notifyEnabled && !inQuiet(new Date()); },
    /* AI 主动消息总开关：关闭后任何主动消息都应停止 */
    aiActive() { return !!state.aiEnabled; }
  };

  VP.commSettings = store;
})();
