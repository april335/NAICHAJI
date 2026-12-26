/* ===== appregistry.js · 应用清单唯一来源 =====
   桌面图标（views/desktop.js）、个性化改名（views/personalize.js）、
   应用级美化（js/appbeauty.js）三处都从这里取，新增 App 只改这一份，
   避免之前「三处各写一份」导致的默认顺序 / 改名列表漂移。
   字段：
     k   = 应用 key（与桌面 iconOrder、视图 id 前缀对齐）
     n   = 中文名（桌面默认名称、个性化默认名称、美化列表标题）
     d   = 一句描述（美化列表副标题）
     svg = 24×24 简笔画图标路径（描边由桌面 .app-icon 统一给，不加 fill） */
VP.appRegistry = (() => {
  const APPS = [
    { k: 'chats', n: '对话通讯', d: '单聊 · 群聊 · 朋友圈', svg: '<path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H10l-4 3.5v-3.5h-.5a1 1 0 0 1-1-1z" stroke-linejoin="round"/><path d="M8.5 9.5h7M8.5 12.5h4.5"/>' },
    { k: 'chatsAlt', n: '通讯分身', d: '另一个号 · 独立会话与朋友圈', svg: '<path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H10l-4 3.5v-3.5h-.5a1 1 0 0 1-1-1z" stroke-linejoin="round"/><path d="M8.5 9.5h7M8.5 12.5h4.5"/><circle cx="18.8" cy="5.2" r="2.6" stroke-width="1.2"/>' },
    { k: 'forum', n: '论坛', d: '帖子 · 评论 · 分区', svg: '<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 8h8M8 11.5h8M8 15h5" stroke-linecap="round"/>' },
    { k: 'love', n: '恋恋', d: '陪伴 · 养成 · 关系', svg: '<path d="M12 20s-7.5-4.7-7.5-9.3A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7.5 3.1C19.5 15.3 12 20 12 20z" stroke-linejoin="round"/>' },
    { k: 'offline', n: '线下邂逅', d: '初识 · 舞台 · 剧情', svg: '<path d="M12 21s6.4-5.6 6.4-10.2A6.4 6.4 0 0 0 5.6 10.8C5.6 15.4 12 21 12 21z" stroke-linejoin="round"/><circle cx="12" cy="10.4" r="2.2"/>' },
    { k: 'worldtree', n: '世界书', d: '设定 · 规则 · 条目', svg: '<circle cx="12" cy="5" r="2.2"/><path d="M12 7.2v3.3M12 10.5l-3.6 3.4M12 10.5l3.6 3.4M8.4 13.9l-1 4.6M15.6 13.9l1 4.6"/>' },
    { k: 'relationnet', n: '角色关系网', d: '关系 · 档案 · 时间线', svg: '<circle cx="6" cy="7" r="2.4"/><circle cx="18" cy="7" r="2.4"/><circle cx="12" cy="17.5" r="2.4"/><path d="M7.6 8.6 11 15.6M16.4 8.6 13 15.6M8 7h8" stroke-linecap="round"/>' },
    { k: 'api', n: 'API 配置', d: '接口 · 模型 · 方案', svg: '<path d="M9 4v4M15 4v4M7 8h10v3.5a5 5 0 0 1-5 5 5 5 0 0 1-5-5z" stroke-linejoin="round"/><path d="M12 16.5v3.5"/>' },
    { k: 'logs', n: 'API 日志', d: '请求 · 耗时 · 报错', svg: '<path d="M6.5 3.5h8l4 4v13h-12z" stroke-linejoin="round"/><path d="M14.5 3.5v4h4M9.5 12h5M9.5 15.5h5M9.5 8.5h2"/>' },
    { k: 'album', n: '相册', d: '图片 · 分类 · 预览', svg: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.7"/><path d="M4.5 16.5l4.5-4 3.5 3 3-2 4 3.5"/>' },
    { k: 'peek', n: '查手机', d: '偷看 · 动手 · 被抓', svg: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.6"/><path d="M10.4 5.2h3.2" stroke-linecap="round"/><circle cx="12" cy="17.6" r="1.1"/>' },
    { k: 'memory', n: '记忆档案', d: '记忆 · 分区 · 总结', svg: '<path d="M12 5.5c-1.6-1.5-4-2-6.5-1.4v13.4c2.5-.6 4.9-.1 6.5 1.4 1.6-1.5 4-2 6.5-1.4V4.1c-2.5-.6-4.9-.1-6.5 1.4z"/><path d="M12 5.5v13"/>' },
    { k: 'beauty', n: '美化', d: '主题 · 开屏 · 应用美化', svg: '<path d="M12 3.6c4.7 0 8.4 3.4 8.4 7.6 0 2.6-2 3.9-3.9 3.9h-1.7c-1 0-1.8.8-1.8 1.8 0 .5.2.9.4 1.3.2.3.3.7.3 1 0 .9-.8 1.4-1.8 1.4-4.7 0-8.4-3.4-8.4-8.4S7.3 3.6 12 3.6z" stroke-linejoin="round"/><circle cx="9.1" cy="8.6" r=".95"/><circle cx="14.9" cy="8.6" r=".95"/><circle cx="8.2" cy="12.9" r=".95"/>' },
    { k: 'settings', n: '设置', d: '账号 · 备份 · 语言', svg: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4L18 18M18 6l-1.6 1.6M7.6 16.4L6 18"/>' }
  ];
  const MAP = {};
  APPS.forEach(a => { MAP[a.k] = a; });
  const KEYS = APPS.map(a => a.k);

  /* 视图 id → 应用 id：一个应用往往由多个视图组成（如「对话通讯」有会话列表 / 聊天 / 群聊…），
     应用级美化要覆盖整个应用，所以先做这层归属映射。未列出的视图不进应用美化作用域。 */
  const VIEW_APP = {
    chats: 'chats', chat: 'chats', chatSetting: 'chats', chatNotify: 'chats', chatBackground: 'chats',
    chatsettings: 'chats', chatsettingsNotify: 'chats', chatsettingsAi: 'chats', stickerManage: 'chats',
    friendRequests: 'chats',
    contacts: 'chats', moments: 'chats', mine: 'chats', groupChat: 'chats', groupList: 'chats',
    wallet: 'chats', walletLogs: 'chats', profile: 'chats', maskList: 'chats', maskEdit: 'chats',
    roleEdit: 'chats', replyLen: 'chats',
    love: 'love', loveChat: 'love', loveBind: 'love', loveCoin: 'love', loveGift: 'love',
    loveMe: 'love', loveMemory: 'love', loveStatus: 'love',
    offline: 'offline', offlineChat: 'offline', offlineGuide: 'offline', offlineHome: 'offline',
    offlineProspectForm: 'offline', offlineSettings: 'offline', offlineStage: 'offline',
    offlineStageSettings: 'offline',
    forum: 'forum', forumPost: 'forum',
    worldtree: 'worldtree', worldbook: 'worldtree', worldtreePreview: 'worldtree',
    relationnet: 'relationnet', relationProfile: 'relationnet',
    relationDetect: 'relationnet', relationPickRole: 'relationnet',
    api: 'api', apiEdit: 'api', logs: 'logs', logDetail: 'logs',
    album: 'album', memory: 'memory', memoryChar: 'memory',
    memoryUsage: 'memory', memoryRecords: 'memory', sessionMemory: 'memory',
    /* 查手机：故意不登记到 VIEW_APP —— 它是「别人的手机」，界面固定默认皮肤，
       不参与全局主题 / 应用级美化，避免用户换肤或切暗色时 TA 的手机跟着变 */
    /* 美化应用自身：美化首页 / 主题美化 / 开屏 / 应用美化列表与详情 / 个性化 / CSS / 时钟样式 / 字体 */
    beauty: 'beauty', beautyTheme: 'beauty', beautySplash: 'beauty', beautyApps: 'beauty',
    beautyApp: 'beauty', beautyAppCss: 'beauty', personalize: 'beauty', css: 'beauty',
    clockStyle: 'beauty', customFont: 'beauty',
    settings: 'settings', backup: 'settings', settingsAiProactive: 'settings',
    voiceSettings: 'settings', voiceModels: 'settings', voiceVoice: 'settings',
    voicePermStatus: 'settings', callLogs: 'settings',
    call: 'chats'
  };

  /* 启动自检：已注册视图必须能在 VIEW_APP 找到归属（查手机有意豁免），
     映射里也不能残留未注册的死键；只在控制台 warn，不阻断启动。 */
  function validate(views) {
    const registered = Object.keys(views || (VP._views || {}));
    if (!registered.length) return { unmapped: [], dead: [] };
    const exempt = /^(desktop|lock|peek|peekApp|peekChat|peekSetting)$/;
    const unmapped = registered.filter(v => !VIEW_APP[v] && !exempt.test(v));
    const dead = Object.keys(VIEW_APP).filter(v => registered.indexOf(v) < 0);
    if (unmapped.length) console.warn('[VP.appRegistry] 视图未映射到应用，应用级美化不会生效：', unmapped.join(', '));
    if (dead.length) console.warn('[VP.appRegistry] VIEW_APP 存在未注册的死键：', dead.join(', '));
    return { unmapped, dead };
  }

  const nameOf = (k) => (MAP[k] && MAP[k].n) || String(k || '');
  const descOf = (k) => (MAP[k] && MAP[k].d) || '';
  const get = (k) => MAP[k] || null;
  const appOf = (viewId) => VIEW_APP[String(viewId || '')] || '';

  return { APPS, MAP, KEYS, get, nameOf, descOf, appOf, validate };
})();
