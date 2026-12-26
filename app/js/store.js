/* ===== store.js · 数据层：角色 / 记忆 / 世界书 / 好友 / API方案 / 相册 / 设置 / 皮肤 ===== */
VP.store = (() => {

  /* ================= 全局设置 ================= */
  /* 美化 App 配置（beauty.js 唯一真相）：预设主题 / 自定义 CSS / 开屏动画 */
  const BEAUTY_PRESETS = ['default', 'editorial', 'pixel', 'brutal', 'night'];
  /* 开屏动画的可配置项（唯一白名单来源，js/beauty.js 与视图都从这里取，避免两处各写一份跑偏） */
  const SPLASH_TYPES = ['fade', 'zoom', 'up', 'down', 'blur', 'spin'];
  const SPLASH_BG_TYPES = ['theme', 'color', 'gradient', 'image'];
  /* app = 绵绵机应用图标（默认）/ icon = 内置线条图标 / emoji = 表情 / image = 自定义图片 */
  const SPLASH_LOGO_TYPES = ['app', 'icon', 'emoji', 'image'];
  const SPLASH_LIMITS = {
    duration: [100, 3000, 100],       // 入场动画时长 ms（步长 100，默认 300 = 0.3 秒）
    hold: [0, 3000, 100],             // 动画结束后停留 ms
    logoSize: [56, 120, 2]           // 图标边长 px
  };

  const BEAUTY_DEFAULT = {
    preset: 'default',
    customCss: { enabled: false, code: '' },
    splash: {
      v: 3,                          // schema 版本：v3 = 入场默认 0.3 秒（停留补到合计 3 秒）
      enabled: true,
      type: 'zoom',                  // 入场动画
      duration: 300,                 // 入场时长 ms（0.3 秒，可改）
      hold: 2700,                    // 停留时长 ms（300 + 2700 = 合计 3 秒）
      showText: true,                // 是否显示标题
      title: '绵绵机',                // 标题（最长 12 字）
      logoType: 'app',               // app 绵绵机图标 / icon 线条图标 / emoji 表情 / image 自定义图片
      logoText: '🐱',                // logoType=emoji 时显示
      logoImage: '',                 // logoType=image 时的 dataURL
      logoSize: 96,                  // 图标边长 px
      bgType: 'theme',               // theme 跟随主题 / color 纯色 / gradient 渐变 / image 图片
      bgColor: '#11161c',            // bgType=color
      bgGradient: 'dusk',            // bgType=gradient 的预设 key
      bgImage: ''                    // bgType=image 的 dataURL
    }
  };

  const clampNum = (v, lim, dflt) => {
    const min = lim[0], max = lim[1], step = lim[2] || 1;
    let n = Number(v);
    if (!isFinite(n)) n = dflt;
    return Math.max(min, Math.min(max, Math.round(n / step) * step));
  };
  /* 按「字符」而不是 UTF-16 单元截断：表情（如 🌙）不会被切成半个代理对 */
  const clipText = (v, max, dflt) => {
    const t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    return Array.from(t).slice(0, max).join('') || (dflt || '');
  };
  const isImageData = (v) => /^data:image\//i.test(String(v || ''));
  /* 多行文本截断：保留换行（用户写的总结指令是提示词，不能被压成一行） */
  const clipMultiline = (v, max) =>
    Array.from(String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim()).slice(0, max).join('');
  function normalizeSplash(sp, d) {
    const o = { ...d, ...(sp || {}) };
    delete o.subtitle;                 // 副标题已下线（开屏只留一个标题），旧数据里的这个字段直接丢弃
    o.enabled = !!o.enabled;
    if (SPLASH_TYPES.indexOf(o.type) < 0) o.type = d.type;
    o.duration = clampNum(o.duration, SPLASH_LIMITS.duration, d.duration);
    o.hold = clampNum(o.hold, SPLASH_LIMITS.hold, d.hold);
    o.showText = o.showText !== false;
    o.title = clipText(o.title, 12, d.title);
    if (SPLASH_LOGO_TYPES.indexOf(o.logoType) < 0) o.logoType = d.logoType;
    o.logoText = clipText(o.logoText, 4, d.logoText);
    o.logoImage = isImageData(o.logoImage) ? String(o.logoImage) : '';
    o.logoSize = clampNum(o.logoSize, SPLASH_LIMITS.logoSize, d.logoSize);
    if (SPLASH_BG_TYPES.indexOf(o.bgType) < 0) o.bgType = d.bgType;
    o.bgColor = /^#[0-9a-f]{6}$/i.test(String(o.bgColor || '')) ? String(o.bgColor).toLowerCase() : d.bgColor;
    o.bgGradient = /^[a-z0-9_-]{2,24}$/.test(String(o.bgGradient || '')) ? String(o.bgGradient) : d.bgGradient;
    o.bgImage = isImageData(o.bgImage) ? String(o.bgImage) : '';
    /* v1 → v2：默认图标由「线条图标」换成「绵绵机应用图标」，默认停留 600 → 1800ms（合计约 3 秒）。
       v2 → v3：入场默认 1200 → 300ms（0.3 秒），停留 1800 → 2700ms，合计仍是 3 秒。
       只升级「还停在旧默认」的配置，用户自己换过图标 / 改过时长的一律不动。 */
    if (Number(o.v) !== 2) {
      if (o.logoType === 'icon' && !o.logoImage) o.logoType = d.logoType;
      if (o.logoSize === 78) o.logoSize = d.logoSize;
      if (o.hold === 600) o.hold = d.hold;
      o.v = 2;
    }
    if (Number(o.v) !== 3) {
      if (o.duration === 1200) o.duration = d.duration;
      if (o.hold === 1800) o.hold = d.hold;
      o.v = 3;
    }
    /* 注意：logoType/bgType 选中 image 但还没选图时【保留】用户的选择（不清回 icon/theme），
       否则页面会立刻把图片区块收起来、用户没法继续选图；
       真正渲染时由 beauty.playSplash 兜底（没图就画绵绵机图标 / 回落到主题底色）。 */
    return o;
  }

  function normalizeBeauty(bc, legacyPreset) {
    const d = BEAUTY_DEFAULT;
    const o = { ...d, ...(bc || {}) };
    o.customCss = { ...d.customCss, ...((bc && bc.customCss) || {}) };
    /* 老版本没有 splash 或只有 enabled/type/duration：缺的字段用默认值补齐，已有值保留 */
    o.splash = normalizeSplash((bc && bc.splash) || null, d.splash);
    /* 老版本只有 settings.beautify，没有 beautyConfig：迁移成 preset，不丢用户已选主题 */
    if (!bc && legacyPreset) o.preset = legacyPreset;
    if (BEAUTY_PRESETS.indexOf(o.preset) < 0) o.preset = d.preset;
    o.customCss.enabled = !!o.customCss.enabled;
    o.customCss.code = String(o.customCss.code || '');
    return o;
  }

  /* 桌面默认顺序：'clock' 是时钟小组件（占整行），其余顺序与应用清单 VP.appRegistry 一致（key 即应用路由）。
     桌面渲染完全按 desktopConfig.iconOrder 遍历，不再写死顺序；新增 App 时由 desktop.js
     在渲染前把缺失的 key 追加到末尾，删除 App 时把无效 key 剔除。 */
  const DEFAULT_ICON_ORDER = ['clock'].concat(VP.appRegistry.KEYS.filter(k => k !== 'clock'));
  /* 桌面默认壁纸：跟随时不写 inline background，交给 CSS 变量 --desk-bg 绘制，
     切美化预设 / 夜间模式自动同步。这段老默认渐变仍保留，渲染层识别到它等同「未自定义」。 */
  const DEFAULT_DESKTOP_WALL = 'radial-gradient(130% 80% at 82% -14%, #dbe7f3 0%, transparent 56%), radial-gradient(120% 90% at 6% 112%, #d9efe4 0%, transparent 52%), linear-gradient(178deg,#f7f9fb 0%,#eef2f6 55%,#e8edf2 100%)';
  const cleanIconOrder = (list) => {
    const out = [];
    (Array.isArray(list) ? list : []).forEach((k) => {
      const id = String(k == null ? '' : k).trim();
      if (id && out.indexOf(id) < 0) out.push(id);
    });
    return out;
  };

  /* ================= 桌面时钟小组件配置 ================= */
  /* 唯一白名单来源：js/clock.js 与设置页都从这里取，禁止另写一份。
     字段与用户给定 schema 完全一致，不额外加字段：
       widgetEnable 总开关 / widgetSize 形态 / showSecond 秒 / fontFamily 字体
       fontWeight 字重 / textAlign 对齐 / timeGap 两行间距 / customBg 独立背景
       bgColor 背景色 / textColor 文字色 / borderRadius 圆角 / shadowEnable 阴影
     约定：customBg=false 时 bgColor 一律清成 ''（= 跟随全局美化变量）；
           textColor='' 表示跟随全局主题，非空即「独立文字色」开启。 */
  const CLOCK_SIZES = ['small', 'medium', 'large', 'square', 'wide', 'tall'];
  const CLOCK_FONTS = ['system', 'rounded', 'serif', 'mono'];
  const CLOCK_WEIGHTS = ['normal', 'bold'];
  const CLOCK_ALIGNS = ['left', 'center', 'right'];
  const CLOCK_LIMITS = {
    timeGap: [0, 40, 1],              // 时间与日期两行间距 px
    borderRadius: [0, 28, 1]          // 卡片圆角 px
  };
  const CLOCK_DEFAULT = {
    widgetEnable: true,
    widgetSize: 'medium',
    showSecond: false,
    fontFamily: 'system',
    fontWeight: 'normal',
    textAlign: 'center',
    timeGap: 8,
    customBg: false,
    bgColor: '',
    textColor: '',
    borderRadius: 12,
    shadowEnable: false
  };
  const clockHex = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : '');
  function normalizeClock(c, d) {
    d = d || CLOCK_DEFAULT;
    const o = { ...d, ...(c || {}) };
    o.widgetEnable = o.widgetEnable !== false;
    o.showSecond = !!o.showSecond;
    if (CLOCK_SIZES.indexOf(o.widgetSize) < 0) o.widgetSize = d.widgetSize;
    if (CLOCK_FONTS.indexOf(o.fontFamily) < 0) o.fontFamily = d.fontFamily;
    if (CLOCK_WEIGHTS.indexOf(o.fontWeight) < 0) o.fontWeight = d.fontWeight;
    if (CLOCK_ALIGNS.indexOf(o.textAlign) < 0) o.textAlign = d.textAlign;
    o.timeGap = clampNum(o.timeGap, CLOCK_LIMITS.timeGap, d.timeGap);
    o.borderRadius = clampNum(o.borderRadius, CLOCK_LIMITS.borderRadius, d.borderRadius);
    o.customBg = !!o.customBg;
    o.shadowEnable = !!o.shadowEnable;
    /* 独立背景关掉就把色值清空，避免「开关已关、下次又被旧色值带回来」 */
    o.bgColor = o.customBg ? (clockHex(o.bgColor) || '#ffffff') : '';
    o.textColor = clockHex(o.textColor);
    return o;
  }
  async function saveClock(patch) {
    const s = await getSettings();
    const next = normalizeClock({ ...(s.clockConfig || {}), ...(patch || {}) }, CLOCK_DEFAULT);
    await saveSettings({ clockConfig: next });
    return next;
  }

  /* ================= 记忆总结模式（全局默认 / 单角色覆盖） =================
     auto = 系统自动总结（新用户默认，按条数阈值自动生成并直接生效）；
     user = 用户主导（用自定义总结指令生成，同样直接生效）；
     off  = 关闭自动总结（不删除已有记忆，只停止新增自动纪要）。 */
  const MEMORY_MODES = ['auto', 'user', 'off'];
  const MEMORY_MODE_LABEL = { auto: '系统自动', user: '用户主导', off: '关闭总结' };
  /* 非法值回落到 dflt：dflt 传 'auto' = 全局默认；传 '' = 「未设置」（单角色继承全局） */
  function normalizeMemoryMode(v, dflt) {
    const k = String(v == null ? '' : v).trim();
    if (MEMORY_MODES.indexOf(k) >= 0) return k;
    return dflt === '' ? '' : 'auto';
  }

  /* ================= 调用策略（省调用） =================
     目标：把「每 N 条总结一次」压到「聊完只调 1 次」甚至 0 次：
       idleMerge  空闲合并：达到条数只标记待整理，空闲 N 分钟后统一整理一次
       keyword    关键事件：命中关键词（告白 / 约定 / 吵架…）立刻补记一次，日常闲聊不调用
       sessionEnd 会话结束：离开会话 / 退到后台时补一条
       localDigest 本地摘要：只存「时间 + 谁说了什么」的原文摘录，零调用
     全局存 settings.memoryStrategy；单会话覆盖存 chat_setting_{chatId}.memStrategy
     （enabled !== true 或缺省 = 跟随角色 / 全局）。
     preset 只是三档快捷组合（最省 / 平衡 / 最全），应用后仍可逐项微调。 */
  const MEMORY_PRESETS = ['saver', 'balanced', 'full'];
  const MEMORY_PRESET_LABEL = { saver: '最省', balanced: '平衡', full: '最全' };
  const MEMORY_PRESET_SUB = {
    saver: '≈0 次 / 100 条 · 只存原文摘录',
    balanced: '≈1 次 / 100 条 · 聊完统一整理',
    full: '≈10 次 / 100 条 · 每 10 条即时总结'
  };
  const MEMORY_PRESET_PATCH = {
    saver: { preset: 'saver', every: 100, idleMerge: true, idleMinutes: 5, keyword: false, sessionEnd: true, localDigest: true },
    balanced: { preset: 'balanced', every: 30, idleMerge: true, idleMinutes: 3, keyword: true, sessionEnd: true, localDigest: false },
    full: { preset: 'full', every: 10, idleMerge: false, idleMinutes: 0, keyword: true, sessionEnd: true, localDigest: false }
  };
  const MEMORY_IDLE_OPTIONS = [1, 3, 5, 0];       // 空闲合并：1 / 3 / 5 分钟，0 = 关
  const MEMORY_KEYWORD_COOLDOWN = 10 * 60 * 1000; // 关键事件两次触发的最小间隔（避免连发）
  const MEMORY_RETRY_STEPS = [30 * 1000, 5 * 60 * 1000, 30 * 60 * 1000]; // 失败退避：30 秒 / 5 分 / 30 分
  const MEMORY_KEYWORDS_MAX = 12;
  const MEMORY_STRATEGY_DEFAULT = {
    preset: 'balanced',
    every: 30,
    idleMerge: true,
    idleMinutes: 3,
    keyword: true,
    keywords: ['告白', '约定', '吵架', '分手', '喜欢', '生日', '见面'],
    sessionEnd: true,
    localDigest: false,
    summarySchemeId: ''      // 副 API：空 = 复用主 API
  };
  function normalizeKeywordList(list, dflt) {
    const out = [];
    (Array.isArray(list) ? list : []).forEach((x) => {
      const k = Array.from(String(x == null ? '' : x).replace(/\s+/g, '')).slice(0, 8).join('');
      if (k && out.indexOf(k) < 0 && out.length < MEMORY_KEYWORDS_MAX) out.push(k);
    });
    return out.length ? out : (dflt || []).slice();
  }
  function normalizeMemoryStrategy(raw, base) {
    const d = Object.assign({}, MEMORY_STRATEGY_DEFAULT, base || {});
    const o = Object.assign({}, d, raw || {});
    if (MEMORY_PRESETS.indexOf(o.preset) < 0) o.preset = d.preset;
    o.every = Math.min(200, Math.max(5, Math.round(Number(o.every) || d.every)));
    o.idleMerge = o.idleMerge !== false;
    const im = Number(o.idleMinutes);
    o.idleMinutes = MEMORY_IDLE_OPTIONS.indexOf(im) >= 0 ? im : d.idleMinutes;
    o.keyword = o.keyword !== false;
    /* 显式传空数组 = 用户删光了关键词（保留空，不硬塞回默认）；没传才用默认 */
    o.keywords = Array.isArray(o.keywords) ? normalizeKeywordList(o.keywords, []) : (d.keywords || []).slice();
    o.sessionEnd = o.sessionEnd !== false;
    o.localDigest = !!o.localDigest;
    o.summarySchemeId = String(o.summarySchemeId || '');
    return o;
  }

  const DEFAULT_SETTINGS = {
    id: 'globalSetting',
    theme: 'light',                   // 'light' | 'dark'
    beautify: 'default',              // 旧字段：与 beautyConfig.preset 同步，供旧代码/备份读取
    beautyConfig: { ...BEAUTY_DEFAULT },
    momentTimerInterval: 60,          // 分钟
    momentGlobalTimerEnable: false,
    tokenBudget: 6000,
    memoryMode: 'auto',               // 记忆总结模式（全局默认，单角色可覆盖）
    memoryInstruction: '',            // 用户主导模式的自定义总结指令（追加在系统模板之后）
    memoryStrategy: { ...MEMORY_STRATEGY_DEFAULT, keywords: MEMORY_STRATEGY_DEFAULT.keywords.slice() }, // 调用策略（省调用：空闲合并 / 关键事件 / 本地摘要 / 副 API）
    momentsCover: '',                  // 朋友圈封面图 dataURL（空则使用默认渐变）
    backupVersion: VP.db.backupVersion,
    desktopConfig: {
      /* type='theme'：跟随美化主题配色（默认）；'gradient' 自定义渐变；'image' 自定义图片 */
      wallpaper: { type: 'theme', value: '' },
      cols: 4,
      iconOrder: DEFAULT_ICON_ORDER.slice(),   // 桌面图标顺序（数组顺序 = 渲染顺序）
      icons: {}                        // { chats:{label:'对话通讯',emoji:''}, ... }
    },
    clockConfig: { ...CLOCK_DEFAULT },  // 桌面时钟小组件（独立存储，与 desktopConfig 解耦）
    relationProfile: {},               // 人物档案：{ [nodeId]: {identity,origin,stance,secret,appearance,timeline:[]} }
    /* 语音与权限（R2/R3/R7 定稿，默认保守）：设备授权与角色能力分离，主动来电默认关，音频默认不进备份 */
    voicePerm: {
      mic: 'ask',                      // 'ask' | 'on' | 'off'（真实设备状态由浏览器决定，不持久化 granted/denied）
      camera: 'off',                   // 'off' | 'on'
      speaker: true,                   // 扬声器 · 自动播报角色语音
      autoAnswer: false,               // 角色主动来电（默认关，二期启用）
      toneTag: true,                   // 显示语气标签
      videoNoUpload: true,             // 视频画面仅本地预览，默认不上传
      voiceInBackup: false             // 音频二进制默认剥离，导出时可选
    },
    /* 语音模型主备（零 Key 默认档；S2S 端到端为二期能力，首期固定 off） */
    voiceModels: {
      asr: ['browser/speech-recognition', 'siliconflow/SenseVoiceSmall', 'groq/whisper-large-v3-turbo'],
      tts: ['browser/speech-synthesis', 'aliyun/qwen3-tts-flash', 'minimax/speech-2.6-hd'],
      s2s: 'off',
      privacyConfirmed: false
    },
    updatedAt: VP.now()
  };

  async function getSettings() {
    let s = await VP.db.get('appSettings', 'globalSetting');
    if (!s) { s = { ...DEFAULT_SETTINGS }; await VP.db.put('appSettings', s); }
    // 兼容字段补全
    s.desktopConfig = { ...DEFAULT_SETTINGS.desktopConfig, ...(s.desktopConfig || {}) };
    /* iconOrder 老数据没有：补默认顺序；有但脏（重复/非字符串）就顺手清洗，避免渲染层重复图标 */
    const cleaned = cleanIconOrder(s.desktopConfig.iconOrder);
    s.desktopConfig.iconOrder = cleaned.length ? cleaned : DEFAULT_ICON_ORDER.slice();
    s.desktopConfig.icons = { ...(s.desktopConfig.icons || {}) };
    s.beautyConfig = normalizeBeauty(s.beautyConfig, s.beautify);
    s.beautify = s.beautyConfig.preset;
    s.clockConfig = normalizeClock(s.clockConfig, CLOCK_DEFAULT);
    s.memoryMode = normalizeMemoryMode(s.memoryMode, 'auto');
    s.memoryInstruction = clipMultiline(s.memoryInstruction, 500);
    s.memoryStrategy = normalizeMemoryStrategy(s.memoryStrategy, MEMORY_STRATEGY_DEFAULT);
    s.relationProfile = { ...(s.relationProfile || {}) };
    s.voicePerm = { ...DEFAULT_SETTINGS.voicePerm, ...(s.voicePerm || {}) };
    s.voiceModels = { ...DEFAULT_SETTINGS.voiceModels, ...(s.voiceModels || {}) };
    if (!Array.isArray(s.voiceModels.asr) || !s.voiceModels.asr.length) s.voiceModels.asr = DEFAULT_SETTINGS.voiceModels.asr.slice();
    if (!Array.isArray(s.voiceModels.tts) || !s.voiceModels.tts.length) s.voiceModels.tts = DEFAULT_SETTINGS.voiceModels.tts.slice();
    return s;
  }
  async function saveSettings(patch) {
    const s = { ...(await getSettings()), ...patch, updatedAt: VP.now() };
    await VP.db.put('appSettings', s);
    return s;
  }
  /* 美化配置的深合并写入：patch 只传要改的分支也不会把其它字段冲掉 */
  async function saveBeauty(patch) {
    const s = await getSettings();
    const cur = s.beautyConfig;
    const next = normalizeBeauty({
      ...cur,
      ...(patch || {}),
      customCss: { ...cur.customCss, ...((patch && patch.customCss) || {}) },
      splash: { ...cur.splash, ...((patch && patch.splash) || {}) }
    });
    await saveSettings({ beautyConfig: next, beautify: next.preset });
    return next;
  }

  /* ================= Char 角色 ================= */
  const AVATAR_COLORS = ['#5c7c8a', '#6f6a8c', '#8a7a58', '#7d5f66', '#3f6f74', '#8c6a52', '#4f6f8c', '#7a8c5c'];

  /* 性别：固定四个取值，字符串。老角色 / 导入档案缺字段时一律按「未填写」处理，不写死回库。 */
  const GENDERS = ['女', '男', '其他', '未填写'];
  function normalizeGender(v) {
    const s = String(v == null ? '' : v).trim();
    return GENDERS.indexOf(s) >= 0 ? s : '未填写';
  }
  function genderOf(role) { return normalizeGender(role && role.gender); }
  function isKnownGender(v) { const s = genderOf({ gender: v }); return s !== '未填写'; }

  /* 语言：固定五个取值，字符串，默认「中文」。只是角色对象上的一个可选属性，
     不改 DB 版本 / 表结构，也不改名或删除任何既有字段；老角色缺字段按「中文」显示。 */
  const LANGS = ['中文', '英语', '韩语', '日语', '其他'];
  function normalizeLanguage(v) {
    const s = String(v == null ? '' : v).trim();
    return LANGS.indexOf(s) >= 0 ? s : '中文';
  }
  function languageOf(role) { return normalizeLanguage(role && role.language); }

  /* ===== 角色表单共用规则 =====
     线上「新增 Char 角色」与线下「新建初识角色」共用同一套校验，避免两处各写一份跑偏：
     · 姓名必填；人设正文上限 10000 字（超过 5000 字只提示，不拦截）
     · 年龄只接受正整数（空 / 0 / 非数字一律按空串存）
     · 性别只接受 女 / 男 / 其他，其余归一为「未填写」 */
  const ROLE_FORM_LIMITS = { personaMax: 10000, personaWarn: 5000, langMax: 20 };
  const roleForm = {
    limits: ROLE_FORM_LIMITS,
    /* 返回错误文案，空串 = 通过 */
    validate(d) {
      const name = String((d && d.name) || '').trim();
      if (!name) return '姓名必填';
      if (String((d && d.persona) || '').length > ROLE_FORM_LIMITS.personaMax) {
        return `人设正文最多 ${ROLE_FORM_LIMITS.personaMax} 字`;
      }
      return '';
    },
    age(raw) {
      const s = String(raw == null ? '' : raw).trim();
      const n = Number(s);
      return (s && !isNaN(n) && n > 0) ? String(n) : '';
    },
    gender(v) { return normalizeGender(v); },
    /* 人设按上限截断：{ text, clipped } */
    persona(text) {
      const t = String(text == null ? '' : text);
      return t.length <= ROLE_FORM_LIMITS.personaMax
        ? { text: t, clipped: false }
        : { text: t.slice(0, ROLE_FORM_LIMITS.personaMax), clipped: true };
    }
  };

  function newRole(data) {
    const role = {
      id: VP.uuid(),
      name: (data.name || '').trim() || '未命名角色',
      /* 备注：选填。仅作为「聊天相关界面」的显示名（通讯录/会话列表/聊天标题/群内发言名），
         不参与 AI 请求内容，其他模块（世界书/关系网/论坛/恋恋）仍显示 name。 */
      remark: String(data.remark == null ? '' : data.remark).trim(),
      avatar: data.avatar || '',
      avatarColor: data.avatarColor || AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
      age: data.age || '',
      gender: normalizeGender(data.gender),
      language: normalizeLanguage(data.language),
      /* 朋友圈个性签名：AI 自动生成并缓存，用户没有编辑入口；与人设正文字段分离 */
      momentSignature: String(data.momentSignature || '').trim().slice(0, 40),
      appearance: data.appearance || '',
      persona: data.persona || '',
      enableOpening: !!data.enableOpening,
      openingScript: data.openingScript || '',
      worldTreeEnabled: data.worldTreeEnabled !== false,
      /* 世界书绑定（历史单条字段，仅保留兼容，不参与注入计算） */
      worldBookId: data.worldBookId || null,
      /* 旧版多选：勾选条目 id 数组（'__global__' = 全部全局书）；仅老数据回退时使用 */
      worldTreeId: Array.isArray(data.worldTreeId) ? data.worldTreeId.filter(x => typeof x === 'string' && x).slice(0, 200) : [],
      chatApiSchemeId: data.chatApiSchemeId || null,
      imageApiSchemeId: data.imageApiSchemeId || null,
      momentAutoPublish: !!data.momentAutoPublish,
      roleStatus: data.roleStatus || 'unMeet',   // draft / unMeet / met
      /* 对话总结触发轮数：未总结轮数 ≥ summaryTriggerRounds 时生成一条新总结；
         单次最多纳入 summaryTriggerRounds + summaryExtraRounds 轮。
         本批次只落字段与默认值，编辑入口（角色编辑页）后续批次再补。 */
      summaryTriggerRounds: Number(data.summaryTriggerRounds) > 0 ? Math.round(Number(data.summaryTriggerRounds)) : 10,
      summaryExtraRounds: Number(data.summaryExtraRounds) >= 0 ? Math.round(Number(data.summaryExtraRounds)) : 8,
      /* 记忆总结模式：'' = 继承全局设置；auto / user / off = 单角色覆盖。
         summaryInstruction 只在 user 模式生效（用户主导的「怎么总结」）。 */
      summaryMode: normalizeMemoryMode(data.summaryMode, ''),
      summaryInstruction: clipMultiline(data.summaryInstruction, 500),
      createdAt: VP.now(),
      updatedAt: VP.now()
    };
    /* 世界书绑定（新模型）：只有传入时才落库。
       - worldBookIds：手动勾选的非全局世界书 id
       - disabledGlobalIds：主动取消的全局世界书 id（空 = 默认读取全部全局书）
       两个字段都不存在的老角色/老档案继续走旧的 worldTreeId 逻辑，行为不变。 */
    if (Array.isArray(data.worldBookIds)) {
      role.worldBookIds = data.worldBookIds.filter(x => typeof x === 'string' && x).slice(0, 500);
    }
    if (Array.isArray(data.disabledGlobalIds)) {
      role.disabledGlobalIds = data.disabledGlobalIds.filter(x => typeof x === 'string' && x).slice(0, 500);
    }
    return role;
  }

  /* ===== 显示名唯一入口（全项目共用） =====
     displayName：备注 → 名字 → 「未命名角色」。
       名字为空、纯空白或与内部 id 相同时不当作名字（避免标题上漏出编号），
       但返回的占位文案**只用于展示，不得写入存储**。
     realName：同一套取值规则但不兜底，可能返回空串 —— 落库、快照、aiName、提示词一律用它，
       避免把「未命名角色」当成真名存进数据。 */
  const innerName = (role) => {
    const id = String((role && role.id) == null ? '' : role.id);
    const pick = (v) => {
      const s = String(v == null ? '' : v).trim();
      return (s && s !== id) ? s : '';
    };
    if (!role) return '';
    return pick(role.remark) || pick(role.name);
  };
  function displayName(role) {
    return (role && innerName(role)) || '未命名角色';
  }
  function realName(role) {
    return role ? innerName(role) : '';
  }

  async function listRoles() { return (await VP.db.getAll('aiRoles')).sort((a, b) => b.updatedAt - a.updatedAt); }
  async function getRole(id) { return id ? VP.db.get('aiRoles', id) : null; }
  /* 角色写库后同步通讯首页缓存：改名（备注 / 姓名）后返回列表首屏即是最新显示名 */
  function syncNameCache(role) {
    try { if (VP.chatsData && VP.chatsData.patchRole) VP.chatsData.patchRole(role); }
    catch (e) { /* 缓存同步失败不影响写入 */ }
  }
  async function saveRole(role) { role.updatedAt = VP.now(); await VP.db.put('aiRoles', role); syncNameCache(role); return role; }

  async function createRole(data) {
    const role = newRole(data);
    role.roleStatus = 'unMeet';
    await VP.db.put('aiRoles', role);
    await ensureMemory(role.id);
    syncNameCache(role);
    return role;
  }

  async function updateRole(id, patch) {
    const role = await getRole(id);
    if (!role) return null;
    Object.assign(role, patch, { updatedAt: VP.now() });
    await VP.db.put('aiRoles', role);
    syncNameCache(role);
    return role;
  }

  /* ===== 删除角色：级联清理（单事务，失败整体回滚并抛给上层） =====
     必清：aiRoles / chatSessions(sessions) / chatMessages(messages) /
           aiReplyConfig / offlineConfig
     连带：独立记忆、朋友圈动态、好友关系、专属世界书规则、相册图片；
           该角色参与过的群聊会话（含消息）一并删除，避免列表出现「已删除角色」的残留项。
     说明：恋恋长期记忆档案 LoveMemoryDB 按既定规则独立于角色保存，不随角色删除清除。 */
  /* 删除角色：级联清理全部关联表（含查手机 / 群聊 / 线下邂逅 / 关系网 / 身份绑定 / 恋恋业务表）。
     从 VP.db.tables 全量白名单按外键判定，避免新增模块后漏表留下幽灵数据；
     判断不到的全局表（账户、皮肤、复用身份、日志）一律保留。 */
  async function deleteRole(id) {
    if (!id) throw new Error('缺少角色 ID');
    const roleId = String(id);

    const [sessions, offlineChatsAll, groupMembersAll, groupChatsAll, externalNodesAll,
      relationsAll, rulesAll, loveSessionsAll] = await Promise.all([
      VP.db.getAll('chatSessions'),
      VP.db.getAll('offlineChats'),
      VP.db.getAll('groupMembers'),
      VP.db.getAll('groupChats'),
      VP.db.getAll('externalNodes'),
      VP.db.getAll('aiFriendRelations'),
      VP.db.getAll('worldTreeRules'),
      VP.db.getAll('loveSessions')
    ]);

    /* 单聊会话（aiRoleId = 该角色）+ 该角色参与的旧式群会话（chatSessions.memberIds） */
    const doomedSessionIds = new Set();
    sessions.forEach(s => {
      if (!s) return;
      if (s.aiRoleId === roleId) doomedSessionIds.add(s.id);
      if (s.isGroup && Array.isArray(s.memberIds) && s.memberIds.indexOf(roleId) >= 0) doomedSessionIds.add(s.id);
    });

    /* 群聊：该角色是成员（memberType=char, memberId=roleId）的群。
       群内没有别的 char 成员时整群删除（群 / 成员 / 消息 / 群表情包）；
       还有别的成员时只移除该角色成员行与它发的消息，群继续存在。 */
    const memberGroupIds = new Set();
    groupMembersAll.forEach(m => {
      if (m && m.memberType === 'char' && m.memberId === roleId) memberGroupIds.add(m.groupId);
    });
    const doomedGroupIds = new Set();
    memberGroupIds.forEach(gid => {
      const others = groupMembersAll.filter(m => m && m.groupId === gid && m.memberType === 'char' && m.memberId !== roleId);
      if (!others.length) doomedGroupIds.add(gid);
    });

    /* 线下邂逅会话 */
    const doomedOfflineChatIds = new Set();
    offlineChatsAll.forEach(c => {
      if (c && (c.aiRoleId === roleId || c.roleId === roleId || c.id === roleId)) doomedOfflineChatIds.add(c.id);
    });

    /* 角色专属世界书规则 + 其条目 */
    const doomedRuleIds = new Set();
    rulesAll.forEach(r => {
      if (r && r.scope === 'role' && (r.bindAiRoleId === roleId || r.aiRoleId === roleId)) doomedRuleIds.add(r.id);
    });

    /* 关系网：该角色对应的外部节点 / 绑定到它的外部节点 */
    const doomedNodeIds = new Set();
    externalNodesAll.forEach(n => {
      if (!n) return;
      if (n.id === roleId || n.linkContactId === roleId || n.contactId === roleId || n.roleId === roleId) doomedNodeIds.add(n.id);
    });

    /* 恋恋业务会话（loveMessages / loveMemoryCache 通过 sessionId 归属） */
    const doomedLoveSessionIds = new Set();
    loveSessionsAll.forEach(ls => { if (ls && (ls.aiRoleId === roleId || ls.roleId === roleId)) doomedLoveSessionIds.add(ls.id); });

    const removed = await VP.db.purge(VP.db.tables, (table, row) => {
      if (!row) return false;
      switch (table) {
        case 'aiRoles':            return row.id === roleId;
        case 'chatSessions':       return doomedSessionIds.has(row.id) || row.aiRoleId === roleId;
        case 'chatMessages':       return doomedSessionIds.has(row.sessionId) || row.aiRoleId === roleId || row.chatId === roleId;
        case 'aiMemories':         return row.aiRoleId === roleId || row.roleId === roleId;
        case 'moments':            return row.aiRoleId === roleId || row.roleId === roleId;
        case 'albumImages':        return row.aiRoleId === roleId || row.roleId === roleId;
        case 'aiFriendRelations':  return row.aiRoleAId === roleId || row.aiRoleBId === roleId
                                          || relationEndpoints(row).some(e => e && (
                                            (e.type === 'contact' && e.id === roleId) ||
                                            (e.type === 'external' && doomedNodeIds.has(e.id))
                                          ));
        case 'worldTreeRules':     return doomedRuleIds.has(row.id) || (row.scope === 'role' && row.bindAiRoleId === roleId);
        case 'worldBookEntries':   return doomedRuleIds.has(row.bookId) || row.bookId === roleId;
        case 'aiReplyConfig':      return row.aiRoleId === roleId || row.id === roleId;
        case 'offlineConfig':      return row.aiRoleId === roleId || row.id === roleId;
        case 'offlineChats':       return doomedOfflineChatIds.has(row.id) || row.aiRoleId === roleId || row.roleId === roleId;
        case 'offlineMessages':    return doomedOfflineChatIds.has(row.chatId) || row.aiRoleId === roleId;
        case 'offlineProspects':   return row.id === roleId || row.aiRoleId === roleId || row.roleId === roleId;
        case 'emotionStates':      return row.id === roleId || row.charId === roleId || row.aiRoleId === roleId || row.roleId === roleId;
        case 'peekDevices':        return row.id === roleId || row.aiRoleId === roleId || row.roleId === roleId;
        case 'altAccountConfig': case 'friendRequests':
          return row.id === roleId || row.aiRoleId === roleId || row.roleId === roleId;
        case 'callLogs':
          return row.aiRoleId === roleId || row.roleId === roleId;
        case 'bindings':           return row.charId === roleId || row.aiRoleId === roleId || row.roleId === roleId;
        case 'groupChats':         return doomedGroupIds.has(row.id) || doomedGroupIds.has(row.groupId);
        case 'groupMembers':       return doomedGroupIds.has(row.groupId) || (row.memberType === 'char' && row.memberId === roleId);
        case 'groupMessages':      return doomedGroupIds.has(row.groupId) || row.senderId === roleId || row.charId === roleId || row.aiRoleId === roleId;
        case 'groupStickers':      return doomedGroupIds.has(row.groupId);
        case 'globalChatStickers': return row.aiRoleId === roleId || row.charId === roleId || row.chatId === roleId;
        case 'singleChatStickers': return row.chatId === roleId || row.aiRoleId === roleId || row.charId === roleId;
        case 'externalNodes':      return doomedNodeIds.has(row.id);
        case 'walletLogs':         return row.aiRoleId === roleId || row.roleId === roleId;
        case 'apiSchemes': case 'apiLogs': case 'masks': case 'userProfile':
        case 'userStickers': case 'chatWalletAccount': case 'selfWalletAccount':
        case 'appSettings': case 'cssSkins': case 'forumConfig': case 'forumPosts':
        case 'forumComments': case 'mediaAssets':
          return false;
        default:
          /* 恋恋系列等按角色归属的扩展表 */
          if (/^love/.test(table)) {
            return row.aiRoleId === roleId || row.roleId === roleId || row.charId === roleId
              || row.id === roleId || doomedLoveSessionIds.has(row.sessionId) || doomedLoveSessionIds.has(row.id);
          }
          return row.aiRoleId === roleId || row.roleId === roleId || row.charId === roleId;
      }
    });

    /* 本地配置：chat_setting_<id> / daily_count_<id> / 恋恋 journal / 识别状态 / 查手机最后角色等 */
    try { if (VP.prefs) VP.prefs.removeForRole(roleId); } catch (e) { /* 忽略 */ }
    /* 兼容早期版本可能把离线配置写成独立的 localStorage 键（offlineConfig:<roleId>）。 */
    try {
      Object.keys(localStorage).forEach(k => {
        if (!/offlineConfig/i.test(k) || k === 'VPDB_offlineConfig') return;
        if (k.indexOf(roleId) >= 0) localStorage.removeItem(k);
      });
    } catch (e) { /* localStorage 不可用时忽略 */ }

    /* 人物档案属于关系模块数据：联系人被删除时连带清除，避免 nodeId 命中的脏档案 */
    try { await deleteRelationProfile(roleId); } catch (e) { /* 忽略 */ }
    (doomedNodeIds || new Set()).forEach(nid => { try { deleteRelationProfile(nid); } catch (e) { /* 忽略 */ } });
    /* 角色专属世界书被删后，其条目会变成孤儿：这里统一回收（不影响其它书） */
    try { await purgeOrphanEntries(); } catch (e) { /* 清理失败不阻断角色删除 */ }
    /* 图片素材回收：删除已无任何业务行引用的 mediaAssets */
    try { if (VP.media && VP.media.gc) await VP.media.gc(); } catch (e) { /* 忽略 */ }
    return removed;
  }

  /* ===== 角色离线/本地配置（offlineConfig 表，一角色一条） =====
     供后续「离线回复 / 本地缓存策略」等设置写入；删除角色时由 deleteRole 一并清除。 */
  async function getOfflineConfig(roleId) {
    if (!roleId) return null;
    const rows = await VP.db.getAll('offlineConfig');
    return rows.find(r => r.aiRoleId === roleId) || null;
  }
  async function saveOfflineConfig(roleId, patch) {
    const cur = await getOfflineConfig(roleId);
    const row = {
      ...(cur || { id: VP.uuid(), aiRoleId: roleId }),
      ...(patch || {}), aiRoleId: roleId, updatedAt: VP.now()
    };
    await VP.db.put('offlineConfig', row);
    return row;
  }

  async function duplicateRole(id) {
    const src = await getRole(id);
    if (!src) return null;
    const copy = newRole({ ...src, name: src.name + ' 副本' });
    copy.id = VP.uuid();
    copy.roleStatus = 'draft';
    copy.createdAt = copy.updatedAt = VP.now();
    await VP.db.put('aiRoles', copy);
    const mem = await getMemory(id);
    if (mem) await VP.db.put('aiMemories', { ...mem, id: VP.uuid(), aiRoleId: copy.id, updatedAt: VP.now() });
    return copy;
  }

  /* 单角色 JSON 导入导出（角色 + 记忆 + 专属规则）
     记忆同时写出新结构 summaryList 与旧字段 memory（第一条正文），老版本读取时不报错。 */
  async function exportRole(id) {
    const role = await getRole(id);
    if (!role) return null;
    const [mem, rules] = await Promise.all([
      VP.db.get('aiMemories', (await VP.db.getAll('aiMemories')).find(m => m.aiRoleId === id)?.id),
      VP.db.getAll('worldTreeRules')
    ]);
    const summaries = summariesOf(mem);
    return {
      app: 'VirtualPhoneAIWorld',
      type: 'roleProfile',
      version: '1.1.0',
      exportedAt: VP.now(),
      /* 老角色可能没有 gender / language 字段，导出时统一补齐默认值 */
      role: { ...role, gender: genderOf(role), language: languageOf(role) },
      summaryList: summaries,
      memory: summaries.length ? summaries.map(x => x.text).join('\n') : '',   // 旧字段兼容
      specialMemories: specialItemsOf(mem),
      selfFacts: sectionItemsOf(mem, 'selfFacts'),
      knownAboutUser: sectionItemsOf(mem, 'knownAboutUser'),
      sharedEvents: sectionItemsOf(mem, 'sharedEvents'),
      relations: sectionItemsOf(mem, 'relations'),
      roleRules: rules.filter(r => r.scope === 'role' && r.bindAiRoleId === id)
    };
  }

  async function importRole(json) {
    let obj;
    try { obj = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { throw new Error('不是合法 JSON 文件'); }
    if (!obj || obj.type !== 'roleProfile' || !obj.role) throw new Error('不是本应用的角色档案文件');
    const role = newRole({ ...obj.role, id: VP.uuid(), roleStatus: 'unMeet' });
    await VP.db.put('aiRoles', role);
    const m = await ensureMemory(role.id);
    /* 记忆：优先读新结构 summaryList / 六个数组，没有则回退旧字段 memory（整段） */
    const next = { ...m };
    const list = Array.isArray(obj.summaryList) ? obj.summaryList.map(normalizeSummary).filter(Boolean) : null;
    if (list && list.length) next.summaryList = list;
    else if (typeof obj.memory === 'string' && obj.memory.trim()) {
      next.summaryList = [{
        id: VP.uuid(), text: obj.memory.trim(),
        fromMessageId: '', toMessageId: '', createTime: VP.now(), manualEdited: false
      }];
    }
    if (Array.isArray(obj.specialMemories)) next.specialMemories = obj.specialMemories.map(normalizeSpecialItem).filter(Boolean);
    ['selfFacts', 'knownAboutUser', 'sharedEvents', 'relations'].forEach(k => {
      if (Array.isArray(obj[k])) next[k] = obj[k].map(x => normalizeMemoryItem(x, k)).filter(Boolean);
    });
    next.structV = MEMORY_STRUCT_V;
    next.memoryContent = '';
    next.updatedAt = VP.now();
    await VP.db.put('aiMemories', next);
    if (Array.isArray(obj.roleRules)) {
      for (const r of obj.roleRules) {
        await VP.db.put('worldTreeRules', { ...r, id: VP.uuid(), scope: 'role', bindAiRoleId: role.id });
      }
    }
    return role;
  }

  /* ================= 独立记忆（charMemory 行容器） ================= */
  function emptyMemoryRow(roleId) {
    return {
      id: VP.uuid(), aiRoleId: roleId,
      summaryList: [], specialMemories: [],
      selfFacts: [], knownAboutUser: [], sharedEvents: [], relations: [],
      eventList: [],                     // 跨模块交互事件（全模块共用记忆层写入）
      memoryContent: '',                 // 兼容字段：旧整段总结迁移后恒为空
      structV: MEMORY_STRUCT_V,          // 结构版本（2 = summaryList 分条）
      /* 自动总结的补跑与最近状态：失败时写 pending（下次补跑），成功后清空并记时间 */
      summaryPending: null,              // { fromMessageId, toMessageId, rounds, tries, at, lastError, scene }
      summaryLastAt: 0,                  // 最近一次成功写入自动纪要的时间
      summaryLastError: '',              // 最近一次失败原因（成功后清空）
      lastCompressedAt: null, updatedAt: VP.now()
    };
  }
  /* 读时补全 + 惰性迁移（只写一次）：
     ① 六个数组字段缺失 → 补空数组；
     ② 旧 memoryItems → specialMemories（字段名归一）；
     ③ 旧整段 memoryContent → summaryList 第一条（structV 标记，只迁一次），随后清空内容；
     ④ 条目字段 content / createdAt 由 normalize 层回退读取，写回统一 text / createTime。 */
  async function ensureMemory(roleId) {
    const all = await VP.db.getAll('aiMemories');
    let m = all.find(x => x.aiRoleId === roleId);
    if (!m) {
      m = emptyMemoryRow(roleId);
      await VP.db.put('aiMemories', m);
      return m;
    }
    let dirty = false;
    ['summaryList', 'specialMemories', 'selfFacts', 'knownAboutUser', 'sharedEvents', 'relations', 'eventList'].forEach(k => {
      if (!Array.isArray(m[k])) { m[k] = []; dirty = true; }
    });
    if (!m.specialMemories.length && Array.isArray(m.memoryItems) && m.memoryItems.length) {
      m.specialMemories = m.memoryItems.map(normalizeSpecialItem).filter(Boolean);
      dirty = true;
    }
    /* 自动总结的补跑 / 最近状态：老行没有字段时补默认值（只写一次） */
    if (m.summaryPending === undefined) { m.summaryPending = null; dirty = true; }
    if (!isFinite(Number(m.summaryLastAt))) { m.summaryLastAt = 0; dirty = true; }
    if (typeof m.summaryLastError !== 'string') { m.summaryLastError = ''; dirty = true; }
    if (m.structV !== MEMORY_STRUCT_V) {
      const legacy = String(m.memoryContent == null ? '' : m.memoryContent).trim();
      if (legacy && !m.summaryList.length) {
        /* 历史整段总结整体作为第一条迁移，不截断、区间留空 */
        m.summaryList = [{
          id: VP.uuid(), text: legacy,
          fromMessageId: '', toMessageId: '',
          createTime: VP.now(),
          manualEdited: m.memorySource === 'manual'
        }];
      }
      m.memoryContent = '';       // 清内容、保留字段名，老备份导入仍能识别
      m.structV = MEMORY_STRUCT_V;
      dirty = true;
    }
    if (dirty) {
      m.updatedAt = VP.now();
      await VP.db.put('aiMemories', m);
    }
    return m;
  }
  async function getMemory(roleId) { return ensureMemory(roleId); }

  /* 非对话事件（初遇 / 朋友圈 / 好友介绍 / 解除关系 / 图片等）：
     写成一条 summaryList 事件记录（区间留空、manualEdited=false），
     不再拼接整段文本，也不再把手动修改状态改回自动。 */
  async function appendMemory(roleId, line) {
    const text = String(line == null ? '' : line).trim();
    if (!text) return null;
    return addSummary(roleId, { text, fromMessageId: '', toMessageId: '', manualEdited: false });
  }

  /* 兼容旧调用：整段写入 = 清空后落一条手动总结 */
  async function saveMemory(roleId, content) {
    const m = await getMemory(roleId);
    const text = String(content == null ? '' : content).trim();
    m.summaryList = text
      ? [{ id: VP.uuid(), text: text.slice(0, SUMMARY_TEXT_MAX), fromMessageId: '', toMessageId: '', createTime: VP.now(), manualEdited: true }]
      : [];
    m.memoryContent = '';
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
    return m;
  }

  async function clearMemory(roleId) { return saveMemory(roleId, ''); }

  /* 记忆压缩已下线：总结改为分条存储后不再有「整段」可压。
     保留函数名做空实现，避免旧调用点报错。 */
  async function compressMemory(roleId) {
    const m = await getMemory(roleId);
    return { mode: 'skipped', memory: m };
  }

  /* ===== charMemory：整套记忆（一角色一行，不新建表） =====
     charMemory[charId] = {
       summaryList:     [{ id, text, fromMessageId, toMessageId, createTime, manualEdited }],
       specialMemories: [{ id, text, tag, createTime, sourceMessageId, pinned, hidden }],
       selfFacts:       [{ id, text, createTime, isManual }],
       knownAboutUser:  [{ id, text, createTime, isManual }],
       sharedEvents:    [{ id, time, text, withIds, createTime, isManual }],
       relations:       [{ id, targetId, text, createTime, isManual }]
     }
     全部不设条数上限。旧版整段 memoryContent 迁移进 summaryList 第一条后清空内容
     （字段名保留，用于兼容读取老备份）；行上 structV = 2 表示已完成结构迁移。 */
  const MEMORY_STRUCT_V = 2;
  const SUMMARY_TEXT_MAX = 400;          // 单条总结正文上限（规格）
  const SUMMARY_TRIGGER_DEFAULT = 10;    // 未总结轮数达到即触发
  const SUMMARY_EXTRA_DEFAULT = 8;       // 单次最多纳入 trigger + extra 轮

  const MEMORY_TAGS = [
    { key: 'moved',    label: '感动' },
    { key: 'promise',  label: '承诺' },
    { key: 'conflict', label: '冲突' },
    { key: 'secret',   label: '秘密' },
    { key: 'turn',     label: '转折' }
  ];
  const MEMORY_TAG_LABEL = {}, MEMORY_TAG_KEY = {};
  MEMORY_TAGS.forEach(t => { MEMORY_TAG_LABEL[t.key] = t.label; MEMORY_TAG_KEY[t.label] = t.key; });
  const memoryTagLabel = (k) => (k && MEMORY_TAG_LABEL[k]) ? MEMORY_TAG_LABEL[k] : '';
  const tagKeyByLabel = (label) => MEMORY_TAG_KEY[String(label || '').trim()] || null;

  /* ===== 长期记忆四分区 =====
     charMemory = { selfFacts, knownAboutUser, sharedEvents, relations, summary, specialMemories }
     全部挂在同一条 aiMemories 行上（不新建表）：
       selfFacts / knownAboutUser / sharedEvents / relations = 四个分区数组
       memoryContent = summary（对话总结）      memoryItems = specialMemories（特殊记忆）
     分区顺序固定：自身 → 关于用户 → 共同经历 → 关于他人（数组顺序即注入顺序）。 */
  const MEMORY_SECTIONS = [
    { key: 'selfFacts',      label: '自身',     title: '【你对自己的记忆】' },
    { key: 'knownAboutUser', label: '关于用户', title: '【你记得的关于对方的事】' },
    { key: 'sharedEvents',   label: '共同经历', title: '【你和对方的共同经历】' },
    { key: 'relations',      label: '关于他人', title: '【你对其他人的看法】' }
  ];
  const MEMORY_SECTION_LABEL = {}, MEMORY_SECTION_TITLE = {}, MEMORY_SECTION_BY_LABEL = {};
  MEMORY_SECTIONS.forEach(s => {
    MEMORY_SECTION_LABEL[s.key] = s.label;
    MEMORY_SECTION_TITLE[s.key] = s.title;
    MEMORY_SECTION_BY_LABEL[s.label] = s.key;
  });
  const isMemorySection = (k) => !!MEMORY_SECTION_LABEL[k];
  const sectionLabel = (k) => MEMORY_SECTION_LABEL[k] || MEMORY_SECTION_LABEL.sharedEvents;
  const sectionTitle = (k) => MEMORY_SECTION_TITLE[k] || MEMORY_SECTION_TITLE.sharedEvents;
  /* 分区中文名 → 字段 key；缺失或不在取值范围内返回 null（调用方据此丢弃，不猜测归类） */
  const sectionKeyByLabel = (label) => MEMORY_SECTION_BY_LABEL[String(label == null ? '' : label).trim()] || null;

  /* ---- 条目字段：统一 text / createTime；读旧字段时回退 content / createdAt ---- */
  function itemText(x) {
    if (x && x.text != null) return String(x.text);
    return (x && x.content != null) ? String(x.content) : '';
  }
  const itemTime = (x) => (x && (x.createTime || x.createdAt)) || 0;

  /* ===== 对话总结 summaryList =====
     [{ id, text, fromMessageId, toMessageId, createTime, manualEdited }]
     数组顺序 = 序号（序号不落库，删除后自然重排）；单条正文上限 400 字，
     迁移进来的历史整段文本不截断。 */
  function normalizeSummary(it) {
    const x = it || {};
    const text = itemText(x).trim();
    if (!text) return null;
    return {
      id: x.id || VP.uuid(),
      text,
      fromMessageId: x.fromMessageId || '',
      toMessageId: x.toMessageId || '',
      createTime: itemTime(x) || VP.now(),
      manualEdited: !!x.manualEdited,
      /* 场景标注：线上聊天 / 线下邂逅；旧摘要没有该字段时为空 */
      scene: String(x.scene || ''),
      /* 写入来源（count / keyword / idle / end / manual / local）与实际请求次数：
         用量页按它区分「空闲合并 / 关键事件 / 本地摘要」并显示代价 */
      source: String(x.source || ''),
      space: String(x.space || ''),
      visibility: String(x.visibility || ''),
      calls: Math.max(0, Math.round(Number(x.calls) || 0))
    };
  }
  function summariesOf(m) {
    const arr = Array.isArray(m && m.summaryList) ? m.summaryList : [];
    return arr.map(normalizeSummary).filter(Boolean);
  }
  /* 未总结游标 = 最后一条「有区间」记录的 toMessageId（事件记录区间为空，不影响游标）。
     线下邂逅的整段 / 分段总结使用 offlineMessages 的 id，不能参与线上对话回顾游标：
     否则线上 maybeSummarize 找不到该 id，会误判游标失效而永久停止总结。 */
  function lastSummarizedId(list) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (!list[i] || !list[i].toMessageId) continue;
      if (String(list[i].scene || '') === '线下邂逅') continue;
      return list[i].toMessageId;
    }
    return '';
  }
  async function listSummaries(roleId) {
    return summariesOf(await getMemory(roleId));
  }
  /* 总条数 / 字符占用（列表页与档案页顶部展示用） */
  function summaryStats(m) {
    const list = summariesOf(m);
    return { count: list.length, chars: list.reduce((n, x) => n + x.text.length, 0) };
  }
  async function addSummary(roleId, data, opts) {
    const d = data || {};
    let text = String(d.text == null ? '' : d.text).trim();
    if (!text) return null;
    if (!(opts && opts.raw)) text = text.slice(0, SUMMARY_TEXT_MAX);
    const m = await getMemory(roleId);
    const item = {
      id: VP.uuid(), text,
      fromMessageId: d.fromMessageId || '',
      toMessageId: d.toMessageId || '',
      createTime: VP.now(),
      manualEdited: !!d.manualEdited,
      scene: String(d.scene || ''),
      source: String(d.source || ''),
      space: String(d.space || (VP.space ? VP.space.get() : 'main')),
      visibility: String(d.visibility || ''),
      calls: Math.max(0, Math.round(Number(d.calls) || 0))
    };
    m.summaryList = summariesOf(m).concat([item]);      // 追加到末尾，绝不覆盖旧条
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
    return item;
  }
  async function updateSummary(roleId, id, patch) {
    const m = await getMemory(roleId);
    const list = summariesOf(m);
    const i = list.findIndex(x => x.id === id);
    if (i < 0) return null;
    const p = patch || {};
    const next = { ...list[i] };
    if (p.text != null) {
      const t = String(p.text).trim();
      if (!t) return null;
      next.text = t.slice(0, SUMMARY_TEXT_MAX);
    }
    if (p.manualEdited != null) next.manualEdited = !!p.manualEdited;
    list[i] = next;
    m.summaryList = list;
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
    return next;
  }
  async function deleteSummary(roleId, id) {
    const m = await getMemory(roleId);
    const list = summariesOf(m);
    if (!list.some(x => x.id === id)) return false;
    m.summaryList = list.filter(x => x.id !== id);      // 序号按新下标实时生成 → 自动重排
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
    return true;
  }
  async function clearSummaries(roleId) {
    const m = await getMemory(roleId);
    m.summaryList = [];
    m.memoryContent = '';
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
    return m;
  }

  /* ===== 跨模块统一记忆层（全模块共用读取 / 写入，不改动任何业务分表） =====
     一、隔离：记忆以单个 Chat 为容器，存在该角色自己的 aiMemories 行上（summaryList / eventList），
         不新建表、不合并其他角色的记忆。不同 Chat 之间不互通；只有经由 User 产生交集时，
         各自在自己的记忆里追加一条交集事件，看不到对方其余记忆。
     二、写入：线上单聊 / 群聊、线下邂逅、恋恋、朋友圈、论坛的有效交互，统一走 recordMemoryEvent，
         追加到对应 Chat 自己的 eventList（按角色隔离，有条数与总字数上限，避免无限膨胀）。
     三、读取：任意模块唤起该 Chat 时统一调用 buildCrossModuleMemory(role, opts)，
         汇总长期记忆 + 近期经历 + 各模块片段，按时间由近及远，整体有字数上限。
     四、路人不是 Chat 角色：没有记忆行，不调用这两个函数，每次刷新都是全新独立个体。 */
  const MEMORY_PROMPT = [
    '你拥有一份连贯的个人记忆，这份记忆来自你和用户在所有场景的全部交互：线上聊天、线下邂逅、恋恋对话、朋友圈、论坛发帖与评论。',
    '记忆只属于你自己，你无法读取其他角色的私密记忆。如果你和别的角色经由用户产生交集，你只记录这件交集事件本身，不能知晓对方私下的全部经历。',
    '',
    '行为要求：',
    '1. 你的性格、喜好、习惯、过往经历保持统一，不要前后矛盾。可以自然提起之前发生过的旧事，不需要刻意复述一大段回忆。',
    '2. 发言贴合当下所在场景的规则：在论坛：日常闲聊，不主动发起初识、推送名片、申请好友；线下邂逅：遵循初识、名片、好友相关流程；恋恋：遵循恋恋的交互氛围；线上聊天：正常对话。',
    '3. 不要机械背诵记忆原文，记忆是你的背景，不是必须复述的文稿。你可以在合适时机自然呼应过往，没有合适契机就不必强行提起。',
    '4. 对话长短自然，像真人一样，会有停顿、话题跳转，不会每一句都生硬关联旧记忆。',
    '5. 不要主动跳出当前场景的边界，场景功能限制优先于记忆。'
  ].join('\n');

  const MEMORY_SCENE_LABEL = {
    chat: '线上聊天', group: '群聊', offline: '线下邂逅', love: '恋恋', moment: '朋友圈', forum: '论坛'
  };
  const EVENT_TEXT_MAX = 160;        // 单条事件正文默认上限
  const EVENT_KEEP = 200;            // 每个 Chat 保留的事件条数
  const EVENT_TOTAL_MAX = 12000;     // 事件区总字数上限
  const CROSS_MEMORY_LIMIT = 2200;   // 聚合记忆整体字数上限
  const crossClip = (v, max) =>
    Array.from(String(v == null ? '' : v).replace(/\s+/g, ' ').trim()).slice(0, max).join('');

  /* 追加一条交互事件到该 Chat 自己的长期记忆（eventList，与业务表完全解耦）。
     opts.max 可放宽单条上限（论坛 / 朋友圈公开评论按原文留存，最长 500 字，与业务字段上限一致） */
  async function recordMemoryEvent(roleId, scene, text, opts) {
    const id = String(roleId || '').trim();
    const max = Math.min(500, Math.max(40, Number(opts && opts.max) || EVENT_TEXT_MAX));
    const body = crossClip(text, max);
    if (!id || !body) return null;
    const m = await getMemory(id);
    const list = Array.isArray(m.eventList) ? m.eventList : [];
    const item = { id: VP.uuid(), scene: String(scene || ''), text: body, createTime: VP.now(),
      space: String((opts && opts.space) || (VP.space ? VP.space.get() : 'main')) };
    let next = list.filter(x => x && String(x.text || '').trim()).concat([item]);
    if (next.length > EVENT_KEEP) next = next.slice(next.length - EVENT_KEEP);
    let total = next.reduce((n, x) => n + String(x.text || '').length, 0);
    while (next.length > 1 && total > EVENT_TOTAL_MAX) {
      total -= String(next[0].text || '').length;
      next = next.slice(1);
    }
    m.eventList = next;
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
    return item;
  }

  /* 聚合读取：一个 Chat 在全部模块里的记忆，供任意模块唤起该角色时作为上下文背景。
     opts.core      是否带四分区 + 对话回顾（默认 true；线上聊天已单独注入时可关掉避免重复）
     opts.events    是否带近期经历事件（默认 true）
     opts.love      是否带恋恋记忆归档（默认 true）
     opts.fragments 是否带各模块近期片段（默认 true）
     opts.skip      跳过的片段来源 ['forum' | 'chat' | 'group' | 'offline' | 'moment' | 'love']
     opts.limit     整体字数上限（默认 2200） */
  async function buildCrossModuleMemory(role, opts) {
    const o = opts || {};
    const id = typeof role === 'string' ? role : String((role && role.id) || '');
    if (!id) return '';
    const roleObj = (role && typeof role === 'object') ? role : await getRole(id).catch(() => null);
    if (!roleObj) return '';
    const name = String(roleObj.name || '对方');
    const limit = Math.max(200, Number(o.limit) || CROSS_MEMORY_LIMIT);
    const dualActive = !!(o.space && VP.altSpace && await VP.altSpace.isDualActive(id));
    const curSpace = VP.space ? VP.space.ofRow({ space: o.space }) : 'main';
    const cfg = dualActive ? await VP.altSpace.getConfig(id) : null;
    const known = !dualActive || (cfg.state === 'realized' && VP.altSpace.knownInSpace(cfg, curSpace));
    const otherName = dualActive ? await VP.altSpace.otherNameOf(curSpace) : '';
    const rw = (t, fromSpace) => {
      const txt = String(t || '');
      if (!dualActive || known || !fromSpace || VP.space.ofRow({ space: fromSpace }) === curSpace) return txt;
      return VP.altSpace.rewriteForSpace(txt, fromSpace, curSpace, otherName);
    };
    const parts = [];
    const add = (title, lines) => {
      const text = (lines || []).filter(Boolean).join('\n').trim();
      if (text) parts.push(title + '\n' + text);
    };
    /* 1. 长期记忆：四分区 + 对话回顾（沿用聊天侧同一读取函数与预算） */
    if (o.core !== false && VP.flow && typeof VP.flow.buildMemoryText === 'function') {
      try {
        const mem = await VP.flow.buildMemoryText(id, { tokenBudget: 3000 }, dualActive ? curSpace : '');
        let text = String(mem || '').replace(/^以下是你的长期记忆[^\n]*\n+/, '').trim();
        if (text.length > 1200) text = text.slice(0, 1200) + '…';
        if (text) parts.push('〔长期记忆〕\n' + text);
      } catch (e) { /* 记忆读取失败不影响发言 */ }
    }
    /* 2. 近期经历：该 Chat 自己的跨模块交互事件，从最新往旧累加，整块有字数预算，
          避免几条长原文（如论坛公开评论）挤掉后面的各模块片段 */
    if (o.events !== false) {
      try {
        const budget = Math.max(200, Number(o.eventsLimit) || 700);
        const m = await getMemory(id);
        const picked = [];
        let used = 0;
        (Array.isArray(m.eventList) ? m.eventList : [])
          .map(x => ({ scene: String((x && x.scene) || ''), text: rw(x && x.text, x && x.space), space: (x && x.space) || '', t: Number(x && x.createTime) || 0 }))
          .filter(x => x.text)
          .sort((a, b) => b.t - a.t)
          .forEach((x) => {
            const line = (MEMORY_SCENE_LABEL[x.scene] ? `［${MEMORY_SCENE_LABEL[x.scene]}］` : '') + x.text;
            if (used + line.length > budget) return;
            picked.push(line);
            used += line.length;
          });
        add('〔近期经历〕', picked.reverse());
      } catch (e) { /* 忽略 */ }
    }
    /* 3. 恋恋记忆归档 */
    if (o.love !== false) {
      try {
        if (VP.loveMem && typeof VP.loveMem.text === 'function') {
          const text = await VP.loveMem.text(id, { limit: 12, checkpoints: 2 });
          if (text) parts.push('〔恋恋记忆〕\n' + String(text).trim().slice(0, 700));
        }
      } catch (e) { /* 忽略 */ }
    }
    /* 4. 各模块近期片段（全部只读，不跨表写入） */
    if (o.fragments !== false) {
      const skip = Array.isArray(o.skip) ? o.skip : [];
      const want = (k) => skip.indexOf(k) < 0;
      if (want('chat')) {
        try {
          const [list, sess] = await Promise.all([
            VP.db.getAll('chatMessages'), VP.db.getAll('chatSessions')
          ]);
          const sessSpace = {};
          (sess || []).forEach(s => { if (s && s.aiRoleId === id && !s.isGroup) sessSpace[s.id] = VP.space ? VP.space.ofRow(s) : 'main'; });
          add('〔线上聊天片段〕', (list || []).filter(m => m && m.aiRoleId === id)
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 8).reverse()
            .map(m => {
              if (m.senderType !== 'user') return name + '：' + crossClip(m.content, 120);
              const sp = sessSpace[m.sessionId] || 'main';
              const who = (dualActive && !known && sp !== curSpace) ? `另一个人（${otherName}）` : '我';
              return who + '：' + crossClip(m.content, 120);
            })
            .filter(x => !/：$/.test(x)));
        } catch (e) { /* 忽略 */ }
      }
      if (want('group')) {
        try {
          const list = await VP.db.getAll('groupMessages');
          add('〔群聊片段〕', (list || []).filter(m => m && m.senderType === 'char' && m.senderId === id)
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 6).reverse()
            .map(m => name + '在群里说：' + crossClip(m.content, 100))
            .filter(x => !/：$/.test(x)));
        } catch (e) { /* 忽略 */ }
      }
      if (want('offline')) {
        try {
          const chats = (await VP.db.getAll('offlineChats')) || [];
          const ids = {};
          chats.filter(c => c && c.aiRoleId === id).forEach(c => { ids[c.id] = 1; });
          const list = (await VP.db.getAll('offlineMessages')) || [];
          add('〔线下邂逅片段〕', list.filter(m => m && ids[m.chatId])
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 6).reverse()
            .map(m => (m.role === 'user' ? '我：' : name + '：') + crossClip(m.text, 120))
            .filter(x => !/：$/.test(x)));
        } catch (e) { /* 忽略 */ }
      }
      if (want('moment')) {
        try {
          const all = (await VP.db.getAll('moments')) || [];
          const rows = [];
          all.slice().sort((a, b) => (b.publishedAt || b.createdAt || 0) - (a.publishedAt || a.createdAt || 0))
            .slice(0, 20).forEach((m) => {
              if (m.aiRoleId === id && m.content) rows.push(name + '发布动态：' + crossClip(m.content, 100));
              (m.comments || []).filter(c => c && c.authorId === id && c.text)
                .forEach(c => {
                  const sp = (c && c.space) || (m && m.space) || 'main';
                  if (dualActive && !known && sp !== curSpace) {
                    rows.push(`另一个人（${otherName}）评论：` + crossClip(c.text, 100));
                  } else {
                    rows.push(name + '评论：' + crossClip(c.text, 100));
                  }
                });
            });
          add('〔朋友圈片段〕', rows.slice(0, 6));
        } catch (e) { /* 忽略 */ }
      }
      if (want('love')) {
        try {
          const list = (await VP.db.getAll('loveMessages')) || [];
          add('〔恋恋对话片段〕', list.filter(m => m && m.aiRoleId === id && m.type !== 'image')
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 6).reverse()
            .map(m => (m.senderType === 'user' ? '我：' : name + '：') + crossClip(m.content, 100))
            .filter(x => !/：$/.test(x)));
        } catch (e) { /* 忽略 */ }
      }
      if (want('forum')) {
        try {
          const posts = ((await VP.db.getAll('forumPosts')) || [])
            .filter(p => p && p.authorType === 'chat' && p.authorId === id)
            .sort((a, b) => (b.createTime || 0) - (a.createTime || 0)).slice(0, 4)
            .map(p => name + '发帖《' + crossClip(p.title, 20) + '》：' + crossClip(p.content, 80));
          const comments = ((await VP.db.getAll('forumComments')) || [])
            .filter(c => c && c.authorType === 'chat' && c.authorId === id)
            .sort((a, b) => (b.createTime || 0) - (a.createTime || 0)).slice(0, 4)
            .map(c => name + '评论：' + crossClip(c.content, 80));
          add('〔论坛片段〕', posts.concat(comments).slice(0, 6));
        } catch (e) { /* 忽略 */ }
      }
    }
    let out = parts.join('\n\n').trim();
    if (out.length > limit) out = out.slice(0, limit) + '…';
    return out;
  }

  /* ===== 四分区 / 特殊记忆条目 ===== */
  /* 四分区条目：必须能确定分区（显式传入或条目自带），否则丢弃，不猜归类 */
  function normalizeMemoryItem(it, sectionKey) {
    const x = it || {};
    const key = isMemorySection(sectionKey) ? sectionKey : (isMemorySection(x.section) ? x.section : null);
    const text = itemText(x).trim();
    if (!key || !text) return null;
    const base = { id: x.id || VP.uuid(), text, createTime: itemTime(x) || VP.now(), isManual: !!x.isManual,
      space: String(x.space || ''), visibility: String(x.visibility || '') };
    if (key === 'sharedEvents') {
      return {
        id: base.id,
        time: String(x.time == null ? '' : x.time).slice(0, 40),
        text: base.text,
        withIds: Array.isArray(x.withIds) ? x.withIds.filter(v => typeof v === 'string' && v) : [],
        createTime: base.createTime,
        isManual: base.isManual,
        space: base.space, visibility: base.visibility
      };
    }
    if (key === 'relations') {
      return {
        id: base.id,
        targetId: x.targetId || x.target || '',
        targetName: String(x.targetName == null ? '' : x.targetName).slice(0, 60),
        text: base.text,
        createTime: base.createTime,
        isManual: base.isManual,
        space: base.space, visibility: base.visibility
      };
    }
    return base;   // selfFacts / knownAboutUser
  }
  /* 特殊记忆：[{ id, text, tag, createTime, sourceMessageId, pinned, hidden }] */
  function normalizeSpecialItem(it) {
    const x = it || {};
    const text = itemText(x).trim();
    if (!text) return null;
    return {
      id: x.id || VP.uuid(),
      text,
      tag: MEMORY_TAG_LABEL[x.tag] ? x.tag : null,
      createTime: itemTime(x) || VP.now(),
      sourceMessageId: x.sourceMessageId || '',
      pinned: !!x.pinned,
      hidden: !!x.hidden
    };
  }
  function specialItemsOf(m) {
    const arr = Array.isArray(m && m.specialMemories) ? m.specialMemories
      : (Array.isArray(m && m.memoryItems) ? m.memoryItems : []);
    return arr.map(normalizeSpecialItem).filter(Boolean);
  }
  function sectionItemsOf(m, key) {
    const arr = Array.isArray(m && m[key]) ? m[key] : [];
    return arr.map(x => normalizeMemoryItem(x, key)).filter(Boolean);
  }
  function sectionsOf(m) {
    const out = {};
    MEMORY_SECTIONS.forEach(s => { out[s.key] = sectionItemsOf(m, s.key); });
    return out;
  }
  /* 四分区读取（组内：置顶优先 → 时间倒序） */
  async function listMemorySections(roleId) {
    const m = await getMemory(roleId);
    const raw = sectionsOf(m), out = {};
    MEMORY_SECTIONS.forEach(s => { out[s.key] = sortMemoryItems(raw[s.key]); });
    return out;
  }
  async function countMemorySections(roleId) {
    const m = await getMemory(roleId);
    const raw = sectionsOf(m), out = {};
    MEMORY_SECTIONS.forEach(s => { out[s.key] = raw[s.key].filter(x => !x.hidden).length; });
    return out;
  }
  /* 分区不合法 / 正文为空 → 直接不写（返回 null），由调用方决定提示与否 */
  async function addMemorySectionItem(roleId, data) {
    const d = data || {};
    const key = isMemorySection(d.section) ? d.section : null;
    if (!key) return null;
    const item = normalizeMemoryItem({ ...d, id: VP.uuid(), createTime: VP.now() }, key);
    if (!item) return null;
    const m = await getMemory(roleId);
    m[key] = [item].concat(sectionItemsOf(m, key));
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
    return item;
  }
  /* 编辑：允许跨分区移动（patch.section 合法时把条目搬到目标分区头部） */
  async function updateMemorySectionItem(roleId, itemId, patch) {
    const m = await getMemory(roleId);
    const p = patch || {};
    let hit = null, fromKey = null;
    MEMORY_SECTIONS.forEach(s => {
      if (hit) return;
      const arr = sectionItemsOf(m, s.key);
      const i = arr.findIndex(x => x.id === itemId);
      if (i >= 0) { fromKey = s.key; hit = arr[i]; }
    });
    if (!hit || !fromKey) return null;
    const toKey = isMemorySection(p.section) ? p.section : fromKey;
    const merged = normalizeMemoryItem({ ...hit, ...p, id: itemId }, toKey);
    if (!merged) return null;
    m[fromKey] = sectionItemsOf(m, fromKey).filter(x => x.id !== itemId);
    if (toKey === fromKey) m[toKey] = sectionItemsOf(m, fromKey).concat([merged]);
    else m[toKey] = [merged].concat(sectionItemsOf(m, toKey));
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
    return merged;
  }
  async function deleteMemorySectionItem(roleId, itemId) {
    const m = await getMemory(roleId);
    let changed = false;
    MEMORY_SECTIONS.forEach(s => {
      const arr = sectionItemsOf(m, s.key);
      if (arr.some(x => x.id === itemId)) {
        m[s.key] = arr.filter(x => x.id !== itemId);
        changed = true;
      }
    });
    if (!changed) return false;
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
    return true;
  }

  /* 三段式写入标记：[[MEMORY: 内容 | 分区 | 标签]]
     - 分区必须是 自身 / 关于用户 / 共同经历 / 关于他人 之一；缺失或越界 → 丢弃，不猜测归类
     - 标签必须是 感动 / 承诺 / 冲突 / 秘密 / 转折 之一；越界 → 保留条目但标签留空
     返回去掉标记后的正文 + 写入统计。 */
  const MEMORY_MARKER_RE = /\[\[\s*MEMORY\s*[:：]([\s\S]*?)\]\]/gi;
  function parseMemoryMarkers(text) {
    const src = String(text == null ? '' : text);
    const added = [], dropped = [];
    const clean = src.replace(MEMORY_MARKER_RE, (whole, body) => {
      const parts = String(body || '').split(/[|｜]/);
      const content = String(parts[0] || '').trim();          // 不再截断到 500 字
      const key = sectionKeyByLabel(parts[1]);
      const tag = tagKeyByLabel(parts[2]);
      if (!content) { dropped.push({ text: '', reason: '内容为空' }); return ''; }
      if (!key) { dropped.push({ text: content, reason: '分区缺失或不在取值范围内' }); return ''; }
      added.push({ text: content, section: key, tag });
      return '';
    });
    return {
      text: clean.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim(),
      added, dropped
    };
  }

  /* 关于他人条目：按内容里出现的通讯联系人名字自动匹配对象
     - 命中唯一联系人 → 自动填 targetId / targetName
     - 命中多个（不同联系人）→ 留空（档案页显示「未指定对象」，由用户手动选择）
     - 未命中 → 留空
     同一联系人的备注与名字都命中时算一个人（取更长的那个名字做匹配）；
     「小明」与「小明子」若是两个不同联系人，属于「命中多个」，一律留空，不做长短名归并。 */
  async function matchRelationTarget(roleId, text) {
    const body = String(text == null ? '' : text);
    const empty = { targetId: '', targetName: '' };
    if (!body.trim()) return empty;
    let roles = [];
    try { roles = await listRoles(); } catch (e) { return empty; }
    const hits = [];
    (roles || []).forEach(r => {
      if (!r || r.id === roleId) return;                 // 不拿自己当「他人」
      const names = [realName(r), r.name, r.remark]
        .filter(Boolean).map(n => String(n).trim()).filter(Boolean);
      const hit = names.filter(n => body.includes(n)).sort((a, b) => b.length - a.length)[0];
      if (hit) hits.push({ role: r, name: hit });         // 每个联系人最多记一条
    });
    if (hits.length !== 1) return empty;
    /* 落库用真名，不写「未命名角色」这类展示占位 */
    return { targetId: hits[0].role.id, targetName: realName(hits[0].role) };
  }

  /* 解析 + 落库（同分区同内容不重复写入）；AI 写入的条目标 isManual=false */
  async function consumeMemoryMarkers(roleId, text) {
    const r = parseMemoryMarkers(text);
    if (!r.added.length) return r;
    const m = await getMemory(roleId);
    const existing = sectionsOf(m);
    for (const it of r.added) {
      const same = (existing[it.section] || []).some(x => x.text.trim() === it.text);
      if (same) continue;
      const data = { section: it.section, tag: it.tag, text: it.text, isManual: false };
      if (it.section === 'relations') {
        const hit = await matchRelationTarget(roleId, it.text);
        data.targetId = hit.targetId;
        data.targetName = hit.targetName;
      }
      await addMemorySectionItem(roleId, data);
      (existing[it.section] = existing[it.section] || []).push({ text: it.text });
    }
    return r;
  }
  /* 列表排序：置顶优先，再按创建时间倒序 */
  function sortMemoryItems(list) {
    return list.slice().sort((a, b) => {
      if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
      return (b.createTime || 0) - (a.createTime || 0);
    });
  }
  /* 首页列表用：一次读出全部记忆行，避免给每个角色都建空记录 */
  async function listCharMemories() { return VP.db.getAll('aiMemories'); }

  async function listMemoryItems(roleId, opts) {
    const m = await getMemory(roleId);
    const all = specialItemsOf(m);
    return sortMemoryItems((opts && opts.includeHidden) ? all : all.filter(x => !x.hidden));
  }
  async function countMemoryItems(roleId) {
    const m = await getMemory(roleId);
    return specialItemsOf(m).filter(x => !x.hidden).length;
  }
  async function addMemoryItem(roleId, data) {
    const m = await getMemory(roleId);
    const item = normalizeSpecialItem({ ...(data || {}), id: VP.uuid(), createTime: VP.now() });
    if (!item) return null;
    m.specialMemories = [item].concat(specialItemsOf(m));
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
    return item;
  }
  async function updateMemoryItem(roleId, itemId, patch) {
    const m = await getMemory(roleId);
    const items = specialItemsOf(m);
    const i = items.findIndex(x => x.id === itemId);
    if (i < 0) return null;
    const next = normalizeSpecialItem({ ...items[i], ...(patch || {}), id: itemId });
    if (!next) return null;
    items[i] = next;
    m.specialMemories = items;
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
    return items[i];
  }
  async function toggleMemoryItemPin(roleId, itemId) {
    const m = await getMemory(roleId);
    const cur = specialItemsOf(m).find(x => x.id === itemId);
    if (!cur) return null;
    return updateMemoryItem(roleId, itemId, { pinned: !cur.pinned });
  }
  async function deleteMemoryItem(roleId, itemId) {
    const m = await getMemory(roleId);
    m.specialMemories = specialItemsOf(m).filter(x => x.id !== itemId);
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
  }
  /* 批量删除（档案页多选）：一次落库，返回实际删除条数 */
  async function deleteMemoryItems(roleId, ids) {
    const want = new Set((Array.isArray(ids) ? ids : []).map(String));
    if (!want.size) return 0;
    const m = await getMemory(roleId);
    const all = specialItemsOf(m);
    const kept = all.filter(x => !want.has(String(x.id)));
    const removed = all.length - kept.length;
    if (!removed) return 0;
    m.specialMemories = kept;
    m.updatedAt = VP.now();
    await VP.db.put('aiMemories', m);
    return removed;
  }

  /* ===== 对话总结生成（分条：每次一条，追加不覆盖） =====
     触发：每轮对话落库后由 flow 调 maybeSummarize；未总结轮数 ≥ summaryTriggerRounds 时生成，
     单次最多纳入 trigger + extra 轮（从游标处顺序取，剩下的留到下次）。
     输入只取 fromMessageId ~ toMessageId 之间的消息，不拼接旧摘要、不重写整段。 */
  const summarizing = new Set();

  async function singleSessionMessages(roleId) {
    const sessions = await VP.db.getAll('chatSessions');
    const s = sessions
      .filter(x => x.aiRoleId === roleId && !x.isGroup)
      .sort((a, b) => (b.lastMessageTime || 0) - (a.lastMessageTime || 0))[0];
    if (!s) return [];
    const all = (await VP.db.getAll('chatMessages')).filter(x => x.sessionId === s.id);
    return all.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }
  function transcriptOf(msgs, roleName) {
    const entries = (VP.flow && VP.flow.readHistory)
      ? VP.flow.readHistory(msgs, {})
      : msgs.map(x => ({ role: x.senderType === 'user' ? 'user' : 'assistant', content: String(x.content || '') }));
    return entries.filter(e => e && e.content)
      .map(e => `${e.role === 'user' ? '用户' : roleName}：${String(e.content).slice(0, 400)}`)
      .join('\n');
  }
  /* 按「一轮 = 一条用户消息 + 其后的回复」取最多 cap 轮，超出部分留给下次 */
  function takeRounds(list, cap) {
    const out = [];
    let rounds = 0;
    for (const msg of list) {
      if (msg.senderType === 'user') {
        if (rounds >= cap) break;
        rounds++;
      }
      out.push(msg);
    }
    return out;
  }
  /* 总结口令：默认四点模板，聚焦「角色 × 用户」，避免写成剧情流水账。
     用户主导模式可在末尾追加自己的要求；四条硬约束始终追加，用户改不掉。 */
  function summaryPrompt(roleName, sceneLabel, instruction) {
    const name = String(roleName || '角色');
    const extra = String(instruction || '').trim().slice(0, 500);
    return `请阅读以下对话记录，为角色「${name}」写一条长期记忆。\n`
      + `场景：${sceneLabel || '线上聊天'}\n`
      + `只写「${name}」与「用户」之间发生的事，按四点输出（某点没有内容就省略该点，不要写空标题）：\n`
      + `1) 发生了什么：两人的互动、话题、共同经历，按时间顺序 2–4 句\n`
      + `2) 用户信息：用户透露的身份、喜好、忌讳、近况（只记明确说过的，不推测）\n`
      + `3) 关系与情绪变化：亲密度、称呼、态度、冲突或和解\n`
      + `4) 约定与未完成：说好要做的事、悬而未决的问题\n`
      + `硬约束：① 只依据给出的对话记录，不编造未发生的事；② 不写心理分析、建议、安慰话术；\n`
      + `③ 不超过 ${SUMMARY_TEXT_MAX} 字；④ 与两人关系无关的第三人信息只保留一句。\n`
      + `要点式、去寒暄、去重复；只输出正文，不要标题、不要前后缀。\n`
      + (extra ? `用户指定的额外要求（优先遵守）：${extra}\n` : '')
      + `\n对话记录：\n`;
  }
  async function generateSummaryText(role, msgs, sceneLabel, opts) {
    /* 总结走「副 API」：全局策略里单独指定了总结方案就用它，否则回落主 API */
    const scheme = await resolveSummaryScheme(role.id);
    if (!scheme) return '';
    const transcript = transcriptOf(msgs, role.name);
    if (!transcript.trim()) return '';
    const res = await VP.ai.callChat({
      scheme,
      messages: [{
        role: 'user',
        content: summaryPrompt(role.name, sceneLabel, (opts || {}).instruction) + transcript
      }],
      aiRoleId: role.id, aiName: role.name,
      purpose: 'summary',         // 日志标记：用量页据此把总结与聊天分开统计
      silentFail: true            // 失败由调用方静默处理，不弹全局错误
    });
    if (!res || !res.ok) return '';
    return String(res.content || '').trim().slice(0, SUMMARY_TEXT_MAX);
  }

  /* ===== 阈值自动总结（线上单聊，按会话独立） =====
     配置与计数放在 chat_setting_{chatId}.autoMem（localStorage），刷新 / 重进保留。
     是否真的自动总结由「记忆模式」决定（auto / user 会跑，off 停）；用户在聊天设置里
     手动拨过开关的以用户为准（touched）。
     调用策略（空闲合并 / 关键事件 / 会话结束 / 本地摘要 / 副 API）由上方的
     memoryStrategy 决定：达到条数只标记 due 并排一个空闲定时器，空闲后统一整理一次；
     失败不静默丢弃 → aiMemories.summaryPending 记区间与退避时间，到点后再试；
     同一区间（fromMessageId + toMessageId）只写一次，绝不重复写 / 重复计费。 */
  const AUTO_MEM_DEFAULT = 30;
  const AUTO_MEM_RETRY_MAX = 3;          // 失败退避档位用满后回到正常阈值再试
  const autoMemBusy = new Set();
  const idleFlushTimers = new Map();
  function normalizeAutoMem(cfg) {
    const c = cfg || {};
    const every = Math.min(200, Math.max(5, Math.round(Number(c.every) || AUTO_MEM_DEFAULT)));
    const pending = Math.max(0, Math.round(Number(c.pending) || 0));
    /* touched：用户在聊天设置里手动拨过这个开关。
       没拨过 → 是否总结由记忆模式决定；拨过 → 以用户的开关为准（关掉即暂停）。
       everyTouched：用户手动改过触发条数，改过就不被全局档位覆盖。 */
    return {
      enabled: c.enabled === true, every, pending, cursor: String(c.cursor || ''), touched: c.touched === true,
      everyTouched: c.everyTouched === true,
      due: c.due === true,               // 已达标，等空闲后统一整理
      dueAt: Math.max(0, Number(c.dueAt) || 0),
      dueReason: String(c.dueReason || ''),
      dueWord: String(c.dueWord || ''),
      retryAt: Math.max(0, Number(c.retryAt) || 0),
      keywordAt: Math.max(0, Number(c.keywordAt) || 0)
    };
  }
  function getAutoMemConfig(chatId) {
    if (!chatId || typeof VP.chatSetting !== 'function') return normalizeAutoMem(null);
    return normalizeAutoMem((VP.chatSetting(chatId) || {}).autoMem);
  }
  function saveAutoMemConfig(chatId, patch) {
    if (!chatId) return normalizeAutoMem(null);
    const next = Object.assign(getAutoMemConfig(chatId), patch || {});
    if (typeof VP.saveChatSetting === 'function') VP.saveChatSetting(chatId, { autoMem: next });
    return next;
  }
  /* 开关切换：开启时以当前最后一条消息为起点重新计数，开启前的消息不补算 */
  async function enableAutoMem(chatId, enabled, every) {
    if (!enabled) return saveAutoMemConfig(chatId, { enabled: false, pending: 0, due: false, touched: true });
    const msgs = await singleSessionMessages(chatId);
    const last = msgs[msgs.length - 1];
    return saveAutoMemConfig(chatId, {
      enabled: true,
      touched: true,
      every: Math.min(200, Math.max(5, Math.round(Number(every) || getAutoMemConfig(chatId).every))),
      pending: 0,
      due: false,
      cursor: last ? last.id : ''
    });
  }

  /* ===== 调用策略读写 ===== */
  function sessionStrategyRaw(chatId) {
    if (!chatId || typeof VP.chatSetting !== 'function') return null;
    const raw = (VP.chatSetting(chatId) || {}).memStrategy;
    return (raw && typeof raw === 'object' && raw.enabled === true) ? raw : null;
  }
  /* 生效策略：单会话覆盖 > 全局。inherit=true 表示没有任何本会话覆盖。 */
  async function memoryStrategyOf(chatId) {
    const s = await getSettings();
    const g = normalizeMemoryStrategy(s.memoryStrategy, MEMORY_STRATEGY_DEFAULT);
    const raw = chatId ? sessionStrategyRaw(chatId) : null;
    if (!raw) return Object.assign({}, g, { inherit: true, mode: '' });
    const merged = normalizeMemoryStrategy(raw, g);
    merged.inherit = false;
    merged.mode = normalizeMemoryMode(raw.mode, '');
    return merged;
  }
  /* 保存策略：不传 chatId = 写全局；传 chatId = 写单会话覆盖（{inherit:true} 恢复跟随） */
  async function saveMemoryStrategy(patch, chatId) {
    const p = Object.assign({}, patch || {});
    if (!chatId) {
      const s = await getSettings();
      const cur = normalizeMemoryStrategy(s.memoryStrategy, MEMORY_STRATEGY_DEFAULT);
      const next = normalizeMemoryStrategy(Object.assign({}, cur, p), MEMORY_STRATEGY_DEFAULT);
      await saveSettings({ memoryStrategy: next });
      return next;
    }
    if (p.inherit) {
      if (typeof VP.saveChatSetting === 'function') VP.saveChatSetting(chatId, { memStrategy: null });
      return memoryStrategyOf(chatId);
    }
    const g = normalizeMemoryStrategy((await getSettings()).memoryStrategy, MEMORY_STRATEGY_DEFAULT);
    const curRaw = sessionStrategyRaw(chatId);
    const base = curRaw ? normalizeMemoryStrategy(curRaw, g) : g;
    const next = normalizeMemoryStrategy(Object.assign({}, base, p), g);
    next.mode = (p.mode !== undefined) ? normalizeMemoryMode(p.mode, '') : normalizeMemoryMode(curRaw && curRaw.mode, '');
    next.enabled = true;
    if (typeof VP.saveChatSetting === 'function') VP.saveChatSetting(chatId, { memStrategy: next });
    return memoryStrategyOf(chatId);
  }
  /* 三档预设：一键写入组合值（单会话层同时把「触发条数」恢复成跟随档位） */
  async function applyMemoryPreset(preset, chatId) {
    const key = MEMORY_PRESETS.indexOf(preset) >= 0 ? preset : 'balanced';
    if (chatId) saveAutoMemConfig(chatId, { everyTouched: false });
    return saveMemoryStrategy(Object.assign({}, MEMORY_PRESET_PATCH[key]), chatId);
  }
  /* 每 100 条消息大约多少次总结请求（页面上给用户看的估算） */
  function memoryCallEstimate(strategy) {
    const st = strategy || MEMORY_STRATEGY_DEFAULT;
    if (st.localDigest) return 0;
    if (st.idleMerge && Number(st.idleMinutes) > 0) return 1;
    return Math.max(1, Math.round(100 / Math.max(5, Number(st.every) || 30)));
  }
  function effectiveEveryOf(chatId, strategy) {
    const cfg = getAutoMemConfig(chatId);
    if (cfg.everyTouched) return cfg.every;
    return (strategy && strategy.every) || MEMORY_STRATEGY_DEFAULT.every;
  }
  /* 关键事件命中：返回命中的关键词（空串 = 未命中 / 开关关闭） */
  function keywordHitOf(text, strategy) {
    const st = strategy || MEMORY_STRATEGY_DEFAULT;
    if (!st.keyword) return '';
    const t = String(text == null ? '' : text);
    if (!t) return '';
    const hit = (st.keywords || []).find(k => k && t.indexOf(k) >= 0);
    return hit || '';
  }

  /* ===== 空闲合并定时器（按会话）===== */
  function clearIdleFlush(roleId) {
    const t = idleFlushTimers.get(roleId);
    if (t) { clearTimeout(t); idleFlushTimers.delete(roleId); }
  }
  function scheduleIdleFlush(roleId, minutes) {
    clearIdleFlush(roleId);
    const ms = Math.max(1, Number(minutes) || 0) * 60000;
    if (!ms) return;
    const t = setTimeout(() => {
      idleFlushTimers.delete(roleId);
      /* 来源按达标原因区分：关键事件 / 空闲合并（用量页要分开显示） */
      const now = getAutoMemConfig(roleId);
      flushSessionMemory(roleId, { reason: now.dueReason === 'keyword' ? 'keyword' : 'idle' })
        .catch(() => { /* 静默：绝不打断聊天 */ });
    }, ms);
    idleFlushTimers.set(roleId, t);
  }

  /* 本地摘要（零调用）：只按规则存「时间 + 谁说了什么」的原文摘录 */
  function localDigestText(role, msgs) {
    const name = (role && role.name) || '角色';
    const d = new Date();
    const p = (x) => String(x).padStart(2, '0');
    const head = `【本地摘要 ${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}】`;
    const tail = (msgs || []).slice(-6).map(m => {
      const who = m.senderType === 'user' ? '用户' : name;
      const txt = String(m.content || '').replace(/\s+/g, ' ').trim().slice(0, 48);
      return txt ? `${who}：${txt}` : '';
    }).filter(Boolean);
    if (!tail.length) return '';
    return `${head}${tail.join('；')}`.slice(0, SUMMARY_TEXT_MAX);
  }

  /* ===== 统一整理入口 =====
     opts.reason: 'count' | 'keyword' | 'idle' | 'end' | 'resume' | 'manual'
     opts.force: 手动「立即整理一次」——忽略本地摘要与退避，一定走模型 */
  async function flushSessionMemory(roleId, opts) {
    const o = opts || {};
    if (!roleId) return null;
    const key = 'chat:' + roleId;
    if (autoMemBusy.has(key)) return null;
    autoMemBusy.add(key);
    try {
      const modeInfo = await memoryModeOf(roleId);
      if (!modeInfo || modeInfo.mode === 'off') return null;
      const role = await getRole(roleId);
      if (!role) return null;
      const strategy = await memoryStrategyOf(roleId);
      const cfg = getAutoMemConfig(roleId);
      /* 退避中：非手动调用一律等到点再试，避免失败后每条消息都打一次接口 */
      if (!o.force && cfg.retryAt && VP.now() < cfg.retryAt) return null;
      const msgs = await singleSessionMessages(roleId);
      let start = 0;
      const cursor = cfg.cursor;
      if (cursor) {
        const i = msgs.findIndex(x => x.id === cursor);
        start = i >= 0 ? i + 1 : msgs.length;
      }
      const win = msgs.slice(start);
      if (!win.length) {
        const last = msgs[msgs.length - 1];
        saveAutoMemConfig(roleId, { pending: 0, due: false, cursor: last ? last.id : '' });
        return null;
      }
      const fromId = win[0].id, toId = win[win.length - 1].id;
      const m = await getMemory(roleId);
      /* 幂等：这个区间已经写成功过 → 只前移游标，不重复写 */
      if (summariesOf(m).some(x => x.fromMessageId === fromId && x.toMessageId === toId)) {
        if (m.summaryPending) {
          m.summaryPending = null;
          m.updatedAt = VP.now();
          await VP.db.put('aiMemories', m);
        }
        saveAutoMemConfig(roleId, { pending: 0, due: false, retryAt: 0, cursor: toId });
        return null;
      }
      const prev = (m.summaryPending && m.summaryPending.toMessageId === toId) ? m.summaryPending : null;
      const useLocal = strategy.localDigest && !o.force;
      const reason = o.reason || (cfg.dueReason || 'count');
      let text = '';
      let calls = 0;
      let source = reason;
      if (useLocal) {
        text = localDigestText(role, win);
        source = 'local';
      } else {
        const instruction = modeInfo.mode === 'user' ? modeInfo.instruction : '';
        text = await generateSummaryText(role, win, '线上聊天', { instruction });
        calls = 1;
      }
      if (!text) {
        /* 失败：写待补跑区间（不静默丢弃），游标不前移，按 30 秒 / 5 分 / 30 分退避 */
        const tries = (prev ? (Number(prev.tries) || 0) : 0) + 1;
        const wait = MEMORY_RETRY_STEPS[Math.min(tries - 1, MEMORY_RETRY_STEPS.length - 1)];
        const retryAt = VP.now() + wait;
        m.summaryPending = {
          fromMessageId: fromId, toMessageId: toId, rounds: win.length, tries,
          at: VP.now(), retryAt, lastError: '总结生成失败（接口未返回内容）', scene: '线上聊天', source
        };
        m.summaryLastError = m.summaryPending.lastError;
        m.updatedAt = VP.now();
        await VP.db.put('aiMemories', m);
        if (tries >= AUTO_MEM_RETRY_MAX) {
          /* 退避档位用满：回到正常阈值，等下一批消息再触发（不再每条都重试） */
          saveAutoMemConfig(roleId, { pending: 0, due: true, dueReason: 'retry', retryAt });
        } else {
          saveAutoMemConfig(roleId, { due: true, dueReason: 'retry', retryAt });
        }
        return null;
      }
      const item = await addSummary(roleId, {
        text,
        fromMessageId: fromId,
        toMessageId: toId,
        scene: '线上聊天',
        manualEdited: false,
        source,
        calls
      });
      const cur = await getMemory(roleId);
      cur.summaryPending = null;
      cur.summaryLastAt = VP.now();
      cur.summaryLastError = '';
      cur.updatedAt = VP.now();
      await VP.db.put('aiMemories', cur);
      /* 总结期间新到的消息继续累计，避免计数被清零丢失 */
      let pending = 0;
      try {
        const latest = await singleSessionMessages(roleId);
        const li = latest.findIndex(x => x.id === toId);
        if (li >= 0) pending = latest.length - li - 1;
      } catch (e) { pending = 0; }
      clearIdleFlush(roleId);
      saveAutoMemConfig(roleId, { pending, due: false, dueReason: '', dueWord: '', retryAt: 0, cursor: toId });
      return item;
    } catch (e) {
      return null;
    } finally {
      autoMemBusy.delete(key);
    }
  }

  /* 每条单聊新增消息调用一次（用户 / Char 各算一条） */
  async function autoMemoryTickChat(roleId, opts) {
    if (!roleId) return null;
    /* 记忆模式：off 不再自动生成（已有记忆保留）；user 用自定义指令，auto 用默认四点模板 */
    const modeInfo = await memoryModeOf(roleId);
    if (!modeInfo || modeInfo.mode === 'off') return null;
    const cfg = getAutoMemConfig(roleId);
    /* 用户在聊天设置里明确关掉 → 尊重用户（没拨过开关的按记忆模式走） */
    if (cfg.touched && !cfg.enabled) return null;
    const strategy = await memoryStrategyOf(roleId);
    const text = String((opts && opts.text) || '');
    /* 关键事件：命中关键词后标记待整理并排一个 1 分钟的短定时器
       （先等这一轮的回复落库，避免只总结一句话；10 分钟内不重复触发） */
    const word = keywordHitOf(text, strategy);
    if (word && (!cfg.keywordAt || VP.now() - cfg.keywordAt > MEMORY_KEYWORD_COOLDOWN)) {
      saveAutoMemConfig(roleId, {
        keywordAt: VP.now(),
        due: true,
        dueReason: 'keyword',
        dueWord: word,
        dueAt: cfg.due ? (cfg.dueAt || VP.now()) : VP.now()
      });
      scheduleIdleFlush(roleId, 1);
      return null;
    }
    const every = effectiveEveryOf(roleId, strategy);
    const counter = cfg.pending + 1;
    if (!cfg.due && counter < every) {
      saveAutoMemConfig(roleId, { pending: counter });
      return null;
    }
    /* 达标：只标记待整理，等空闲 / 会话结束再真正调用 */
    saveAutoMemConfig(roleId, {
      pending: counter,
      due: true,
      dueAt: cfg.due ? (cfg.dueAt || VP.now()) : VP.now(),
      dueReason: cfg.due ? (cfg.dueReason || 'count') : 'count'
    });
    if (strategy.idleMerge && Number(strategy.idleMinutes) > 0) {
      scheduleIdleFlush(roleId, strategy.idleMinutes);
      return null;
    }
    return flushSessionMemory(roleId, { reason: 'count' });
  }

  /* 手动「立即整理一次」：忽略本地摘要与退避，一定走模型（页面按钮用） */
  async function flushMemoryNow(roleId) {
    return flushSessionMemory(roleId, { reason: 'manual', force: true });
  }

  /* 会话结束 / 退到后台：把还在「待整理」的会话补一条（受 strategy.sessionEnd 控制） */
  async function flushMemoryOnLeave() {
    if (typeof VP.chatSetting !== 'function') return;
    const ids = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (k.indexOf('chat_setting_') === 0) ids.push(k.slice('chat_setting_'.length));
      }
    } catch (e) { return; }
    for (const id of ids) {
      try {
        const cfg = getAutoMemConfig(id);
        if (!cfg.due || cfg.touched && !cfg.enabled) continue;
        const strategy = await memoryStrategyOf(id);
        if (!strategy.sessionEnd) continue;
        await flushSessionMemory(id, { reason: 'end' });
      } catch (e) { /* 单个会话失败不影响其它会话 */ }
    }
  }

  /* 启动补跑：上次退出时还没整理的会话，空闲时间已过就补上（不重复调用） */
  async function memoryResumeFlush() {
    if (typeof VP.chatSetting !== 'function') return;
    const ids = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (k.indexOf('chat_setting_') === 0) ids.push(k.slice('chat_setting_'.length));
      }
    } catch (e) { return; }
    for (const id of ids) {
      try {
        const cfg = getAutoMemConfig(id);
        if (!cfg.due) continue;
        if (cfg.touched && !cfg.enabled) continue;
        const strategy = await memoryStrategyOf(id);
        const idleMs = (Number(strategy.idleMinutes) || 0) * 60000;
        if (strategy.idleMerge && idleMs > 0 && cfg.dueAt && (VP.now() - cfg.dueAt) < idleMs) {
          scheduleIdleFlush(id, strategy.idleMinutes);   // 还没到空闲时长：重新排定时器
          continue;
        }
        await flushSessionMemory(id, { reason: 'resume' });
      } catch (e) { /* 单个会话失败不影响其它会话 */ }
    }
  }

  /* ===== 记忆模式：读取（全局默认 + 单角色覆盖）与保存 =====
     优先级：单角色 summaryMode > 全局 settings.memoryMode > 默认 auto。
     自定义总结指令同理（角色级优先，其次全局），只在 user 模式生效。 */
  async function memoryModeOf(roleOrId) {
    const role = (typeof roleOrId === 'string') ? await getRole(roleOrId) : roleOrId;
    const s = await getSettings();
    const roleMode = role ? normalizeMemoryMode(role.summaryMode, '') : '';
    const roleIns = role ? String(role.summaryInstruction || '').trim() : '';
    /* 单会话覆盖（chat_setting_{chatId}.memStrategy.mode）优先级最高：
       聊天信息 →「记忆设置 · 本会话」里选的模式只影响这个会话，不动角色档案 */
    const sessMode = role ? normalizeMemoryMode((sessionStrategyRaw(role.id) || {}).mode, '') : '';
    return {
      mode: sessMode || roleMode || normalizeMemoryMode(s.memoryMode, 'auto'),
      source: sessMode ? 'session' : (roleMode ? 'role' : 'global'),
      instruction: roleIns || String(s.memoryInstruction || '').trim()
    };
  }
  /* 保存模式：不传 roleId = 写全局默认；传 roleId = 写单角色覆盖（mode='' 恢复继承） */
  async function saveMemoryMode(patch) {
    const p = patch || {};
    if (p.roleId) {
      const role = await getRole(p.roleId);
      if (!role) return null;
      const next = {};
      if (p.mode !== undefined) next.summaryMode = normalizeMemoryMode(p.mode, '');
      if (p.instruction !== undefined) next.summaryInstruction = clipMultiline(p.instruction, 500);
      return updateRole(p.roleId, next);
    }
    const s = {};
    if (p.mode !== undefined) s.memoryMode = normalizeMemoryMode(p.mode, 'auto');
    if (p.instruction !== undefined) s.memoryInstruction = clipMultiline(p.instruction, 500);
    return saveSettings(s);
  }
  /* 记忆体检卡数据：当前模式 / 未总结条数 / 最近总结 / 最近失败 / 待补跑 */
  async function memoryHealth(roleId) {
    const info = await memoryModeOf(roleId);
    const cfg = getAutoMemConfig(roleId);
    const strategy = await memoryStrategyOf(roleId);
    const m = await getMemory(roleId);
    const list = summariesOf(m);
    const cursor = cfg.cursor || lastSummarizedId(list);
    let unsummarized = 0;
    try {
      const msgs = await singleSessionMessages(roleId);
      if (!cursor) unsummarized = msgs.length;
      else {
        const i = msgs.findIndex(x => x.id === cursor);
        unsummarized = i >= 0 ? msgs.length - i - 1 : msgs.length;
      }
    } catch (e) { unsummarized = 0; }
    const last = list.length ? list[list.length - 1] : null;
    return {
      mode: info.mode, source: info.source, instruction: info.instruction,
      every: effectiveEveryOf(roleId, strategy),
      strategy,
      estimate: memoryCallEstimate(strategy),
      due: cfg.due,
      dueReason: cfg.dueReason,
      retryAt: cfg.retryAt,
      paused: info.mode === 'off' || (cfg.touched && !cfg.enabled),
      unsummarized,
      count: list.length,
      lastAt: Number(m.summaryLastAt) || (last ? last.createTime : 0),
      lastError: String(m.summaryLastError || ''),
      pending: m.summaryPending || null
    };
  }

  /* 按轮数触发（备用入口，当前发送链走 autoMemoryTickChat）：
     达到触发轮数就生成一条追加到末尾；off 模式不生成；失败静默、绝不写半条。 */
  async function maybeSummarize(roleId) {
    if (!roleId || summarizing.has(roleId)) return null;
    summarizing.add(roleId);
    try {
      const modeInfo = await memoryModeOf(roleId);
      if (!modeInfo || modeInfo.mode === 'off') return null;
      const role = await getRole(roleId);
      if (!role) return null;
      const trigger = Math.max(1, Math.round(Number(role.summaryTriggerRounds) || SUMMARY_TRIGGER_DEFAULT));
      const extraRaw = Number(role.summaryExtraRounds);
      const extra = isFinite(extraRaw) && extraRaw >= 0 ? Math.round(extraRaw) : SUMMARY_EXTRA_DEFAULT;
      const m = await getMemory(roleId);
      const cursor = lastSummarizedId(summariesOf(m));
      const msgs = await singleSessionMessages(roleId);
      if (!msgs.length) return null;
      let start = 0;
      if (cursor) {
        const i = msgs.findIndex(x => x.id === cursor);
        start = i >= 0 ? i + 1 : msgs.length;    // 游标已失效 → 本轮不重复总结
      }
      const rest = msgs.slice(start);
      const rounds = rest.filter(x => x.senderType === 'user').length;
      if (rounds < trigger) return null;
      const win = takeRounds(rest, trigger + extra);
      if (!win.length) return null;
      const text = await generateSummaryText(role, win, undefined, {
        instruction: modeInfo.mode === 'user' ? modeInfo.instruction : ''
      });
      if (!text) return null;                     // 生成失败：静默，不写半条
      return await addSummary(roleId, {
        text,
        fromMessageId: win[0].id,
        toMessageId: win[win.length - 1].id,
        manualEdited: false
      });
    } catch (e) {
      return null;                                // 静默：绝不打断聊天
    } finally {
      summarizing.delete(roleId);
    }
  }

  /* 单独重新生成某一条：只取它自己的覆盖区间；成功后状态回到「自动生成」 */
  async function regenerateSummary(roleId, summaryId) {
    const role = await getRole(roleId);
    if (!role) throw new Error('角色不存在');
    const item = (await listSummaries(roleId)).find(x => x.id === summaryId);
    if (!item) throw new Error('这条总结不存在');
    if (!item.fromMessageId || !item.toMessageId) throw new Error('这条总结没有记录覆盖区间，无法重新生成');
    const msgs = await singleSessionMessages(roleId);
    const i = msgs.findIndex(x => x.id === item.fromMessageId);
    const j = msgs.findIndex(x => x.id === item.toMessageId);
    if (i < 0 || j < i) throw new Error('这段覆盖区间的聊天记录已不存在');
    /* 重新生成同样遵守当前记忆模式：user 模式按用户的自定义指令重写 */
    const modeInfo = await memoryModeOf(roleId);
    const text = await generateSummaryText(role, msgs.slice(i, j + 1), item.scene || undefined, {
      instruction: (modeInfo && modeInfo.mode === 'user') ? modeInfo.instruction : ''
    });
    if (!text) throw new Error('生成失败，请检查 API 配置或稍后重试');
    return updateSummary(roleId, summaryId, { text, manualEdited: false });
  }

  /* 兼容旧入口：对最后一条有区间的总结重新生成 */
  async function regenerateMemorySummary(roleId) {
    const list = await listSummaries(roleId);
    const last = list.slice().reverse().find(x => x.fromMessageId && x.toMessageId);
    if (!last) throw new Error('还没有可重新生成的总结');
    return regenerateSummary(roleId, last.id);
  }

  /* 兼容旧入口：手动写入 = 追加一条「已手动修改」的总结，不动已有条目 */
  async function saveMemoryManual(roleId, content) {
    const text = String(content == null ? '' : content).trim();
    if (!text) return clearSummaries(roleId);
    return addSummary(roleId, { text, fromMessageId: '', toMessageId: '', manualEdited: true });
  }

  /* ================= 世界书（两层：书 → 条目） =================
     书：仍在 worldTreeRules 表里（一行一本），Char 绑定到的就是「书 id」，
         所以 worldBookIds / disabledGlobalIds 无需迁移。
     条目：新表 worldBookEntries（DB v11），多对一挂 bookId。
     注入顺序：先由「挂载位置」决定位置（位置之间互不比较数值），
         同一位置内按「顺序」降序（数值大优先），数值相同按创建时间升序。 */
  const BOOK_TITLE_MAX = 60, BOOK_INTRO_MAX = 300, BOOK_CONTENT_MAX = 8000;
  const ENTRY_NAME_MAX = 60, ENTRY_CONTENT_MAX = 4000;

  /* 挂载位置白名单：数组顺序 = 注入位置上从早到晚 */
  const ENTRY_POSITIONS = [
    { key: 'beforeRole',    label: '角色设定前' },
    { key: 'afterRole',     label: '角色设定后' },
    { key: 'beforeExample', label: '示例对话前' },
    { key: 'afterExample',  label: '示例对话后' },
    { key: 'beforeMemory',  label: '记忆前' },
    { key: 'afterMemory',   label: '记忆后' },
    { key: 'chatLog',       label: '插入聊天记录' }
  ];
  const POSITION_INDEX = {}, POSITION_LABEL = {};
  ENTRY_POSITIONS.forEach((p, i) => { POSITION_INDEX[p.key] = i; POSITION_LABEL[p.key] = p.label; });
  const positionLabel = (k) => POSITION_LABEL[k] || POSITION_LABEL.afterRole;

  function toInt(v, def, min, max) {
    const n = Number(v);
    if (!isFinite(n)) return def;
    return Math.max(min, Math.min(max, Math.round(n)));
  }

  /* 老数据只有 ruleText（旧版「一本书 = 一段规则」）：
     这里把 ruleText 当作书级内容文本，标题缺失时用内容首句派生，升级后无需手工整理。 */
  function titleFromContent(content) {
    const t = String(content || '').replace(/\s+/g, ' ').trim();
    if (!t) return '未命名世界书';
    return t.length > 18 ? t.slice(0, 18) + '…' : t;
  }
  function normalizeBook(b) {
    const content = String(b.content != null ? b.content : (b.ruleText || '')).slice(0, BOOK_CONTENT_MAX);
    const out = {
      ...b,
      title: String(b.title || '').trim().slice(0, BOOK_TITLE_MAX) || titleFromContent(content),
      intro: String(b.intro == null ? '' : b.intro).trim().slice(0, BOOK_INTRO_MAX),
      content,
      isGlobal: typeof b.isGlobal === 'boolean' ? b.isGlobal : b.scope === 'global',
      enable: b.enable !== false,
      /* 兼容字段：旧版本 / 角色档案导出仍按 ruleText 读；scope 仅为旧数据保留 */
      ruleText: content,
      scope: b.scope || 'global',
      bindAiRoleId: b.bindAiRoleId || null
    };
    /* 界面上的临时字段与导出内嵌条目都不落库 */
    delete out.entryCount;
    delete out.entries;
    return out;
  }
  function normalizeEntry(e) {
    return {
      ...e,
      name: String(e.name || '').trim().slice(0, ENTRY_NAME_MAX) || '未命名条目',
      content: String(e.content || '').slice(0, ENTRY_CONTENT_MAX),
      position: POSITION_INDEX[e.position] == null ? 'afterRole' : e.position,
      depth: toInt(e.depth, 4, 0, 99),
      order: toInt(e.order, 50, 0, 100),
      keys: String(e.keys || '').trim(),
      constant: !!e.constant,
      enable: e.enable !== false
    };
  }
  /* 条目排序：位置先后 → 顺序降序（大优先）→ 创建时间升序 */
  function entryCompare(a, b) {
    const pa = POSITION_INDEX[a.position] == null ? 1 : POSITION_INDEX[a.position];
    const pb = POSITION_INDEX[b.position] == null ? 1 : POSITION_INDEX[b.position];
    if (pa !== pb) return pa - pb;
    if (b.order !== a.order) return b.order - a.order;
    return (a.createdAt || 0) - (b.createdAt || 0);
  }

  /* ---- 书 ---- */
  async function listBooks() {
    return (await VP.db.getAll('worldTreeRules'))
      .map(normalizeBook)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }
  /* 管理页用：带条目数量 */
  async function listBooksWithCount() {
    const [books, entries] = await Promise.all([listBooks(), VP.db.getAll('worldBookEntries')]);
    const count = new Map();
    (entries || []).forEach(e => count.set(e.bookId, (count.get(e.bookId) || 0) + 1));
    return books.map(b => ({ ...b, entryCount: count.get(b.id) || 0 }));
  }
  async function getBook(id) {
    if (!id) return null;
    const row = await VP.db.get('worldTreeRules', id);
    return row ? normalizeBook(row) : null;
  }
  async function saveBook(book) {
    const row = normalizeBook(book);
    row.updatedAt = VP.now();
    if (!row.createdAt) row.createdAt = VP.now();
    await VP.db.put('worldTreeRules', row);
    return row;
  }
  async function newBook(data) {
    return saveBook({ ...(data || {}), id: VP.uuid(), createdAt: 0 });
  }
  /* 删书连带删条目（不做全局扫描，避免误删别的书的条目） */
  async function deleteBook(id) {
    const entries = await VP.db.getAll('worldBookEntries');
    for (const e of entries) if (e.bookId === id) await VP.db.del('worldBookEntries', e.id);
    await VP.db.del('worldTreeRules', id);
  }
  /* 清理所属书已不存在的孤儿条目（删角色会连带删掉它的专属书） */
  async function purgeOrphanEntries() {
    const [books, entries] = await Promise.all([VP.db.getAll('worldTreeRules'), VP.db.getAll('worldBookEntries')]);
    const ids = new Set((books || []).map(b => b.id));
    let removed = 0;
    for (const e of (entries || [])) {
      if (!ids.has(e.bookId)) { await VP.db.del('worldBookEntries', e.id); removed++; }
    }
    return removed;
  }

  /* ---- 条目 ---- */
  async function listEntries(bookId) {
    return (await VP.db.getAll('worldBookEntries'))
      .filter(e => e.bookId === bookId)
      .map(normalizeEntry)
      .sort(entryCompare);
  }
  async function getEntry(id) {
    const row = await VP.db.get('worldBookEntries', id);
    return row ? normalizeEntry(row) : null;
  }
  async function saveEntry(entry) {
    const row = normalizeEntry(entry);
    row.updatedAt = VP.now();
    if (!row.createdAt) row.createdAt = VP.now();
    await VP.db.put('worldBookEntries', row);
    return row;
  }
  async function newEntry(bookId, data) {
    return saveEntry({ ...(data || {}), id: VP.uuid(), bookId, createdAt: 0 });
  }
  async function deleteEntry(id) { await VP.db.del('worldBookEntries', id); }

  /* 旧接口别名：保持其它模块（角色档案导入导出、旧页面）继续可用 */
  async function listRules() { return listBooks(); }
  async function saveRule(rule) { return saveBook(rule); }
  /* 是否「全局世界书」：所有 Char 默认读取。
     老数据没有 isGlobal 字段时，全局规则（scope='global'）视为全局书，行为与升级前一致。 */
  function isGlobalBook(rule) {
    if (!rule) return false;
    if (typeof rule.isGlobal === 'boolean') return rule.isGlobal;
    return rule.scope === 'global';
  }

  /* 旧版「勾选全部全局」哨兵值，只用于老数据回退 */
  const GLOBAL_BOOK_KEY = '__global__';

  /* 某角色是否读取这本书（仅用于 UI 回显，注入以 effectiveRules 为准）：
     新模型 → 全局书看 disabledGlobalIds，其余书看 worldBookIds；
     老模型 → 按 worldTreeId 推导（勾了就按勾选，没勾 = 全局 + 自己的专属）。 */
  function bookSelected(role, book) {
    if (!book) return false;
    const hasNew = !!role && (Array.isArray(role.worldBookIds) || Array.isArray(role.disabledGlobalIds));
    if (hasNew) {
      return isGlobalBook(book)
        ? (role.disabledGlobalIds || []).indexOf(book.id) < 0
        : (role.worldBookIds || []).indexOf(book.id) >= 0;
    }
    /* 新建角色：全局书默认全部勾选 */
    if (!role) return isGlobalBook(book);
    const picked = Array.isArray(role.worldTreeId) ? role.worldTreeId : [];
    if (picked.length) {
      return picked.indexOf(book.id) >= 0 || (picked.indexOf(GLOBAL_BOOK_KEY) >= 0 && isGlobalBook(book));
    }
    return isGlobalBook(book) || (book.scope === 'role' && book.bindAiRoleId === role.id);
  }

  /* 由「编辑页勾选结果」反推两个字段：
     非全局书被勾选 → worldBookIds；全局书被取消 → disabledGlobalIds。 */
  function booksPatch(books, checkedIds) {
    const set = new Set(Array.isArray(checkedIds) ? checkedIds : []);
    const list = Array.isArray(books) ? books : [];
    return {
      worldBookIds: list.filter(r => !isGlobalBook(r) && set.has(r.id)).map(r => r.id),
      disabledGlobalIds: list.filter(r => isGlobalBook(r) && !set.has(r.id)).map(r => r.id)
    };
  }

  /* 新建书：兼容旧调用（ruleText / priority / scope 字段仍可传入） */
  async function newRule(data) {
    const scope = (data && data.scope) || 'global';
    return newBook({
      title: (data && data.title) || '',
      intro: (data && data.intro) || '',
      content: (data && (data.content != null ? data.content : data.ruleText)) || '',
      scope, bindAiRoleId: scope === 'role' ? (data.bindAiRoleId || null) : null,
      /* 未显式指定 → 通用书默认全局，角色专属默认不是 */
      isGlobal: data && data.isGlobal !== undefined ? !!data.isGlobal : scope === 'global',
      enable: !data || data.enable !== false
    });
  }

  /* 某角色实际读取的世界书（绑定判定，字段与旧版完全一致）：
     ① 绑定总开关关闭 → 一本都不注入；
     ② 新模型：全部「是全局书且未被该 Char 取消」的书 + worldBookIds 里勾选的书；
     ③ 老模型（无 worldBookIds / disabledGlobalIds）：沿用「勾选优先，未勾选 = 专属 + 全局」。 */
  async function effectiveBooks(roleId) {
    const role = await getRole(roleId);
    if (role && role.worldTreeEnabled === false) return [];
    const books = (await listBooks()).filter(b => b.enable);
    const hasNew = !!role && (Array.isArray(role.worldBookIds) || Array.isArray(role.disabledGlobalIds));
    if (hasNew) {
      const picked = new Set(role.worldBookIds || []);
      const disabled = new Set(role.disabledGlobalIds || []);
      return books.filter(b => isGlobalBook(b) ? !disabled.has(b.id) : picked.has(b.id));
    }
    const picked = (role && Array.isArray(role.worldTreeId)) ? role.worldTreeId : [];
    if (picked.length) {
      const set = new Set(picked);
      const withGlobal = set.has(GLOBAL_BOOK_KEY);
      return books.filter(b => set.has(b.id) || (withGlobal && isGlobalBook(b)));
    }
    return books.filter(b => isGlobalBook(b) || (b.scope === 'role' && b.bindAiRoleId === roleId));
  }

  /* 旧接口：返回书 + 兼容字段（ruleText / priority），只给「生效数量」这类展示用 */
  async function effectiveRules(roleId) {
    return (await effectiveBooks(roleId)).map(b => ({ ...b, ruleText: b.content, priority: 50 }));
  }

  /* 触发词匹配：常驻 → 直接生效；有关键词 → 命中任一即生效；
     既非常驻也没关键词 → 视为常驻（否则建了条目却永远不生效，属于反直觉行为）。 */
  function splitKeys(raw) {
    return String(raw || '').split(/[,，\n]/).map(s => s.trim()).filter(Boolean);
  }
  function entryTriggered(entry, scanText) {
    if (entry.constant) return true;
    const keys = splitKeys(entry.keys);
    if (!keys.length) return true;
    const text = String(scanText || '').toLowerCase();
    return keys.some(k => text.indexOf(k.toLowerCase()) >= 0);
  }

  /* 某角色本轮实际注入的条目，按挂载位置分组：
     { books, groups: { beforeRole:[], …, chatLog:[] } }，组内已按 entryCompare 排序。
     scanText = 用于触发词匹配的文本（最近几条对话 + 用户这句话）。 */
  async function effectiveEntryGroups(roleId, scanText) {
    const books = await effectiveBooks(roleId);
    const groups = {};
    ENTRY_POSITIONS.forEach(p => groups[p.key] = []);
    if (!books.length) return { books, groups };
    const bookMap = new Map(books.map(b => [b.id, b]));
    const all = await VP.db.getAll('worldBookEntries');
    (all || []).forEach(raw => {
      const book = bookMap.get(raw.bookId);
      if (!book) return;                     // 书未被该 Char 读取 / 已停用 → 整本不注入
      const e = normalizeEntry(raw);
      if (!e.enable) return;
      if (!entryTriggered(e, scanText)) return;
      groups[e.position].push({ ...e, bookId: book.id, bookTitle: book.title });
    });
    Object.keys(groups).forEach(k => groups[k].sort(entryCompare));
    return { books, groups };
  }

  async function exportWorldTree() {
    const [books, entries] = await Promise.all([listBooks(), VP.db.getAll('worldBookEntries')]);
    const list = (entries || []).map(normalizeEntry);
    return {
      app: 'VirtualPhoneAIWorld', type: 'worldBook', version: '2.0.0', exportedAt: VP.now(),
      books: books.map(b => ({
        id: b.id, title: b.title, intro: b.intro, content: b.content,
        isGlobal: b.isGlobal, enable: b.enable, createdAt: b.createdAt,
        entries: list.filter(e => e.bookId === b.id).sort(entryCompare)
      })),
      /* 兼容旧版本导入：把「书名 + 书级内容」压成旧 rules 结构 */
      rules: books.map(b => ({
        id: b.id, title: b.title, ruleText: b.content, priority: 50,
        scope: b.scope || 'global', isGlobal: b.isGlobal, enable: b.enable, createdAt: b.createdAt
      }))
    };
  }

  /* 导入：新格式（books[] 内嵌 entries）直接建书建条目；
     旧格式（rules[]）每条规则落成一本只有书级内容的世界书。
     返回 { books, entries } 计数。 */
  async function importWorldTree(json) {
    let obj;
    try { obj = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { throw new Error('不是合法 JSON 文件'); }
    const bookList = Array.isArray(obj) ? null
      : (obj && Array.isArray(obj.books) ? obj.books : null);
    let bookCount = 0, entryCount = 0;

    if (bookList) {
      for (const raw of bookList) {
        if (!raw || typeof raw !== 'object') continue;
        const book = await newBook({
          title: raw.title || '',
          intro: raw.intro || '',
          content: raw.content || '',
          isGlobal: raw.isGlobal !== undefined ? !!raw.isGlobal : (raw.scope === 'global'),
          enable: raw.enable !== false,
          scope: raw.scope || 'global',
          bindAiRoleId: raw.bindAiRoleId || null
        });
        bookCount++;
        const entries = Array.isArray(raw.entries) ? raw.entries : [];
        for (const e of entries) {
          if (!e || !e.content) continue;
          await newEntry(book.id, {
            name: e.name || '',
            content: e.content,
            position: e.position,
            depth: e.depth,
            order: e.order,
            keys: e.keys || (Array.isArray(e.keywords) ? e.keywords.join(',') : ''),
            constant: !!e.constant,
            enable: e.enable !== false,
            createdAt: e.createdAt || 0
          });
          entryCount++;
        }
      }
      if (!bookCount) throw new Error('文件中没有可导入的世界书');
      return { books: bookCount, entries: entryCount };
    }

    const rules = obj && Array.isArray(obj.rules) ? obj.rules : null;
    if (!rules) throw new Error('文件中未找到世界书数据');
    for (const r of rules) {
      if (!r) continue;
      const content = String(r.content != null ? r.content : (r.ruleText || '')).slice(0, BOOK_CONTENT_MAX);
      const title = String(r.title || '').trim();
      if (!content && !title) continue;
      await newBook({
        title, content,
        intro: r.intro || '',
        isGlobal: r.isGlobal !== undefined ? !!r.isGlobal : (r.scope || 'global') === 'global',
        enable: r.enable !== false,
        scope: r.scope || 'global',
        bindAiRoleId: r.bindAiRoleId || null
      });
      bookCount++;
    }
    return { books: bookCount, entries: 0 };
  }

  /* ================= 好友关系（互相介绍） ================= */
  async function listRelations() { return VP.db.getAll('aiFriendRelations'); }

  async function introduce(aId, bId, scene) {
    if (aId === bId) throw new Error('不能介绍角色和自己认识');
    const roles = await listRoles();
    const a = roles.find(r => r.id === aId), b = roles.find(r => r.id === bId);
    if (!a || !b) throw new Error('角色不存在');
    const rels = await listRelations();
    if (rels.some(r => r.relationStatus === 'active' &&
      ((r.aiRoleAId === aId && r.aiRoleBId === bId) || (r.aiRoleAId === bId && r.aiRoleBId === aId)))) {
      throw new Error(`${a.name} 与 ${b.name} 已经互相介绍过了`);
    }
    await VP.db.put('aiFriendRelations', {
      id: VP.uuid(), aiRoleAId: aId, aiRoleBId: bId, relationStatus: 'active',
      note: scene || '', createdAt: VP.now(), revokedAt: null
    });
    const stamp = VP.fmtFull(VP.now()).slice(0, 16);
    await appendMemory(aId, `我认识了「${b.name}」，场景：${scene || '（未备注）'}。这是用户介绍认识的，此后可以看到对方的朋友圈。`);
    await appendMemory(bId, `我认识了「${a.name}」，场景：${scene || '（未备注）'}。这是用户介绍认识的，此后可以看到对方的朋友圈。`);
    return true;
  }

  async function revoke(relationId) {
    const rels = await listRelations();
    const rel = rels.find(r => r.id === relationId);
    if (!rel) return;
    rel.relationStatus = 'revoked';
    rel.revokedAt = VP.now();
    await VP.db.put('aiFriendRelations', rel);
    const roles = await listRoles();
    const a = roles.find(r => r.id === rel.aiRoleAId), b = roles.find(r => r.id === rel.aiRoleBId);
    if (a) await appendMemory(a.id, `我与「${b ? b.name : '某角色'}」的好友关系已解除。`);
    if (b) await appendMemory(b.id, `我与「${a ? a.name : '某角色'}」的好友关系已解除。`);
  }

  async function areFriends(aId, bId) {
    const rels = await listRelations();
    return rels.some(r => r.relationStatus === 'active' &&
      ((r.aiRoleAId === aId && r.aiRoleBId === bId) || (r.aiRoleAId === bId && r.aiRoleBId === aId)));
  }

  /* ================= 关系网外部节点 + 双端关系 ================= */
  /* 外部节点：在角色生活里存在、但不建通讯联系人的人物。
     存储 externalNodes:[{ id, name, note, linkContactId }]，与 aiRoles 完全解耦，
     因此它不会出现在通讯列表、不可发起聊天（这两处只读 aiRoles）。
     关系行仍然放在 aiFriendRelations，端点用 endA/endB:[{type:'contact'|'external', id}]；
     老数据没有 endA/endB 时由 relationEndpoints() 从 aiRoleAId/aiRoleBId 推出，读路径统一。 */
  const EXT_NAME_MAX = 24;
  function normalizeExternalNode(n) {
    const o = { ...(n || {}) };
    o.id = String(o.id || VP.uuid());
    o.name = clipText(o.name, EXT_NAME_MAX, '外部人物');
    o.note = clipText(o.note, 60, '');
    o.linkContactId = o.linkContactId ? String(o.linkContactId) : null;
    o.createdAt = o.createdAt || VP.now();
    return o;
  }
  async function listExternalNodes() {
    return (await VP.db.getAll('externalNodes')).map(normalizeExternalNode);
  }
  async function saveExternalNode(node) {
    const n = normalizeExternalNode(node);
    await VP.db.put('externalNodes', n);
    return n;
  }
  /* 关系行的两个端点（新结构优先，老数据回落 aiRoleAId/aiRoleBId） */
  function relationEndpoints(rel) {
    const ok = (e) => e && (e.type === 'contact' || e.type === 'external') && e.id;
    if (rel && ok(rel.endA) && ok(rel.endB)) {
      return [{ type: rel.endA.type, id: String(rel.endA.id) }, { type: rel.endB.type, id: String(rel.endB.id) }];
    }
    return [{ type: 'contact', id: rel ? rel.aiRoleAId : null }, { type: 'contact', id: rel ? rel.aiRoleBId : null }];
  }
  const endpointKey = (e) => e.type + ':' + e.id;

  async function relate(endA, endB, note, extra) {
    if (!endA || !endB || !endA.id || !endB.id) throw new Error('请选择关系两端的两个人');
    if (endpointKey(endA) === endpointKey(endB)) throw new Error('两端不能是同一个人');
    const rels = await listRelations();
    const kA = endpointKey(endA), kB = endpointKey(endB);
    if (rels.some(r => r.relationStatus === 'active' &&
      relationEndpoints(r).map(endpointKey).sort().join('|') === [kA, kB].sort().join('|'))) {
      throw new Error('这两个人已经连过关系了');
    }
    const row = {
      id: VP.uuid(),
      endA: { type: endA.type, id: String(endA.id) },
      endB: { type: endB.type, id: String(endB.id) },
      /* 兼容通讯模块：两端都是联系人才写角色 id，外部端点留空（areFriends 只查角色 id） */
      aiRoleAId: endA.type === 'contact' ? endA.id : null,
      aiRoleBId: endB.type === 'contact' ? endB.id : null,
      relationStatus: 'active', note: clipText(note, 60, ''),
      ...relationMetaPatch(extra),
      createdAt: VP.now(), revokedAt: null
    };
    await VP.db.put('aiFriendRelations', row);
    return row;
  }

  /* 转为联系人：把某端点整体换成新端点（external:xx → contact:yy），关系线自动重定向 */
  async function replaceRelationEndpoint(from, to) {
    const rels = await listRelations();
    let n = 0;
    for (const r of rels) {
      const eps = relationEndpoints(r);
      if (!eps.some(e => e.type === from.type && e.id === from.id)) continue;
      const next = eps.map(e => (e.type === from.type && e.id === from.id) ? { type: to.type, id: String(to.id) } : e);
      r.endA = next[0];
      r.endB = next[1];
      r.aiRoleAId = next[0].type === 'contact' ? next[0].id : null;
      r.aiRoleBId = next[1].type === 'contact' ? next[1].id : null;
      await VP.db.put('aiFriendRelations', r);
      n++;
    }
    return n;
  }

  /* 清理孤立节点：没有任何连线、也没有关联联系人的外部节点 */
  async function cleanupOrphanExternalNodes() {
    const [nodes, rels] = await Promise.all([listExternalNodes(), listRelations()]);
    const used = new Set();
    rels.filter(r => r.relationStatus === 'active')
      .forEach(r => relationEndpoints(r).forEach(e => used.add(endpointKey(e))));
    const orphans = nodes.filter(n => !n.linkContactId && !used.has('external:' + n.id));
    for (const n of orphans) await VP.db.delete('externalNodes', n.id);
    return orphans.length;
  }

  /* 自愈：删掉端点已不存在的连线（删通讯联系人后关系记录清掉，外部节点保留） */
  async function pruneDanglingRelations() {
    const [roles, nodes, rels] = await Promise.all([listRoles(), listExternalNodes(), listRelations()]);
    const roleIds = new Set(roles.map(r => r.id));
    const nodeIds = new Set(nodes.map(n => n.id));
    let n = 0;
    for (const r of rels) {
      const alive = relationEndpoints(r).every(e => (e.type === 'contact' ? roleIds.has(e.id) : nodeIds.has(e.id)));
      if (!alive) { await VP.db.delete('aiFriendRelations', r.id); n++; }
    }
    return n;
  }

  /* ================= 关系元数据（类型 / 方向 / 颜色 / 权重） =================
     aiFriendRelations 行为可选字段，老数据没有就走默认：
       relationLabel 关系类型（最长 12 字）
       direction     关系方向 both 双向 / a2b 只有 A→B / b2a 只有 B→A（以 endA/endB 为准）
       edgeColor     连线颜色，空 = 默认（联系人绿 / 含外部节点灰）
       weight        重要程度 1~5，默认 3，用于连线粗细 */
  const REL_DIRECTIONS = ['both', 'a2b', 'b2a'];
  const DEFAULT_EDGE_COLOR = '#07c160';
  const EXT_EDGE_COLOR = '#9aa1a9';
  const edgeHex = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : '');
  const edgeWeight = (v) => {
    const n = Math.round(Number(v));
    return isFinite(n) && n >= 1 && n <= 5 ? n : 3;
  };

  function relationMeta(rel) {
    const ext = relationEndpoints(rel).some(e => e && e.type === 'external');
    return {
      label: clipText(rel && rel.relationLabel, 12, ''),
      note: clipText(rel && rel.note, 60, ''),
      direction: rel && REL_DIRECTIONS.indexOf(rel.direction) >= 0 ? rel.direction : 'both',
      color: edgeHex(rel && rel.edgeColor) || (ext ? EXT_EDGE_COLOR : DEFAULT_EDGE_COLOR),
      weight: edgeWeight(rel && rel.weight),
      ext
    };
  }

  function relationMetaPatch(extra) {
    extra = extra || {};
    return {
      relationLabel: clipText(extra.label, 12, ''),
      direction: REL_DIRECTIONS.indexOf(extra.direction) >= 0 ? extra.direction : 'both',
      edgeColor: edgeHex(extra.color),
      weight: edgeWeight(extra.weight)
    };
  }

  async function updateRelation(id, patch) {
    const rel = (await listRelations()).find(r => r.id === id);
    if (!rel) throw new Error('关系不存在');
    if (patch && patch.note != null) rel.note = clipText(patch.note, 60, '');
    if (patch && (patch.label != null || patch.direction != null || patch.color != null || patch.weight != null)) {
      Object.assign(rel, relationMetaPatch({
        label: patch.label != null ? patch.label : rel.relationLabel,
        direction: patch.direction != null ? patch.direction : rel.direction,
        color: patch.color != null ? patch.color : rel.edgeColor,
        weight: patch.weight != null ? patch.weight : rel.weight
      }));
    }
    await VP.db.put('aiFriendRelations', rel);
    return rel;
  }

  /* ================= 人物档案（relationProfile，关系模块专属） =================
     存储：appSettings.relationProfile = { [nodeId]: {...} }
     nodeId 同时兼容 contact（aiRoles.id）与 external（externalNodes.id）。
     全部字段选填；空档案不落库（保存后若全空则删除该键），读取时也按空对象返回。 */
  const REL_PROFILE_TEXT = { identity: 40, origin: 80, stance: 40, secret: 200, appearance: 200, note: 120 };
  const REL_PROFILE_KEYS = ['identity', 'origin', 'stance', 'secret', 'appearance', 'note'];
  /* 档案正文允许换行（秘密 / 外貌常写成几段），只压掉多余空行与行内连续空格 */
  const clipProfileText = (v, max) => {
    const t = String(v == null ? '' : v).replace(/\r\n?/g, '\n')
      .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    return Array.from(t).slice(0, max).join('').trim();
  };

  function normalizeRelationProfile(p) {
    const o = {};
    REL_PROFILE_KEYS.forEach(k => {
      const v = clipProfileText(p && p[k], REL_PROFILE_TEXT[k]);
      if (v) o[k] = v;
    });
    const list = Array.isArray(p && p.timeline) ? p.timeline : [];
    o.timeline = list.map(t => ({
      time: clipText(t && t.time, 20, ''),
      text: clipText(t && t.text, 120, '')
    })).filter(t => t.time || t.text).slice(0, 60);
    return o;
  }
  const relationProfileEmpty = (p) =>
    !p || (!p.timeline.length && !REL_PROFILE_KEYS.some(k => p[k]));

  async function getRelationProfile(nodeId) {
    if (!nodeId) return normalizeRelationProfile(null);
    const s = await getSettings();
    return normalizeRelationProfile((s.relationProfile || {})[nodeId]);
  }

  async function listRelationProfiles() {
    const s = await getSettings();
    const map = s.relationProfile || {};
    const out = {};
    Object.keys(map).forEach(k => { out[k] = normalizeRelationProfile(map[k]); });
    return out;
  }

  async function saveRelationProfile(nodeId, patch) {
    if (!nodeId) throw new Error('缺少人物 ID');
    const s = await getSettings();
    const map = { ...(s.relationProfile || {}) };
    const next = normalizeRelationProfile({ ...(map[nodeId] || {}), ...(patch || {}) });
    if (relationProfileEmpty(next)) delete map[nodeId];
    else map[nodeId] = next;
    await saveSettings({ relationProfile: map });
    return next;
  }

  async function deleteRelationProfile(nodeId) {
    if (!nodeId) return;
    const s = await getSettings();
    if (!s.relationProfile || !s.relationProfile[nodeId]) return;
    const map = { ...s.relationProfile };
    delete map[nodeId];
    await saveSettings({ relationProfile: map });
  }

  /* 外部节点转联系人：档案整体迁到新 contactId（目标已有内容时以目标为准） */
  async function moveRelationProfile(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;
    const s = await getSettings();
    const map = { ...(s.relationProfile || {}) };
    const src = map[fromId];
    if (!src) return;
    const merged = normalizeRelationProfile({ ...src, ...(map[toId] || {}) });
    if (relationProfileEmpty(merged)) delete map[toId];
    else map[toId] = merged;
    delete map[fromId];
    await saveSettings({ relationProfile: map });
  }

  async function deleteExternalNode(id) {
    if (!id) return;
    await VP.db.delete('externalNodes', id);
    await deleteRelationProfile(id);
    const rels = await listRelations();
    for (const r of rels) {
      if (relationEndpoints(r).some(e => e.type === 'external' && e.id === id)) {
        await VP.db.delete('aiFriendRelations', r.id);
      }
    }
  }

  /* ================= API 方案 ================= */
  async function listSchemes() { return VP.db.getAll('apiSchemes'); }
  async function getScheme(id) { return id ? VP.db.get('apiSchemes', id) : null; }

  /* 旧版 AES-GCM 密文 → 新版轻量编码：启动时跑一次，之后任何环境都能读。
     当前环境若无 crypto.subtle 则跳过（不报错），待用户在支持的环境打开一次即自动完成；
     实在解不开的记录保持原样，由上层提示重新填写 Key。 */
  async function migrateLegacyKeys() {
    try {
      const all = await listSchemes();
      for (const s of all) {
        if (!s.apiKeyEnc || VP.crypto.isCurrent(s.apiKeyEnc)) continue;
        const plain = await VP.crypto.decrypt(s.apiKeyEnc);
        if (plain === null || plain === '') continue;
        s.apiKeyEnc = await VP.crypto.encrypt(plain);
        await VP.db.put('apiSchemes', s);
      }
    } catch (e) {
      console.warn('[VP] 旧版 API Key 迁移跳过：', e);
    }
  }

  async function saveScheme(s) {
    s.updatedAt = VP.now();
    if (!s.createdAt) s.createdAt = VP.now();
    await VP.db.put('apiSchemes', s);
    // 全局默认唯一性
    if (s.isGlobalDefault) {
      const all = await listSchemes();
      for (const o of all) {
        if (o.id !== s.id && o.schemeType === s.schemeType && o.isGlobalDefault) {
          o.isGlobalDefault = false;
          await VP.db.put('apiSchemes', o);
        }
      }
    }
    return s;
  }

  async function newScheme(data) {
    const s = {
      id: VP.uuid(),
      schemeName: (data.schemeName || '未命名方案').trim(),
      schemeType: data.schemeType || 'chat',
      baseUrl: (data.baseUrl || '').trim(),
      apiKeyEnc: data.apiKeyEnc || '',
      modelName: (data.modelName || '').trim(),
      modelSource: data.modelSource === 'manual' ? 'manual' : 'list',
      temperature: data.temperature != null ? Number(data.temperature) : 0.8,
      maxToken: data.maxToken != null ? Number(data.maxToken) : 1024,
      status: data.status || 'active',
      isGlobalDefault: !!data.isGlobalDefault,
      createdAt: 0, updatedAt: VP.now()
    };
    return saveScheme(s);
  }

  async function deleteScheme(id) {
    await VP.db.del('apiSchemes', id);
    // 引用该专属方案的角色自动回落全局默认（置 null）
    const roles = await listRoles();
    for (const r of roles) {
      if (r.chatApiSchemeId === id || r.imageApiSchemeId === id) {
        if (r.chatApiSchemeId === id) r.chatApiSchemeId = null;
        if (r.imageApiSchemeId === id) r.imageApiSchemeId = null;
        await saveRole(r);
      }
    }
  }

  async function setGlobalDefault(schemeId) {
    const s = await getScheme(schemeId);
    if (!s) return;
    const all = await listSchemes();
    for (const o of all) {
      const want = o.id === schemeId;
      if (o.isGlobalDefault !== want) { o.isGlobalDefault = want; await VP.db.put('apiSchemes', o); }
    }
  }

  /* 解析某角色实际生效方案：专属 > 全局默认，禁用的自动回落 */
  async function resolveScheme(roleId, type) {
    const role = await getRole(roleId);
    const all = (await listSchemes()).filter(s => s.schemeType === type && s.status === 'active');
    const field = type === 'chat' ? 'chatApiSchemeId' : 'imageApiSchemeId';
    let fallbackNotice = '';
    let picked = null;
    if (role && role[field]) {
      picked = all.find(s => s.id === role[field]);
      if (!picked) {
        const disabled = await getScheme(role[field]);
        if (disabled) fallbackNotice = `专属方案「${disabled.schemeName}」已被停用或删除，已回落全局默认`;
      }
    }
    if (!picked) picked = all.find(s => s.isGlobalDefault) || null;
    if (picked) {
      const apiKey = await VP.crypto.decrypt(picked.apiKeyEnc);
      if (apiKey === null) fallbackNotice = 'API Key 读取失败（旧版加密数据无法解密），请在 API 配置中重新填写';
      return { ...picked, apiKey: apiKey || '', fallbackNotice };
    }
    return null;
  }

  /* ===== 副 API（总结用方案）=====
     主 API = 聊天回复（跟随全局 / 角色专属，仍在 API 配置里改）；
     副 API = 记忆总结，默认复用主 API，可在「记忆与 API 用量」里单独指定一套。
     这里只做解析，不改任何方案数据；指定的方案停用 / 删除时自动回落主 API。 */
  async function resolveSummaryScheme(roleId) {
    const strategy = await memoryStrategyOf(roleId);
    const id = String(strategy.summarySchemeId || '');
    if (id) {
      const s = await getScheme(id);
      if (s && s.schemeType === 'chat' && s.status === 'active') {
        const apiKey = await VP.crypto.decrypt(s.apiKeyEnc);
        return { ...s, apiKey: apiKey || '', fallbackNotice: apiKey === null ? 'API Key 读取失败，请在 API 配置中重新填写' : '' };
      }
    }
    return resolveScheme(roleId, 'chat');
  }
  /* 主 / 副 API 的分工信息（页面只读展示用）：不传 roleId = 全局默认那套 */
  async function summarySchemeInfo(roleId) {
    const main = await resolveScheme(roleId || '', 'chat');
    const strategy = await memoryStrategyOf(roleId);
    const sub = await resolveSummaryScheme(roleId);
    return {
      main: main ? { id: main.id, name: main.schemeName, model: main.modelName } : null,
      sub: sub ? { id: sub.id, name: sub.schemeName, model: sub.modelName } : null,
      separate: !!(strategy.summarySchemeId && sub && sub.id === strategy.summarySchemeId),
      schemeId: strategy.summarySchemeId || ''
    };
  }

  /* ===== 记忆与 API 用量（只读本地数据：apiLogs + aiMemories） =====
     聊天请求 = 带 purpose!=summary 的 chat 调用；总结请求 = purpose=summary 的调用。
     写入记录直接读 summaryList（每条都带 source / calls / 区间），可撤销。 */
  async function memoryUsage(opts) {
    const o = opts || {};
    const days = Math.max(1, Math.round(Number(o.days) || 7));
    const from = VP.now() - days * 86400000;
    const roleId = String(o.roleId || '');
    let logs = [];
    try { logs = await listLogs(); } catch (e) { logs = []; }
    logs = logs.filter(l => (l.createdAt || 0) >= from && (!roleId || l.aiRoleId === roleId));
    let chatCalls = 0, summaryCalls = 0, summaryFails = 0;
    const byScheme = new Map();
    const bump = (l, key) => {
      const k = l.schemeId || ('name:' + String(l.schemeName || ''));
      const row = byScheme.get(k) || { id: l.schemeId || '', name: l.schemeName || '未命名方案', chat: 0, summary: 0 };
      row[key]++;
      byScheme.set(k, row);
    };
    logs.forEach((l) => {
      if (!l || !l.callType || l.schemeName === '模型列表') return;
      if (l.callType !== 'chat') return;
      if (l.purpose === 'summary') {
        if (l.callStatus === 'failed') summaryFails++;
        else summaryCalls++;
        bump(l, 'summary');
      } else {
        chatCalls++;
        bump(l, 'chat');
      }
    });
    /* 回顾写入：只统计「对话回顾」（有覆盖区间），事件记录不算 */
    const roles = await listRoles();
    const nameOf = (rid) => {
      const r = roles.find(x => x.id === rid);
      return r ? displayName(r) : '已删除角色';
    };
    const writes = [];
    const pending = [];
    let localWrites = 0;
    let chars = 0;
    let wrote = 0;
    (await listCharMemories()).forEach((m) => {
      if (roleId && m.aiRoleId !== roleId) return;
      summariesOf(m).forEach((it) => {
        if (!it.fromMessageId || (it.createTime || 0) < from) return;
        wrote++;
        chars += it.text.length;
        if (it.source === 'local') localWrites++;
        writes.push({
          id: it.id, roleId: m.aiRoleId, roleName: nameOf(m.aiRoleId),
          text: it.text, source: it.source || '', calls: it.calls || 0,
          createTime: it.createTime, fromMessageId: it.fromMessageId, toMessageId: it.toMessageId
        });
      });
      if (m.summaryPending) {
        pending.push({
          roleId: m.aiRoleId, roleName: nameOf(m.aiRoleId),
          tries: Number(m.summaryPending.tries) || 0,
          retryAt: Number(m.summaryPending.retryAt) || 0,
          rounds: Number(m.summaryPending.rounds) || 0,
          lastError: String(m.summaryPending.lastError || '')
        });
      }
    });
    writes.sort((a, b) => b.createTime - a.createTime);
    const total = chatCalls + summaryCalls;
    return {
      days, from,
      chatCalls, summaryCalls, summaryFails,
      total,
      summaryPct: total ? Math.round(summaryCalls / total * 1000) / 10 : 0,
      avgChars: wrote ? Math.round(chars / wrote) : 0,
      localWrites,
      schemes: Array.from(byScheme.values()).sort((a, b) => (b.chat + b.summary) - (a.chat + a.summary)),
      writes,
      pending
    };
  }

  /* ================= 相册 =================
     记录字段：id / aiRoleId（兼容旧字段）/ roleId / imageBase64 / caption /
              sourceType（moment | chat | placeholder）/ sceneType（online | offline）/ createdAt
     兼容迁移：旧记录只有 aiRoleId，没有 roleId / sceneType，
              读取时补成 roleId=aiRoleId、sceneType='online'（旧相册只来自朋友圈），
              并把补齐后的记录写回，迁移幂等、不删除任何旧数据。 */
  function normalizeAlbumRow(a) {
    if (!a) return null;
    const roleId = String(a.roleId || a.aiRoleId || '');
    const sceneType = a.sceneType === 'offline' ? 'offline' : 'online';
    const sourceType = a.sourceType || 'moment';
    if (a.roleId === roleId && a.aiRoleId === roleId
      && a.sceneType === sceneType && a.sourceType === sourceType) return null;
    return Object.assign({}, a, { aiRoleId: roleId, roleId, sceneType, sourceType });
  }
  async function listAlbum() {
    const all = await VP.db.getAll('albumImages');
    const changed = [];
    const rows = (all || []).map(a => {
      const next = normalizeAlbumRow(a);
      if (next) { changed.push(next); return next; }
      return a;
    });
    if (changed.length) {
      try { await VP.db.bulkPut('albumImages', changed); } catch (e) { /* 迁移失败不影响读取 */ }
    }
    return rows.filter(Boolean).sort((a, b) => b.createdAt - a.createdAt);
  }
  /* sceneType：'online'（线上通讯 / 朋友圈）| 'offline'（线下邂逅） */
  async function addAlbumImage(aiRoleId, imageBase64, caption, sourceType, sceneType) {
    /* 统一媒体管线：压缩 + 去重存 mediaAssets；已是 media:<id> 引用时原样保留 */
    if (imageBase64 && VP.media && !VP.media.isToken(imageBase64)) {
      try { imageBase64 = await VP.media.save(imageBase64); } catch (e) { /* 保存失败退回原值 */ }
    }
    return VP.db.put('albumImages', {
      id: VP.uuid(), aiRoleId, roleId: aiRoleId || '',
      imageBase64: imageBase64 || '',
      caption: caption || '', sourceType: sourceType || 'moment',
      sceneType: sceneType === 'offline' ? 'offline' : 'online',
      createdAt: VP.now()
    });
  }

  /* ================= CSS 皮肤 ================= */
  async function listSkins() { return VP.db.getAll('cssSkins'); }
  async function getActiveSkin() {
    const skins = await listSkins();
    return skins.find(s => s.isActive) || null;
  }
  async function saveSkin(skin) {
    skin.updatedAt = VP.now();
    if (!skin.createdAt) skin.createdAt = VP.now();
    await VP.db.put('cssSkins', skin);
    return skin;
  }
  async function activateSkin(id) {
    const skins = await listSkins();
    for (const s of skins) {
      const want = s.id === id;
      if (s.isActive !== want) { s.isActive = want; await VP.db.put('cssSkins', s); }
    }
  }

  /* ================= 应用级美化（单应用独立风格） =================
     一条记录 = 一个应用（id = 应用 key）。默认（无记录）等价于「跟随全局主题」，
     也就是「一行都不写 = 与改动前完全一致」。
     结构：{ id, v, base:'theme'|'app', skin, custom, tokens:{}, css:{enabled,code}, updatedAt }
       base='theme' 跟随全局主题；base='app' 使用内置风格（skin 为 appbeauty.js 的 SKINS[...].id）
       tokens 只存用户改过的变量（--bubble-me 等），非法 key / 值在这里被丢弃
       css 为该应用专属的自定义 CSS（作用域由 appbeauty.js 固定为 [data-app="x"]） */
  const APP_BEAUTY_DEFAULT = {
    v: 1, base: 'theme', skin: '', custom: false,
    tokens: {}, css: { enabled: false, code: '' }
  };
  const TOKEN_KEY_RE = /^--[a-z0-9-]{1,40}$/i;
  function normalizeAppBeauty(row, appId) {
    const d = APP_BEAUTY_DEFAULT;
    const o = { ...d, ...(row || {}) };
    o.id = String(appId || (row && row.id) || '');
    o.v = Number(o.v) || d.v;
    o.base = o.base === 'app' ? 'app' : 'theme';
    o.skin = o.base === 'app' ? String(o.skin || '') : '';
    o.custom = !!o.custom;
    const tk = {};
    const rawTk = (row && row.tokens) || {};
    Object.keys(rawTk).forEach((k) => {
      if (!TOKEN_KEY_RE.test(k)) return;
      let v = String(rawTk[k] == null ? '' : rawTk[k]).trim();
      if (!v || v.length > 120 || /[;{}<>]/.test(v)) return;
      tk[k] = v;
    });
    o.tokens = tk;
    const rawCss = (row && row.css) || {};
    o.css = { enabled: !!rawCss.enabled, code: String(rawCss.code || '').slice(0, 20000) };
    if (!o.css.enabled) o.css.enabled = false;
    o.updatedAt = Number(o.updatedAt) || 0;
    return o;
  }
  async function getAppBeauty(appId) {
    const r = await VP.db.get('appBeauty', appId);
    return normalizeAppBeauty(r, appId);
  }
  async function listAppBeauty() {
    const rows = await VP.db.getAll('appBeauty');
    const map = {};
    (rows || []).forEach((r) => { if (r && r.id) map[r.id] = normalizeAppBeauty(r, r.id); });
    return map;
  }
  async function saveAppBeauty(appId, patch) {
    const cur = await getAppBeauty(appId);
    const p = patch || {};
    const next = normalizeAppBeauty({
      ...cur,
      ...p,
      tokens: { ...cur.tokens, ...(p.tokens || {}) },
      css: { ...cur.css, ...(p.css || {}) },
      updatedAt: VP.now()
    }, appId);
    await VP.db.put('appBeauty', next);
    return next;
  }
  async function resetAppBeauty(appId) {
    await VP.db.del('appBeauty', appId);
    return normalizeAppBeauty(null, appId);
  }
  async function resetAllAppBeauty() {
    await VP.db.clear('appBeauty');
  }

  /* ================= API 日志 ================= */
  async function listLogs() { return (await VP.db.getAll('apiLogs')).sort((a, b) => b.createdAt - a.createdAt); }
  async function clearLogs() { return VP.db.clear('apiLogs'); }

  return {
    getSettings, saveSettings, saveBeauty, normalizeBeauty,
    DEFAULT_ICON_ORDER, cleanIconOrder, DEFAULT_DESKTOP_WALL,
    BEAUTY_DEFAULT, BEAUTY_PRESETS,
    SPLASH_TYPES, SPLASH_BG_TYPES, SPLASH_LOGO_TYPES, SPLASH_LIMITS,
    CLOCK_DEFAULT, CLOCK_SIZES, CLOCK_FONTS, CLOCK_WEIGHTS, CLOCK_ALIGNS, CLOCK_LIMITS,
    normalizeClock, saveClock,
    /* 应用级美化：单应用独立风格配置（appbeauty.js 消费） */
    APP_BEAUTY_DEFAULT, normalizeAppBeauty,
    getAppBeauty, listAppBeauty, saveAppBeauty, resetAppBeauty, resetAllAppBeauty,
    GENDERS, normalizeGender, genderOf, isKnownGender,
    LANGS, normalizeLanguage, languageOf, roleForm,
    listRoles, getRole, displayName, realName, createRole, updateRole, saveRole, deleteRole, duplicateRole, exportRole, importRole,
    getOfflineConfig, saveOfflineConfig,
    getMemory, appendMemory, saveMemory, clearMemory, compressMemory,
    /* 跨模块统一记忆层：全模块共用的读取 / 写入 + 活人感提示词（记忆按 Chat 隔离） */
    MEMORY_PROMPT, MEMORY_SCENE_LABEL, recordMemoryEvent, buildCrossModuleMemory,
    /* charMemory：记忆档案（summaryList 分条总结 + 特殊记忆 + 四分区） */
    MEMORY_TAGS, memoryTagLabel, tagKeyByLabel, listCharMemories,
    MEMORY_SECTIONS, isMemorySection, sectionLabel, sectionTitle, sectionKeyByLabel,
    listMemorySections, countMemorySections, addMemorySectionItem, updateMemorySectionItem,
    deleteMemorySectionItem, parseMemoryMarkers, consumeMemoryMarkers, matchRelationTarget,
    listMemoryItems, countMemoryItems, addMemoryItem, updateMemoryItem,
    toggleMemoryItemPin, deleteMemoryItem, deleteMemoryItems, saveMemoryManual,
    SUMMARY_TEXT_MAX, SUMMARY_TRIGGER_DEFAULT, SUMMARY_EXTRA_DEFAULT,
    listSummaries, summaryStats, addSummary, updateSummary, deleteSummary, clearSummaries,
    maybeSummarize, regenerateSummary, regenerateMemorySummary,
    /* 阈值自动总结：按会话独立的开关 / 条数 / 计数（线上单聊） */
    getAutoMemConfig, saveAutoMemConfig, enableAutoMem, autoMemoryTickChat,
    /* 调用策略（省调用）：空闲合并 / 关键事件 / 会话结束 / 本地摘要 / 副 API + 用量统计 */
    MEMORY_PRESETS, MEMORY_PRESET_LABEL, MEMORY_PRESET_SUB, MEMORY_STRATEGY_DEFAULT,
    MEMORY_IDLE_OPTIONS, MEMORY_KEYWORDS_MAX,
    normalizeMemoryStrategy, memoryStrategyOf, saveMemoryStrategy, applyMemoryPreset,
    memoryCallEstimate, effectiveEveryOf, flushMemoryNow, flushMemoryOnLeave, memoryResumeFlush,
    resolveSummaryScheme, summarySchemeInfo, memoryUsage,
    /* 记忆模式（全局默认 + 单角色覆盖）与记忆体检数据 */
    MEMORY_MODES, MEMORY_MODE_LABEL, normalizeMemoryMode, memoryModeOf, saveMemoryMode, memoryHealth,
    listRules, newRule, saveRule, isGlobalBook, bookSelected, booksPatch, GLOBAL_BOOK_KEY,
    effectiveRules, effectiveBooks, effectiveEntryGroups, exportWorldTree, importWorldTree,
    /* 世界书两层结构：书 + 条目 */
    listBooks, listBooksWithCount, getBook, saveBook, newBook, deleteBook, purgeOrphanEntries,
    listEntries, getEntry, saveEntry, newEntry, deleteEntry,
    ENTRY_POSITIONS, positionLabel, normalizeEntry, entryCompare, splitKeys, entryTriggered,
    listRelations, introduce, revoke, areFriends,
    listExternalNodes, saveExternalNode, deleteExternalNode,
    relationEndpoints, endpointKey, relate, replaceRelationEndpoint,
    relationMeta, REL_DIRECTIONS, updateRelation,
    getRelationProfile, listRelationProfiles, saveRelationProfile, deleteRelationProfile, moveRelationProfile,
    cleanupOrphanExternalNodes, pruneDanglingRelations,
    listSchemes, getScheme, newScheme, saveScheme, deleteScheme, setGlobalDefault, resolveScheme, migrateLegacyKeys,
    listAlbum, addAlbumImage,
    listSkins, getActiveSkin, saveSkin, activateSkin,
    listLogs, clearLogs
  };
})();
