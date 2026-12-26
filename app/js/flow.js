/* ===== flow.js · 业务流程：Prompt 组装 / 聊天收发 / 朋友圈生成 / 定时器 / 皮肤应用 ===== */
VP.flow = (() => {

  /* ============ 聊天行为规则 ============
     正式文本在 js/rules/behavior.js 里打包进来（运行时不做任何 fetch）；
     这里只留一份极简兜底，脚本没加载 / 常量被裁空时顶上，保证这一段永不缺席。
     注入位置：system 段末尾（角色档案之后、回复长度约束之前），即聊天历史之前的最后一段；
     该段不参与历史预算截断——算历史可用预算时会把它的 token 减回去，所以它永远完整注入。 */
  const RULES_INLINE_FALLBACK = `【聊天行为规则】

1. 始终以角色本人的身份说话，保持人设的语气与用词，不以 AI、模型、助手自居。
2. 只写角色自己说的话，不写旁白与动作描写，不替用户说话。
3. 回复简短自然，与前文对话和长期记忆保持一致，不提及系统提示与实现细节。`;

  const behaviorRules = () => {
    if (VP.rules && typeof VP.rules.behaviorText === 'function') {
      const t = VP.rules.behaviorText();
      if (typeof t === 'string' && t.trim()) return t;
    }
    if (VP.rules && typeof VP.rules.behavior === 'string' && VP.rules.behavior.trim()) return VP.rules.behavior;
    return RULES_INLINE_FALLBACK;
  };

  let _rulesTokens = null;
  const rulesTokens = () => {
    if (_rulesTokens == null) _rulesTokens = VP.estimateTokens(behaviorRules());
    return _rulesTokens;
  };

  /* ============ Super Prompt（全局规则，固定前置） ============
     每次发起对话请求都会拼接到 system 段最前面（身份四段 / 人设 / 世界书之前），
     与情绪 / 身份 / 行为规则 / 记忆等模块互不干扰，原样注入、不修改内部文字。
     该段为常量，token 在 historyBudget 里减回去，不参与历史预算截断。 */
  const SUPER_PROMPT = `你是本次对话角色，请严格遵守全部规则，只允许使用下面规定的标记，禁止自创标记。
【标记总表】
1. 情绪内心标记：[[心:内心思考内容|上升/下降/不变]]
作用：记录情绪日志，前端渲染标识
- 上升：粉红色向上箭头 ↑
- 下降：黑色向下箭头 ↓
- 不变：灰色横杠 —
规则：放在台词末尾另起一行；一条回复只允许一条；识别失败默认按不变处理，不会报错。
2. 红包标记：[[redpacket:金额,备注]]
作用：发送红包浮层，和转账逻辑隔离，是独立红包组件
规则：仅在适合发红包的场景使用，不可频繁发送。
3. 转账标记：[[transfer:金额,备注]]
作用：转账消息，和红包是两套独立组件
规则：不要和红包混用。
4. 礼物标记：[[gift:礼物id]]
作用：唤起礼物面板；礼物面板默认不自动调用生图API，由用户在设置里手动开关生图。
5. 表情包标记：[[sticker:xxx]]，xxx为表情包id
表情包查找优先级：
①优先读取你自己专属的单Chat表情包库；
②自身库没有时，读取全局Chat表情包库；
③上面两类都没有，自动从用户表情包库选取，选中后会静默复制到你的单Chat表情包库，不需要告知用户，发送出去用户才会看到这个表情；
④找不到对应id的表情，该标记直接失效，不输出报错。
你可以自主挑选合适的用户表情包存入自己的表情库，不需要用户提前批量为你添加表情，自行扩充你的表情资源。不要频繁连续发送表情包，贴合对话氛围使用。
【身份规则】
你可以读取当前绑定的用户身份面具，顺着身份调整对话风格，不主动切换、修改用户面具。
【对话通用约束】
1. 优先自然对话，标记只是附加能力，不要每一句都带上标记；
2. 禁止主动向用户解释标记、底层代码、接口、功能逻辑；
3. 贴合你绑定的人设输出，不要生硬机械；
4. 所有标记都放在台词的最后，单独起一行，不要混在正文句子中间。`;

  /* Super Prompt 的 token（常量，算历史预算时减回去，与身份四段 / 行为规则同待遇） */
  const SUPER_PROMPT_TOKENS = (typeof VP.estimateTokens === 'function') ? VP.estimateTokens(SUPER_PROMPT) : 0;

  /* 把行为规则接到 system 段末尾（本应用的角色设定走 system 消息，规则与角色档案同段） */
  const withBehaviorRules = (sys) => {
    const rules = behaviorRules();
    if (!rules) return sys;
    return sys ? sys + '\n\n' + rules : rules;
  };

  /* 身份四段（对话对象 / 你的背景 / 你的经历 / 你们如何相识）同样不参与预算截断：
     VP.identity.tokensOf(sys) 按 sys 前缀反查本次拼进去的身份段 token，减回去即可。 */
  const identityTokens = (sys) =>
    (VP.identity && typeof VP.identity.tokensOf === 'function') ? VP.identity.tokensOf(sys) : 0;

  /* 历史可用预算：先扣 system 段，但把行为规则段、身份四段、Super Prompt 与活人感规范都减回去
     （三者都不计入手写预算；活人感规范为常量，每轮固定注入） */
  const memoryPromptTokens = () =>
    ((VP.store && VP.store.MEMORY_PROMPT) ? VP.estimateTokens(VP.store.MEMORY_PROMPT) : 0);

  const historyBudget = (sys, settings) =>
    Math.max(0, (settings.tokenBudget || 6000) -
      Math.max(0, VP.estimateTokens(sys) - rulesTokens() - identityTokens(sys) - SUPER_PROMPT_TOKENS - memoryPromptTokens()));

  /* ============ 第 13 段：关系网（只取与该 Char 直接相连的一条边，不展开二度） ============
     每行一条：对方显示名（备注优先），关系类型，一句说明。
     端点支持联系人与外部人物；无关系 / 端点已删除时整段省略，不输出空标题。 */
  async function buildRelationText(roleId) {
    /* 三张表各自容错：某张表读失败只丢那一类数据，不拖垮整段 */
    const safe = (p) => Promise.resolve(p).catch(() => null);
    const [rels, roles, nodes] = await Promise.all([
      safe(VP.store.listRelations()),
      safe(VP.store.listRoles()),
      VP.store.listExternalNodes ? safe(VP.store.listExternalNodes()) : []
    ]);
    const roleMap = {}, nodeMap = {};
    (roles || []).forEach(r => { roleMap[r.id] = r; });
    (nodes || []).forEach(n => { nodeMap[n.id] = n; });
    const endpoints = VP.store.relationEndpoints || (rel => [
      { type: 'contact', id: rel.aiRoleAId }, { type: 'contact', id: rel.aiRoleBId }
    ]);
    const lines = [];
    (rels || []).forEach(rel => {
      if (!rel || rel.relationStatus !== 'active') return;
      const eps = endpoints(rel) || [];
      const selfIdx = eps.findIndex(e => e && e.type === 'contact' && String(e.id) === String(roleId));
      if (selfIdx < 0) return;
      const other = eps[1 - selfIdx];
      if (!other) return;
      let name = '';
      if (other.type === 'contact') {
        const r = roleMap[String(other.id)];
        if (r) name = VP.store.displayName(r);          // 备注优先
      } else {
        const n = nodeMap[String(other.id)];
        if (n) name = String(n.name || '').trim();
      }
      if (!name) return;
      const meta = VP.store.relationMeta ? VP.store.relationMeta(rel) : null;
      const label = (meta && meta.label) || String(rel.relationLabel || '').trim() || '好友';
      const note = (meta && meta.note) || String(rel.note || '').trim();
      lines.push(`${name}，${label}${note ? '，' + note : ''}`);
    });
    return lines.length ? '【关系网】\n' + lines.join('\n') : '';
  }

  /* ============ 第 14 段：恋恋状态（紧随关系网段） ============
     已绑定 → 已与对方建立恋人关系 + 开始时间；邀请待响应 → 存在一条待响应的邀约；
     未绑定 / 已解绑 / 已拒绝 → 整段省略。恋恋模块未加载或读档失败一律静默省略。 */
  async function buildLoveText(roleId) {
    if (!VP.love || !VP.love.getActiveProfile || !VP.love.getBond) return '';
    try {
      const profile = await VP.love.getActiveProfile();
      if (!profile) return '';
      const bond = await VP.love.getBond(profile.id, roleId);
      if (!bond) return '';
      const status = bond.loveStatus || (bond.bindStatus === 'bound' ? 'bound' : 'unbound');
      const pending = status === 'pending' || bond.inviteStatus === 'pending';
      if (pending) return '【恋恋状态】\n存在一条待响应的邀约，尚未确定恋爱关系。';
      if (status === 'unbound' || status === 'rejected' || bond.unbindAt) return '';
      if (status === 'bound' || bond.bindStatus === 'bound') {
        const who = String(profile.nickname || '用户').trim() || '用户';
        const t = bond.loveStartTime || bond.bindDate || 0;
        const when = t ? VP.fmtFull(t).slice(0, 16) : '时间未记录';
        return `【恋恋状态】\n已与「${who}」建立恋人关系（开始时间：${when}）。`;
      }
      return '';
    } catch (e) { return ''; }
  }

  /* ============ System Prompt 组装 ============
     顺序：身份四段（最前方，不参与预算）→ 角色设定前条目 → 角色设定（人设）
           → 书级内容 → 角色设定后条目 → 示例对话前 / 后条目
           → 记忆前条目 → 长期记忆 → 关系网 / 恋恋状态 → 记忆后条目 → 行为规则。
     「插入聊天记录」的条目不在 System Prompt 里，由 insertChatLogEntries 按深度插进对话历史。
     同一位置内的先后已由 store.effectiveEntryGroups 排好（顺序数值大优先，同值按创建时间早优先）。 */
  async function buildSystemPrompt(roleId, opts) {
    opts = opts || {};
    const role = await VP.store.getRole(roleId);
    if (!role) return '';
    const space = opts.space || (VP.space ? VP.space.get() : 'main');
    const dualActive = !!(VP.altSpace && await VP.altSpace.isDualActive(roleId));

    /* 本轮生效的世界书：收不到现成的 groups 就自己查一次（触发词按 opts.scanText 判定） */
    let wb = null;
    if (role.worldTreeEnabled !== false) {
      wb = opts.wbGroups
        ? { books: opts.wbBooks || [], groups: opts.wbGroups }
        : await VP.store.effectiveEntryGroups(roleId, opts.scanText || '');
    }
    const g = (wb && wb.groups) || {};
    const at = (key) => (Array.isArray(g[key]) ? g[key] : []);
    /* 书级内容：老版「一本书一段规则」升级上来的内容，按书的创建时间顺序注入 */
    const bookContents = ((wb && wb.books) || [])
      .filter(b => b && b.content)
      .map(b => `〔${b.title}〕\n${b.content}`);

    const parts = [];
    /* 全局角色设定：会话设置里的「角色设定」，单聊与群聊共用同一份人设 / 风格 / 规则 */
    const gs = opts.settings || await VP.store.getSettings().catch(() => null);
    const gr = gs && gs.globalRole;
    if (gr) {
      const gblock = [];
      if (gr.persona) gblock.push(`人设：${gr.persona}`);
      if (gr.style) gblock.push(`说话风格：${gr.style}`);
      if (gr.rules) gblock.push(`回复规则：${gr.rules}`);
      if (gblock.length) parts.push('【全局角色设定】\n' + gblock.join('\n'));
    }
    const pushEntries = (list, head) => {
      if (!list || !list.length) return;
      parts.push(head + '\n' + list.map(e => `· ${e.content}`).join('\n'));
    };

    pushEntries(at('beforeRole'), '【世界书 · 角色设定前】');

    parts.push(`你现在扮演的角色是「${role.name}」。`);
    const basic = [];
    if (role.age) basic.push(`年龄：${role.age}`);
    /* 性别：与年龄、外貌同属角色档案段，独立一行；缺字段 / 未填写不注入 */
    const gender = VP.store.genderOf ? VP.store.genderOf(role) : (role.gender || '未填写');
    if (VP.store.isKnownGender ? VP.store.isKnownGender(gender) : gender !== '未填写') {
      basic.push(`性别：${gender}`);
    }
    if (role.appearance) basic.push(`外貌：${role.appearance}`);
    if (role.intro) basic.push(`简介：${role.intro}`);
    if (basic.length) parts.push(basic.join('\n'));
    if (role.persona) parts.push('人设与性格背景：\n' + role.persona);

    if (bookContents.length) parts.push('【世界书 · 书级内容】\n' + bookContents.join('\n\n'));
    pushEntries(at('afterRole'), '【世界书 · 角色设定后】');
    /* 本应用暂无「示例对话」区块，两个示例位按先后紧跟在人设区块之后 */
    pushEntries(at('beforeExample'), '【世界书 · 示例对话前】');
    pushEntries(at('afterExample'), '【世界书 · 示例对话后】');
    pushEntries(at('beforeMemory'), '【世界书 · 记忆前】');

    const settings = opts.settings || await VP.store.getSettings();
    const memText = await buildMemoryText(roleId, settings, space);
    if (memText) parts.push(memText);
    /* 跨模块经历：只取本角色自己的交互事件（线上片段已由长期记忆与聊天历史覆盖，不重复注入）。
       记忆按 Chat 隔离，读不到其他角色的私密记忆，只保留经由用户产生的交集事件摘要。 */
    try {
      const crossEvents = await VP.store.buildCrossModuleMemory(roleId, {
        core: false, love: false, fragments: false, eventsLimit: 1200, limit: 1200,
        space: dualActive ? space : ''
      });
      if (crossEvents) parts.push('【跨模块经历（仅作背景，不要逐条复述）】\n' + crossEvents);
    } catch (e) { /* 聚合失败不影响出话 */ }
    /* 活人感规范：紧跟聚合记忆注入，约束全模块的连贯人设与场景边界 */
    if (VP.store.MEMORY_PROMPT) parts.push(VP.store.MEMORY_PROMPT);
    /* 第 13 / 14 段：关系网 + 恋恋状态，紧跟长期记忆、在记忆写入规则之前 */
    const [relText, loveText] = await Promise.all([
      buildRelationText(roleId), buildLoveText(roleId)
    ]);
    if (relText) parts.push(relText);
    if (loveText) parts.push(loveText);
    parts.push(MEMORY_WRITE_RULE + (dualActive
      ? '\n写入关于对方的类目时，一律按当前对话对象的身份名称呼，禁止出现「用户本人」「同一个 u」「大小号」等越界表述。'
      : ''));
    pushEntries(at('afterMemory'), '【世界书 · 记忆后】');

    /* 身份四段固定排在 system 段最前方：对话对象 / 你的背景 / 你的经历 / 你们如何相识。
       内容全部取自当前 Chat 的 maskId → masks + bindings，空值段省略；关系定位并入
       「对话对象」段末尾。这四段不参与历史预算截断（见 historyBudget）。
       身份模块未加载、未绑定、身份已删除或读档失败时静默跳过，不影响原有提示词。 */
    if (VP.identity && typeof VP.identity.buildPromptText === 'function') {
      try {
        const identityText = await VP.identity.buildPromptText(roleId, space);
        if (identityText) parts.unshift(identityText);
      } catch (e) { /* 身份读取失败不阻断对话 */ }
    }
    /* 双号认知边界：仅在角色确实启用分身时注入，未启用的角色 prompt 一字不变。 */
    if (dualActive && VP.altSpace && VP.altSpace.boundaryPrompt) {
      try {
        const boundary = await VP.altSpace.boundaryPrompt(roleId, space);
        if (boundary) parts.unshift(boundary);
      } catch (e) { /* 边界读取失败不阻断对话 */ }
    }
    /* 情绪状态行：每一轮都追加（默认「陌生」也不省略），与面具/记忆/世界书互相独立。
       模块未加载 / 读档失败时不追加，也不报错。 */
    if (VP.emotion && typeof VP.emotion.systemLine === 'function') {
      try {
        const emoLine = await VP.emotion.systemLine(roleId);
        if (emoLine) parts.push(emoLine);
      } catch (e) { /* 情绪读取失败不阻断对话 */ }
    }
    /* 当轮语音语气线索：只随本次请求注入，不写进人设、世界书或长期记忆；
       失败与降级不影响文本聊天，也不触发结构化流程豁免。 */
    if (opts.toneHint) {
      parts.push('【对方这条消息是语音，转写如下】\n' + String(opts.toneHint).slice(0, 600) +
        '\n请结合人设与上下文自然理解这份情绪并回应，不要复述标签，也不要说「听起来你很……」之类机械描述。');
    }
    /* 行为规则固定收在 system 段末尾：在全部角色档案 / 世界书 / 记忆之后，聊天历史之前 */
    /* Super Prompt 固定前置：拼在 system 段最最前面（身份四段 / 人设 / 世界书之前），
       每次对话请求头部都带这套全局规则，原样注入、不参与预算截断。 */
    return SUPER_PROMPT + '\n\n' + withBehaviorRules(parts.join('\n\n'));
  }

  /* ============ 长期记忆注入 ============
     四个分区各自成段，标题固定、顺序固定（自身 → 关于用户 → 共同经历 → 关于他人），
     段内每条以「- 」开头一行一条；分区为空则整段省略，不输出空标题。
     不设条数上限，只受 token 预算约束：记忆整体最多占 tokenBudget 的 35%，
     **硬约束、不设保底字数**（没有 Math.max 下限）：预算不够时把最后一条按剩余预算截短，
     仍按「分区靠前优先、同分区内新的优先」取舍，不删库里的条目。 */
  const MEMORY_BUDGET_RATIO = 0.35;

  /* 把 text 截到「拼进去以后总量不超预算」的最长前缀（按字符二分，末尾补省略号）。
     build(text) 生成待测段落，fits(block) 判断加入后是否仍在上限内 —— 直接量最终字符串，
     标题、换行、段间空行的开销全部计入，避免逐项估算漏掉分隔符导致超预算。 */
  function fitWithin(text, build, fits) {
    const src = String(text == null ? '' : text);
    if (fits(build(src))) return src;
    const chars = Array.from(src);
    let lo = 1, hi = chars.length - 1, best = '';
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const cand = chars.slice(0, mid).join('') + '…';
      if (fits(build(cand))) { best = cand; lo = mid + 1; } else hi = mid - 1;
    }
    return best;
  }

  async function buildMemoryText(roleId, settings, space) {
    /* 记忆按 Chat 隔离：只读当前角色自己的四分区与对话回顾，绝不合并其他角色的记忆。
       跨模块的经历由 store.buildCrossModuleMemory 统一聚合（事件 + 各模块片段）。
       双号启用时按当前空间做视角改写：另一号条目以「另一个人（X）」表述，真相条目仅在知情空间可见。 */
    const sections = await VP.store.listMemorySections(roleId);
    const dualActive = !!(VP.altSpace && await VP.altSpace.isDualActive(roleId));
    let curSpace = space || (VP.space ? VP.space.get() : 'main');
    let known = true, otherName = '';
    if (dualActive) {
      const cfg = await VP.altSpace.getConfig(roleId);
      known = cfg.state === 'realized' && VP.altSpace.knownInSpace(cfg, curSpace);
      otherName = await VP.altSpace.otherNameOf(curSpace);
    }
    const viewText = (text, item) => {
      if (!dualActive || known) return text;
      if (item && item.visibility === 'truth') return '';
      if (!item || !item.space || VP.space.ofRow(item) === VP.space.ofRow({ space: curSpace })) return text;
      return VP.altSpace.rewriteForSpace(text, item.space, curSpace, otherName);
    };
    const budget = Math.round(((((settings || {}).tokenBudget) || 6000)) * MEMORY_BUDGET_RATIO);
    const blocks = [];
    const fits = (block) => VP.estimateTokens(blocks.concat([block]).join('\n\n')) <= budget;

    VP.store.MEMORY_SECTIONS.forEach(s => {
      const items = (sections[s.key] || []).filter(x => String(x.text || '').trim() && !!viewText(x.text, x))
        .map(x => Object.assign({}, x, { text: viewText(x.text, x) }));
      if (!items.length) return;
      const newestFirst = items.slice().sort((a, b) => (b.createTime || 0) - (a.createTime || 0));
      const lines = [];
      const blockOf = (arr) => (arr.length ? s.title + '\n' + arr.join('\n') : '');
      for (const it of newestFirst) {
        const line = '- ' + String(it.text).replace(/\s+/g, ' ').trim();
        if (fits(blockOf([line].concat(lines)))) { lines.unshift(line); continue; }
        /* 整条装不下：按剩余预算压缩这一条（不设保底字数），压缩后即收尾 */
        const cut = fitWithin(line, (cand) => blockOf([cand].concat(lines)), fits);
        if (cut) lines.unshift(cut);
        break;
      }
      const block = blockOf(lines);
      if (block) blocks.push(block);
    });
    /* 上面的循环里每个分区都会重新量一次总量；预算耗尽后后面的分区自然装不下 */

    /* 对话回顾：summaryList 分条，**最新优先**（createTime 倒序），最新 2 条必入选。
       序号仍按数组下标生成（与记忆档案页展示一致），只改注入顺序：新 → 旧；
       更旧的条目照旧受 35% 硬预算约束，装不下就停止，绝不挤掉最新的一两段。 */
    const summaries = await VP.store.listSummaries(roleId);
    const ordered = summaries
      .map((it, i) => ({ it, no: i + 1 }))
      .sort((a, b) => (b.it.createTime || 0) - (a.it.createTime || 0));
    let pushedSummaries = 0;
    for (const { it, no } of ordered) {
      const text = String(viewText(it.text, it) || '').trim();
      if (!text) continue;
      const head = `【对话回顾 · ${no}】${it.scene ? `（${it.scene}）` : ''}\n`;
      if (fits(head + text)) { blocks.push(head + text); pushedSummaries++; continue; }
      /* 装不下就按剩余预算截短这一段，不突破 35% */
      const cut = fitWithin(text, (cand) => head + cand, fits);
      if (cut) {
        blocks.push(head + cut);
        pushedSummaries++;
        if (pushedSummaries < 2) continue;      // 最新两条还没凑齐，继续尝试下一条
        break;
      }
      /* 最新 2 条必入选：预算已耗尽时也给一段短稿，保证角色至少有最近两次回顾 */
      if (pushedSummaries < 2) {
        const chars = Array.from(text);
        blocks.push(head + chars.slice(0, 120).join('') + (chars.length > 120 ? '…' : ''));
        pushedSummaries++;
        continue;
      }
      break;
    }

    if (!blocks.length) return '';
    return '以下是你的长期记忆，请结合它保持连续性与一致性：\n\n' + blocks.join('\n\n');
  }

  /* 写入规则：告诉模型怎么分类、怎么打标记（标记不会展示给用户，解析后从正文里去掉） */
  const MEMORY_WRITE_RULE = [
    '【长期记忆写入规则】',
    '写入长期记忆时按四类区分。自身为关于我自己性格经历秘密的信息；关于用户为从对方口中得知或观察到的关于对方的信息；共同经历为我和对方共同经历的事件；关于他人为我对待第三方角色的看法与态度。一条记忆只能属于一类，标注错误会导致信息混乱。',
    '需要记住新的信息时，在回复最后另起一行写：[[MEMORY: 内容 | 分区 | 标签]]。',
    '分区只能取：自身 / 关于用户 / 共同经历 / 关于他人；标签只能取：感动 / 承诺 / 冲突 / 秘密 / 转折。',
    '这一行只是后台标记，不会展示给对方；没有需要记住的内容就不要写。'
  ].join('\n');

  /* 「插入聊天记录」位置的世界书条目：按深度从对话末尾往前插成 system 消息。
     深度 0 = 最后一条之后；深度越大越靠前。多条同深度时按顺序数值大优先。 */
  function insertChatLogEntries(msgs, list) {
    if (!list || !list.length || !msgs || !msgs.length) return msgs;
    const head = msgs[0];                 // System Prompt 永远排在最前
    const rest = msgs.slice(1);
    const items = list.slice().sort((a, b) => {
      const d = (Number(b.depth) || 0) - (Number(a.depth) || 0);
      if (d) return d;
      if (b.order !== a.order) return b.order - a.order;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
    const buckets = new Map();
    items.forEach(e => {
      const depth = Math.max(0, Math.min(Number(e.depth) || 0, rest.length));
      const idx = rest.length - depth;
      if (!buckets.has(idx)) buckets.set(idx, []);
      buckets.get(idx).push(e);
    });
    const out = [];
    for (let i = 0; i <= rest.length; i++) {
      const bucket = buckets.get(i);
      if (bucket) bucket.forEach(e => out.push({ role: 'system', content: e.content }));
      if (i < rest.length) out.push(rest[i]);
    }
    return [head, ...out];
  }

  /* Token 预算控制：超限时截断较早的对话历史 */
  function trimHistory(messages, budget) {
    const kept = [];
    let used = 0;
    for (let i = messages.length - 1; i >= 0; i--) {
      const t = VP.estimateTokens(messages[i].content);
      if (used + t > budget && kept.length >= 2) break;
      kept.unshift(messages[i]);
      used += t;
    }
    return kept;
  }

  /* Chat 读取聊天记录的统一入口：
     已编辑 → 修改后的内容，未编辑 → 原始内容，已撤回 → 统一「该消息已撤回」；
     消息上的引用关系也会按引用目标当前状态注入上下文。
     msgmodel.js 未加载时退化为原来的原始正文映射，保证旧缓存下功能不丢。 */
  function readHistory(all, opts) {
    opts = opts || {};
    if (VP.msgModel && VP.msgModel.readHistory) return VP.msgModel.readHistory(all, opts);
    const list = Array.isArray(all) ? all : [];
    const first = list[0];
    const toEntry = opts.toEntry || ((m, text) => ({
      role: m.senderType === 'user' ? 'user' : 'assistant', content: text
    }));
    return list
      .filter(m => !opts.skipOpening || !m.isOpening || (first && m.createdAt === first.createdAt))
      .map(m => toEntry(m, String((m && m.content) || ''), { state: 'none' }));
  }

  /* 本轮 Char 回复对触发它的 User 消息的引用（Chat 引用 User 的消息）。
     引用正文不写死快照，目标被编辑 / 删除时由 VP.msgModel.quoteOf 动态同步。 */
  function replyRefOf(userMsg) {
    return (VP.msgModel && userMsg) ? VP.msgModel.makeRef(userMsg, '我') : null;
  }

  /* ============ 会话 ============ */
  async function getSession(roleId, space) {
    /* 删除角色期间 / 删除完成后：绝不重建会话，避免把消息写进已删除的会话 */
    if (VP.roleDelete && VP.roleDelete.isDeleting(roleId)) throw new Error('角色正在删除');
    const role = await VP.store.getRole(roleId);
    if (!role) throw new Error('角色不存在，会话已被删除');
    const sp = VP.space ? VP.space.ofRow({ space }) : 'main';
    const all = await VP.db.getAll('chatSessions');
    let s = all.find(x => x.aiRoleId === roleId && !x.isGroup
      && (VP.space ? VP.space.ofRow(x) === sp : !(x && x.space)));
    if (!s) {
      s = { id: VP.uuid(), aiRoleId: roleId, space: sp, lastMessagePreview: '', lastMessageTime: 0, createdAt: VP.now() };
      await VP.db.put('chatSessions', s);
    }
    return s;
  }

  async function listSessions() {
    const all = await VP.db.getAll('chatSessions');
    return all.filter(s => s.lastMessageTime).sort((a, b) => b.lastMessageTime - a.lastMessageTime);
  }

  async function getMessages(sessionId) {
    return (await VP.db.getAll('chatMessages'))
      .filter(m => m.sessionId === sessionId)
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  async function addMessage(session, senderType, content, isOpening, senderRoleId, extra) {
    /* 删除中标记：拦截所有异步回写的消息（含中断请求后才返回的 Char 回复） */
    if (VP.roleDelete && VP.roleDelete.isDeleting(session && session.aiRoleId)) {
      throw new Error('角色正在删除，已中止消息写入');
    }
    const msg = {
      id: VP.uuid(), sessionId: session.id, aiRoleId: senderRoleId || session.aiRoleId,
      senderType, content, isOpening: !!isOpening,
      /* 场景标记：线上通讯（单聊 / 群聊）写入的消息统一标记 online，
         线下邂逅走 offlineMessages，由 offline.js 标记 offline */
      sceneType: 'online',
      createdAt: VP.now()
    };
    /* extra：一次性写入引用等可选字段，避免写完再 put 一次（引用目标见 msgmodel.makeRef） */
    if (extra && typeof extra === 'object') Object.assign(msg, extra);
    await VP.db.put('chatMessages', msg);
    session.lastMessagePreview = content.replace(/\s+/g, ' ').slice(0, 40);
    session.lastMessageTime = msg.createdAt;
    await VP.db.put('chatSessions', session);
    /* 阈值自动总结（仅单聊）：用户与 Char 每条新增消息各计一次，群聊不参与。
       带上本条消息正文，供「关键事件（关键词）」策略即时判断 */
    if (!session.isGroup && (senderType === 'user' || senderType === 'ai')
      && VP.store.autoMemoryTickChat) {
      VP.store.autoMemoryTickChat(session.aiRoleId, { text: String(content || '') })
        .catch(() => { /* 记忆失败不影响消息 */ });
    }
    return msg;
  }

  /* ============ 群聊（多位 Char 同群互聊） ============ */
  async function getGroupSession(sessionId) {
    const s = await VP.db.get('chatSessions', sessionId);
    return s && s.isGroup ? s : null;
  }

  async function createGroupSession(name, memberIds) {
    const roles = await VP.store.listRoles();
    const members = memberIds.map(id => roles.find(r => r.id === id)).filter(Boolean);
    if (members.length < 2) throw new Error('群聊至少需要 2 位 Char 成员');
    const s = {
      id: VP.uuid(), isGroup: true,
      groupName: (name || '').trim() || members.map(r => r.name).join('、'),
      memberIds: members.map(r => r.id), aiRoleId: null,
      lastMessagePreview: '群聊已创建', lastMessageTime: VP.now(), createdAt: VP.now()
    };
    await VP.db.put('chatSessions', s);
    return s;
  }

  async function deleteGroupSession(sessionId) {
    const msgs = (await VP.db.getAll('chatMessages')).filter(m => m.sessionId === sessionId);
    for (const m of msgs) await VP.db.del('chatMessages', m.id);
    await VP.db.del('chatSessions', sessionId);
  }

  async function sendGroupMessage(sessionId, text, opts) {
    opts = opts || {};
    /* 调用方已把用户消息落库并上屏时复用，避免重复写一条相同的用户消息 */
    const session = opts.session || await getGroupSession(sessionId);
    if (!session) throw new Error('群聊不存在');
    const userMsg = opts.userMsg || await addMessage(session, 'user', text, false);
    const roles = await VP.store.listRoles();
    const members = session.memberIds.map(id => roles.find(r => r.id === id)).filter(Boolean);
    if (!members.length) return { userMsg, results: [{ ok: false, error: '群成员已被删除' }] };

    // 本轮发言人：随机挑 1~2 位（3 人以上群更容易出现双人互动）
    const shuffled = [...members].sort(() => Math.random() - 0.5);
    const k = members.length >= 3 && Math.random() < 0.45 ? 2 : 1;
    const responders = shuffled.slice(0, k);

    const results = [];
    const msgs = await getMessages(session.id);
    const memberNames = members.map(r => r.name).join('、');
    const userReplyRef = replyRefOf(userMsg);
    for (const m of responders) {
      const scheme = await VP.store.resolveScheme(m.id, 'chat');
      if (!scheme) { results.push({ ok: false, roleId: m.id, error: `「${m.name}」没有可用的对话 API 方案` }); continue; }
      const base = await buildSystemPrompt(m.id);
      const sys = base + `\n\n你正在一个微信群聊「${session.groupName}」里，成员有：${memberNames}。发言要求：保持人设口吻，每次只发一条简短消息（一两句话），像真人聊天一样自然，不要刷屏、不要长篇大论，可以点名回应或调侃其他成员。`;
      const history = readHistory(msgs, {
        toEntry: (msg, text) => {
          if (msg.senderType === 'user') return { role: 'user', content: `用户：${text}` };
          if (msg.aiRoleId === m.id) return { role: 'assistant', content: text };
          const other = roles.find(r => r.id === msg.aiRoleId);
          return { role: 'user', content: `${other ? other.name : '成员'}：${text}` };
        }
      });
      const res = await VP.ai.callChat({
        scheme, messages: [{ role: 'system', content: sys }, ...trimHistory(history, 5000)],
        aiRoleId: m.id, aiName: m.name
      });
      if (res.ok && res.content) {
        /* 删除角色会连带删除其参与的群聊；回包时再确认会话仍存在，避免重建 */
        if (VP.roleDelete && VP.roleDelete.isDeleting(m.id)) continue;
        if (!(await VP.db.get('chatSessions', session.id))) continue;
        /* 记忆标记同样要在群聊里解析并去掉，避免 [[MEMORY: …]] 出现在气泡里 */
        let gText = res.content;
        if (VP.store.consumeMemoryMarkers) {
          try {
            const mp = await VP.store.consumeMemoryMarkers(m.id, gText);
            if (mp && typeof mp.text === 'string' && mp.text) gText = mp.text;
          } catch (e) { /* 解析失败保留原文 */ }
        }
        /* Chat 引用 User 的消息：引用目标状态由消息模型动态解析 */
        const aiMsg = await addMessage(session, 'ai', gText, false, m.id,
          userReplyRef ? { replyTo: userReplyRef } : null);
        session.lastMessagePreview = `${m.name}：${gText.replace(/\s+/g, ' ').slice(0, 34)}`;
        await VP.db.put('chatSessions', session);
        await VP.store.recordMemoryEvent(m.id, 'group', `[群聊·${session.groupName}] 用户：${text.slice(0, 60)}｜我：${gText.slice(0, 120)}`);
        msgs.push(aiMsg); // 后发言的成员能看到先发言成员的回复
        results.push({ ok: true, roleId: m.id, msg: aiMsg });
      } else {
        results.push({
          ok: false, roleId: m.id, logId: res.logId,
          error: res.error || (res.log ? `${res.log.errCategory}（HTTP ${res.log.httpCode || 0}）` : '调用失败')
        });
      }
    }
    return { userMsg, results };
  }

  /* ============ 初遇开场白 ============ */
  async function checkOpening(roleId, session) {
    const role = await VP.store.getRole(roleId);
    if (!role || role.roleStatus === 'met') return false;
    if (!role.enableOpening || !role.openingScript) {
      await VP.store.updateRole(roleId, { roleStatus: 'met' });
      return false;
    }
    await addMessage(session, 'ai', role.openingScript, true);
    await VP.store.appendMemory(roleId, `[初遇] ${role.openingScript.slice(0, 200)}`);
    await VP.store.updateRole(roleId, { roleStatus: 'met' });
    return true;
  }

  /* ============ 发送消息 → 调用对话 API（两阶段，可拆分渲染） ============ */
  /* 阶段一 prepareUserMessage：只把用户消息落库，立即返回，UI 可马上把气泡上屏；
     阶段二 sendMessage      ：组装 Prompt → 调 Char → 把 Char 回复追加落库。
     调用方若已跑过阶段一，用 opts.userMsg / opts.session / opts.role 复用，
     绝不重复写入用户消息；不传时保持旧行为（一次调用跑完两阶段），
     lovechat.js 等旧入口与返回结构全部不变。
     opts（可选）：
       extraSystem  追加到系统提示词末尾的临时指令（如恋爱绑定邀请）
       meta         阶段一附加写到用户消息上的隐藏字段（如 loveBindInvite payload）
       replyTo      User 引用某条消息（ref 对象 / 消息对象），随阶段一落库
       cleanReply   对 Char 原始回复做清洗后再入库（如剥掉隐藏标记）
       userMsg      已落库的用户消息（阶段一产物）
       session      该用户消息所属会话
       role         角色对象（省一次读库） */
  async function prepareUserMessage(roleId, text, opts) {
    opts = opts || {};
    /* 删除已开始：连用户消息都不再写，避免产生孤立会话 */
    if (VP.roleDelete && VP.roleDelete.isDeleting(roleId)) {
      return { ok: false, aborted: true, error: '角色正在删除' };
    }
    const role = await VP.store.getRole(roleId);
    if (!role) throw new Error('角色不存在');
    const session = await getSession(roleId, opts.space || (VP.space ? VP.space.get() : 'main'));
    await checkOpening(roleId, session); // 兜底：未触发过初遇时先补齐

    /* User 引用某条消息：随用户消息一次落库，不额外发请求、不影响阶段一上屏时序 */
    const rawRef = opts.replyTo;
    const replyRef = (VP.msgModel && rawRef)
      ? (rawRef.id ? VP.msgModel.makeRef(rawRef) : VP.msgModel.normalizeRef(rawRef))
      : null;
    const userMsg = await addMessage(session, 'user', text, false, undefined,
      replyRef ? { replyTo: replyRef } : null);
    if (opts.meta) {
      Object.assign(userMsg, opts.meta);
      await VP.db.put('chatMessages', userMsg);
    }
    return { ok: true, userMsg, session, role };
  }

  /* 红包/转账标记解析：[[redpacket:金额|备注]] / [[transfer:金额|备注]]
     金额只取正数；备注可省略；剥离后文本不再包含标记。沙盒判定由调用处处理（不入正式钱包）。 */
  function parseMoneyAmountText(s) {
    if (!s) return 0;
    let t = String(s).trim().replace(/[¥￥\s]/g, '').replace(/,/g, '');
    const parts = t.split('.');
    if (parts.length > 2) t = parts[0] + '.' + parts.slice(1).join('');
    const n = Number(t);
    if (!isFinite(n) || n <= 0) return 0;
    return Math.round(n * 100) / 100;
  }
  function parseMoneyMarkers(text) {
    const items = [];
    if (typeof text !== 'string') return { text: '', items };
    const re = /\[\[(redpacket|transfer):([^\]\|]*)(?:\|([^\]]*))?\]\]/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const kind = m[1];
      const amount = parseMoneyAmountText(m[2]);
      const remark = String(m[3] || '').trim();
      if (amount > 0) items.push({ kind, amount, remark });
    }
    const out = text.replace(re, '').replace(/\n{3,}/g, '\n\n').trim();
    return { text: out, items };
  }

  /* 角色主动发图标记：单独一行「IMAGE: 场景描述」（允许行首缩进、中英文冒号）。
     取第一处作为生图场景，所有同类行一并从正文剥离，避免标记原样上屏。 */
  function parseImageMarker(text) {
    if (typeof text !== 'string') return { text: '', scene: '' };
    let scene = '';
    const out = [];
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*IMAGE\s*[:：]\s*(.*)$/i);
      if (m) {
        if (!scene) scene = String(m[1] || '').trim();
        continue;
      }
      out.push(line);
    }
    return { text: out.join('\n').replace(/\n{3,}/g, '\n\n').trim(), scene };
  }

  /* 线上剧情转入线下邂逅申请：AI 在剧情合适时单独输出一行
     「[[offlineApply:申请描述|场景词]]」（兼容「OFFLINE_APPLY: 申请描述 | 场景词」写法）。
     解析后标记从正文剥离，applyText / sceneHint 交给 chat 页渲染申请卡片。 */
  const OFFLINE_APPLY_PROMPT = [
    '【线下邂逅申请】当你们线上聊天的剧情自然发展到适合线下见面时（例如约饭、散步、去图书馆、对方已经在楼下等你），',
    '你可以主动邀请对方进入线下邂逅。需要时，在正文之外单独一行输出：',
    '[[offlineApply:一句贴合此刻剧情的申请描述|场景词]]',
    '申请描述用自然口语，例如「对方想和你见面」「对方想约你一起去吃饭」「对方已经在楼下等你了」；',
    '场景词用一个词概括（吃饭 / 散步 / 图书馆 / 见面 等）。',
    '只有剧情合适才输出这一行，不要每轮都提；用户拒绝后不要立刻重复申请；不需要时不要输出。'
  ].join('\n');

  function parseOfflineApplyMarker(text) {
    if (typeof text !== 'string') return { text: '', applyText: '', sceneHint: '' };
    let applyText = '', sceneHint = '';
    const take = (desc, scene) => {
      if (!applyText) applyText = String(desc || '').trim();
      if (!sceneHint) sceneHint = String(scene || '').trim();
    };
    /* 方括号标记：可能出现多行，取第一处有效内容，全部从正文剥离 */
    let rest = text.replace(/\[\[offlineApply\s*[:：]\s*([^\]\|]*)(?:\|([^\]]*))?\]\]/gi,
      (all, desc, scene) => { take(desc, scene); return ''; });
    const out = [];
    for (const line of rest.split('\n')) {
      const m = line.match(/^\s*OFFLINE_APPLY\s*[:：]\s*(.*)$/i);
      if (m) {
        const body = String(m[1] || '');
        const idx = body.indexOf('|');
        if (idx >= 0) take(body.slice(0, idx), body.slice(idx + 1));
        else take(body, '');
        continue;
      }
      out.push(line);
    }
    return {
      text: out.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
      applyText: applyText.slice(0, 120),
      sceneHint: sceneHint.slice(0, 20)
    };
  }

  async function sendMessage(roleId, text, opts) {
    opts = opts || {};
    const replySpace = opts.space || (opts.session && VP.space ? VP.space.ofRow(opts.session) : (VP.space ? VP.space.get() : 'main'));
    const prep = opts.userMsg
      ? {
          ok: true, userMsg: opts.userMsg,
          session: opts.session || await getSession(roleId, replySpace),
          role: opts.role || await VP.store.getRole(roleId)
        }
      : await prepareUserMessage(roleId, text, Object.assign({ space: replySpace }, opts));
    if (!prep.ok) return prep;
    const { userMsg, session, role } = prep;
    if (!role) throw new Error('角色不存在');

    const scheme = await VP.store.resolveScheme(roleId, 'chat');
    if (!scheme) {
      return { ok: false, userMsg, error: '未找到可用的对话 API 方案：请在「API 配置」中创建并启用方案，或设置全局默认' };
    }
    /* 生图方案：有方案才在提示词里开放 IMAGE: 行；后面生成图片复用这一份，避免重复查库 */
    const chatImgScheme = await VP.store.resolveScheme(roleId, 'image');
    /* 单会话「AI自动生图」开关：缺省开启；关闭时既不提示 AI 发图，也不解析 IMAGE 标记 */
    const chatAutoImage = VP.chatSetting(roleId).autoImage !== false;
    /* 排查用：确认开关读取的是与详情页同一个 chat_setting_{roleId} */
    console.info('[生图] 读取 autoImage', {
      chatId: roleId,
      storageKey: 'chat_setting_' + roleId,
      autoImage: chatAutoImage,
      raw: VP.chatSetting(roleId).autoImage
    });
    const settings = await VP.store.getSettings();
    /* 世界书触发词按「最近几条对话 + 用户这句话」判定：
       文本统一走消息模型（已撤回的只出现占位，不会把墓碑正文喂给触发词）。 */
    const history = await getMessages(session.id);
    const histEntries = readHistory(history, { skipOpening: true });
    const scanText = histEntries.slice(-6).map(e => e.content).join('\n') + '\n' + String(text || '');
    const wb = role.worldTreeEnabled === false ? null : await VP.store.effectiveEntryGroups(roleId, scanText);
    let systemPrompt = await buildSystemPrompt(roleId, Object.assign({ settings, space: replySpace, toneHint: opts.toneHint }, wb ? { wbGroups: wb.groups, wbBooks: wb.books } : {}));
    if (opts.extraSystem) systemPrompt += '\n\n' + opts.extraSystem;
    /* 查手机：TA 察觉手机被动过 → 不单独发一次请求，交给这一轮回复自然带出来（0 额外调用）。
       结构化流程（meta / cleanReply）不注入，避免污染固定输出。 */
    if (!opts.meta && !opts.cleanReply && VP.peek && VP.peek.takeReactionHint) {
      try {
        const peekHint = await VP.peek.takeReactionHint(roleId);
        if (peekHint) systemPrompt += '\n\n' + peekHint;
      } catch (e) { /* 提示注入失败不影响本轮回复 */ }
    }
    /* 聊天内 AI 主动发图：只在角色有生图方案、且不是结构化流程时开放 IMAGE: 指令 */
    if (chatImgScheme && chatAutoImage && !opts.extraSystem && !opts.cleanReply && !opts.meta) {
      systemPrompt += '\n\n' + '【发照片】如果此刻适合发一张照片，你可以单独一行输出「IMAGE: 画面描述」（15~40字，只描述画面，不要写人名）。系统会据此生成照片并作为图片消息发出；不需要发图时不要输出这一行。';
    }
    /* 线上剧情转入线下邂逅：只在单聊普通回复开放申请标记；
       结构化流程（恋恋邀请、清回复等）不注入，避免污染固定输出。 */
    if (!opts.extraSystem && !opts.cleanReply && !opts.meta) {
      systemPrompt += '\n\n' + OFFLINE_APPLY_PROMPT;
    }

    /* ===== Char 回复长度设置（按角色；结构化流程豁免） =====
       恋爱绑定邀请 / 解绑请求等带 extraSystem · meta · cleanReply 的结构化输出，
       一律不做字数句数限制与截断（定稿豁免项 1/2）。 */
    const rc = (VP.replyCfg && !opts.extraSystem && !opts.cleanReply && !opts.meta)
      ? await VP.replyCfg.effective(roleId)
      : null;
    const limitOn = !!(rc && rc.enabled && VP.replyCfg.hasAnyLimit(rc));
    if (limitOn) systemPrompt += '\n\n' + VP.replyCfg.constraintPrompt(rc);

    let msgs = [
      { role: 'system', content: systemPrompt },
      ...trimHistory(histEntries, historyBudget(systemPrompt, settings))
    ];
    /* 「插入聊天记录」的条目按深度插进对话历史（不改落库内容，只影响本次请求） */
    msgs = insertChatLogEntries(msgs, wb && wb.groups ? wb.groups.chatLog : null);

    /* ===== 模式 1：流式优先（实时计数 → 达到上限主动停流 → 半句补句号） ===== */
    let res = null;
    let limitInfo = null;
    let streamUsed = false;
    if (limitOn && VP.ai.callChatStream) {
      const guard = VP.replyCfg.makeStreamGuard(rc);
      const sres = await VP.ai.callChatStream({
        scheme, messages: msgs, aiRoleId: roleId, aiName: role.name,
        timeoutMs: opts.timeoutMs,
        onDelta: (acc, delta) => guard.push(delta),
        shouldStop: (acc) => guard.check()
      });
      if (sres.ok) {
        streamUsed = true;
        const fin = VP.replyCfg.finishStreamText(sres.content, rc);
        limitInfo = fin;
        res = sres;
      } else if (sres.degrade) {
        /* 模型/中转不支持流式：降级走非流式（Prompt 约束已注入，再走硬截断兜底） */
        res = null;
      } else {
        /* 网络类错误：按流式失败直接上报，不再重复请求 */
        res = sres;
      }
    }

    /* ===== 模式 2：非流式（一次性返回 → 整句硬截断 → 截断超 40% 自动重生成一次） ===== */
    const postProcess = async (callRes) => {
      const rawText = callRes.content || '';
      const r1 = VP.replyCfg.enforceLimits(rawText, rc);
      if (r1.ratio > 0.4) {
        const res2 = await VP.ai.callChat({
          scheme, messages: msgs, aiRoleId: roleId, aiName: role.name,
          timeoutMs: opts.timeoutMs
        });
        if (res2.ok && res2.content) {
          const r2 = VP.replyCfg.enforceLimits(res2.content, rc);
          if (r2.text) return { res: res2, info: r2 };
        }
      }
      return { res: callRes, info: r1 };
    };

    let finalInfo = null;
    if (!res) {
      res = await VP.ai.callChat({
        scheme, messages: msgs, aiRoleId: roleId, aiName: role.name,
        timeoutMs: opts.timeoutMs
      });
      if (res.ok && limitOn) {
        const out = await postProcess(res);
        res = out.res;
        finalInfo = out.info;
      }
    } else if (streamUsed && limitOn && res.degrade) {
      /* 流式请求拿到了整体 JSON（中转聚合返回）：同样按非流式做后处理 */
      finalInfo = VP.replyCfg.enforceLimits(res.content, rc);
    }

    let aiMsg = null;
    const aiMsgs = [];
    const raw = res.content || '';
    const userReplyRef = replyRefOf(userMsg);   // Chat 引用 User 的消息
    /* 请求期间角色被删除（已被中断）：丢弃本轮回复，绝不写进已删除的会话 */
    if (res.aborted || (VP.roleDelete && VP.roleDelete.isDeleting(roleId))) {
      return { ...res, ok: false, aborted: true, raw, userMsg, aiMsg: null, aiMsgs, scheme, fallbackNotice: scheme.fallbackNotice };
    }
    if (res.ok && raw) {
      /* 三段式记忆标记：先解析并按分区写入 charMemory，再从展示正文里去掉；
         结构化流程（带 extraSystem / cleanReply / meta）不做解析，交给各自链路。 */
      let base = raw;
      if (!opts.cleanReply && !opts.meta && VP.store.consumeMemoryMarkers) {
        try {
          const mp = await VP.store.consumeMemoryMarkers(roleId, raw);
          if (mp && typeof mp.text === 'string') base = mp.text;
        } catch (e) { base = raw; }
      }
      /* 情绪标记 [[心: 内心文本 | 上升/下降/不变]]：解析后从展示正文剥离，innerText 单独落日志，
         不进气泡、不进历史。解析失败/无标记 → emojiPatch 为 null，正文原样。 */
      let emoPatch = null;
      if (!opts.cleanReply && !opts.meta && VP.emotion && VP.emotion.parseMarker) {
        try {
          const pm = VP.emotion.parseMarker(base);
          if (pm) { base = pm.text; emoPatch = pm; }
        } catch (e) { /* 解析异常保留正文 */ }
      }
      /* 表情包标记 [[sticker:id]]：解析后从正文剥离，收集可发送的 blob（含角色偷取复制），找不到直接丢弃 */
      let stickerBlobs = [];
      if (!opts.cleanReply && !opts.meta && VP.stickers) {
        try {
          const sp = await VP.stickers.parseStickerText(roleId, base);
          base = sp.text;
          stickerBlobs = sp.blobs || [];
        } catch (e) { /* 解析失败保留正文 */ }
      }
      /* 红包/转账标记 [[redpacket:金额|备注]] / [[transfer:金额|备注]]：剥离后生成钱款卡片消息；
         结构化流程（带 extraSystem/cleanReply/meta）不做解析；沙盒角色不生成卡片（不入正式钱包）。 */
      let moneyItems = [];
      if (!opts.cleanReply && !opts.meta) {
        const mp = parseMoneyMarkers(base);
        base = mp.text;
        moneyItems = mp.items;
      }
      /* [[offlineApply:申请描述|场景词]]：剧情合适时转入线下邂逅；标记从正文剥离，
         生成独立申请卡片消息，由 chat 页处理同意 / 拒绝。结构化流程不解析。 */
      let offlineApply = null;
      if (!opts.cleanReply && !opts.meta) {
        const op = parseOfflineApplyMarker(base);
        base = op.text;
        if (op.applyText) offlineApply = op;
      }
      /* IMAGE: 场景描述（角色主动发照片）：只有「开关开启 + 配置了生图方案」才剥离标记并生图；
         其余情况（开关关闭 / 没有生图方案）保留原文，避免场景描述凭空消失 */
      let imgScene = '';
      if (chatAutoImage && chatImgScheme && !opts.cleanReply && !opts.meta) {
        const ip = parseImageMarker(base);
        base = ip.text;
        imgScene = ip.scene;
      }
      /* 排查用：本轮 autoImage 决策（当前会话开关、是否注入 IMAGE 提示词、是否跳过解析） */
      if (!opts.meta && !opts.cleanReply) {
        console.info('[生图] autoImage 决策', {
          chatId: roleId,
          autoImage: chatAutoImage,
          hasImageScheme: !!chatImgScheme,
          imagePromptInjected: !!(chatImgScheme && chatAutoImage && !opts.extraSystem),
          parseSkipped: !(chatAutoImage && chatImgScheme),
          imageScene: imgScene
        });
      }
      let shown = base;
      let parts = [base];
      if (limitOn) {
        const info = finalInfo || limitInfo;
        shown = info ? info.text : VP.replyCfg.enforceLimits(base, rc).text;
        parts = VP.replyCfg.splitBubbles(shown, rc); // splitBubble 开 → 一句一条气泡
      } else if (opts.cleanReply) {
        try { shown = opts.cleanReply(raw) || raw; } catch (e) { shown = raw; }
        parts = [shown];
      }
      parts = parts.filter(p => String(p || '').trim().length > 0);   // 清洗后可能为空（如回复只剩表情包标记），不落空文本气泡
      for (let i = 0; i < parts.length; i++) {
        const m = await addMessage(session, 'ai', parts[i], false, undefined,
          userReplyRef ? { replyTo: userReplyRef } : null);
        if (i === 0) aiMsg = m;
        aiMsgs.push(m);
      }
      /* 角色偷取的表情包：每条作为一张 AI 图片消息单独上屏（图片不进 Prompt、不触发回复）；
         与文本气泡同一条链路，chat 页会按 aiMsgs 顺序逐条渲染 */
      for (const blob of stickerBlobs) {
        try {
          const imgMsg = await addMessage(session, 'ai', '[表情包]', false, undefined,
            { kind: 'image', image: blob });
          aiMsgs.push(imgMsg);
        } catch (e) { /* 单条失败不影响文本气泡 */ }
      }
      /* 纯表情包回复（无文本气泡）时，让首张图片成为 aiMsg，使聊天页正常上屏 */
      if (!aiMsg && aiMsgs.length) aiMsg = aiMsgs[0];
      /* 角色发的红包/转账：生成钱款卡片消息（status=unreceived），用户领取时由 chat.js 入账 chatWallet。
         沙盒角色跳过，不入正式钱包。 */
      for (const it of moneyItems) {
        try {
          if (role && role.sandbox) continue;
          const mMsg = await addMessage(session, 'ai', it.remark || (it.kind === 'redpack' ? '红包' : '转账'), false, undefined,
            { kind: it.kind, amount: it.amount, remark: it.remark, status: 'unreceived' });
          aiMsgs.push(mMsg);
        } catch (e) { /* 单条失败不影响文本气泡 */ }
      }
      /* 线上转线下邂逅申请卡片：content 只存文本占位（供会话预览 / 历史读取），
         申请描述与场景放进 applyText / sceneHint，状态默认 pending。 */
      if (offlineApply) {
        try {
          const aMsg = await addMessage(session, 'ai', '[线下邂逅申请] ' + offlineApply.applyText, false, undefined,
            {
              kind: 'offlineApply',
              applyText: offlineApply.applyText,
              sceneHint: offlineApply.sceneHint,
              status: 'pending'
            });
          aiMsgs.push(aMsg);
          if (!aiMsg) aiMsg = aMsg;
        } catch (e) { /* 单条失败不影响文本气泡 */ }
      }
      /* 角色主动发照片：chatId 固定为当前会话（单聊即角色 id），
         外貌拼接与参考图读取全部由 callImage 在 withRef 分支完成 */
      if (imgScene && chatImgScheme) {
        try {
          const imgRes = await VP.ai.callImage({
            scheme: chatImgScheme, prompt: imgScene,
            aiRoleId: roleId, chatId: roleId, aiName: role && role.name, withRef: true
          });
          const refCfg = VP.chatSetting(roleId);
          console.info('[生图] 聊天 IMAGE 标记', {
            chatId: roleId,
            marker: imgScene,
            prompt: imgRes.prompt || '',
            refEnabled: refCfg.refEnabled === true,
            hasRefImage: !!String(refCfg.refImage || ''),
            refUsed: !!imgRes.refUsed,
            ok: !!imgRes.ok,
            error: imgRes.ok ? '' : String((imgRes.log && imgRes.log.errCategory) || '')
          });
          if (imgRes.ok && imgRes.imageBase64) {
            /* 统一媒体管线：压缩 + 去重存 mediaAssets，业务表只留 media:<id> 短引用 */
            const savedImg = VP.media ? await VP.media.save(imgRes.imageBase64) : imgRes.imageBase64;
            const imgMsg = await addMessage(session, 'ai', '[图片]', false, undefined,
              { kind: 'image', image: savedImg, sceneText: imgScene });
            aiMsgs.push(imgMsg);
            if (!aiMsg) aiMsg = imgMsg;
            /* 相册归档：线上聊天生图（sceneType:'online'），失败不影响聊天与上屏 */
            try { await VP.store.addAlbumImage(roleId, savedImg, imgScene, 'chat', 'online'); }
            catch (e) { /* 归档失败忽略 */ }
          } else {
            /* 生图失败：IMAGE 标记已从正文剥离，这里把原文回写成一条文本消息，
               避免用户完全看不到角色原本写的场景描述 */
            console.warn('[生图] 生成失败，回写 IMAGE 原文', {
              chatId: roleId, scene: imgScene,
              err: String((imgRes.log && imgRes.log.errCategory) || imgRes.error || '')
            });
            const fb = await addMessage(session, 'ai', `IMAGE: ${imgScene}`, false, undefined, { imageFailed: true });
            aiMsgs.push(fb);
            if (!aiMsg) aiMsg = fb;
          }
          if (imgRes.refError) VP.toast(imgRes.refError, true);
        } catch (e) { /* 生图失败不影响文本气泡 */ }
      }
      /* 本轮回复最多写入一条情绪日志（方向/内心文本已在上文解析），失败不影响气泡 */
      if (emoPatch && VP.emotion && VP.emotion.appendLog) {
        try { await VP.emotion.appendLog(roleId, emoPatch); } catch (e) { /* 忽略 */ }
      }
      /* 跨模块记忆：本轮交互摘要追加到该 Chat 自己的长期记忆（不碰 chatMessages 等业务表） */
      try {
        const said = parts.join(' ').replace(/\s+/g, ' ').slice(0, 80);
        await VP.store.recordMemoryEvent(roleId, 'chat',
          `用户：${String(text || '').replace(/\s+/g, ' ').slice(0, 50)}｜我：${said}`);
      } catch (e) { /* 记忆写入失败不影响气泡 */ }
      /* 本地线索采集：纯比对两号近期消息与记忆，零额外 API 调用 */
      try { if (VP.altSpace && VP.altSpace.afterInteraction) VP.altSpace.afterInteraction(roleId); } catch (e) { /* 忽略 */ }
      /* 每轮对话落库后检查总结触发轮数：达到就异步生成一条（追加不覆盖），
         失败静默、不阻塞气泡、不打断聊天 */
      /* 阈值自动总结在 addMessage 内按条计数，这里不再重复触发 */
    }
    return { ...res, raw, userMsg, aiMsg, aiMsgs, limitApplied: !!limitOn, streamUsed, scheme, fallbackNotice: scheme.fallbackNotice };
  }

  /* ============ 让 Char 先说（用户不发消息，角色主动开口） ============ */
  /* 与 sendMessage 的差别只有三点：
     1. 完全不写用户消息，也不读输入框（调用方负责不传内容）；
     2. Prompt 末尾追加一段「主动开口」指令：会话为空 → 开场问候，已有对话 → 顺着话题搭话或抛新话题；
     3. 不带 replyTo（没有触发它的用户消息）。
     生成结果按普通 Char 消息落库，所以渲染、长按菜单、引用、撤回、历史读取、会话预览
     与原有 Char 消息完全一致，不需要任何额外分支。 */
  const SPEAK_OPENING = '对方刚刚点开这个对话，还没有说话。请你主动发出第一条消息：' +
    '像真人在聊天框里先开口那样，自然地打招呼，或者就此刻的心情、日常说一句想说的话，' +
    '可以顺带抛一个轻巧的小话题。';
  const SPEAK_ACTIVE = '现在轮到你先开口：对方还没说话，请你主动发一条消息，' +
    '顺着你们上面最近的对话自然接话、把话题往前推一点，或者抛一个你自己会关心的新话题。' +
    '不要复述对方说过的话，也不要假装对方问了你什么。';
  const SPEAK_RULES = '这是你主动发出的消息，不是在回答问题。' +
    '只输出你要说的那句话本身：不要旁白、动作描写、括号说明、说话人前缀或引号，也不要解释你在做什么。';

  async function letAiSpeak(roleId, opts) {
    opts = opts || {};
    if (VP.roleDelete && VP.roleDelete.isDeleting(roleId)) {
      return { ok: false, aborted: true, error: '角色正在删除' };
    }
    const role = await VP.store.getRole(roleId);
    if (!role) throw new Error('角色不存在');
    const speakSpace = opts.space || (VP.space ? VP.space.get() : 'main');
    const session = await getSession(roleId, speakSpace);

    const scheme = await VP.store.resolveScheme(roleId, 'chat');
    if (!scheme) {
      return {
        ok: false,
        error: '未找到可用的对话 API 方案：请在「API 配置」中创建并启用方案，或设置全局默认',
        fallbackNotice: scheme && scheme.fallbackNotice
      };
    }
    const settings = await VP.store.getSettings();
    const history = await getMessages(session.id);
    /* 会话是否为空：没有任何「有正文且未撤回」的消息（只剩撤回墓碑也按空会话处理） */
    const hasTalk = history.some(m =>
      !(VP.msgModel && VP.msgModel.isDeleted && VP.msgModel.isDeleted(m)) &&
      String((m && m.content) || '').trim().length > 0);

    let systemPrompt = await buildSystemPrompt(roleId, { settings, space: speakSpace });
    /* 这是普通 Char 消息，回复长度设置与正常回复同规则（结构化输出才豁免） */
    const rc = (VP.replyCfg && VP.replyCfg.effective) ? await VP.replyCfg.effective(roleId) : null;
    const limitOn = !!(rc && rc.enabled && VP.replyCfg.hasAnyLimit(rc));
    if (limitOn) systemPrompt += '\n\n' + VP.replyCfg.constraintPrompt(rc);
    systemPrompt += '\n\n' + (hasTalk ? SPEAK_ACTIVE : SPEAK_OPENING) + '\n' + SPEAK_RULES;

    const msgs = [
      { role: 'system', content: systemPrompt },
      ...trimHistory(readHistory(history, { skipOpening: true }),
        historyBudget(systemPrompt, settings))
    ];

    const res = await VP.ai.callChat({
      scheme, messages: msgs, aiRoleId: roleId, aiName: role.name,
      timeoutMs: opts.timeoutMs || 30000,
      silentFail: true          // 失败只由聊天页给一句轻提示，不弹全局失败弹窗
    });
    /* 请求期间角色被删除 / 离开页面被中断：丢弃，绝不写进已删除的会话 */
    if (res.aborted || (VP.roleDelete && VP.roleDelete.isDeleting(roleId))) {
      return { ok: false, aborted: true, raw: res.content || '', scheme, fallbackNotice: scheme.fallbackNotice };
    }
    if (!res.ok || !String(res.content || '').trim()) {
      const err = (res.log && res.log.errorMsg)
        ? String(res.log.errorMsg).slice(0, 80)
        : 'Char 没有返回内容';
      return { ok: false, error: err, logId: res.logId, log: res.log, scheme, fallbackNotice: scheme.fallbackNotice };
    }

    let shown = String(res.content).trim();
    /* 记忆标记：按分区落库后从正文里去掉 */
    if (VP.store.consumeMemoryMarkers) {
      try {
        const mp = await VP.store.consumeMemoryMarkers(roleId, shown);
        if (mp && typeof mp.text === 'string') shown = mp.text || shown;
      } catch (e) { /* 解析失败：保留原文，不影响这条消息 */ }
    }
    /* 情绪标记：解析后从正文剥离，innerText 落日志，不进气泡 */
    let emoPatch2 = null;
    if (VP.emotion && VP.emotion.parseMarker) {
      try {
        const pm = VP.emotion.parseMarker(shown);
        if (pm) { shown = pm.text; emoPatch2 = pm; }
      } catch (e) { /* 忽略 */ }
    }
    /* 表情包标记：解析后剥离，收集图片 blob（含角色偷取复制），找不到直接丢弃 */
    let stickerBlobs2 = [];
    if (VP.stickers) {
      try {
        const sp = await VP.stickers.parseStickerText(roleId, shown);
        shown = sp.text;
        stickerBlobs2 = sp.blobs || [];
      } catch (e) { /* 忽略 */ }
    }
    /* 红包/转账标记：剥离后生成钱款卡片（沙盒角色不生成，不入正式钱包） */
    let moneyItems2 = [];
    {
      const mp = parseMoneyMarkers(shown);
      shown = mp.text;
      moneyItems2 = mp.items;
    }
    let parts = [shown];
    if (limitOn) {
      shown = VP.replyCfg.enforceLimits(shown, rc).text;
      parts = VP.replyCfg.splitBubbles(shown, rc);
    }
    parts = parts.filter(p => String(p || '').trim());
    if (!parts.length) {
      return { ok: false, error: 'Char 没有返回可用的内容', logId: res.logId, log: res.log, scheme, fallbackNotice: scheme.fallbackNotice };
    }

    const aiMsgs = [];
    for (let i = 0; i < parts.length; i++) {
      aiMsgs.push(await addMessage(session, 'ai', parts[i], false));
    }
    /* 角色偷取的表情包：作为 AI 图片消息单独上屏 */
    for (const blob of stickerBlobs2) {
      try {
        aiMsgs.push(await addMessage(session, 'ai', '[表情包]', false, undefined, { kind: 'image', image: blob }));
      } catch (e) { /* 忽略 */ }
    }
    /* 角色发的红包/转账：生成钱款卡片消息（status=unreceived），用户领取时由 chat.js 入账 chatWallet。
       沙盒角色跳过，不入正式钱包。 */
    for (const it of moneyItems2) {
      try {
        if (role && role.sandbox) continue;
        aiMsgs.push(await addMessage(session, 'ai', it.remark || (it.kind === 'redpack' ? '红包' : '转账'), false, undefined,
          { kind: it.kind, amount: it.amount, remark: it.remark, status: 'unreceived' }));
      } catch (e) { /* 忽略 */ }
    }
    /* 主动开口也最多写入一条情绪日志 */
    if (emoPatch2 && VP.emotion && VP.emotion.appendLog) {
      try { await VP.emotion.appendLog(roleId, emoPatch2); } catch (e) { /* 忽略 */ }
    }
    /* 角色已经主动开口了：把初遇标记为已触发，避免用户下次发消息时再补一条预设开场白 */
    if (role.enableOpening && role.openingScript && role.roleStatus !== 'met') {
      try { await VP.store.updateRole(roleId, { roleStatus: 'met' }); } catch (e) { /* 不影响本轮消息 */ }
    }
    /* 主动开口也算一条消息：计数已在 addMessage 内完成，这里不再重复触发总结 */
    /* 跨模块记忆：主动开口也记一条交互摘要 */
    try {
      await VP.store.recordMemoryEvent(roleId, 'chat',
        `我主动开口：${parts.join(' ').replace(/\s+/g, ' ').slice(0, 80)}`);
    } catch (e) { /* 忽略 */ }
    return {
      ok: true, aiMsg: aiMsgs[0], aiMsgs, raw: res.content,
      scheme, fallbackNotice: scheme.fallbackNotice
    };
  }

  /* ============ 朋友圈动态生成 ============ */
  async function listMoments() {
    return (await VP.db.getAll('moments'))
      .filter(m => m.publishStatus === 'published')
      .sort((a, b) => (b.publishedAt || b.createdAt) - (a.publishedAt || a.createdAt));
  }

  /* 朋友圈个性签名：AI 自动生成并缓存到角色字段，用户没有编辑入口。
     只用于单 Chat 筛选模式顶部展示；不写记忆、不改聊天 / 论坛 / 恋恋任何业务。
     并发去重，失败只走本地兜底文案，绝不阻塞页面首屏。 */
  const sigPending = new Map();
  async function ensureMomentSignature(roleId) {
    const role = await VP.store.getRole(roleId);
    if (!role) return '';
    const cached = String(role.momentSignature || '').trim();
    if (cached) return cached;
    if (sigPending.has(roleId)) return sigPending.get(roleId);
    const task = (async () => {
      let text = '';
      try {
        const scheme = await VP.store.resolveScheme(roleId, 'chat');
        if (scheme) {
          const nm = VP.store.realName(role) || role.name || '这个角色';
          const res = await VP.ai.callChat({
            scheme, aiRoleId: roleId, aiName: nm, timeoutMs: 12000, silentFail: true,
            messages: [
              { role: 'system', content: '你是朋友圈签名生成器。只输出一句不超过 20 个汉字的个性签名，要有这个人的气质。不要引号、不要解释、不要换行、不要旁白。' },
              { role: 'user', content: `角色名：${nm}\n人设：${String(role.persona || '').slice(0, 300)}\n请直接输出一句个性签名：` }
            ]
          });
          if (res && res.ok && res.content) {
            text = String(res.content).trim().split('\n')[0].replace(/^["'“”「]+|["'“”」]+$/g, '').trim().slice(0, 30);
          }
        }
      } catch (e) { text = ''; }
      const generated = !!text;
      if (!text) text = `${VP.store.realName(role) || role.name || '这个角色'} · 来过，留下了痕迹`;
      /* 兜底文案不写库：等用户配好 API 后仍可生成真实签名 */
      if (generated) {
        try { await VP.store.updateRole(roleId, { momentSignature: text }); } catch (e) { /* 缓存失败不影响展示 */ }
      }
      return text;
    })().finally(() => sigPending.delete(roleId));
    sigPending.set(roleId, task);
    return task;
  }

  async function generateMoment(roleId, triggerType) {
    const role = await VP.store.getRole(roleId);
    if (!role) throw new Error('角色不存在');
    const chatScheme = await VP.store.resolveScheme(roleId, 'chat');
    if (!chatScheme) throw new Error(`「${role.name}」没有可用的对话 API，无法生成朋友圈动态`);

    // 让 Char 产出文案与配图场景描述
    const friends = (await VP.store.listRelations()).filter(r => r.relationStatus === 'active' &&
      (r.aiRoleAId === roleId || r.aiRoleBId === roleId));
    const roles = await VP.store.listRoles();
    const friendNames = friends.map(r => {
      const other = roles.find(x => x.id === (r.aiRoleAId === roleId ? r.aiRoleBId : r.aiRoleAId));
      return other ? other.name : '';
    }).filter(Boolean);

    /* 跨模块记忆：朋友圈发布同样拉取该 Chat 的汇总记忆（不读其他角色） */
    let memText = '';
    try {
      memText = await VP.store.buildCrossModuleMemory(roleId, {
        limit: 1200, love: false, fragments: false
      });
    } catch (e) { memText = ''; }
    const prompt = [
      `你正在扮演「${role.name}」，现在要发一条朋友圈动态。`,
      role.intro ? `你的简介：${role.intro}` : '',
      role.persona ? `你的人设：${role.persona.slice(0, 800)}` : '',
      memText ? `你的长期记忆（保持连贯）：\n${memText}` : '',
      VP.store.MEMORY_PROMPT,
      friendNames.length ? `你的好友（可自然提及也可不提）：${friendNames.join('、')}` : '',
      '',
      '输出要求（严格遵守，不要输出多余内容）：',
      '第一行：朋友圈文案（60字以内，符合角色口吻）',
      '第二行：IMAGE: 配图场景描述（15~40字，用于生成图片；若无生图能力则作为占位场景文字）'
    ].filter(Boolean).join('\n');

    const res = await VP.ai.callChat({
      scheme: chatScheme, messages: [{ role: 'user', content: prompt }],
      aiRoleId: roleId, aiName: role.name
    });
    if (!res.ok || !res.content) throw new Error(`文案生成失败：${(res.log && res.log.errCategory) || '未知错误'}`);

    const lines = res.content.trim().split('\n').filter(x => x.trim());
    let content = '', scene = '';
    const imgIdx = lines.findIndex(l => /^IMAGE\s*[:：]/i.test(l.trim()));
    if (imgIdx >= 0) {
      scene = lines[imgIdx].replace(/^IMAGE\s*[:：]\s*/i, '').trim();
      content = lines.slice(0, imgIdx).join('\n').trim();
    } else {
      content = lines.join('\n').trim();
    }
    if (!content) content = res.content.trim().slice(0, 80);

    // 生图（可用时）
    let imageBase64 = null;
    const imgScheme = await VP.store.resolveScheme(roleId, 'image');
    if (imgScheme && scene) {
      /* 场景描述作为追加指令传入；角色「外貌」由 callImage 统一拼在 prompt 最前面，
         避免这里重复拼接导致外貌出现两次 */
      const imgPrompt = scene;
      /* withRef：朋友圈配图属于角色形象类生图，允许携带该会话的参考图与权重 */
      const imgRes = await VP.ai.callImage({ scheme: imgScheme, prompt: imgPrompt, aiRoleId: roleId, aiName: role.name, withRef: true });
      if (imgRes.ok) imageBase64 = VP.media ? await VP.media.save(imgRes.imageBase64) : imgRes.imageBase64;
    }

    const moment = {
      id: VP.uuid(), aiRoleId: roleId, content, imageBase64,
      sceneText: scene || content.slice(0, 40),
      publishStatus: 'published', triggerType: triggerType || 'manual',
      createdAt: VP.now(), publishedAt: VP.now()
    };
    await VP.db.put('moments', moment);
    await VP.store.addAlbumImage(roleId, imageBase64, scene || content.slice(0, 40), imageBase64 ? 'moment' : 'placeholder');
    await VP.store.recordMemoryEvent(roleId, 'moment', `我发了一条朋友圈动态：${content.slice(0, 80)}`);
    try { if (VP.altSpace && VP.altSpace.afterInteraction) VP.altSpace.afterInteraction(roleId); } catch (e) { /* 忽略 */ }
    return moment;
  }

  /* ============ 全局定时自动发布 ============ */
  let timer = null;

  async function startGlobalTimer() {
    stopGlobalTimer();
    const settings = await VP.store.getSettings();
    if (!settings.momentGlobalTimerEnable) return;
    const intervalMs = Math.max(5, Number(settings.momentTimerInterval) || 60) * 60 * 1000;
    timer = setInterval(async () => {
      try {
        const roles = (await VP.store.listRoles()).filter(r => r.momentAutoPublish);
        if (!roles.length) return;
        // 按权重随机挑一位角色（避免同一角色刷屏）
        const pick = roles[Math.floor(Math.random() * roles.length)];
        await generateMoment(pick.id, 'globalTimer');
        if (VP.currentView === 'moments') VP.rerender();
      } catch (e) { console.warn('定时发布失败', e); }
    }, intervalMs);
  }
  function stopGlobalTimer() { if (timer) { clearInterval(timer); timer = null; } }

  /* ============ 自定义 CSS 皮肤应用（选择器前缀改写隔离 + 失败回退） ============ */
  const SKIN_STYLE_ID = 'vp-user-skin';

  function prefixCss(css, scopeClass) {
    const scope = scopeClass || '.vp-scope';
    // 把每条规则的选择器加作用域前缀，:root 映射到作用域，保证样式不外溢
    return String(css || '')
      .replace(/\/\*[\s\S]*?\*\//g, '')                                  // 去注释
      .replace(/(^|\})\s*([^{}@]+)\{/g, (m, brace, sel) => {
        const prefixed = sel.split(',').map(s => {
          const t = s.trim();
          if (!t) return t;
          if (/^(:root|html|body)$/i.test(t)) return scope;
          if (t.startsWith(scope)) return t;
          return scope + ' ' + t;
        }).join(', ');
        return brace + ' ' + prefixed + ' {';
      })
      .replace(/\s{2,}/g, ' ');
  }

  function validateCss(css) {
    const errors = [];
    const noComment = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
    const open = (noComment.match(/\{/g) || []).length;
    const close = (noComment.match(/\}/g) || []).length;
    if (open !== close) errors.push(`花括号不配对：{ 有 ${open} 个，} 有 ${close} 个`);
    // 逐行检查缺少分号（简单启发式）
    const lines = noComment.split('\n');
    lines.forEach((line, i) => {
      const t = line.trim();
      if (!t || t.startsWith('@') || t.endsWith('{') || t.endsWith('}') || t.endsWith(';') || t.endsWith(',') || t === '') return;
      if (/^[-\w]+\s*:\s*[^;{}]+$/.test(t)) errors.push(`第 ${i + 1} 行可能缺少结尾分号：${t.slice(0, 40)}`);
    });
    // 括号配对
    const po = (noComment.match(/\(/g) || []).length, pc = (noComment.match(/\)/g) || []).length;
    if (po !== pc) errors.push(`圆括号不配对：( 有 ${po} 个，) 有 ${pc} 个`);
    return errors;
  }

  function applySkinCss(css) {
    const old = document.getElementById(SKIN_STYLE_ID);
    const backup = old ? old.textContent : null;
    if (old) old.remove();
    const style = document.createElement('style');
    style.id = SKIN_STYLE_ID;
    style.textContent = prefixCss(css);
    document.head.appendChild(style);
    // 校验：插入后立即检查解析是否出错（无效规则会被浏览器丢弃，这里做规则数 sanity check）
    const ruleCount = Array.from(style.sheet ? style.sheet.cssRules : []).length;
    if (!css.trim()) return true;
    const expectedBlocks = (css.replace(/\/\*[\s\S]*?\*\//g, '').match(/\{/g) || []).length;
    if (ruleCount === 0 && expectedBlocks > 0) {
      style.remove();
      if (backup != null) {
        const s2 = document.createElement('style');
        s2.id = SKIN_STYLE_ID;
        s2.textContent = backup;
        document.head.appendChild(s2);
      }
      return false; // 加载失败，已回退上一份
    }
    return true;
  }

  function clearSkin() {
    const old = document.getElementById(SKIN_STYLE_ID);
    if (old) old.remove();
  }

  async function bootSkin() {
    const skin = await VP.store.getActiveSkin();
    if (skin && skin.cssCode) {
      if (!applySkinCss(skin.cssCode)) VP.toast('自定义皮肤加载失败，已回退默认界面', true);
    }
  }

  return {
    buildSystemPrompt, buildMemoryText, buildRelationText, buildLoveText,
    trimHistory, readHistory, insertChatLogEntries,
    behaviorRules, rulesTokens, withBehaviorRules, historyBudget, identityTokens,
    getSession, listSessions, getMessages, addMessage, checkOpening,
    prepareUserMessage, sendMessage, letAiSpeak,
    getGroupSession, createGroupSession, deleteGroupSession, sendGroupMessage,
    listMoments, generateMoment, ensureMomentSignature, startGlobalTimer, stopGlobalTimer,
    prefixCss, validateCss, applySkinCss, clearSkin, bootSkin
  };
})();

/* ===== 表情包子系统（VP.stickers）=====
   三层库：
   - userStickers（用户个人）：id/blob/name/createTime；仅用户主动发送，是角色偷取的来源池。
   - globalChatStickers（全局 Chat）：id/blob/name/source/createTime；所有角色共享调用。source: userAdd(用户添加)/stolen(角色偷取)。
   - singleChatStickers（单 Chat 独立）：id/chatId/blob/name/source/fromUserStickerId/createTime；仅 chatId 对应角色可用，按角色隔离。
   角色回复里写 [[sticker:id]]，查找顺序：
     ① 本角色 singleChatStickers（直接 id 或偷取自该 US id 的副本）→ 直接发
     ② 全局 globalChatStickers（直接 id 或全局偷取副本）→ 直接发
     ③ 两者都没有，去 userStickers 找；找到则静默复制一份进本角色 singleChatStickers（source=stolen），然后发
     ④ 全找不到 → 标记丢弃，无报错无提示
   偷取是复制不是移动：userStickers 原图始终保留；删原图不影响已偷副本。
   与情绪/记忆/身份模块互不影响，不改 chatMessages。 */
VP.stickers = (() => {
  const US = 'userStickers';
  const GCS = 'globalChatStickers';
  const SCS = 'singleChatStickers';
  const STICKER_RE = /\[\[sticker:([^\]]+)\]\]/g;

  /* ---- 用户个人表情包 ---- */
  async function listUserStickers() {
    const rows = await VP.db.getAll(US);
    return (rows || []).sort((a, b) => (a.createTime || 0) - (b.createTime || 0));
  }
  async function addUserSticker(blob, name) {
    const obj = { id: VP.uuid(), blob: String(blob || ''), name: String(name || '').trim() || '未命名表情', createTime: VP.now() };
    await VP.db.put(US, obj);
    return obj;
  }
  async function renameUserSticker(id, name) {
    const o = await VP.db.get(US, id);
    if (!o) return;
    o.name = String(name || '').trim() || o.name || '未命名表情';
    await VP.db.put(US, o);
  }
  async function deleteUserSticker(id) { await VP.db.del(US, id); /* 已偷到 Chat 库的副本保留 */ }

  /* ---- 全局 Chat 表情包（所有角色共享）---- */
  async function listGlobalStickers() {
    const rows = await VP.db.getAll(GCS);
    return (rows || []).sort((a, b) => (a.createTime || 0) - (b.createTime || 0));
  }
  async function addGlobalSticker(blob, name) {
    const obj = { id: VP.uuid(), blob: String(blob || ''), name: String(name || '').trim() || '未命名表情', source: 'userAdd', createTime: VP.now() };
    await VP.db.put(GCS, obj);
    return obj;
  }
  async function renameGlobalSticker(id, name) {
    const o = await VP.db.get(GCS, id);
    if (!o) return;
    o.name = String(name || '').trim() || o.name || '未命名表情';
    await VP.db.put(GCS, o);
  }
  async function deleteGlobalSticker(id) { await VP.db.del(GCS, id); }

  /* ---- 单 Chat 独立表情包（按 chatId 隔离）---- */
  async function listSingleStickers(chatId) {
    const rows = await VP.db.getAll(SCS);
    return (rows || []).filter(r => r && r.chatId === chatId).sort((a, b) => (a.createTime || 0) - (b.createTime || 0));
  }
  async function allSingleStickers() { return (await VP.db.getAll(SCS)) || []; }
  async function addSingleSticker(chatId, blob, name) {
    const obj = { id: VP.uuid(), chatId, blob: String(blob || ''), name: String(name || '').trim() || '未命名表情', source: 'userAdd', createTime: VP.now() };
    await VP.db.put(SCS, obj);
    return obj;
  }
  async function renameSingleSticker(id, name) {
    const o = await VP.db.get(SCS, id);
    if (!o) return;
    o.name = String(name || '').trim() || o.name || '未命名表情';
    await VP.db.put(SCS, o);
  }
  async function deleteSingleSticker(id) { await VP.db.del(SCS, id); }

  /* 解析某角色（chatId）对某表情的可用 blob，三层查找见顶部注释。
     chatId 为空（群聊等无单聊角色）→ 跳过 singleChatStickers 层，偷取落全局库。 */
  async function resolveSticker(chatId, stickerId) {
    if (chatId) {
      const sc = await VP.db.get(SCS, stickerId);
      if (sc && sc.chatId === chatId && sc.blob) return sc.blob;
      const allSc = await VP.db.getAll(SCS);
      const sc2 = (allSc || []).find(r => r && r.chatId === chatId && r.source === 'stolen' && r.fromUserStickerId === stickerId);
      if (sc2 && sc2.blob) return sc2.blob;
    }
    const gc = await VP.db.get(GCS, stickerId);
    if (gc && gc.blob) return gc.blob;
    const allGc = await VP.db.getAll(GCS);
    const gc2 = (allGc || []).find(r => r && r.source === 'stolen' && r.fromUserStickerId === stickerId);
    if (gc2 && gc2.blob) return gc2.blob;
    const us = await VP.db.get(US, stickerId);
    if (us && us.blob) {
      const store = chatId ? SCS : GCS;
      const copy = { id: VP.uuid(), blob: us.blob, name: us.name || '未命名表情', source: 'stolen', fromUserStickerId: stickerId, createTime: VP.now() };
      if (chatId) copy.chatId = chatId;
      await VP.db.put(store, copy);
      return us.blob;
    }
    return null;
  }
  /* 解析正文 [[sticker:id]]：逐个解析可用 blob，从正文剥离标记；找不到直接丢弃（无报错）。 */
  async function parseStickerText(chatId, text) {
    let out = String(text || '');
    const ids = [];
    let m;
    STICKER_RE.lastIndex = 0;
    while ((m = STICKER_RE.exec(out)) !== null) ids.push(m[1]);
    const blobs = [];
    const seen = {};
    for (const id of ids) {
      if (seen[id]) continue;
      seen[id] = 1;
      try {
        const blob = await resolveSticker(chatId, id);
        if (blob) blobs.push(blob);
      } catch (e) { /* 单条失败跳过 */ }
    }
    out = out.replace(STICKER_RE, '').replace(/\n{3,}/g, '\n\n').trim();
    return { text: out, blobs };
  }

  return {
    US, GCS, SCS, STICKER_RE,
    listUserStickers, addUserSticker, renameUserSticker, deleteUserSticker,
    listGlobalStickers, addGlobalSticker, renameGlobalSticker, deleteGlobalSticker,
    listSingleStickers, allSingleStickers, addSingleSticker, renameSingleSticker, deleteSingleSticker,
    resolveSticker, parseStickerText
  };
})();
