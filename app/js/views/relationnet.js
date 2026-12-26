/* ===== relationnet.js · 人物关系（关系图 / 人物档案 / 人物详情） =====
   结构（四层）：
     1. 主界面两个 Tab：关系图（默认）/ 人物档案
     2. 关系图：画布 + 底部三个操作（隐藏外部节点 / 重置布局 / 编辑模式）
     3. 人物档案：搜索框 + 人物卡片（联系人在上、外部节点在下）
     4. 人物详情：头部 / 背景档案 / 关系清单 / 返回关系图并高亮
   节点两类：
     contact  = 通讯联系人（aiRoles），大节点、可带头像、主题色边框
     external = 关系网外部节点（externalNodes），小节点、灰色虚线、视觉低一级
   连线元数据（类型 / 方向 / 颜色 / 权重）存在 aiFriendRelations 行上，由 store.relationMeta 统一读。
   人物档案存在 appSettings.relationProfile[nodeId]，读写走 store 的 relationProfile 接口。 */
(() => {

  const VW = 720;              // 画布虚拟宽度（固定）；高度随容器宽高比自适应，保证节点足够大
  const cKey = (id) => 'c:' + id;
  const eKey = (id) => 'e:' + id;
  const keyOf = (type, id) => (type === 'external' ? eKey(id) : cKey(id));
  const TYPE_TAG = { contact: '联系人', external: '外部节点' };
  const DIR_TEXT = { both: '双向', a2b: 'A → B', b2a: 'B → A' };
  const LAYOUT_KEY = 'vp.rn.layout.v1';   // 编辑模式下手动摆放的节点坐标
  const UNDO_KEY = 'vp.rn.detect.undo.v1'; // 最近一次识别导入的撤销凭据

  /* ================= 人设关系识别（分层规则 · 零配置可用） =================
     只从来源文本里抽「人物 + 关系」，产出候选供用户确认，绝不自动写库。
     六种句式：身份+人名 / 人名+关系 / 与X是关系+枚举 / 列表式 / 叫X / 跨句共指态度。
     优先匹配已有联系人 / 外部节点；抽不到的名字按 2~4 字人名规则新建外部节点。 */
  const REL_TYPES = ['好友', '家人', '同事', '师徒', '恋人', '邻居', '敌对', '其他'];
  const REL_LABELS = REL_TYPES.slice();
  const DETECT_RULE_VERSION = 2;
  const CACHE_KEY = 'vp.rn.detect.cache';
  const LEARN_KEY = 'vp.rn.detect.learn.v1';
  const CACHE_TTL = 7 * 24 * 3600 * 1000;

  /* 关系词 / 身份词统一词典；explicit='rel' 为显式关系，'id' 为身份称谓（也是关系线索） */
  const REL_LEX = [
    { label: '师徒', kind: 'rel', words: ['师徒', '拜师', '收为弟子', '门下'] },
    { label: '好友', kind: 'rel', words: ['青梅竹马', '好兄弟', '死党', '至交', '闺蜜', '发小', '好友', '朋友', '同桌', '室友', '同窗', '同学', '搭子', '挚友'] },
    { label: '家人', kind: 'rel', words: ['外祖母', '外祖父', '祖母', '祖父', '父女', '母子', '父子', '母女', '兄妹', '姐弟', '亲戚', '亲人', '家人', '她哥', '他哥', '她姐', '他姐', '她弟', '他弟', '她妹', '他妹'] },
    { label: '恋人', kind: 'rel', words: ['未婚夫', '未婚妻', '心上人', '恋人', '情侣', '男友', '女友', '丈夫', '妻子', '前任', '暗恋', '对象'] },
    { label: '同事', kind: 'rel', words: ['合伙人', '搭档', '同事', '上下级', '上司', '下属'] },
    { label: '邻居', kind: 'rel', words: ['邻居', '街坊'] },
    { label: '敌对', kind: 'rel', words: ['关系紧张', '针锋相对', '竞争对手', '竞争者', '态度很冷淡', '态度冷淡', '不喜欢', '不和', '讨厌', '针对', '仇人', '宿敌', '敌对', '冷淡'] },
    { label: '家人', kind: 'id', words: ['外祖母', '外祖父', '祖母', '祖父', '外婆', '奶奶', '爷爷', '母亲', '妈妈', '父亲', '爸爸', '哥哥', '姐姐', '弟弟', '妹妹', '舅舅', '姑姑', '叔叔', '阿姨', '表姐', '表哥', '堂姐', '堂弟', '独子', '独女'] },
    { label: '同事', kind: 'id', words: ['老板娘', '老板', '店长', '经理', '师父', '师傅', '徒弟', '弟子', '助理', '秘书', '师姐', '师兄', '师妹', '师弟'] }
  ];
  const LEX = [];
  REL_LEX.forEach(g => g.words.forEach(w => LEX.push({ word: w, label: g.label, kind: g.kind })));
  LEX.sort((a, b) => b.word.length - a.word.length);
  const ID_WORDS = LEX.filter(x => x.kind === 'id').map(x => x.word);
  const PREFIX_STRIP = ['大学同学', '隔壁咖啡店的', '许家二小姐', '旧书店的', '咖啡店的', '书店的',
    '家二小姐', '二小姐', '大小姐', '老板娘', '外祖母', '外祖父', '祖母', '祖父', '外婆', '奶奶', '爷爷',
    '母亲', '妈妈', '父亲', '爸爸', '店长', '老板', '经理', '师父', '师傅', '上司', '邻居', '同事',
    '同桌', '室友', '发小', '闺蜜', '她哥', '他哥', '她姐', '他姐', '她弟', '她妹', '唯一的亲人', '小姐', '先生']
    .sort((a, b) => b.length - a.length);
  const NAME_STOP = /^(她|他|我|你|谁|自己|唯一|所有|大家|别人|另外|还有|就是|这个|那个|一位|一个|两人|彼此|旧书店|咖啡店|多年|大学|职场|后来|某天|认识|除了|只有|甚至|处处|一直|从来|始终|总是|常常|往往|偶尔|忽然|突然|渐渐|慢慢|好像|似乎|仿佛|显然|居然|竟然|反而|其实|根本|完全|格外|非常|特别|相当|有点|有些|进而|于是|因此|所以|而且|并且)/;
  const BAD_NAME = /(关系|朋友|好友|师徒|家人|亲人|店长|老板|小姐|先生|同学|同事|邻居|恋爱|恋人|未婚|以外|之后|之前|时候|因为|所以|但是|而且|以及|唯一|他们|她们|自己|什么|打工|工作|早逝|冷淡|喜欢|认识|见过|相处|一起|常常|好像|一直|只有|除了|多年|大学|上级|下级|成了|态度|竞争|对手|职场)/;
  const NOISE_HEAD = /^(?:是|为|成了|成为|与|和|跟|同|的|了|就|只有|除了|唯一|一位|一个|多年|大学|职场上的|认识的人不多|她|他|我|你|我的|她的|他的|我们|他们|她们|一直|好像|后来|某天|在|从|向|对|把|被|给|及|并|但|而|还|又|也|都|很|最|只|不|没|会|能|要|叫|名为|名叫)+/;
  const TAIL_CUT = /(?:在|曾|是|与|和|跟|同|的|了|也|就|都|很|把|被|给|向|对|为|到|说|来|去|会|能|要|关系|打工|工作|认识|后来|一直|好像|态度|喜欢|帮过|一起|常常|只|不|没|最|还|又|并|但|而|早逝|成了|时|吧|呢|吗|啊|哦|，|。|；|、|：|「|」|"|')/;
  const RESIDUAL_HEAD = /^(娘|学|生|长|理|书|记|哥|姐|弟|妹|父|母|爷|奶|婆|公|姨|叔|舅|姑|店|老|板)/;
  const CLAUSE_SPLIT = /[，,。；;！？!?、\n]/;

  function cleanName(raw) {
    let s = String(raw || '').replace(/^[^\u4e00-\u9fa5A-Za-z·]+|[^\u4e00-\u9fa5A-Za-z·]+$/g, '');
    if (!s) return '';
    s = s.replace(NOISE_HEAD, '');
    const cut = s.search(TAIL_CUT);
    if (cut >= 2) s = s.slice(0, cut);
    for (let i = 0; i < 3; i++) {
      const p = PREFIX_STRIP.find(x => s.startsWith(x) && s.length - x.length >= 2);
      if (!p) break;
      s = s.slice(p.length);
    }
    /* 身份词被切走半个后的残留首字（如「娘周姨」「学顾言」）再剥一次 */
    for (let i = 0; i < 2 && RESIDUAL_HEAD.test(s) && s.length >= 3; i++) s = s.slice(1);
    s = s.replace(/^[^\u4e00-\u9fa5A-Za-z]+|[^\u4e00-\u9fa5A-Za-z]+$/g, '');
    if (/^[\u4e00-\u9fa5]{5,}$/.test(s)) s = s.slice(0, 4);
    const maxLen = /[A-Za-z]/.test(s) ? 18 : 12;
    if (s.length < 2 || s.length > maxLen) return '';
    if (NAME_STOP.test(s) || BAD_NAME.test(s)) return '';
    return s;
  }

  function splitClauses(src) {
    const out = [];
    let start = 0;
    for (let i = 0; i < src.length; i++) {
      if (CLAUSE_SPLIT.test(src[i])) {
        out.push({ text: src.slice(start, i), start, end: i });
        start = i + 1;
      }
    }
    if (start < src.length) out.push({ text: src.slice(start), start, end: src.length });
    return out.filter(c => c.text.trim());
  }

  /* 预扫人名出现位置：已知联系人/外部节点 + 「与「X」」「遇到了X」「叫X」+ 身份词+X */
  function scanMentions(src, known) {
    const hits = [];
    const add = (name, pos) => {
      if (!name || name.length < 2 || NAME_STOP.test(name) || BAD_NAME.test(name)) return;
      hits.push({ name, pos });
    };
    known.forEach(k => {
      let i = src.indexOf(k.name);
      while (i >= 0) { add(k.name, i); i = src.indexOf(k.name, i + k.name.length); }
    });
    const lead = /(?:与|和|跟|同(?![学事样步伴龄])|遇到了|遇见|碰到|认识|关于|提到|叫|名叫|名为|成了|成为)\s*[「『"']?([^\s，,。；;！？!?、：:「」『』"'的]{2,6})/g;
    let m;
    while ((m = lead.exec(src))) {
      const n = cleanName(m[1]);
      if (n) add(n, m.index + m[0].indexOf(m[1]));
    }
    LEX.forEach(x => {
      let i = src.indexOf(x.word);
      while (i >= 0) {
        const n = cleanName(src.slice(i + x.word.length, i + x.word.length + 10));
        if (n) add(n, i + x.word.length);
        i = src.indexOf(x.word, i + x.word.length);
      }
    });
    hits.sort((a, b) => a.pos - b.pos);
    return hits;
  }

  function readLearn() {
    try { return JSON.parse(localStorage.getItem(LEARN_KEY) || '[]') || []; } catch (e) { return []; }
  }
  function learnVersion() {
    const l = readLearn();
    return l.length ? hashText(l.map(x => (x.fragment || '') + (x.name || '') + (x.label || '')).join('|')) : '0';
  }
  function applyLearn(raw, src, known) {
    const rules = readLearn().filter(x => x && x.fragment);
    if (!rules.length) return raw;
    return raw.map(c => {
      const hit = rules.find(r => src.indexOf(r.fragment) >= 0
        && (!r.fromName || r.fromName === c.name) && (r.label === c.label || r.fromLabel === c.label));
      if (!hit) return c;
      return Object.assign({}, c, {
        name: hit.name || c.name, label: hit.label || c.label,
        learned: true, source: (c.source || '') + '/学习命中'
      });
    });
  }

  async function parsePersona(text, anchorRoleId, opts) {
    const src = String(text || '').trim();
    if (!src) return [];
    const sourceLabel = (opts && opts.source) || '角色设定';
    const [roles, nodes, rels] = await Promise.all([
      VP.store.listRoles(), VP.store.listExternalNodes(), VP.store.listRelations()
    ]);
    const known = [];
    roles.forEach((r) => { const n = String(r.name || '').trim(); if (n && n !== '我') known.push({ name: n, type: 'contact', id: r.id }); });
    nodes.forEach((n) => { const nm = String(n.name || '').trim(); if (nm) known.push({ name: nm, type: 'external', id: n.id }); });
    known.sort((a, b) => b.name.length - a.name.length);
    const activeRels = (rels || []).filter((r) => r && r.relationStatus === 'active');
    const anchor = anchorRoleId ? { type: 'contact', id: anchorRoleId } : null;

    const out = [];
    const seen = new Set();
    const mentions = scanMentions(src, known);
    const clauses = splitClauses(src);

    const push = (rawName, label, word, pos, idHint) => {
      let name = cleanName(rawName);
      let match = null;
      if (!name || !label) return;
      const same = known.find((k) => k.name === name);
      if (same) { name = same.name; match = { type: same.type, id: same.id }; }
      if (match && anchor && match.type === anchor.type && match.id === anchor.id) return;
      const key = name + '|' + label;
      if (seen.has(key)) return;
      seen.add(key);
      const qStart = Math.max(0, pos - 12), qEnd = Math.min(src.length, pos + 16);
      const quote = src.slice(qStart, qEnd).replace(/\s+/g, ' ');
      let exists = false;
      if (anchor && match) {
        exists = activeRels.some((r) => {
          const eps = VP.store.relationEndpoints(r);
          const ok = (e) => e && e.type === anchor.type && e.id === anchor.id;
          const other = eps.find((e) => !ok(e));
          return eps.some(ok) && other && other.type === match.type && other.id === match.id;
        });
      }
      out.push({ key, name, label, word: word || label, idHint: idHint || '', quote, source: sourceLabel, match, exists, checked: !exists });
    };

    /* 模式 d：列表式「父亲：林国栋」「好友：苏禾、陆遥」「- 上司：店长老陈」 */
    let lineStart = 0;
    src.split('\n').forEach((line) => {
      const lm = line.match(/^\s*[-•*·\s]*([^\s:：]{1,10})\s*[:：]\s*(.+)$/);
      if (lm) {
        const hit = LEX.find(x => lm[1].indexOf(x.word) >= 0);
        if (hit) {
          lm[2].split(/[、,，/|和及与]/).forEach(part => {
            const nm = cleanName(part);
            if (nm) push(nm, hit.label, hit.word, lineStart + line.indexOf(lm[2]), hit.kind === 'id' ? hit.word : '');
          });
        }
      }
      lineStart += line.length + 1;
    });

    /* 模式 a/b/c/e/f：在每个关系词处向两侧抽人名 */
    clauses.forEach((cl) => {
      LEX.forEach((item) => {
        const w = item.word;
        let wi = cl.text.indexOf(w);
        while (wi >= 0) {
          /* 短词被更长身份词覆盖时跳过（如「老板」在「老板娘」中） */
          const covered = LEX.some(x => x.word.length > w.length
            && cl.text.slice(Math.max(0, wi - 2), wi + x.word.length + 2).indexOf(x.word) >= 0
            && Math.abs(cl.text.indexOf(x.word, Math.max(0, wi - 2)) - wi) <= 2);
          const pre = cl.text.slice(0, wi);
          const post = cl.text.slice(wi + w.length);
          const pos = cl.start + wi;
          /* 否定关系跳过：「不是朋友」「并非闺蜜」「并不是不喜欢」都不建候选 */
          if (/(?:不是|并非|并不|不算|谈不上|绝非|没有|不曾|未曾)[^\s，,、是]{0,4}$/.test(pre.replace(/\s+$/, ''))) {
            wi = cl.text.indexOf(w, wi + w.length);
            continue;
          }
          const idHit = ID_WORDS.find((id) => (pre + post).indexOf(id) >= 0) || '';
          let got = 0;

          /* c：关系词前「与/和/跟/同 + 人名（可枚举）」 */
          const vIdx = Math.max(pre.lastIndexOf('与'), pre.lastIndexOf('和'), pre.lastIndexOf('跟'), pre.lastIndexOf('同'), pre.lastIndexOf('以及'));
          if (vIdx >= 0) {
            const seg = pre.slice(vIdx + (pre.slice(vIdx).startsWith('以及') ? 2 : 1));
            seg.split(/[、,，和跟与同及]/).forEach(part => {
              const nm = cleanName(part);
              if (nm) { push(nm, item.label, w, pos, idHit); got++; }
            });
          }
          /* 已知名字直接命中（优先复用已有节点） */
          const nearKnown = known.find((k) => (pre + post).indexOf(k.name) >= 0);
          if (nearKnown && !got) { push(nearKnown.name, item.label, w, pos, idHit); got++; }
          /* a/e：关系词后「身份词 + 人名」「叫X」「：X」；
             若紧跟标点说明关系词后没有人名，不把「，甚至处处针对」的副词短语当人名 */
          const afterRaw = post.replace(/^[\s:：]*/, '');
          let after = /^[，,。；;、：「」『』"'（(]/.test(afterRaw)
            ? '' : afterRaw.replace(/^(?:叫|名叫|名为|是|为)+/, '');
          const afterName = cleanName(after);
          if (afterName) { push(afterName, item.label, w, pos, idHit); got++; }
          /* 关系词后跟「是/成了 + 身份词 + 人名」，如「亲人是外祖母沈婉」 */
          const idInPost = ID_WORDS.find((id) => after.indexOf(id) >= 0);
          if (idInPost) {
            const nm = cleanName(after.slice(after.indexOf(idInPost) + idInPost.length));
            if (nm) { push(nm, item.label, w, pos, idInPost); got++; }
          }
          /* f：无明确人名时，回溯最近 2 句内出现过的人名（共指态度） */
          if (!got && item.kind === 'rel') {
            const back = mentions.filter(m => m.pos < pos && pos - m.pos <= 70).pop();
            if (back) push(back.name, item.label, w, pos, idHit);
          }
          wi = cl.text.indexOf(w, wi + (covered ? 1 : w.length));
        }
      });
    });

    /* 显式关系优先：同一个人已有具体显式关系时，压制由身份词附带的「同事」候选 */
    const explicitNames = new Set(out.filter(c => c.label !== '同事' && c.label !== '其他').map(c => c.name));
    const filtered = out.filter(c => !(c.label === '同事' && explicitNames.has(c.name) && ID_WORDS.indexOf(c.word) >= 0));
    const learned = applyLearn(filtered, src, known);
    return learned.slice(0, 20);
  }

  /* ================= 识别增强：多来源 + 可选 AI 批量抽取 + 结果缓存 ================= */
  function hashText(str) {
    const s = String(str || '');
    let h = 0x811c9dc5 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return (h >>> 0).toString(36) + ':' + s.length;
  }
  function readDetectCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function learnStats() {
    const l = readLearn();
    return { count: l.length, version: learnVersion() };
  }
  /* 用户改判后记住「原文片段 + 原识别结果 → 正确姓名/关系/匹配」 */
  function recordLearn(c, patch) {
    const frag = String(c.quote || '').slice(0, 28) || String(c.name || '');
    if (!frag) return;
    const list = readLearn().filter(x => !(x.fragment === frag && x.fromName === c.name && x.fromLabel === c.label));
    list.unshift(Object.assign({
      fragment: frag, fromName: c.name, fromLabel: c.label,
      name: c.name, label: c.label, matchHint: '', at: Date.now()
    }, patch || {}));
    try { localStorage.setItem(LEARN_KEY, JSON.stringify(list.slice(0, 200))); } catch (e) { /* 忽略 */ }
  }
  async function retryDetect(roleId, opts) {
    if (roleId) clearDetectCache(roleId);
    const roles = await VP.store.listRoles();
    const role = roles.find(r => r.id === roleId);
    return role ? detectRole(role, roleId, Object.assign({}, opts)) : [];
  }

  function writeDetectCache(obj) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(obj || {})); } catch (e) { /* 忽略 */ }
  }
  function clearDetectCache(roleId) {
    const c = readDetectCache();
    if (roleId) delete c[roleId]; else return;
    writeDetectCache(c);
  }

  /* 收集该角色的全部可用识别来源：设定 / 备注 / 简介 / 世界书 / 绑定 / 记忆 / 聊天语句 */
  async function collectSources(role) {
    const out = [];
    if (!role) return out;
    if (String(role.persona || '').trim()) out.push({ source: '角色设定', text: String(role.persona).trim() });
    if (String(role.remark || '').trim()) out.push({ source: '备注', text: String(role.remark).trim() });
    if (String(role.intro || '').trim()) out.push({ source: '简介', text: String(role.intro).trim() });
    try {
      const ids = [];
      if (Array.isArray(role.worldBookIds)) role.worldBookIds.forEach(id => ids.push(id));
      else if (role.worldBookId) {
        if (Array.isArray(role.worldBookId)) role.worldBookId.forEach(id => ids.push(id));
        else ids.push(role.worldBookId);
      }
      if (ids.length) {
        const entries = await VP.db.getAll('worldBookEntries');
        (entries || []).filter(e => e && ids.indexOf(e.bookId) >= 0 && String(e.content || '').trim())
          .slice(0, 6).forEach(e => out.push({ source: '世界书·' + String(e.title || '条目').slice(0, 12), text: String(e.content).trim() }));
      }
    } catch (e) { /* 世界书读取失败不影响识别 */ }
    try {
      const sp = VP.space ? VP.space.get() : 'main';
      const binds = await VP.db.getAll('bindings');
      (binds || []).filter(b => b && String(b.charId) === String(role.id)
        && (!VP.space || VP.space.ofRow(b) === sp)).slice(0, 2).forEach(b => {
          const t = [String(b.meetStory || ''), ...(Array.isArray(b.relationship) ? b.relationship : [])]
            .map(x => String(x || '').trim()).filter(Boolean).join('；');
          if (t) out.push({ source: '相遇与关系', text: t.slice(0, 1200) });
        });
    } catch (e) { /* 忽略 */ }
    try {
      const sections = await VP.store.listMemorySections(role.id);
      const lines = [];
      Object.keys(sections || {}).forEach(k => {
        (sections[k] || []).filter(x => x && !x.hidden && String(x.text || '').trim())
          .slice(0, 20).forEach(x => lines.push(String(x.text).trim()));
      });
      if (lines.length) out.push({ source: '角色记忆', text: lines.join('\n').slice(-3000) });
    } catch (e) { /* 忽略 */ }
    try {
      const msgs = await VP.db.getAll('chatMessages');
      const lines = (msgs || []).filter(m => m && m.aiRoleId === role.id && m.senderType === 'ai'
        && !m.deletedAt && /[和与跟同]([\u4e00-\u9fa5]{2,4})|(父亲|母亲|哥哥|姐姐|弟弟|妹妹|好友|闺蜜|朋友|同学|同事|老板|店长|师徒|恋人|未婚夫|未婚妻|弟弟|外婆|奶奶|爷爷)/.test(String(m.content || '')))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 30).reverse()
        .map(m => String(m.content || '').slice(0, 180));
      if (lines.length) out.push({ source: '聊天语句', text: lines.join('\n') });
    } catch (e) { /* 忽略 */ }
    return out;
  }

  /* 从 AI 返回文本中提取 JSON 数组（兼容对象包装与中文字段别名） */
  function parseAiJson(content) {
    const raw = String(content || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const a = raw.search(/[\[{]/), b = Math.max(raw.lastIndexOf(']'), raw.lastIndexOf('}'));
    if (a < 0 || b <= a) return null;
    try {
      let obj = JSON.parse(raw.slice(a, b + 1));
      if (obj && !Array.isArray(obj)) obj = obj.relations || obj.data || obj.list || obj.items || obj['关系'];
      return Array.isArray(obj) ? obj : null;
    } catch (e) { return null; }
  }

  async function aiExtract(role, segments, anchorId) {
    try {
      const scheme = (VP.store && VP.store.resolveScheme) ? await VP.store.resolveScheme(anchorId, 'chat') : null;
      if (!scheme) return { ok: false, reason: 'no_api', cands: [] };
      const src = segments.map(sg => `【${sg.source}】\n${sg.text}`).join('\n').slice(0, 5000);
      const prompt = `你是关系抽取助手。只输出 JSON 数组，不要解释、不要代码块标记。\n`
        + `每项格式：{"name":"人名","label":"关系类型","identity":"身份词或空","quote":"原文证据句（≤40字）","source":"来源字段名"}。\n`
        + `规则：\n1) 只抽取文本中明确出现的人物关系；没有关系词支撑的不要编。\n`
        + `2) 支持这些写法：「身份词+人名」（店长老陈、老板娘周姨、发小陆遥、同桌江晚、她哥江辰、外祖母沈婉）、`
        + `「与/和/和某人+是+关系」（与苏禾是多年闺蜜）、「关系词：人名、人名」（好友：苏禾、陆遥）、`
        + `「叫X」（有一个弟弟叫林屿）、以及跨句共指（提到了许明微，接着说她对我很冷淡 → 许明微/敌对）。\n`
        + `3) "店长/老板娘/外祖母/师父/同桌/发小/她哥"等身份词不是人名，要取真正的人名，并把身份词填进 identity。\n`
        + `4) label 只能用：${REL_LABELS.join(' / ')}。name 为 2~4 个汉字或 2~12 个英文字母。\n`
        + `5) quote 必须是原文中能找到的片段；同一人同一关系只出现一次。\n\n待抽取文本：\n${src}`;
      const res = await VP.ai.callChat({
        scheme, aiRoleId: anchorId || undefined, aiName: (role && role.name) || '',
        purpose: 'relationDetect', silentFail: true, timeoutMs: 15000,
        messages: [{ role: 'user', content: prompt }]
      });
      if (!res || !res.content) return { ok: false, reason: 'parse_fail', cands: [] };
      const arr = parseAiJson(res.content);
      if (!arr) return { ok: false, reason: 'parse_fail', cands: [], raw: String(res.content).slice(0, 160) };
      const out = [];
      arr.slice(0, 20).forEach((it) => {
        if (!it || typeof it !== 'object') return;
        const pick = (...keys) => { for (const k of keys) if (it[k] != null && String(it[k]).trim()) return String(it[k]).trim(); return ''; };
        let name = cleanName(pick('name', '人物', '姓名', '人名'));
        if (!name || BAD_NAME.test(name)) return;
        let label = pick('label', '关系', '关系类型', 'type') || '其他';
        if (REL_LABELS.indexOf(label) < 0) {
          const hit = LEX.find(x => label.indexOf(x.word) >= 0 || label.indexOf(x.label) >= 0);
          label = hit ? hit.label : '其他';
        }
        const quote = pick('quote', '证据', '原文', '原文证据').slice(0, 80)
          || (segments.map(x => x.text).join(' ').slice(0, 60));
        out.push({ name, label, word: pick('identity', '身份') || label,
          idHint: pick('identity', '身份'), quote,
          source: 'AI·' + (pick('source', '来源') || '角色设定') });
      });
      return { ok: true, reason: '', cands: out };
    } catch (e) {
      console.warn('[关系识别] AI 抽取失败，回落规则解析', e);
      return { ok: false, reason: /timeout|超时/i.test(String(e && e.message)) ? 'timeout' : 'parse_fail', cands: [] };
    }
  }

  function mergeRaw(list, add) {
    const byKey = new Map();
    list.forEach(c => { byKey.set(c.name + '|' + c.label, c); });
    (add || []).forEach((c) => {
      const k = c.name + '|' + c.label;
      const old = byKey.get(k);
      if (!old) { byKey.set(k, c); return; }
      const srcs = String(old.source || '').split('/').concat(String(c.source || '').split('/')).filter(Boolean);
      old.source = [...new Set(srcs)].slice(0, 3).join('/');
      if (!old.quote && c.quote) old.quote = c.quote;
      if (!old.idHint && c.idHint) old.idHint = c.idHint;
    });
    return [...byKey.values()];
  }

  /* 把原始候选与当前通讯录 / 外部节点 / 已有关系对齐（缓存命中时也重新计算） */
  async function decorate(list, anchorRoleId) {
    const [roles, nodes, rels] = await Promise.all([
      VP.store.listRoles(), VP.store.listExternalNodes(), VP.store.listRelations()
    ]);
    const known = [];
    roles.forEach(r => { const n = String(r.name || '').trim(); if (n && n !== '我') known.push({ name: n, type: 'contact', id: r.id }); });
    nodes.forEach(n => { const nm = String(n.name || '').trim(); if (nm) known.push({ name: nm, type: 'external', id: n.id }); });
    known.sort((a, b) => b.name.length - a.name.length);
    const activeRels = (rels || []).filter(r => r && r.relationStatus === 'active');
    const anchor = anchorRoleId ? { type: 'contact', id: anchorRoleId } : null;
    const out = [];
    const seen = new Set();
    (list || []).forEach((c) => {
      if (!c || !c.name || !c.label) return;
      const key = c.name + '|' + c.label;
      if (seen.has(key)) return;
      seen.add(key);
      const match = known.find(k => k.name === c.name) || null;
      let exists = false;
      if (anchor && match && !(anchor.type === match.type && anchor.id === match.id)) {
        exists = activeRels.some((r) => {
          const eps = VP.store.relationEndpoints(r);
          const ok = (e) => e && e.type === anchor.type && e.id === anchor.id;
          const other = eps.find((e) => !ok(e));
          return eps.some(ok) && other && other.type === match.type && other.id === match.id;
        });
      }
      out.push({
        key, name: c.name, label: c.label, word: c.word || c.label, idHint: c.idHint || '',
        quote: c.quote || '', source: c.source || '角色设定', learned: !!c.learned,
        match: match ? { type: match.type, id: match.id } : null, exists, checked: !exists
      });
    });
    return out;
  }

  function toRaw(list) {
    return (list || []).map(c => ({
      name: c.name, label: c.label, word: c.word, idHint: c.idHint || '',
      quote: c.quote || '', source: c.source || '角色设定', learned: !!c.learned
    }));
  }

  /* 对单个角色做完整识别：多来源规则 + 已配置 API 时一次批量 AI 抽取 + 缓存
     返回数组；同时把 { ok, reason, ai, usedAi } 挂在数组非枚举属性 _meta 上供确认页提示 */
  async function detectRole(role, roleId, opts) {
    opts = opts || {};
    if (!role) return [];
    const anchorId = roleId || role.id || '';
    const segments = await collectSources(role);
    if (!segments.length) return [];
    const sig = hashText(DETECT_RULE_VERSION + '|' + learnVersion() + '|' + (opts.ai === false ? 'rule' : 'ai')
      + '|' + segments.map(sg => sg.source + ':' + sg.text).join('\n'));
    const cache = readDetectCache();
    const hit = cache[anchorId];
    /* 空结果不再无条件命中：只有 AI 已跑过、或显式只跑规则时才复用 */
    if (hit && hit.sig === sig && (Date.now() - (hit.at || 0)) < CACHE_TTL && (opts.ai === false || hit.ai === true)) {
      const cached = await decorate(hit.cands || [], anchorId);
      if (cached.length || (hit.ai === true && hit.empty)) {
        if (cached.length) Object.defineProperty(cached, '_meta', { value: { ok: true, reason: '', ai: hit.ai, usedAi: hit.ai, cached: true }, enumerable: false });
        return cached;
      }
    }
    let raw = [];
    for (const sg of segments) {
      try {
        const got = await parsePersona(sg.text, anchorId, { source: sg.source });
        raw = mergeRaw(raw, got.map(c => ({ name: c.name, label: c.label, word: c.word, idHint: c.idHint, quote: c.quote, source: c.source, learned: c.learned })));
      } catch (e) { /* 单字段失败不影响其它字段 */ }
    }
    let usedAi = false, aiStatus = { ok: false, reason: segments.length ? 'no_api' : 'no_source', cands: [] };
    if (opts.ai !== false) {
      aiStatus = await aiExtract(role, segments, anchorId);
      if (aiStatus.cands && aiStatus.cands.length) { raw = mergeRaw(raw, aiStatus.cands); usedAi = true; }
    }
    const decorated = await decorate(raw, anchorId);
    cache[anchorId] = { sig, at: Date.now(), ai: usedAi || (opts.ai !== false && aiStatus.ok), empty: !decorated.length, cands: toRaw(decorated) };
    /* 缓存最多保留 40 个角色 */
    const keys = Object.keys(cache);
    if (keys.length > 40) {
      keys.sort((a, b) => (cache[a].at || 0) - (cache[b].at || 0));
      keys.slice(0, keys.length - 40).forEach(k => delete cache[k]);
    }
    writeDetectCache(cache);
    Object.defineProperty(decorated, '_meta', {
      value: { ok: aiStatus.ok || opts.ai === false, reason: aiStatus.reason, ai: opts.ai !== false, usedAi, cached: false },
      enumerable: false
    });
    return decorated;
  }

  /* 人设正文高亮：只包识别到的人名与关系词，原文一字不改 */
  function highlightPersona(text, cands) {
    const src = String(text || '');
    if (!cands || !cands.length) return VP.esc(src);
    const keys = [];
    cands.forEach((c) => { keys.push(c.name); if (c.word) keys.push(c.word); });
    keys.sort((a, b) => b.length - a.length);
    const spans = [];
    const used = [];
    keys.forEach((k) => {
      if (!k) return;
      let idx = src.indexOf(k);
      while (idx >= 0) {
        const end = idx + k.length;
        if (!used.some(([s, e]) => idx < e && end > s)) spans.push([idx, end]);
        idx = src.indexOf(k, idx + k.length);
      }
    });
    spans.sort((a, b) => a[0] - b[0]);
    let out = '', cur = 0;
    spans.forEach(([s, e]) => {
      if (s < cur) return;
      out += VP.esc(src.slice(cur, s)) + '<span class="rn-hl">' + VP.esc(src.slice(s, e)) + '</span>';
      cur = e;
    });
    return out + VP.esc(src.slice(cur));
  }

  function readUndo() {
    try { return JSON.parse(localStorage.getItem(UNDO_KEY) || 'null'); } catch (e) { return null; }
  }
  function saveUndo(u) {
    try { localStorage.setItem(UNDO_KEY, JSON.stringify(u)); } catch (e) { /* 忽略 */ }
  }
  function clearUndo() {
    try { localStorage.removeItem(UNDO_KEY); } catch (e) { /* 忽略 */ }
  }
  async function applyUndo(u) {
    if (!u) return false;
    try {
      (u.relIds || []).forEach((id) => VP.db.delete('aiFriendRelations', id));
      (u.nodeIds || []).forEach((id) => VP.db.delete('externalNodes', id));
      (u.profileIds || []).forEach((id) => VP.store.deleteRelationProfile(id));
    } catch (e) { /* 部分删除失败仍继续 */ }
    clearUndo();
    return true;
  }

  /* 独立「新建关系网人物」弹窗（复用 #dialogGeneric + .rn-form） */
  function openNewPersonDialog(onDone) {
    VP.alert({
      title: '新建关系网人物',
      okText: '创建并连线',
      html: `<div class="rn-form">
          <label>姓名</label>
          <input class="inp" id="npName" maxlength="24" placeholder="必填，如：老陈">
          <label>身份 <span style="color:var(--ink-3)">（可选）</span></label>
          <input class="inp" id="npIdentity" maxlength="40" placeholder="如：旧书店店长">
          <label>备注 <span style="color:var(--ink-3)">（可选）</span></label>
          <input class="inp" id="npNote" maxlength="60" placeholder="一句话备注">
          <label>顺带建立关系 <span style="color:var(--ink-3)">（可选）</span></label>
          <select class="inp" id="npAnchor"><option value="">暂不连线，只建人物</option><optgroup label="选择关联人物"></optgroup></select>
          <select class="inp" id="npRelType" hidden>${REL_TYPES.map((t) => `<option value="${VP.esc(t)}">${VP.esc(t)}</option>`).join('')}</select>
          <div class="rn-form-tip">不选关联人物则只建人物，随后可在人物详情 →「关系清单 ＋」连线。</div>
        </div>`,
      onOk: async () => {
        const root = document.getElementById('dialogGeneric');
        const name = (root.querySelector('#npName').value || '').trim();
        const identity = (root.querySelector('#npIdentity').value || '').trim();
        const note = (root.querySelector('#npNote').value || '').trim();
        const anchorVal = root.querySelector('#npAnchor').value;
        const label = root.querySelector('#npRelType').value;
        if (!name) { VP.toast('姓名必填', true); return; }
        try {
          const node = await VP.store.saveExternalNode({ name, note, source: 'manual' });
          if (identity) await VP.store.saveRelationProfile(node.id, { identity });
          if (anchorVal) {
            const [t, id] = anchorVal.split(':');
            if (t === 'contact' || t === 'external') {
              try { await VP.store.relate({ type: t, id }, { type: 'external', id: node.id }, label, { label, direction: 'both' }); }
              catch (err) { if (!/已经连过/.test(err.message || '')) throw err; }
            }
          }
          VP.toast(anchorVal ? '人物已创建并连线' : '人物已创建');
          if (onDone) onDone();
        } catch (e) { VP.toast(e.message || '创建失败', true); }
      }
    });
    const root = document.getElementById('dialogGeneric');
    const anchorSel = root.querySelector('#npAnchor');
    const relSel = root.querySelector('#npRelType');
    Promise.all([VP.store.listRoles(), VP.store.listExternalNodes()]).then(([roles, nodes]) => {
      const grp = anchorSel.querySelector('optgroup');
      roles.forEach((r) => grp.insertAdjacentHTML('beforeend',
        `<option value="contact:${VP.esc(r.id)}">${VP.esc(VP.store.displayName(r))}（联系人）</option>`));
      nodes.forEach((n) => grp.insertAdjacentHTML('beforeend',
        `<option value="external:${VP.esc(n.id)}">${VP.esc(n.name)}（外部节点）</option>`));
    });
    anchorSel.onchange = () => { relSel.hidden = !anchorSel.value; };
    root.querySelector('[data-x="cancel"]').textContent = '仅建人物';
    root.querySelector('[data-x="cancel"]').onclick = async () => {
      const name = (root.querySelector('#npName').value || '').trim();
      if (!name) { VP.toast('姓名必填', true); return; }
      const identity = (root.querySelector('#npIdentity').value || '').trim();
      const note = (root.querySelector('#npNote').value || '').trim();
      try {
        const node = await VP.store.saveExternalNode({ name, note, source: 'manual' });
        if (identity) await VP.store.saveRelationProfile(node.id, { identity });
        VP.toast('人物已创建');
        document.getElementById('maskGeneric').classList.remove('show');
        if (onDone) onDone();
      } catch (e) { VP.toast(e.message || '创建失败', true); }
    };
  }

  /* 关系网动作面板（附加在现有 .rn-pop 容器中，保持同一视觉层级） */
  function openAddSheet(pop, opts) {
    pop.innerHTML = `
      <div class="rn-pop-mask" data-close></div>
      <div class="rn-pop-card rn-act-sheet">
        <div class="rn-pop-hd"><span>要做什么？</span><button type="button" data-close>关闭</button></div>
        <button type="button" class="rn-sh-item" data-act="rel"><span class="rn-sh-ico">↔</span><span class="t"><b>新增关系</b><span>在两个人物之间连线（原来的弹窗）</span></span><span class="go">›</span></button>
        <button type="button" class="rn-sh-item" data-act="person"><span class="rn-sh-ico">＋</span><span class="t"><b>新建关系网人物</b><span>只建人物，或顺带连第一条关系</span></span><span class="go">›</span></button>
        <button type="button" class="rn-sh-item" data-act="detect"><span class="rn-sh-ico">✦</span><span class="t"><b>从角色设定识别</b><span>选一个角色，扫描人设里的人物与关系</span></span><span class="go">›</span></button>
        <div class="rn-sh-foot"><button type="button" class="btn block" data-close>取消</button></div>
      </div>`;
    pop.classList.add('on');
    pop.querySelectorAll('[data-close]').forEach((el) => { el.onclick = () => { pop.classList.remove('on'); pop.innerHTML = ''; }; });
    pop.querySelector('[data-act="rel"]').onclick = () => {
      pop.classList.remove('on'); pop.innerHTML = '';
      openRelationDialog({ roles: opts.roles, nodes: opts.nodes, onSaved: opts.onSaved });
    };
    pop.querySelector('[data-act="person"]').onclick = () => {
      pop.classList.remove('on'); pop.innerHTML = '';
      openNewPersonDialog(opts.onSaved);
    };
    pop.querySelector('[data-act="detect"]').onclick = () => {
      pop.classList.remove('on'); pop.innerHTML = '';
      VP.go('relationPickRole', { from: 'relationnet' });
    };
  }

  /* ================= 识别：选角色 ================= */
  async function renderRelationPickRole(params) {
    params = params || {};
    const view = VP.h('view');
    const roles = await VP.store.listRoles();
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title left">从角色设定识别</div></div>
      <div class="body">
        ${roles.length ? `<div class="smallcap">选一个角色，扫描 TA 的角色设定里写到的人物与关系</div>
          <div class="vcard" style="margin:0 12px">
            ${roles.map((r) => `<div class="vrow is-kv" data-rid="${VP.esc(r.id)}" style="cursor:pointer">
              <div class="vr-v" style="display:flex;align-items:center;gap:10px">${VP.avatarHtml(r, 'sm')}
                <span style="flex:1">${VP.esc(VP.store.displayName(r))}</span><span class="pf-rel-arrow">›</span></div>
            </div>`).join('')}
          </div>`
          : VP.empty({ icon: '👤', title: '通讯录还没有角色', sub: '先新增一个 Char 角色，或直接粘贴人设识别', cta: '新增 Char 角色', id: 'rprNewRole' })}
        <div class="btns" style="padding:12px 14px"><button class="btn block" id="rpPaste">手动粘贴人设识别…</button></div>
      </div>`;
    view.querySelector('[data-back]').onclick = () => VP.back();
    view.querySelectorAll('[data-rid]').forEach((el) => {
      el.onclick = () => VP.go('relationDetect', { roleId: el.dataset.rid });
    });
    view.querySelector('#rpPaste').onclick = () => openPasteDialog({ anchorRoleId: roles[0] && roles[0].id });
    const rprNew = view.querySelector('#rprNewRole');
    if (rprNew) rprNew.onclick = () => VP.go('roleEdit', { mode: 'new' });
    return view;
  }
  VP.registerView('relationPickRole', renderRelationPickRole);

  function openPasteDialog(o) {
    VP.alert({
      title: '手动粘贴人设识别',
      okText: '开始识别',
      html: `<div class="rn-form">
          <label>粘贴一段角色设定 / 人物关系描述</label>
          <textarea class="inp" id="rpText" rows="6" maxlength="4000" placeholder="例如：她在旧书店打工，与店长老陈是师徒，和苏禾是好友；与许明微关系紧张，唯一的亲人是外祖母沈婉。"></textarea>
          <div class="rn-form-tip">只做本地规则识别，结果会先列出来供你确认，不会直接写库。</div>
        </div>`,
      onOk: () => {
        const root = document.getElementById('dialogGeneric');
        const txt = (root.querySelector('#rpText').value || '').trim();
        if (!txt) { VP.toast('请先粘贴内容', true); return false; }
        VP.replaceTop('relationDetect', { roleId: o.anchorRoleId || '', text: txt });
      }
    });
  }

  /* ================= 识别：候选确认 ================= */
  async function renderRelationDetect(params) {
    params = params || {};
    const roleId = String(params.roleId || '');
    const customText = String(params.text || '');
    const view = VP.h('view');
    const roles = await VP.store.listRoles();
    const anchorId = roleId || (roles[0] && roles[0].id) || '';
    const anchorRole = roles.find((r) => r.id === anchorId) || null;
    const anchorName = anchorRole ? VP.store.displayName(anchorRole) : '当前关系网';

    /* 首屏只跑本地规则，绝不 await AI；AI 抽取在挂载后通过 viewLife.defer 后台合并 */
    let meta = { ok: true, reason: customText ? 'no_api' : 'source_only', ai: true, usedAi: false, cached: false };
    let sourceNames = [];
    let cands = [];
    if (customText) {
      sourceNames = ['粘贴内容'];
      const rule = await parsePersona(customText, anchorId, { source: '粘贴内容' });
      cands = await decorate(rule, anchorId);
    } else {
      sourceNames = (await collectSources(anchorRole)).map(s => s.source);
      cands = await detectRole(anchorRole, anchorId, { ai: false });
      meta = cands._meta || meta;
    }
    let dirty = false;

    const [knownRoles, knownNodes] = await Promise.all([VP.store.listRoles(), VP.store.listExternalNodes()]);
    const matchOptions = (c) => {
      const cur = c.match ? `${c.match.type}:${c.match.id}` : '';
      return `<option value="" ${cur ? '' : 'selected'}>新建人物</option>`
        + knownRoles.map((r) => `<option value="contact:${VP.esc(r.id)}" ${cur === 'contact:' + r.id ? 'selected' : ''}>匹配：${VP.esc(VP.store.displayName(r))}（联系人）</option>`).join('')
        + knownNodes.map((n) => `<option value="external:${VP.esc(n.id)}" ${cur === 'external:' + n.id ? 'selected' : ''}>匹配：${VP.esc(n.name)}（外部节点）</option>`).join('');
    };
    const relOptions = (c) => {
      const all = REL_TYPES.indexOf(c.label) >= 0 ? REL_TYPES : [c.label].concat(REL_TYPES);
      return all.map((t) => `<option value="${VP.esc(t)}" ${t === c.label ? 'selected' : ''}>${VP.esc(t)}</option>`).join('');
    };
    const aiTipText = (reason) => {
      if (reason === 'no_api') return '未配置聊天 API，当前仅本地规则识别 · <a href="javascript:;" id="rdGoApi">去配置 API</a> 可启用 AI 抽取提升识别率';
      if (reason === 'timeout' || reason === 'parse_fail') return 'AI 抽取未成功，已自动回落本地规则 · 可点「用 AI 重新识别」重试';
      if (reason === 'no_source') return '还没有可识别的文本来源';
      return '本地规则 + AI 抽取';
    };
    const emptyHtml = () => {
      const noSrc = !sourceNames.length && !customText;
      const noApi = meta.reason === 'no_api';
      const sub = noSrc
        ? '先在角色资料里填写人设、备注或简介，再来识别'
        : noApi
          ? '未配置聊天 API，当前仅本地规则；可配置 API 后重扫，或手动添加一条'
          : '文本里没有找到明确的人物关系，可换一段人设粘贴识别或手动添加一条';
      const cta = noSrc ? '去编辑角色设定' : noApi ? '去配置 API' : '手动添加一条';
      return VP.empty({ icon: '🕸️', title: noSrc ? '还没有可识别的内容' : '没有识别到明确的人物关系',
        sub, cta, id: 'rdEmptyCta' }).replace('class="empty"', 'class="empty" style="padding:38px 18px"');
    };
    const cardHtml = (c, i) => `
      <div class="vcard rn-cand${c.exists ? ' is-dup' : ''}" data-i="${i}">
        <div class="rn-cand-top">
          <span class="rn-cand-chk${c.checked ? '' : ' off'}">✓</span>
          <span class="nm">${VP.esc(c.name)}</span>
          ${c.learned ? '<span class="chip green">学习命中</span>' : ''}
          <span class="excerpt">${VP.esc(c.quote)}</span>
          <span class="rn-cand-ops">
            <button type="button" class="rn-cand-op" data-op="edit" data-i="${i}" title="编辑姓名">✎</button>
            <button type="button" class="rn-cand-op" data-op="del" data-i="${i}" title="移除该候选">×</button>
          </span>
        </div>
        <div class="rn-cand-mini">
          <span>导入为</span><select class="rn-cand-match">${matchOptions(c)}</select>
          <span>关系</span><select class="rn-cand-label">${relOptions(c)}</select>
        </div>
        <div class="rn-cand-src">来源：${VP.esc(c.source || '角色设定')}${c.idHint ? ` · 身份：${VP.esc(c.idHint)}` : ''}${sourceNames.length > 1 ? ' · 共 ' + sourceNames.length + ' 类来源' : ''}</div>
        <div class="rn-cand-dup">${c.exists ? '已在关系网，自动跳过' : `对应人物：${VP.esc(anchorName)}（联系人）`}</div>
      </div>`;
    const countText = () => '确认导入 ' + cands.filter((c) => c.checked && !c.exists).length + ' 位';
    const refreshCards = () => {
      const box = view.querySelector('#rdCards');
      if (!box) return;
      box.innerHTML = cands.length ? cands.map(cardHtml).join('') : emptyHtml();
      const okBtn = view.querySelector('#rdOk');
      if (okBtn) okBtn.textContent = countText();
      bindCards();
    };
    const bindCards = () => {
      view.querySelectorAll('.rn-cand').forEach((card) => {
        const c = cands[Number(card.dataset.i)];
        if (!c) return;
        c.card = card;
        if (!c.exists) {
          card.querySelector('.rn-cand-chk').onclick = () => {
            dirty = true;
            c.checked = !c.checked;
            card.querySelector('.rn-cand-chk').classList.toggle('off', !c.checked);
            view.querySelector('#rdOk').textContent = countText();
          };
        }
        card.querySelector('.rn-cand-match').onchange = (e) => {
          dirty = true;
          recordLearn(c, { matchHint: e.target.value });
          VP.toast('已记住这次匹配偏好');
        };
        card.querySelector('.rn-cand-label').onchange = (e) => {
          dirty = true;
          const lb = e.target.value;
          recordLearn(c, { label: lb });
          VP.toast('已记住这次关系改判');
        };
      });
      view.querySelectorAll('.rn-cand-op').forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const i = Number(btn.dataset.i), c = cands[i];
          if (!c) return;
          dirty = true;
          if (btn.dataset.op === 'del') {
            cands.splice(i, 1);
            refreshCards();
          } else if (btn.dataset.op === 'edit') {
            VP.alert({
              title: '编辑候选姓名', okText: '保存',
              html: `<div class="rn-form"><label>人物姓名</label><input class="inp" id="rdEditName" maxlength="12" value="${VP.esc(c.name)}"></div>`,
              onOk: () => {
                const el = document.getElementById('rdEditName');
                const name = String((el && el.value) || '').trim();
                if (name.length < 2) { VP.toast('姓名至少 2 个字', true); return false; }
                recordLearn(c, { name });
                c.name = name;
                c.learned = true;
                refreshCards();
              }
            });
          }
        };
      });
    };

    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title left">识别关系 · 确认</div></div>
      <div class="body" style="padding-bottom:82px">
        <div class="smallcap">来自「${VP.esc(anchorName)}」的${customText ? '粘贴内容' : (sourceNames.length ? sourceNames.join(' / ') + ' 等来源' : '角色资料')} · 勾选要导入的条目</div>
        <div class="detect-hint" style="padding:6px 14px" id="rdAiTip">${aiTipText(meta.reason)}</div>
        <div id="rdCards">${cands.length ? cands.map(cardHtml).join('') : emptyHtml()}</div>
        <div class="btns" style="padding:8px 14px;gap:8px;display:flex;flex-wrap:wrap">
          <button class="btn" id="rdAddManual" style="flex:1">手动添加一条</button>
          <button class="btn" id="rdPaste" style="flex:1">粘贴人设再识别…</button>
          <button class="btn" id="rdRetry" style="flex:1">用 AI 重新识别</button>
        </div>
        <div class="detect-hint" style="padding:0 14px">识别结果只作为候选；已存在的关系灰显跳过，确认后才写入关系网。来源来自角色设定 / 备注 / 简介 / 世界书 / 绑定 / 记忆 / 聊天语句；有 API 时额外做一次结构化抽取。改判或改名会自动记住偏好。</div>
      </div>
      <div class="rn-footbar"><button type="button" class="btn" id="rdCancel">取消</button>
        <button type="button" class="btn primary" id="rdOk">${countText()}</button></div>`;

    bindCards();
    const tip = view.querySelector('#rdAiTip');
    const bindTip = () => {
      const goApi = tip && tip.querySelector('#rdGoApi');
      if (goApi) goApi.onclick = () => VP.go('api');
    };
    bindTip();
    view.querySelector('[data-back]').onclick = () => VP.back();
    view.querySelector('#rdCancel').onclick = () => VP.back();
    view.querySelector('#rdPaste').onclick = () => openPasteDialog({ anchorRoleId: anchorId });
    view.querySelector('#rdRetry').onclick = () => {
      if (anchorId) clearDetectCache(anchorId);
      VP.rerender();
    };
    view.querySelector('#rdCards').addEventListener('click', (e) => {
      const cta = e.target.closest('#rdEmptyCta');
      if (!cta) return;
      const noSrc = !sourceNames.length && !customText;
      if (noSrc) VP.go('roleEdit', anchorId ? { roleId: anchorId } : { mode: 'new' });
      else if (meta.reason === 'no_api') VP.go('api');
      else view.querySelector('#rdAddManual').click();
    });

    /* 挂载后后台 AI 补全（不阻塞首屏；用户已改判时不覆盖） */
    const segs = customText ? [{ source: '粘贴内容', text: customText }] : await collectSources(anchorRole);
    if (segs.length && VP.viewLife && VP.viewLife.defer) {
      VP.viewLife.defer(view, async () => {
        if (!view.isConnected) return;
        let aiStatus;
        try {
          aiStatus = await aiExtract(anchorRole || { name: anchorName }, segs, anchorId);
        } catch (e) { aiStatus = { ok: false, reason: 'parse_fail', cands: [] }; }
        if (!view.isConnected) return;
        if (aiStatus.ok && aiStatus.cands && aiStatus.cands.length) {
          meta = { ok: true, reason: '', ai: true, usedAi: true, cached: false };
          if (!dirty) {
            cands = await decorate(mergeRaw(toRaw(cands), aiStatus.cands), anchorId);
            refreshCards();
          }
          if (tip) tip.textContent = '本地规则 + AI 抽取' + (dirty ? '（你已手动调整，未覆盖）' : '');
        } else {
          meta = { ok: false, reason: aiStatus.reason || 'parse_fail', ai: true, usedAi: false, cached: false };
          if (tip) { tip.innerHTML = aiTipText(meta.reason); bindTip(); }
          if (!cands.length) refreshCards();
        }
      }, 'relationDetect.ai');
    }

    /* 手增：直接建外部节点并连到当前角色，可撤销（针对识别漏掉的条目） */
    view.querySelector('#rdAddManual').onclick = () => {
      if (!anchorId) { VP.toast('请先创建角色', true); return; }
      VP.alert({
        title: '手动添加一条关系',
        html: `<input id="rnManualName" class="inp" type="text" maxlength="12" placeholder="人物姓名（2~4 字）" style="margin-bottom:8px">
          <select id="rnManualLabel" class="inp">${REL_TYPES.map(t => `<option value="${VP.esc(t)}">${VP.esc(t)}</option>`).join('')}</select>`,
        okText: '添加',
        onMount: (dlg) => { const i = dlg.querySelector('#rnManualName'); if (i) setTimeout(() => { try { i.focus(); } catch (e) { /* 忽略 */ } }, 60); },
        onOk: async () => {
          const el = document.getElementById('rnManualName');
          const name = String((el && el.value) || '').trim();
          const label = String((document.getElementById('rnManualLabel') || {}).value || '其他').trim() || '其他';
          if (!name) { VP.toast('请填写人物姓名', true); return false; }
          try {
            const node = await VP.store.saveExternalNode({ name, note: '手动添加', source: 'persona', sourceRoleId: anchorId });
            const rel = await VP.store.relate({ type: 'contact', id: anchorId }, { type: 'external', id: node.id }, label, { label, direction: 'both' });
            const old = readUndo() || {};
            saveUndo({
              nodeIds: (old.nodeIds || []).concat([node.id]),
              relIds: (old.relIds || []).concat([rel.id]),
              profileIds: old.profileIds || []
            });
            VP.toast(`已添加「${name}」（${label}）`);
            VP.rerender();
          } catch (e) { VP.toast(e.message || '添加失败', true); }
        }
      });
    };
    view.querySelector('#rdOk').onclick = async () => {
      const picked = cands.filter((c) => c.checked && !c.exists);
      if (!picked.length) { VP.toast('没有要导入的条目'); return; }
      const anchor = { type: 'contact', id: anchorId };
      if (!anchor.id) { VP.toast('请先创建角色', true); return; }
      const undo = { nodeIds: [], relIds: [], profileIds: [] };
      let nNode = 0, nRel = 0;
      try {
        for (const c of picked) {
          const mt = c.card.querySelector('.rn-cand-match').value;
          const lb = (c.card.querySelector('.rn-cand-label').value || '').trim() || '其他';
          let endB = null;
          if (mt) {
            const [t, id] = mt.split(':');
            if ((t === 'contact' || t === 'external') && id) endB = { type: t, id };
          }
          if (!endB) {
            const node = await VP.store.saveExternalNode({
              name: c.name, note: c.quote.slice(0, 60),
              source: 'persona', sourceRoleId: anchor.id
            });
            undo.nodeIds.push(node.id);
            endB = { type: 'external', id: node.id };
            nNode++;
            /* 身份线索：外祖母 / 店长 等身份词写入人物档案 */
            const hint = c.idHint || (ID_WORDS.indexOf(c.word) >= 0 ? c.word : '');
            if (hint) {
              await VP.store.saveRelationProfile(node.id, { identity: hint });
              undo.profileIds.push(node.id);
            }
          }
          if ((anchor.type === endB.type && anchor.id === endB.id)) continue;
          try {
            const rel = await VP.store.relate(anchor, endB, lb, { label: lb, direction: 'both' });
            undo.relIds.push(rel.id);
            nRel++;
          } catch (err) { if (!/已经连过/.test(err.message || '')) throw err; }
        }
        if (undo.nodeIds.length || undo.relIds.length) saveUndo(undo);
        VP.alert({
          title: '导入完成',
          okText: '完成',
          noCancel: true,
          html: `<div class="rn-form-tip" style="margin-top:2px">新增人物 <b>${nNode}</b> 位，建立关系 <b>${nRel}</b> 条。来源已标记为「人设识别」，可一次撤销。</div>`,
          onMount: (dlg) => {
            const foot = dlg.querySelector('.foot');
            const undoBtn = document.createElement('button');
            undoBtn.type = 'button';
            undoBtn.textContent = '撤销导入';
            undoBtn.onclick = async () => {
              await applyUndo(undo);
              document.getElementById('maskGeneric').classList.remove('show');
              VP.toast('已撤销本次识别导入');
              VP.go('relationnet', { tab: 'graph' });
            };
            foot.insertBefore(undoBtn, foot.firstChild);
          },
          onOk: () => VP.go('relationnet', { tab: 'graph' })
        });
      } catch (e) { VP.toast(e.message || '导入失败', true); }
    };
    return view;
  }
  VP.registerView('relationDetect', renderRelationDetect);
  VP.relDetect = {
    parsePersona, detectRole, clearDetectCache, collectSources, highlightPersona,
    openNewPersonDialog, openAddSheet, readUndo, applyUndo,
    retryDetect, learnStats, recordLearn, RULE_VERSION: DETECT_RULE_VERSION
  };


  /* 模块级记忆：从详情页返回、或「返回关系图并高亮」时恢复上次页签与搜索词 */
  let lastTab = 'graph';
  let lastQuery = '';

  /* ---------- 节点索引 / 关系解析 ---------- */
  function indexNodes(roles, nodes) {
    const c = {}, e = {};
    roles.forEach((r) => { c[r.id] = r; });
    nodes.forEach((n) => { e[n.id] = n; });
    return { c, e };
  }
  const nodeOf = (idx, type, id) => (type === 'external' ? (idx.e[id] || null) : (idx.c[id] || null));

  /* 关系两端 → [{type,id,key,name,ref}]；任一端已不存在返回 null */
  function resolveEnds(rel, idx) {
    const out = [];
    for (const ep of VP.store.relationEndpoints(rel)) {
      const ref = nodeOf(idx, ep.type, ep.id);
      if (!ref) return null;
      /* 联系人用统一显示名（备注优先），外部节点用自身名字 */
      out.push({ type: ep.type, id: ep.id, key: keyOf(ep.type, ep.id),
        name: ep.type === 'contact' ? VP.store.displayName(ref) : (String(ref.name || '').trim() || '?'), ref });
    }
    return out;
  }
  function relCountByNode(rels, idx) {
    const cnt = {};
    rels.forEach((r) => {
      if (r.relationStatus !== 'active') return;
      const ends = resolveEnds(r, idx);
      if (!ends) return;
      ends.forEach((e) => { cnt[e.id] = (cnt[e.id] || 0) + 1; });
    });
    return cnt;
  }
  const openProfile = (type, id) => VP.go('relationProfile', { type, id });
  const avatarHtml = (type, ref, cls) => (type === 'external'
    ? `<div class="avatar ${cls || 'sm'} rn-avatar-ext"></div>`
    : VP.avatarHtml(ref, cls || 'sm'));

  /* ---------- 手动布局（编辑模式拖动后记住位置） ---------- */
  function readLayout() {
    try { return JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveLayout(map) {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(map)); } catch (e) { /* 忽略 */ }
  }
  function clearLayout() {
    try { localStorage.removeItem(LAYOUT_KEY); } catch (e) { /* 忽略 */ }
  }

  /* ================= 关系编辑弹窗（新增 / 编辑共用） ================= */
  function openRelationDialog(o) {
    o = o || {};
    const editing = !!o.id;
    const roles = o.roles || [];
    const nodes = o.nodes || [];
    const meta = o.meta || { label: '', note: '', direction: 'both', color: '#07c160', weight: 3 };
    const isCustom = !!meta.label && REL_TYPES.indexOf(meta.label) < 0;

    const typeOptions = `<option value="" ${meta.label ? '' : 'selected'}>未填</option>`
      + REL_TYPES.map((t) =>
        `<option value="${VP.esc(t)}" ${meta.label === t ? 'selected' : ''}>${VP.esc(t)}</option>`).join('')
      + `<option value="__custom" ${isCustom ? 'selected' : ''}>自定义…</option>`;

    const endOptions = (sel) => {
      const c = roles.map((r) => `<option value="contact:${VP.esc(r.id)}" ${sel && sel.type === 'contact' && sel.id === r.id ? 'selected' : ''}>${VP.esc(VP.store.displayName(r))}</option>`).join('');
      const x = nodes.map((n) => `<option value="external:${VP.esc(n.id)}" ${sel && sel.type === 'external' && sel.id === n.id ? 'selected' : ''}>${VP.esc(n.name)}</option>`).join('');
      return `<optgroup label="联系人">${c || '<option disabled>暂无联系人</option>'}</optgroup>`
        + `<optgroup label="外部节点">${x || '<option disabled>暂无外部节点</option>'}</optgroup>`;
    };

    let a = o.a, b = o.b;
    if (editing) {
      const idx = indexNodes(roles, nodes);
      a = a || { type: 'contact', id: (roles[0] || {}).id };
      b = b || { type: 'contact', id: (roles[1] || {}).id };
      const nameA = (nodeOf(idx, a.type, a.id) || {}).name || '?';
      const nameB = (nodeOf(idx, b.type, b.id) || {}).name || '?';
      o._pair = `<div class="rel-pair"><b>${VP.esc(nameA)}</b><i>↔</i><b>${VP.esc(nameB)}</b></div>`;
    }

    VP.alert({
      title: editing ? '编辑关系' : '新增关系',
      okText: editing ? '保存' : '建立关系',
      html: `<div class="rn-form">
          ${editing ? o._pair : `
            <label>人物 A</label>
            <select class="inp" id="relA">${endOptions(a)}</select>
            <input class="inp" id="relNewA" maxlength="24" placeholder="或输入新名字，创建外部节点">
            <label>人物 B</label>
            <select class="inp" id="relB">${endOptions(b)}</select>
            <input class="inp" id="relNewB" maxlength="24" placeholder="或输入新名字，创建外部节点">`}
          <label>关系类型</label>
          <select class="inp" id="relType">${typeOptions}</select>
          <input class="inp" id="relTypeCustom" maxlength="12" placeholder="输入自定义关系类型"
            value="${VP.esc(isCustom ? meta.label : '')}" ${isCustom ? '' : 'hidden'}>
          <label>方向</label>
          <div class="rel-dirs" id="relDirs">
            <button type="button" data-dir="both" class="${meta.direction === 'both' ? 'on' : ''}">双向</button>
            <button type="button" data-dir="a2b" class="${meta.direction === 'a2b' ? 'on' : ''}">A → B</button>
            <button type="button" data-dir="b2a" class="${meta.direction === 'b2a' ? 'on' : ''}">B → A</button>
          </div>
          <label>重要程度</label>
          <div class="rel-weight">
            <input type="range" id="relWeight" min="1" max="5" step="1" value="${meta.weight || 3}">
            <b id="relWeightVal">${meta.weight || 3}</b>
          </div>
          <label>备注</label>
          <input class="inp" id="relNote" maxlength="40" value="${VP.esc(meta.note || '')}" placeholder="可选">
          <label>连线颜色</label>
          <input class="inp rn-color" id="relColor" type="color"
            value="${/^#[0-9a-f]{6}$/i.test(meta.color || '') ? meta.color : '#07c160'}">
        </div>`,
      onOk: async () => {
        const root = document.getElementById('dialogGeneric');
        const readEnd = (sel) => {
          const el = root.querySelector(sel);
          if (!el) return null;
          const [t, id] = String(el.value || '').split(':');
          return (t === 'contact' || t === 'external') && id ? { type: t, id } : null;
        };
        let label = root.querySelector('#relType').value;
        if (label === '__custom') label = (root.querySelector('#relTypeCustom').value || '').trim();
        const onDir = root.querySelector('#relDirs .on');
        const direction = onDir ? onDir.dataset.dir : 'both';
        const weight = Number(root.querySelector('#relWeight').value) || 3;
        const note = (root.querySelector('#relNote').value || '').trim();
        const color = root.querySelector('#relColor').value;
        const newA = editing ? '' : (root.querySelector('#relNewA').value || '').trim();
        const newB = editing ? '' : (root.querySelector('#relNewB').value || '').trim();
        let endA = editing ? a : readEnd('#relA');
        let endB = editing ? b : readEnd('#relB');
        try {
          /* 输入了新名字 → 先建成外部节点，再作为这一端 */
          if (newA) endA = { type: 'external', id: (await VP.store.saveExternalNode({ name: newA })).id };
          if (newB) endB = { type: 'external', id: (await VP.store.saveExternalNode({ name: newB })).id };
          if (!endA || !endB) { VP.toast('请选择两端人物', true); return; }
          if (editing) await VP.store.updateRelation(o.id, { label, direction, color, note, weight });
          else await VP.store.relate(endA, endB, note, { label, direction, color, weight });
          VP.toast(editing ? '关系已更新' : '关系已建立');
          if (o.onSaved) o.onSaved();
        } catch (e) {
          VP.toast(e.message || '保存失败', true);
        }
      }
    });

    /* 弹窗已插入 DOM：自定义类型输入、方向切换、权重数字联动 */
    const root = document.getElementById('dialogGeneric');
    const typeSel = root.querySelector('#relType');
    const customInp = root.querySelector('#relTypeCustom');
    const syncCustom = (focus) => {
      const show = typeSel.value === '__custom';
      customInp.hidden = !show;
      if (show && focus) customInp.focus();
    };
    typeSel.onchange = () => syncCustom(true);
    if (isCustom) syncCustom(false);

    const dirs = root.querySelector('#relDirs');
    dirs.querySelectorAll('button').forEach((btn) => {
      btn.onclick = () => {
        dirs.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === btn));
      };
    });
    const weight = root.querySelector('#relWeight');
    const weightVal = root.querySelector('#relWeightVal');
    weight.oninput = () => { weightVal.textContent = weight.value; };
  }

  /* ================= 关系图 + 人物档案（主界面） ================= */
  async function renderRelationNet(params) {
    params = params || {};
    if (params.tab === 'graph' || params.tab === 'profile') lastTab = params.tab;

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav">
        <button class="back" data-back>←</button>
        <div class="title left">人物关系</div>
        <button class="act" id="rnAdd">＋</button>
      </div>
      <div class="rn-tabs">
        <button class="rn-tab" data-tab="graph">关系图</button>
        <button class="rn-tab" data-tab="profile">人物档案</button>
      </div>
      <div class="rn-panes">
        <div class="rn-pane" id="paneGraph">
          <div class="rn-canvas" id="rnCanvas">
            <div id="rnWrap" style="position:absolute;inset:0"></div>
            <div class="rn-dock">
              <button type="button" id="rnHide">隐藏外部节点</button>
              <button type="button" id="rnReset">重置布局</button>
              <button type="button" id="rnEdit">编辑模式</button>
            </div>
          </div>
        </div>
        <div class="rn-pane scroll" id="paneProfile">
          <div class="rn-search">
            <input id="rnSearch" type="search" placeholder="搜索名字 / 身份 / 备注" value="${VP.esc(lastQuery)}">
          </div>
          <div class="rn-acts">
            <button type="button" class="rn-chip" id="rnNewPerson">＋ 新建人物</button>
            <button type="button" class="rn-chip" id="rnDetect">✦ 从角色设定识别</button>
          </div>
          <div id="rnPeople"></div>
        </div>
      </div>
      <div class="rn-pop" id="rnPop"></div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();

    const wrap = view.querySelector('#rnWrap');
    const canvas = view.querySelector('#rnCanvas');
    const pop = view.querySelector('#rnPop');
    const peopleBox = view.querySelector('#rnPeople');
    const searchInput = view.querySelector('#rnSearch');
    const hideBtn = view.querySelector('#rnHide');
    const editBtn = view.querySelector('#rnEdit');

    const state = {
      roles: [], nodes: [], rels: [], profiles: {}, idx: { c: {}, e: {} },
      hideExt: false, editMode: false, selected: '',
      focus: params.focus || '', focusType: params.focusType || '',
      pos: null, deg: {}, manual: readLayout(), drag: null, suppressTap: 0,
      tab: lastTab === 'profile' ? 'profile' : 'graph'
    };

    async function load() {
      await VP.store.pruneDanglingRelations();
      /* 恋恋已绑定的配对在关系网里自动补一条双向「恋人」（幂等，不重复生成） */
      if (VP.love && VP.love.syncRelations) {
        try { await VP.love.syncRelations(); } catch (e) { /* 同步失败不影响关系网 */ }
      }
      const [roles, nodes, rels, profiles] = await Promise.all([
        VP.store.listRoles(), VP.store.listExternalNodes(),
        VP.store.listRelations(), VP.store.listRelationProfiles()
      ]);
      state.roles = roles;
      state.nodes = nodes;
      state.rels = rels.filter((r) => r.relationStatus === 'active');
      state.profiles = profiles || {};
      state.idx = indexNodes(roles, nodes);
    }
    async function reload() {
      await load();
      state.pos = null;
      state.selected = '';
      state.focus = '';
      drawGraph();
      drawPeople();
    }

    /* ---------- 页签 ---------- */
    function renderTab() {
      view.querySelectorAll('.rn-tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === state.tab));
      view.querySelectorAll('.rn-pane').forEach((p) => {
        p.classList.toggle('on', p.id === 'pane' + state.tab.charAt(0).toUpperCase() + state.tab.slice(1));
      });
      if (state.tab === 'graph') drawGraph();
      else drawPeople();
    }
    view.querySelectorAll('.rn-tab').forEach((b) => {
      b.onclick = () => { state.tab = b.dataset.tab; lastTab = state.tab; closePop(); renderTab(); };
    });

    /* ---------- 布局计算 ---------- */
    function computePositions() {
      const VH = state.vh || 1000;
      const deg = relCountByNode(state.rels, state.idx);
      const list = state.roles.map((r) => ({ key: cKey(r.id), type: 'contact', id: r.id, ref: r }));
      state.nodes.forEach((n) => {
        if (deg[n.id]) list.push({ key: eKey(n.id), type: 'external', id: n.id, ref: n });
      });
      const nodes = list.map((n, i) => {
        const ang = (i / Math.max(1, list.length)) * Math.PI * 2;
        return { ...n, x: VW / 2 + Math.cos(ang) * VW * 0.36, y: VH / 2 + Math.sin(ang) * VH * 0.3, pinned: false };
      });
      const byKey = {};
      nodes.forEach((n) => { byKey[n.key] = n; });
      nodes.forEach((n) => {
        const m = state.manual[n.key];
        if (m && isFinite(m.x) && isFinite(m.y)) { n.x = m.x; n.y = m.y; n.pinned = true; }
      });

      const links = [];
      state.rels.forEach((rel) => {
        const ends = resolveEnds(rel, state.idx);
        if (ends) links.push([ends[0].key, ends[1].key]);
      });

      for (let it = 0; it < 380; it++) {
        for (let i = 0; i < nodes.length; i++) {
          for (let j = i + 1; j < nodes.length; j++) {
            const a = nodes[i], b = nodes[j];
            if (a.pinned && b.pinned) continue;
            const dx = a.x - b.x, dy = a.y - b.y;
            const d2 = dx * dx + dy * dy || 1, d = Math.sqrt(d2);
            const f = 6000 / d2, ux = dx / d, uy = dy / d;
            if (!a.pinned) { a.x += ux * f; a.y += uy * f; }
            if (!b.pinned) { b.x -= ux * f; b.y -= uy * f; }
          }
        }
        for (const [ka, kb] of links) {
          const a = byKey[ka], b = byKey[kb];
          if (!a || !b) continue;
          const dx = b.x - a.x, dy = b.y - a.y;
          const d = Math.sqrt(dx * dx + dy * dy) || 1;
          const f = (d - 190) * 0.012, ux = dx / d, uy = dy / d;
          if (!a.pinned) { a.x += ux * f; a.y += uy * f; }
          if (!b.pinned) { b.x -= ux * f; b.y -= uy * f; }
        }
        for (const n of nodes) {
          if (n.pinned) continue;
          n.x += (VW / 2 - n.x) * 0.012;
          n.y += (VH / 2 - n.y) * 0.012;
          n.x = Math.max(80, Math.min(VW - 80, n.x));
          n.y = Math.max(90, Math.min(VH - 160, n.y));
        }
      }
      state.deg = deg;
      state.pos = byKey;
    }

    /* ---------- 画布绘制 ---------- */
    function drawGraph() {
      const rect = canvas.getBoundingClientRect();
      const vh = rect.width > 40 && rect.height > 40
        ? Math.max(720, Math.min(1600, Math.round(VW * rect.height / rect.width)))
        : 1000;
      if (state.vh !== vh) { state.vh = vh; state.pos = null; }
      if (!state.pos) computePositions();
      const VH = state.vh;
      const focusKey = state.focus
        ? keyOf(state.focusType || (state.idx.c[state.focus] ? 'contact' : 'external'), state.focus)
        : '';
      const hiKeyRaw = state.selected || focusKey;

      const nodes = Object.keys(state.pos).map((k) => state.pos[k])
        .filter((n) => !(state.hideExt && n.type === 'external'));
      const visible = {};
      nodes.forEach((n) => { visible[n.key] = 1; });
      /* 高亮目标被「隐藏外部节点」挡掉时不保留任何高亮，避免整屏变暗却无焦点 */
      const hiKey = hiKeyRaw && visible[hiKeyRaw] ? hiKeyRaw : '';
      const edges = [];
      state.rels.forEach((rel) => {
        const ends = resolveEnds(rel, state.idx);
        if (!ends || !visible[ends[0].key] || !visible[ends[1].key]) return;
        edges.push({ a: ends[0], b: ends[1], rel, meta: VP.store.relationMeta(rel) });
      });

      if (!nodes.length) {
        wrap.innerHTML = `<div class="rn-empty">${VP.empty({ icon: '🕸️', title: '还没有人物关系', sub: '点右上角 ＋ 建立第一条关系，或从角色设定识别', cta: '建立第一条关系', id: 'rnEmptyRel' }).replace('class="empty"', 'class="empty" style="padding:0"')}</div>`;
        return;
      }

      const deg = state.deg || {};
      let svg = `<svg viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" style="display:block">`;

      /* 透明加粗命中线（好点）→ 可见线 */
      for (const e of edges) {
        const na = state.pos[e.a.key], nb = state.pos[e.b.key];
        svg += `<line class="rn-edge-hit" data-rel-edge="${VP.esc(e.rel.id)}"
          x1="${na.x.toFixed(1)}" y1="${na.y.toFixed(1)}"
          x2="${nb.x.toFixed(1)}" y2="${nb.y.toFixed(1)}"/>`;
      }
      for (const e of edges) {
        const na = state.pos[e.a.key], nb = state.pos[e.b.key];
        const w = (1.4 + e.meta.weight * 0.8).toFixed(1);
        let op = 0.34 + e.meta.weight * 0.12;
        if (e.meta.ext) op *= 0.78;
        const dim = hiKey && e.a.key !== hiKey && e.b.key !== hiKey ? ' is-dim' : '';
        svg += `<line class="rn-edge${dim}" x1="${na.x.toFixed(1)}" y1="${na.y.toFixed(1)}"
          x2="${nb.x.toFixed(1)}" y2="${nb.y.toFixed(1)}"
          style="stroke:${e.meta.color};stroke-width:${w};stroke-opacity:${op.toFixed(2)}"/>`;
      }

      for (const n of nodes) {
        const dim = hiKey && n.key !== hiKey ? ' is-dim' : '';
        if (n.type === 'external') {
          const label = String(n.ref.name || '?');
          const isHi = hiKey === n.key;
          if (isHi) svg += `<circle class="rn-halo" cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="24"/>`;
          svg += `<g class="rn-node rn-node-ext${dim}${isHi ? ' is-hi' : ''}" data-key="${VP.esc(n.key)}" style="cursor:pointer">
            <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="12" fill="none" stroke="#9aa1a9" stroke-width="1.4" stroke-dasharray="4 3"/>
            <text class="rn-ext-label" x="${n.x.toFixed(1)}" y="${(n.y + 28).toFixed(1)}" text-anchor="middle">${VP.esc(label)}</text>
          </g>`;
          continue;
        }
        const r = n.ref;
        const col = r.avatarColor || '#7d8f9e';
        const rad = (deg[r.id] || 0) >= 3 ? 36 : 30;
        const isHi = hiKey === n.key;
        if (isHi) svg += `<circle class="rn-halo" cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${rad + 12}"/>`;
        if (r.avatar) {
          svg += `<g class="rn-node${dim}${isHi ? ' is-hi' : ''}" data-key="${VP.esc(n.key)}" style="cursor:pointer">
            <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${rad}" fill="#fff" stroke="var(--green)" stroke-width="3"/>
            <clipPath id="cp-${VP.esc(r.id)}"><circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${rad}"/></clipPath>
            <image href="${r.avatar}" x="${(n.x - rad).toFixed(1)}" y="${(n.y - rad).toFixed(1)}" width="${rad * 2}" height="${rad * 2}"
              clip-path="url(#cp-${VP.esc(r.id)})" preserveAspectRatio="xMidYMid slice"/>
            <text class="rn-label" x="${n.x.toFixed(1)}" y="${(n.y + rad + 17).toFixed(1)}" text-anchor="middle">${VP.esc(VP.store.displayName(r))}</text>
          </g>`;
        } else {
          svg += `<g class="rn-node${dim}${isHi ? ' is-hi' : ''}" data-key="${VP.esc(n.key)}" style="cursor:pointer">
            <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${rad}" fill="${col}" stroke="var(--green)" stroke-width="2.5"/>
            <text x="${n.x.toFixed(1)}" y="${(n.y + 7).toFixed(1)}" text-anchor="middle" font-size="23" fill="#fff" font-weight="600">${VP.esc(String(VP.store.displayName(r) || '?').slice(0, 1))}</text>
            <text class="rn-label" x="${n.x.toFixed(1)}" y="${(n.y + rad + 17).toFixed(1)}" text-anchor="middle">${VP.esc(VP.store.displayName(r))}</text>
          </g>`;
        }
      }
      svg += `</svg>`;
      wrap.innerHTML = svg;
    }

    /* ---------- 画布交互：点击 / 编辑模式拖动 ---------- */
    function toSvg(e) {
      const svg = wrap.querySelector('svg');
      if (!svg || !svg.getScreenCTM) return null;
      const pt = svg.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      return { x: p.x, y: p.y };
    }

    function tapNode(key) {
      const node = state.pos && state.pos[key];
      if (!node) return;
      if (state.editMode) {
        if (!state.selected) {
          state.selected = key;
          drawGraph();
          VP.toast(`已选中「${node.ref.name || '?'}」，再点一个人建立关系`);
          return;
        }
        if (state.selected === key) { state.selected = ''; drawGraph(); return; }
        const a = state.pos[state.selected];
        state.selected = '';
        drawGraph();
        if (!a) return;
        openRelationDialog({
          a: { type: a.type, id: a.id }, b: { type: node.type, id: node.id },
          roles: state.roles, nodes: state.nodes,
          onSaved: () => { reload(); }
        });
        return;
      }
      openProfile(node.type, node.id);
    }

    function tapEdge(relId) {
      if (state.editMode) {
        const rel = state.rels.find((r) => r.id === relId);
        if (rel) openRelEdit(rel);
        return;
      }
      openEdgePop(relId);
    }

    wrap.onpointerdown = (e) => {
      const g = e.target.closest && e.target.closest('.rn-node');
      if (!g || !state.editMode) return;
      const key = g.dataset.key;
      const node = state.pos && state.pos[key];
      const p = toSvg(e);
      if (!node || !p) return;
      e.preventDefault();
      state.drag = { key, dx: node.x - p.x, dy: node.y - p.y, moved: false };
      try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
    };
    wrap.onpointermove = (e) => {
      const d = state.drag;
      if (!d) return;
      const p = toSvg(e);
      const node = state.pos && state.pos[d.key];
      if (!p || !node) return;
      e.preventDefault();
      const nx = Math.max(50, Math.min(VW - 50, p.x + d.dx));
      const ny = Math.max(60, Math.min((state.vh || 1000) - 140, p.y + d.dy));
      if (Math.abs(nx - node.x) > 0.4 || Math.abs(ny - node.y) > 0.4) d.moved = true;
      node.x = nx; node.y = ny; node.pinned = true;
      drawGraph();
    };
    wrap.onpointerup = (e) => {
      const d = state.drag;
      if (d) {
        state.drag = null;
        try { wrap.releasePointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        if (d.moved) {
          const node = state.pos[d.key];
          if (node) {
            state.manual[d.key] = { x: node.x, y: node.y };
            saveLayout(state.manual);
          }
          state.suppressTap = Date.now() + 350;
          return;
        }
        tapNode(d.key);
        return;
      }
      if (state.suppressTap && Date.now() < state.suppressTap) return;
      const g = e.target.closest && e.target.closest('.rn-node');
      if (g) { tapNode(g.dataset.key); return; }
      const line = e.target.closest && e.target.closest('[data-rel-edge]');
      if (line) { tapEdge(line.dataset.relEdge); return; }
      if (state.selected || state.focus) {
        state.selected = '';
        state.focus = '';
        drawGraph();
      }
    };
    wrap.onpointercancel = () => { state.drag = null; };

    /* ---------- 连线详情浮层 ---------- */
    function closePop() {
      pop.classList.remove('on');
      pop.innerHTML = '';
    }
    function openEdgePop(relId) {
      const rel = state.rels.find((r) => r.id === relId);
      if (!rel) return;
      const ends = resolveEnds(rel, state.idx);
      if (!ends) return;
      const [a, b] = ends;
      const m = VP.store.relationMeta(rel);
      const dirText = m.direction === 'a2b' ? `${a.name} → ${b.name}`
        : m.direction === 'b2a' ? `${b.name} → ${a.name}` : '双向';
      const dots = '●'.repeat(m.weight) + '○'.repeat(5 - m.weight);
      const personBtn = (p) => `<button class="rn-pop-p" data-gt="${p.type}" data-gid="${VP.esc(p.id)}">
          ${avatarHtml(p.type, p.ref, 'sm')}
          <span class="nm">${VP.esc(p.name)}</span>
          <span class="tp">${TYPE_TAG[p.type]}</span>
        </button>`;

      pop.innerHTML = `
        <div class="rn-pop-mask" data-close></div>
        <div class="rn-pop-card">
          <div class="rn-pop-hd"><span>关系详情</span><button type="button" data-close>关闭</button></div>
          <div class="rn-pop-people">${personBtn(a)}<span class="rn-pop-arrow">↔</span>${personBtn(b)}</div>
          <div class="rn-pop-rows">
            <div><span>关系类型</span><b>${VP.esc(m.label || '未填写')}</b></div>
            <div><span>方向</span><b>${VP.esc(dirText)}</b></div>
            <div><span>重要程度</span><b class="rn-weight">${dots}</b></div>
            <div><span>备注</span><b>${VP.esc(m.note || '未填写')}</b></div>
            <div><span>连线颜色</span><b><i class="rn-dot" style="background:${m.color}"></i>${VP.esc(m.color)}</b></div>
          </div>
          <div class="rn-pop-foot"><button type="button" class="rn-pop-edit" data-edit>编辑关系</button></div>
        </div>`;
      pop.classList.add('on');
      pop.querySelectorAll('[data-close]').forEach((el) => { el.onclick = closePop; });
      pop.querySelectorAll('[data-gid]').forEach((el) => {
        el.onclick = () => { const t = el.dataset.gt, id = el.dataset.gid; closePop(); openProfile(t, id); };
      });
      pop.querySelector('[data-edit]').onclick = () => { closePop(); openRelEdit(rel); };
    }
    function openRelEdit(rel) {
      const ends = resolveEnds(rel, state.idx);
      if (!ends) return;
      openRelationDialog({
        id: rel.id,
        a: { type: ends[0].type, id: ends[0].id },
        b: { type: ends[1].type, id: ends[1].id },
        meta: VP.store.relationMeta(rel),
        roles: state.roles, nodes: state.nodes,
        onSaved: () => { reload(); }
      });
    }

    /* ---------- 人物档案列表 ---------- */
    function drawPeople() {
      const q = String(lastQuery || '').trim().toLowerCase();
      const deg = relCountByNode(state.rels, state.idx);
      const contacts = state.roles.map((r) => {
        const p = state.profiles[r.id] || {};
        return { type: 'contact', id: r.id, name: VP.store.displayName(r), ref: r, prof: p, cnt: deg[r.id] || 0 };
      });
      const externals = state.nodes.map((n) => {
        const p = state.profiles[n.id] || {};
        return { type: 'external', id: n.id, name: n.name || '?', ref: n, prof: p, cnt: deg[n.id] || 0, node: n };
      });
      const match = (p) => {
        if (!q) return true;
        const hay = [p.name, p.prof.identity || '', p.prof.note || '', p.node ? (p.node.note || '') : ''].join(' ').toLowerCase();
        return hay.indexOf(q) >= 0;
      };
      const cList = contacts.filter(match);
      const eList = externals.filter(match);

      if (!contacts.length && !externals.length) {
        peopleBox.innerHTML = `<div class="rn-empty">${VP.empty({ icon: '👥', title: '还没有人物', sub: '先去「通讯录」新增角色，或在关系图里点 ＋ 建立关系', cta: '新建人物', id: 'rnEmptyPerson' }).replace('class="empty"', 'class="empty" style="padding:0"')}</div>`;
        return;
      }
      if (!cList.length && !eList.length) {
        peopleBox.innerHTML = `<div class="rn-card-none">没有匹配「${VP.esc(lastQuery)}」的人物</div>`;
        return;
      }
      const card = (p) => `<button class="rn-person" data-pt="${p.type}" data-pid="${VP.esc(p.id)}">
          ${avatarHtml(p.type, p.ref, 'sm')}
          <div class="grow">
            <div class="nm">${VP.esc(p.name)}</div>
            <div class="sub">${VP.esc(p.prof.identity || (p.type === 'external' ? '外部节点' : '未填写身份'))}</div>
          </div>
          ${p.type === 'external' && p.ref && p.ref.source === 'persona' ? '<span class="src-tag">人设识别</span>' : ''}
          <span class="cnt">${p.cnt} 条关系</span>
        </button>`;
      peopleBox.innerHTML = `
        ${cList.length ? `<div class="rn-sec-h"><span>联系人</span><b>${cList.length}</b></div>
        <div class="rn-cards">${cList.map(card).join('')}</div>` : ''}
        ${eList.length ? `<div class="rn-sec-h"><span>外部节点</span><b>${eList.length}</b></div>
        <div class="rn-cards">${eList.map(card).join('')}</div>` : ''}`;
      peopleBox.querySelectorAll('[data-pid]').forEach((b) => {
        b.onclick = () => openProfile(b.dataset.pt, b.dataset.pid);
      });
    }
    searchInput.oninput = () => {
      lastQuery = searchInput.value || '';
      drawPeople();
    };

    /* ---------- 顶部 / 底部操作 ---------- */
    view.querySelector('#rnAdd').onclick = () => {
      openAddSheet(pop, { roles: state.roles, nodes: state.nodes, onSaved: () => { reload(); } });
    };
    view.querySelector('#rnNewPerson').onclick = () => openNewPersonDialog(() => { reload(); });
    view.querySelector('#rnDetect').onclick = () => VP.go('relationPickRole', { from: 'relationnet' });
    /* 空态主按钮：新建人物 / 建立第一条关系（列表会重绘，用委托） */
    view.addEventListener('click', (e) => {
      if (e.target.closest('#rnEmptyRel')) {
        openAddSheet(pop, { roles: state.roles, nodes: state.nodes, onSaved: () => { reload(); } });
      } else if (e.target.closest('#rnEmptyPerson')) {
        openNewPersonDialog(() => { reload(); });
      }
    });
    hideBtn.onclick = () => {
      state.hideExt = !state.hideExt;
      hideBtn.classList.toggle('on', state.hideExt);
      drawGraph();
    };
    view.querySelector('#rnReset').onclick = () => {
      state.manual = {};
      clearLayout();
      state.pos = null;
      state.selected = '';
      drawGraph();
      VP.toast('布局已重置');
    };
    editBtn.onclick = () => {
      state.editMode = !state.editMode;
      state.selected = '';
      editBtn.classList.toggle('on', state.editMode);
      canvas.classList.toggle('is-edit', state.editMode);
      drawGraph();
      if (state.editMode) VP.toast('编辑模式：拖动节点调整位置，点两个人建立关系');
    };

    await load();
    renderTab();
    /* 挂载后再按真实画布宽高算一次布局（renderTab 阶段容器还没尺寸） */
    if (VP.viewLife && VP.viewLife.defer) {
      VP.viewLife.defer(view, () => { if (state.tab === 'graph') drawGraph(); }, 'rn.graph');
    }
    return view;
  }
  VP.registerView('relationnet', renderRelationNet);

  /* ================= 人物详情页 ================= */
  async function renderRelationProfile(params) {
    params = params || {};
    const type = params.type === 'external' ? 'external' : 'contact';
    const id = String(params.id || '');
    const view = VP.h('view');

    const [roles, nodes, rels, profiles] = await Promise.all([
      VP.store.listRoles(), VP.store.listExternalNodes(),
      VP.store.listRelations(), VP.store.listRelationProfiles()
    ]);
    const idx = indexNodes(roles, nodes);
    const self = nodeOf(idx, type, id);

    if (!self) {
      view.innerHTML = `
        <div class="nav"><button class="back" data-back>←</button><div class="title left">人物详情</div></div>
        <div class="body"><div class="empty">这个人物已经不在了<br>可能已被删除，请返回重试</div></div>`;
      view.querySelector('[data-back]').onclick = () => VP.back();
      return view;
    }

    const prof = profiles[id] || { timeline: [] };
    const groups = { both: [], out: [], in: [] };
    rels.filter((r) => r.relationStatus === 'active').forEach((rel) => {
      const eps = VP.store.relationEndpoints(rel);
      const iSelf = eps.findIndex((e) => e.type === type && e.id === id);
      if (iSelf < 0) return;
      const otherEp = eps[1 - iSelf];
      const other = nodeOf(idx, otherEp.type, otherEp.id);
      if (!other) return;
      const m = VP.store.relationMeta(rel);
      let bucket = 'both';
      if (m.direction === 'a2b') bucket = iSelf === 0 ? 'out' : 'in';
      else if (m.direction === 'b2a') bucket = iSelf === 1 ? 'out' : 'in';
      groups[bucket].push({
        peer: { type: otherEp.type, id: otherEp.id, name: other.name || '?', ref: other },
        label: m.label, note: m.note, color: m.color
      });
    });

    const FIELDS = [['identity', '身份'], ['origin', '出身'], ['stance', '立场'],
      ['secret', '秘密'], ['appearance', '外貌'], ['note', '备注']];
    const rows = FIELDS.filter(([k]) => prof[k]).map(([k, label]) =>
      `<div class="pf-row"><div class="pf-k">${label}</div><div class="pf-v">${VP.esc(prof[k])}</div></div>`).join('');
    const tl = (prof.timeline || []).map((t) =>
      `<div class="pf-tl-row"><div class="pf-tl-t">${VP.esc(t.time || '—')}</div><div class="pf-tl-x">${VP.esc(t.text)}</div></div>`).join('');
    const bgHtml = (rows || tl)
      ? rows + (tl ? `<div class="pf-tl">${tl}</div>` : '')
      : '<div class="pf-empty">暂无档案内容</div>';

    const tags = [`<span class="pf-tag is-type">${TYPE_TAG[type]}</span>`];
    if (type === 'external' && self.source === 'persona') tags.push('<span class="pf-tag src-tag">人设识别</span>');
    if (prof.stance) tags.push(`<span class="pf-tag">${VP.esc(prof.stance)}</span>`);
    const linked = type === 'external' && self.linkContactId
      ? roles.find((r) => r.id === self.linkContactId) : null;

    const relItem = (it) => `<button class="pf-rel" data-pt="${it.peer.type}" data-pid="${VP.esc(it.peer.id)}">
        <i class="rn-dot" style="background:${it.color}"></i>
        <div class="grow">
          <div class="t">${VP.esc(it.peer.name)}<i>${VP.esc(it.label || '未填类型')}</i></div>
          <div class="s">${VP.esc(it.note || '无备注')}</div>
        </div>
        <span class="pf-rel-arrow">›</span>
      </button>`;
    const group = (title, items) => items.length ? `
      <div class="pf-group">
        <div class="pf-group-h">${title}</div>
        ${items.map(relItem).join('')}
      </div>` : '';
    const relHtml = group('双向关系', groups.both) + group('他对别人', groups.out) + group('别人对他', groups.in);
    const relTotal = groups.both.length + groups.out.length + groups.in.length;

    view.innerHTML = `
      <div class="nav">
        <button class="back" data-back>←</button>
        <div class="title left">人物详情</div>
        <button class="act" id="pfEdit">编辑</button>
      </div>
      <div class="body pf">
        <div class="pf-head${type === 'external' ? ' is-ext' : ''}">
          ${type === 'contact' ? VP.avatarHtml(self, 'lg') : ''}
          <div class="pf-id">
            <div class="pf-name">${VP.esc(type === 'contact' ? VP.store.displayName(self) : (self.name || '?'))}</div>
            <div class="pf-sub">${VP.esc(prof.identity || (type === 'external' ? '外部节点' : '未填写身份'))}</div>
            <div class="pf-tags">${tags.join('')}</div>
            ${type === 'external' && self.note ? `<div class="pf-note">${VP.esc(self.note)}</div>` : ''}
            ${type === 'external' ? (linked
              ? `<div class="pf-note">已转为联系人「${VP.esc(linked.name)}」</div>`
              : '<button type="button" class="pf-ext-act" id="pfConvert">转为联系人</button>') : ''}
          </div>
        </div>

        <div class="pf-sec">
          <div class="pf-sec-h"><span>背景档案</span></div>
          <div class="pf-sec-b">
            ${bgHtml}
          </div>
        </div>

        <div class="pf-sec">
          <div class="pf-sec-h">
            <span>关系清单<em class="pf-cnt">${relTotal}</em></span>
            <span class="pf-ops"><button type="button" id="pfAddRel">＋ 添加</button></span>
          </div>
          <div class="pf-sec-b">
            ${relHtml || '<div class="pf-empty">还没有关系记录</div>'}
          </div>
        </div>

        <div class="pf-foot">
          <button type="button" class="pf-locate" id="pfLocate">返回关系图并高亮该人物</button>
        </div>
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();
    view.querySelectorAll('[data-pid]').forEach((b) => {
      b.onclick = () => openProfile(b.dataset.pt, b.dataset.pid);
    });

    const doEdit = () => openProfileEdit(type, id, prof, () => VP.rerender());
    view.querySelector('#pfEdit').onclick = doEdit;

    view.querySelector('#pfAddRel').onclick = () => {
      openRelationDialog({
        a: { type, id }, roles, nodes,
        onSaved: () => VP.rerender()
      });
    };
    view.querySelector('#pfLocate').onclick = () => {
      VP.go('relationnet', { tab: 'graph', focus: id, focusType: type });
    };

    const cv = view.querySelector('#pfConvert');
    if (cv) {
      cv.onclick = () => {
        VP.alert({
          title: '转为联系人',
          okText: '创建并重定向',
          html: `<div class="rn-form">
              <label>姓名</label>
              <input class="inp" id="rnCvName" maxlength="20" value="${VP.esc(self.name)}">
              <label>关系备注</label>
              <input class="inp" id="rnCvNote" maxlength="40" value="${VP.esc(self.note || '')}" placeholder="可选，会写进角色简介">
            </div>
            <div class="rn-form-tip">将在通讯录新建一个 Char 角色，这个外部节点现有的连线与人物档案会自动转过去。</div>`,
          onOk: async () => {
            const name = (document.getElementById('rnCvName').value || '').trim();
            const note = (document.getElementById('rnCvNote').value || '').trim();
            if (!name) { VP.toast('姓名必填', true); return; }
            try {
              const role = await VP.store.createRole({ name, intro: note });
              await VP.store.replaceRelationEndpoint({ type: 'external', id }, { type: 'contact', id: role.id });
              const cur = (await VP.store.listExternalNodes()).find((n) => n.id === id);
              await VP.store.saveExternalNode({ ...(cur || self), linkContactId: role.id });
              await VP.store.moveRelationProfile(id, role.id);
              VP.toast('已转为联系人');
              VP.go('relationProfile', { type: 'contact', id: role.id });
            } catch (e) {
              VP.toast(e.message || '转换失败', true);
            }
          }
        });
      };
    }

    return view;
  }
  VP.registerView('relationProfile', renderRelationProfile);

  /* ================= 档案编辑 ================= */
  const tlRowHtml = (time, text) => `<div class="pf-tl-edit">
      <input class="inp t" data-tl="time" maxlength="20" placeholder="时间" value="${VP.esc(time || '')}">
      <input class="inp" data-tl="text" maxlength="120" placeholder="发生了什么" value="${VP.esc(text || '')}">
      <button type="button" data-tl-del aria-label="删除这条">×</button>
    </div>`;

  function openProfileEdit(type, id, prof, done) {
    const FIELDS = [
      ['identity', '身份', 40, false], ['origin', '出身', 80, true], ['stance', '立场', 40, false],
      ['secret', '秘密', 200, true], ['appearance', '外貌', 200, true], ['note', '备注', 120, true]
    ];
    const rows = FIELDS.map(([k, label, max, multi]) => multi
      ? `<label>${label}</label><textarea class="inp pf-ta" id="pfF_${k}" maxlength="${max}" rows="2">${VP.esc(prof[k] || '')}</textarea>`
      : `<label>${label}</label><input class="inp" id="pfF_${k}" maxlength="${max}" value="${VP.esc(prof[k] || '')}">`
    ).join('');
    const tlRows = (prof.timeline || []).map((t) => tlRowHtml(t.time, t.text)).join('');

    VP.alert({
      title: type === 'external' ? '编辑档案（外部节点）' : '编辑人物档案',
      okText: '保存',
      html: `<div class="rn-form pf-form">
          ${rows}
          <label>时间线</label>
          <div id="pfTlRows">${tlRows}</div>
          <button type="button" class="pf-add-tl" id="pfTlAdd">＋ 添加一条</button>
          <div class="rn-form-tip">字段全部选填，留空即不显示。</div>
        </div>`,
      onOk: async () => {
        const root = document.getElementById('dialogGeneric');
        const patch = {
          timeline: Array.from(root.querySelectorAll('.pf-tl-edit')).map((row) => ({
            time: (row.querySelector('[data-tl="time"]').value || '').trim(),
            text: (row.querySelector('[data-tl="text"]').value || '').trim()
          })).filter((t) => t.time || t.text)
        };
        FIELDS.forEach(([k]) => {
          const el = root.querySelector('#pfF_' + k);
          if (el) patch[k] = el.value || '';
        });
        try {
          await VP.store.saveRelationProfile(id, patch);
          if (done) done();
          VP.toast('档案已保存');
        } catch (e) {
          VP.toast(e.message || '保存失败', true);
        }
      }
    });

    const dlg = document.getElementById('dialogGeneric');
    const tlBox = dlg.querySelector('#pfTlRows');
    dlg.querySelector('#pfTlAdd').onclick = () => {
      tlBox.insertAdjacentHTML('beforeend', tlRowHtml('', ''));
      const inp = tlBox.lastElementChild && tlBox.lastElementChild.querySelector('[data-tl="time"]');
      if (inp) inp.focus();
    };
    tlBox.onclick = (e) => {
      const b = e.target.closest('[data-tl-del]');
      if (b) b.closest('.pf-tl-edit').remove();
    };
  }
})();
