/* ===== prefs.js · 本地配置统一登记（整机备份 localState） =====
   业务数据里有相当一部分存在 localStorage（聊天背景 / 自定义字体 / 会话设置 /
   主动消息配置 / 恋恋长期记忆档案与 journal / 未读 / 字段整理学习表…）。
   这里维护一份「白名单」，整机备份按它打包 localState，导入时整组还原；
   缓存类键（首屏缓存、性能统计、旧密钥）不进备份。 */
VP.prefs = (() => {
  /* 精确键：key → 展示分组与说明 */
  const EXACT = {
    'vp_chat_bg_global':       { group: '聊天', label: '全局聊天背景' },
    'vp.customFont.meta':      { group: '界面', label: '自定义字体信息' },
    'vp.customFont.data':      { group: '界面', label: '自定义字体数据' },
    'comm_settings_v1':        { group: '通讯', label: '通讯设置' },
    'global_config_proactive': { group: '主动消息', label: '全局主动消息配置' },
    'vp_session_mute':         { group: '会话', label: '会话免打扰' },
    'vp_homeHiddenSessions':   { group: '会话', label: '隐藏的会话' },
    'offline_custom_gifts':    { group: '线下', label: '线下自定义礼物' },
    'LVM_ARCHIVES_V1':         { group: '恋恋', label: '长期记忆档案' },
    'love_journal_ids':        { group: '恋恋', label: '记忆 journal 索引' },
    'vp.grpUnread':            { group: '群聊', label: '群聊未读' },
    'vp.rn.detect.undo.v1':    { group: '关系网', label: '识别导入撤销凭据' },
    'vp.rn.detect.learn.v1':    { group: '关系网', label: '关系识别改判学习表' },
    'vp.rn.layout.v1':         { group: '关系网', label: '关系图布局' },
    'vp.org.fieldLearn':       { group: '字段整理', label: '标签归类学习表' },
    'vp.rn.detect.cache':      { group: '关系网', label: '识别结果缓存' },
    'peekLastRole':            { group: '查手机', label: '上次查看的手机角色' },
    'vp.forum.authorId':       { group: '论坛', label: '论坛发帖身份' },
    'vp.space':                { group: '通讯分身', label: '当前通讯空间' }
  };
  /* 前缀键：按前缀归属（同前缀下可有多条记录，如 chat_setting_<chatId>） */
  const PREFIX = {
    'chat_setting_':        { group: '会话', label: '单会话设置/背景/参考图' },
    'daily_count_':         { group: '会话', label: '每日主动消息计数' },
    'love_journal_':        { group: '恋恋', label: '恋恋记忆 journal' },
    'love_session_':        { group: '恋恋', label: '恋恋会话 journal' },
    'vp.rn.detect.hide.':   { group: '关系网', label: '关系网识别卡隐藏状态' },
    'vp.letAiSay.':         { group: '聊天', label: '让 TA 先开口状态' },
    'vp.altSpace.sens.':    { group: '通讯分身', label: '自主掉马敏感度' }
  };
  /* 明确排除：首屏缓存、性能开关、旧密钥等非业务/可再生数据 */
  const EXCLUDE = new Set(['vp.chatsFirstScreen.v1', 'vp.perf', 'VP_ENC_KEY']);

  function metaOf(key) {
    const k = String(key || '');
    if (!k || EXCLUDE.has(k)) return null;
    if (EXACT[k]) return { key: k, kind: 'exact', ...EXACT[k] };
    for (const p of Object.keys(PREFIX)) {
      if (k.indexOf(p) === 0 && k.length > p.length) return { key: k, kind: 'prefix', prefix: p, ...PREFIX[p] };
    }
    return null;
  }

  function keys() {
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (metaOf(k)) out.push(k);
      }
    } catch (e) { /* 隐私模式 / 存储不可用时返回已收集 */ }
    return out.sort();
  }

  function get(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  /* 全量导出：{ key: rawString }；只包含白名单内、值非空的键 */
  function exportState() {
    const out = {};
    keys().forEach((k) => {
      const v = get(k);
      if (v != null && v !== '') out[k] = v;
    });
    return out;
  }

  /* 覆盖导入：先清掉当前所有白名单键，再写入备份里的键（缺省 = 干净清空） */
  function importState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) return 0;
    keys().forEach((k) => { try { localStorage.removeItem(k); } catch (e) { /* 忽略 */ } });
    let n = 0;
    Object.keys(state).forEach((k) => {
      if (!metaOf(k)) return;                // 只接受白名单内的键，避免备份夹带任意键
      const v = state[k];
      if (typeof v !== 'string' || v === '') return;
      try { localStorage.setItem(k, v); n++; } catch (e) { /* 超出配额等忽略 */ }
    });
    return n;
  }

  /* 删除角色时清理按角色归属的本地键 */
  function removeForRole(roleId) {
    if (!roleId) return 0;
    let n = 0;
    const targets = ['chat_setting_', 'daily_count_', 'love_journal_', 'love_session_', 'vp.rn.detect.hide.', 'vp.letAiSay.'];
    const exactPerRole = [];
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        let hit = false;
        for (const p of targets) if (k && k.indexOf(p + roleId) === 0) { hit = true; break; }
        if (!hit && k && k.indexOf('love_journal_' + roleId) === 0) hit = true;
        if (hit) { try { localStorage.removeItem(k); n++; } catch (e) { /* 忽略 */ } }
      }
      if (localStorage.getItem('peekLastRole') === roleId) { localStorage.removeItem('peekLastRole'); n++; }
      /* 关系图布局 / 识别缓存 / 撤销凭据里可能带角色 id，删了就清掉整体缓存，避免残留引用 */
      ['vp.rn.layout.v1', 'vp.rn.detect.cache', 'vp.rn.detect.undo.v1'].forEach((k) => {
        try { localStorage.removeItem(k); n++; } catch (e) { /* 忽略 */ }
      });
    } catch (e) { /* 忽略 */ }
    return n;
  }

  function count() { return keys().length; }

  /* 按分组汇总，备份页展示用 */
  function summary() {
    const map = {};
    keys().forEach((k) => {
      const m = metaOf(k);
      if (!m) return;
      map[m.group] = (map[m.group] || 0) + 1;
    });
    return map;
  }

  return { keys, metaOf, get, exportState, importState, removeForRole, count, summary, EXACT, PREFIX };
})();
