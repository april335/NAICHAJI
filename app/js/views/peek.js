/* ===== views/peek.js · 查手机 =====
   一台能直接上手的 TA 的手机：默认完全空白、不预置任何假内容，
   不弹「被发现 / 用 TA 的手机做 XX」这类主观提示，操作权限完全放开，
   跟用自己手机一样。想生成内容只在手机「设置」里手动刷新。
   数据：peekDevices（一角色一条，id = roleId），表结构保持不变。 */
(() => {
  const T = 'peekDevices';
  const ROLE_KEY = 'peekLastRole';

  const CFG_DEFAULT = {
    reaction: 'never',       // 兼容旧配置；本版不再产生被发现机制
    delayMinutes: 3,
    allowSend: true,
    allowDelete: true,
    allowEdit: true,
    strength: 'mild',
    pure: true,              // 纯体验：不产生任何发现与后果
    strengthModel: false,
    coolHours: 12,
    skinFollow: true         // 跟随全局主题；关掉才用固定默认皮肤
  };
  const REACTIONS = ['now', 'next', 'delay', 'never'];
  const REACTION_LABEL = { now: '立即', next: '下次开口时', delay: '过一会儿', never: '装作没发现' };
  const STRENGTHS = ['mild', 'angry', 'cold', 'breakup'];
  const STRENGTH_LABEL = { mild: '只是问问', angry: '会生气', cold: '会冷战', breakup: '可分手' };
  const DELAY_OPTIONS = [1, 3, 10, 30];

  const pad = (n) => String(n).padStart(2, '0');
  const hm = (ts) => { const d = new Date(Number(ts) || 0); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const colorOf = (seed) => {
    const pal = ['#8fb7d9', '#e8a2b8', '#a7d3b3', '#c8b6e2', '#e5c07b', '#9ecfd4'];
    let n = 0;
    String(seed || '').split('').forEach(c => { n += c.charCodeAt(0); });
    return pal[n % pal.length];
  };

  /* ================= 设置 ================= */
  async function cfg() {
    const s = await VP.store.getSettings();
    const o = Object.assign({}, CFG_DEFAULT, s.peekConfig || {});
    if (REACTIONS.indexOf(o.reaction) < 0) o.reaction = 'next';
    if (STRENGTHS.indexOf(o.strength) < 0) o.strength = 'mild';
    o.delayMinutes = Math.min(120, Math.max(1, Math.round(Number(o.delayMinutes) || 3)));
    o.allowSend = o.allowSend !== false;
    o.allowDelete = o.allowDelete !== false;
    o.allowEdit = o.allowEdit !== false;
    o.pure = true;
    o.strengthModel = false;
    o.coolHours = Math.min(72, Math.max(1, Math.round(Number(o.coolHours) || 12)));
    o.skinFollow = o.skinFollow !== false;
    return o;
  }
  async function saveCfg(patch) {
    const cur = await cfg();
    await VP.store.saveSettings({ peekConfig: Object.assign(cur, patch || {}) });
    return cfg();
  }

  /* ================= 数据读写 ================= */
  async function load(roleId) {
    if (!roleId) return null;
    let d = null;
    try { d = await VP.db.get(T, roleId); } catch (e) { d = null; }
    if (!d) d = { id: roleId, roleName: '', snapshot: null, actions: [], reaction: null, createdAt: VP.now() };
    d.actions = Array.isArray(d.actions) ? d.actions : [];
    return d;
  }
  async function save(d) {
    d.updatedAt = VP.now();
    await VP.db.put(T, d);
    return d;
  }

  /* ================= 快照：默认纯空，不预置任何假内容 ================= */
  function emptySnapshot(role) {
    return {
      v: 1, at: VP.now(), source: 'empty',
      wallpaper: ['dusk', 'mint', 'plum'][String(role && role.name || '').length % 3],
      meRemark: '', contacts: [], threads: [], memo: [], album: [], calls: [], moments: []
    };
  }
  /* 用户昵称（兼容旧调用；不预置进空快照） */
  async function myName() {
    try {
      const p = await VP.db.get('userProfile', 'me');
      const n = String((p && (p.nickname || p.name)) || '').trim();
      if (n) return n;
    } catch (e) { /* 忽略 */ }
    return '你';
  }
  function buildLocal(role, me) {
    const meName = String(me || '').trim() || '你';
    const now = VP.now();
    const t = (m) => now - m * 60000;
    const mk = (name, tag) => ({ id: VP.uuid(), name, tag, color: colorOf(name) });
    const you = mk(meName, '你');
    const mom = mk('妈', '家人');
    const friend = mk('阿哲', '朋友');
    const friend2 = mk('小满', '朋友');
    const ex = mk('L', '旧人');
    const contacts = [you, mom, friend, friend2, ex];
    const m = (from, text, mins) => ({ id: VP.uuid(), from, text, at: t(mins) });
    const th = (c, messages, unread) => ({ id: VP.uuid(), contactId: c.id, name: c.name, tag: c.tag, unread: !!unread, messages });
    return {
      v: 1, at: now, source: 'local',
      wallpaper: ['dusk', 'mint', 'plum'][String(role.name || '').length % 3],
      /* TA 给你的备注：可以改，改完 TA 的手机里就变了 */
      meRemark: ['小笨蛋', '宝', '你'][String(role.name || '').length % 3],
      contacts,
      threads: [
        th(you, [m('other', '到楼下了', 45), m('self', '马上下来', 40), m('other', '外面有点冷，你多穿件', 36)], false),
        th(mom, [m('other', '天冷了，多穿点', 190), m('self', '知道了', 185), m('other', '那个东西什么时候带回来给我看看', 180)], false),
        th(friend, [m('other', '晚上出来吗', 250), m('self', '不了，有事', 245), m('other', '行吧，最近神神秘秘的', 240)], false),
        th(friend2, [m('self', '那个店订到了吗', 310), m('other', '订到了，周六七点', 305), m('other', '你俩最近还好吧', 300)], false),
        th(ex, [m('other', '东西还你', 130), m('self', '不用了', 120), m('other', '……有些话还是要说清楚吧', 110)], true)
      ],
      memo: [
        { id: VP.uuid(), text: '周六 19:00 · 那家店（她说过想试试）', at: t(60) },
        { id: VP.uuid(), text: '别又忘了纪念日', at: t(1440) },
        { id: VP.uuid(), text: '她怕黑，晚上别让她一个人回去', at: t(2880) },
        { id: VP.uuid(), text: '想说但没说出口的那句，写在这里', at: t(3000) }
      ],
      album: [
        { id: VP.uuid(), text: '下雨天，伞只带了一把', at: t(210) },
        { id: VP.uuid(), text: '她的侧脸（没敢发给她）', at: t(900) },
        { id: VP.uuid(), text: '截图 · 聊天记录', at: t(70) },
        { id: VP.uuid(), text: '药盒说明书', at: t(4300) }
      ],
      calls: [
        { id: VP.uuid(), name: '妈', type: 'out', sec: 132, at: t(95) },
        { id: VP.uuid(), name: '阿哲', type: 'in', sec: 47, at: t(240) },
        { id: VP.uuid(), name: 'L', type: 'miss', sec: 0, at: t(140) },
        { id: VP.uuid(), name: '小满', type: 'out', sec: 305, at: t(320) }
      ],
      moments: [
        { id: VP.uuid(), text: '最近睡得不太好。', at: t(620), scene: '', comments: [{ id: VP.uuid(), authorName: '阿哲', text: '又熬夜？' }] },
        { id: VP.uuid(), text: '天气不错，适合出去走走。', at: t(1500), scene: '傍晚 · 天桥 · 车流', comments: [] },
        { id: VP.uuid(), text: '有些话还是没想好怎么说。', at: t(2600), scene: '', comments: [{ id: VP.uuid(), authorName: meName, text: '怎么了' }] }
      ]
    };
  }

  function pickJson(text) {
    const s = String(text || '');
    const i = s.indexOf('{'), j = s.lastIndexOf('}');
    if (i < 0 || j <= i) return null;
    try { return JSON.parse(s.slice(i, j + 1)); } catch (e) { return null; }
  }

  /* 模型返回的结构化内容 → 内部结构；缺项保持空白，绝不回落本地假模板 */
  function normalizeSnapshot(raw, role, me) {
    const base = emptySnapshot(role);
    const arr = (v) => (Array.isArray(v) ? v : []);
    const contacts = arr(raw.contacts).map(c => ({
      id: VP.uuid(),
      name: String((c && c.name) || '').slice(0, 12),
      tag: String((c && c.tag) || '朋友').slice(0, 6),
      color: colorOf((c && c.name) || '')
    })).filter(c => c.name).slice(0, 8);
    if (contacts.length < 2) return null;
    const out = Object.assign({}, base, { at: VP.now(), source: 'model' });
    out.contacts = contacts;
    const byName = {};
    contacts.forEach(c => { byName[c.name] = c; });
    const threads = arr(raw.threads).map((t) => {
      const name = String((t && t.name) || '').slice(0, 12);
      const c = byName[name] || contacts[0];
      const messages = arr(t && t.messages).map(mm => ({
        id: VP.uuid(),
        from: (mm && mm.from === 'self') ? 'self' : 'other',
        text: String((mm && mm.text) || '').slice(0, 120),
        at: VP.now() - Math.round(Math.random() * 600) * 60000
      })).filter(x => x.text).slice(0, 8);
      return { id: VP.uuid(), contactId: c.id, name: c.name, tag: c.tag || '朋友', unread: !!(t && t.unread), messages };
    }).filter(t => t.messages.length);
    if (threads.length) out.threads = threads;
    const list = (v, max) => arr(v).map(x => ({
      id: VP.uuid(),
      text: String((x && x.text) || '').slice(0, 90),
      at: VP.now() - Math.round(Math.random() * 2000) * 60000
    })).filter(x => x.text).slice(0, max);
    const memo = list(raw.memo, 6); if (memo.length) out.memo = memo;
    const album = list(raw.album, 6); if (album.length) out.album = album;
    const moments = list(raw.moments, 5); if (moments.length) out.moments = moments;
    const calls = arr(raw.calls).map(c => ({
      id: VP.uuid(),
      name: String((c && c.name) || '未知').slice(0, 12),
      type: ['in', 'out', 'miss'].indexOf(c && c.type) >= 0 ? c.type : 'in',
      sec: Math.max(0, Math.round(Number(c && c.sec) || 0)),
      at: VP.now() - Math.round(Math.random() * 800) * 60000
    })).slice(0, 6);
    if (calls.length) out.calls = calls;
    return out;
  }

  const APP_FIELD = {
    threads: '聊天会话（contacts + threads）',
    album: '相册',
    memo: '备忘录',
    calls: '通话记录',
    moments: '朋友圈'
  };
  /* 一次模型生成整台手机（或只生成某一个 App）的内容（走副 API）；
     任何失败都返回 null，由调用方决定回落到本地模板 / 保留原内容 */
  async function buildModel(role, only) {
    let scheme = null;
    try { scheme = await VP.store.resolveSummaryScheme(role.id); } catch (e) { scheme = null; }
    if (!scheme) return null;
    const sys = [
      '你在扮演一个真实的人，生成「TA 自己手机里真实存在的内容」。',
      '只输出一个 JSON 对象，不要解释、不要代码块。',
      '结构：{"contacts":[{"name":"","tag":"家人|朋友|同事|旧人"}],',
      '"threads":[{"name":"","unread":true,"messages":[{"from":"self|other","text":""}]}],',
      '"memo":[{"text":""}],"album":[{"text":""}],"calls":[{"name":"","type":"in|out|miss","sec":60}],"moments":[{"text":""}]}',
      '要求：3-4 个联系人，每个联系人 3-6 条短消息（口语、有生活细节）；至少一条内容是不想被别人看到的；',
      '备忘录 3-5 条、相册 3-5 条（文字描述即可）、通话 3-5 条、朋友圈 2-4 条。全部中文。',
      only ? `这次只需要生成「${APP_FIELD[only] || ''}」对应的字段，其余字段可以省略。` : ''
    ].filter(Boolean).join('\n');
    const userMsg = `角色名：${VP.store.displayName(role)}；性别：${role.gender || '未知'}；年龄：${role.age || '未知'}；`
      + `人设：${String(role.persona || '').slice(0, 200) || '无'}；外貌：${String(role.appearance || '').slice(0, 120) || '无'}`;
    const me = await myName();
    let res = null;
    try {
      res = await VP.ai.callChat({
        scheme,
        messages: [{ role: 'system', content: sys }, { role: 'user', content: userMsg }],
        aiRoleId: role.id, aiName: role.name, purpose: 'peek', silentFail: true, timeoutMs: 30000
      });
    } catch (e) { return null; }
    if (!res || !res.ok) return null;
    const json = pickJson(res.content);
    if (!json) return null;
    return normalizeSnapshot(json, role, me);
  }

  /* 首次进入：给一台完全空白的手机，0 次请求、不写任何假内容。
     旧的本地模板快照（source==='local'）一并清为空；用户主动刷新生成的 model 快照保留。
     想生成内容只在手机「设置」里点刷新。 */
  async function ensure(roleId) {
    const d = await load(roleId);
    if (d.snapshot && d.snapshot.v && d.snapshot.source !== 'local') return d;
    const role = await VP.store.getRole(roleId);
    if (!role) return d;
    d.snapshot = emptySnapshot(role);
    d.reaction = null;
    d.roleName = VP.store.displayName(role);
    return save(d);
  }

  /* 用模型重写整台手机（1 次请求）；失败保留原有内容，绝不把页面清空 */
  async function rewriteAll(roleId) {
    const role = await VP.store.getRole(roleId);
    if (!role) return false;
    const snap = await buildModel(role);
    if (!snap) return false;
    const d = await load(roleId);
    d.snapshot = snap;
    d.roleName = VP.store.displayName(role);
    d.snapshotAt = VP.now();
    await save(d);
    return true;
  }

  /* 只刷新一个 App（1 次请求）：只替换这一页的内容，其它页保持不动 */
  async function rewriteApp(roleId, app) {
    const role = await VP.store.getRole(roleId);
    if (!role) return false;
    const d = await load(roleId);
    if (!d.snapshot || d.snapshot.source === 'local') d.snapshot = emptySnapshot(role);
    const snap = await buildModel(role, app);
    if (!snap) return false;
    if (app === 'threads') {
      if (snap.threads && snap.threads.length) d.snapshot.threads = snap.threads;
      if (snap.contacts && snap.contacts.length) d.snapshot.contacts = snap.contacts;
    } else if (['album', 'memo', 'calls', 'moments'].indexOf(app) >= 0 && snap[app] && snap[app].length) {
      d.snapshot[app] = snap[app];
    } else {
      return false;
    }
    await save(d);
    return true;
  }

  /* 清空为空白手机（0 次请求） */
  async function resetLocal(roleId) {
    const role = await VP.store.getRole(roleId);
    if (!role) return false;
    const d = await load(roleId);
    d.snapshot = emptySnapshot(role);
    d.actions = [];
    d.reaction = null;
    d.snapshotAt = VP.now();
    await save(d);
    return true;
  }

  /* ================= 动手：动作 → 异常 → 反应 ================= */
  /* 本版无「被发现 / TA 反应」：只静默记录操作，不弹提示、不拦截、不往真实会话写质问。
     保留函数签名与表结构，兼容 flow.js 等旧调用点。 */
  async function deliver() { return false; }
  async function takeReactionHint() { return ''; }
  async function recordAction(roleId, act) {
    if (!roleId) return null;
    const d = await load(roleId);
    const a = Object.assign({ id: VP.uuid(), at: VP.now(), severity: act && act.type === 'send' ? 3 : act && act.type === 'delete' ? 2 : 1, ignored: true }, act);
    d.actions.push(a);
    if (d.actions.length > 80) d.actions = d.actions.slice(-80);
    d.reaction = null;
    return save(d);
  }

  /* 发朋友圈：同时写进真实朋友圈与手机副本，不做任何标记；无拦截、无提示。 */
  async function postMoment(role, d, snap, done) {
    VP.alert({
      title: '发朋友圈',
      html: `<textarea id="pkNewMo" class="pk-ta" rows="3" maxlength="80" placeholder="写点什么…"></textarea>
        <div class="pk-pic-row">
          <button type="button" class="pk-pic-btn" id="pkPickBtn">＋ 图片</button>
          <span style="font-size:11px;color:var(--ink-3)">从你的相册选一张（可选）</span>
        </div>
        <div class="pk-pic-prev" id="pkPicPrev" style="display:none"></div>`,
      okText: '发出去',
      onMount: (dlg) => {
        const t = dlg.querySelector('#pkNewMo');
        if (t) setTimeout(() => t.focus(), 50);
        dlg.dataset.pic = '';
        const btn = dlg.querySelector('#pkPickBtn');
        const prev = dlg.querySelector('#pkPicPrev');
        /* 与线上发朋友圈同一套选图/压缩工具 */
        if (btn) {
          btn.onclick = () => VP.pickImageFile((f, dataUrl) => {
            dlg.dataset.pic = dataUrl || '';
            if (prev && dataUrl) { prev.style.display = 'block'; prev.innerHTML = `<img src="${VP.esc(dataUrl)}" alt="">`; }
          });
        }
      },
      onOk: async () => {
        const t = document.getElementById('pkNewMo');
        const v = String((t && t.value) || '').trim();
        const dlgEl = document.getElementById('dialogGeneric');
        const raw = String((dlgEl && dlgEl.dataset.pic) || '');
        if (dlgEl) dlgEl.dataset.pic = '';
        if (!v && !raw) { VP.toast('先写一句或选张图', true); return false; }
        const pic = raw ? await new Promise((res) => VP.shrinkImage(raw, 720, res)) : '';
        const at = VP.now();
        const text = v || '[图片]';
        snap.moments = [{ id: VP.uuid(), text, at, img: pic, comments: [] }].concat(snap.moments || []);
        await save(d);
        /* 同步到线上朋友圈（aiRoleId 是 TA → 看起来就是 TA 发的） */
        try {
          await VP.db.put('moments', {
            id: VP.uuid(),
            aiRoleId: role.id,
            content: text,
            imageBase64: pic,
            sceneText: '',
            publishedAt: at,
            createdAt: at,
            publishStatus: 'published',
            triggerType: 'manual',
            comments: []
          });
        } catch (e) { /* 写失败不影响手机里的这条 */ }
        await recordAction(role.id, { type: 'send', target: '朋友圈', detail: text });
        VP.toast('已发出');
        if (done) done();
      }
    });
  }

  /* 无反应机制，启动无需补发作 */
  async function resume() { return 0; }

  /* 冒充发消息：对方回复（纯本地，零调用） */
  function localReply(text) {
    const t = String(text || '');
    if (/[？?]/.test(t)) return pickOne(['怎么了', '你怎么突然这么问', '嗯？', '怎么想起问这个']);
    if (/对不起|抱歉|错了/.test(t)) return pickOne(['你道什么歉', '别这样说', '……你在说什么']);
    if (/想你|喜欢你|爱你/.test(t)) return pickOne(['你今天怎么了', '……嗯', '我也']);
    if (/见面|出来|吃饭|喝一杯/.test(t)) return pickOne(['好啊', '几点', '看我时间']);
    if (!t) return '……';
    return pickOne(['嗯', '好', '知道了', '行吧', '……']);
  }

  /* ================= 视图 ================= */
  const PK_APPS = [
    { k: 'threads', n: '聊天', svg: '<path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H10l-4 3.5v-3.5h-.5a1 1 0 0 1-1-1z" stroke-linejoin="round"/><path d="M8.5 9.5h7M8.5 12.5h4.5"/>' },
    { k: 'album', n: '相册', svg: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.7"/><path d="M4.5 16.5l4.5-4 3.5 3 3-2 4 3.5"/>' },
    { k: 'memo', n: '备忘录', svg: '<path d="M7 4.5h7l4 4v11H7z" stroke-linejoin="round"/><path d="M13.8 4.6v3.9h3.9M9.6 12h6M9.6 15h4.2"/>' },
    { k: 'calls', n: '通话', svg: '<path d="M6 4.5c1.6 0 2.2 2.4 2.6 3.6.3.9-.9 1.5-1.1 2.2-.3 1 1.6 3.5 3.3 4.2.8.4 1.4-.7 2.2-.5 1.2.3 3.5 1 3.5 2.5 0 1.4-1.7 2.5-3.2 2.4C8.6 18.4 4.6 14 4.2 8.4 4.1 6.5 4.6 4.5 6 4.5z" stroke-linejoin="round"/>' },
    { k: 'moments', n: '朋友圈', svg: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16M7.2 7.2l9.6 9.6M16.8 7.2l-9.6 9.6"/>' },
    { k: 'setting', n: '设置', svg: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4L18 18M18 6l-1.6 1.6M7.6 16.4L6 18"/>' }
  ];

  async function peekRoles() {
    const all = await VP.store.listRoles();
    return (all || []).filter(r => r && r.roleStatus === 'met').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  async function currentRole(params, roles) {
    if (!roles.length) return null;
    const want = (params && params.roleId) || (() => { try { return localStorage.getItem(ROLE_KEY) || ''; } catch (e) { return ''; } })();
    return roles.find(r => r.id === want) || roles[0];
  }

  async function renderPeek(params) {
    const c = await cfg();
    const view = VP.h('view ' + (c.skinFollow ? 'pk-follow' : 'pk-skin'));
    const roles = await peekRoles();
    if (!roles.length) {
      view.innerHTML = `
        <div class="nav"><button class="back" data-back>←</button><div class="title">查手机</div></div>
        <div class="body">${VP.empty({ icon: '📱', title: '还没有能查手机的人', sub: '先新增一个 Char 角色并和 TA 聊起来，解锁「查手机」', cta: '新增 Char 角色', id: 'pkNewRole' })}</div>`;
      view.querySelector('[data-back]').onclick = () => VP.back();
      const b = view.querySelector('#pkNewRole'); if (b) b.onclick = () => VP.go('roleEdit', { mode: 'new' });
      return view;
    }
    const role = await currentRole(params, roles);
    try { localStorage.setItem(ROLE_KEY, role.id); } catch (e) { /* 忽略 */ }
    const d = await ensure(role.id);
    const snap = d.snapshot || {};
    const notifs = [];
    (snap.threads || []).filter(t => t.unread).slice(0, 2).forEach((t) => {
      const last = t.messages[t.messages.length - 1];
      notifs.push({ app: '聊天 · ' + t.name, text: last ? last.text : '新消息' });
    });
    if ((snap.memo || [])[0]) notifs.push({ app: '备忘录', text: snap.memo[0].text });
    const now = new Date();

    view.innerHTML = `
      <div class="body pk-desk">
        <div class="pk-lock pk-wall-${VP.esc(snap.wallpaper || 'dusk')}">
          <div class="pk-lock-top"><span>${hm(now)}</span><span>●●● ▮</span></div>
          <div class="pk-lock-time">${hm(now)}</div>
          <div class="pk-lock-day">${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${VP.esc(VP.store.displayName(role))} 的手机</div>
          ${notifs.length ? `<div class="pk-notifs">${notifs.map(n => `<div class="pk-notif"><b>${VP.esc(n.app)}</b><span>${VP.esc(n.text)}</span></div>`).join('')}</div>` : ''}
        </div>
        <div class="pk-grid">
          ${PK_APPS.map(a => `<button class="pk-icon" data-app="${a.k}">
            <span class="pk-ico"><svg viewBox="0 0 24 24">${a.svg}</svg></span><span class="pk-nm">${VP.esc(a.n)}</span></button>`).join('')}
        </div>
      </div>
      <div class="pk-homebar" id="pkHome" title="返回" role="button" aria-label="返回"></div>`;

    view.querySelector('#pkHome').onclick = () => VP.back();
    view.querySelectorAll('.pk-icon').forEach((btn) => {
      btn.onclick = () => {
        const k = btn.dataset.app;
        if (k === 'setting') VP.go('peekSetting', { roleId: role.id });
        else VP.go('peekApp', { roleId: role.id, app: k });
      };
    });
    return view;
  }

  /* ---------- 内容页（聊天列表 / 相册 / 备忘录 / 通话 / 朋友圈） ---------- */
  const APP_TITLE = { threads: '聊天', contacts: '通讯录', album: '相册', memo: '备忘录', calls: '通话', moments: '朋友圈' };
  /* 与线上朋友圈同一个相机图标：TA 的手机里也用「右上角相机」发布 */
  const CAMERA_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 8.2h2.5l1.3-2.1h8l1.3 2.1h2.5a1.4 1.4 0 0 1 1.4 1.4v8.2a1.4 1.4 0 0 1-1.4 1.4H4.2a1.4 1.4 0 0 1-1.4-1.4V9.6a1.4 1.4 0 0 1 1.4-1.4z"/><circle cx="12" cy="13.3" r="3.2"/></svg>';

  async function renderPeekApp(params) {
    const p = params || {};
    const roleId = p.roleId || '';
    const app = APP_TITLE[p.app] ? p.app : 'threads';
    const role = roleId ? await VP.store.getRole(roleId) : null;
    const c = await cfg();
    const view = VP.h('view ' + (c.skinFollow ? 'pk-follow' : 'pk-skin'));
    if (!role) {
      view.innerHTML = `<div class="nav"><button class="back" data-back>←</button><div class="title">${VP.esc(APP_TITLE[app])}</div></div>
        <div class="body"><div class="empty">手机不在了</div></div>`;
      view.querySelector('[data-back]').onclick = () => VP.back();
      return view;
    }
    const d = await ensure(role.id);
    const snap = d.snapshot || {};
    let list = '';
    if (app === 'threads') {
      const rows = (snap.threads || []).slice().sort((a, b) => {
        const la = a.messages[a.messages.length - 1], lb = b.messages[b.messages.length - 1];
        return (lb ? lb.at : 0) - (la ? la.at : 0);
      });
      list = rows.map(t => {
        const last = t.messages[t.messages.length - 1];
        const av = VP.avatarHtml({ name: t.name, avatarColor: colorOf(t.name) }, 'sm');
        return `<div class="row pk-row" data-thread="${VP.esc(t.id)}">
          ${av}
          <div class="grow"><div class="t">${VP.esc(t.name)}${t.tag ? `<span class="pk-tag">${VP.esc(t.tag)}</span>` : ''}</div>
            <div class="s">${VP.esc(last ? last.text : '')}</div></div>
          <div class="pk-right">${last ? hm(last.at) : ''}${t.unread ? '<i class="pk-red"></i>' : ''}</div>
        </div>`;
      }).join('') || '<div class="empty">没有会话</div>';
    } else if (app === 'contacts') {
      list = (snap.contacts || []).map((ct) => {
        const t = (snap.threads || []).find(x => x.contactId === ct.id);
        return `<div class="row pk-row" data-contact="${VP.esc(t ? t.id : '')}">
          ${VP.avatarHtml({ name: ct.name, avatarColor: ct.color }, 'sm')}
          <div class="grow"><div class="t">${VP.esc(ct.name)}</div><div class="s">${VP.esc(ct.tag || '')}</div></div>
          <span style="color:#c3c9cf">›</span>
        </div>`;
      }).join('') || '<div class="empty">通讯录是空的</div>';
    } else if (app === 'album') {
      list = (snap.album || []).map((x, i) => `<div class="pk-photo" data-idx="${i}"><span>${VP.esc(x.text)}</span><i>${hm(x.at)}</i></div>`).join('') || '<div class="empty">相册是空的</div>';
    } else if (app === 'memo') {
      list = (snap.memo || []).map((x, i) => `<div class="pk-note" data-idx="${i}"><span>${VP.esc(x.text).replace(/\n/g, '<br>')}</span><i>${hm(x.at)}</i></div>`).join('') || '<div class="empty">没有备忘</div>';
    } else {
      const av = VP.avatarHtml(role, 'sm');
      const who = VP.esc(VP.store.displayName(role));
      const roleAv = String(role.avatar || '');
      const meAv = roleAv
        ? `<div class="avatar me-avatar"><img src="${VP.esc(roleAv)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%"></div>`
        : `<div class="avatar me-avatar" style="background:${VP.esc(role.avatarColor || colorOf(VP.store.displayName(role)))}">${VP.esc(VP.store.displayName(role).slice(0, 1))}</div>`;
      const feed = (snap.moments || []).map((x, i) => {
        const cs = Array.isArray(x.comments) ? x.comments : [];
        return `<div class="moment" data-idx="${i}">
          ${av}
          <div style="flex:1;min-width:0">
            <div class="who">${who}</div>
            <div class="txt">${VP.esc(x.text).replace(/\n/g, '<br>')}</div>
            ${x.img ? `<img class="img" src="${VP.esc(x.img)}" alt="">` : (x.scene ? `<div class="ph">${VP.esc(x.scene)}</div>` : '')}
            <div class="meta">
              <span class="mt-date">${VP.fmtMomentDay ? VP.fmtMomentDay(x.at) : hm(x.at)}</span>
              <button class="cmt-toggle" data-cmt="${i}">评论${cs.length ? '(' + cs.length + ')' : ''}</button>
            </div>
            <div class="comments" id="pkCmts-${i}"${cs.length ? '' : ' style="display:none"'}>
              ${cs.map(c => `<div class="cmt"><span class="cmt-name">${VP.esc(c.authorName || '朋友')}</span><span class="cmt-colon">：</span><span class="cmt-text">${VP.esc(c.text || '')}</span></div>`).join('')}
            </div>
          </div>
        </div>`;
      }).join('');
      list = `<div class="moments-col">
        <div class="cover" style="background:linear-gradient(140deg,#33405a,#5b6b7c 55%,#8a7a86)">
          <div class="me"><div class="nm">${who}</div>${meAv}</div>
        </div>
        ${feed || `<div class="empty">${who} 还没有发布动态</div>`}
      </div>`;
    }

    const showTabs = /^(threads|contacts|moments)$/.test(app);
    const tabOf = (k) => {
      const meta = { threads: { n: '聊天', svg: PK_APPS[0].svg }, contacts: { n: '通讯录', svg: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.8 19c.4-3 2.6-4.6 5.2-4.6s4.8 1.6 5.2 4.6"/><circle cx="17" cy="9.5" r="2.4"/><path d="M15.6 14.4c2.3-.3 4.2 1.2 4.6 4"/>' }, moments: { n: '朋友圈', svg: PK_APPS[4].svg } }[k];
      return `<button class="tab ${app === k ? 'on' : ''}" data-tab="${k}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${meta.svg}</svg>${meta.n}</button>`;
    };
    /* 右上角只放本机原生操作：新建会话 / 新建备忘 / 相机发布 / 刷新生成 */
    let topAct = '';
    if (app === 'moments') topAct = `<button class="act wx-cam" id="btnNewMoment" aria-label="发布" title="发布">${CAMERA_ICON}</button>`;
    else if (app === 'threads') topAct = '<button class="act" id="btnNewThread" aria-label="新建会话">＋</button>';
    else if (app === 'memo') topAct = '<button class="act" id="btnNewMemo" aria-label="新建备忘">＋</button>';
    else topAct = '<button class="act" id="btnRefresh" aria-label="刷新">刷新</button>';

    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">${VP.esc(APP_TITLE[app])}</div>${topAct}</div>
      <div class="body">${(app === 'threads' || app === 'contacts') ? `<div class="list">${list}</div>` : list}</div>
      ${showTabs ? `<div class="tabbar">${tabOf('threads')}${tabOf('contacts')}${tabOf('moments')}</div>` : ''}`;

    view.querySelector('[data-back]').onclick = () => VP.back();
    /* 新建会话：直接创建并进入，权限完全放开 */
    const nt = view.querySelector('#btnNewThread');
    if (nt) nt.onclick = () => {
      VP.alert({
        title: '新建会话',
        html: '<input id="pkNewName" class="pk-in" type="text" maxlength="12" placeholder="对方的名字">',
        okText: '创建',
        onMount: (dlg) => { const i = dlg.querySelector('#pkNewName'); if (i) setTimeout(() => i.focus(), 50); },
        onOk: async () => {
          const el = document.getElementById('pkNewName');
          const name = String((el && el.value) || '').trim();
          if (!name) return false;
          const ct = { id: VP.uuid(), name, tag: '朋友', color: colorOf(name) };
          snap.contacts = snap.contacts || [];
          snap.contacts.push(ct);
          const th = { id: VP.uuid(), contactId: ct.id, name, tag: ct.tag, unread: false, messages: [] };
          snap.threads = snap.threads || [];
          snap.threads.unshift(th);
          await save(d);
          VP.go('peekChat', { roleId: role.id, threadId: th.id });
        }
      });
    };
    /* 新建备忘 */
    const nm = view.querySelector('#btnNewMemo');
    if (nm) nm.onclick = () => {
      VP.alert({
        title: '新建备忘',
        html: '<textarea id="pkNewMemo" class="pk-ta" rows="3" maxlength="200" placeholder="写点什么…"></textarea>',
        okText: '保存',
        onMount: (dlg) => { const t = dlg.querySelector('#pkNewMemo'); if (t) setTimeout(() => t.focus(), 50); },
        onOk: async () => {
          const el = document.getElementById('pkNewMemo');
          const v = String((el && el.value) || '').trim();
          if (!v) return false;
          snap.memo = snap.memo || [];
          snap.memo.unshift({ id: VP.uuid(), text: v, at: VP.now() });
          await save(d);
          VP.rerender();
        }
      });
    };
    /* 单页生成（只在点刷新时请求，平时 0 次请求） */
    const rb = view.querySelector('#btnRefresh');
    if (rb) rb.onclick = () => {
      VP.alert({
        title: '刷新这一页',
        html: `<div style="font-size:12.5px;line-height:1.75;color:var(--ink-2)">按角色设定生成「${VP.esc(APP_TITLE[app])}」的内容，其它页不变。失败则保留原内容。</div>`,
        okText: '刷新',
        onOk: async () => {
          VP.toast('正在刷新…');
          const ok = await VP.peek.rewriteApp(role.id, app);
          VP.toast(ok ? '已刷新' : '刷新失败，保留原内容', !ok);
          VP.rerender();
        }
      });
    };
    view.querySelectorAll('[data-thread]').forEach((row) => {
      row.onclick = () => VP.go('peekChat', { roleId: role.id, threadId: row.dataset.thread });
    });
    view.querySelectorAll('[data-contact]').forEach((row) => {
      row.onclick = () => {
        const tid2 = row.dataset.contact;
        if (tid2) VP.go('peekChat', { roleId: role.id, threadId: tid2 });
        else VP.toast('这个人还没有会话');
      };
    });
    view.querySelectorAll('.tabbar [data-tab]').forEach((tb) => {
      tb.onclick = () => {
        const k = tb.dataset.tab;
        if (k === app) return;
        if (VP.replaceTop) VP.replaceTop('peekApp', { roleId: role.id, app: k });
        else VP.go('peekApp', { roleId: role.id, app: k });
      };
    });

    const kindName = { album: '相册', memo: '备忘录', calls: '通话记录', moments: '朋友圈' }[app];
    const items = app === 'album' ? snap.album : app === 'memo' ? snap.memo : app === 'calls' ? snap.calls : app === 'moments' ? snap.moments : null;
    view.querySelectorAll('[data-cmt]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const box = view.querySelector('#pkCmts-' + btn.dataset.cmt);
        if (box) box.style.display = box.style.display === 'none' ? '' : 'none';
      };
    });
    view.querySelectorAll('[data-idx]').forEach((el) => {
      el.onclick = (ev) => {
        if (ev.target.closest('.comments,.cmt-toggle')) return;
        if (!items) return;
        const it = items[Number(el.dataset.idx)];
        if (!it) return;
        if (app === 'calls') {
          VP.confirm('删掉这条通话记录', `「${VP.esc(it.name)}」`, async () => {
            snap.calls = snap.calls.filter(x => x.id !== it.id);
            await save(d);
            await recordAction(role.id, { type: 'delete', target: '通话记录', detail: it.name });
            VP.toast('已删');
            VP.rerender();
          });
          return;
        }
        if (app === 'album') {
          VP.confirm('删掉这张照片', `「${VP.esc(it.text)}」`, async () => {
            snap.album = snap.album.filter(x => x.id !== it.id);
            await save(d);
            await recordAction(role.id, { type: 'delete', target: '相册', detail: it.text });
            VP.toast('已删');
            VP.rerender();
          });
          return;
        }
        VP.pick({
          title: app === 'memo' ? '这条备忘' : '这条朋友圈',
          options: [{ value: 'edit', label: '改内容' }, { value: 'del', label: '删掉这条' }],
          onPick: (v) => {
            if (v === 'del') {
              VP.confirm('删掉这条', `「${VP.esc(String(it.text || '').slice(0, 40))}」`, async () => {
                snap[app] = snap[app].filter(x => x.id !== it.id);
                await save(d);
                await recordAction(role.id, { type: 'delete', target: kindName, detail: it.text });
                VP.toast('已删');
                VP.rerender();
              });
              return;
            }
            VP.alert({
              title: '改内容',
              html: `<textarea id="pkEditTa" class="pk-ta" rows="3" maxlength="200">${VP.esc(it.text || '')}</textarea>`,
              okText: '保存',
              onMount: (dlg) => { const t = dlg.querySelector('#pkEditTa'); if (t) setTimeout(() => t.focus(), 50); },
              onOk: async () => {
                const t = document.getElementById('pkEditTa');
                const v2 = String((t && t.value) || '').trim();
                if (!v2) return false;
                it.text = v2;
                await save(d);
                await recordAction(role.id, { type: 'edit', target: kindName, detail: v2 });
                VP.toast('已改');
                VP.rerender();
              }
            });
          }
        });
      };
    });
    const newMomentBtn = view.querySelector('#btnNewMoment');
    if (newMomentBtn) newMomentBtn.onclick = () => postMoment(role, d, snap, () => VP.rerender());
    return view;
  }

  /* ---------- 冒充聊天：发消息 / 删消息 / 改备注 ---------- */
  async function renderPeekChat(params) {
    const p = params || {};
    const roleId = p.roleId || '';
    const role = roleId ? await VP.store.getRole(roleId) : null;
    const c = await cfg();
    const view = VP.h('view ' + (c.skinFollow ? 'pk-follow' : 'pk-skin'));
    if (!role) {
      view.innerHTML = `<div class="nav"><button class="back" data-back>←</button><div class="title">聊天</div></div>
        <div class="body"><div class="empty">手机不在了</div></div>`;
      view.querySelector('[data-back]').onclick = () => VP.back();
      return view;
    }
    const d = await ensure(role.id);
    const thread = (d.snapshot.threads || []).find(t => t.id === p.threadId);
    if (!thread) {
      view.innerHTML = `<div class="nav"><button class="back" data-back>←</button><div class="title">聊天</div></div>
        <div class="body"><div class="empty">会话不存在</div></div>`;
      view.querySelector('[data-back]').onclick = () => VP.back();
      return view;
    }
    const msgs = thread.messages.slice().sort((a, b) => (a.at || 0) - (b.at || 0));
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">${VP.esc(thread.name)}</div>
        <button class="act" id="btnRename">改备注</button></div>
      <div class="body chat-body" id="pkChatBody">
        ${msgs.map((m) => {
        const mine = m.from === 'self';
        const av = mine
          ? VP.avatarHtml(role, 'sm')
          : VP.avatarHtml({ name: thread.name, avatarColor: colorOf(thread.name) }, 'sm');
        return `<div class="mline${mine ? ' me' : ''}" data-msg="${VP.esc(m.id)}">
          ${av}<div class="bubble"><span class="msg-text">${VP.esc(m.text)}</span></div></div>`;
      }).join('') || '<div class="empty">还没有消息</div>'}
      </div>
      <div class="pk-input">
        <input id="pkInput" type="text" maxlength="120" placeholder="发一条…">
        <button class="pk-send" id="btnSend">发送</button>
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();
    const body = view.querySelector('#pkChatBody');
    if (body) body.scrollTop = body.scrollHeight;
    const rename = view.querySelector('#btnRename');
    if (rename) {
      rename.onclick = () => {
        VP.alert({
          title: '改备注',
          html: `<input id="pkRemark" class="pk-in" type="text" maxlength="12" value="${VP.esc(thread.name)}">`,
          okText: '保存',
          onMount: (dlg) => { const i = dlg.querySelector('#pkRemark'); if (i) setTimeout(() => { i.focus(); i.select(); }, 50); },
          onOk: async () => {
            const el = document.getElementById('pkRemark');
            const name = String((el && el.value) || '').trim();
            if (!name) return false;
            const old = thread.name;
            thread.name = name;
            const contact = (d.snapshot.contacts || []).find(x => x.id === thread.contactId);
            if (contact) contact.name = name;
            await save(d);
            await recordAction(role.id, { type: 'edit', target: old, detail: name });
            VP.rerender();
          }
        });
      };
    }
    view.querySelectorAll('[data-msg]').forEach((el) => {
        el.onclick = () => {
          const id = el.dataset.msg;
          const m = thread.messages.find(x => x.id === id);
          if (!m) return;
          VP.alert({
            title: '删掉这条消息',
            html: `<div style="font-size:12.5px;line-height:1.7;color:var(--ink-2)">「${VP.esc(String(m.text).slice(0, 40))}」</div>`,
            okText: '删掉',
            onOk: async () => {
              thread.messages = thread.messages.filter(x => x.id !== id);
              await save(d);
              await recordAction(role.id, { type: 'delete', target: thread.name, detail: String(m.text).slice(0, 20) });
              VP.toast('已删除');
              VP.rerender();
            }
          });
        };
      });
    const send = view.querySelector('#btnSend');
    if (send) {
      const input = view.querySelector('#pkInput');
      const doSend = async () => {
        const text = String((input && input.value) || '').trim();
        if (!text) return;
        thread.messages.push({ id: VP.uuid(), from: 'self', text, at: VP.now() });
        thread.unread = false;
        if (thread.tag === '你') {
          /* 发给「你」= 直接写进你和 TA 的真实聊天，看起来就是 TA 发来的 */
          try {
            const session = await VP.flow.getSession(role.id);
            await VP.flow.addMessage(session, 'ai', text, false);
          } catch (e) { /* 写失败仍留在 TA 手机的会话里 */ }
        } else {
          thread.messages.push({ id: VP.uuid(), from: 'other', text: localReply(text), at: VP.now() + 1000 });
        }
        await save(d);
        await recordAction(role.id, { type: 'send', target: thread.name, detail: text });
        VP.toast('已发送');
        VP.rerender();
      };
      send.onclick = doSend;
      if (input) input.onkeydown = (e) => { if (e.key === 'Enter') doSend(); };
    }
    return view;
  }

  /* ---------- 设置：只留内容生成/清空与外观 ---------- */
  async function renderPeekSetting(params) {
    const p = params || {};
    const roleId = p.roleId || '';
    const c = await cfg();
    const view = VP.h('view ' + (c.skinFollow ? 'pk-follow' : 'pk-skin'));
    const roles = await peekRoles();
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">手机设置</div></div>
      <div class="body">
        ${roleId ? `<div class="pk-sec">
          <div class="pk-sec-hd"><b>手机内容</b><span>默认空白</span></div>
          <p class="pk-desc" style="margin-top:0">默认不预置任何内容；只在点刷新时按角色设定生成。</p>
          <button class="pk-line" id="btnRewriteAll">刷新生成整机</button>
          <button class="pk-line" id="btnResetLocal">清空为空白</button>
        </div>` : ''}
        <div class="pk-sec">
          <div class="pk-sec-hd"><b>手机外观</b></div>
          <div class="pk-seg" id="segSkin">
            <button data-skin="follow" class="${c.skinFollow ? 'on' : ''}">跟随全局主题</button>
            <button data-skin="fixed" class="${c.skinFollow ? '' : 'on'}">固定默认皮肤</button>
          </div>
        </div>
        ${roles.length > 1 ? `<div class="pk-sec">
          <button class="pk-line" id="btnSwitchRole" style="margin-top:0">换个人 · ${VP.esc((roles.find(r => r.id === roleId) || roles[0]).name)} ›</button>
        </div>` : ''}
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();
    view.querySelectorAll('#segSkin [data-skin]').forEach((btn) => {
      btn.onclick = async () => {
        await saveCfg({ skinFollow: btn.dataset.skin === 'follow' });
        VP.rerender();
      };
    });
    const sw = view.querySelector('#btnSwitchRole');
    if (sw) sw.onclick = () => {
      VP.pick({
        title: '换个人',
        value: roleId || roles[0].id,
        options: roles.map(r => ({ value: r.id, label: VP.store.displayName(r) })),
        onPick: (v) => { VP.replaceTop('peek', { roleId: v }); }
      });
    };
    const rw = view.querySelector('#btnRewriteAll');
    if (rw) rw.onclick = () => {
      VP.confirm('刷新生成整机', '按角色设定生成这台手机的内容，失败保留原内容。继续？', async () => {
        VP.toast('正在生成…');
        const ok = await VP.peek.rewriteAll(roleId);
        VP.toast(ok ? '已生成' : '生成失败，保留原内容', !ok);
        VP.rerender();
      });
    };
    const rl = view.querySelector('#btnResetLocal');
    if (rl) rl.onclick = async () => {
      await VP.peek.resetLocal(roleId);
      VP.toast('已清空');
      VP.rerender();
    };
    return view;
  }

  /* ================= 注册视图 + 对外接口 ================= */
  VP.registerView('peek', renderPeek);
  VP.registerView('peekApp', renderPeekApp);
  VP.registerView('peekChat', renderPeekChat);
  VP.registerView('peekSetting', renderPeekSetting);

  VP.peek = {
    cfg, saveCfg, load, ensure, rewriteAll, rewriteApp, resetLocal,
    recordAction, deliver, takeReactionHint, resume,
    buildLocal, localReply
  };
})();
