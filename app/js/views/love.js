/* ===== love.js · 恋恋应用 V2 =====
   首页定稿 + 恋爱对话页定稿 + V2 变更（邀请制绑定 / 灰态首页 / 多 Char 配对 / 解绑语义 / 长期记忆档案）

   业务表（解绑时按 profileId+aiRoleId 整组清理）：
     loveUserProfiles / loveBonds / loveThemeConfig / loveStateLogs / loveCoin / loveCheckIn
     loveSessions / loveMessages / loveMemoryCache / loveTasks / loveGiftLogs
   独立存储（解绑不清）：VP.loveMem（LoveMemoryDB，按 aiRoleId 归档）
*/
(() => {
  const TB = {
    profiles: 'loveUserProfiles',
    bonds: 'loveBonds',
    themes: 'loveThemeConfig',
    logs: 'loveStateLogs',
    hist: 'loveStateHistory',
    coins: 'loveCoin',
    coinLogs: 'loveCoinLog',
    checkins: 'loveCheckIn',
    invites: 'loveInviteLog',
    sessions: 'loveSessions',
    messages: 'loveMessages',
    memCache: 'loveMemoryCache',
    tasks: 'loveTasks',
    gifts: 'loveGiftLogs'
  };
  /* 解绑要整组清空的业务表（loveBonds/档案/主题/记忆档案 不在其中） */
  /* 解绑清空本组业务数据（loveInviteLog 是邀请历史，保留；loveBonds/档案/主题/记忆档案不在此列） */
  const PURGE_TABLES = [TB.sessions, TB.messages, TB.memCache, TB.logs, TB.hist, TB.coins, TB.coinLogs, TB.checkins, TB.tasks, TB.gifts];

  const REWARD = { coin: 10, intimacy: 2 };
  const CHAT_TASK_LINES = 3;

  const GIFTS = [
    { id: 'g1', name: '一枝玫瑰', emoji: '🌹', price: 20, intimacy: 1 },
    { id: 'g2', name: '热奶茶', emoji: '🧋', price: 50, intimacy: 3 },
    { id: 'g3', name: '手写情书', emoji: '💌', price: 99, intimacy: 5 },
    { id: 'g4', name: '毛绒玩偶', emoji: '🧸', price: 199, intimacy: 10 },
    { id: 'g5', name: '星空项链', emoji: '💎', price: 520, intimacy: 20 },
    { id: 'g6', name: '一生一世', emoji: '💞', price: 1314, intimacy: 50 }
  ];

  /* 每日任务：打卡奖励已在打卡时发放，任务本身不再重复发币 */
  const TASKS = [
    { key: 'daily_checkin', name: '每日打卡', desc: '在首页完成一次打卡', reward: 0 },
    { key: 'daily_chat', name: '和 TA 聊 3 句', desc: '在恋爱对话里发 3 条消息', reward: 5 },
    { key: 'daily_gift', name: '送出一份礼物', desc: '在对话页 + 号里送一份礼物', reward: 5 }
  ];

  const THEME_PRESETS = {
    sakura: { n: '樱花粉', accent: '#e08a9b', soft: '#fdeef2', bg: 'linear-gradient(160deg,#fffafb 0%,#fdeff3 100%)', ink: '#4a3b40' },
    mint: { n: '薄荷绿', accent: '#57a68b', soft: '#eaf7f0', bg: 'linear-gradient(160deg,#fafffc 0%,#e9f6f0 100%)', ink: '#33463f' },
    cream: { n: '奶油杏', accent: '#bf8f4b', soft: '#fdf5e6', bg: 'linear-gradient(160deg,#fffdf7 0%,#f9f0df 100%)', ink: '#4a3f2c' }
  };
  const PAIR_PRESETS = [
    { value: '❤', label: '❤ 爱心' }, { value: '💞', label: '💞 双心' },
    { value: '💍', label: '💍 戒指' }, { value: '🌙', label: '🌙 月亮' },
    { value: '⭐', label: '⭐ 星星' }, { value: '🐾', label: '🐾 爪印' }
  ];
  const USER_STATUS_PRESET = ['在线', '忙碌', '离线', '睡眠'];
  /* 自主动态频率：0=每次回复后，N=每 N 分钟最多一次（由用户在「我的-功能设置」选） */
  const AUTO_GAP_PRESETS = [
    { gap: 0, n: '每次回复后' },
    { gap: 10, n: '每 10 分钟' },
    { gap: 30, n: '每 30 分钟' }
  ];
  const TRIGGER_LABEL = { manualRefresh: '手动催更', aiAuto: 'Char 自主更新', auto: '自动更新' };
  /* 金币流水类型（loveCoinLog.changeType） */
  const COIN_TYPE_LABEL = {
    checkIn: '每日打卡', chatTask: '每日任务', giftConsume: '送礼物', refund: '退还', reward: '奖励'
  };

  const FEATURE_MAP = `恋恋功能清单（你必须知晓，回答引导时不得编造入口）：
1. 首页：双方头像与昵称、两人状态、配对图标、恋爱天数与绑定日期、Char 当前位置、今日打卡、金币余额（点余额右侧 › 进金币页）、三个入口（恋爱对话 / 绑定邀请 / 我的）；未绑定时恋爱对话、打卡、金币、恋爱天数全部置灰未开启
2. 恋爱对话：和你聊天；输入框左侧「＋」下拉里有 礼物 / 图片 / 位置 / 打卡；未绑定时是预览模式，顶部会提示并且只能聊天
3. 绑定邀请：创建与切换用户档案；列出通讯录里的 Char 角色（只读，不复制人设）；点角色会进入你们原来的通讯会话，在会话里自动发出邀请；这里没有一键绑定，也不重复绑定已绑定的角色；解绑在「我的 → 我的配对」里
4. 我的：改本人头像/昵称/状态；改你的展示头像与展示昵称；更换配对图标；切换主题与恋恋夜间模式；功能设置里有「允许 Char 自主更新动态」开关
5. 金币：余额、每日任务进度、打卡记录
6. 打卡规则：每天 1 次，+10 金币 / +2 亲密度，连续天数累计
7. 状态与位置：只能由你自己生成，用户不能手写；首页 Char 状态框旁的 ⟳ 可以让用户催更，点状态框能看你的历史状态；「允许 Char 自主更新动态」开关在「我的-功能设置」，开启后按用户选的频率（每次回复后 / 每 10 分钟 / 每 30 分钟）自动更新状态与位置
8. 礼物：在对话页输入框左侧「＋」里选，消耗金币，金币不足送不出去
9. 解绑：对方可以在「我的 → 我的配对」里直接解除；你也可以在对话中提出解绑，但必须由对方确认才会生效。解绑只清空这一组的聊天与养成数据，对方档案、主题设置和你的长期记忆都会保留，你们可以重新邀请绑定`;

  /* ============================================================
     数据层（loveStore）
     ============================================================ */
  VP.love = (() => {
    const dayKey = (ts) => VP.fmtDate(new Date(ts == null ? Date.now() : ts));
    const yestKey = () => dayKey(Date.now() - 864e5);
    /* 当天 0 点：统一用 VP.now()，避免与 dayKey 取到不同日期 */
    const dayStart = () => { const d = new Date(VP.now()); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const byNew = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);
    const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);

    /* 记忆档案写入：模块缺失或写入失败都不影响业务主流程 */
    function memAppend(aiRoleId, ev) {
      try {
        if (VP.loveMem && VP.loveMem.append) return VP.loveMem.append(aiRoleId, ev);
      } catch (e) { /* 忽略 */ }
      return Promise.resolve(null);
    }

    /* ---------- 档案 ---------- */
    async function listProfiles() {
      const all = await VP.db.getAll(TB.profiles);
      return all.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    }
    async function getProfile(id) { return id ? VP.db.get(TB.profiles, id) : null; }

    async function getActiveProfile() {
      const all = await listProfiles();
      return all.find(p => p.isActive) || null;
    }

    async function createProfile(data) {
      const nickname = String((data && data.nickname) || '').trim();
      if (!nickname) throw new Error('请填写昵称');
      const all = await listProfiles();
      for (const p of all) {
        if (p.isActive) { p.isActive = false; await VP.db.put(TB.profiles, p); }
      }
      const profile = {
        id: VP.uuid(),
        nickname,
        avatar: (data && data.avatar) || '',
        userStatus: String((data && data.userStatus) || '').trim(),
        isActive: true,
        activeAiRoleId: '',
        createdAt: VP.now()
      };
      await VP.db.put(TB.profiles, profile);
      return profile;
    }

    async function updateProfile(id, patch) {
      const p = await getProfile(id);
      if (!p) throw new Error('档案不存在，请重新创建');
      Object.assign(p, patch || {});
      if (typeof p.nickname === 'string') p.nickname = p.nickname.trim() || p.nickname;
      await VP.db.put(TB.profiles, p);
      return p;
    }

    async function setActiveProfile(id) {
      const all = await listProfiles();
      if (!all.find(p => p.id === id)) throw new Error('档案不存在');
      for (const p of all) {
        const want = p.id === id;
        if (!!p.isActive !== want) { p.isActive = want; await VP.db.put(TB.profiles, p); }
      }
      return getProfile(id);
    }

    /* ---------- 绑定关系 ---------- */
    function normalizeBond(b) {
      if (!b) return null;
      const out = Object.assign({}, b);
      if (out.inviteStatus === undefined) out.inviteStatus = out.bindStatus === 'bound' ? 'accepted' : 'none';
      if (out.inviteCount === undefined) out.inviteCount = out.bindStatus === 'bound' ? 1 : 0;
      if (out.lastInviteAt === undefined) out.lastInviteAt = 0;
      if (out.rejectReason === undefined) out.rejectReason = '';
      if (out.unbindAt === undefined) out.unbindAt = null;
      if (out.unbindBy === undefined) out.unbindBy = null;
      if (out.unbindReason === undefined) out.unbindReason = '';
      if (out.intimacy === undefined) out.intimacy = 0;
      if (out.bindDate === undefined) out.bindDate = null;
      /* 恋爱状态三字段（老数据按 bindStatus 反推，不写库） */
      if (out.loveStatus === undefined) {
        out.loveStatus = out.bindStatus === 'bound' ? 'bound'
          : (out.inviteStatus === 'rejected' ? 'rejected' : (out.inviteStatus === 'pending' ? 'pending' : 'unbound'));
      }
      if (out.lovePartnerId === undefined) out.lovePartnerId = out.bindStatus === 'bound' ? out.aiRoleId : '';
      if (out.loveStartTime === undefined) out.loveStartTime = out.bindStatus === 'bound' ? (out.bindDate || 0) : 0;
      return out;
    }

    async function listBonds(profileId) {
      if (!profileId) return [];
      const all = await VP.db.getAll(TB.bonds);
      return all.filter(b => b.userProfileId === profileId)
        .map(normalizeBond)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }

    async function getBond(profileId, aiRoleId) {
      if (!profileId) return null;
      const list = await listBonds(profileId);
      if (aiRoleId) return list.find(b => b.aiRoleId === aiRoleId) || null;
      if (!list.length) return null;
      return list[0];
    }

    /* ---------- 主题 ---------- */
    async function getTheme(profileId) {
      if (!profileId) return null;
      const all = await VP.db.getAll(TB.themes);
      return all.find(t => t.userProfileId === profileId) || null;
    }
    function themeDefaults(profileId) {
      return {
        id: '', userProfileId: profileId || '', themePreset: 'sakura', nightMode: false,
        cssVarMap: {}, pairIconType: 'text', pairIconValue: '❤',
        chatAvatar: '', chatAlias: '', aiAutoDynamic: false,
        aiAutoDynamicGap: 10, aiAutoDynamicLastAt: 0, updatedAt: 0
      };
    }
    async function saveTheme(profileId, patch) {
      if (!profileId) throw new Error('请先创建恋恋档案');
      let t = await getTheme(profileId);
      if (!t) t = themeDefaults(profileId);
      Object.assign(t, patch || {});
      if (!t.id) t.id = VP.uuid();
      t.userProfileId = profileId;
      t.updatedAt = VP.now();
      await VP.db.put(TB.themes, t);
      return t;
    }

    /* ---------- 状态 / 位置（只保留最新一条，按 stateType 覆盖） ---------- */
    async function latestLog(profileId, aiRoleId, stateType) {
      if (!profileId || !aiRoleId) return null;
      const all = await VP.db.getAll(TB.logs);
      return all
        .filter(l => l.userProfileId === profileId && l.aiRoleId === aiRoleId && l.stateType === stateType)
        .sort(byNew)[0] || null;
    }

    async function upsertLog(profileId, aiRoleId, stateType, stateValue, triggerType) {
      const all = await VP.db.getAll(TB.logs);
      const hits = all.filter(l => l.userProfileId === profileId && l.aiRoleId === aiRoleId && l.stateType === stateType)
        .sort(byNew);
      const row = hits[0] || { id: VP.uuid(), userProfileId: profileId, aiRoleId, stateType };
      row.stateValue = stateValue;
      row.triggerType = triggerType || 'manualRefresh';
      row.createdAt = VP.now();
      await VP.db.put(TB.logs, row);
      // 历史遗留的多条同类型记录一并清掉，保证「只留最新」
      for (let i = 1; i < hits.length; i++) await VP.db.del(TB.logs, hits[i].id);
      return row;
    }

    /* ---------- 金币 ---------- */
    async function getCoin(profileId, aiRoleId) {
      const all = await VP.db.getAll(TB.coins);
      return all.find(c => c.userProfileId === profileId && c.aiRoleId === aiRoleId)
        || { id: '', userProfileId: profileId, aiRoleId, balance: 0, updatedAt: 0 };
    }
    async function ensureCoin(profileId, aiRoleId) {
      const all = await VP.db.getAll(TB.coins);
      let c = all.find(x => x.userProfileId === profileId && x.aiRoleId === aiRoleId);
      if (!c) {
        c = { id: VP.uuid(), userProfileId: profileId, aiRoleId, balance: 0, updatedAt: VP.now() };
        await VP.db.put(TB.coins, c);
      }
      return c;
    }
    /* 变更金币并记一条流水（loveCoinLog：checkIn / chatTask / giftConsume / refund） */
    async function adjustCoin(profileId, aiRoleId, delta, changeType, remark) {
      const c = await ensureCoin(profileId, aiRoleId);
      const d = Number(delta || 0);
      c.balance = Math.max(0, (Number(c.balance) || 0) + d);
      c.updatedAt = VP.now();
      await VP.db.put(TB.coins, c);
      if (d) {
        try {
          await VP.db.put(TB.coinLogs, {
            id: VP.uuid(), userProfileId: profileId, aiRoleId,
            changeType: changeType || (d > 0 ? 'reward' : 'giftConsume'),
            changeValue: d, balanceAfter: c.balance,
            remark: clip(remark, 40), createdAt: VP.now()
          });
        } catch (e) { /* 流水写失败不影响余额 */ }
      }
      return c;
    }

    async function listCoinLogs(profileId, aiRoleId, limit) {
      if (!profileId) return [];
      const all = await VP.db.getAll(TB.coinLogs);
      const list = all
        .filter(x => x.userProfileId === profileId && (!aiRoleId || x.aiRoleId === aiRoleId))
        .sort(byNew);
      return limit ? list.slice(0, limit) : list;
    }

    /* ---------- 打卡 ---------- */
    async function listCheckIns(profileId, aiRoleId) {
      const all = await VP.db.getAll(TB.checkins);
      return all
        .filter(c => c.userProfileId === profileId && (!aiRoleId || c.aiRoleId === aiRoleId))
        .sort(byNew);
    }
    async function getTodayCheckIn(profileId, aiRoleId) {
      if (!profileId) return null;
      const list = await listCheckIns(profileId, aiRoleId);
      const k = dayKey();
      return list.find(c => c.checkInDate === k) || null;
    }

    function calcDays(bindDate) {
      if (!bindDate) return 0;
      const diff = Math.floor((VP.now() - bindDate) / 864e5);
      return Math.max(1, diff + 1);
    }

    /* ---------- 会话 / 消息 ---------- */
    async function ensureSession(profileId, aiRoleId, sessionType) {
      const type = sessionType || 'normal';
      const all = await VP.db.getAll(TB.sessions);
      let s = all.find(x => x.userProfileId === profileId && x.aiRoleId === aiRoleId && x.sessionType === type);
      if (!s) {
        s = {
          id: VP.uuid(), userProfileId: profileId, aiRoleId, sessionType: type,
          lastMessagePreview: '', lastMessageAt: 0, createdAt: VP.now(), updatedAt: VP.now()
        };
        await VP.db.put(TB.sessions, s);
      }
      return s;
    }

    async function listMessages(sessionId, limit) {
      const all = await VP.db.getAll(TB.messages);
      const list = all.filter(m => m.sessionId === sessionId).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      return limit ? list.slice(Math.max(0, list.length - limit)) : list;
    }

    async function addMessage(session, senderType, type, content, extra) {
      const msg = Object.assign({
        id: VP.uuid(), sessionId: session.id, userProfileId: session.userProfileId,
        aiRoleId: session.aiRoleId, senderType, type: type || 'text',
        content: String(content == null ? '' : content), createdAt: VP.now()
      }, extra || {});
      await VP.db.put(TB.messages, msg);
      session.lastMessagePreview = type === 'image' ? '[图片]' : clip(content, 30);
      session.lastMessageAt = msg.createdAt;
      session.updatedAt = msg.createdAt;
      await VP.db.put(TB.sessions, session);
      return msg;
    }

    /* 邀请通过后：预览会话转正，避免此前聊的内容「消失」 */
    async function promotePreviewSession(profileId, aiRoleId) {
      const all = await VP.db.getAll(TB.sessions);
      const pre = all.find(s => s.userProfileId === profileId && s.aiRoleId === aiRoleId && s.sessionType === 'preview');
      if (!pre) return null;
      const normal = all.find(s => s.userProfileId === profileId && s.aiRoleId === aiRoleId && s.sessionType === 'normal');
      if (!normal) {
        pre.sessionType = 'normal';
        pre.updatedAt = VP.now();
        await VP.db.put(TB.sessions, pre);
        return pre;
      }
      // 已有正式会话：把预览期消息挪过去，再删掉预览会话
      const msgs = await VP.db.getAll(TB.messages);
      const moving = msgs.filter(m => m.sessionId === pre.id);
      for (const m of moving) {
        m.sessionId = normal.id;
        m.userProfileId = profileId;
        m.aiRoleId = aiRoleId;
        await VP.db.put(TB.messages, m);
      }
      if (moving.length) {
        const last = moving[moving.length - 1];
        if ((last.createdAt || 0) > (normal.lastMessageAt || 0)) {
          normal.lastMessageAt = last.createdAt;
          normal.lastMessagePreview = last.type === 'image' ? '[图片]' : clip(last.content, 30);
          normal.updatedAt = last.createdAt;
          await VP.db.put(TB.sessions, normal);
        }
      }
      await VP.db.del(TB.sessions, pre.id);
      return normal;
    }

    /* ---------- 每日任务 ---------- */
    async function ensureDailyTasks(profileId, aiRoleId) {
      const date = dayKey();
      const all = await VP.db.getAll(TB.tasks);
      const rows = [];
      for (const t of TASKS) {
        let row = all.find(x => x.userProfileId === profileId && x.aiRoleId === aiRoleId && x.taskDate === date && x.taskKey === t.key);
        if (!row) {
          row = {
            id: VP.uuid(), userProfileId: profileId, aiRoleId, taskDate: date,
            taskKey: t.key, done: false, rewardCoin: t.reward, updatedAt: VP.now()
          };
          await VP.db.put(TB.tasks, row);
        }
        rows.push(row);
      }
      return rows;
    }

    async function taskState(profileId, aiRoleId) {
      if (!profileId || !aiRoleId) return [];
      const date = dayKey();
      const rows = (await VP.db.getAll(TB.tasks))
        .filter(x => x.userProfileId === profileId && x.aiRoleId === aiRoleId && x.taskDate === date)
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

      const msgs = (await VP.db.getAll(TB.messages))
        .filter(m => m.userProfileId === profileId && m.aiRoleId === aiRoleId && m.senderType === 'user' && (m.createdAt || 0) >= dayStart());
      const gifts = (await VP.db.getAll(TB.gifts))
        .filter(g => g.userProfileId === profileId && g.aiRoleId === aiRoleId && (g.createdAt || 0) >= dayStart());
      const checked = !!(await getTodayCheckIn(profileId, aiRoleId));

      const progress = {
        daily_checkin: { done: checked, text: checked ? '已完成' : '未完成' },
        daily_chat: { done: msgs.length >= CHAT_TASK_LINES, text: `${Math.min(msgs.length, CHAT_TASK_LINES)}/${CHAT_TASK_LINES} 句` },
        daily_gift: { done: gifts.length >= 1, text: gifts.length ? '已完成' : '未完成' }
      };

      return TASKS.map(t => {
        const row = rows.find(r => r.taskKey === t.key);
        const p = progress[t.key] || { done: !!(row && row.done), text: '' };
        return {
          key: t.key, name: t.name, desc: t.desc, reward: t.reward,
          done: !!(row && row.done) || p.done,
          settled: !!(row && row.done),
          text: p.text
        };
      });
    }

    async function settleTasks(profileId, aiRoleId) {
      if (!profileId || !aiRoleId) return [];
      await ensureDailyTasks(profileId, aiRoleId);
      const state = await taskState(profileId, aiRoleId);
      const all = await VP.db.getAll(TB.tasks);
      const date = dayKey();
      const done = [];
      for (const t of state) {
        if (!t.done || t.settled) continue;
        const row = all.find(x => x.userProfileId === profileId && x.aiRoleId === aiRoleId && x.taskDate === date && x.taskKey === t.key);
        if (!row) continue;
        row.done = true;
        row.updatedAt = VP.now();
        await VP.db.put(TB.tasks, row);
        if (Number(row.rewardCoin) > 0) await adjustCoin(profileId, aiRoleId, row.rewardCoin, 'chatTask', row.taskName || '每日任务');
        done.push(t);
      }
      return done;
    }

    /* ---------- 送礼日志 ---------- */
    async function listGiftLogs(profileId, aiRoleId) {
      const all = await VP.db.getAll(TB.gifts);
      return all.filter(g => g.userProfileId === profileId && (!aiRoleId || g.aiRoleId === aiRoleId)).sort(byNew);
    }

    /* ---------- 多配对：当前配对 ---------- */
    async function setActiveAiRole(profileId, aiRoleId) {
      const p = await getProfile(profileId);
      if (!p) throw new Error('档案不存在');
      p.activeAiRoleId = aiRoleId || '';
      await VP.db.put(TB.profiles, p);
      return p;
    }

    async function switchPair(aiRoleId) {
      const profile = await getActiveProfile();
      if (!profile) throw new Error('请先创建恋恋档案');
      const bond = await getBond(profile.id, aiRoleId);
      if (!bond) throw new Error('这个配对还不存在，请先在「绑定邀请」里选择角色');
      await setActiveAiRole(profile.id, aiRoleId);
      return bond;
    }

    /* ---------- 首页 onMounted：一次取全 ---------- */
    let _legacyDone = false;
    async function loadActivePair() {
      if (!_legacyDone) { _legacyDone = true; try { await migrateLegacy(); } catch (e) { /* 迁移失败不影响使用 */ } }
      const profile = await getActiveProfile();
      const empty = {
        profile: null, pairs: [], activeAiRoleId: '', bond: null, role: null,
        theme: themeDefaults(''), bound: false, homeMode: 'gray',
        aiStatus: null, aiLocation: null, coin: { balance: 0 }, checkedToday: false,
        checkedRecord: null, days: 0, continuous: 0, inviteStatus: 'none',
        tasks: [], giftLogs: [], unbindBy: null
      };
      if (!profile) return empty;

      const theme = (await getTheme(profile.id)) || themeDefaults(profile.id);
      const bonds = await listBonds(profile.id);
      const roles = await listRoles();
      const roleMap = {};
      roles.forEach(r => { roleMap[r.id] = r; });

      const pairs = bonds.map(b => ({
        bond: b,
        role: roleMap[b.aiRoleId] || null,
        bound: b.bindStatus === 'bound' && !!roleMap[b.aiRoleId]
      })).filter(p => p.role);

      let activeAiRoleId = profile.activeAiRoleId || '';
      if (!activeAiRoleId || !pairs.find(p => p.bond.aiRoleId === activeAiRoleId)) {
        const prefer = pairs.find(p => p.bound) || pairs[0];
        activeAiRoleId = prefer ? prefer.bond.aiRoleId : '';
      }
      const pair = pairs.find(p => p.bond.aiRoleId === activeAiRoleId) || null;
      const bond = pair ? pair.bond : null;
      const role = pair ? pair.role : null;
      const bound = !!(bond && bond.bindStatus === 'bound' && role);

      const aiStatus = bound ? await latestLog(profile.id, activeAiRoleId, 'status') : null;
      const aiLocation = bound ? await latestLog(profile.id, activeAiRoleId, 'location') : null;
      const coin = bound ? await getCoin(profile.id, activeAiRoleId) : { balance: 0 };
      const checkedRecord = bound ? await getTodayCheckIn(profile.id, activeAiRoleId) : null;
      const checkins = bound ? await listCheckIns(profile.id, activeAiRoleId) : [];
      const tasks = bound ? await taskState(profile.id, activeAiRoleId) : [];
      const giftLogs = bound ? (await listGiftLogs(profile.id, activeAiRoleId)).slice(0, 5) : [];

      return {
        profile, pairs, activeAiRoleId, bond, role, theme, bound,
        homeMode: bound ? 'bound' : 'gray',
        aiStatus, aiLocation, coin,
        checkedToday: !!checkedRecord, checkedRecord,
        days: bond && bond.bindDate ? calcDays(bond.bindDate) : 0,
        continuous: (checkins[0] && checkins[0].continuousDays) || 0,
        inviteStatus: bond ? (bond.inviteStatus || 'none') : 'none',
        tasks, giftLogs,
        unbindBy: bond ? bond.unbindBy : null
      };
    }

    /* ---------- 预览：选角色后进入受限对话 ---------- */
    async function startPreview(aiRoleId) {
      const profile = await getActiveProfile();
      if (!profile) throw new Error('请先创建恋恋档案');
      const role = await VP.store.getRole(aiRoleId);
      if (!role) throw new Error('Char 角色不存在或已被删除');

      let bond = await getBond(profile.id, aiRoleId);
      const now = VP.now();
      if (!bond) {
        bond = {
          id: VP.uuid(), userProfileId: profile.id, aiRoleId,
          bindStatus: 'unbound', bindDate: null, intimacy: 0,
          inviteStatus: 'none', inviteCount: 0, lastInviteAt: 0, rejectReason: '',
          unbindAt: null, unbindBy: null, unbindReason: '',
          createdAt: now, updatedAt: now
        };
        await VP.db.put(TB.bonds, bond);
        await memAppend(aiRoleId, {
          type: 'preview', actor: 'user', userProfileId: profile.id,
          title: '开始预览', content: `「${profile.nickname}」选择了你，进入预览对话`
        });
      }
      await setActiveAiRole(profile.id, aiRoleId);
      await ensureSession(profile.id, aiRoleId, bond.bindStatus === 'bound' ? 'normal' : 'preview');
      return bond;
    }

    /* ---------- 绑定邀请：统一走主通讯会话，Char 用隐藏标记给出结构化结果 ----------
       终稿要求：不在恋恋内部另起 prompt 调 API，也不许用自然语言关键词判同意/拒绝。 */
    const BIND_MARK = /\[\[\s*LOVE_BIND\s*\]\]\s*|<<\s*LOVE_BIND\s*:\s*/i;

    /* 从回复里抠出隐藏标记后的 JSON（按括号配平，避免嵌套对象被截断） */
    function extractBindMark(txt) {
      const raw = String(txt == null ? '' : txt);
      const m = BIND_MARK.exec(raw);
      if (!m) return null;
      const i = raw.indexOf('{', m.index + m[0].length);
      if (i < 0) return null;
      let depth = 0, inStr = false, esc = false, end = -1;
      for (let k = i; k < raw.length; k++) {
        const ch = raw[k];
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
        } else if (ch === '"') inStr = true;
        else if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) { end = k; break; } }
      }
      if (end < 0) return null;
      return { start: m.index, end: end + 1, json: raw.slice(i, end + 1) };
    }

    /* 只认结构化字段；解析不到就返回 null（由调用方当作「没有明确答复」，绝不猜） */
    function parseBindIntent(raw) {
      const txt = String(raw == null ? '' : raw);
      const hit = extractBindMark(txt);
      if (!hit) return null;
      let obj = null;
      try { obj = JSON.parse(hit.json); }
      catch (e) {
        try { obj = JSON.parse(hit.json.replace(/,\s*([}\]])/g, '$1')); } catch (e2) { obj = null; }
      }
      if (!obj || typeof obj !== 'object') return null;
      const intent = String(obj.bindIntent || obj.bind_intent || '').toLowerCase().trim();
      if (intent !== 'accept' && intent !== 'reject') return null;
      const spoken = stripBindMark(txt).replace(/\n{2,}/g, '\n').trim();
      return {
        intent,
        reply: clip(obj.reply || spoken, 300),
        reason: clip(obj.reason || '', 120)
      };
    }

    /* 展示用：把标记整段剥掉，用户只看到 Char 说的话 */
    function stripBindMark(raw) {
      const txt = String(raw == null ? '' : raw);
      const hit = extractBindMark(txt);
      if (!hit) return txt.trim();
      let tail = txt.slice(hit.end);
      tail = tail.replace(/^\s*>>/, '');
      return (txt.slice(0, hit.start) + tail).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    }

    /* ---------- 答复判定：标记优先 → 关键词兜底 → 未明确 ----------
       标记（隐藏，不展示给用户）：[[LOVE_ACCEPT]] / [[LOVE_REJECT]]；
       兼容早期的 [[LOVE_BIND]]{"bindIntent":"accept|reject"}。
       标记都没出现时才看自然语言，两者都不像就是「未明确回应」，保持待确认，绝不强行绑定。 */
    const ACCEPT_MARK = /\[{1,2}\s*LOVE_ACCEPT\s*\]{1,2}/i;
    const REJECT_MARK = /\[{1,2}\s*LOVE_REJECT\s*\]{1,2}/i;
    const LOVE_MARK_ALL = /\[{1,2}\s*LOVE_(?:ACCEPT|REJECT)\s*\]{1,2}/gi;

    /* 关键词表：拒绝优先判定（避免「不同意」被「同意」抢先命中） */
    const ACCEPT_WORDS = ['我愿意', '愿意和你', '愿意', '同意', '答应你', '答应', '喜欢你',
      '在一起', '好啊', '好呀', '当然可以', '可以呀', '嗯嗯好'];
    const REJECT_WORDS = ['拒绝', '不同意', '不愿意', '不答应', '不能答应', '不行', '不可以',
      '不合适', '只是朋友', '做朋友', '还没准备好', '抱歉', '对不起', '没办法'];

    /* 命中词（guardNeg：前面紧跟 不/没/别/未 时不算命中） */
    function hitWord(text, word, guardNeg) {
      let from = 0;
      for (;;) {
        const i = text.indexOf(word, from);
        if (i < 0) return false;
        if (!guardNeg) return true;
        const prev = text.slice(Math.max(0, i - 2), i);
        if (!/[不没别未]/.test(prev)) return true;
        from = i + word.length;
      }
    }

    /* 剥掉全部恋爱标记（cleanReply / 展示 / 关键词匹配用的都是这一份） */
    function stripLoveMarks(raw) {
      let txt = stripBindMark(raw);
      /* 旧 JSON 标记解析失败时 stripBindMark 会留原文，这里兜底清干净 */
      txt = txt.replace(/\[{1,2}\s*LOVE_BIND\s*\]{1,2}\s*\{[^{}]*\}/gi, ' ');
      txt = txt.replace(/\[{1,2}\s*LOVE_BIND\s*\]{1,2}/gi, ' ');
      txt = txt.replace(LOVE_MARK_ALL, ' ');
      /* 标记被模型包在代码块里时，清掉留下的空代码块 */
      txt = txt.replace(/```[a-zA-Z]*[ \t]*\n?[ \t]*```/g, ' ');
      return txt.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim();
    }

    /* 判定 Char 的答复：accept / reject / pending */
    function detectLoveIntent(raw) {
      const txt = String(raw == null ? '' : raw);
      const spoken = clip(stripLoveMarks(txt).replace(/\s+/g, ' '), 300);

      /* 1) 结构化标记（新标记 + 旧 JSON 标记） */
      const legacy = parseBindIntent(txt);
      if (legacy) return { intent: legacy.intent, via: 'mark', reason: legacy.reason, reply: legacy.reply };
      const hasAccept = ACCEPT_MARK.test(txt);
      const hasReject = REJECT_MARK.test(txt);
      if (hasAccept && !hasReject) return { intent: 'accept', via: 'mark', reason: '', reply: spoken };
      if (hasReject && !hasAccept) return { intent: 'reject', via: 'mark', reason: '', reply: spoken };

      /* 2) 关键词兜底 */
      if (REJECT_WORDS.some(w => hitWord(spoken, w, false))) {
        return { intent: 'reject', via: 'keyword', reason: '', reply: spoken };
      }
      if (ACCEPT_WORDS.some(w => hitWord(spoken, w, true))) {
        return { intent: 'accept', via: 'keyword', reason: '', reply: spoken };
      }

      /* 3) 没有明确表态 */
      return { intent: 'pending', via: 'none', reason: '', reply: spoken };
    }

    function buildBindSystem(role, profile) {
      const who = (profile && profile.nickname) || '对方';
      return `【当前任务 · 恋爱绑定邀请】
${who} 正在通过「恋恋」向你发起恋爱绑定邀请。你要严格依据自己的角色人设、你们之间的关系现状与长期记忆，自行决定接受还是拒绝，不要因为对方请求就答应。
判定参考：你的性格是否会这么快答应；你们认识多久、聊过什么；长期记忆里是否发生过解绑、当初是谁提出的。冷淡、谨慎、慢热的人设应更倾向拒绝；记忆里关系已经很亲近可以接受。
输出格式（必须遵守）：
第一段：你对 ${who} 说的原话，1~3 句，符合人设，不要提格式与标记；
最后单独一行输出隐藏标记：接受写 [[LOVE_ACCEPT]]，拒绝写 [[LOVE_REJECT]]，只写一个。
这个标记是隐藏的，${who} 看不到，不要解释它、不要在正文里提到它。`;
    }

    /* 拒绝后的重邀请冷却（避免连续弹邀请） */
    const INVITE_COOLDOWN_MS = 5 * 60 * 1000;
    function cooldownLeft(bond) {
      if (!bond || bond.bindStatus === 'bound') return 0;
      if (bond.inviteStatus !== 'rejected') return 0;
      const last = Number(bond.lastInviteAt) || 0;
      if (!last) return 0;
      const left = INVITE_COOLDOWN_MS - (VP.now() - last);
      return left > 0 ? left : 0;
    }
    function cooldownText(ms) {
      const m = Math.ceil(ms / 60000);
      return m >= 1 ? m + ' 分钟' : Math.ceil(ms / 1000) + ' 秒';
    }

    /* ---------- 关系网同步：绑定的配对 ↔ 双向「恋人」关系（幂等） ----------
       人物关系网只认 contact / external 两类端点，所以给恋恋档案建一个固定外部节点代表「你」
       （id = love-self-<profileId>，虚线小节点、不进通讯录、不能聊天）。
       自动生成的关系行带 source='love'：解绑后由本函数回收；用户自己建的关系一行都不动。 */
    const LOVE_SELF_PREFIX = 'love-self-';
    const LOVE_SELF_NOTE = '恋恋档案 · 你自己';
    const LOVE_EDGE_COLOR = '#e08a9b';

    /* 主通讯会话标记为已绑定：聊天页/邀请页据此不再给已绑定的 Char 显示邀请入口 */
    async function markChatSessionBound(aiRoleId, startTime) {
      try {
        const all = await VP.db.getAll('chatSessions');
        const s = all.find(x => x.aiRoleId === aiRoleId && !x.isGroup);
        if (!s) return null;
        s.loveBound = true;
        s.loveStartTime = startTime || VP.now();
        await VP.db.put('chatSessions', s);
        return s;
      } catch (e) { return null; }
    }

    async function syncRelations() {
      if (!VP.store || !VP.store.relate || !VP.store.listExternalNodes) return 0;
      let profiles = [], bonds = [], roles = [], nodes = [], rels = [];
      try {
        [profiles, bonds, roles, nodes, rels] = await Promise.all([
          listProfiles(), VP.db.getAll(TB.bonds),
          VP.store.listRoles(), VP.store.listExternalNodes(), VP.store.listRelations()
        ]);
      } catch (e) { return 0; }

      const epKey = e => VP.store.endpointKey(e);
      const roleIds = new Set(roles.map(r => r.id));
      const nodeMap = {};
      nodes.forEach(n => { nodeMap[n.id] = n; });
      const pairOf = (a, b) => [a, b].sort().join('|');
      const wanted = new Set();
      let changed = 0;

      for (const b of bonds) {
        if (!b || b.bindStatus !== 'bound' || !roleIds.has(b.aiRoleId)) continue;
        const pid = b.userProfileId || 'default';
        const nodeId = LOVE_SELF_PREFIX + pid;
        const profile = profiles.find(x => x.id === pid);
        const nodeName = clip((profile && profile.nickname) || '我', 12) || '我';
        const pair = pairOf('external:' + nodeId, 'contact:' + b.aiRoleId);
        wanted.add(pair);

        /* 1) 代表「你」的外部节点 */
        if (!nodeMap[nodeId]) {
          try {
            nodeMap[nodeId] = await VP.store.saveExternalNode({ id: nodeId, name: nodeName, note: LOVE_SELF_NOTE });
            changed++;
          } catch (e) { /* 忽略 */ }
        } else if (nodeMap[nodeId].note === LOVE_SELF_NOTE && nodeMap[nodeId].name !== nodeName) {
          /* 只改自动创建的那个节点；用户自己改过名字（note 不同）就不动 */
          try {
            nodeMap[nodeId] = await VP.store.saveExternalNode({ ...nodeMap[nodeId], name: nodeName });
            changed++;
          } catch (e) { /* 忽略 */ }
        }

        /* 2) 关系线（已有同端点连线就跳过，绝不重复生成） */
        const dup = rels.some(r => r.relationStatus === 'active' &&
          pairOf(...VP.store.relationEndpoints(r).map(epKey)) === pair);
        if (dup) continue;
        try {
          const row = await VP.store.relate(
            { type: 'external', id: nodeId }, { type: 'contact', id: b.aiRoleId },
            '恋恋绑定', { label: '恋人', direction: 'both', color: LOVE_EDGE_COLOR, weight: 5 }
          );
          if (row && row.id) {
            row.source = 'love';
            row.loveStartTime = b.loveStartTime || b.bindDate || 0;
            await VP.db.put('aiFriendRelations', row);
            rels.push(row);
            changed++;
          }
        } catch (e) { /* 已连线（并发/重复调用）时忽略 */ }
      }

      /* 3) 回收：不再绑定的配对，删掉自动生成的恋人关系 */
      for (const r of rels) {
        if (r.source !== 'love' || r.relationStatus !== 'active') continue;
        if (wanted.has(pairOf(...VP.store.relationEndpoints(r).map(epKey)))) continue;
        try { await VP.db.delete('aiFriendRelations', r.id); changed++; } catch (e) { /* 忽略 */ }
      }

      /* 4) 回收没人连线的「你」节点（有连线或被用户关联过联系人则保留） */
      let live = new Set();
      try {
        const fresh = await VP.store.listRelations();
        fresh.filter(r => r.relationStatus === 'active')
          .forEach(r => VP.store.relationEndpoints(r).forEach(e => live.add(epKey(e))));
      } catch (e) { return changed; }
      for (const nid of Object.keys(nodeMap)) {
        if (nid.indexOf(LOVE_SELF_PREFIX) !== 0) continue;
        if (live.has('external:' + nid)) continue;
        if (nodeMap[nid] && nodeMap[nid].linkContactId) continue;
        try { await VP.db.delete('externalNodes', nid); changed++; } catch (e) { /* 忽略 */ }
      }
      return changed;
    }

    /* ---------- 邀请记录 ---------- */
    async function createInviteRecord(profileId, aiRoleId) {
      const now = VP.now();
      const rec = {
        id: VP.uuid(), userProfileId: profileId, aiRoleId,
        inviteStatus: 'pending', createdAt: now, resolvedAt: 0
      };
      rec.inviteId = rec.id;
      await VP.db.put(TB.invites, rec);
      return rec;
    }
    async function resolveInviteRecord(inviteId, status) {
      if (!inviteId) return null;
      const rec = await VP.db.get(TB.invites, inviteId);
      if (!rec) return null;
      rec.inviteStatus = status === 'accept' ? 'accept' : 'reject';
      rec.resolvedAt = VP.now();
      await VP.db.put(TB.invites, rec);
      return rec;
    }
    async function listInvites(profileId, aiRoleId, limit) {
      if (!profileId) return [];
      const all = await VP.db.getAll(TB.invites);
      const list = all
        .filter(x => x.userProfileId === profileId && (!aiRoleId || x.aiRoleId === aiRoleId))
        .sort(byNew);
      return limit ? list.slice(0, limit) : list;
    }

    /* 绑定邀请页：列出可邀请的 Char（只读 aiRoles，不复制人设） */
    async function loadBindInviteList() {
      const profile = await getActiveProfile();
      const roles = await listRoles();
      const bonds = profile ? await listBonds(profile.id) : [];
      const map = {};
      bonds.forEach(b => { map[b.aiRoleId] = b; });
      return {
        profile,
        roles,
        items: roles.map(r => ({
          role: r,
          bond: map[r.id] || null,
          bound: !!(map[r.id] && map[r.id].bindStatus === 'bound'),
          inviteStatus: map[r.id] ? (map[r.id].inviteStatus || 'none') : 'none',
          /* 已绑定的开始时间 / 拒绝后的冷却剩余（页面据此不给邀请入口） */
          boundSince: (map[r.id] && map[r.id].bindStatus === 'bound')
            ? (map[r.id].loveStartTime || map[r.id].bindDate || 0) : 0,
          cooldownMs: map[r.id] ? cooldownLeft(map[r.id]) : 0
        }))
      };
    }

    /* 跳主通讯会话（不新建会话，复用该 aiRoleId 原有会话） */
    async function gotoInviteChat(aiRoleId) {
      const profile = await getActiveProfile();
      if (!profile) throw new Error('请先创建恋恋档案');
      const role = await VP.store.getRole(aiRoleId);
      if (!role) throw new Error('Char 角色不存在或已被删除');
      let bond = await getBond(profile.id, aiRoleId);
      if (bond && bond.bindStatus === 'bound') {
        await setActiveAiRole(profile.id, aiRoleId);
        return { roleId: aiRoleId, bound: true, already: true };
      }
      if (!bond) {
        const now = VP.now();
        bond = {
          id: VP.uuid(), userProfileId: profile.id, aiRoleId,
          bindStatus: 'unbound', bindDate: null, unbindDate: null, unbindSide: null,
          intimacy: 0, inviteStatus: 'none', inviteCount: 0, lastInviteAt: 0, rejectReason: '',
          unbindAt: null, unbindBy: null, unbindReason: '', createdAt: now, updatedAt: now
        };
        await VP.db.put(TB.bonds, bond);
      }
      await setActiveAiRole(profile.id, aiRoleId);
      return { roleId: aiRoleId, bound: false, already: false };
    }

    /* ===== 阶段一：准备邀请（不发起任何 Char 请求） =====
       档案 / 配对 / API 方案 / 邀请记录 / 隐藏 payload / 邀请文案落库 都在这里完成。
       聊天页拿到返回的 userMsg 后，立刻就能把邀请气泡与名片卡片上屏，
       不必等 Char 回包；用户消息的存储字段与旧版完全一致。 */
    async function prepareInvite(aiRoleId) {
      const profile = await getActiveProfile();
      if (!profile) throw new Error('请先创建恋恋档案');
      const rid = aiRoleId || profile.activeAiRoleId || '';
      if (!rid) throw new Error('请先选择一位 Char 角色');
      const role = await VP.store.getRole(rid);
      if (!role) throw new Error('Char 角色不存在或已被删除');

      let bond = await getBond(profile.id, rid);
      if (bond && bond.bindStatus === 'bound') {
        return { rid, role, profile, bond, already: true };
      }
      /* 刚被拒绝过：冷却期内不允许再发，避免连续弹邀请 */
      const cd = cooldownLeft(bond);
      if (cd > 0) throw new Error(`TA 刚刚没有答应，${cooldownText(cd)}后再邀请`);
      if (!bond) {
        const now0 = VP.now();
        bond = {
          id: VP.uuid(), userProfileId: profile.id, aiRoleId: rid,
          bindStatus: 'unbound', bindDate: null, unbindDate: null, unbindSide: null,
          intimacy: 0, inviteStatus: 'none', inviteCount: 0, lastInviteAt: 0, rejectReason: '',
          unbindAt: null, unbindBy: null, unbindReason: '', createdAt: now0, updatedAt: now0
        };
        await VP.db.put(TB.bonds, bond);
      }
      await setActiveAiRole(profile.id, rid);

      const scheme = await VP.store.resolveScheme(rid, 'chat');
      if (!scheme) throw new Error('没有可用的对话 API，请先到「API 配置」添加并设为默认');

      const rec = await createInviteRecord(profile.id, rid);
      const payload = { type: 'love_bind_invite', userProfileId: profile.id, aiRoleId: rid, inviteId: rec.id };
      const inviteText = '我在恋恋里向你发出了恋爱绑定邀请，你愿意和我在一起吗？';

      /* 隐藏 meta 随用户消息一起落库；阶段二复用该消息，绝不重复写入 */
      const prep = await VP.flow.prepareUserMessage(rid, inviteText, { meta: { loveBindInvite: payload } });
      if (!prep.ok) throw new Error(prep.error || '邀请消息未能保存');

      return {
        rid, role, profile, bond, already: false,
        inviteId: rec.id, inviteText, payload,
        extraSystem: buildBindSystem(role, profile),
        cleanReply: stripLoveMarks,
        userMsg: prep.userMsg, session: prep.session
      };
    }

    /* 发起邀请：阶段二（Char 请求 → 结构化判定 → 结算）。
       opts.prepared 传入阶段一产物时直接复用已落库的用户消息；
       不传时内部自行准备，lovechat.js 的旧调用行为逐行不变。 */
    async function inviteBind(aiRoleId, opts) {
      opts = opts || {};
      const prep = opts.prepared || await prepareInvite(aiRoleId);
      if (prep.already) {
        return { intent: 'accept', already: true, bound: true, bond: prep.bond, role: prep.role };
      }
      const { rid, inviteText, inviteId } = prep;

      /* 绑定邀请是「从恋恋跳转自动触发」的请求，不是用户手动发消息：
         给 15s 短超时兜底，接口不响应时明确报错，不静默等 60s。
         普通聊天不传该参数，超时仍为原来的 60s / 流式 120s。 */
      const res = await VP.flow.sendMessage(rid, inviteText, {
        extraSystem: prep.extraSystem,
        /* meta 保留给回复长度限制的结构化豁免判定；阶段一已落库，sendMessage 不会重复写 */
        meta: { loveBindInvite: prep.payload },
        cleanReply: prep.cleanReply,
        timeoutMs: 15000,
        userMsg: prep.userMsg,
        session: prep.session,
        role: prep.role
      });
      if (!res || !res.ok) {
        try { await VP.db.del(TB.invites, inviteId); } catch (e) { /* 忽略 */ }
        const cat = (res && res.log && (res.log.errCategory || res.log.errText)) || '';
        throw new Error('邀请没有送达' + (cat ? '：' + String(cat).slice(0, 60) : '') + '，再试一次');
      }
      /* 判定：隐藏标记优先 → 关键词兜底 → 都没有就是「未明确回应」，
         不删邀请记录、不绑定、也不当拒绝，保持待确认，用户随时可以再问一次。 */
      const parsed = detectLoveIntent(res.raw || (res.aiMsg && res.aiMsg.content));
      const out = await handleInviteResult(rid, parsed, inviteId);
      out.aiMsg = res.aiMsg;
      out.userMsg = res.userMsg;
      return out;
    }

    /* 结算邀请结果：accept 解锁全部养成数据；reject 不写绑定数据、无冷却 */
    async function handleInviteResult(aiRoleId, result, inviteId) {
      const profile = await getActiveProfile();
      if (!profile) throw new Error('请先创建恋恋档案');
      const role = await VP.store.getRole(aiRoleId);
      if (!role) throw new Error('Char 角色不存在');
      const parsed = typeof result === 'string'
        ? { intent: result === 'accept' ? 'accept' : (result === 'reject' ? 'reject' : 'pending'), reply: '', reason: '' }
        : (result || {});
      const intent = parsed.intent === 'accept' ? 'accept'
        : (parsed.intent === 'reject' ? 'reject' : 'pending');
      const now = VP.now();

      let bond = await getBond(profile.id, aiRoleId);
      if (!bond) {
        bond = {
          id: VP.uuid(), userProfileId: profile.id, aiRoleId,
          bindStatus: 'unbound', bindDate: null, unbindDate: null, unbindSide: null,
          intimacy: 0, inviteStatus: 'none', inviteCount: 0, lastInviteAt: 0, rejectReason: '',
          unbindAt: null, unbindBy: null, unbindReason: '', createdAt: now, updatedAt: now
        };
      }
      bond.inviteCount = (Number(bond.inviteCount) || 0) + 1;
      bond.lastInviteAt = now;
      bond.updatedAt = now;

      /* 未明确回应：保持待确认，不绑定也不记成拒绝 */
      if (intent === 'pending') {
        if (bond.bindStatus !== 'bound') {
          bond.bindStatus = 'unbound';
          bond.inviteStatus = 'pending';
          bond.loveStatus = 'pending';
        } else {
          bond.loveStatus = 'bound';
        }
        await VP.db.put(TB.bonds, bond);
        return { intent: 'pending', pending: true, bound: bond.bindStatus === 'bound', bond, role, reply: parsed.reply || '' };
      }

      if (intent === 'accept') {
        const wasBound = bond.bindStatus === 'bound';
        bond.bindStatus = 'bound';
        bond.bindDate = (wasBound && bond.bindDate) ? bond.bindDate : now;
        bond.intimacy = Number(bond.intimacy) || 0;
        bond.inviteStatus = 'accepted';
        bond.rejectReason = '';
        bond.unbindAt = null; bond.unbindDate = null;
        bond.unbindBy = null; bond.unbindSide = null; bond.unbindReason = '';
        /* 恋爱状态三字段：绑定状态 / 伴侣角色 / 开始时间（缺失字段的旧数据在此补齐） */
        bond.loveStatus = 'bound';
        bond.lovePartnerId = aiRoleId;
        bond.loveStartTime = bond.bindDate;
        await VP.db.put(TB.bonds, bond);
        /* 金币初始 0；状态与位置仍然「未设置」，不预置任何 loveStateLogs */
        await ensureCoin(profile.id, aiRoleId);
        await ensureDailyTasks(profile.id, aiRoleId);
        await promotePreviewSession(profile.id, aiRoleId);
        const liveSession = await ensureSession(profile.id, aiRoleId, 'normal');
        /* 通讯侧可见的系统消息：绑定结果落在会话里，刷新也在 */
        if (!wasBound) {
          await addMessage(liveSession, 'system', 'system', `已与「${role.name}」建立恋爱绑定`);
        }
        /* 主通讯会话标记为已绑定：CHAT 页不再出现邀请入口 */
        await markChatSessionBound(aiRoleId, bond.bindDate);
        await setActiveAiRole(profile.id, aiRoleId);
        await resolveInviteRecord(inviteId, 'accept');
        await memAppend(aiRoleId, {
          type: 'bind', actor: 'ai', userProfileId: profile.id,
          title: '接受绑定',
          content: `${profile.nickname} 邀请你成为伴侣，你接受了。${clip(parsed.reply, 60)}`,
          refs: { bondId: bond.id, inviteId: inviteId || '' }
        });
        /* 人物关系网：自动补一条双向「恋人」关系（幂等，不重复生成） */
        try { await syncRelations(); } catch (e) { /* 关系网同步失败不影响绑定 */ }
        return { intent: 'accept', bound: true, bond, role, reply: parsed.reply || '' };
      }

      if (bond.bindStatus !== 'bound') bond.bindStatus = 'unbound';
      bond.inviteStatus = 'rejected';
      bond.loveStatus = bond.bindStatus === 'bound' ? 'bound' : 'rejected';
      bond.rejectReason = parsed.reason || '';
      await VP.db.put(TB.bonds, bond);
      await resolveInviteRecord(inviteId, 'reject');
      await memAppend(aiRoleId, {
        type: 'invite', actor: 'ai', userProfileId: profile.id,
        title: '拒绝了邀请',
        content: `${profile.nickname} 邀请你成为伴侣，你拒绝了。${parsed.reason ? '理由：' + clip(parsed.reason, 50) : ''}`,
        refs: { bondId: bond.id, inviteId: inviteId || '' }
      });
      return { intent: 'reject', bound: bond.bindStatus === 'bound', bond, role, reply: parsed.reply || '', reason: parsed.reason || '' };
    }

    /* Char 在对话中主动提出解绑：回复里带 [解绑请求] 标记，去掉标记后才是正常台词。
       用户确认后才真正执行 unbind('ai')，Char 不能自己宣布解除。 */
    const UNBIND_TOKEN = /[[【(（]\s*(?:解绑请求|解除绑定请求|unbind_request)\s*[\]】)）]/i;
    function extractUnbindRequest(text) {
      const raw = String(text == null ? '' : text);
      const m = raw.match(UNBIND_TOKEN);
      if (!m) return { text: raw.trim(), requested: false, reason: '' };
      const clean = raw.replace(m[0], '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      const first = clean.split(/[。！？!?\n]/).filter(x => x.trim())[0] || '';
      return { text: clean, requested: true, reason: clip(first, 60) };
    }

    /* ---------- 解绑：先归档 → 事务清理业务表 → 仅改 bindStatus ----------
       by: 'user'（绑定邀请主动解绑）/ 'ai'（Char 在对话中提出，用户确认后执行）
       targetAiRoleId: 不传则用当前激活配对（绑定邀请里解绑某一行时必须显式传） */
    async function unbind(by, reason, targetAiRoleId) {
      const profile = await getActiveProfile();
      if (!profile) throw new Error('当前没有可解除的绑定');
      const rid = targetAiRoleId || profile.activeAiRoleId || '';
      if (!rid) throw new Error('当前没有可解除的绑定');
      const bond = await getBond(profile.id, rid);
      if (!bond) throw new Error('当前没有可解除的绑定');
      if (bond.bindStatus !== 'bound') throw new Error('这个配对还没有绑定，不需要解绑');
      const pid = profile.id;
      const actor = by === 'ai' ? 'ai' : 'user';
      const why = String(reason || '').trim();

      // 1) 先写记忆档案（这一步不依赖业务表，清完也不影响；记忆里保留「谁提出的解绑」）
      await memAppend(rid, {
        type: 'unbind', actor, userProfileId: pid,
        title: actor === 'ai' ? '你解除了绑定' : '对方解除了绑定',
        content: why ? `原因：${clip(why, 60)}` : '没有说明原因',
        refs: { bondId: bond.id }
      });

      // 2) 该组业务表整组清理（同事务）
      await VP.db.purge(PURGE_TABLES, (t, row) => row.userProfileId === pid && row.aiRoleId === rid);

      // 3) 只改 bindStatus，其余历史字段保留；loveBonds 记录不删
      bond.bindStatus = 'unbound';
      bond.inviteStatus = 'none';
      bond.loveStatus = 'unbound';
      bond.unbindAt = VP.now();
      bond.unbindBy = actor;                 // 旧字段：user / ai
      bond.unbindDate = bond.unbindAt;       // 终稿字段
      bond.unbindSide = actor === 'ai' ? 'chat' : 'user'; // 终稿：user / chat
      bond.unbindReason = why;
      bond.updatedAt = VP.now();
      await VP.db.put(TB.bonds, bond);

      /* 通讯会话解除已绑定标记；关系网里自动生成的恋人关系随之回收 */
      try {
        const allS = await VP.db.getAll('chatSessions');
        const cs = allS.find(x => x.aiRoleId === rid && !x.isGroup);
        if (cs && cs.loveBound) {
          cs.loveBound = false;
          await VP.db.put('chatSessions', cs);
        }
      } catch (e) { /* 忽略 */ }
      try { await syncRelations(); } catch (e) { /* 忽略 */ }

      return bond;
    }

    async function listRoles() { return VP.store.listRoles(); }

    /* ---------- 催更：只有这里会写状态，且只留最新 ---------- */
    function canAutoDynamic(theme) {
      return !!(theme && theme.aiAutoDynamic);
    }

    /* 状态历史（首页点状态框进入）：倒序，只读 */
    async function listStatusHistory(profileId, aiRoleId, limit) {
      if (!profileId || !aiRoleId) return [];
      const all = await VP.db.getAll(TB.hist);
      const list = all
        .filter(h => h.userProfileId === profileId && h.aiRoleId === aiRoleId)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      return limit ? list.slice(0, limit) : list;
    }

    async function refreshAiStatus(opts) {
      const triggerType = (opts && opts.triggerType) || 'manualRefresh';
      const ctx = await loadActivePair();
      if (!ctx.bound) throw new Error('尚未绑定 Char 伴侣，无法更新状态');
      /* 自主更新：开关 + 用户选的频率（每次回复 / 每 N 分钟最多一次）都由用户决定 */
      if (triggerType === 'aiAuto') {
        const t = ctx.theme || {};
        if (!t.aiAutoDynamic) return null;
        const gap = Number(t.aiAutoDynamicGap) || 0;
        const last = Number(t.aiAutoDynamicLastAt) || 0;
        if (gap > 0 && VP.now() - last < gap * 60000) return null;
        await saveTheme(ctx.profile.id, { aiAutoDynamicLastAt: VP.now() });
      }

      const role = ctx.role;
      const scheme = await VP.store.resolveScheme(role.id, 'chat');
      if (!scheme) throw new Error('没有可用的对话 API，请先到「API 配置」添加并设为默认');

      const context = await buildAiContext({ ctx, scene: triggerType === 'aiAuto' ? 'autoStatus' : 'status' });
      const messages = [
        { role: 'system', content: `${context}\n\n【当前任务】\n用第一人称写一句你此刻的状态（不超过 18 个字，不要引号、不要句号结尾），再写一句你现在的所在地点（例如：在家 / 公司 / 常去的书店，不超过 8 个字）。\n严格按两行输出，不要输出其它内容：\n状态：…\n位置：…` },
        { role: 'user', content: '现在在做什么？在哪里？' }
      ];

      const res = await VP.ai.callChat({ scheme, messages, aiRoleId: role.id, aiName: role.name });
      if (!res || !res.ok) {
        const cat = (res && res.log && (res.log.errCategory || res.log.errText)) || '';
        throw new Error('Char 生成失败' + (cat ? '：' + String(cat).slice(0, 60) : ''));
      }
      const txt = String(res.content || '').trim();
      let status = '';
      let location = '';
      txt.split(/\n+/).forEach(line => {
        const s = line.trim().replace(/^[-*•\s]+/, '');
        const m1 = s.match(/^(状态|status)[：:\s]*(.+)$/i);
        const m2 = s.match(/^(位置|地点|location)[：:\s]*(.+)$/i);
        if (m1) status = m1[2].trim();
        else if (m2) location = m2[2].trim();
      });
      if (!status) status = txt.split(/\n+/)[0].trim().slice(0, 40);
      status = status.replace(/^["“「']|["”」']$/g, '').slice(0, 40);
      if (!status) throw new Error('Char 没有返回有效状态，请稍后重试');

      await upsertLog(ctx.profile.id, role.id, 'status', status, triggerType);
      if (location) await upsertLog(ctx.profile.id, role.id, 'location', location.slice(0, 20), triggerType);
      // 首页只读最新（loveStateLogs），历史另存一份，点状态框可回看
      try {
        await VP.db.put(TB.hist, {
          id: VP.uuid(), userProfileId: ctx.profile.id, aiRoleId: role.id,
          status, location: location ? location.slice(0, 20) : '',
          triggerType, createdAt: VP.now()
        });
      } catch (e) { /* 历史写失败不影响首页 */ }
      await memAppend(role.id, {
        type: 'status', actor: 'ai', userProfileId: ctx.profile.id,
        title: '状态更新', content: `${status}${location ? '（' + location + '）' : ''}`
      });
      return { status, location };
    }

    /* ---------- 打卡 ---------- */
    async function doCheckIn() {
      const ctx = await loadActivePair();
      if (!ctx.bound) throw new Error('尚未绑定伴侣，无法打卡');
      if (ctx.checkedToday) throw new Error('今天已经打过卡了，明天再来');
      const profileId = ctx.profile.id;
      const aiRoleId = ctx.bond.aiRoleId;

      const list = await listCheckIns(profileId, aiRoleId);
      const last = list[0] || null;
      const continuous = last && last.checkInDate === yestKey() ? (Number(last.continuousDays) || 0) + 1 : 1;

      const rec = {
        id: VP.uuid(), userProfileId: profileId, aiRoleId,
        checkInDate: dayKey(), continuousDays: continuous,
        rewardCoin: REWARD.coin, addIntimacy: REWARD.intimacy,
        taskDailyCheckIn: true, createdAt: VP.now()
      };
      await VP.db.put(TB.checkins, rec);

      const coin = await adjustCoin(profileId, aiRoleId, REWARD.coin, 'checkIn', '每日打卡');

      const bond = await getBond(profileId, aiRoleId);
      if (bond) {
        bond.intimacy = (Number(bond.intimacy) || 0) + REWARD.intimacy;
        bond.updatedAt = VP.now();
        await VP.db.put(TB.bonds, bond);
      }

      await memAppend(aiRoleId, {
        type: 'checkin', actor: 'user', userProfileId: profileId,
        title: '今日打卡', content: `连续 ${continuous} 天，金币 +${REWARD.coin}，亲密度 +${REWARD.intimacy}`
      });
      await settleTasks(profileId, aiRoleId);
      return { balance: coin.balance, continuous, addedCoin: REWARD.coin, addedIntimacy: REWARD.intimacy };
    }

    /* ---------- 送礼：金币校验 + 扣减 + 日志 + 亲密度 ---------- */
    async function sendGift(giftId) {
      const ctx = await loadActivePair();
      if (!ctx.bound) throw new Error('绑定之后才能送礼物');
      const gift = GIFTS.find(g => g.id === giftId);
      if (!gift) throw new Error('礼物不存在');

      const coin = await getCoin(ctx.profile.id, ctx.bond.aiRoleId);
      const balance = Number(coin.balance) || 0;
      if (balance < gift.price) throw new Error(`金币不足，还差 ${gift.price - balance}`);

      let deductedId = null;
      try {
        const after = await adjustCoin(ctx.profile.id, ctx.bond.aiRoleId, -gift.price, 'giftConsume', '送出「' + gift.name + '」');
        deductedId = after.id || 'coin';
        const log = {
          id: VP.uuid(), userProfileId: ctx.profile.id, aiRoleId: ctx.bond.aiRoleId,
          giftId: gift.id, giftName: gift.name, price: gift.price,
          intimacy: gift.intimacy, createdAt: VP.now()
        };
        await VP.db.put(TB.gifts, log);

        const bond = await getBond(ctx.profile.id, ctx.bond.aiRoleId);
        if (bond) {
          bond.intimacy = (Number(bond.intimacy) || 0) + gift.intimacy;
          bond.updatedAt = VP.now();
          await VP.db.put(TB.bonds, bond);
        }

        const session = await ensureSession(ctx.profile.id, ctx.bond.aiRoleId, 'normal');
        await addMessage(session, 'user', 'gift', `${gift.emoji} 送出「${gift.name}」`, { giftId: gift.id, price: gift.price });

        await memAppend(ctx.bond.aiRoleId, {
          type: 'gift', actor: 'user', userProfileId: ctx.profile.id,
          title: '收到礼物', content: `${ctx.profile.nickname} 送了你「${gift.name}」，花费 ${gift.price} 金币`
        });
        await settleTasks(ctx.profile.id, ctx.bond.aiRoleId);
        return { gift, balance: after.balance };
      } catch (e) {
        // 失败把金币退回去，避免扣了币没送出去
        if (deductedId) { try { await adjustCoin(ctx.profile.id, ctx.bond.aiRoleId, gift.price, 'refund', '礼物回退'); } catch (e2) { /* 忽略 */ } }
        throw e;
      }
    }

    /* ---------- 送礼后的 Char 剧情回复（礼物气泡之后紧跟一条 Char 回应） ---------- */
    async function giftReply(giftName) {
      const ctx = await loadActivePair();
      if (!ctx.bound || !ctx.role) return null;
      const scheme = await VP.store.resolveScheme(ctx.role.id, 'chat');
      if (!scheme) return null;
      const session = await ensureSession(ctx.profile.id, ctx.role.id, 'normal');
      const history = await listMessages(session.id, 8);
      const context = await buildAiContext({ ctx, scene: 'gift' });
      const messages = [{
        role: 'system',
        content: `${context}\n\n【当前场景补充】对方刚刚送了你一份礼物「${String(giftName || '礼物').slice(0, 20)}」，请按你的人设自然地回应这份礼物（可以开心、可以别扭、可以嫌贵），不要跳出角色，也不要感谢系统。`
      }];
      history.forEach(m => {
        if (m.type === 'text' || m.type === 'gift') {
          messages.push({ role: m.senderType === 'user' ? 'user' : 'assistant', content: m.content });
        }
      });
      let res;
      try { res = await VP.ai.callChat({ scheme, messages, aiRoleId: ctx.role.id, aiName: ctx.role.name }); }
      catch (e) { return null; }
      const txt = String((res && res.ok && res.content) || '').trim();
      if (!txt) return null;
      const msg = await addMessage(session, 'ai', 'text', txt);
      await memAppend(ctx.role.id, {
        type: 'chat', actor: 'ai', userProfileId: ctx.profile.id,
        title: '礼物回应', content: clip(txt, 80), refs: { sessionId: session.id }
      });
      /* 跨模块记忆：收到礼物的回应也记一条 */
      try {
        await VP.store.recordMemoryEvent(ctx.role.id, 'love',
          `用户送了我「${clip(String(giftName || '礼物'), 20)}」，我回应：${clip(txt, 60)}`);
      } catch (e) { /* 记忆写入失败不影响对话 */ }
      return msg;
    }

    /* ---------- 发消息（预览/正常共用） ---------- */
    async function sendChat(text) {
      const ctx = await loadActivePair();
      if (!ctx.role) throw new Error('还没有选择 Char 角色');
      const sessionType = ctx.bound ? 'normal' : 'preview';
      const session = await ensureSession(ctx.profile.id, ctx.role.id, sessionType);

      const userMsg = await addMessage(session, 'user', 'text', text);
      const history = await listMessages(session.id, 12);
      const context = await buildAiContext({ ctx, scene: 'chat' });

      const scheme = await VP.store.resolveScheme(ctx.role.id, 'chat');
      if (!scheme) {
        return { ok: false, userMsg, error: '没有可用的对话 API，请先到「API 配置」添加并设为默认' };
      }

      const messages = [{ role: 'system', content: context }];
      history.forEach(m => {
        if (m.type === 'text' || m.type === 'gift') {
          messages.push({ role: m.senderType === 'user' ? 'user' : 'assistant', content: m.content });
        }
      });

      let res;
      try {
        res = await VP.ai.callChat({ scheme, messages, aiRoleId: ctx.role.id, aiName: ctx.role.name });
      } catch (e) {
        return { ok: false, userMsg, error: String((e && e.message) || e) };
      }
      if (!res || !res.ok) {
        const cat = (res && res.log && (res.log.errCategory || res.log.errText)) || '未知错误';
        return { ok: false, userMsg, error: String(cat).slice(0, 80), logId: res && res.log && res.log.id };
      }

      const rawText = String(res.content || '').trim();
      const req = extractUnbindRequest(rawText);
      const aiText = req.text || rawText;
      const aiMsg = await addMessage(session, 'ai', 'text', aiText);
      await memAppend(ctx.role.id, {
        type: 'chat', actor: 'ai', userProfileId: ctx.profile.id,
        title: ctx.bound ? '对话' : '预览对话',
        content: `对方：${clip(text, 50)} ｜ 你：${clip(aiText, 50)}`,
        refs: { sessionId: session.id }
      });
      /* 跨模块记忆：恋恋对话摘要写进该 Chat 自己的长期记忆 */
      try {
        await VP.store.recordMemoryEvent(ctx.role.id, 'love',
          `用户：${clip(text, 50)}｜我：${clip(aiText, 70)}`);
      } catch (e) { /* 记忆写入失败不影响对话 */ }
      if (ctx.bound) await settleTasks(ctx.profile.id, ctx.role.id);
      return {
        ok: true, userMsg, aiMsg, session,
        unbindRequest: req.requested, unbindReason: req.reason
      };
    }

    /* ---------- 让TA回复：不写入用户消息，只用当前上下文手动唤起一次应答 ----------
       与原自动回复并存；上下文 = 当前会话历史 + 人设 + 恋恋记忆 + 跨模块记忆。 */
    async function replyOnce() {
      const ctx = await loadActivePair();
      if (!ctx.role) throw new Error('还没有选择 Char 角色');
      const sessionType = ctx.bound ? 'normal' : 'preview';
      const session = await ensureSession(ctx.profile.id, ctx.role.id, sessionType);

      const history = await listMessages(session.id, 12);
      const context = await buildAiContext({ ctx, scene: 'chat' });
      const scheme = await VP.store.resolveScheme(ctx.role.id, 'chat');
      if (!scheme) throw new Error('没有可用的对话 API，请先到「API 配置」添加并设为默认');

      const messages = [{ role: 'system', content: context }];
      history.forEach(m => {
        if (m.type === 'text' || m.type === 'gift') {
          messages.push({ role: m.senderType === 'user' ? 'user' : 'assistant', content: m.content });
        }
      });

      let res;
      try { res = await VP.ai.callChat({ scheme, messages, aiRoleId: ctx.role.id, aiName: ctx.role.name }); }
      catch (e) { throw new Error(String((e && e.message) || e)); }
      if (!res || !res.ok) throw new Error('生成失败，请稍后重试');
      const rawText = String(res.content || '').trim();
      if (!rawText) throw new Error('生成内容为空，请稍后重试');

      const req = extractUnbindRequest(rawText);
      const aiText = req.text || rawText;
      const aiMsg = await addMessage(session, 'ai', 'text', aiText);
      await memAppend(ctx.role.id, {
        type: 'chat', actor: 'ai', userProfileId: ctx.profile.id,
        title: ctx.bound ? '对话' : '预览对话',
        content: `手动唤起回应：${clip(aiText, 80)}`,
        refs: { sessionId: session.id }
      });
      /* 跨模块记忆：手动唤起的回应同样写进该 Chat 自己的长期记忆 */
      try {
        await VP.store.recordMemoryEvent(ctx.role.id, 'love', `我补充回应：${clip(aiText, 70)}`);
      } catch (e) { /* 记忆写入失败不影响对话 */ }
      if (ctx.bound) await settleTasks(ctx.profile.id, ctx.role.id);
      return {
        ok: true, aiMsg, session,
        unbindRequest: req.requested, unbindReason: req.reason
      };
    }

    /* ---------- Char 上下文：人设 / 现状 / 历史 / 功能 / 场景 / 冲突规则 ---------- */
    function sceneText(scene) {
      const map = {
        chat: '正在恋爱对话页聊天',
        invite: '对方在对话页向你发起绑定邀请，你需要裁决',
        status: '对方在首页点了 ⟳ 催更，希望你更新状态',
        autoStatus: '你正在自主更新状态（用户已开启「允许 Char 自主更新动态」）',
        gift: '对方在礼物页挑选礼物'
      };
      return map[scene] || map.chat;
    }

    async function buildAiContext(opts) {
      const ctx = (opts && opts.ctx) || await loadActivePair();
      const scene = (opts && opts.scene) || 'chat';
      const role = ctx.role || {};
      const theme = ctx.theme || {};
      const alias = theme.chatAlias || role.name || '对方';

      let memText = '（暂无记忆）';
      try { memText = await VP.loveMem.text(role.id, { limit: 20, checkpoints: 3 }); } catch (e) { /* 降级 */ }

      /* 跨模块记忆：恋恋同样读该 Chat 自己的汇总记忆（其他场景的经历只作背景，不读其他角色）。
         恋恋对话本身已在上面的「长期记忆」里，这里跳过来避免重复。 */
      let crossText = '';
      try {
        crossText = await VP.store.buildCrossModuleMemory(role.id, {
          skip: ['love'], love: false, limit: 2200
        });
      } catch (e) { crossText = ''; }

      const persona = [
        role.name ? `名字：${role.name}` : '',
        theme.chatAlias ? `对方习惯叫你：${theme.chatAlias}` : '',
        role.intro ? `简介：${role.intro}` : '',
        role.persona ? `人设：${role.persona}` : ''
      ].filter(Boolean).join('\n');

      const bond = ctx.bond || {};
      const statusText = ctx.bound
        ? (ctx.inviteStatus === 'accepted' ? '已绑定（对方已接受你的邀请）' : '已绑定')
        : (ctx.inviteStatus === 'rejected' ? '预览中（你上次拒绝了对方的邀请）'
          : (ctx.inviteStatus === 'pending' ? '预览中（对方邀请过，你还没有明确答复）' : '预览中（尚未绑定）'));

      const nowLines = [
        `绑定状态：${statusText}`,
        ctx.bound
          ? (bond.bindDate ? `绑定时间：${VP.fmtFull(bond.bindDate).slice(0, 10)}，今天是第 ${ctx.days} 天` : '绑定时间：还没有记录')
          : (bond.unbindAt
            ? `上次绑定：${bond.bindDate ? VP.fmtFull(bond.bindDate).slice(0, 10) + ' 至 ' : ''}${VP.fmtFull(bond.unbindAt).slice(0, 10)}，现已解除`
            : '绑定时间：尚未绑定'),
        `亲密度：${ctx.bound ? (Number(bond.intimacy) || 0) : 0}`,
        `金币余额：${ctx.bound ? (Number(ctx.coin && ctx.coin.balance) || 0) : 0}`,
        `今日打卡：${ctx.bound ? (ctx.checkedToday ? '已打卡' : '未打卡') : '未开启（未绑定）'}${ctx.continuous ? '，连续 ' + ctx.continuous + ' 天' : ''}`,
        ctx.tasks && ctx.tasks.length ? '今日任务：' + ctx.tasks.map(t => `${t.name}（${t.text}${t.done ? '·已完成' : ''}）`).join('、') : '',
        `你的最新状态：${ctx.aiStatus ? ctx.aiStatus.stateValue : '未设置'}`,
        `你的当前位置：${ctx.aiLocation ? ctx.aiLocation.stateValue : '未设置'}`,
        ctx.giftLogs && ctx.giftLogs.length ? '最近收到的礼物：' + ctx.giftLogs.map(g => g.giftName).join('、') : '',
        bond.unbindBy
          ? `解绑记录：${bond.unbindBy === 'user' ? '是对方（用户）提出的解绑' : '是你（Char）提出的解绑'}，时间 ${VP.fmtFull(bond.unbindAt || 0).slice(0, 16)}${bond.unbindReason ? '，原因：' + bond.unbindReason : ''}`
          : ''
      ].filter(Boolean).join('\n');

      return `你正在扮演一个真实存在的人，绝对不要跳出角色，也不要解释自己在扮演。
【角色设定】
${persona || '（未填写人设）'}

【关系现状 · 现状】
${nowLines}

【长期记忆 · 历史事件（仅作背景，可能已过时）】
${memText}
${crossText ? `
【其他场景的记忆 · 仅作背景（线上聊天 / 线下邂逅 / 朋友圈 / 论坛里发生过的事，不要生硬复述）】
${crossText}
` : ''}
【记忆使用规范】
${VP.store.MEMORY_PROMPT || ''}

【当前数据 · 现状（以此为准）】
昵称：${alias}
绑定状态：${ctx.bound ? '已绑定' : '未绑定（预览模式，打卡/金币/礼物均未解锁）'}
金币：${ctx.bound ? (Number(ctx.coin && ctx.coin.balance) || 0) : 0}｜今日打卡：${ctx.bound ? (ctx.checkedToday ? '已完成' : '未完成') : '未开启'}｜亲密度：${ctx.bound ? (Number(bond.intimacy) || 0) : 0}

【${FEATURE_MAP.split('\n')[0]}】
${FEATURE_MAP.split('\n').slice(1).join('\n')}

【当前场景】
${sceneText(scene)}

【输出要求】
用第一人称、口语化回复，长度 1~4 句；动作、神态与肢体描写直接融入正文自然行文，不要用圆括号 () 或（）包裹动作，也不要堆砌括号式动作，不要第三人称旁白、不要解释设定。

【冲突处理规则】
1. 上面「长期记忆」是历史，只能当背景；与「当前数据 · 现状」冲突时，一律以现状为准。
2. 不得把历史当成现在的事实（例如记忆里有钱不代表现在还有，记忆里解绑过但现在是已绑定）。
3. 不得编造金币、打卡、亲密度、礼物、状态等数值，只能引用上面给出的数字。
4. 不得编造不存在的功能入口，功能位置只能引用【恋恋功能清单】。
${scene === 'chat' && ctx.bound ? `
【可选 · 结束关系】
如果（严格依你的人设与记忆）你真的不想再继续这段关系，可以在回复的最后单独一行输出：[解绑请求]
这不是撒娇、试探或威胁的手段，只有你确实要结束时才用；写了之后由对方决定是否同意，你不能自己宣布已解除。` : ''}`;
    }

    /* ---------- 主题：只作用于恋恋容器 ---------- */
    function applyTheme(el, theme) {
      if (!el) return;
      const t = theme || {};
      const preset = THEME_PRESETS[t.themePreset] || THEME_PRESETS.sakura;
      const vars = Object.assign({
        '--love-accent': preset.accent,
        '--love-soft': preset.soft,
        '--love-bg': preset.bg,
        '--love-ink': preset.ink
      }, t.cssVarMap || {});
      Object.keys(vars).forEach(k => el.style.setProperty(k, vars[k]));
      el.classList.toggle('love-night', !!t.nightMode);
    }

    /* ---------- 旧版（appSettings.loveState）迁移 ---------- */
    async function migrateLegacy() {
      const legacy = await VP.db.get('appSettings', 'loveState');
      if (!legacy) return;
      const profiles = await listProfiles();
      if (!profiles.length && legacy.partnerRoleId) {
        const mapped = { online: '在线', busy: '忙碌', offline: '离线', sleep: '睡眠' };
        const p = await createProfile({
          nickname: '我',
          userStatus: mapped[legacy.myStatus] || ''
        });
        if (await VP.store.getRole(legacy.partnerRoleId)) {
          const now = VP.now();
          await VP.db.put(TB.bonds, {
            id: VP.uuid(), userProfileId: p.id, aiRoleId: legacy.partnerRoleId,
            bindStatus: 'bound', bindDate: now, intimacy: 0,
            inviteStatus: 'accepted', inviteCount: 1, lastInviteAt: now, rejectReason: '',
            unbindAt: null, unbindBy: null, unbindReason: '',
            createdAt: now, updatedAt: now
          });
          await setActiveAiRole(p.id, legacy.partnerRoleId);
          await ensureCoin(p.id, legacy.partnerRoleId);
        }
      }
      await VP.db.del('appSettings', 'loveState');
    }

    return {
      TB, PURGE_TABLES, REWARD, GIFTS, TASKS, CHAT_TASK_LINES,
      THEME_PRESETS, PAIR_PRESETS, USER_STATUS_PRESET,
      listProfiles, getProfile, getActiveProfile, createProfile, updateProfile, setActiveProfile,
      listBonds, getBond, setActiveAiRole, switchPair,
      getTheme, themeDefaults, saveTheme,
      latestLog, upsertLog, getCoin, ensureCoin, adjustCoin,
      listCheckIns, getTodayCheckIn, calcDays,
      ensureSession, listMessages, addMessage, promotePreviewSession,
      ensureDailyTasks, taskState, settleTasks, listGiftLogs,
      AUTO_GAP_PRESETS, TRIGGER_LABEL, COIN_TYPE_LABEL, listStatusHistory,
      listCoinLogs, listInvites, adjustCoin,
      loadActivePair, startPreview, prepareInvite, inviteBind, unbind,
      loadBindInviteList, gotoInviteChat, handleInviteResult,
      parseBindIntent, stripBindMark, buildBindSystem,
      detectLoveIntent, stripLoveMarks, syncRelations, cooldownLeft, INVITE_COOLDOWN_MS,
      listRoles, refreshAiStatus, canAutoDynamic, doCheckIn, sendGift, giftReply, sendChat, replyOnce,
      buildAiContext, applyTheme, migrateLegacy,
      /* 终稿口径的别名（同一实现） */
      loadActiveBind: loadActivePair, unbindBy: unbind,
      syncMemoryArchive: () => (VP.loveMem && VP.loveMem.sealAll ? VP.loveMem.sealAll() : null),
      _extractUnbindRequest: extractUnbindRequest, _extractBindMark: extractBindMark
    };
  })();

  /* ============================================================
     通用渲染片段
     ============================================================ */
  function silhouette() {
    return `<div class="love-av ph"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="8.6" r="3.9"></circle>
      <path d="M4.6 20.2c0-3.9 3.3-6.3 7.4-6.3s7.4 2.4 7.4 6.3z"></path>
    </svg></div>`;
  }

  function avatarOf(name, avatar, cls, dim) {
    const n = String(name || '').trim();
    const c = 'avatar love-av ' + (cls || '') + (dim ? ' dim' : '');
    if (avatar) return `<div class="${c}"><img src="${avatar}" alt=""></div>`;
    return `<div class="${c}" style="background:#8d9aa6">${VP.esc((n || '?').slice(0, 1))}</div>`;
  }

  function pairIconHtml(theme) {
    const t = theme || {};
    if (t.pairIconType === 'image' && t.pairIconValue) {
      return `<img src="${t.pairIconValue}" alt="">`;
    }
    return `<span>${VP.esc(t.pairIconValue || '❤')}</span>`;
  }

  function statusBox(text, ph, id, tap) {
    const v = String(text || '').trim();
    return `<div class="love-statusbox ${v ? '' : 'ph'}${tap ? ' tap' : ''}"${id ? ` id="${id}"` : ''}>${v ? VP.esc(v) : (ph || '')}</div>`;
  }

  function refreshSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M20.5 12a8.5 8.5 0 1 1-2.5-6"/><path d="M20.5 4.5V10H15"/></svg>';
  }

  function openPairDialog(profileId, theme, feedbackKey) {
    const cur = (theme && theme.pairIconType === 'text') ? theme.pairIconValue : '';
    const opts = PAIR_PRESETS.concat([{ value: '__upload__', label: '上传自定义图片…' }]);
    VP.pick({
      title: '更换配对图标',
      options: opts,
      value: cur,
      onPick: async (v) => {
        try {
          if (v === '__upload__') {
            VP.pickImageFile((f, dataUrl) => {
              VP.shrinkImage(dataUrl, 240, async (shrunk) => {
                try {
                  await VP.love.saveTheme(profileId, { pairIconType: 'image', pairIconValue: shrunk });
                  VP.feedback(feedbackKey, '配对图标', '成功 · 已更换为自定义图片');
                  VP.rerender();
                } catch (e) {
                  VP.feedback(feedbackKey, '配对图标', '失败 · ' + String((e && e.message) || e), 'err');
                }
              });
            });
            return;
          }
          await VP.love.saveTheme(profileId, { pairIconType: 'text', pairIconValue: v });
          VP.feedback(feedbackKey, '配对图标', `成功 · 已更换为 ${v}`);
          VP.rerender();
        } catch (e) {
          VP.feedback(feedbackKey, '配对图标', '失败 · ' + String((e && e.message) || e), 'err');
        }
      }
    });
  }

  function grayTip(ctx) {
    if (!ctx.profile) return '还没有恋恋档案，先创建档案再选择一位 Char。';
    if (!ctx.bond) return '还没有选择 Char 伴侣，去「绑定邀请」选一位 Char 发起邀请吧。';
    if (ctx.inviteStatus === 'rejected') return '对方还没有接受你的邀请，稍等几分钟可以再邀请一次。';
    if (ctx.inviteStatus === 'pending') return '邀请已经发出，TA 还没有明确答复，可以再问一次。';
    if (ctx.bond.unbindBy) return '你们已经解除绑定了，重新邀请通过后会重新开始。';
    return '邀请通过后即可解锁打卡、金币与礼物。';
  }

  /* ============================================================
     页面 1：恋恋首页（gray / bound 两态）
     ============================================================ */
  /* 创建档案：首页空态与「绑定邀请」页共用 */
  function openCreateProfile(feedbackKey) {
    VP.alert({
      title: '创建恋恋档案',
      html: `
        <div class="field"><label>我的昵称（必填）</label>
          <input class="inp" id="dlgNick" maxlength="16" placeholder="例如：小满"></div>
        <div class="field"><label>我的状态（可选，之后可在「我的」修改）</label>
          <input class="inp" id="dlgStatus" maxlength="16" placeholder="例如：在线"></div>`,
      okText: '创建',
      onOk: async () => {
        const nickEl = document.getElementById('dlgNick');
        const stEl = document.getElementById('dlgStatus');
        try {
          const p = await VP.love.createProfile({
            nickname: nickEl ? nickEl.value : '',
            userStatus: stEl ? stEl.value : ''
          });
          VP.feedback(feedbackKey || 'loveHome', '创建档案', `成功 · 档案「${p.nickname}」已创建并设为当前`);
          VP.rerender();
        } catch (e) {
          VP.feedback(feedbackKey || 'loveHome', '创建档案', '失败 · ' + String((e && e.message) || e), 'err');
        }
      }
    });
  }

  async function renderLove() {
    let ctx;
    try { ctx = await VP.love.loadActivePair(); }
    catch (e) {
      ctx = {
        profile: null, pairs: [], bond: null, role: null, theme: null, bound: false,
        homeMode: 'gray', days: 0, tasks: [], giftLogs: [], coin: { balance: 0 }
      };
    }
    const { profile, theme, role, bound, aiStatus, aiLocation, coin, checkedToday, days, pairs } = ctx;
    const noProfile = !profile;   // 空态一：还没有恋恋档案
    const gray = !bound;          // 空态二 / 未绑定：绑定相关数据全部未开启
    const alias = (theme && theme.chatAlias) || (role && role.name) || '';
    const aiStatusText = aiStatus ? aiStatus.stateValue : '';
    const aiLocText = aiLocation ? aiLocation.stateValue : '';
    const aiLocTime = aiLocation ? VP.fmtTime(aiLocation.createdAt) : '';

    const view = VP.h('view love-app' + (gray ? ' is-gray' : ''));
    VP.love.applyTheme(view, theme);

    const pairChips = pairs.length > 1 ? `
      <div class="love-pairs">
        ${pairs.map(p => {
          const nm = (theme && p.bond.aiRoleId === ctx.activeAiRoleId && theme.chatAlias) || p.role.name;
          return `<button class="love-pairchip ${p.bond.aiRoleId === ctx.activeAiRoleId ? 'on' : ''}" data-rid="${p.bond.aiRoleId}">
            <span class="love-pairdot ${p.bound ? 'ok' : ''}"></span>${VP.esc(nm)}
          </button>`;
        }).join('')}
      </div>` : '';

    view.innerHTML = `
      <div class="nav"><button class="back" id="loveBack">←</button><div class="title">恋恋</div></div>
      <div class="body">
        <div class="op-results"><div class="op-result" data-feedback-for="loveHome" hidden></div></div>

        <div class="love-hero">
          <div class="love-pair">
            <div class="love-side">
              ${profile ? avatarOf(profile.nickname, profile.avatar, '', false) : silhouette()}
              <div class="love-nm">${profile ? VP.esc(profile.nickname) : '未创建档案'}</div>
              ${statusBox(profile ? profile.userStatus : '', '未设置', 'myStatusBox')}
            </div>
            <div class="love-mid ${gray ? 'dim' : ''}">
              <button class="love-pairicon" id="pairIcon" aria-label="更换配对图标">${pairIconHtml(theme)}</button>
              <div class="love-pairhint">可更换图标</div>
            </div>
            <div class="love-side">
              ${bound && role
                ? avatarOf(alias, (theme && theme.chatAvatar) || role.avatar, '', false)
                : silhouette()}
              <div class="love-nm ${gray ? 'dimtx' : ''}">${bound && role ? VP.esc(alias) : '未绑定'}</div>
              <div class="love-statuswrap">
                ${bound
                  ? statusBox(aiStatusText, '未设置', 'aiStatusBox', true)
                  : statusBox('', '未绑定')}
                <button class="love-refresh" id="refreshAi" title="让 Char 生成新状态" aria-label="让 Char 生成新状态" ${bound ? '' : 'disabled'}>${refreshSvg()}</button>
              </div>
            </div>
          </div>
          ${pairChips}
        </div>

        ${noProfile ? `
        <div class="love-card">
          <div class="love-empty-tip">
            还没有恋恋档案，先创建档案再选择一位 Char。<br>
            档案是恋恋里的独立身份，和虚拟手机中的 Char 角色互不影响。
          </div>
          <div class="btns" style="padding:0 14px 14px"><button class="btn primary love-btn-primary" id="createFirstLove">创建恋爱档案</button></div>
        </div>` : bound ? `
        <div class="love-card">
          <div class="love-row"><span class="k">💞 恋爱天数</span><span class="v strong">${days} 天</span></div>
          <div class="love-row"><span class="k">🗓 绑定日期</span><span class="v">${VP.fmtFull(ctx.bond.bindDate).slice(0, 10)}</span></div>
          <div class="love-row"><span class="k">📍 Char当前位置</span><span class="v">${aiLocText ? VP.esc(aiLocText) : '<em class="love-unset">未设置</em>'}${aiLocTime ? `<em class="love-loc-time">更新于 ${VP.esc(aiLocTime)}</em>` : ''}</span></div>
          <div class="love-div"></div>
          <div class="love-check">
            <button class="love-checkin ${checkedToday ? 'done' : ''}" id="checkInBtn" ${checkedToday ? 'disabled' : ''}>${checkedToday ? '今日已打卡' : '今日打卡'}</button>
            <button class="love-coin" id="coinBtn">🪙 金币：${Number(coin.balance) || 0} <span class="love-arrow">›</span></button>
          </div>
        </div>` : `
        <div class="love-card">
          <div class="love-row"><span class="k">💞 恋爱天数</span><span class="v dimtx">—</span></div>
          <div class="love-row"><span class="k">🗓 绑定日期</span><span class="v dimtx">—</span></div>
          <div class="love-row"><span class="k">📍 Char当前位置</span><span class="v dimtx">—</span></div>
          <div class="love-div"></div>
          <div class="love-check">
            <button class="love-checkin" disabled>今日打卡</button>
            <button class="love-coin" id="coinBtn" disabled>🪙 金币：未开启</button>
          </div>
        </div>`}

        <div class="love-actions">
          <button class="love-btn" id="btnTalk" ${bound && role ? '' : 'disabled'}>恋爱对话</button>
          <button class="love-btn" id="btnBind">绑定邀请</button>
          <button class="love-btn" id="btnMe">我的</button>
        </div>
        <div class="love-footnote">${noProfile
          ? '先创建恋恋档案，再点「绑定邀请」选择一位 Char，邀请会在你们的通讯会话里发出。'
          : gray
            ? '未绑定时头像与控件置灰，打卡、金币、恋爱天数未开启；点「绑定邀请」前往通讯发起邀请。'
            : 'Char 的状态与位置只能由 Char 自己生成：点状态框可以看历史，点旁边的 ⟳ 可以让 TA 更新一次。'}</div>
      </div>`;

    view.querySelector('#loveBack').onclick = () => VP.home();

    if (profile) {
      view.querySelector('#pairIcon').onclick = () => openPairDialog(profile.id, theme, 'loveHome');
    } else {
      view.querySelector('#pairIcon').onclick = () => VP.toast('请先创建恋恋档案', true);
    }

    const createBtn = view.querySelector('#createFirstLove');
    if (createBtn) createBtn.onclick = () => openCreateProfile('loveHome');

    view.querySelectorAll('.love-pairchip').forEach(chip => {
      chip.onclick = async () => {
        try {
          await VP.love.switchPair(chip.dataset.rid);
          VP.rerender();
        } catch (e) { VP.toast(String((e && e.message) || e), true); }
      };
    });

    const aiStatusEl = view.querySelector('#aiStatusBox');
    if (aiStatusEl && bound) {
      aiStatusEl.onclick = () => VP.go('loveStatus');
      aiStatusEl.title = '查看 TA 的历史状态';
    }

    const refreshBtn = view.querySelector('#refreshAi');
    if (refreshBtn && bound) {
      refreshBtn.onclick = async () => {
        if (refreshBtn.disabled || refreshBtn.classList.contains('loading')) return;
        refreshBtn.classList.add('loading');
        refreshBtn.disabled = true;
        VP.feedback('loveHome', 'Char 状态', '正在让 Char 写一条新状态…', 'busy');
        try {
          const r = await VP.love.refreshAiStatus();
          VP.feedback('loveHome', 'Char 状态',
            `成功 · 状态「${r.status}」${r.location ? '，位置「' + r.location + '」' : ''}`);
          VP.rerender();
        } catch (e) {
          VP.feedback('loveHome', 'Char 状态', '失败 · ' + String((e && e.message) || e), 'err');
          refreshBtn.classList.remove('loading');
          refreshBtn.disabled = false;
        }
      };
    }

    const checkBtn = view.querySelector('#checkInBtn');
    if (checkBtn) {
      checkBtn.onclick = async () => {
        if (checkBtn.disabled) return;
        checkBtn.disabled = true;
        VP.feedback('loveHome', '今日打卡', '正在打卡…', 'busy');
        try {
          const r = await VP.love.doCheckIn();
          VP.feedback('loveHome', '今日打卡',
            `成功 · 连续 ${r.continuous} 天，金币 +${r.addedCoin}（余额 ${r.balance}），亲密度 +${r.addedIntimacy}`);
          VP.rerender();
        } catch (e) {
          VP.feedback('loveHome', '今日打卡', '失败 · ' + String((e && e.message) || e), 'err');
          checkBtn.disabled = false;
        }
      };
    }

    const coinBtn = view.querySelector('#coinBtn');
    if (coinBtn && bound) coinBtn.onclick = () => VP.go('loveCoin');

    const talkBtn = view.querySelector('#btnTalk');
    talkBtn.onclick = () => {
      if (!bound || !role) { VP.toast('TA 接受绑定邀请后才能进入恋爱对话', true); return; }
      VP.go('loveChat', { roleId: role.id });
    };
    view.querySelector('#btnBind').onclick = () => VP.go('loveBind');
    view.querySelector('#btnMe').onclick = () => VP.go('loveMe');
    return view;
  }

  /* ============================================================
     页面 2：绑定邀请（档案 / 多配对 / 选角色进预览 / 解绑）
     ============================================================ */
  async function renderLoveBind() {
    const data = await VP.love.loadBindInviteList();
    const profile = data.profile;
    const items = data.items || [];
    const profiles = await VP.love.listProfiles();
    const view = VP.h('view love-app');
    const theme = profile ? await VP.love.getTheme(profile.id) : null;
    VP.love.applyTheme(view, theme);

    const rows = items.map(it => {
      const r = it.role;
      const since = it.boundSince ? VP.fmtFull(it.boundSince).slice(0, 10) : '';
      const chip = it.bound
        ? `<span class="chip green">已绑定${since ? ' · ' + since + ' 起' : ''}</span>`
        : (it.cooldownMs > 0
          ? `<span class="chip amber">冷却中 · ${cooldownText(it.cooldownMs)}后</span>`
          : (it.inviteStatus === 'rejected'
            ? '<span class="chip amber">上次没答应</span>'
            : (it.inviteStatus === 'pending' ? '<span class="chip">待回应</span>' : '')));
      const desc = String(r.intro || r.persona || '').replace(/\s+/g, ' ').slice(0, 40);
      return `
        <div class="love-pairrow" data-rid="${r.id}">
          ${avatarOf(r.name, r.avatar, 'sm')}
          <div class="grow">
            <div class="t">${VP.esc(VP.store.displayName(r))} ${chip}</div>
            <div class="s">${desc ? VP.esc(desc) : '这个角色还没有一句话简介'}</div>
          </div>
          <span class="post-arrow">›</span>
        </div>`;
    }).join('');

    view.innerHTML = `
      <div class="nav"><button class="back" id="bindBack">←</button><div class="title">绑定邀请</div></div>
      <div class="body">
        <div class="op-results"><div class="op-result" data-feedback-for="loveBind" hidden></div></div>

        ${!profile ? `
        <div class="love-empty">
          <div class="love-empty-tt">还没有恋恋档案</div>
          <div class="love-empty-tx">档案是恋恋里的独立身份，和虚拟手机中的 Char 角色互不影响。<br>创建档案后，才能选择一位 Char 发出绑定邀请。</div>
          <button class="btn primary love-btn-primary" id="createFirst">创建恋爱档案</button>
        </div>` : `
        <div class="love-card">
          <div class="love-row"><span class="k">当前档案</span><span class="v strong">${VP.esc(profile.nickname)}</span></div>
          <div class="love-row"><span class="k">我的状态</span><span class="v">${profile.userStatus ? VP.esc(profile.userStatus) : '<em class="love-unset">未设置</em>'}</span></div>
          ${profiles.length > 1 ? `<div class="btns" style="padding:4px 14px 12px"><button class="btn sm" id="switchProfile">切换档案</button></div>` : ''}
        </div>

        <div class="sec-head">选择要邀请的 Char 角色</div>
        ${rows ? `<div class="list love-pairlist">${rows}</div>` : VP.empty({ icon: '💕', title: '通讯录里还没有 Char 角色', sub: '先到「聊天 → 通讯录」新增一位，再回来邀请 TA', cta: '新增 Char 角色', id: 'loveNewRole' })}
        <div class="note">点角色卡片会进入你们原有的通讯会话，并在会话里发出邀请；TA 会按自己的人设决定接不接受，接受后自动锁定的养成功能才会解锁。这里不提供一键绑定，也不会重复绑定已绑定的角色。</div>`}
      </div>`;

    view.querySelector('#bindBack').onclick = () => VP.back();
    const loveNewRole = view.querySelector('#loveNewRole');
    if (loveNewRole) loveNewRole.onclick = () => VP.go('roleEdit', { mode: 'new' });

    const createFirst = view.querySelector('#createFirst');
    if (createFirst) createFirst.onclick = () => openCreateProfile('loveBind');

    const sw = view.querySelector('#switchProfile');
    if (sw) {
      sw.onclick = () => {
        VP.pick({
          title: '切换恋恋档案',
          options: profiles.map(p => ({ value: p.id, label: p.nickname + (p.isActive ? '（当前）' : '') })),
          onPick: async (pid) => {
            if (profile && profile.id === pid) return;
            VP.feedback('loveBind', '切换档案', '正在切换…', 'busy');
            try {
              const p = await VP.love.setActiveProfile(pid);
              VP.feedback('loveBind', '切换档案', `成功 · 当前档案已切换为「${p.nickname}」`);
              VP.rerender();
            } catch (e) {
              VP.feedback('loveBind', '切换档案', '失败 · ' + String((e && e.message) || e), 'err');
            }
          }
        });
      };
    }

    view.querySelectorAll('.love-pairrow').forEach(row => {
      row.onclick = async () => {
        /* 点击跳转通讯时提前触发通讯首页首屏数据请求，与下面的路由跳转并行执行；
           不 await；load 自带去重，首页再次调用不会重复请求。 */
        if (VP.chatsData) VP.chatsData.preload();
        const rid = row.dataset.rid;
        const it = items.find(x => x.role.id === rid);
        if (it && it.bound) {
          /* 已绑定的角色：只做查看，不重复绑定 */
          VP.toast('你们已经绑定了，正在打开原来的通讯会话', false);
          VP.go('chat', { roleId: rid });
          return;
        }
        if (it && it.cooldownMs > 0) {
          /* 拒绝后有冷却，避免连续弹邀请 */
          VP.toast(`TA 刚刚没有答应，${cooldownText(it.cooldownMs)}后再邀请`, true);
          return;
        }
        try {
          await VP.love.gotoInviteChat(rid);
        } catch (e) {
          VP.feedback('loveBind', '绑定邀请', '失败 · ' + String((e && e.message) || e), 'err');
          return;
        }
        /* 进这个角色原有的主通讯会话，在那里发邀请（不新建会话） */
        VP.go('chat', { roleId: rid, loveInvite: true });
      };
    });

    return view;
  }

  /* ============================================================
     页面 3：我的（档案 / Chat 展示 / 主题 / 功能设置 / 记忆档案）
     ============================================================ */
  async function renderLoveMe() {
    const active = await VP.love.getActiveProfile();
    const view = VP.h('view love-app');
    const theme = active ? (await VP.love.getTheme(active.id)) || VP.love.themeDefaults(active.id)
      : VP.love.themeDefaults('');
    VP.love.applyTheme(view, theme);

    let role = null;
    let memStats = { total: 0, entries: 0, lastAt: 0 };
    if (active) {
      const bond = await VP.love.getBond(active.id, active.activeAiRoleId) || (await VP.love.getBond(active.id));
      if (bond) {
        role = await VP.store.getRole(bond.aiRoleId);
        try { memStats = await VP.loveMem.stats(bond.aiRoleId); } catch (e) { /* 忽略 */ }
      }
    }

    /* 我的配对：解绑入口放在这里（绑定邀请页不再提供解绑） */
    let pairRows = '';
    if (active) {
      const bonds = await VP.love.listBonds(active.id);
      const allRoles = await VP.love.listRoles();
      const rm = {};
      allRoles.forEach(r => { rm[r.id] = r; });
      const list = bonds.filter(b => rm[b.aiRoleId]);
      if (list.length) {
        pairRows = `<div class="sec-head">我的配对</div>
          <div class="list love-pairlist">
            ${list.map(b => {
              const r = rm[b.aiRoleId];
              const bd = b.bindStatus === 'bound';
              const start = b.loveStartTime || b.bindDate;
              const sub = bd
                ? `情侣 · 第 ${VP.love.calcDays(b.bindDate)} 天`
                  + (start ? ` · ${VP.fmtFull(start).slice(0, 10)} 起` : '')
                  + ` · 亲密度 ${Number(b.intimacy) || 0}`
                : (b.unbindSide || b.unbindBy
                  ? '已于 ' + VP.fmtFull(b.unbindDate || b.unbindAt || 0).slice(0, 10) + ' 解绑'
                  : (b.inviteStatus === 'rejected' ? '上次邀请了，TA 没有答应'
                    : (b.inviteStatus === 'pending' ? '邀请已发出，等 TA 明确答复' : '还没有绑定')));
              return `<div class="love-pairrow" data-rid="${b.aiRoleId}">
                ${avatarOf(r.name, r.avatar, 'sm')}
                <div class="grow">
                  <div class="t">${VP.esc(VP.store.displayName(r))} ${bd ? '<span class="chip green">已绑定</span>' : '<span class="chip">未绑定</span>'}</div>
                  <div class="s">${VP.esc(sub)}</div>
                </div>
                ${bd ? '<button class="btn sm danger" data-act="unbind">解绑</button>' : ''}
              </div>`;
            }).join('')}
          </div>`;
      }
    }

    if (!active) {
      view.innerHTML = `
        <div class="nav"><button class="back" id="meBack">←</button><div class="title">我的</div></div>
        <div class="body">
          <div class="love-empty">
            <div class="love-empty-tt">还没有恋恋档案</div>
            <div class="love-empty-tx">先创建档案，才能设置昵称、状态与 Chat 展示信息。</div>
            <button class="btn primary" id="goBind">前往绑定邀请</button>
          </div>
        </div>`;
      view.querySelector('#meBack').onclick = () => VP.go('love');
      view.querySelector('#goBind').onclick = () => VP.go('loveBind');
      return view;
    }

    view.innerHTML = `
      <div class="nav"><button class="back" id="meBack">←</button><div class="title">我的</div></div>
      <div class="body">
        <div class="op-results"><div class="op-result" data-feedback-for="loveMe" hidden></div></div>

        <div class="sec-head">我的档案</div>
        <div class="card">
          <div class="field"><label>头像</label>
            <div class="rowline">
              ${avatarOf(active.nickname, active.avatar, 'sm')}
              <div class="love-inline-btns">
                <button class="btn sm" id="pickMyAvatar">更换</button>
                <button class="btn sm" id="clearMyAvatar">清除</button>
              </div>
            </div>
          </div>
          <div class="field"><label>昵称</label>
            <div class="rowline"><input class="inp" id="myNick" maxlength="16" value="${VP.esc(active.nickname)}">
              <button class="btn sm" id="saveNick">保存</button></div></div>
          <div class="field"><label>我的状态（首页只读展示）</label>
            <div class="love-chips" id="statusChips">
              ${VP.love.USER_STATUS_PRESET.map(s => `<button class="love-chip ${active.userStatus === s ? 'on' : ''}" data-s="${VP.esc(s)}">${VP.esc(s)}</button>`).join('')}
            </div>
          </div>
          <div class="field"><label>自定义状态文字</label>
            <div class="rowline"><input class="inp" id="myStatus" maxlength="24" value="${VP.esc(active.userStatus)}" placeholder="例如：在赶稿，晚点回">
              <button class="btn sm" id="saveStatus">保存</button></div></div>
        </div>

        ${pairRows}

        <div class="sec-head">Chat 展示（不修改角色原始数据）</div>
        <div class="card">
          <div class="field"><label>展示昵称</label>
            <input class="inp" id="chatAlias" maxlength="16" value="${VP.esc(theme.chatAlias || '')}" placeholder="${role ? VP.esc(role.name) : '未选择角色'}"></div>
          <div class="field"><label>展示头像</label>
            <div class="rowline">
              ${avatarOf((theme.chatAlias || (role && role.name) || '?'), theme.chatAvatar || (role && role.avatar), 'sm')}
              <div class="love-inline-btns">
                <button class="btn sm" id="pickChatAvatar">更换</button>
                <button class="btn sm" id="clearChatAvatar">恢复默认</button>
              </div>
            </div>
          </div>
          <div class="field"><label>配对图标</label>
            <div class="rowline">
              <span class="love-pairicon sm">${pairIconHtml(theme)}</span>
              <button class="btn sm" id="editPair">更换</button>
            </div>
          </div>
          <div class="btns"><button class="btn primary" id="saveThemeBtn">保存展示设置</button></div>
          <div class="note" style="margin:6px 14px 12px">展示昵称与头像只写在恋恋配置里，通讯录中的角色原始信息不会被改动。</div>
        </div>

        <div class="sec-head">主题</div>
        <div class="card">
          <div class="field"><label>恋恋主题</label>
            <div class="love-chips" id="themeChips">
              ${Object.keys(VP.love.THEME_PRESETS).map(k => `
                <button class="love-chip ${theme.themePreset === k ? 'on' : ''}" data-t="${k}">${VP.esc(VP.love.THEME_PRESETS[k].n)}</button>`).join('')}
            </div>
          </div>
          <div class="field"><div class="rowline"><label style="margin:0">夜间模式（仅恋恋）</label>
            <button class="switch ${theme.nightMode ? 'on' : ''}" id="swNight" aria-label="恋恋夜间模式"></button></div></div>
        </div>

        <div class="sec-head">功能设置</div>
        <div class="card">
          <div class="field"><div class="rowline">
            <div><label style="margin:0">允许 Char 自主更新动态</label>
              <div class="love-hint">开启后，TA 在聊天里会自己更新状态与位置；关闭时只能回首页点 ⟳ 催更</div></div>
            <button class="switch ${theme.aiAutoDynamic ? 'on' : ''}" id="swAuto" aria-label="允许 Char 自主更新动态"></button>
          </div></div>
          <div class="field"><label>自动更新频率</label>
            <div class="love-chips" id="autoGapChips">
              ${VP.love.AUTO_GAP_PRESETS.map(p => `<button class="love-chip ${Number(theme.aiAutoDynamicGap) === p.gap ? 'on' : ''}" data-gap="${p.gap}" ${theme.aiAutoDynamic ? '' : 'disabled'}>${p.n}</button>`).join('')}
            </div>
            <div class="love-hint">频率由你自己定：越高 TA 更新得越勤，Char 调用次数也越多（默认每 10 分钟最多一次）</div>
          </div>
        </div>

        <div class="sec-head">Char 的长期记忆</div>
        <div class="card">
          <div class="love-row"><span class="k">记忆事件</span><span class="v">${memStats.total} 条</span></div>
          <div class="love-row"><span class="k">最近记录</span><span class="v">${memStats.lastAt ? VP.fmtFull(memStats.lastAt).slice(0, 16) : '暂无'}</span></div>
          ${role ? '<div class="btns" style="padding:4px 14px 12px"><button class="btn sm" id="goMemory">查看 / 管理记忆档案</button></div>' : ''}
          <div class="note" style="margin:6px 14px 12px">记忆按 Char 角色归档，独立于业务数据保存。<b>解绑不会清除记忆</b>，重新绑定后 TA 仍记得你们之间发生过什么。记忆不会自动清理，只有你在记忆档案里手动删除条目才会减少。</div>
        </div>

        <div class="note">恋恋使用独立 CSS 主题，只作用于恋恋页面，不影响虚拟手机里其它应用。所有数据只保存在本机，不会上传。</div>
      </div>`;

    view.querySelector('#meBack').onclick = () => VP.go('love');

    view.querySelectorAll('.love-pairrow[data-rid]').forEach(row => {
      const btn = row.querySelector('[data-act="unbind"]');
      if (!btn) return;
      btn.onclick = (ev) => {
        ev.stopPropagation();
        const rid = row.dataset.rid;
        VP.store.getRole(rid).then(r => {
          VP.confirmDanger('解除绑定',
            `将解除与「${VP.esc(r ? r.name : '')}」的绑定，并清空这组的聊天记录、状态与位置、金币流水、打卡、每日任务和送礼记录。<br><br>以下内容会保留：<b>你的档案、主题与展示设置、TA 的长期记忆</b>。解绑后首页回到未绑定态，重新邀请通过会重新开始。`,
            async () => {
              VP.feedback('loveMe', '解除绑定', '正在解除…', 'busy');
              try {
                await VP.love.unbind('user', '', rid);
                VP.feedback('loveMe', '解除绑定', '成功 · 已解除绑定，长期记忆已保留');
                VP.rerender();
              } catch (e) {
                VP.feedback('loveMe', '解除绑定', '失败 · ' + String((e && e.message) || e), 'err');
              }
            });
        });
      };
    });

    const save = async (label, patch, msg) => {
      VP.feedback('loveMe', label, '正在保存…', 'busy');
      try {
        await VP.love.updateProfile(active.id, patch);
        VP.feedback('loveMe', label, '成功 · ' + msg);
        VP.rerender();
      } catch (e) {
        VP.feedback('loveMe', label, '失败 · ' + String((e && e.message) || e), 'err');
      }
    };

    view.querySelector('#saveNick').onclick = () => {
      const v = view.querySelector('#myNick').value.trim();
      if (!v) { VP.toast('昵称不能为空', true); return; }
      save('昵称', { nickname: v }, `昵称已改为「${v}」`);
    };
    view.querySelector('#saveStatus').onclick = () => {
      const v = view.querySelector('#myStatus').value.trim();
      save('我的状态', { userStatus: v }, v ? `状态已改为「${v}」` : '状态已清空');
    };
    view.querySelectorAll('#statusChips .love-chip').forEach(b => {
      b.onclick = () => save('我的状态', { userStatus: b.dataset.s }, `状态已设为「${b.dataset.s}」`);
    });

    view.querySelector('#pickMyAvatar').onclick = () => {
      VP.pickImageFile((f, dataUrl) => {
        VP.shrinkImage(dataUrl, 320, async (shrunk) => {
          try {
            await VP.love.updateProfile(active.id, { avatar: shrunk });
            VP.feedback('loveMe', '头像', '成功 · 头像已更新');
            VP.rerender();
          } catch (e) {
            VP.feedback('loveMe', '头像', '失败 · ' + String((e && e.message) || e), 'err');
          }
        });
      });
    };
    view.querySelector('#clearMyAvatar').onclick = () => save('头像', { avatar: '' }, '已清除头像，改用昵称首字');

    view.querySelector('#pickChatAvatar').onclick = () => {
      VP.pickImageFile((f, dataUrl) => {
        VP.shrinkImage(dataUrl, 320, async (shrunk) => {
          try {
            await VP.love.saveTheme(active.id, { chatAvatar: shrunk });
            VP.feedback('loveMe', 'Chat 头像', '成功 · 展示头像已更新');
            VP.rerender();
          } catch (e) {
            VP.feedback('loveMe', 'Chat 头像', '失败 · ' + String((e && e.message) || e), 'err');
          }
        });
      });
    };
    view.querySelector('#clearChatAvatar').onclick = async () => {
      VP.feedback('loveMe', 'Chat 头像', '正在恢复…', 'busy');
      try {
        await VP.love.saveTheme(active.id, { chatAvatar: '' });
        VP.feedback('loveMe', 'Chat 头像', '成功 · 已恢复角色原始头像');
        VP.rerender();
      } catch (e) {
        VP.feedback('loveMe', 'Chat 头像', '失败 · ' + String((e && e.message) || e), 'err');
      }
    };
    view.querySelector('#editPair').onclick = () => openPairDialog(active.id, theme, 'loveMe');

    view.querySelector('#saveThemeBtn').onclick = async () => {
      const alias = view.querySelector('#chatAlias').value.trim();
      VP.feedback('loveMe', 'Chat 展示', '正在保存…', 'busy');
      try {
        await VP.love.saveTheme(active.id, { chatAlias: alias });
        VP.feedback('loveMe', 'Chat 展示', alias ? `成功 · 展示昵称已设为「${alias}」` : '成功 · 已恢复角色原始昵称');
        VP.rerender();
      } catch (e) {
        VP.feedback('loveMe', 'Chat 展示', '失败 · ' + String((e && e.message) || e), 'err');
      }
    };

    view.querySelectorAll('#themeChips .love-chip').forEach(b => {
      b.onclick = async () => {
        VP.feedback('loveMe', '恋恋主题', '正在应用…', 'busy');
        try {
          await VP.love.saveTheme(active.id, { themePreset: b.dataset.t });
          VP.feedback('loveMe', '恋恋主题', `成功 · 已切换为「${VP.love.THEME_PRESETS[b.dataset.t].n}」`);
          VP.rerender();
        } catch (e) {
          VP.feedback('loveMe', '恋恋主题', '失败 · ' + String((e && e.message) || e), 'err');
        }
      };
    });

    const toggleTheme = async (field, label, extra) => {
      const on = theme[field];
      VP.feedback('loveMe', label, '正在更新…', 'busy');
      try {
        await VP.love.saveTheme(active.id, Object.assign({ [field]: !on }, extra || {}));
        VP.feedback('loveMe', label, `已${!on ? '开启' : '关闭'}`);
        VP.rerender();
      } catch (e) {
        VP.feedback('loveMe', label, '失败 · ' + String((e && e.message) || e), 'err');
      }
    };
    view.querySelector('#swNight').onclick = () => toggleTheme('nightMode', '恋恋夜间模式');
    view.querySelector('#swAuto').onclick = () => toggleTheme('aiAutoDynamic', 'Char 自主更新动态',
      { aiAutoDynamicLastAt: 0 }); // 刚打开时先允许更新一次

    view.querySelectorAll('#autoGapChips .love-chip').forEach(b => {
      b.onclick = async () => {
        if (b.disabled) return;
        const gap = Number(b.dataset.gap) || 0;
        VP.feedback('loveMe', '更新频率', '正在保存…', 'busy');
        try {
          await VP.love.saveTheme(active.id, { aiAutoDynamicGap: gap, aiAutoDynamicLastAt: 0 });
          VP.feedback('loveMe', '更新频率', `成功 · 已设为「${gap ? '每 ' + gap + ' 分钟' : '每次回复后'}」`);
          VP.rerender();
        } catch (e) {
          VP.feedback('loveMe', '更新频率', '失败 · ' + String((e && e.message) || e), 'err');
        }
      };
    });

    const goMem = view.querySelector('#goMemory');
    if (goMem) goMem.onclick = () => VP.go('loveMemory');

    return view;
  }

  /* ============================================================
     页面 4：金币（首页金币 › 跳转）
     ============================================================ */
  async function renderLoveCoin() {
    const ctx = await VP.love.loadActivePair();
    const view = VP.h('view love-app');
    VP.love.applyTheme(view, ctx.theme);
    const records = ctx.bound ? (await VP.love.listCheckIns(ctx.profile.id, ctx.activeAiRoleId)).slice(0, 30) : [];
    const gifts = ctx.bound ? (await VP.love.listGiftLogs(ctx.profile.id, ctx.activeAiRoleId)).slice(0, 8) : [];
    const coinLogs = ctx.bound ? await VP.love.listCoinLogs(ctx.profile.id, ctx.activeAiRoleId, 30) : [];

    view.innerHTML = `
      <div class="nav"><button class="back" id="coinBack">←</button><div class="title">金币</div></div>
      <div class="body">
        <div class="op-results"><div class="op-result" data-feedback-for="loveCoin" hidden></div></div>
        ${!ctx.bound ? `
        <div class="love-empty">
          <div class="love-empty-tt">还没有绑定伴侣</div>
          <div class="love-empty-tx">对方接受邀请后才能开始每日打卡赚金币。</div>
          <button class="btn primary" id="goBind">前往绑定邀请</button>
        </div>` : `
        <div class="love-coin-hero">
          <div class="love-coin-num">🪙 ${Number(ctx.coin.balance) || 0}</div>
          <div class="love-coin-sub">当前金币余额</div>
        </div>
        <div class="card">
          <div class="kv"><div class="k">连续打卡</div><div class="v">${ctx.continuous} 天</div></div>
          <div class="kv"><div class="k">亲密度</div><div class="v">${ctx.bond ? (Number(ctx.bond.intimacy) || 0) : 0}</div></div>
          <div class="kv"><div class="k">今日打卡任务</div><div class="v">
            ${ctx.checkedToday ? '<span class="chip green">今日已完成</span>' : '<span class="chip amber">今日未完成</span>'}
          </div></div>
        </div>

        <div class="sec-head">每日任务</div>
        <div class="list">
          ${(ctx.tasks || []).map(t => `
            <div class="row">
              <div class="grow"><div class="t">${VP.esc(t.name)}</div><div class="s">${VP.esc(t.desc)} · ${VP.esc(t.text || '')}</div></div>
              <span class="chip ${t.done ? 'green' : ''}">${t.done ? '已完成' : (t.reward ? '+' + t.reward + ' 🪙' : '待完成')}</span>
            </div>`).join('') || '<div class="empty">暂无任务</div>'}
        </div>

        <div class="sec-head">金币明细</div>
        <div class="list">
          ${coinLogs.length ? coinLogs.map(l => `
            <div class="row">
              <div class="grow"><div class="t">${VP.esc(VP.love.COIN_TYPE_LABEL[l.changeType] || '金币变动')}</div>
              <div class="s">${VP.fmtFull(l.createdAt).slice(0, 16)}${l.remark ? ' · ' + VP.esc(l.remark) : ''} · 余额 ${Number(l.balanceAfter) || 0}</div></div>
              <span class="love-coin-get">${Number(l.changeValue) > 0 ? '+' : ''}${Number(l.changeValue) || 0} 🪙</span>
            </div>`).join('') : '<div class="empty">还没有金币变动</div>'}
        </div>

        <div class="sec-head">礼物记录</div>
        <div class="list">
          ${gifts.length ? gifts.map(g => `
            <div class="row">
              <div class="grow"><div class="t">${VP.esc(g.giftName)}</div><div class="s">${VP.fmtFull(g.createdAt).slice(0, 16)} · 亲密度 +${g.intimacy}</div></div>
              <span class="love-coin-get">-${g.price} 🪙</span>
            </div>`).join('') : '<div class="empty">还没有送过礼物</div>'}
        </div>

        <div class="sec-head">打卡记录</div>
        ${ctx.checkedToday ? '' : '<div class="note">回到首页点「今日打卡」即可完成每日任务。</div>'}
        <div class="list">
          ${records.length
            ? records.map(c => `
              <div class="row">
                <div class="grow"><div class="t">${VP.esc(c.checkInDate)}</div>
                <div class="s">连续 ${c.continuousDays} 天 · 亲密度 +${c.addIntimacy}</div></div>
                <span class="love-coin-get">🪙 +${c.rewardCoin}</span>
              </div>`).join('')
            : '<div class="empty">还没有打卡记录</div>'}
        </div>`}
      </div>`;

    view.querySelector('#coinBack').onclick = () => VP.go('love');
    const goBind = view.querySelector('#goBind');
    if (goBind) goBind.onclick = () => VP.go('loveBind');
    return view;
  }

  /* ============================================================
     页面 5：记忆档案（按 aiRoleId 独立归档；解绑不删，只有这里能删）
     ============================================================ */
  const MEM_TYPE = {
    bind: '绑定', unbind: '解绑', invite: '邀请', chat: '对话', checkin: '打卡',
    gift: '礼物', task: '任务', status: '状态', milestone: '纪念', session: '本轮小结', preview: '预览'
  };

  async function renderLoveMemory() {
    const active = await VP.love.getActiveProfile();
    const view = VP.h('view love-app');
    const theme = active ? (await VP.love.getTheme(active.id)) || VP.love.themeDefaults(active.id)
      : VP.love.themeDefaults('');
    VP.love.applyTheme(view, theme);

    const head = (title) => `<div class="nav"><button class="back" id="memBack">←</button><div class="title">${VP.esc(title)}</div></div>`;

    if (!active) {
      view.innerHTML = `${head('记忆档案')}
        <div class="body"><div class="love-empty">
          <div class="love-empty-tt">还没有恋恋档案</div>
          <div class="love-empty-tx">记忆档案按 Char 角色归档，创建档案并选择一位 Char 之后才会产生记忆。</div>
          <button class="btn primary" id="goBind">前往绑定邀请</button>
        </div></div>`;
      view.querySelector('#memBack').onclick = () => VP.back();
      view.querySelector('#goBind').onclick = () => VP.go('loveBind');
      return view;
    }

    const bond = await VP.love.getBond(active.id, active.activeAiRoleId) || (await VP.love.getBond(active.id));
    let role = null;
    let entries = [];
    let cps = [];
    if (bond) {
      role = await VP.store.getRole(bond.aiRoleId);
      try {
        const a = await VP.loveMem.archive(bond.aiRoleId);
        entries = (a.entries || []).slice().sort((x, y) => (y.at || 0) - (x.at || 0));
        cps = (a.checkpoints || []).slice().reverse();
      } catch (e) { /* 记忆库不可用时按空展示 */ }
    }
    const alias = theme.chatAlias || (role && role.name) || '';

    const rows = entries.map(e => `
      <div class="love-memrow" data-mid="${e.id}">
        <div class="love-memhead">
          <span class="chip">${MEM_TYPE[e.type] || e.type}</span>
          <span class="love-memtime">${VP.fmtFull(e.at || 0).slice(5, 16)}</span>
          <span class="love-memwho">${e.actor === 'ai' ? 'TA' : e.actor === 'system' ? '系统' : '我'}</span>
          <button class="love-memdel" data-del="${e.id}" aria-label="删除这条记忆">删除</button>
        </div>
        <div class="love-memtt">${VP.esc(e.title || '')}</div>
        ${e.content ? `<div class="love-memtx">${VP.esc(e.content)}</div>` : ''}
      </div>`).join('');

    const cpRows = cps.map(c => `
      <div class="love-memrow" data-cid="${c.id}">
        <div class="love-memhead">
          <span class="chip amber">压缩</span>
          <span class="love-memtime">${VP.fmtFull(c.from || c.at || 0).slice(0, 10)} 起 · ${c.count || 0} 条</span>
          <button class="love-memdel" data-delcp="${c.id}" aria-label="删除这段压缩记忆">删除</button>
        </div>
        <div class="love-memtx">${VP.esc(c.summary || '')}</div>
      </div>`).join('');

    view.innerHTML = `${head('记忆档案')}
      <div class="body">
        <div class="op-results"><div class="op-result" data-feedback-for="loveMem" hidden></div></div>
        ${!role ? `<div class="love-empty">
          <div class="love-empty-tt">还没有配对</div>
          <div class="love-empty-tx">先在绑定邀请选择一位 Char，对话与事件才会写进记忆档案。</div>
          <button class="btn primary" id="goBind">前往绑定邀请</button>
        </div>` : `
        <div class="love-card">
          <div class="love-row">
            <span class="k">记忆归属</span>
            <span class="v" style="display:flex;align-items:center;gap:8px;justify-content:flex-end">
              <span>${VP.esc(alias)}</span>${avatarOf(alias, theme.chatAvatar || role.avatar, 'sm')}
            </span>
          </div>
          <div class="love-row"><span class="k">记忆事件</span><span class="v">${entries.length} 条${cps.length ? ' · 压缩 ' + cps.length + ' 段' : ''}</span></div>
          <div class="love-row"><span class="k">绑定状态</span><span class="v">${bond && bond.bindStatus === 'bound' ? '已绑定' : '未绑定（预览）'}</span></div>
          <div class="note" style="margin:6px 14px 12px">记忆是这位 Char 的独立长期档案，<b>解绑不会删除</b>，重新绑定后 TA 仍记得你们发生过什么（包括是谁提出的解绑）。记忆不会自动清理，只有你在这里手动删除条目才会减少。</div>
        </div>

        <div class="sec-head">记忆事件（最新在前）</div>
        ${rows ? `<div class="love-memlist">${rows}</div>` : '<div class="empty">还没有记忆：聊过天、打过卡、送过礼物之后就会有了</div>'}

        ${cpRows ? `<div class="sec-head">早期记忆压缩</div><div class="love-memlist">${cpRows}</div>` : ''}

        <div class="btns" style="padding:14px">
          <button class="btn danger" id="clearRoleMem">清空「${VP.esc(alias)}」的记忆档案</button>
        </div>
        <div class="note">删除单条不可恢复，也不影响已绑定的关系与养成数据。</div>
        `}
      </div>`;

    view.querySelector('#memBack').onclick = () => VP.back();
    const goBind = view.querySelector('#goBind');
    if (goBind) goBind.onclick = () => VP.go('loveBind');

    if (role) {
      view.querySelectorAll('[data-del]').forEach(btn => {
        btn.onclick = (ev) => {
          ev.stopPropagation();
          const id = btn.dataset.del;
          VP.confirmDanger('删除这条记忆', '这条记忆会从档案里永久移除，TA 之后不会再记得这件事。确定删除？', async () => {
            VP.feedback('loveMem', '删除记忆', '正在删除…', 'busy');
            try {
              await VP.loveMem.remove(role.id, id);
              VP.feedback('loveMem', '删除记忆', '成功 · 已删除 1 条记忆');
              VP.rerender();
            } catch (e) {
              VP.feedback('loveMem', '删除记忆', '失败 · ' + String((e && e.message) || e), 'err');
            }
          });
        };
      });

      view.querySelectorAll('[data-delcp]').forEach(btn => {
        btn.onclick = (ev) => {
          ev.stopPropagation();
          const id = btn.dataset.delcp;
          VP.confirmDanger('删除压缩记忆', '这段早期记忆摘要会被永久移除，TA 之后不会再记得这一段。确定删除？', async () => {
            VP.feedback('loveMem', '删除压缩记忆', '正在删除…', 'busy');
            try {
              await VP.loveMem.removeCheckpoint(role.id, id);
              VP.feedback('loveMem', '删除压缩记忆', '成功 · 已删除 1 段');
              VP.rerender();
            } catch (e) {
              VP.feedback('loveMem', '删除压缩记忆', '失败 · ' + String((e && e.message) || e), 'err');
            }
          });
        };
      });

      const clearBtn = view.querySelector('#clearRoleMem');
      if (clearBtn) {
        clearBtn.onclick = () => {
          VP.confirmDanger('清空记忆档案',
            `将清空「${VP.esc(alias)}」的全部长期记忆，包括压缩摘要，且不可恢复。<br><br>注意：这不等于解绑，关系与养成数据不受影响。`,
            async () => {
              VP.feedback('loveMem', '清空记忆', '正在清空…', 'busy');
              try {
                await VP.loveMem.clearOne(role.id);
                VP.feedback('loveMem', '清空记忆', '成功 · 记忆档案已清空');
                VP.rerender();
              } catch (e) {
                VP.feedback('loveMem', '清空记忆', '失败 · ' + String((e && e.message) || e), 'err');
              }
            });
        };
      }
    }

    return view;
  }

  /* ============================================================
     页面 6：TA 的状态记录（首页点 Char 状态框进入，只读）
     ============================================================ */
  async function renderLoveStatus() {
    const ctx = await VP.love.loadActivePair();
    const view = VP.h('view love-app');
    VP.love.applyTheme(view, ctx.theme);
    const alias = (ctx.theme && ctx.theme.chatAlias) || (ctx.role && ctx.role.name) || 'TA';
    const list = ctx.bound ? await VP.love.listStatusHistory(ctx.profile.id, ctx.activeAiRoleId, 80) : [];
    const cur = ctx.aiStatus ? ctx.aiStatus.stateValue : '';
    const curLoc = ctx.aiLocation ? ctx.aiLocation.stateValue : '';

    let lastDay = '';
    const rows = list.map(h => {
      const day = VP.fmtDate(new Date(h.createdAt || 0));
      let head = '';
      if (day !== lastDay) {
        lastDay = day;
        head = `<div class="love-daysep">${VP.esc(day)}</div>`;
      }
      const src = VP.love.TRIGGER_LABEL[h.triggerType] || '更新';
      return `${head}
        <div class="love-statusrow">
          <div class="st-time">${VP.fmtFull(h.createdAt || 0).slice(11, 16)}</div>
          <div class="st-main">
            <div class="st-tx">${VP.esc(h.status || '')}</div>
            ${h.location ? `<div class="st-loc">📍 ${VP.esc(h.location)}</div>` : ''}
          </div>
          <span class="chip">${VP.esc(src)}</span>
        </div>`;
    }).join('');

    view.innerHTML = `
      <div class="nav"><button class="back" id="stBack">←</button><div class="title">状态记录</div></div>
      <div class="body">
        ${!ctx.bound ? `<div class="love-empty">
          <div class="love-empty-tt">绑定后才能记录状态</div>
          <div class="love-empty-tx">对方接受邀请后，TA 每次更新状态与位置都会留在这里。</div>
          <button class="btn primary" id="goBind">前往绑定邀请</button>
        </div>` : `
        <div class="love-card">
          <div class="love-row"><span class="k">当前状态</span><span class="v">${cur ? VP.esc(cur) : '<em class="love-unset">未设置</em>'}</span></div>
          <div class="love-row"><span class="k">当前位置</span><span class="v">${curLoc ? VP.esc(curLoc) : '<em class="love-unset">未设置</em>'}</span></div>
          <div class="love-row"><span class="k">记录条数</span><span class="v">${list.length} 条</span></div>
        </div>
        <div class="sec-head">TA 的状态记录（最新在前）</div>
        ${rows ? `<div class="love-statuslist">${rows}</div>` : '<div class="empty">还没有记录：回首页点 ⟳ 让 TA 更新一次</div>'}
        <div class="note">这里只展示 ${VP.esc(alias)} 自己生成过的状态与位置，不能手动修改；首页只显示最新一条。解绑会清空这一组的记录，但 TA 的长期记忆里仍留着这些经历。</div>`}
      </div>`;

    view.querySelector('#stBack').onclick = () => VP.back();
    const goBind = view.querySelector('#goBind');
    if (goBind) goBind.onclick = () => VP.go('loveBind');
    return view;
  }

  VP.registerView('love', renderLove);
  VP.registerView('loveBind', renderLoveBind);
  VP.registerView('loveMe', renderLoveMe);
  VP.registerView('loveCoin', renderLoveCoin);
  VP.registerView('loveMemory', renderLoveMemory);
  VP.registerView('loveStatus', renderLoveStatus);
})();
