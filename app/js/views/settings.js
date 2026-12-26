/* ===== settings.js · 设置 APP + 整机备份与恢复 ===== */
(() => {

  /* ============ 设置主页 ============ */
  async function renderSettings() {
    const settings = await VP.store.getSettings();

    let usage = '';
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        usage = (est.usage / 1048576).toFixed(1) + ' MB';
      }
    } catch (e) { }

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">设置</div></div>
      <div class="body">
        <div class="sec-head">数据</div>
        <div class="list">
          <div class="row" id="rowBackup"><div class="grow"><div class="t">整机备份与恢复</div><div class="s">全量导出，仅支持覆盖导入</div></div><span style="color:#c3c9cf">›</span></div>
          <div class="row" id="rowStorage"><div class="grow"><div class="t">本地存储管理</div><div class="s">IndexedDB${usage ? ' · ' + usage : ''}${VP.db.mode === 'ls' ? ' · 降级 localStorage（约 5MB）' : ''}</div></div><span style="color:#c3c9cf">›</span></div>
        </div>
        <div class="sec-head">语音与通话 <span class="chip green" style="margin-left:6px">NEW</span></div>
        <div class="list">
          <div class="row" id="rowVoiceSettings" style="background:#f5f7f8"><div class="grow"><div class="t">语音与权限 <span class="chip green">零成本可用</span></div><div class="s">麦克风 · 摄像头 · 免费模型 · 语气标签</div></div><span style="color:#c3c9cf">›</span></div>
          <div class="row" id="rowVoiceVoice"><div class="grow"><div class="t">角色声线</div><div class="s">为每个角色固定声线，冲突提醒</div></div><span style="color:#c3c9cf">›</span></div>
          <div class="row" id="rowCallLogs"><div class="grow"><div class="t">通话记录</div><div class="s">时长 · 轮次 · 文字摘要，按空间隔离</div></div><span style="color:#c3c9cf">›</span></div>
        </div>
        <div class="sec-head">界面</div>
        <div class="list">
          <div class="row" id="rowTheme"><div class="grow"><div class="t">夜间模式</div><div class="s">深色背景，保护眼睛</div></div><button class="switch ${document.documentElement.getAttribute('data-theme') === 'dark' ? 'on' : ''}" id="swTheme"></button></div>
          <div class="row" id="rowFont"><div class="grow"><div class="t">自定义字体</div><div class="s">本地上传 woff2 / woff / ttf</div></div><span style="color:#c3c9cf">›</span></div>
          <div class="row" id="rowLock"><div class="grow"><div class="t">锁屏页</div><div class="s">打开 APP 时显示，纯本地解锁</div></div><button class="switch ${settings.lockEnabled ? 'on' : ''}" id="swLock"></button></div>
        </div>
        <div class="note">本应用全部数据保存在本机浏览器（${VP.db.mode === 'ls' ? '当前为 localStorage 降级模式，建议通过本地服务器打开以启用 IndexedDB' : 'IndexedDB'}），无账号、无云端同步。语音模型密钥沿用 AES-GCM 加密存储，语音素材默认不进备份。清除浏览器数据会导致数据丢失，建议定期导出整机备份。</div>
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();
    view.querySelector('#rowBackup').onclick = () => VP.go('backup');
    view.querySelector('#rowVoiceSettings').onclick = () => VP.go('voiceSettings');
    view.querySelector('#rowVoiceVoice').onclick = () => VP.go('voiceVoice');
    view.querySelector('#rowCallLogs').onclick = () => VP.go('callLogs');
    view.querySelector('#rowFont').onclick = () => VP.go('customFont');
    view.querySelector('#rowStorage').onclick = () => VP.toast(usage ? `本地已占用 ${usage}${VP.db.mode === 'ls' ? '（localStorage 降级模式）' : ''}` : '无法获取存储用量');
    view.querySelector('#swLock').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      settings.lockEnabled = on;
      await VP.store.saveSettings({ lockEnabled: on });
      VP.toast(on ? '下次打开将显示锁屏页' : '已关闭锁屏页');
    };
    /* 外观类的入口统一收进桌面「美化」App（预设 / 个性化 / 皮肤 / 开屏），
       设置里只留「夜间模式」这个开关本身，不再重复挂两个跳转行。 */
    const bt = settings.beautyConfig || { preset: 'default' };
    view.querySelector('#swTheme').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await VP.store.saveSettings({ theme: on ? 'dark' : 'light' });
      VP.applyTheme(on ? 'dark' : 'light');
      /* 暗夜黑预设本身等于深色；关掉夜间模式时把它退回微信白，避免「显示浅色但仍叫暗夜黑」 */
      if (!on && bt.preset === 'night') await VP.beauty.setPreset('default');
      VP.toast(on ? '已切换到夜间模式' : '已切换到日间模式');
    };
    return view;
  }
  VP.registerView('settings', renderSettings);

  /* ============ 整机备份与恢复 ============ */
  async function renderBackup() {
    const counts = {};
    for (const t of VP.db.tables) counts[t] = (await VP.db.getAll(t)).length;
    const totalRows = Object.values(counts).reduce((a, b) => a + b, 0);
    const prefsCount = (VP.prefs && VP.prefs.count) ? VP.prefs.count() : 0;
    const prefSummary = (VP.prefs && VP.prefs.summary) ? VP.prefs.summary() : {};
    const prefText = Object.keys(prefSummary).map(k => `${k} ${prefSummary[k]}`).join(' · ') || '暂无';
    const schemeCount = counts.apiSchemes || 0;

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">整机备份与恢复</div></div>
      <div class="body">
        <div class="card">
          <div class="hd">备份包含（当前 ${totalRows} 条记录 · ${prefsCount} 项本地配置 · 备份版本 ${VP.db.backupVersion}）</div>
          <div class="kv"><div class="v" style="font-size:13px;line-height:1.75">角色与记忆 · 朋友圈动态 · 好友关系与关系网 · 世界书（书 + 条目） · API 方案 · 调用日志 · 相册与图片素材 · 查手机 · 群聊 · 线下邂逅 · 恋恋 · 界面配置与 CSS · 本地配置（聊天背景 / 自定义字体 / 会话设置 / 未读 / 恋恋长期记忆等）</div></div>
          <div class="kv"><div class="k">角色</div><div class="v mono">${counts.aiRoles}</div></div>
          <div class="kv"><div class="k">记忆</div><div class="v mono">${counts.aiMemories}</div></div>
          <div class="kv"><div class="k">消息</div><div class="v mono">${counts.chatMessages}</div></div>
          <div class="kv"><div class="k">动态</div><div class="v mono">${counts.moments}</div></div>
          <div class="kv"><div class="k">世界书</div><div class="v mono">${counts.worldTreeRules} 本 · ${counts.worldBookEntries || 0} 条条目</div></div>
          <div class="kv"><div class="k">API 方案</div><div class="v mono">${schemeCount}</div></div>
          <div class="kv"><div class="k">媒体素材</div><div class="v mono">${counts.mediaAssets || 0} 张去重图片</div></div>
          <div class="kv"><div class="k">日志</div><div class="v mono">${counts.apiLogs}</div></div>
          <div class="kv"><div class="k">本地配置</div><div class="v mono">${prefsCount} 项<button class="mini" id="prefsInfo" style="margin-left:6px;border:1px solid var(--line);background:var(--card);color:var(--ink-2);border-radius:8px;padding:2px 7px;font-size:11px;font-family:inherit">明细</button></div></div>
        </div>

        <div class="card">
          <div class="hd">导出选项</div>
          <label class="kv" style="align-items:flex-start;gap:10px;cursor:pointer">
            <input type="checkbox" id="optKeys" style="margin-top:3px;flex:none">
            <div class="v" style="font-size:12.5px;line-height:1.65">
              <b>包含 API 密钥</b>
              <div style="font-size:11.5px;color:var(--ink-3);margin-top:2px">默认<b>不包含</b>。密钥只做了本地混淆、并非强加密，导出文件若发给别人等于泄露密钥；跨设备恢复后需要在「API 配置」里重新填一次 Key。</div>
            </div>
          </label>
          <label class="kv" style="align-items:flex-start;gap:10px;cursor:pointer;border-top:1px solid var(--line);padding-top:10px">
            <input type="checkbox" id="optMedia" checked style="margin-top:3px;flex:none">
            <div class="v" style="font-size:12.5px;line-height:1.65">
              <b>包含图片（完整包）</b>
              <div style="font-size:11.5px;color:var(--ink-3);margin-top:2px">取消勾选 = 轻量包：不含相册 / 聊天图片 / 头像图片，导入后图片位为空，其余数据完整。</div>
            </div>
          </label>
          <label class="kv" style="align-items:flex-start;gap:10px;cursor:pointer;border-top:1px solid var(--line);padding-top:10px">
            <input type="checkbox" id="optVoice" style="margin-top:3px;flex:none">
            <div class="v" style="font-size:12.5px;line-height:1.65">
              <b>包含语音素材</b>
              <div style="font-size:11.5px;color:var(--ink-3);margin-top:2px">默认<b>不包含</b>。勾选后才会把语音二进制打包；不含音频的备份导入后仍保留转写文本与语气标签，语音位显示「[语音]」占位。</div>
            </div>
          </label>
        </div>

        <div class="btns">
          <button class="btn primary block" id="expBtn">导出整机备份</button>
          <button class="btn block" id="impBtn">导入整机备份（覆盖）</button>
        </div>
        <div class="note">当前导出：<b id="expHint">${schemeCount ? '不含 API 密钥' : '不含密钥'} · 完整图片包</b>。导入只有覆盖模式：先校验文件格式，二次确认后清空本机全部数据再写入；解析失败时原有数据保持不变。新版备份会同时还原聊天背景、自定义字体、会话设置、未读与恋恋长期记忆；旧版备份没有本地配置段时保留本机现有设置。</div>
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();
    const optKeys = view.querySelector('#optKeys');
    const optMedia = view.querySelector('#optMedia');
    const optVoice = view.querySelector('#optVoice');
    const hint = view.querySelector('#expHint');
    const refreshHint = () => {
      hint.textContent = `${optKeys.checked ? '包含 API 密钥' : '不含 API 密钥'} · ${optMedia.checked ? '完整图片包' : '轻量包（不含图片）'} · ${optVoice.checked && optMedia.checked ? '含语音素材' : '不含语音素材'}`;
    };
    optKeys.onchange = refreshHint;
    optMedia.onchange = refreshHint;
    refreshHint();

    view.querySelector('#prefsInfo').onclick = () => {
      const groups = Object.keys(prefSummary).map(k => `· ${VP.esc(k)}：${prefSummary[k]} 项`).join('<br>');
      VP.alert({
        title: '备份包含的本地配置',
        html: `<div style="font-size:12.5px;line-height:1.8">${prefText}<br><br>${groups || '暂无'}<p style="margin:8px 0 0;font-size:11.5px;color:var(--ink-3);line-height:1.65">首屏缓存、性能开关与旧密钥不入备份；角色专属键（会话设置 / 每日计数 / 恋恋 journal 等）按前缀整组备份与还原。</p></div>`,
        okText: '知道了'
      });
    };

    view.querySelector('#expBtn').onclick = async () => {
      const includeKeys = !!optKeys.checked;
      const includeMedia = !!optMedia.checked;
      const includeVoice = !!optVoice.checked && includeMedia;
      VP.toast('正在打包数据…');
      try {
        const data = await VP.db.exportBackup({ includeKeys, includeMedia, includeVoice });
        const date = new Date();
        const p = (x) => String(x).padStart(2, '0');
        const suffix = `${includeMedia ? '' : '-light'}${includeKeys ? '' : '-nokey'}${includeVoice ? '-voice' : ''}`;
        const fname = `xiaoshouji-${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}${suffix}.vmbak.json`;
        VP.download(fname, JSON.stringify(data));
        const kb = Math.max(1, Math.round(JSON.stringify(data).length / 1024));
        VP.toast(`已导出 ${fname}（${data.tableCounts.aiRoles} 角色 / ${data.tableCounts.chatMessages} 消息 / ${data.localStateCount} 项本地配置 · 约 ${kb}KB）`);
      } catch (e) { VP.toast('导出失败：' + e.message, true); }
    };

    view.querySelector('#impBtn').onclick = () => {
      VP.pickTextFile('.json,.vmbak', (f, text) => {
        let info = null;
        try {
          info = JSON.parse(text);
        } catch (e) {
          VP.toast('备份文件损坏或不是合法 JSON，已拒绝导入，原有数据不变', true);
          return;
        }
        if (!info || info.app !== 'VirtualPhoneAIWorld' || !info.data) {
          VP.toast('文件格式校验失败：不是本应用的整机备份，原有数据不变', true);
          return;
        }
        const total = Object.values(info.tableCounts || {}).reduce((a, b) => a + b, 0);
        const hasLocal = info.localState && typeof info.localState === 'object';
        const localN = hasLocal ? Object.keys(info.localState).length : 0;
        const mediaN = info.tableCounts && info.tableCounts.mediaAssets ? info.tableCounts.mediaAssets : 0;
        const keyNote = info.keysIncluded === false ? '<br><span style="color:#c0564f">该备份未包含 API 密钥，导入后需在 API 配置重新填写 Key。</span>' : '';
        const imgNote = info.mediaIncluded === false ? '<br><span style="color:#c0564f">轻量备份不含图片，导入后图片位为空。</span>' : '';
        const voiceNote = info.voiceIncluded === false ? '<br><span style="color:#c0564f">该备份不含语音素材，导入后保留转写与语气标签，语音位显示「[语音]」占位。</span>' : '';
        VP.confirmDanger('导入整机备份（覆盖）',
          `导入将清空本机现有全部数据（角色、记忆、朋友圈、规则、API 方案、日志、相册、界面配置与本地配置），并用备份完整替换。此操作不可撤销。<br><br>
          <span class="mono" style="font-size:11.5px">备份版本 ${VP.esc(info.backupVersion)} · 共 ${total} 条记录 · ${hasLocal ? localN + ' 项本地配置' : '旧版备份（无本地配置段，保留本机现有设置）'} · ${mediaN} 张图片 · 导出于 ${VP.esc(VP.fmtFull(info.exportedAt))}</span>${keyNote}${imgNote}${voiceNote}`,
          async () => {
            VP.toast('正在清空并写入备份数据…');
            try {
              await VP.db.importBackup(text);
              VP.flow.stopGlobalTimer();
              await VP.flow.bootSkin();
              await VP.flow.startGlobalTimer();
              VP.toast('导入完成：本机数据已被备份替换' + (info.keysIncluded === false && (info.tableCounts && info.tableCounts.apiSchemes) ? '（请在 API 配置重新填写密钥）' : ''));
              VP.home();
            } catch (e) {
              VP.toast('导入失败：' + e.message, true);
            }
          });
      });
    };
    return view;
  }
  VP.registerView('backup', renderBackup);

  /* ============ 会话设置（独立页面，单聊 / 群聊共用） ============ */
  const ICS = {
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6.2 10.2a5.8 5.8 0 0111.6 0c0 4.2 1.4 5.6 1.4 5.6H4.8s1.4-1.4 1.4-5.6z"></path><path d="M9.9 18.4a2.4 2.4 0 004.2 0"></path></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.4" r="3.6"></circle><path d="M4.8 20c0-3.4 3.2-5.6 7.2-5.6s7.2 2.2 7.2 5.6"></path></svg>',
    group: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="9" r="3"></circle><path d="M3.4 19.4c0-2.9 2.5-4.6 5.6-4.6s5.6 1.7 5.6 4.6"></path><path d="M15.4 6.4a3 3 0 010 5.2M17.2 14.9c2.1.3 3.4 1.7 3.4 4.5"></path></svg>',
    del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4.6 6.8h14.8M9.2 6.8V4.9h5.6v1.9M6.4 6.8l.9 12.1a1.4 1.4 0 001.4 1.3h6.6a1.4 1.4 0 001.4-1.3l.9-12.1"></path></svg>',
    speak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4.6 6.2h14.8a1.4 1.4 0 011.4 1.4v7.2a1.4 1.4 0 01-1.4 1.4H9.6l-4.2 3.2v-3.2H4.6a1.4 1.4 0 01-1.4-1.4V7.6a1.4 1.4 0 011.4-1.4z"></path></svg>',
    bg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="5" width="17.6" height="14" rx="2.6"></rect><circle cx="8.7" cy="10" r="1.35" fill="currentColor" stroke="none"></circle><path d="M4.4 16.9l4.1-4.1 3.1 3.1 2.4-2.4 5.4 5.4"></path></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19.2 12a7.2 7.2 0 11-2.4-5.4"></path><path d="M19.6 4.4v4.4h-4.4"></path></svg>'
  };

  /* ===== 记忆与用量：本会话页 / 用量表共用的小工具 ===== */
  const MEM_SOURCE_LABEL = {
    count: '按条数', keyword: '关键事件', idle: '空闲合并', end: '会话结束',
    resume: '启动补跑', manual: '手动整理', local: '本地摘要'
  };
  const MEM_MODE_DESC = {
    auto: '按规则自动记：达到条数后按调用策略整理，写入后直接参与对话。',
    user: '按你在角色档案里写的自定义总结指令生成，写入后直接参与对话。',
    off: '停止新增自动回顾，只保留原文和你手写的记忆；已有回顾不会被删除。'
  };
  function memTimeText(ts) {
    const d = new Date(Number(ts) || 0);
    const p2 = (n) => String(n).padStart(2, '0');
    const hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
    return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}-${d.getDate()} ${hm}`;
  }
  /* 写入来源标签：本地摘要用灰色，其余（真的调了接口的）用绿色 */
  function memSourceChip(source) {
    const label = MEM_SOURCE_LABEL[source] || '自动整理';
    return `<span class="chip ${source === 'local' ? '' : 'green'}">${VP.esc(label)}</span>`;
  }
  function memWriteTable(writes, opts) {
    const list = (writes || []).slice(0, (opts && opts.limit) || 5);
    if (!list.length) return '<p class="mem-desc">最近还没有写入记录。</p>';
    return `<table class="ms-tbl">
      <tr><th>时间</th><th>来源</th>${(opts && opts.showRole) ? '<th>角色</th>' : ''}<th>操作</th></tr>
      ${list.map(w => `<tr>
        <td class="num">${memTimeText(w.createTime)}</td>
        <td>${memSourceChip(w.source)}<div class="m">${w.calls ? w.calls + ' 次调用' : '0 次调用'}</div></td>
        ${(opts && opts.showRole) ? `<td class="num">${VP.esc(w.roleName || '')}</td>` : ''}
        <td><button class="tag-btn" data-undo="${VP.esc(w.id)}" data-role="${VP.esc(w.roleId || '')}">撤销</button></td>
      </tr>`).join('')}
    </table>`;
  }

  async function renderChatSetting(params) {
    const p = params || {};
    const chatId = p.chatId || '';
    const kind = p.kind === 'group' ? 'group' : 'single';
    let memberCount = 0;
    let members = [];
    if (kind === 'group') {
      try { members = (await VP.group.members(chatId)) || []; memberCount = members.length; } catch (e) { members = []; memberCount = 0; }
    }
    const muteKey = (kind === 'group' ? 'g:' : 's:') + chatId;
    const muted = VP.sessionMuted(muteKey);
    const autoSpeak = kind === 'group' ? VP.groupAutoSpeak(chatId) : false;
    const pRaw = VP.getChatProactiveRaw(chatId);
    const pEff = VP.effectiveProactive(chatId);
    const pCustom = pRaw.mode === 'custom';
    const pLocked = kind === 'group' && !autoSpeak;
    /* 自动总结记忆：仅单聊按角色会话独立保存（chat_setting_{chatId}.autoMem）。
       是否真的自动总结由「记忆模式」决定（auto / user 会跑，off 不跑），
       这里只做单会话的暂停开关：用户拨过以开关为准，没拨过跟随记忆模式。 */
    const amCfg = (kind === 'single' && VP.store.getAutoMemConfig)
      ? VP.store.getAutoMemConfig(chatId)
      : null;
    const amMode = amCfg ? await VP.store.memoryModeOf(chatId) : null;
    const amModeOff = !!(amMode && amMode.mode === 'off');
    const amOn = !!(amCfg && (amCfg.touched ? amCfg.enabled : !amModeOff));
    /* 记忆与用量行：一行说清本会话的档位 / 回顾条数 / 待总结条数 / 调用时机 */
    let memLine = '记忆模式 · 触发条数 · 用量';
    let amEvery = amCfg ? amCfg.every : 30;
    if (kind === 'single' && VP.store.memoryStrategyOf) {
      try {
        const st = await VP.store.memoryStrategyOf(chatId);
        const health = await VP.store.memoryHealth(chatId);
        amEvery = health.every;
        const presetName = (VP.store.MEMORY_PRESET_LABEL && VP.store.MEMORY_PRESET_LABEL[st.preset]) || '平衡';
        const when = st.localDigest ? '本地摘要（0 次调用）'
          : (st.idleMerge && Number(st.idleMinutes) > 0 ? `空闲 ${st.idleMinutes} 分钟后整理` : '达标立即整理');
        memLine = `${st.inherit ? '跟随角色' : '本会话覆盖'} · ${presetName} · ${health.count} 条回顾 · 待总结 ${health.unsummarized} 条 · ${when}`;
      } catch (e) { /* 读取失败用默认文案 */ }
    }

    /* 聊天信息顶部成员头像区（只读展示，沿用既有角色/成员数据，不提供新入口） */
    const csRoles = kind === 'group' ? await VP.store.listRoles().catch(() => []) : [];
    const memberCells = [];
    if (kind === 'single') {
      try {
        const r = await VP.store.getRole(chatId);
        if (r) memberCells.push({ name: VP.store.displayName(r), role: r });
      } catch (e) { /* 读取失败不渲染头像区 */ }
    } else {
      members.slice(0, 9).forEach(m => {
        if (m.memberType === 'char') {
          const r = csRoles.find(x => x.id === m.memberId);
          memberCells.push({ name: m.memberName || (r ? VP.store.displayName(r) : 'Char'), role: r || null });
        } else {
          memberCells.push({ name: '我', role: null });
        }
      });
    }
    const membersHtml = memberCells.length
      ? `<div class="cs-members">${memberCells.map(c => `
          <div class="cs-member">
            ${c.role ? VP.avatarHtml(c.role) : VP.avatarHtml({ name: c.name || '?', avatarColor: '#7d8f9e' })}
            <span class="cs-member-nm">${VP.esc(c.name || '')}</span>
          </div>`).join('')}</div>`
      : '';

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">聊天信息</div></div>
      <div class="body">
        ${membersHtml}
        <div class="list">
          <div class="row" id="csNotify">
            <span class="cs-ico">${ICS.bell}</span>
            <div class="grow"><div class="t">消息免打扰</div><div class="s">${muted ? '免打扰已开启' : '新消息正常提醒'}</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>
          ${kind === 'group' ? `
          <div class="row" id="csMembers">
            <span class="cs-ico">${ICS.group}</span>
            <div class="grow"><div class="t">群成员管理（${memberCount}人）</div><div class="s">查看成员与角色资料</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>
          <div class="row" id="csManage">
            <span class="cs-ico">${ICS.group}</span>
            <div class="grow"><div class="t">群管理</div><div class="s">改群名 / 换头像 / 移出成员 / 解散群</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>
          <div class="row" id="csAutoSpeak">
            <span class="cs-ico">${ICS.speak}</span>
            <div class="grow"><div class="t">AI 群内主动发言</div><div class="s">关闭后仅在 @ 时回复</div></div>
            <button class="switch ${autoSpeak ? 'on' : ''}" id="swAutoSpeak"></button>
          </div>` : ''}
          ${kind === 'single' ? `
          <div class="row" id="csProfile">
            <span class="cs-ico">${ICS.user}</span>
            <div class="grow"><div class="t">角色资料</div><div class="s">查看该角色档案与记忆</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>
          <div class="row" id="csAutoMem">
            <span class="cs-ico">${ICS.speak}</span>
            <div class="grow"><div class="t">自动总结记忆</div><div class="s">${amModeOff ? '记忆模式为「关闭总结」，这里开启也不会自动生成' : '新增消息累计达标后自动摘要，存入该角色长期记忆'}</div></div>
            <button class="switch ${amOn ? 'on' : ''}" id="swAutoMem"></button>
          </div>
          <div class="row" id="csAutoMemEvery">
            <span class="cs-ico"></span>
            <div class="grow"><div class="t">触发条数</div><div class="s">用户与角色消息都计入；达标总结后计数清零</div></div>
            <input id="inpAutoMemEvery" type="number" min="5" max="200" value="${amEvery}" inputmode="numeric"
              style="width:64px;text-align:center;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:transparent;color:var(--ink);font:inherit;font-size:13px">
          </div>
          <div class="row" id="csMemUsage">
            <span class="cs-ico">${ICS.reset}</span>
            <div class="grow"><div class="t">记忆与用量</div><div class="s">${VP.esc(memLine)}</div></div>
            <span class="chip green">本会话</span>
            <span style="color:#c3c9cf">›</span>
          </div>
          <div class="row" id="csPeek">
            <span class="cs-ico">${ICS.user}</span>
            <div class="grow"><div class="t">查看 TA 的手机</div><div class="s">翻 TA 的手机、用 TA 的手机做事 —— TA 可能会发现</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>` : ''}
          <div class="row" id="csBackground">
            <span class="cs-ico">${ICS.bg}</span>
            <div class="grow"><div class="t">对话背景</div><div class="s">纯色 / 上传图片 + 透明度，可只设本会话</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>
          <div class="row" id="csResetChat">
            <span class="cs-ico" style="color:#e5484d">${ICS.reset}</span>
            <div class="grow"><div class="t" style="color:#e5484d">重置对话</div><div class="s">二次确认后清空当前会话消息，人设与记忆保留</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>
        </div>
        <div class="note">人设与记忆为全局唯一，本页设置只影响当前会话。</div>
      </div>`;

    view.querySelector('#csNotify').onclick = () => VP.go('chatNotify', { chatId, kind });
    const roleRow = view.querySelector('#csRole');
    if (roleRow) roleRow.onclick = () => VP.globalRoleDialog();
    const swAuto = view.querySelector('#swAutoSpeak');
    if (swAuto) {
      swAuto.onclick = (e) => {
        const on = e.target.classList.toggle('on');
        VP.saveChatSetting(chatId, { autoSpeak: on });
        VP.toast(on ? '已开启：AI 可在群内主动发言' : '已关闭：仅在 @ 时回复');
      };
    }
    const memRow = view.querySelector('#csMembers');
    if (memRow) {
      memRow.onclick = async () => {
        let mems = [];
        try { mems = await VP.group.members(chatId); } catch (e) { mems = []; }
        const opts = mems.filter(m => m.memberType === 'char').map(m => ({
          value: m.memberId, label: m.memberName || '角色'
        }));
        if (!opts.length) { VP.toast('本群暂无角色成员'); return; }
        VP.pick({ title: `群成员（${mems.length}）`, options: opts, onPick: (v) => VP.go('profile', { roleId: v }) });
      };
    }
    const profRow = view.querySelector('#csProfile');
    if (profRow) profRow.onclick = () => VP.go('profile', { roleId: chatId });
    /* 自动总结记忆：开关开启时从当前最后一条开始计数，关闭即停止 */
    const swAutoMem = view.querySelector('#swAutoMem');
    if (swAutoMem) {
      swAutoMem.onclick = async (e) => {
        if (amModeOff) {
          VP.toast('记忆模式为「关闭总结」，请先在记忆档案里切换模式', true);
          return;
        }
        const on = e.target.classList.toggle('on');
        await VP.store.enableAutoMem(chatId, on);
        VP.toast(on ? '已开启自动总结记忆' : '已关闭自动总结记忆');
      };
    }
    const inpAutoMem = view.querySelector('#inpAutoMemEvery');
    if (inpAutoMem) {
      inpAutoMem.onchange = () => {
        const v = Math.min(200, Math.max(5, Math.round(Number(inpAutoMem.value) || 30)));
        inpAutoMem.value = v;
        /* everyTouched：手动改过条数后不再被三档预设覆盖 */
        VP.store.saveAutoMemConfig(chatId, { every: v, everyTouched: true });
        VP.toast('触发条数已更新为 ' + v);
      };
    }
    const memUsageRow = view.querySelector('#csMemUsage');
    if (memUsageRow) memUsageRow.onclick = () => VP.go('sessionMemory', { chatId });
    const peekRow = view.querySelector('#csPeek');
    if (peekRow) peekRow.onclick = () => VP.go('peek', { roleId: chatId });
    const manageRow = view.querySelector('#csManage');
    if (manageRow) {
      manageRow.onclick = async () => {
        const g = await VP.group.getGroup(chatId);
        if (!g) { VP.toast('群聊不存在或已被解散'); return; }
        const mems = await VP.group.members(chatId);
        const role = await VP.group.myRole(chatId);
        if (VP.groupUI && VP.groupUI.openManage) VP.groupUI.openManage(g, mems, role);
      };
    }
    const swProactive = view.querySelector('#swProactive');
    if (swProactive && !swProactive.disabled) {
      swProactive.onclick = (e) => {
        const on = e.target.classList.toggle('on');
        VP.saveChatProactive(chatId, { enabled: on });
        VP.toast(on ? '已开启本会话主动消息' : '已关闭本会话主动消息');
      };
    }
    const swCustom = view.querySelector('#swCustom');
    if (swCustom && !swCustom.disabled) {
      swCustom.onclick = () => {
        if (pCustom) {
          VP.resetChatProactive(chatId);
          VP.toast('已恢复跟随全局');
        } else {
          VP.saveChatProactive(chatId, {
            mode: 'custom', enabled: pEff.enabled,
            intervalMin: pEff.intervalMin, dailyLimit: pEff.dailyLimit
          });
          VP.toast('已切换到自定义配置');
        }
        VP.rerender();
      };
    }
    const selInterval = view.querySelector('#selInterval');
    if (selInterval) {
      selInterval.onchange = (e) => {
        VP.saveChatProactive(chatId, { intervalMin: Number(e.target.value) });
        VP.toast('触发间隔已更新');
        VP.rerender();
      };
    }
    const selLimit = view.querySelector('#selLimit');
    if (selLimit) {
      selLimit.onchange = (e) => {
        VP.saveChatProactive(chatId, { dailyLimit: Number(e.target.value) });
        VP.toast('每日上限已更新');
        VP.rerender();
      };
    }
    const csReset = view.querySelector('#csReset');
    if (csReset) {
      csReset.onclick = () => {
        VP.resetChatProactive(chatId);
        VP.toast('已恢复跟随全局');
        VP.rerender();
      };
    }
    /* 对话背景：纯色 / 图片 + 透明度（全局默认 + 本会话覆盖） */
    view.querySelector('#csBackground').onclick = () => VP.go('chatBackground', { chatId, kind });
    /* 重置对话：二次确认后清空当前会话消息（人设 / 记忆 / 其他会话不受影响） */
    view.querySelector('#csResetChat').onclick = () => {
      VP.confirmDanger('重置对话', '将清空当前会话的全部消息记录，角色人设、记忆与其他会话都不会受影响。确定继续？', async () => {
        if (kind === 'group') {
          await VP.group.clearMessages(chatId);
        } else {
          const all = await VP.db.getAll('chatMessages');
          for (const m of all.filter(x => x.sessionId === chatId)) await VP.db.del('chatMessages', m.id);
        }
        VP.clearProactiveCount(chatId);
        VP.toast('对话已重置');
        VP.back();
      });
    };
    return view;
  }
  VP.registerView('chatSetting', renderChatSetting);

  /* ============ 记忆设置 · 本会话（聊天信息 → 记忆与用量） ============
     所有开关只落本会话（chat_setting_{chatId}.memStrategy / autoMem），不改角色档案；
     优先级：本会话 > 角色 > 全局。主 / 副 API 在这里只读展示，统一在 API 配置里改。 */
  async function renderSessionMemory(params) {
    const chatId = (params || {}).chatId || '';
    const S = VP.store;
    const view = VP.h('view');
    const role = chatId ? await S.getRole(chatId) : null;
    if (!role) {
      view.innerHTML = `<div class="nav"><button class="back" data-back>←</button><div class="title">记忆设置 · 本会话</div></div>
        <div class="body"><div class="empty">会话不存在或角色已被删除</div></div>`;
      view.querySelector('[data-back]').onclick = () => VP.back();
      return view;
    }
    const st = await S.memoryStrategyOf(chatId);
    const health = await S.memoryHealth(chatId);
    const usage = await S.memoryUsage({ roleId: chatId, days: 7 });
    const apiInfo = await S.summarySchemeInfo(chatId);
    const presetName = (S.MEMORY_PRESET_LABEL && S.MEMORY_PRESET_LABEL[st.preset]) || '平衡';
    const estimate = S.memoryCallEstimate(st);
    const idleText = st.idleMerge && Number(st.idleMinutes) > 0 ? `空闲 ${st.idleMinutes} 分钟` : '达标立即整理';
    const scopeText = `${st.inherit ? '跟随角色设置' : '本会话覆盖'}：${presetName}档 · ${health.every} 条 · ${idleText}`;
    const modeName = S.MEMORY_MODE_LABEL[health.mode] || '系统自动';
    const modeHint = health.source === 'session' ? '本会话已覆盖' : '默认跟随角色';
    const kwChips = st.keywords.map(k =>
      `<span class="chip">${VP.esc(k)}<span class="x" data-kw="${VP.esc(k)}">×</span></span>`
    ).join('');
    const pendingHtml = usage.pending.length ? `
      <div class="ms-state" style="align-items:flex-start">
        <span class="ms-dot amber"></span>
        <span>上次整理失败（${usage.pending[0].tries} 次）：${VP.esc(usage.pending[0].lastError || '接口未返回内容')}。
        ${usage.pending[0].retryAt ? '将在 ' + memTimeText(usage.pending[0].retryAt) + ' 后自动重试' : '下次聊天时补跑'}。</span>
      </div>` : '';

    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">记忆设置 · 本会话</div></div>
      <div class="body">
        <div class="mem-sec">
          <div class="mem-hd"><span class="mem-t">生效范围</span><span class="mem-cnt">本会话 &gt; 角色 &gt; 全局</span></div>
          <div class="ms-row" style="margin-top:8px">
            <div class="grow"><div class="rt">本会话使用</div><div class="rs">只影响这个会话，不改角色档案</div></div>
            <div class="ms-seg" id="scopeSeg">
              <button data-scope="override" class="${st.inherit ? '' : 'on'}">覆盖当前会话</button>
              <button data-scope="inherit" class="${st.inherit ? 'on' : ''}">跟随角色</button>
            </div>
          </div>
          <div class="ms-state"><span class="ms-dot"></span><span id="scopeText">${VP.esc(scopeText)}</span></div>
        </div>

        <div class="mem-sec">
          <div class="mem-hd"><span class="mem-t">模式</span><span class="mem-cnt">${modeHint}</span></div>
          <div class="mem-modes" id="modeRow">
            ${S.MEMORY_MODES.map(k => `<button class="mem-mode ${k === health.mode ? 'on' : ''}" data-m="${k}">${VP.esc(S.MEMORY_MODE_LABEL[k] || k)}</button>`).join('')}
          </div>
          <p class="mem-desc">${VP.esc(MEM_MODE_DESC[health.mode] || '')} 当前：${VP.esc(modeName)}</p>
          ${health.source === 'session' ? '<button class="btn sm" id="modeFollow" style="margin-top:8px">模式跟随角色</button>' : ''}
        </div>

        <div class="mem-sec">
          <div class="mem-hd"><span class="mem-t">触发</span><span class="mem-cnt">越省越靠下</span></div>
          <div class="ms-row" style="margin-top:8px">
            <div class="grow"><div class="rt">累计满</div><div class="rs">用户与角色消息都计入</div></div>
            <div class="ms-step">
              <button data-step="-5">−</button><span id="everyText">${health.every} 条</span><button data-step="5">＋</button>
            </div>
          </div>
          <div class="ms-row">
            <div class="grow"><div class="rt">空闲合并</div><div class="rs">达标不立刻请求，空闲后一次性整理整段</div></div>
            <div class="ms-seg" id="idleSeg">
              ${S.MEMORY_IDLE_OPTIONS.map(m => `<button data-idle="${m}" class="${m === Number(st.idleMinutes) && st.idleMerge ? 'on' : (!st.idleMerge && m === 0 ? 'on' : '')}">${m ? m + ' 分' : '关'}</button>`).join('')}
            </div>
          </div>
          <div class="ms-row">
            <div class="grow"><div class="rt">关键事件也总结</div><div class="rs">命中关键词立刻补记一次（10 分钟内不重复）</div></div>
            <button class="switch ${st.keyword ? 'on' : ''}" id="swKeyword"></button>
          </div>
          <div class="ms-chips">${kwChips || '<span class="chip">未设置关键词</span>'}<span class="chip add" id="kwAdd">＋ 关键词</span></div>
          <div class="ms-row">
            <div class="grow"><div class="rt">会话结束时补一条</div><div class="rs">离开会话 / 退到后台时整理本段</div></div>
            <button class="switch ${st.sessionEnd ? 'on' : ''}" id="swEnd"></button>
          </div>
          <div class="ms-row">
            <div class="grow"><div class="rt">本地摘要（零调用）</div><div class="rs">只存「时间 + 谁说了什么」的原文摘录，点「立即整理」才调模型</div></div>
            <button class="switch ${st.localDigest ? 'on' : ''}" id="swLocal"></button>
          </div>
          <p class="mem-desc">按当前设置预计：每 100 条消息 <b>${estimate}</b> 次总结请求。</p>
        </div>

        <div class="mem-sec">
          <div class="mem-hd"><span class="mem-t">用量（近 7 天）</span><span class="mem-cnt">仅本地统计</span></div>
          <div class="mem-health">
            <div><b>${usage.chatCalls}</b><span>聊天请求</span></div>
            <div><b>${usage.summaryCalls}</b><span>总结请求</span></div>
            <div><b>${usage.summaryFails}</b><span>失败重试</span></div>
          </div>
          ${pendingHtml}
          ${memWriteTable(usage.writes, { limit: 5 })}
          <div class="ms-row">
            <div class="grow"><div class="rt">主 API · 聊天</div>
              <div class="rs">${apiInfo.main ? VP.esc(apiInfo.main.name + ' · ' + apiInfo.main.model) : '未配置方案'}</div></div>
            <span class="chip">全局设置</span>
          </div>
          <div class="ms-row">
            <div class="grow"><div class="rt">副 API · 总结</div>
              <div class="rs">${apiInfo.separate
        ? VP.esc(apiInfo.sub.name + ' · ' + apiInfo.sub.model + ' · 已单独指定')
        : '复用主 API' + (apiInfo.sub ? ' · ' + VP.esc(apiInfo.sub.model) : '')}</div></div>
            <span class="chip">全局设置</span>
          </div>
          <div class="ms-row" id="rowAllUsage">
            <div class="grow"><div class="rt">查看全部用量</div><div class="rs">近 7 天 · 所有角色 · 可撤销写入</div></div>
            <span class="mem-arw">›</span>
          </div>
        </div>

        <div class="btns" style="flex-direction:column">
          <button class="btn primary block" id="btnFlushNow">立即整理一次（1 次请求）</button>
          <button class="btn block" id="btnInherit">全部继承角色设置</button>
        </div>
        <div class="note">这里只改本会话的记忆策略；主 / 副 API 与角色档案在各自页面设置。</div>
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();
    view.querySelector('#rowAllUsage').onclick = () => VP.go('memoryUsage');
    view.querySelectorAll('#scopeSeg [data-scope]').forEach((btn) => {
      btn.onclick = async () => {
        if (btn.dataset.scope === 'inherit') {
          await S.saveMemoryStrategy({ inherit: true }, chatId);
          S.saveAutoMemConfig(chatId, { everyTouched: false });
          VP.toast('已恢复跟随角色设置');
        } else {
          await S.saveMemoryStrategy({ preset: st.preset, every: health.every }, chatId);
          VP.toast('已改为覆盖当前会话');
        }
        VP.rerender();
      };
    });
    view.querySelectorAll('#modeRow [data-m]').forEach((btn) => {
      btn.onclick = async () => {
        if (btn.dataset.m === health.mode) return;
        await S.saveMemoryStrategy({ mode: btn.dataset.m }, chatId);
        VP.toast('本会话记忆模式：' + (S.MEMORY_MODE_LABEL[btn.dataset.m] || ''));
        VP.rerender();
      };
    });
    const modeFollow = view.querySelector('#modeFollow');
    if (modeFollow) {
      modeFollow.onclick = async () => {
        await S.saveMemoryStrategy({ mode: '' }, chatId);
        VP.toast('模式已跟随角色');
        VP.rerender();
      };
    }
    view.querySelectorAll('[data-step]').forEach((btn) => {
      btn.onclick = () => {
        const step = Number(btn.dataset.step) || 5;
        const v = Math.min(200, Math.max(5, health.every + step));
        S.saveAutoMemConfig(chatId, { every: v, everyTouched: true });
        view.querySelector('#everyText').textContent = v + ' 条';
        VP.toast('触发条数：' + v);
      };
    });
    view.querySelectorAll('#idleSeg [data-idle]').forEach((btn) => {
      btn.onclick = async () => {
        const m = Number(btn.dataset.idle) || 0;
        await S.saveMemoryStrategy({ idleMinutes: m, idleMerge: m > 0 }, chatId);
        VP.toast(m ? `空闲 ${m} 分钟后统一整理` : '已关闭空闲合并（达标立即整理）');
        VP.rerender();
      };
    });
    view.querySelector('#swKeyword').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await S.saveMemoryStrategy({ keyword: on }, chatId);
      VP.toast(on ? '已开启：命中关键词立刻补记' : '已关闭：只在达标 / 空闲时整理');
    };
    view.querySelector('#swEnd').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await S.saveMemoryStrategy({ sessionEnd: on }, chatId);
      VP.toast(on ? '已开启：离开会话时补记本段' : '已关闭：离开会话不补记');
    };
    view.querySelector('#swLocal').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await S.saveMemoryStrategy({ localDigest: on }, chatId);
      VP.toast(on ? '已开启本地摘要：只存原文摘录，零调用' : '已关闭本地摘要：改为调模型整理');
      VP.rerender();
    };
    view.querySelectorAll('[data-kw]').forEach((el) => {
      el.onclick = async () => {
        const k = el.dataset.kw;
        await S.saveMemoryStrategy({ keywords: st.keywords.filter(x => x !== k) }, chatId);
        VP.toast('已移除关键词「' + k + '」');
        VP.rerender();
      };
    });
    view.querySelector('#kwAdd').onclick = () => {
      VP.alert({
        title: '新增关键事件关键词',
        html: `<div style="font-size:11.5px;color:var(--ink-3);line-height:1.6;margin-bottom:8px">对话里出现这些词时会被标记为关键事件（如：告白 / 约定 / 吵架）。</div>
          <input id="kwNewInput" class="inp" type="text" maxlength="12" placeholder="输入关键词">`,
        okText: '添加',
        onMount: (dlg) => {
          const i = dlg.querySelector('#kwNewInput');
          if (i) setTimeout(() => { try { i.focus(); } catch (e) { /* 忽略 */ } }, 60);
        },
        onOk: async () => {
          const el = document.getElementById('kwNewInput');
          const k = String((el && el.value) || '').trim();
          if (!k) { VP.toast('关键词不能为空', true); return false; }
          if (st.keywords.indexOf(k) >= 0) { VP.toast('这个关键词已经有了'); return false; }
          if (st.keywords.length >= S.MEMORY_KEYWORDS_MAX) { VP.toast('最多 ' + S.MEMORY_KEYWORDS_MAX + ' 个关键词', true); return false; }
          await S.saveMemoryStrategy({ keywords: st.keywords.concat([k]) }, chatId);
          VP.toast('已添加关键词');
          VP.rerender();
        }
      });
    };
    view.querySelectorAll('[data-undo]').forEach((btn) => {
      btn.onclick = () => {
        VP.confirmDanger('撤销这条回顾', '只删除这条自动写入的回顾，原始聊天消息不会受影响。确定撤销？', async () => {
          await S.deleteSummary(btn.dataset.role || chatId, btn.dataset.undo);
          VP.toast('已撤销该条回顾');
          VP.rerender();
        });
      };
    });
    view.querySelector('#btnFlushNow').onclick = async () => {
      VP.toast('正在整理本段对话…');
      const item = await S.flushMemoryNow(chatId);
      VP.toast(item ? '已写入一条回顾' : '没有可整理的新消息，或接口未返回内容', !item);
      VP.rerender();
    };
    view.querySelector('#btnInherit').onclick = async () => {
      await S.saveMemoryStrategy({ inherit: true }, chatId);
      S.saveAutoMemConfig(chatId, { everyTouched: false });
      VP.toast('已全部继承角色设置');
      VP.rerender();
    };
    return view;
  }
  VP.registerView('sessionMemory', renderSessionMemory);

  /* ============ 对话背景（线上聊天：全局默认 + 本会话覆盖） ============
     数据结构与线下邂逅 globalBackground / sessionBackground 完全一致：
     { type:'color'|'image', value, opacity }。
     全局存 localStorage(vp_chat_bg_global)，本会话存 chat_setting_{chatId}.background，
     不新增数据表、不动消息表。 */
  async function renderChatBackground(params) {
    const p = params || {};
    const chatId = p.chatId || '';
    const CB = VP.chatBg;
    const gbg = CB.globalBg() || { type: 'color', value: '', opacity: 100 };
    const sbg = chatId ? CB.get(chatId) : null;
    const sessOpacity = sbg ? sbg.opacity : gbg.opacity;

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">对话背景</div></div>
      <div class="body">
        <div class="ol-card">
          <div class="ol-h">全局对话背景</div>
          <div class="ol-seg" id="cbGType">
            <button type="button" class="${gbg.type === 'color' ? 'on' : ''}" data-bgt="color">纯色</button>
            <button type="button" class="${gbg.type === 'image' ? 'on' : ''}" data-bgt="image">上传图片</button>
          </div>
          <div class="ol-row">
            <span>当前背景</span>
            <span style="display:flex;align-items:center;gap:8px">
              <span class="ol-swab" id="cbGSwab"></span>
              <button class="ol-mini" id="cbGChange" type="button">更换背景</button>
            </span>
          </div>
          <div class="ol-row">
            <span>透明度</span>
            <span style="display:flex;align-items:center;gap:8px;flex:1;max-width:170px">
              <input type="range" id="cbGOpacity" min="0" max="100" value="${gbg.opacity}" style="flex:1">
              <span id="cbGOpacityVal" style="font-size:12px;color:var(--ink-3);width:34px;text-align:right">${gbg.opacity}%</span>
            </span>
          </div>
          <div class="ol-note">全局背景作用于所有未单独设置背景的线上会话。</div>
        </div>
        ${chatId ? `
        <div class="ol-card">
          <div class="ol-h">本会话背景</div>
          <div class="ol-seg" id="cbSType">
            <button type="button" class="${!sbg ? 'on' : ''}" data-sbt="inherit">跟随全局</button>
            <button type="button" class="${sbg && sbg.type === 'color' ? 'on' : ''}" data-sbt="color">纯色</button>
            <button type="button" class="${sbg && sbg.type === 'image' ? 'on' : ''}" data-sbt="image">上传图片</button>
          </div>
          <div class="ol-row">
            <span>当前背景</span>
            <span style="display:flex;align-items:center;gap:8px">
              <span class="ol-swab" id="cbSSwab"></span>
              <button class="ol-mini" id="cbSChange" type="button">更换背景</button>
            </span>
          </div>
          <div class="ol-row">
            <span>透明度</span>
            <span style="display:flex;align-items:center;gap:8px;flex:1;max-width:170px">
              <input type="range" id="cbSOpacity" min="0" max="100" value="${sessOpacity}" style="flex:1">
              <span id="cbSOpacityVal" style="font-size:12px;color:var(--ink-3);width:34px;text-align:right">${sessOpacity}%</span>
            </span>
          </div>
          <div class="ol-note">本会话背景优先级高于全局背景。</div>
        </div>` : ''}
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();

    const paintSwab = (el, bg) => {
      if (!el) return;
      const b = CB.normalize(bg);
      if (!b) { el.style.background = ''; }
      else if (b.type === 'image') { el.style.background = `url("${b.value}") center/cover no-repeat`; }
      else { el.style.background = b.value; }
    };

    /* ---------- 全局背景 ---------- */
    const gState = { type: gbg.type, value: gbg.value || '', opacity: gbg.opacity };
    const gSwab = view.querySelector('#cbGSwab');
    const saveGlobal = () => {
      CB.saveGlobal({ type: gState.type, value: gState.value, opacity: gState.opacity });
      paintSwab(gSwab, gState);
    };
    paintSwab(gSwab, gState);

    view.querySelectorAll('#cbGType button').forEach(btn => {
      btn.onclick = () => {
        gState.type = btn.dataset.bgt;
        view.querySelectorAll('#cbGType button').forEach(b => b.classList.toggle('on', b === btn));
        if (gState.type === 'color' && !gState.value) gState.value = CB.DEFAULT_COLOR;
        saveGlobal();
        if (gState.type === 'image' && !gState.value) {
          CB.pickImage(v => { gState.value = v; saveGlobal(); });
        }
      };
    });
    view.querySelector('#cbGChange').onclick = () => {
      if (gState.type === 'image') CB.pickImage(v => { gState.value = v; saveGlobal(); });
      else CB.pickColor(gState.value, v => { gState.value = v; saveGlobal(); });
    };
    const gOp = view.querySelector('#cbGOpacity');
    const gOpVal = view.querySelector('#cbGOpacityVal');
    gOp.oninput = () => {
      gState.opacity = Number(gOp.value);
      gOpVal.textContent = gOp.value + '%';
    };
    gOp.onchange = () => saveGlobal();

    /* ---------- 本会话背景 ---------- */
    if (chatId) {
      let sState = sbg ? { type: sbg.type, value: sbg.value, opacity: sbg.opacity } : null;
      const sSwab = view.querySelector('#cbSSwab');
      const sChange = view.querySelector('#cbSChange');
      const sOp = view.querySelector('#cbSOpacity');
      const sOpVal = view.querySelector('#cbSOpacityVal');

      const paintSess = () => paintSwab(sSwab, sState || gState);
      const saveSess = () => {
        CB.save(chatId, sState);
        paintSess();
      };
      paintSess();

      view.querySelectorAll('#cbSType button').forEach(btn => {
        btn.onclick = () => {
          const t = btn.dataset.sbt;
          view.querySelectorAll('#cbSType button').forEach(b => b.classList.toggle('on', b === btn));
          if (t === 'inherit') {
            sState = null;
          } else {
            const keep = sState && sState.type === t ? sState.value : (t === 'color' ? CB.DEFAULT_COLOR : '');
            sState = { type: t, value: keep, opacity: (sState && sState.opacity) || 100 };
          }
          sOp.disabled = !sState;
          sChange.disabled = !sState;
          saveSess();
          VP.toast(t === 'inherit' ? '已恢复跟随全局' : '本会话背景已保存');
          if (sState && sState.type === 'image' && !sState.value) {
            CB.pickImage(v => { sState.value = v; saveSess(); });
          }
        };
      });
      sChange.onclick = () => {
        if (!sState) return;
        if (sState.type === 'image') CB.pickImage(v => { sState.value = v; saveSess(); });
        else CB.pickColor(sState.value, v => { sState.value = v; saveSess(); });
      };
      sOp.oninput = () => {
        if (!sState) return;
        sState.opacity = Number(sOp.value);
        sOpVal.textContent = sOp.value + '%';
      };
      sOp.onchange = () => { if (sState) saveSess(); };
      sOp.disabled = !sState;
      sChange.disabled = !sState;
    }

    return view;
  }
  VP.registerView('chatBackground', renderChatBackground);

  /* ============ 单会话消息通知 ============ */
  async function renderChatNotify(params) {
    const p = params || {};
    const chatId = p.chatId || '';
    const kind = p.kind === 'group' ? 'group' : 'single';
    const key = (kind === 'group' ? 'g:' : 's:') + chatId;
    const on = !VP.sessionMuted(key);

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">消息免打扰</div></div>
      <div class="body">
        <div class="list">
          <div class="row"><div class="grow"><div class="t">接收该会话消息提醒</div><div class="s">关闭后此会话不再显示未读红点，消息仍会正常收取</div></div><button class="switch ${on ? 'on' : ''}" id="swChatNotify"></button></div>
        </div>
        <div class="note">该开关只作用于当前会话，不影响其他会话。</div>
      </div>`;

    view.querySelector('#swChatNotify').onclick = (e) => {
      const next = e.target.classList.toggle('on');
      VP.setSessionMuted(key, !next);
      VP.toast(next ? '已开启该会话提醒' : '已关闭该会话提醒');
    };
    return view;
  }
  VP.registerView('chatNotify', renderChatNotify);
  /* ============ AI 主动消息（全局，三级页面） ============ */
  async function renderAiProactive() {
    const g = VP.getGlobalProactive();
    let ex = [];
    try { ex = await VP.listProactiveExceptions(); } catch (e) { ex = []; }

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">AI 主动消息</div></div>
      <div class="body">
        <div class="list">
          <div class="row">
            <div class="grow"><div class="t">全局总开关</div><div class="s">关闭后所有跟随全局的会话都不再主动发起</div></div>
            <button class="switch ${g.enabled ? 'on' : ''}" id="swGlobalProactive"></button>
          </div>
          <div class="row">
            <div class="grow"><div class="t">默认触发间隔</div><div class="s">最后一条消息距今超过该时长才触发</div></div>
            <select id="selGInterval" style="border:0;background:transparent;font-size:13.5px;color:var(--ink-2,#6b7280)">
              <option value="30" ${g.intervalMin === 30 ? 'selected' : ''}>30 分钟</option>
              <option value="60" ${g.intervalMin === 60 ? 'selected' : ''}>60 分钟</option>
              <option value="120" ${g.intervalMin === 120 ? 'selected' : ''}>120 分钟</option>
            </select>
          </div>
          <div class="row">
            <div class="grow"><div class="t">默认每日上限</div><div class="s">按自然日重置</div></div>
            <select id="selGLimit" style="border:0;background:transparent;font-size:13.5px;color:var(--ink-2,#6b7280)">
              <option value="3" ${g.dailyLimit === 3 ? 'selected' : ''}>3 条</option>
              <option value="5" ${g.dailyLimit === 5 ? 'selected' : ''}>5 条</option>
              <option value="10" ${g.dailyLimit === 10 ? 'selected' : ''}>10 条</option>
            </select>
          </div>
          <div class="row">
            <div class="grow"><div class="t">默认免打扰时段</div><div class="s">该时段内不触发（会话级不单独设置）</div></div>
            <span style="color:#8a9099;font-size:13.5px">22:00 - 08:00</span>
          </div>
          <div class="row">
            <div class="grow"><div class="t">新会话默认状态</div><div class="s">新建会话自动绑定全局</div></div>
            <span style="color:#8a9099;font-size:13.5px">跟随全局</span>
          </div>
        </div>
        ${ex.length ? `
        <div class="sec-head">例外会话</div>
        <div class="list">
          ${ex.map(e => `
          <div class="row ex-row" data-ex="${VP.esc(e.chatId)}" data-kind="${e.kind}">
            <div class="grow"><div class="t">${VP.esc(e.name)}</div><div class="s">${e.intervalMin} 分钟 · 每日 ${e.dailyLimit} 条</div></div>
            <span style="color:var(--ui-primary);font-size:12px;margin-right:6px">自定义</span>
            <span style="color:#c3c9cf">›</span>
          </div>`).join('')}
        </div>
        <div class="note">以上会话已单独配置，不受全局改动影响</div>` : ''}
        <div class="note">全局设置只影响处于「跟随全局」的会话，不会修改任何已自定义的会话。</div>
      </div>`;

    view.querySelector('#swGlobalProactive').onclick = (e) => {
      const on = e.target.classList.toggle('on');
      VP.saveGlobalProactive({ enabled: on });
      VP.toast(on ? '全局主动消息已开启' : '全局主动消息已关闭');
    };
    view.querySelector('#selGInterval').onchange = (e) => {
      VP.saveGlobalProactive({ intervalMin: Number(e.target.value) });
      VP.toast('默认触发间隔已更新');
    };
    view.querySelector('#selGLimit').onchange = (e) => {
      VP.saveGlobalProactive({ dailyLimit: Number(e.target.value) });
      VP.toast('默认每日上限已更新');
    };
    view.querySelectorAll('.ex-row').forEach(row => {
      row.onclick = () => VP.go('chatSetting', { chatId: row.getAttribute('data-ex'), kind: row.getAttribute('data-kind') });
    });
    return view;
  }
  VP.registerView('settingsAiProactive', renderAiProactive);
})();
