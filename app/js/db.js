/* ===== db.js · IndexedDB 封装 + localStorage 降级 + 整机备份 ===== */
VP.db = (() => {
  const DB_NAME = 'VirtualPhoneDB';
  /* v9：新增 externalNodes（关系网外部节点：不进通讯录、不能聊天）
     v10：新增 forumConfig（论坛独立 store，单行 id='forum'）
     v11：新增 worldBookEntries（世界书条目层：一条一行，bookId 指向 worldTreeRules 里的书）
     v12：新增 masks（身份）/ bindings（每个 Chat × 每个身份一条绑定记录）
     v13：新增 userProfile（全局资料：单行 id='me'，昵称与头像，供我的页面 / 朋友圈 / 聊天内自己使用）
     v14：新增 emotionStates（单 Char 情绪状态 + 内心日志，沙盒角色按各自 charId 隔离）
     v15：新增 userStickers（用户全局表情库）/ roleStickers（角色私有表情库，含偷取自用户的副本）
     v16：表情包重构为三层库 —— userStickers（用户个人）/ globalChatStickers（全局 Chat，所有角色共享）/ singleChatStickers（单 Chat 独立，按角色隔离）；roleStickers 下线并由升级逻辑清理
     v17：双钱包 —— chatWalletAccount（Chat 收益余额）/ selfWalletAccount（自有余额）/ walletLogs（两池独立流水，互不互通，与恋恋金币 loveCoin 完全隔离）
     v18：群聊模块 —— groupChats（群基础）/ groupMembers（群成员，memberType user/char + owner/admin/member）/ groupMessages（群消息，与单聊 chatMessages 完全分开）/ groupStickers（群专属表情包）；群聊与单聊、恋恋金币彼此隔离
     v19：线下邂逅 —— offlineChats（邂逅会话）/ offlineMessages（邂逅消息，sceneType:'offline'）
     v20：修复 v19 升级中断导致的 offlineChats / offlineMessages 缺表（强制再升级补建）
     v21：线下初识 —— offlineProspects（初识角色临时档案，未写入 aiRoles，线上通讯录不可见）；
          同时启用 aiFriendRelations.friendOrigin 标记来源（行内普通字段，IndexedDB 无字段 schema，
          无需建列，仅在写入好友关系时落 'offlineMeet'）
     v23：查手机 —— peekDevices（一角色一条，id = roleId）：TA 的手机快照 + 动手记录 + 是否被发现
     v24：媒体素材 —— mediaAssets（按内容 hash 去重，id = 'm'+hash）：AI 生图 / 上传图压缩后统一存放，
          业务表存短引用 media:<id>；旧数据里直存的 dataURL 保持兼容
     v26：语音与通话 —— callLogs（通话摘要与状态）；音频素材同样写 mediaAssets 并标 kind='audio'，
          备份默认剥离音频、可选包含 */
  const DB_VERSION = 26;
  const BACKUP_VERSION = '2.2.0';

  const TABLES = [
    'aiRoles', 'aiMemories', 'chatSessions', 'chatMessages', 'moments',
    'aiFriendRelations', 'worldTreeRules', 'apiSchemes', 'apiLogs',
    'albumImages', 'cssSkins', 'appSettings',
    /* 全局资料：单行 id='me'，nickname / avatar（我的页面可编辑，朋友圈与聊天内同步） */
    'userProfile',
    'forumPosts', 'forumComments',
    /* 恋恋（首页定稿 6 张表；旧备份缺表按空数据导入） */
    'loveUserProfiles', 'loveBonds', 'loveThemeConfig',
    'loveStateLogs', 'loveStateHistory', 'loveCoin', 'loveCoinLog', 'loveCheckIn', 'loveInviteLog',
    /* 恋恋 V2：对话与养成业务表（解绑时按 profile+aiRole 整组清理） */
    'loveSessions', 'loveMessages', 'loveMemoryCache', 'loveTasks', 'loveGiftLogs',
    /* 通讯模块：Char 回复长度设置（一角色一条，独立于 aiRoles 主表） */
    'aiReplyConfig',
    /* 删除角色需一并清理的离线/本地配置（一角色一条，按 aiRoleId 关联） */
    'offlineConfig',
    /* 关系网外部节点：只存在于关系模块，不占通讯录 */
    'externalNodes',
    /* 论坛：独立 store（单行 id='forum'，见 js/views/forum.js 的 getForumConfig） */
    'forumConfig',
    /* 世界书条目层：一条一行，bookId 指向 worldTreeRules（书） */
    'worldBookEntries',
    /* 身份：masks = 用户扮演的身份（background/history/age 等）；
       bindings = Chat × 身份一条记录（meetStory/relationship），不重复 */
    'masks', 'bindings',
    /* 情绪状态：单 Char 一条（id = charId），emotionState / emotionLog / showInnerSwitch；
       沙盒角色用各自 charId，天然与正式角色隔离 */
    'emotionStates',
    /* 表情包三层库：
       userStickers = 用户个人表情库（仅用户主动发送，角色偷取来源池）
       globalChatStickers = 全局 Chat 表情库（所有角色共享调用，source: userAdd/stolen）
       singleChatStickers = 单 Chat 独立表情库（仅指定角色可用，按 chatId 隔离，source: userAdd/stolen） */
    'userStickers', 'globalChatStickers', 'singleChatStickers',
    /* 双钱包（v17）：两套独立资金池，互不互通、与恋恋金币完全隔离
       chatWalletAccount  = Chat 收益余额（仅角色发红包/转账时用户领取入账，keyPath id='chatWallet'）
       selfWalletAccount  = 用户自有余额（仅「设置余额」调整，keyPath id='selfWallet'）
       walletLogs         = 两池共用一张流水表，按 walletSource 区分（chatWallet / selfWallet），
                            只追加不修改、支持软删除隐藏（deletedAt）但不物理删除 */
    'chatWalletAccount', 'selfWalletAccount', 'walletLogs',
    /* 群聊模块（v18）：与单聊完全隔离的独立群体系
       groupChats      = 群基础（groupId 主键，ownerId 恒为当前 User）
       groupMembers    = 群成员（memberType user/char；role owner/admin/member；memberName 为入群时快照）
       groupMessages   = 群消息（senderType user/char；mentions 为被 @ 成员 id 列表，可空）
       groupStickers   = 群专属表情包（仅本群可用；source userAdd/stolen，不进全局、不进单聊库） */
    'groupChats', 'groupMembers', 'groupMessages', 'groupStickers',
    /* 线下邂逅（v19）：
       offlineChats    = 邂逅主会话（aiRoleId / chatApiSchemeId / imageApiSchemeId / autoImage /
                         globalBackground / sessionBackground / createdAt / updatedAt）
       offlineMessages = 邂逅消息（chatId / role user|ai / text / imageUrl / sceneType:'offline'） */
    'offlineChats', 'offlineMessages',
    /* 线下初识（v21）：
       offlineProspects = 初识角色临时档案（含二人初识背景 meetStory / isPreFriend:true）。
       独立于 aiRoles 的原因：通讯录、群聊、朋友圈等模块直接读取 aiRoles，
       未加好友的初识档案若写入 aiRoles 会立即出现在线上通讯录；
       成为好友时由 offline.js 以同一 id 合并进 aiRoles，并保留该会话的 aiRoleId 关联。 */
    'offlineProspects',
    /* 应用级美化（v22）：一条记录 = 一个应用（id = 应用 key，如 'chats'）。
       与 appSettings.beautyConfig（全局主题）完全分开存储，避免与桌面 / 时钟配置
       共用单行造成的读改写覆盖；单应用重置 / 备份恢复粒度也更清晰。 */
    'appBeauty',
    /* 媒体素材（v24）：图片统一压缩去重后的实体，id = 'm' + 内容哈希。
       业务表只存短引用 media:<id>，由 js/media.js 负责读写与渲染还原。 */
    'mediaAssets',
    /* 查手机（v23）：一台「TA 的手机」一行，id = roleId。
       snapshot = 首次生成的手机内容快照（联系人 / 会话 / 备忘录 / 相册 / 通话 / 朋友圈）；
       actions  = 用户对这台手机做过的动作（冒充发消息 / 删除 / 改备注）；
       reaction = 是否已被发现、何时开口。删除角色时随角色一起清理。 */
    'peekDevices',
    /* 通讯分身（v25）：
       altAccountConfig = 每角色一条自主掉马状态机（state/clues/suspicionScore/sensitivity/perSpaceKnown）；
       friendRequests   = 双向好友申请（space + direction c2u/u2c + status + 验证消息）。 */
    'altAccountConfig', 'friendRequests',
    /* 语音与通话（v26）：callLogs = 通话记录摘要（时长/轮次/文字摘要，不含音频二进制），
       kind voice|video，space 保证主/分身两空间隔离；音频素材存 mediaAssets 并标 kind='audio'。 */
    'callLogs'
  ];

  let mode = 'init'; // 'idb' | 'ls'
  let idb = null;

  function openIdb(version) {
    const ver = Number(version) || DB_VERSION;
    return new Promise((resolve, reject) => {
      let req;
      try { req = indexedDB.open(DB_NAME, ver); }
      catch (e) { return reject(e); }
      req.onupgradeneeded = () => {
        const db = req.result;
        TABLES.forEach(t => { if (!db.objectStoreNames.contains(t)) db.createObjectStore(t, { keyPath: 'id' }); });
        /* v16：清理 v15 遗留的 roleStickers 表（已被三层库取代） */
        if (db.objectStoreNames.contains('roleStickers')) db.deleteObjectStore('roleStickers');
      };
      req.onsuccess = () => {
        const db = req.result;
        /* 多标签页场景：别的页面要升级版本时主动让出连接，避免升级被 blocked */
        db.onversionchange = () => { try { db.close(); } catch (e) { /* 忽略 */ } };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('数据库被占用'));
    });
  }

  function tx(store, mode, fn) {
    return new Promise((resolve, reject) => {
      const t = idb.transaction(store, mode);
      const os = t.objectStore(store);
      let out;
      try { out = fn(os); } catch (e) { reject(e); return; }
      t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('事务中止'));
    });
  }
  const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  /* ---- localStorage 降级实现 ---- */
  const LS = {
    key: (t) => 'VPDB_' + t,
    read(t) { try { return JSON.parse(localStorage.getItem(this.key(t)) || '[]'); } catch (e) { return []; } },
    write(t, arr) { localStorage.setItem(this.key(t), JSON.stringify(arr)); },
    getAll: async (t) => LS.read(t),
    get: async (t, id) => LS.read(t).find(x => x.id === id) || null,
    put: async (t, obj) => {
      const arr = LS.read(t);
      const i = arr.findIndex(x => x.id === obj.id);
      if (i >= 0) arr[i] = obj; else arr.push(obj);
      LS.write(t, arr);
      return obj;
    },
    bulkPut: async (t, arr) => {
      const cur = LS.read(t);
      arr.forEach(obj => {
        const i = cur.findIndex(x => x.id === obj.id);
        if (i >= 0) cur[i] = obj; else cur.push(obj);
      });
      LS.write(t, cur);
    },
    del: async (t, id) => { LS.write(t, LS.read(t).filter(x => x.id !== id)); },
    clear: async (t) => { localStorage.removeItem(LS.key(t)); },
    clearAll: async () => TABLES.forEach(t => localStorage.removeItem(LS.key(t)))
  };

  /* ===== 通讯首页首屏缓存失效钩子 =====
     只在 aiRoles / chatSessions 有写操作时打标记，不改动任何业务数据与写入流程：
     普通写入 → invalidate（保留缓存供首屏秒开，后台强制拉新）；
     批量清理 / 整机导入 → drop（立刻丢弃，避免已删角色残留一帧）。 */
  function touchChatsCache(table) {
    if (table !== 'aiRoles' && table !== 'chatSessions') return;
    try { if (VP.chatsData && VP.chatsData.invalidate) VP.chatsData.invalidate(); }
    catch (e) { /* 缓存模块未加载或异常都不阻断写入 */ }
  }
  function dropChatsCache(tables) {
    const list = Array.isArray(tables) ? tables : [tables];
    if (!list.some(t => t === 'aiRoles' || t === 'chatSessions')) return;
    try { if (VP.chatsData && VP.chatsData.drop) VP.chatsData.drop(); }
    catch (e) { /* 忽略 */ }
  }

  /* ===== 多标签页同步广播 =====
     任何写入完成后广播 {table, op, id, ts}；其它标签页收到后失效首屏缓存并刷新视图。
     优先 BroadcastChannel，同时写一个非业务 ping 键走 storage 事件兜底（兼容旧 WebView）；
     导入 / 远端应用期间用 fromRemote 包住，避免二次广播形成回环。 */
  const SYNC_CH = (typeof BroadcastChannel !== 'undefined') ? new BroadcastChannel('vp-sync') : null;
  let remoteFlag = false;
  function announce(table, op, id) {
    if (remoteFlag) return;
    const msg = { app: 'VirtualPhoneAIWorld', table, op: op || 'put', id: id == null ? '' : String(id), ts: VP.now() };
    try { if (SYNC_CH) SYNC_CH.postMessage(msg); } catch (e) { /* 忽略 */ }
    try { localStorage.setItem('vp.sync.ping', JSON.stringify(msg)); } catch (e) { /* 忽略 */ }
  }

  const api = {
    get mode() { return mode; },
    syncChannel: SYNC_CH,
    async fromRemote(fn) {
      remoteFlag = true;
      try { return await fn(); } finally { remoteFlag = false; }
    },
    tables: TABLES,
    backupVersion: BACKUP_VERSION,

    async init() {
      const withTimeout = (p, ms, label) => Promise.race([
        p,
        new Promise((_, rej) => setTimeout(() => rej(new Error(label + '超时(' + ms + 'ms)')), ms))
      ]);
      try {
        idb = await withTimeout(openIdb(), 4000, 'IndexedDB 打开');
        mode = 'idb';
        /* 自愈：历史版本异常 / 升级中断时，DB 版本可能已到达目标值但缺表，
           此时 open 不会再触发 onupgradeneeded，必须再升一版强制补建。 */
        const missing = TABLES.filter(t => !idb.objectStoreNames.contains(t));
        if (missing.length) {
          console.warn('[VP] IndexedDB 缺表，自动升级补建：', missing.join(', '));
          const nextVer = (idb.version || DB_VERSION) + 1;
          try { idb.close(); } catch (e) { /* 忽略 */ }
          idb = await withTimeout(openIdb(nextVer), 4000, 'IndexedDB 补建表');
          const still = TABLES.filter(t => !idb.objectStoreNames.contains(t));
          if (still.length) throw new Error('数据库表补建失败：' + still.join(', '));
        }
      } catch (e) {
        mode = 'ls';
        console.warn('[VP] IndexedDB 不可用，已降级 localStorage 存储（容量约 5MB）', e);
      }
      return mode;
    },

    async getAll(t) {
      if (mode === 'ls') return LS.getAll(t);
      return tx(t, 'readonly', os => req2p(os.getAll()));
    },
    async get(t, id) {
      if (id == null) return null;
      if (mode === 'ls') return LS.get(t, id);
      return tx(t, 'readonly', os => req2p(os.get(id)));
    },
    async put(t, obj) {
      touchChatsCache(t);
      if (!obj.id) obj.id = VP.uuid();
      if (mode === 'ls') { const r = await LS.put(t, obj); announce(t, 'put', obj.id); return r; }
      return tx(t, 'readwrite', os => req2p(os.put(obj))).then(() => { announce(t, 'put', obj.id); return obj; });
    },
    async bulkPut(t, arr) {
      touchChatsCache(t);
      if (mode === 'ls') { const r = await LS.bulkPut(t, arr); announce(t, 'bulk', (arr || []).length); return r; }
      return tx(t, 'readwrite', os => { arr.forEach(obj => os.put(obj)); return arr.length; })
        .then(n => { announce(t, 'bulk', n); return n; });
    },
    async del(t, id) {
      touchChatsCache(t);
      if (mode === 'ls') { const r = await LS.del(t, id); announce(t, 'del', id); return r; }
      return tx(t, 'readwrite', os => req2p(os.delete(id))).then(r => { announce(t, 'del', id); return r; });
    },
    /* 别名：部分调用点写的是 db.delete（与 ObjectStore.delete 同名），
       之前没有该方法会导致删除静默失败（外部节点 / 悬空关系清理）。 */
    async delete(t, id) {
      touchChatsCache(t);
      if (mode === 'ls') { const r = await LS.del(t, id); announce(t, 'del', id); return r; }
      return tx(t, 'readwrite', os => req2p(os.delete(id))).then(r => { announce(t, 'del', id); return r; });
    },
    async clear(t) {
      touchChatsCache(t);
      if (mode === 'ls') { const r = await LS.clear(t); announce(t, 'clear', ''); return r; }
      return tx(t, 'readwrite', os => req2p(os.clear())).then(r => { announce(t, 'clear', ''); return r; });
    },

    /* ===== 按条件批量清理（解绑用）：多表放进同一个事务，失败整体回滚 =====
       predicate(tableName, row) => boolean */
    async purge(tables, predicate) {
      const list = Array.isArray(tables) ? tables : [tables];
      if (!predicate) throw new Error('purge 缺少过滤条件');
      dropChatsCache(list);
      if (mode === 'ls') {
        const snapshot = {};
        list.forEach(t => snapshot[t] = LS.read(t));
        try {
          let removed = 0;
          list.forEach(t => {
            const keep = LS.read(t).filter(row => {
              let hit = false;
              try { hit = !!predicate(t, row); } catch (e) { hit = false; }
              if (hit) removed++;
              return !hit;
            });
            LS.write(t, keep);
          });
          if (removed) announce(list[0], 'purge', removed);
          return removed;
        } catch (e) {
          list.forEach(t => LS.write(t, snapshot[t]));
          throw new Error('清理失败，数据已回滚');
        }
      }
      return new Promise((resolve, reject) => {
        let t;
        try { t = idb.transaction(list, 'readwrite'); }
        catch (e) { reject(e); return; }
        let removed = 0;
        list.forEach(name => {
          const os = t.objectStore(name);
          const req = os.getAll();
          req.onsuccess = () => {
            (req.result || []).forEach(row => {
              let hit = false;
              try { hit = !!predicate(name, row); } catch (e) { hit = false; }
              if (hit) { os.delete(row.id); removed++; }
            });
          };
        });
        t.oncomplete = () => { if (removed) announce(list[0], 'purge', removed); resolve(removed); };
        t.onerror = () => reject(t.error || new Error('清理事务失败'));
        t.onabort = () => reject(t.error || new Error('清理事务已回滚'));
      });
    },

    /* 统计某张表内满足条件的行数（不改变数据） */
    async countWhere(t, predicate) {
      const rows = await api.getAll(t);
      return rows.filter(row => { try { return !!predicate(row); } catch (e) { return false; } }).length;
    },

    /* ===== 整机备份导出 =====
       opts.includeKeys  默认 false：剥离 apiKeyEnc（不把密钥打包进可分享的备份）
       opts.includeMedia 默认 true：false 时剔除 mediaAssets 与业务行里的图片（轻量包）
       opts.includeVoice 默认 false：音频二进制默认剥离，勾选后才进备份；
                         导入后缺失音频的消息仍保留转写与语气，显示「[语音]」占位。
       始终附带 localState（localStorage 白名单键值），保证换机后字体/背景/未读/
       恋恋记忆/会话设置全部还原。 */
    async exportBackup(opts) {
      opts = opts || {};
      const includeKeys = !!opts.includeKeys;
      const includeMedia = opts.includeMedia !== false;
      const includeVoice = !!opts.includeVoice;
      const data = {};
      for (const t of TABLES) {
        if (!includeMedia && t === 'mediaAssets') { data[t] = []; continue; }
        data[t] = await api.getAll(t);
      }
      if (!includeVoice || !includeMedia) {
        data.mediaAssets = (data.mediaAssets || []).filter((row) => {
          if (!row) return false;
          const audio = row.kind === 'audio' || /^audio\//i.test(row.mime || '')
            || /^media:a/i.test(String(row.dataUrl || '')) || /^a[0-9a-f]{8,}/i.test(String(row.id || ''));
          return audio ? (includeVoice && includeMedia) : true;
        });
      }
      if (!includeKeys) {
        data.apiSchemes = (data.apiSchemes || []).map((row) => {
          const o = Object.assign({}, row);
          if (o.apiKeyEnc) { o.apiKeyEnc = ''; o.keyStripped = true; }
          if (o.apiKey) { o.apiKey = ''; o.keyStripped = true; }
          return o;
        });
      }
      if (!includeMedia) {
        const isImg = (v) => typeof v === 'string' && (/^data:image\//i.test(v) || /^media:/i.test(v));
        TABLES.forEach((t) => {
          if (t === 'mediaAssets') return;
          data[t] = (data[t] || []).map((row) => {
            if (!row || typeof row !== 'object') return row;
            let changed = false;
            const o = Object.assign({}, row);
            Object.keys(o).forEach((k) => {
              if (isImg(o[k])) { o[k] = ''; changed = true; }
            });
            return changed ? o : row;
          });
        });
      }
      const localState = (typeof VP.prefs !== 'undefined' && VP.prefs) ? VP.prefs.exportState() : {};
      const localStateCount = Object.keys(localState).length;
      return {
        app: 'VirtualPhoneAIWorld',
        backupVersion: BACKUP_VERSION,
        storageMode: mode,
        exportedAt: VP.now(),
        keysIncluded: includeKeys,
        mediaIncluded: includeMedia,
        voiceIncluded: includeVoice && includeMedia,
        localStateCount,
        tableCounts: Object.fromEntries(TABLES.map(t => [t, data[t].length])),
        localState,
        data
      };
    },

    /* ===== 覆盖式导入：失败时保持原有数据不变 =====
       localState：新版备份带该段，整组覆盖白名单本地键；
       旧版备份没有该段时保留本机现有本地配置，不清空。 */
    async importBackup(json) {
      let obj;
      try { obj = typeof json === 'string' ? JSON.parse(json) : json; }
      catch (e) { throw new Error('备份文件不是合法 JSON，解析失败'); }
      if (!obj || obj.app !== 'VirtualPhoneAIWorld' || !obj.data) {
        throw new Error('文件格式校验失败：不是本应用的整机备份');
      }
      // 兼容旧版备份：新增的表允许缺失，按空数据导入（覆盖模式下等于清空该应用数据）
      TABLES.forEach(t => {
        if (obj.data[t] !== undefined && !Array.isArray(obj.data[t])) {
          throw new Error(`备份中数据表 ${t} 格式非法，校验失败`);
        }
      });
      const localState = (obj.localState && typeof obj.localState === 'object' && !Array.isArray(obj.localState))
        ? obj.localState : null;
      const rowsOf = (t) => Array.isArray(obj.data[t]) ? obj.data[t] : [];
      dropChatsCache(TABLES);

      if (mode === 'ls') {
        const snapshot = {};
        TABLES.forEach(t => snapshot[t] = LS.read(t));
        try {
          LS.clearAll();
          const r = await Promise.all(TABLES.map(t => LS.bulkPut(t, rowsOf(t))));
          if (localState && VP.prefs) VP.prefs.importState(localState);
          announce('__all', 'import', TABLES.length);
          return r;
        } catch (e) {
          TABLES.forEach(t => LS.write(t, snapshot[t])); // 回滚
          throw new Error('导入写入失败，原有数据已恢复');
        }
      }

      // IndexedDB：单事务内先清空再写入，失败自动回滚
      return new Promise((resolve, reject) => {
        const t = idb.transaction(TABLES, 'readwrite');
        let failed = null;
        TABLES.forEach(name => {
          try {
            const os = t.objectStore(name);
            os.clear();
            rowsOf(name).forEach(row => os.put(row));
          } catch (e) { failed = e; }
        });
        t.oncomplete = () => {
          try {
            if (localState && VP.prefs) VP.prefs.importState(localState);
          } catch (e) { console.warn('[VP] 本地配置还原失败', e); }
          announce('__all', 'import', TABLES.length);
          resolve();
        };
        t.onerror = () => reject(new Error('导入写入失败，事务已回滚，原有数据不变'));
        t.onabort = () => reject(new Error('导入被中止，事务已回滚，原有数据不变'));
        if (failed) t.abort();
      });
    }
  };
  return api;
})();
