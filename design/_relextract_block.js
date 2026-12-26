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
  const NAME_STOP = /^(她|他|我|你|谁|自己|唯一|所有|大家|别人|另外|还有|就是|这个|那个|一位|一个|两人|彼此|旧书店|咖啡店|多年|大学|职场|后来|某天|认识|除了|只有)/;
  const BAD_NAME = /(关系|朋友|好友|师徒|家人|亲人|店长|老板|小姐|先生|同学|同事|邻居|恋爱|恋人|未婚|以外|之后|之前|时候|因为|所以|但是|而且|以及|唯一|他们|她们|自己|什么|打工|工作|早逝|冷淡|喜欢|认识|见过|相处|一起|常常|好像|一直|只有|除了|多年|大学|上级|下级|成了|态度)/;
  const NOISE_HEAD = /^(?:是|为|成了|成为|与|和|跟|同|的|了|就|只有|除了|唯一|一位|一个|多年|大学|职场上的|认识的人不多|她|他|我|你|我的|她的|他的|我们|他们|她们|一直|好像|后来|某天|在|从|向|对|把|被|给|及|并|但|而|还|又|也|都|很|最|只|不|没|会|能|要|叫|名为|名叫)+/;
  const TAIL_CUT = /(?:在|曾|是|与|和|跟|同|的|了|也|就|都|很|把|被|给|向|对|为|到|说|来|去|会|能|要|关系|打工|工作|认识|后来|一直|好像|态度|喜欢|帮过|一起|常常|只|不|没|最|还|又|并|但|而|早逝|成了|时|吧|呢|吗|啊|哦|，|。|；|、|：|「|」|"|'|\s)/;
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
    s = s.replace(/^[^\u4e00-\u9fa5A-Za-z]+|[^\u4e00-\u9fa5A-Za-z]+$/g, '');
    if (/^[\u4e00-\u9fa5]{5,}$/.test(s)) s = s.slice(0, 4);
    if (s.length < 2 || s.length > 12) return '';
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
      if (!name || name.length < 2) return;
      hits.push({ name, pos });
    };
    known.forEach(k => {
      let i = src.indexOf(k.name);
      while (i >= 0) { add(k.name, i); i = src.indexOf(k.name, i + k.name.length); }
    });
    const lead = /(?:与|和|跟|同|遇到了|遇见|碰到|认识|关于|提到|叫|名叫|名为|成了|成为)\s*[「『"']?([^\s，,。；;！？!?、：:「」『』"'的]{2,6})/g;
    let m;
    while ((m = lead.exec(src))) {
      const n = cleanName(m[1]);
      if (n) add(n, m.index + m[0].indexOf(m[1]));
    }
    LEX.filter(x => x.kind === 'id').forEach(x => {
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
        && (!r.name || r.name === c.name) && (r.label === c.label || r.fromLabel === c.label));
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
          const pre = cl.text.slice(0, wi);
          const post = cl.text.slice(wi + w.length);
          const pos = cl.start + wi;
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
          /* a/e：关系词后「身份词 + 人名」「叫X」「：X」 */
          let after = post.replace(/^[\s:：]*/, '').replace(/^(?:叫|名叫|名为|是|为)+/, '');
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
          wi = cl.text.indexOf(w, wi + w.length);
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
