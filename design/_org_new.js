  /* ============ 人设正文「整理字段」· 字段归类重构 ============
     目标：显式标签（冒号 / 空格 / ·分隔）逐条切分 → 短字段精确覆盖、备注独立落位、
     长文本融合追加、剩余正文干净删除已勾选片段；未知标签单次批量语义归类；
     无标签自然语言一次抽取兜底。零配置可用，AI 仅作增强。
     对外保持 VP.personaFields / VP.keywordImport / VP.roleFormUI.openOrganizePanel 兼容。 */
  const LANG_PRESETS_ORG = LANG_PRESETS;
  const ORG_FIELDS = [
    { key: 'name', input: '#fName', label: '名字', kind: 'short',
      words: ['名字', '姓名', '称呼', '角色名'] },
    { key: 'remark', input: '#fRemark', label: '备注', kind: 'short',
      words: ['备注', '备注名', '小名', '外号', '昵称'] },
    { key: 'age', input: '#fAge', label: '年龄', kind: 'short',
      words: ['年龄', '岁数'] },
    { key: 'gender', input: '#fGender', label: '性别', kind: 'short',
      words: ['性别'] },
    { key: 'language', input: '#fLang', label: '语言', kind: 'short',
      words: ['语言', '语种', '使用语言', '使用语种', '母语'] },
    { key: 'appearance', input: '#fLook', label: '外貌', kind: 'long',
      words: ['外貌', '长相', '外表', '外形', '样貌', '容貌', '五官', '身形', '体态', '体型',
        '肤色', '发型', '发色', '眉眼', '眉形', '脸型', '轮廓', '气质', '穿着', '打扮',
        '身材', '个子', '皮肤', '声线', '嗓音'] },
    { key: 'persona', input: '#fPersona', label: '描述/人设', kind: 'long',
      words: ['性格', '身世', '经历', '背景', '职业', '身份', '喜好', '爱好', '习惯',
        '关系', '联系方式', '简介', '介绍', '设定', '人设', '描述', '说明', '特点'] }
  ];
  const ORG_FIELD_MAP = {};
  ORG_FIELDS.forEach(f => f.words.forEach(w => { ORG_FIELD_MAP[w] = f.key; }));
  const ORG_ALL_WORDS = Object.keys(ORG_FIELD_MAP).sort((a, b) => b.length - a.length);
  const ORG_SHORT_KEYS = ORG_FIELDS.filter(f => f.kind === 'short').map(f => f.key);
  const orgFieldOf = (key) => ORG_FIELDS.find(f => f.key === key) || ORG_FIELDS[ORG_FIELDS.length - 1];
  const orgKindOf = (key) => orgFieldOf(key).kind;

  /* 切分边界与片段首尾装饰（沿用既有约定） */
  const ORG_EDGE = /[·•\-—＊*]/;
  const ORG_DECOR = /[ \t\u3000·•\-—–－＊*、，,；;#【\[(（〔<《「『]/;
  const ORG_TAIL = /[ \t\u3000·•\-—–－＊*、，,；;]/;
  const ORG_LEAD = /[\s\u3000、，,；;/|·•*＊#\-—【\[(（〔<《「『>》"'\u201c\u201d]/;
  const ORG_MID = '[ \\t\\u3000*＊\\-•·—=~】\\]\\)）〕>》」』"\'“”]*';
  /* 任意「中文/英文标签 + 冒号」；
     已知字段词 + 空白（无冒号），覆盖「名字 林晚舟 · 年龄 24」格式。 */
  const ORG_COLON_RE = new RegExp('([\\u4e00-\\u9fa5A-Za-z]{2,10})' + ORG_MID + '[：:]', 'g');
  const ORG_SPACE_RE = new RegExp('(' + ORG_ALL_WORDS.join('|') + ')[ \\t\\u3000]+', 'g');
  const ORG_PLACEHOLDERS = ['未填写', '暂无', '无', '略', '待补充', '空'];
  const KW_SHAPE_HINT = /(面相|长相|外貌|外观|样貌|容貌|五官|身形|体态|体型|肤色|发型|发色|眉眼|眉形|眼睛|脸型|轮廓|气质|穿着|打扮|身材|个子|皮肤|声线|嗓音)/;

  function orgCleanValue(v) {
    let t = String(v == null ? '' : v).trim()
      .replace(/^[·•\-—–－＊*、，,；;\s]+/, '')
      .replace(/[·•\-—–－＊*、，,；;\s]+$/, '');
    if (!t) return '';
    const wrap = /^[（(【\[]\s*([\s\S]*?)\s*[）)】\]]$/.exec(t);
    if (wrap) t = wrap[1].trim();
    if (!t || ORG_PLACEHOLDERS.indexOf(t) >= 0) return '';
    if (!t.replace(/[\s·•\-—–－＊*、，,；;。.:：?？!！_【】\[\]（）()]/g, '')) return '';
    return t;
  }

  /* 按字段收窄：返回最终写入输入框的字符串（换行折成空格，保证预览与写入一致） */
  function orgNarrow(key, v) {
    const oneLine = (x) => String(x == null ? '' : x).trim().replace(/[ \t\u3000]*\n[ \t\u3000]*/g, ' ');
    const t = oneLine(v);
    if (!t) return '';
    if (key === 'name' || key === 'remark') {
      if (key === 'remark') return t.slice(0, 60);
      const withEn = /^([^\s（(【\[·•\-—＊*、，,；;：:]+)(\s*)([（(【\[][^）)】\]]*[）)】\]])/.exec(t);
      if (withEn && /[A-Za-z]/.test(withEn[3])) return (withEn[1] + (withEn[2] ? ' ' : '') + withEn[3]).trim();
      const head = /^[^\s（(【\[」』·•\-—＊*、，,；;：:]+/.exec(t);
      return head ? head[0].trim() : '';
    }
    if (key === 'age') {
      const d = t.replace(/[^0-9]/g, '');
      if (!d) return '';
      const n = Number(d);
      return n > 0 ? String(n) : '';
    }
    if (key === 'gender') {
      const head = /^([^\s·•\-—＊*、，,；;。:：]+)/.exec(t);
      const g = head ? head[1] : '';
      return (g === '女' || g === '男' || g === '其他') ? g : '';
    }
    if (key === 'language') return langTrim(t);
    return t;   // appearance / persona：到边界为止的完整内容，不截断
  }

  /* 段落结束位置：后面第一个空行（空行不跨段） */
  function orgParaEnd(text, from) {
    const re = /\n[ \t\u3000]*\n/g;
    re.lastIndex = from;
    const r = re.exec(text);
    return r ? r.index : text.length;
  }

  /* 扫描所有切点：标签起点 + 片段开头的边界符 */
  function orgCuts(text) {
    const cuts = new Set([0, text.length]);
    const labelRanges = [];
    let m;
    ORG_COLON_RE.lastIndex = 0;
    while ((m = ORG_COLON_RE.exec(text))) {
      const i = m.index;
      const prev = i > 0 ? text.charAt(i - 1) : '';
      if (prev && !ORG_LEAD.test(prev)) continue;
      cuts.add(i);
      labelRanges.push([i, ORG_COLON_RE.lastIndex]);
    }
    ORG_SPACE_RE.lastIndex = 0;
    while ((m = ORG_SPACE_RE.exec(text))) {
      const i = m.index;
      const prev = i > 0 ? text.charAt(i - 1) : '';
      if (prev && !ORG_LEAD.test(prev)) continue;
      if (labelRanges.some(r => i >= r[0] && i < r[1])) continue;
      cuts.add(i);
      labelRanges.push([i, ORG_SPACE_RE.lastIndex]);
    }
    const inLabel = (i) => labelRanges.some(r => i >= r[0] && i < r[1]);
    const edgeRe = /[·•\-—＊*]/g;
    edgeRe.lastIndex = 0;
    let lastEdge = -2;
    while ((m = edgeRe.exec(text))) {
      const i = m.index;
      const prev = i > 0 ? text.charAt(i - 1) : '';
      const atStart = !prev || /[\s\u3000、，,；;/|]/.test(prev) || ORG_EDGE.test(prev);
      if (!atStart || inLabel(i)) continue;
      if (i === lastEdge + 1) continue;
      cuts.add(i);
      lastEdge = i;
    }
    return [...cuts].sort((a, b) => a - b);
  }

  /* 逐条切分显式标签片段：每条 {label, before, a, b, span, raw, matched, source}
     片段边界取「下一个切点」或空行，保证同行连续标签各归各、不跨标签吞并。 */
  function orgSegment(raw) {
    const text = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n');
    const cuts = orgCuts(text);
    const nextCut = (from) => {
      for (let k = 0; k < cuts.length; k++) if (cuts[k] > from) return cuts[k];
      return text.length;
    };
    const extendStart = (a) => {
      let i = a;
      while (i > 0 && ORG_DECOR.test(text.charAt(i - 1))) i--;
      return i;
    };
    const extendEnd = (b) => {
      let i = b;
      while (i < text.length && ORG_TAIL.test(text.charAt(i))) {
        if (ORG_EDGE.test(text.charAt(i)) && text.charAt(i - 1) === '\n') break;
        i++;
      }
      return i;
    };
    const ranges = [];
    const addLabel = (re) => {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        const i = m.index;
        const prev = i > 0 ? text.charAt(i - 1) : '';
        if (prev && !ORG_LEAD.test(prev)) continue;
        const label = m[1];
        const vs = re.lastIndex;
        /* 同一位置只保留最早命中的标签 */
        if (ranges.some(r => Math.abs(r.a - i) <= 1)) continue;
        ranges.push({ a: i, label, vs, matched: !!ORG_FIELD_MAP[label] });
      }
    };
    addLabel(ORG_COLON_RE);
    addLabel(ORG_SPACE_RE);
    ranges.sort((x, y) => x.a - y.a);
    const segs = [];
    ranges.forEach(r => {
      const end = Math.min(nextCut(r.vs), orgParaEnd(text, r.vs));
      if (end <= r.vs) return;
      const before = orgCleanValue(text.slice(r.vs, end));
      const a = extendStart(r.a), b = extendEnd(end);
      segs.push({
        label: r.label, before, a, b, span: { a, b },
        matched: r.matched, source: r.vs - r.a > r.label.length ? 'colon' : 'space',
        raw: text.slice(a, end).trim()
          .replace(/^[·•\-—–－＊*、，,；;\s]+/, '')
          .replace(/[·•\-—–－＊*、，,；;\s]+$/, '')
      });
    });
    return { text, cuts, segs };
  }

  /* 合并重叠删除区间，避免重复切字符串 */
  function orgSpans(list) {
    const out = [];
    (list || []).forEach(e => (e.spans || (e.span ? [e.span] : [{ a: e.a, b: e.b }]))
      .forEach(sp => { if (sp && typeof sp.a === 'number') out.push({ a: sp.a, b: sp.b }); }));
    out.sort((x, y) => x.a - y.a);
    const merged = [];
    out.forEach(sp => {
      const last = merged[merged.length - 1];
      if (last && sp.a <= last.b) last.b = Math.max(last.b, sp.b);
      else merged.push({ a: sp.a, b: sp.b });
    });
    return merged;
  }

  /* 按片段区间删除后重排正文：连续空行合并，只剩标点/空白的行清掉 */
  function orgStrip(text, spans) {
    let out = String(text == null ? '' : text);
    (spans || []).slice().sort((x, y) => y.a - x.a).forEach(sp => {
      out = out.slice(0, sp.a) + out.slice(sp.b);
    });
    return out.split('\n')
      .map(l => l
        .replace(/[ \t\u3000]{2,}/g, ' ')
        .replace(/([、，,；;])[ \t\u3000]*(?:[、，,；;][ \t\u3000]*)+/g, '$1')
        .replace(/^[ \t\u3000]+|[ \t\u3000]+$/g, ''))
      .map(l => (/^[、，,；;。:：·•\-—–－＊*_]*$/.test(l) ? '' : l))
      .join('\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
  }

  /* 句子切分 + 融合追加：保留原文 → 合并新信息 → 整句去重 → 理顺语句 */
  function kwNorm(v) {
    return String(v == null ? '' : v)
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t\u3000]*\n[ \t\u3000]*/g, ' ')
      .replace(/[ \t\u3000]{2,}/g, ' ')
      .replace(/^[·•\-—–－＊*、，,；;\s]+/, '')
      .replace(/[·•\-—–－＊*、，,；;\s]+$/, '')
      .trim();
  }
  function kwSentences(v) {
    return kwNorm(v).split(/[。；;!\n]+|[！]+/)
      .map(s => s.trim()).filter(Boolean);
  }
  function kwMerge(existing, incoming) {
    const oldS = kwSentences(existing);
    const newS = kwSentences(incoming);
    const seen = new Set();
    const out = [];
    oldS.concat(newS).forEach(s => {
      const key = s.replace(/[\s]/g, '').replace(/[·•\-—＊*、，,]+$/, '');
      if (!key || seen.has(key)) return;
      seen.add(key);
      out.push(s);
    });
    const body = out.map(s => /[。！!?？]$/.test(s) ? s : s + '。').join('');
    return body || kwNorm(existing) || kwNorm(incoming);
  }

  /* ============ 批量语义归类（单次 AI 调用，失败兜底 persona） ============ */
  let kwClassifySeq = 0;
  const kwClassifyCache = new Map();
  const ORG_AI_KEYS = ORG_FIELDS.map(f => f.key);
  const ORG_AI_SYSTEM = '你是角色资料字段分类器。把给定字段名归类到以下七个字段之一：'
    + 'name=姓名/称呼，remark=备注/外号，age=年龄，gender=性别，language=语言/语种，'
    + 'appearance=可见外貌（五官/身形/发型/穿着/体态/肤色/声线），'
    + 'persona=性格/身世/经历/背景/职业/身份/喜好/关系等其它描述。'
    + '只输出 JSON 数组：[{"label":"原字段名","key":"字段key"}]，不要解释、Markdown 或多余文字。';

  function orgParseAiJson(content, fallbackLabels) {
    const raw = String((content && content.content) || content || '').trim();
    const m = /\[[\s\S]*\]/.exec(raw);
    if (!m) return {};
    try {
      const arr = JSON.parse(m[0]);
      if (!Array.isArray(arr)) return {};
      const map = {};
      arr.forEach(x => {
        if (!x || typeof x !== 'object') return;
        const lb = String(x.label || '').trim();
        const k = String(x.key || '').trim();
        if (lb && ORG_AI_KEYS.indexOf(k) >= 0) map[lb] = k;
      });
      return map;
    } catch (e) { return {}; }
  }

  /* 一次批量提交所有未命中同义词的标签 */
  async function orgClassifyBatch(unknownLabels, roleId) {
    const uniq = [...new Set((unknownLabels || []).map(x => kwNorm(x.label)).filter(Boolean))];
    const out = {};
    if (!uniq.length) return out;
    const pending = uniq.filter(lb => !kwClassifyCache.has(lb));
    if (pending.length) {
      let scheme = null;
      try { scheme = await VP.store.resolveScheme(roleId || null, 'chat'); } catch (e) { scheme = null; }
      let map = {};
      if (scheme) {
        const serial = ++kwClassifySeq;
        void serial;
        try {
          const res = await VP.ai.callChat({
            scheme, aiRoleId: roleId || undefined, aiName: '整理字段归类',
            timeoutMs: 8000, silentFail: true,
            messages: [
              { role: 'system', content: ORG_AI_SYSTEM },
              { role: 'user', content: JSON.stringify(pending.map(lb => ({ label: lb }))) }
            ]
          });
          map = orgParseAiJson(res, pending);
        } catch (e) { map = {}; }
      }
      pending.forEach(lb => kwClassifyCache.set(lb, map[lb] || 'persona'));
    }
    uniq.forEach(lb => { out[lb] = kwClassifyCache.get(lb) || 'persona'; });
    return out;
  }

  /* 兼容旧接口：单条分类 */
  async function kwAiClassify(label, value, roleId) {
    const map = await orgClassifyBatch([{ label }], roleId);
    return map[kwNorm(label)] || 'persona';
  }
  async function kwClassify(label, value, roleId) {
    const l = kwNorm(label);
    if (ORG_FIELD_MAP[l]) return { kind: orgKindOf(ORG_FIELD_MAP[l]), key: ORG_FIELD_MAP[l], by: 'rule' };
    if (KW_SHAPE_HINT.test(l) || KW_SHAPE_HINT.test(kwNorm(value).slice(0, 40))) {
      return { kind: 'long', key: 'appearance', by: 'shape-hint' };
    }
    const k = await kwAiClassify(l, value, roleId);
    return { kind: orgKindOf(k), key: k, by: 'ai' };
  }

  /* 无标签自然语言兜底：一次抽取 7 字段 + rest，失败返回 null */
  const ORG_EXTRACT_SYSTEM = '你是角色资料抽取器。从用户给的自然语言人设中抽取结构化字段，'
    + '只输出一个 JSON 对象，键限定：name,remark,age,gender,language,appearance,persona,rest。'
    + '没有的字段留空字符串；age 只填数字；gender 只填 女/男/其他；rest 是未能归类的原句。'
    + '不要解释、Markdown 或多余文字。';
  async function orgExtractNatural(text, roleId) {
    if (!String(text || '').trim()) return null;
    let scheme = null;
    try { scheme = await VP.store.resolveScheme(roleId || null, 'chat'); } catch (e) { scheme = null; }
    if (!scheme) return null;
    try {
      const res = await VP.ai.callChat({
        scheme, aiRoleId: roleId || undefined, aiName: '整理字段抽取',
        timeoutMs: 8000, silentFail: true,
        messages: [{ role: 'system', content: ORG_EXTRACT_SYSTEM }, { role: 'user', content: kwNorm(text).slice(0, 3000) }]
      });
      const raw = String((res && res.content) || '');
      const m = /\{[\s\S]*\}/.exec(raw);
      if (!m) return null;
      const o = JSON.parse(m[0]);
      if (!o || typeof o !== 'object') return null;
      const out = {};
      ORG_FIELDS.forEach(f => {
        const v = orgNarrow(f.key, orgCleanValue(o[f.key]));
        if (v) out[f.key] = v;
      });
      out.rest = String(o.rest || '').trim();
      return Object.keys(out).length > (out.rest ? 1 : 0) ? out : null;
    } catch (e) { return null; }
  }

  /* 异步解析入口：切分显式标签 → 批量归类 → 生成逐条候选；
     无显式标签时尝试一次自然语言抽取。返回结构与原 orgParse 兼容并扩展。 */
  async function orgParseSemantic(raw, current, roleId) {
    const seg = orgSegment(raw);
    const text = seg.text;
    const unknown = seg.segs.filter(s => !s.matched);
    const aiMap = unknown.length ? await orgClassifyBatch(unknown, roleId) : {};
    const found = seg.segs.map((s, i) => {
      const key = s.matched ? ORG_FIELD_MAP[kwNorm(s.label)] : (aiMap[kwNorm(s.label)] || 'persona');
      const kind = orgKindOf(key);
      const clean = kwNorm(s.before);
      const val = kind === 'short' ? orgNarrow(key, s.before) : clean;
      const write = (key === 'gender' && !val) ? '未填写' : val;
      return {
        i, key, kind, label: s.label, before: s.before, clean,
        value: val, write, empty: !val,
        narrowed: kind === 'short' && !!s.before && s.before !== val && val.length < s.before.length,
        merge: kind === 'long', kindName: kind === 'short' ? 'short' : (key === 'appearance' ? 'shape' : 'desc'),
        dropFromBody: true, by: s.matched ? 'rule' : (aiMap[kwNorm(s.label)] ? 'ai' : 'fallback'),
        source: s.source, raw: s.raw, a: s.a, b: s.b, spans: [s.span], span: s.span
      };
    });
    let extracted = null;
    if (!found.length && text.trim()) extracted = await orgExtractNatural(text, roleId);
    return { text, found, cuts: seg.cuts, segs: seg.segs, extracted, natural: !!extracted };
  }

  /* 兼容旧 orgParse（纯规则，不调 AI） */
  function orgParse(raw) {
    const seg = orgSegment(raw);
    const found = seg.segs.map((s, i) => {
      const key = s.matched ? ORG_FIELD_MAP[kwNorm(s.label)] : 'persona';
      const kind = orgKindOf(key);
      const val = kind === 'short' ? orgNarrow(key, s.before) : kwNorm(s.before);
      return {
        i, key, kind, label: s.label, before: s.before, value: val,
        write: (key === 'gender' && !val) ? '未填写' : val, empty: !val,
        narrowed: kind === 'short' && !!s.before && val.length < s.before.length,
        raw: s.raw, a: s.a, b: s.b, spans: [s.span], span: s.span
      };
    });
    return { text: seg.text, found, hits: seg.segs, cuts: seg.cuts };
  }

  /* 结果汇总：sel 按条目下标；短字段精确覆盖；外貌与人设融合追加；
     人设以「删除所有已勾选片段后的剩余正文」为基底，再并入已勾选描述片段的干净值，
     保证描述类标签不残留、「描述/人设」勾选有明显效果、预览与写回完全一致。 */
  function kwResult(found, current, text, sel, extracted) {
    const chosen = (found || []).filter(e => sel[e.i]);
    const set = {};
    let rest;
    if (extracted) {
      rest = kwMerge(kwNorm(extracted.rest || ''), '');
    } else {
      rest = orgStrip(text, orgSpans(chosen.filter(e => e.span)));
    }
    chosen.forEach(e => {
      if (e.kind === 'short') set[e.key] = e.write;
    });
    const longKeys = ['appearance', 'persona'];
    longKeys.forEach(k => {
      const parts = chosen.filter(e => e.kind === 'long' && e.key === k);
      if (!parts.length) return;
      let v = k === 'appearance'
        ? String((current && current.appearance) || '').trim()
        : rest;
      parts.forEach(e => { v = kwMerge(v, e.clean != null ? e.clean : e.before); });
      set[k] = v;
    });
    if (extracted) {
      ORG_FIELDS.filter(f => f.kind === 'long').forEach(f => {
        if (extracted[f.key] && set[f.key] == null) set[f.key] = kwMerge(rest, extracted[f.key]);
      });
    }
    return { set, rest, chosen };
  }

  /* 整理字段预览面板：左栏逐条片段（可改判字段/改值/勾选）+ 右栏实时剩余正文 */
  async function openOrganizePanel(opt) {
    const busyEl = document.createElement('div');
    busyEl.className = 'pf-org-busy';
    busyEl.textContent = '语义解析中…';
    busyEl.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9999;'
      + 'padding:var(--space-3) var(--space-4);background:rgba(0,0,0,.72);color:#fff;'
      + 'font-size:14px;border-radius:var(--radius-md);box-shadow:0 4px 16px rgba(0,0,0,.2)';
    (document.getElementById('screenRoot') || document.body).appendChild(busyEl);
    let parsed;
    try {
      parsed = await orgParseSemantic(opt.raw, opt.current, opt.roleId);
    } finally {
      if (busyEl.parentNode) busyEl.parentNode.removeChild(busyEl);
    }
    if (!parsed.found.length && !parsed.extracted) {
      VP.toast('未找到可提取的标签；可按「名字：…」格式书写，或直接手动填写', true);
      return;
    }
    /* 自然语言抽取转为逐条条目，无原文片段可删，rest 由抽取结果给出 */
    if (parsed.extracted && !parsed.found.length) {
      const ex = parsed.extracted;
      parsed.found = ORG_FIELDS.filter(f => ex[f.key]).map((f, i) => ({
        i, key: f.key, kind: f.kind, label: '自然语言', before: ex[f.key], clean: ex[f.key],
        value: ex[f.key], write: (f.key === 'gender' && !ex[f.key]) ? '未填写' : ex[f.key],
        empty: !ex[f.key], narrowed: false, merge: f.kind === 'long',
        kindName: f.kind === 'short' ? 'short' : (f.key === 'appearance' ? 'shape' : 'desc'),
        dropFromBody: false, by: 'ai', source: 'natural', raw: ex[f.key], span: null, spans: []
      }));
    }
    const exist = {};
    const sel = {};
    const cur = opt.current || {};
    parsed.found.forEach(e => {
      const v = String(cur[e.key] == null ? '' : cur[e.key]).trim();
      exist[e.key] = ((e.key === 'gender' && v === '未填写') ||
        (e.key === 'language' && v === LANG_DEFAULT)) ? '' : v;
      sel[e.i] = !exist[e.key] && !e.empty;
    });

    const computeResult = () => kwResult(parsed.found, cur, parsed.text, sel, parsed.extracted);
    const host = document.getElementById('screenRoot') || document.body;
    const el = document.createElement('div');
    el.className = 'pf-org';
    el.innerHTML = `
      <div class="pf-org-hd">
        <button class="x" data-x="cancel">取消</button>
        <div class="t">整理字段</div>
        <button class="ok" data-x="ok">确认</button>
      </div>
      <div class="pf-org-tools">
        <span>共 <b>${parsed.found.length}</b> 条${parsed.natural ? ' · 自然语言抽取' : ''}</span>
        <span class="acts"><button type="button" data-x="all">全选</button><button type="button" data-x="none">全不选</button></span>
      </div>
      <div class="pf-org-body">
        <div class="pf-org-col">
          <div class="pf-org-col-hd">识别结果</div>
          <div class="pf-org-list" id="orgLeft"></div>
        </div>
        <div class="pf-org-col">
          <div class="pf-org-col-hd">剩余正文</div>
          <div class="pf-org-rest" id="orgRight"></div>
        </div>
      </div>`;
    const left = el.querySelector('#orgLeft');
    const right = el.querySelector('#orgRight');
    const brief = (s, n) => { const t = String(s || ''); return t.length > n ? t.slice(0, n) + '…' : t; };
    const keyOptions = (k) => ORG_FIELDS.map(f =>
      `<option value="${f.key}"${f.key === k ? ' selected' : ''}>${f.label}</option>`).join('');

    function paintRight() {
      const result = computeResult();
      right.textContent = result.rest || '（正文已全部整理完，删除后为空）';
    }
    function paint() {
      const result = computeResult();
      left.innerHTML = parsed.found.map(e => {
        const on = !!sel[e.i];
        const curVal = e.clean != null ? e.clean : e.value;
        const preview = result.set[e.key] != null && e.kind === 'short' ? result.set[e.key] : curVal;
        const badges = [];
        if (exist[e.key]) badges.push('<span class="pf-org-badge">已有内容</span>');
        if (e.kind === 'long') badges.push('<span class="pf-org-badge is-narrow">融合追加</span>');
        if (e.narrowed) badges.push('<span class="pf-org-badge is-narrow">已收窄</span>');
        if (e.empty) badges.push('<span class="pf-org-badge is-empty">无有效内容</span>');
        if (e.key === 'language' && preview && !langIsPreset(preview)) badges.push('<span class="pf-org-badge is-narrow">自定义</span>');
        return `<div class="pf-org-card${on ? ' is-on' : ''}${exist[e.key] ? ' is-exist' : ''}" data-i="${e.i}">
          <input type="checkbox" data-i="${e.i}"${on ? ' checked' : ''} aria-label="是否整理">
          <div class="pf-org-main">
            <div class="pf-org-k">
              <select class="pf-org-key" data-i="${e.i}" aria-label="目标字段">${keyOptions(e.key)}</select>
              <span class="pf-org-tags">${badges.join('')}</span>
            </div>
            <textarea class="pf-org-edit" data-i="${e.i}" rows="2" placeholder="识别内容">${VP.esc(curVal)}</textarea>
            <div class="pf-org-src">${VP.esc(e.label)} → ${VP.esc(brief(e.raw || e.before, 90))}</div>
          </div>
        </div>`;
      }).join('');
      paintRight();
    }

    function close() {
      document.removeEventListener('keydown', onKey, true);
      if (el.parentNode) el.parentNode.removeChild(el);
    }
    function onKey(ev) { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } }
    function apply() {
      const result = computeResult();
      if (!result.chosen.length) { VP.toast('请至少勾选一个要整理的字段', true); return; }
      const over = result.chosen.filter(e => e.kind === 'short' && exist[e.key]);
      const doIt = () => {
        try { opt.onApply(result.set, result.rest); } catch (err) { console.warn('[persona]', err); }
        close();
      };
      if (over.length) {
        const names = [...new Set(over.map(e => orgFieldOf(e.key).label))].join('、');
        VP.confirm('覆盖已有内容', `「${names}」已有内容，确认用识别结果覆盖？`, doIt);
        return;
      }
      doIt();
    }

    el.addEventListener('change', (ev) => {
      const cb = ev.target.closest('input[type="checkbox"][data-i]');
      if (cb) { sel[Number(cb.dataset.i)] = cb.checked; paint(); return; }
      const sk = ev.target.closest('select.pf-org-key[data-i]');
      if (sk) {
        const e = parsed.found[Number(sk.dataset.i)];
        e.key = sk.value; e.kind = orgKindOf(e.key);
        e.write = e.kind === 'short' ? orgNarrow(e.key, e.before) : e.clean;
        if (e.key === 'gender' && !e.write) e.write = '未填写';
        sel[e.i] = true;
        paint();
      }
    });
    el.addEventListener('input', (ev) => {
      const ta = ev.target.closest('textarea.pf-org-edit[data-i]');
      if (!ta) return;
      const e = parsed.found[Number(ta.dataset.i)];
      e.clean = kwNorm(ta.value);
      e.before = e.clean;
      e.write = e.kind === 'short' ? orgNarrow(e.key, e.clean) : e.clean;
      if (e.key === 'gender' && !e.write) e.write = '未填写';
      e.empty = !e.write;
      sel[e.i] = true;
      const card = ta.closest('.pf-org-card');
      if (card) { card.classList.add('is-on'); const cb = card.querySelector('input[type="checkbox"]'); if (cb) cb.checked = true; }
      paintRight();
    });
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-x]');
      if (!b) return;
      const x = b.dataset.x;
      if (x === 'cancel') close();
      else if (x === 'all') { parsed.found.forEach(e => { sel[e.i] = true; }); paint(); }
      else if (x === 'none') { parsed.found.forEach(e => { sel[e.i] = false; }); paint(); }
      else apply();
    });
    document.addEventListener('keydown', onKey, true);
    host.appendChild(el);
    paint();
    const first = el.querySelector('.pf-org-list input[type="checkbox"]');
    if (first) first.focus();
  }

  /* 供自测 / 其它页面复用 */
  VP.personaFields = { FIELDS: ORG_FIELDS, parse: orgParse, strip: orgStrip, spans: orgSpans,
    cleanValue: orgCleanValue, narrow: orgNarrow, cuts: orgCuts, segment: orgSegment, open: openOrganizePanel };
  VP.keywordImport = {
    classify: kwClassify, classifyAi: kwAiClassify, classifyBatch: orgClassifyBatch,
    extractNatural: orgExtractNatural,
    merge: kwMerge, norm: kwNorm, sentences: kwSentences,
    parse: orgParseSemantic, result: kwResult, shapeHint: KW_SHAPE_HINT
  };
