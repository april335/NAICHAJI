/* ===== profile.js · Char 个人资料页 + 新增/编辑角色 ===== */
(() => {

  /* ============ 语言选项（编辑页 / 资料页 / 整理字段共用） ============
     下拉五项：四个预设 + 「自定义」模式（原第四项「其他」改为「自定义」）。
     本文件不调用 VP.store.normalizeLanguage / languageOf：它们把未知值归一为「中文」，
     会把自定义语言吞掉。aiRoles.language 存实际值：预设名，或 trim 后 ≤20 字的自定义文本；
     未设置、以及自定义内容为空，一律按「中文」处理。 */
  const LANG_PRESETS = ['中文', '英语', '韩语', '日语'];
  const LANG_CUSTOM = '__vp_lang_custom__';
  const LANG_DEFAULT = '中文';
  const LANG_MAX = 20;
  const langTrim = (v) => String(v == null ? '' : v).trim().slice(0, LANG_MAX);
  const langIsPreset = (v) => LANG_PRESETS.indexOf(v) >= 0;
  /* 角色行里的实际语言值（未设置 = 中文） */
  const langActual = (role) => langTrim(role && role.language) || LANG_DEFAULT;
  /* 编辑页表单读出的实际语言值：预设存预设名，自定义存输入内容，空 = 中文 */
  const langFormValue = (sel, custom) => {
    const v = String((sel && sel.value) || '');
    if (v === LANG_CUSTOM) return langTrim(custom && custom.value) || LANG_DEFAULT;
    return langIsPreset(v) ? v : LANG_DEFAULT;
  };
  /* 资料页只读展示翻译形式：不用 VP.langDisplay.labelOf（内部 isChinese 会把未知语言
     归一成中文），直接按实际语言判断后取选项文案 */
  const langDisplayLabel = (role) => {
    const k = VP.langDisplay.of(role);
    const o = VP.langDisplay.OPTIONS.find(x => x.key === k);
    return o ? o.label : '';
  };

  /* ============ 人设正文「整理字段」· 字段归类重构 ============
     目标：显式标签（冒号 / 空格 / ·分隔）逐条切分 → 短字段精确覆盖、备注独立落位、
     长文本融合追加、剩余正文干净删除已勾选片段；未知标签单次批量语义归类；
     无标签自然语言一次抽取兜底。零配置可用，AI 仅作增强。
     对外保持 VP.personaFields / VP.keywordImport / VP.roleFormUI.openOrganizePanel 兼容。 */
  const LANG_PRESETS_ORG = LANG_PRESETS;
  const ORG_FIELDS = [
    { key: 'name', input: '#fName', label: '名字', kind: 'short',
      words: ['名字', '姓名', '称呼', '角色名', '本名', '全名', '姓名名'] },
    { key: 'remark', input: '#fRemark', label: '备注', kind: 'short',
      words: ['备注', '备注名', '小名', '外号', '昵称', '别名', '代号', '爱称', '简称'] },
    { key: 'age', input: '#fAge', label: '年龄', kind: 'short',
      words: ['年龄', '岁数', '年纪'] },
    { key: 'gender', input: '#fGender', label: '性别', kind: 'short',
      words: ['性别'] },
    { key: 'language', input: '#fLang', label: '语言', kind: 'short',
      words: ['语言', '语种', '使用语言', '使用语种', '母语', '说话语言', '交流语言'] },
    { key: 'appearance', input: '#fLook', label: '外貌', kind: 'long',
      words: ['外貌', '长相', '外表', '外形', '样貌', '容貌', '五官', '身形', '体态', '体型',
        '肤色', '发型', '发色', '眉眼', '眉形', '脸型', '轮廓', '气质', '穿着', '打扮',
        '身材', '个子', '皮肤', '声线', '嗓音', '身高', '体重', '衣着', '服装', '装扮',
        '妆容', '声音', '穿着风格', '形象', '外观', '外貌特征'] },
    { key: 'persona', input: '#fPersona', label: '描述/人设', kind: 'long',
      words: ['性格', '身世', '经历', '背景', '职业', '身份', '喜好', '爱好', '习惯',
        '关系', '联系方式', '简介', '介绍', '设定', '人设', '描述', '说明', '特点',
        '生日', '出生', '住址', '住所', '居住', '所在地', '地址', '厌恶', '讨厌', '口头禅',
        '说话方式', '性格特点', '家庭', '家人', '过去', '秘密', '目标', '愿望', '兴趣',
        '特长', '弱点', '恋爱观', '关系网', '人际关系', '人物关系', '工作', '职业身份',
        '性格特征', '人物设定', '角色设定', '补充', '备注说明'] }
  ];
  const ORG_FIELD_MAP = {};
  ORG_FIELDS.forEach(f => f.words.forEach(w => { ORG_FIELD_MAP[w] = f.key; }));
  const ORG_ALL_WORDS = Object.keys(ORG_FIELD_MAP).sort((a, b) => b.length - a.length);
  const ORG_SHORT_KEYS = ORG_FIELDS.filter(f => f.kind === 'short').map(f => f.key);
  /* 标签 → 字段 的本地学习表：用户整理时改判一次，之后同类标签自动命中并标「学习命中」 */
  const ORG_LEARN_KEY = 'vp.org.fieldLearn';
  const ORG_LEARN_MAX = 200;
  function orgReadLearn() {
    try {
      const o = JSON.parse(localStorage.getItem(ORG_LEARN_KEY) || '{}');
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (e) { return {}; }
  }
  function orgWriteLearn(o) {
    try { localStorage.setItem(ORG_LEARN_KEY, JSON.stringify(o)); } catch (e) { /* 忽略 */ }
  }
  function orgLearnLabel(label, key, origKey) {
    const l = kwNorm(label);
    if (!l || !ORG_FIELD_MAP[key] && !ORG_FIELDS.some(f => f.key === key)) return;
    const o = orgReadLearn();
    if (origKey && key === origKey) delete o[l];
    else o[l] = key;
    const keys = Object.keys(o);
    if (keys.length > ORG_LEARN_MAX) keys.slice(0, keys.length - ORG_LEARN_MAX).forEach(k => delete o[k]);
    orgWriteLearn(o);
  }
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
      /* 姓名允许保留中点（如「林澄·苏」「安娜·李」），只按空白/括号/标点收尾 */
      const withEn = /^([^\s（(【\[•\-—＊*、，,；;：:]+)(\s*)([（(【\[][^）)】\]]*[）)】\]])/.exec(t);
      if (withEn && /[A-Za-z]/.test(withEn[3])) return (withEn[1] + (withEn[2] ? ' ' : '') + withEn[3]).trim();
      const head = /^[^\s（(【\[」』•\-—＊*、，,；;：:]+/.exec(t);
      if (!head) return '';
      return head[0].replace(/·+/g, '·').replace(/^·|·$/g, '').trim();
    }
    if (key === 'age') {
      /* 优先取「N岁」中的 N；否则取第一个独立数字，避免把括号里的出生年份拼进来（24岁（1998年生）→ 24） */
      const sui = /(?:^|[^\d])(\d{1,4})\s*(?:周)?岁/.exec(t);
      const num = /(?:^|[^\d])(\d+)/.exec(t);
      const hit = sui ? sui[1] : (num ? num[1] : '');
      return hit && Number(hit) > 0 ? String(Number(hit)) : '';
    }
    if (key === 'gender') {
      const head = /^([^\s·•\-—＊*、，,；;。:：]+)/.exec(t);
      const g = head ? head[1] : '';
      if (/^女/.test(g)) return '女';
      if (/^男/.test(g)) return '男';
      if (/^(?:其他|其它|非二元|中性|无性别)/.test(g)) return '其他';
      return '';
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
    const learned = orgReadLearn();
    /* 已学习过的标签直接命中，不再送给 AI */
    const unknown = seg.segs.filter(s => !s.matched && !learned[kwNorm(s.label)]);
    const aiMap = unknown.length ? await orgClassifyBatch(unknown, roleId) : {};
    let found = seg.segs.map((s, i) => {
      const lbl = kwNorm(s.label);
      const learnedKey = !s.matched && !aiMap[lbl] ? (learned[lbl] || '') : '';
      const key = s.matched ? ORG_FIELD_MAP[lbl] : (aiMap[lbl] || learnedKey || 'persona');
      const kind = orgKindOf(key);
      const clean = kwNorm(s.before);
      const val = kind === 'short' ? orgNarrow(key, s.before) : clean;
      const write = (key === 'gender' && !val) ? '未填写' : val;
      return {
        i, key, kind, label: s.label, before: s.before, clean,
        value: val, write, empty: !val,
        narrowed: kind === 'short' && !!s.before && s.before !== val && val.length < s.before.length,
        merge: kind === 'long', kindName: kind === 'short' ? 'short' : (key === 'appearance' ? 'shape' : 'desc'),
        dropFromBody: true, by: s.matched ? 'rule' : (aiMap[lbl] ? 'ai' : (learnedKey ? 'learned' : 'fallback')),
        source: s.source, raw: s.raw, a: s.a, b: s.b, spans: [s.span], span: s.span
      };
    });
    let extracted = null;
    if (!found.length && text.trim()) extracted = await orgExtractNatural(text, roleId);
    if (extracted) {
      /* 自然语言抽取同样转成逐条候选，供面板勾选/改判/编辑，且与 kwResult 共用一套数据 */
      found = ORG_FIELDS.filter(f => extracted[f.key]).map((f, i) => ({
        i, key: f.key, kind: f.kind, label: '自然语言', before: extracted[f.key], clean: extracted[f.key],
        value: extracted[f.key], write: (f.key === 'gender' && !extracted[f.key]) ? '未填写' : extracted[f.key],
        empty: !extracted[f.key], narrowed: false, merge: f.kind === 'long',
        kindName: f.kind === 'short' ? 'short' : (f.key === 'appearance' ? 'shape' : 'desc'),
        dropFromBody: false, by: 'ai', source: 'natural', raw: extracted[f.key], span: null, spans: []
      }));
    }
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
    const exist = {};
    const sel = {};
    const cur = opt.current || {};
    parsed.found.forEach(e => {
      e.origKey = e.key;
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
        if (e.by === 'learned') badges.push('<span class="pf-org-badge is-narrow">学习命中</span>');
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
        e.by = 'user';
        /* 记下用户的改判，下次同一标签直接命中（改回初始字段则取消学习） */
        if (e.origKey) orgLearnLabel(e.label, e.key, e.origKey);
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

  /* ============ 个人资料页（查看模式） ============ */
  async function renderProfile(params) {
    const roleId = params.roleId;
    const role = await VP.store.getRole(roleId);
    if (!role) { VP.toast('角色不存在', true); return VP.h('view', 'div'); }

    const [schemes, mem, rels, allRoles, activeBooks] = await Promise.all([
      VP.store.listSchemes(), VP.store.getMemory(roleId),
      VP.store.listRelations(), VP.store.listRoles(), VP.store.effectiveRules(roleId)
    ]);
    const chatScheme = schemes.find(s => s.id === role.chatApiSchemeId);
    const imgScheme = schemes.find(s => s.id === role.imageApiSchemeId);
    /* 回复设置（独立 aiReplyConfig 表，未保存过 = 未配置）：
       入口摘要同时体现「回复方式」与「长度限制」，不用进页面就能看出一半信息。 */
    const replyLen = VP.replyCfg ? await VP.replyCfg.loadConfig(roleId) : null;
    const replyModeText = !replyLen ? ''
      : (replyLen.replyMode === 'merge' ? `合并 ${replyLen.replyCoalesceDelay}s` : '即时回复');
    const replyLenText = !replyLen ? '未配置'
      : (!replyLen.enabled ? `${replyModeText} · 原始长度`
        : `${replyModeText} · ≤${replyLen.maxChars || '不限'}字 / ${replyLen.maxSentences || '不限'}句${replyLen.defaults ? '（默认值，未保存）' : ''}`);
    const statusText = { draft: '草稿', unMeet: '已保存 · 未初遇', met: '已触发初遇' }[role.roleStatus] || role.roleStatus;
    /* 备注：只取 remark 字段本身（不兜底姓名），空值展示「未填写」。
       与「编辑资料」页的备注输入框共用同一个字段，不另存副本。 */
    const remarkText = String(role.remark == null ? '' : role.remark).trim();
    /* 生图参考配置：单会话隔离，读写 chat_setting_{roleId}（单聊会话 id 即角色 id）。
       refImage 为空串代表无图；refWeight 限定 0.1~1.0，缺省 0.6。 */
    const refCfg = VP.chatSetting(roleId);
    const refImage = String(refCfg.refImage || '');
    const refEnabled = refCfg.refEnabled === true;
    const refWeightRaw = Number(refCfg.refWeight);
    const refWeight = (isFinite(refWeightRaw) && refWeightRaw >= 0.1 && refWeightRaw <= 1)
      ? Math.round(refWeightRaw * 10) / 10 : 0.6;
    /* AI自动生图：单会话开关，缺省开启（老会话没有该字段时按 true 处理） */
    const autoImage = refCfg.autoImage !== false;
    /* 排查用：每次进详情页实际读到的会话配置（与 flow.js 读取同一个 key） */
    console.info('[生图] 详情页读取会话配置', {
      chatId: roleId,
      storageKey: 'chat_setting_' + roleId,
      refEnabled,
      hasRefImage: !!refImage,
      refWeight,
      autoImage
    });
    /* 年龄：字段可能是数字或字符串；空 / 0 / 非数字一律视为未填写。
       0 不作为有效年龄，因此不再出现「0 岁」；展示统一按「24 岁」格式。 */
    const ageText = (() => {
      const raw = String(role.age == null ? '' : role.age).trim();
      if (!raw) return '';
      const n = Number(raw);
      if (isNaN(n) || n <= 0) return '';
      return (raw + ' 岁');
    })();
    /* 性别：女 / 男 / 其他 为有效值；空或「未填写」一律按未填写渲染 */
    const genderText = (() => {
      const g = String(role.gender == null ? '' : role.gender).trim();
      return (g === '女' || g === '男' || g === '其他') ? g : '';
    })();
    /* 语言：显示 aiRoles.language 里的实际值（自定义语言原样展示），未设置显示「中文」；
       不再走 VP.store.languageOf（会把非预设值归一成中文） */
    const langText = langActual(role);
    /* 你的身份：当前 Chat 绑定的身份名（masks + bindings）。未绑定时显示默认身份并标注，
       点击行进入两段式绑定弹窗（弹窗里默认选中默认身份，可直接填相识经过）。 */
    let yourIdentity = '未设置';
    let identityBound = false;
    if (VP.identity && typeof VP.identity.currentBinding === 'function') {
      try {
        const cur = await VP.identity.currentBinding(roleId, VP.space ? VP.space.get() : 'main');
        if (cur && cur.mask) {
          yourIdentity = String(cur.mask.name || '').trim() || '未设置';
          identityBound = true;
        } else if (typeof VP.identity.defaultMask === 'function') {
          const def = await VP.identity.defaultMask();
          const nm = def ? String(def.name || '').trim() : '';
          if (nm) yourIdentity = nm + '（默认，未绑定）';
        }
      } catch (e) { /* 读档失败按未设置显示，不影响资料页 */ }
    }
    const friends = rels.filter(r => r.relationStatus === 'active' &&
      (r.aiRoleAId === roleId || r.aiRoleBId === roleId))
      .map(r => allRoles.find(x => x.id === (r.aiRoleAId === roleId ? r.aiRoleBId : r.aiRoleAId)))
      .filter(Boolean);
    /* 好友来源标签：读取与当前角色相连的生效关系行 friendOrigin，仅做只读展示 */
    const friendSrcHit = rels.find(r => r.relationStatus === 'active'
      && (r.aiRoleAId === roleId || r.aiRoleBId === roleId)
      && VP.friendSrc.label(r.friendOrigin));
    const friendSrcLabel = friendSrcHit ? VP.friendSrc.label(friendSrcHit.friendOrigin) : '';
    /* 通讯分身 · 自主掉马只读状态与线索（无任何手动揭穿入口） */
    const altCfg = VP.altSpace ? await VP.altSpace.getConfig(roleId) : null;
    const altStateLabel = { unknown: '未起疑', suspicious: '起疑中', realized: '已认出' }[(altCfg && altCfg.state) || 'unknown'];
    const altStateChip = { unknown: '', suspicious: 'amber', realized: 'green' }[(altCfg && altCfg.state) || 'unknown'];
    const altClueRows = (altCfg && altCfg.clues || []).slice(-5).reverse();

    /* 关系网识别：本地规则扫角色设定，只产出候选与正文高亮，不自动写库 */
    let rnCands = [];
    if (VP.relDetect) {
      /* 资料页用规则 + 缓存结果（不阻塞在 AI 上）；完整 AI 抽取在确认页执行 */
      try { rnCands = await VP.relDetect.detectRole(role, roleId, { ai: false }); } catch (e) { rnCands = []; }
    }
    const personaHtml = VP.relDetect
      ? VP.relDetect.highlightPersona(role.persona || '', rnCands)
      : VP.esc(role.persona || '');
    let rnHidden = false;
    try { rnHidden = localStorage.getItem('vp.rn.detect.hide.' + roleId) === '1'; } catch (e) { /* 忽略 */ }
    const rnExistCnt = rnCands.filter((c) => c.exists).length;

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">详细资料</div></div>
      <div class="body">
        <div class="vcard vcard-hero">
          <div class="hero-avatar">${VP.avatarHtml(role, 'lg')}</div>
          <div class="hero-lines">
            <div class="hero-name-line" id="rowEdit" title="进入编辑" style="cursor:pointer">
              <div class="hero-name-static">${VP.esc(role.name || '未命名角色')}</div>
              <span class="hero-name-edit">›</span>
              <button class="hero-ref-btn" id="btnAvatarRef" type="button">将头像设为参考图</button>
            </div>
            <div class="hero-remark-static${remarkText ? '' : ' is-empty'}" id="rowRemark" style="cursor:pointer">${remarkText
              ? `<span class="hero-remark-label">备注</span><span class="hero-remark-sep">·</span><span class="hero-remark-value">${VP.esc(remarkText)}</span>`
              : '<span class="hero-remark-label">备注</span>'}</div>
            <div class="hero-status-line"><div class="hero-status">${VP.esc(statusText)}</div>${friendSrcLabel ? `<span class="friend-src-tag">${VP.esc(friendSrcLabel)}</span>` : ''}</div>
          </div>
        </div>
        ${VP.altSpace ? `<div class="vgroup-hd">双号认知 · 自主掉马</div>
        <div class="vcard" id="altMindCard">
          <div class="vrow is-kv"><div class="vr-k">状态 <span class="chip ${altStateChip}">${altStateLabel}</span></div>
            <div class="vr-v">线索 ${(altCfg && altCfg.clues || []).length} 条 · 只读</div></div>
          <div class="vrow is-kv"><div class="vr-k">敏感度</div><div class="vr-v" style="display:flex;gap:6px;justify-content:flex-end;max-width:none">
            ${Object.keys(VP.altSpace.SENS).map(k => `<button class="btn sm ${(altCfg && altCfg.sensitivity) === k ? 'primary' : ''}" type="button" data-alt-sens="${k}">${VP.altSpace.SENS[k].label}</button>`).join('')}
          </div></div>
          <div class="vrow is-kv"><div class="vr-k">允许自行认出</div><div class="vr-v" style="display:flex;justify-content:flex-end;max-width:none">
            <button class="switch ${altCfg && altCfg.allowSelfReveal !== false ? 'on' : ''}" type="button" id="altAllow"></button>
          </div></div>
          <div class="vcard-body" style="padding:4px 12px 10px">
            ${altClueRows.length
              ? altClueRows.map(c => `<div style="font-size:12px;color:var(--ink-2);padding:3px 0">· ${VP.esc(c.desc || '')} <span style="color:var(--ink-3)">+${Number(c.weight) || 1}</span></div>`).join('')
              : '<div class="v-empty">还没有命中两号重合的细节</div>'}
          </div>
          <div style="padding:0 12px 12px;text-align:right"><button class="btn sm" type="button" id="altClear">清空线索记录</button></div>
        </div>` : ''}
        <div class="vcard">
          <div class="vrow"><div class="vr-k">性别</div><div class="vr-v">${genderText ? VP.esc(genderText) : '<span class="v-empty">未填写</span>'}</div></div>
          <div class="vrow"><div class="vr-k">年龄</div><div class="vr-v">${ageText ? VP.esc(ageText) : '<span class="v-empty">未填写</span>'}</div></div>
          <div class="vrow"><div class="vr-k">语言</div><div class="vr-v">${VP.esc(langText)}</div></div>
          <div class="vrow"><div class="vr-k">翻译形式</div><div class="vr-v">${langText === LANG_DEFAULT ? '<span class="v-empty">不生效</span>' : VP.esc(langDisplayLabel(role))}</div></div>
          <div class="vrow" id="rowYourIdentity" style="cursor:pointer"><div class="vr-k">你的身份</div><div class="vr-v">${VP.esc(yourIdentity)} ›</div></div>
        </div>
        <div class="vgroup-hd">外貌</div>
        <div class="vcard"><div class="vcard-text${role.appearance ? '' : ' is-empty'}">${role.appearance ? VP.esc(role.appearance) : '未填写'}</div></div>
        <div class="vgroup-hd">生图设置</div>
        <div class="vcard" id="refCard">
          <div class="hd">生图参考配置</div>
          <div class="ref-body">
            <div class="ref-thumb${refImage ? ' is-on' : ''}" id="refThumb" title="点击上传图片">
              ${refImage ? `<img id="refImg" src="${VP.esc(refImage)}" alt="">` : '<img id="refImg" alt="" hidden>'}
              <span class="ref-thumb-empty" id="refEmpty"${refImage ? ' hidden' : ''}>点击上传图片</span>
            </div>
            <div class="ref-side">
              <div class="ref-sw-row"><span>启用参考图</span>
                <button class="switch${refEnabled ? ' on' : ''}" id="swRef" type="button"></button>
              </div>
              <div class="ref-links">
                <button class="ref-link" id="btnRefUpload" type="button">上传图片</button>
                <span class="ref-sep">｜</span>
                <button class="ref-link${refImage ? '' : ' is-off'}" id="btnRefClear" type="button">清除</button>
              </div>
            </div>
          </div>
          <div class="ref-weight">
            <span class="ref-weight-k">参考权重</span>
            <input type="range" class="ref-range" id="refWeight" min="0.1" max="1" step="0.1" value="${refWeight.toFixed(1)}">
            <span class="ref-weight-v" id="refWeightVal">${refWeight.toFixed(1)}</span>
          </div>
        </div>
        <div class="vcard" id="autoImgCard">
          <div class="vrow">
            <div class="vr-k">AI自动生图</div>
            <button class="switch${autoImage ? ' on' : ''}" id="swAutoImg" type="button"></button>
          </div>
          <div class="auto-img-tip">开启：AI 回复里的 IMAGE: 标记会自动调用生图 API 并发出图片；关闭：即使返回 IMAGE: 文本也不触发生图，按原文显示。</div>
        </div>
        <div class="vgroup-hd">记忆与上下文设置</div>
        <div class="vcard">
          <div class="vrow is-kv"><div class="vr-k">记忆</div><div class="vr-v"><span class="chip">${(() => {
            const list = Array.isArray(mem && mem.summaryList) ? mem.summaryList : [];
            const chars = list.reduce((n, x) => n + String(x.text || x.content || '').length, 0);
            return list.length ? `${list.length} 条 · 约 ${chars} 字` : '空';
          })()}</span></div></div>
        </div>
        <div class="vcard">
          <div class="vrow is-kv"><div class="vr-k">世界书</div><div class="vr-v" style="display:flex;justify-content:space-between;align-items:center">
            <span>${role.worldTreeEnabled === false ? '已关闭，全部不注入' : '生效 ' + activeBooks.length + ' 本'}</span>
            <button class="switch ${role.worldTreeEnabled !== false ? 'on' : ''}" id="swTree"></button>
          </div></div>
          <div class="vrow is-kv"><div class="vr-k">对话 API</div><div class="vr-v">${chatScheme ? VP.esc(chatScheme.schemeName) : '跟随全局默认'} ›</div></div>
          <div class="vrow is-kv"><div class="vr-k">生图 API</div><div class="vr-v">${imgScheme ? VP.esc(imgScheme.schemeName) : '未绑定 · 场景文字占位'} ›</div></div>
          <div class="vrow is-kv"><div class="vr-k">朋友圈</div><div class="vr-v" style="display:flex;justify-content:space-between;align-items:center">
            <span style="font-size:12.5px;color:#5b626b">${role.momentAutoPublish ? '自动发布已开启' : '仅手动触发'}</span>
            <button class="switch ${role.momentAutoPublish ? 'on' : ''}" id="swAuto"></button>
          </div></div>
          <div class="vrow is-kv" id="rowReplyLen" style="cursor:pointer">
            <div class="vr-k">回复设置</div>
            <div class="vr-v"><span style="font-size:12.5px;color:#5b626b">${VP.esc(replyLenText)}</span> ›</div>
          </div>
        </div>
        <div class="vgroup-hd">角色设定</div>
        <div class="vcard">
          ${role.persona
            ? `<div class="persona-wrap">
                 <div class="persona-box" id="personaBox">${personaHtml}</div>
                 <div class="persona-fade" id="personaFade" hidden></div>
               </div>
               <button class="persona-more" id="personaMore" hidden>展开查看全文</button>`
            : '<div class="vcard-text is-empty">未填写</div>'}
        </div>
        ${!rnHidden ? `
        <div class="vgroup-hd">关系网</div>
        <div class="vcard rn-detect-card">
          <div class="detect-hd">
            <div class="ico">✦</div>
            <div class="tt"><b>从角色设定识别</b><span>${role.persona ? '扫描人设中的人物与关系描述' : '角色设定为空，可直接新建人物或粘贴识别'}</span></div>
            <span class="badge">${rnCands.length ? '扫到 ' + rnCands.length + ' 位' : '可识别'}</span>
          </div>
          ${rnCands.length ? `<div class="detect-stat"><span>人物 <b>${rnCands.length} 位</b></span><span>关系 <b>${rnCands.length} 条</b></span><span>已在关系网 <b>${rnExistCnt} 条</b></span></div>` : ''}
          <div class="btns" style="padding-top:10px"><button class="btn primary block" id="btnRnDetect">识别并导入关系网</button></div>
          <div class="btns"><button class="btn" id="btnRnNewPerson" style="flex:1">新建关系网人物</button><button class="btn" id="btnRnDetectClose" style="flex:1">关闭提示</button></div>
          <div class="detect-hint">识别结果会先列出供你确认，不会直接改动关系网。</div>
        </div>` : ''}
        <div class="vcard">
          <div class="vrow is-kv"><div class="vr-k">初遇开场白</div><div class="vr-v" style="display:flex;justify-content:space-between;align-items:center">
            <span style="font-size:12.5px;color:#5b626b">${role.enableOpening ? '已启用，进入会话自动发送' : '未启用，空会话由用户先说'}</span>
            <button class="switch ${role.enableOpening ? 'on' : ''}" id="swOpening"></button>
          </div></div>
          ${role.enableOpening && role.openingScript ? `<div class="vrow is-kv"><div class="vr-v" style="color:#40464d;line-height:1.65">${VP.esc(role.openingScript)}</div></div>` : ''}
        </div>
        <div class="vgroup-hd">好友关系</div>
        <div class="vcard">
          <div class="hd">好友 · 已互相介绍 ${friends.length} 位</div>
          ${friends.length ? friends.map(f => `
            <div class="vrow is-kv" data-friend="${f.id}" style="cursor:pointer">
              <div class="vr-v" style="display:flex;align-items:center;gap:10px">${VP.avatarHtml(f, 'sm')}<span style="flex:1">${VP.esc(VP.store.displayName(f))}</span><span class="chip green">互为好友</span></div>
            </div>`).join('') : '<div class="vrow is-kv"><div class="vr-v" style="color:#9aa1a9">还没有认识其他 Char，点下方推名片开始介绍</div></div>'}
          <div class="btns" style="padding-top:6px"><button class="btn block" id="btnIntro">介绍给其他 Char（推名片）</button></div>
        </div>
        <div class="vcard group-actions">
          <div class="btns">
            <button class="btn primary" id="btnChat">发消息</button>
            <button class="btn" id="btnEdit">编辑</button>
            <button class="btn" id="btnCopy">复制</button>
            <button class="btn danger" id="btnDel">删除角色</button>
          </div>
          <div class="btns">
            <button class="btn" id="btnExport">导出角色 JSON</button>
            <button class="btn" id="btnImport">导入角色 JSON</button>
          </div>
        </div>
        <div class="note">详细资料只在个人资料页展示，通讯录列表不展示。</div>
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();
    const btnRnDetect = view.querySelector('#btnRnDetect');
    if (btnRnDetect) btnRnDetect.onclick = () => VP.go('relationDetect', { roleId });
    const btnRnNewPerson = view.querySelector('#btnRnNewPerson');
    if (btnRnNewPerson && VP.relDetect) btnRnNewPerson.onclick = () => VP.relDetect.openNewPersonDialog(() => VP.rerender());
    const btnRnDetectClose = view.querySelector('#btnRnDetectClose');
    if (btnRnDetectClose) btnRnDetectClose.onclick = () => {
      try { localStorage.setItem('vp.rn.detect.hide.' + roleId, '1'); } catch (e) { /* 忽略 */ }
      VP.rerender();
    };
    /* 资料页大头像 → 该 Chat 的朋友圈筛选流 */
    const heroAv = view.querySelector('.hero-avatar .avatar');
    if (heroAv) { heroAv.style.cursor = 'pointer'; heroAv.onclick = () => VP.go('moments', { roleId }); }
    /* 双号认知：敏感度 / 允许自行认出 / 清空线索维护项（均不触发手动掉马） */
    const altCard = view.querySelector('#altMindCard');
    if (altCard && VP.altSpace) {
      altCard.querySelectorAll('[data-alt-sens]').forEach(b => {
        b.onclick = async () => {
          try {
            await VP.altSpace.setSensitivity(roleId, b.dataset.altSens);
            VP.toast('敏感度已更新');
            VP.rerender();
          } catch (e) { VP.toast(e.message || '保存失败', true); }
        };
      });
      const allow = altCard.querySelector('#altAllow');
      if (allow) allow.onclick = async () => {
        const on = allow.classList.toggle('on');
        try { await VP.altSpace.setAllowSelfReveal(roleId, on); VP.toast('已更新'); }
        catch (e) { VP.toast(e.message || '保存失败', true); }
      };
      const clearBtn = altCard.querySelector('#altClear');
      if (clearBtn) clearBtn.onclick = () => {
        VP.confirm('清空线索记录', '仅清除已命中的线索与认知状态，不触发剧情，也不删除任何聊天或记忆。', async () => {
          try { await VP.altSpace.clearClues(roleId); VP.toast('线索已清空'); VP.rerender(); }
          catch (e) { VP.toast(e.message || '清空失败', true); }
        });
      };
    }
    /* 「你的身份」：打开两段式绑定弹窗（上半选身份，下半填该 Chat 专属内容） */
    const identityRow = view.querySelector('#rowYourIdentity');
    if (identityRow) identityRow.onclick = () => {
      if (VP.identity && VP.identity.openBindDialog) VP.identity.openBindDialog(roleId);
      else VP.toast('身份模块未加载', true);
    };
    view.querySelectorAll('[data-friend]').forEach(el => {
      el.onclick = () => VP.go('profile', { roleId: el.dataset.friend });
      /* 好友行里的头像单独进入朋友圈筛选流 */
      const av = el.querySelector('.avatar');
      if (av) av.onclick = (e) => { e.stopPropagation(); VP.go('moments', { roleId: el.dataset.friend }); };
    });

    /* 人设正文：固定高度上限（160px）框内滚动；渐隐遮罩只在内容超出时显示，滚到底自动隐藏 */
    /* 人设正文：默认 160px 框内滚动；内容超出时底部渐隐 + 「展开查看全文」，
       展开后看全文、按钮变「收起」，收起回到框内滚动并从顶部开始。 */
    const pbox = view.querySelector('#personaBox');
    const pfade = view.querySelector('#personaFade');
    const pmore = view.querySelector('#personaMore');
    let pOpen = false, pOver = false;
    if (pbox && pfade) {
      const paintPersona = () => {
        if (!pOpen) pOver = pbox.scrollHeight > pbox.clientHeight + 4;
        if (pmore) {
          pmore.hidden = !pOver;
          pmore.textContent = pOpen ? '收起' : '展开查看全文';
        }
        pfade.hidden = pOpen || !pOver
          || pbox.scrollTop + pbox.clientHeight >= pbox.scrollHeight - 4;
      };
      requestAnimationFrame(paintPersona);
      pbox.addEventListener('scroll', paintPersona, { passive: true });
      if (pmore) pmore.onclick = () => {
        pOpen = !pOpen;
        pbox.classList.toggle('is-open', pOpen);
        if (!pOpen) pbox.scrollTop = 0;
        paintPersona();
      };
    }

    /* ===== 生图参考配置（单会话隔离：只读写 chat_setting_{roleId}）=====
       头像按钮只把角色头像复制进 refImage，不改角色本身的 avatar，也不自动开启开关；
       清除只清 refImage，不动头像与开关；权重拖动即时落库。 */
    const refState = { image: refImage, enabled: refEnabled, weight: refWeight };
    const refThumb = view.querySelector('#refThumb');
    const refImgEl = view.querySelector('#refImg');
    const refEmptyEl = view.querySelector('#refEmpty');
    const swRef = view.querySelector('#swRef');
    const refRange = view.querySelector('#refWeight');
    const refVal = view.querySelector('#refWeightVal');
    const btnRefClear = view.querySelector('#btnRefClear');
    const saveRef = () => VP.saveChatSetting(roleId, {
      refImage: refState.image, refEnabled: refState.enabled, refWeight: refState.weight
    });
    const paintRef = () => {
      const has = !!refState.image;
      refThumb.classList.toggle('is-on', has);
      if (has) { refImgEl.src = refState.image; refImgEl.hidden = false; }
      else { refImgEl.removeAttribute('src'); refImgEl.hidden = true; }
      refEmptyEl.hidden = has;
      swRef.classList.toggle('on', refState.enabled);
      refRange.value = String(refState.weight);
      refVal.textContent = Number(refState.weight).toFixed(1);
      btnRefClear.classList.toggle('is-off', !has);
    };
    const pickRef = () => VP.pickImageFile((f, dataUrl) => {
      VP.shrinkImage(dataUrl, 512, (shrunk) => {
        const max = Number(VP.REF_IMAGE_MAX) || 6 * 1024 * 1024;
        if (String(shrunk || '').length > max) {
          VP.toast(`参考图过大（${VP.refImageSizeText(String(shrunk || '').length)}），请换一张更小的图片`, true);
          return;
        }
        refState.image = shrunk;
        saveRef();
        paintRef();
        VP.toast('参考图已更新');
      });
    });
    refThumb.onclick = pickRef;
    view.querySelector('#btnRefUpload').onclick = pickRef;
    btnRefClear.onclick = () => {
      if (!refState.image) { VP.toast('当前没有参考图'); return; }
      refState.image = '';
      saveRef();
      paintRef();
      VP.toast('参考图已清除');
    };
    swRef.onclick = () => {
      refState.enabled = !refState.enabled;
      saveRef();
      paintRef();
      if (refState.enabled && !refState.image) VP.toast('已开启，但还没有参考图，生图暂不会携带');
      else VP.toast(refState.enabled ? '已启用参考图' : '已关闭参考图');
    };
    refRange.oninput = () => {
      const v = Math.round(Number(refRange.value) * 10) / 10;
      refState.weight = Math.min(1, Math.max(0.1, isFinite(v) ? v : 0.6));
      refVal.textContent = refState.weight.toFixed(1);
      saveRef();
    };
    /* AI自动生图开关：只写当前会话的 chat_setting_{roleId}.autoImage */
    const swAutoImg = view.querySelector('#swAutoImg');
    let autoImageOn = autoImage;
    swAutoImg.onclick = () => {
      autoImageOn = !autoImageOn;
      swAutoImg.classList.toggle('on', autoImageOn);
      VP.saveChatSetting(roleId, { autoImage: autoImageOn });
      VP.toast(autoImageOn ? '已开启 AI 自动生图' : '已关闭 AI 自动生图，IMAGE 标记将按原文显示');
    };
    const btnAvatarRef = view.querySelector('#btnAvatarRef');
    btnAvatarRef.onclick = (ev) => {
      ev.stopPropagation();                 // 名字行本身点击 = 进入编辑，这里只做设参考图
      if (!role.avatar) { VP.toast('该角色还没有头像，可先在「编辑」里上传', true); return; }
      const max = Number(VP.REF_IMAGE_MAX) || 6 * 1024 * 1024;
      if (String(role.avatar).length > max) {
        VP.toast(`头像体积过大（${VP.refImageSizeText(String(role.avatar).length)}），暂不能作为参考图`, true);
        return;
      }
      refState.image = role.avatar;
      saveRef();
      paintRef();
      VP.toast('已将头像设为参考图');
    };
    paintRef();

    /* 推名片：把当前 Char 介绍给另一位 Char */
    view.querySelector('#btnIntro').onclick = async () => {
      const candidates = allRoles.filter(r => {
        if (r.id === roleId) return false;
        const isFriend = rels.some(x => x.relationStatus === 'active' &&
          ((x.aiRoleAId === roleId && x.aiRoleBId === r.id) || (x.aiRoleAId === r.id && x.aiRoleBId === roleId)));
        return !isFriend;
      });
      if (!candidates.length) {
        VP.toast(allRoles.length < 2 ? '通讯录里还没有其他 Char 角色' : '其他 Char 都已和 TA 互相介绍过了', true);
        return;
      }
      VP.alert({
        title: '推名片 · 介绍给其他 Char',
        html: `
          <div style="display:flex;align-items:center;gap:10px;padding:2px 0 12px">
            ${VP.avatarHtml(role, 'sm')}
            <div style="flex:1;font-size:13px;color:#40464d;line-height:1.5">将把 <b>${VP.esc(VP.store.displayName(role))}</b> 的名片推荐给 ↓</div>
          </div>
          <select class="inp" id="introTarget">${candidates.map(r => `<option value="${r.id}">${VP.esc(VP.store.displayName(r))}</option>`).join('')}</select>
          <div class="field" style="padding:12px 0 0"><label>介绍场景备注</label>
            <textarea class="inp" id="introScene" style="min-height:70px" placeholder="例如：在一次周末聚会上认识…（写入双方记忆）"></textarea></div>
          <p style="margin:10px 0 0;color:#8a929b;font-size:11.5px;line-height:1.6">确认后建立双向好友关系，互相解锁朋友圈可见，并把介绍时间、场景、对方信息写入各自记忆。</p>`,
        okText: '确认介绍',
        onOk: async () => {
          const target = document.getElementById('introTarget');
          const scene = document.getElementById('introScene');
          if (!target) return;
          try {
            await VP.store.introduce(roleId, target.value, scene ? scene.value.trim() : '');
            VP.toast('名片已推送，双方成为好友并写入记忆');
            VP.rerender();
          } catch (e) { VP.toast(e.message, true); }
        }
      });
    };
    /* 名字右侧箭头：进入编辑页（与底部「编辑」按钮同一入口，不改字段与保存逻辑） */
    const editRow = view.querySelector('#rowEdit');
    if (editRow) editRow.onclick = () => VP.go('roleEdit', { roleId, mode: 'edit' });
    /* 备注行：点击弹窗编辑，保存写回同一个 remark 字段（与编辑页、新建弹窗共用） */
    const remarkRow = view.querySelector('#rowRemark');
    if (remarkRow) remarkRow.onclick = () => {
      let dlgInput = null;
      VP.alert({
        title: '备注',
        okText: '保存',
        html: `<input class="inp" id="pfRemark" value="${VP.esc(remarkText)}" placeholder="选填，留空则显示名字">
          <p style="margin:8px 0 0;font-size:11.5px;color:#9aa1a9;line-height:1.5">备注只影响显示名：各处统一显示「备注 → 姓名」，清空备注即回到姓名；不会改动角色姓名本身。</p>`,
        onMount: (dlg) => {
          dlgInput = dlg.querySelector('#pfRemark');
          if (dlgInput) { dlgInput.focus(); dlgInput.select(); }
        },
        onOk: async () => {
          const el = (dlgInput && dlgInput.isConnected ? dlgInput : document.getElementById('pfRemark'));
          const val = String(el ? el.value : '').trim();
          await VP.store.updateRole(roleId, { remark: val });
          VP.toast(val ? '备注已保存' : '备注已清空，显示名回退为姓名');
          VP.rerender();
          return true;
        }
      });
    };
    view.querySelector('#swOpening').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await VP.store.updateRole(roleId, { enableOpening: on });
      VP.toast(on ? '初遇开场白已启用' : '初遇开场白已关闭');
    };
    view.querySelector('#swTree').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await VP.store.updateRole(roleId, { worldTreeEnabled: on });
      const books = await VP.store.effectiveRules(roleId);
      const txt = e.target.parentElement ? e.target.parentElement.querySelector('span') : null;
      if (txt) txt.textContent = on ? '生效 ' + books.length + ' 本' : '已关闭，全部不注入';
      VP.toast(on ? '世界书已启用' : '世界书已关闭，全部不注入');
    };
    view.querySelector('#swAuto').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await VP.store.updateRole(roleId, { momentAutoPublish: on });
      VP.toast(on ? '该角色朋友圈自动发布已开启' : '该角色改为仅手动触发');
    };
    view.querySelector('#btnChat').onclick = () => VP.go('chat', { roleId });
    view.querySelector('#btnEdit').onclick = () => VP.go('roleEdit', { roleId, mode: 'edit' });
    const replyLenRow = view.querySelector('#rowReplyLen');
    if (replyLenRow) replyLenRow.onclick = () => VP.go('replyLen', { roleId });
    view.querySelector('#btnCopy').onclick = async () => {
      await VP.store.duplicateRole(roleId);
      VP.toast('已复制角色，副本状态为草稿');
    };
    /* 删除角色：二次确认 → 中断在途请求 → 级联清理 → 显式跳转到通讯首页
       （统一走 VP.roleDelete，不使用 VP.back，避免退回已删除的会话页） */
    view.querySelector('#btnDel').onclick = () => VP.roleDelete.confirm(role, { from: 'detail' });

    /* 删除时清空本页残留状态（人设滚动位置、表单值），不留给下一个页面 */
    VP.roleState.register(roleId, () => {
      const box = view.querySelector('#personaBox');
      if (box) box.scrollTop = 0;
      view.querySelectorAll('input, textarea').forEach(el => { el.value = ''; });
    });
    view.querySelector('#btnExport').onclick = async () => {
      const data = await VP.store.exportRole(roleId);
      VP.download(`${VP.store.displayName(role)}-角色档案.json`, JSON.stringify(data, null, 2));
      VP.toast(`已导出 ${VP.store.displayName(role)}.json`);
    };
    view.querySelector('#btnImport').onclick = () => {
      VP.pickTextFile('.json', async (f, text) => {
        try {
          const r = await VP.store.importRole(text);
          VP.toast(`已导入角色「${VP.store.displayName(r)}」`);
          VP.go('profile', { roleId: r.id });
        } catch (e) { VP.toast(e.message, true); }
      });
    };
    return view;
  }
  VP.registerView('profile', renderProfile);

  /* ============ 新增 / 编辑角色 ============ */
  async function renderRoleEdit(params) {
    const isNew = !params.roleId;
    const role = isNew ? null : await VP.store.getRole(params.roleId);
    if (!isNew && !role) { VP.toast('角色不存在', true); return VP.h('view', 'div'); }

    const schemes = await VP.store.listSchemes();
    const chatSchemes = schemes.filter(s => s.schemeType === 'chat');
    const imgSchemes = schemes.filter(s => s.schemeType === 'image');

    /* 世界书：列出全部世界书（不区分全局 / 普通），值存书的 id。
       勾选状态由 VP.store.bookSelected 统一推导：
       - 全局书默认勾选，取消 → 记进 disabledGlobalIds；
       - 非全局书勾选 → 记进 worldBookIds；
       - 老角色（无这两个字段）按旧的 worldTreeId 推导回显，保存后固化为新结构。 */
    const worldBooks = await VP.store.listBooksWithCount();
    const isG = (r) => VP.store.isGlobalBook(r);
    const bookLabel = (r) => String(r.title || '').trim() || '（未命名世界书）';
    const treeRow = (r) => {
      const tags = [];
      if (isG(r)) tags.push('全局');
      if (r.scope === 'role') tags.push('专属');
      if (r.entryCount) tags.push(r.entryCount + ' 条');
      if (r.enable === false) tags.push('已停用');
      return `<label class="wt-row"><input type="checkbox" value="${VP.esc(r.id)}" ${VP.store.bookSelected(role, r) ? 'checked' : ''}>` +
        `<span class="wt-nm">${VP.esc(bookLabel(r))}</span>` +
        (tags.length ? `<span class="wt-sub">${tags.join(' · ')}</span>` : '') + '</label>';
    };
    const treeOpts = worldBooks.map(treeRow).join('');

    const opt = (list, selected, allowEmpty, emptyLabel) =>
      (allowEmpty ? `<option value="" ${!selected ? 'selected' : ''}>${emptyLabel}</option>` : '') +
      list.map(s => `<option value="${s.id}" ${selected === s.id ? 'selected' : ''}>${VP.esc(s.schemeName)}${s.status !== 'active' ? '（已停用）' : ''}</option>`).join('');

    /* 语言回显：不在四个预设内（含旧数据「其他」/ 自定义值）→ 下拉选「自定义」并回填；
       未设置、以及新增角色 → 「中文」。 */
    const langInit = langActual(role);
    const langCustomInit = !langIsPreset(langInit);

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">${isNew ? '新增 Char 角色' : '编辑 · ' + VP.esc(VP.store.displayName(role))}</div><button class="act" id="saveBtn">保存</button></div>
      <div class="body">
        <div class="vcard vcard-hero">
          <div class="hero-avatar" id="avatarBox" title="点击更换头像">
            ${VP.avatarHtml(role || { name: '新', avatarColor: '#7d8f9e' }, 'lg')}
            <button class="hero-avatar-clear" id="clrAvatar" type="button" ${role && role.avatar ? '' : 'hidden'}>×</button>
          </div>
          <div class="hero-lines">
            <input class="hero-name" id="fName" value="${VP.esc(role ? role.name : '')}" placeholder="姓名" autocomplete="off">
            <input class="hero-remark" id="fRemark" value="${VP.esc(role ? (role.remark || '') : '')}" placeholder="备注" autocomplete="off">
          </div>
        </div>
        <div class="vcard">
          <div class="vrow"><div class="vr-k">性别</div><div class="vr-v vrow-ctl">
            <select class="vsel" id="fGender">${['未填写', '女', '男', '其他']
              .map(g => `<option value="${g}"${VP.store.genderOf(role) === g ? ' selected' : ''}>${g}</option>`).join('')}</select>
          </div></div>
          <div class="vrow"><div class="vr-k">年龄</div><div class="vr-v vrow-ctl">
            <input class="vinp" id="fAge" type="number" inputmode="numeric" min="1" step="1" value="${VP.esc(role ? role.age : '')}" placeholder="选填，仅数字">
          </div></div>
          <div class="vrow"><div class="vr-k">语言</div><div class="vr-v vrow-ctl">
            <select class="vsel" id="fLang">
              ${LANG_PRESETS.map(l => `<option value="${l}"${!langCustomInit && langInit === l ? ' selected' : ''}>${l}</option>`).join('')}
              <option value="${LANG_CUSTOM}"${langCustomInit ? ' selected' : ''}>自定义</option>
            </select>
          </div></div>
          <div class="vrow" id="langCustomRow" style="display:${langCustomInit ? 'flex' : 'none'}">
            <div class="vr-k"></div>
            <div class="vr-v vrow-ctl">
              <input class="vinp" id="fLangCustom" type="text" maxlength="${LANG_MAX}" style="width:190px;max-width:100%" value="${VP.esc(langCustomInit ? langInit : '')}" placeholder="输入语言名称，例如法语、泰语" autocomplete="off">
            </div>
          </div>
          <div class="vrow ld-row" id="ldRow">
            <div class="vr-k">翻译形式</div>
            <div class="vr-v vrow-ctl ld-opts" id="ldOpts">${VP.langDisplay.OPTIONS
              .map(o => `<button type="button" class="ld-opt${VP.langDisplay.of(role) === o.key ? ' is-on' : ''}" data-ld="${o.key}" aria-pressed="false">${VP.esc(o.label)}</button>`).join('')}</div>
          </div>
          ${isNew ? '<div class="vrow" id="rowBindMask" style="cursor:pointer"><div class="vr-k">绑定 User 面具</div><div class="vr-v" id="bindMaskVal">默认身份 ›</div></div>' : ''}
        </div>
        <div class="vgroup-hd">外貌</div>
        <div class="vcard"><div class="vcard-body">
          <textarea class="vcard-ta" id="fLook" placeholder="填写长相、穿着、体态等外观描述">${VP.esc(role ? role.appearance : '')}</textarea>
        </div></div>
        <div class="vgroup-hd is-row">
          <span>人设正文</span>
          <span class="vgroup-hd-tools"><span class="persona-counter"><span id="pCount">0</span> / 10000 字</span><button class="btn sm" id="orgBtn" disabled>整理字段</button></span>
        </div>
        <div class="vcard">
          <div class="vcard-body">
            <textarea class="vcard-ta is-tall" id="fPersona" placeholder="多行输入，系统不提供任何示例人设">${VP.esc(role ? role.persona : '')}</textarea>
            <div class="persona-warn" id="pWarn" hidden>人设较长，会压缩世界书与记忆的可用空间</div>
          </div>
          <div class="vcard-foot">
            <div class="vcard-foot-btns"><button class="btn" id="impPersona">从文件导入人设</button><span class="chip">txt</span><span class="chip">docx</span></div>
            <p>支持 txt 与 docx（旧版 .doc 不支持）；docx 仅提取正文文字，不保留表格与样式。读取结果会填入上方文本框，仍可手动编辑。</p>
          </div>
        </div>
        <div class="vgroup-hd">记忆与上下文设置</div>
        <div class="vcard">
          <div class="field"><div class="rowline"><label style="margin:0">初遇开场白</label><button class="switch ${role && role.enableOpening ? 'on' : ''}" id="swOpen"></button></div>
            <p style="margin:6px 0 0;font-size:11.5px;color:#9aa1a9;line-height:1.5">开启后，首次进入聊天自动作为第一条 Char 消息展示，并写入该 Char 独立初始记忆；关闭则空会话，由用户先说第一句。</p></div>
          <div class="field"><textarea class="inp" id="fOpening" style="min-height:88px" placeholder="初遇剧情文本">${VP.esc(role ? role.openingScript : '')}</textarea></div>
        </div>
        <div class="vcard">
          <div class="field"><div class="rowline"><label style="margin:0">绑定世界书</label><button class="switch ${!role || role.worldTreeEnabled !== false ? 'on' : ''}" id="swTree2"></button></div>
            <p style="margin:6px 0 0;font-size:11.5px;color:#9aa1a9">关闭后该 Char 仅依靠人设驱动，全部世界书都不注入。</p></div>
          <div class="field" id="wtField" style="${role && role.worldTreeEnabled === false ? 'display:none' : ''}"><label>世界书（可多选）</label>
            <div class="wt-pick" id="wtPick">${treeOpts}</div>
            ${worldBooks.length
              ? '<p class="wt-tip">全局书默认全部勾选；取消勾选只对当前 Char 关闭，其他 Char 不受影响。</p>'
              : '<p class="wt-tip">世界书里还没有条目，可先去「世界书」添加。</p>'}
          </div>
          <div class="field"><label>对话 API 方案</label>
            <select class="inp" id="fChatApi">${opt(chatSchemes, role && role.chatApiSchemeId, true, '跟随全局默认')}</select></div>
          <div class="field"><label>生图 API 方案</label>
            <select class="inp" id="fImgApi">${opt(imgSchemes, role && role.imageApiSchemeId, true, '未绑定 · 动态走场景文字占位')}</select></div>
          <div class="field"><div class="rowline"><label style="margin:0">朋友圈自动发布（独立开关）</label><button class="switch ${role && role.momentAutoPublish ? 'on' : ''}" id="swAuto2"></button></div></div>
        </div>
        ${isNew ? `
        <div class="btns">
          <button class="btn" id="impRoleJson">导入角色 JSON</button>
        </div>` : `
        <div class="btns">
          <button class="btn" id="impRoleJson">导入角色 JSON</button>
          <button class="btn danger" id="delRole">删除角色</button>
        </div>`}
        <div class="note">保存后角色进入通讯录。系统不预置任何 Char 人设，全部内容由你填写或导入。</div>
      </div>`;

    let avatarData = role ? (role.avatar || '') : '';

    /* ===== 语言下拉 + 自定义输入框 =====
       .vrow 是 display:flex，hidden 属性会被压过，因此用内联 style.display 控制显隐。
       切换下拉或输入内容都会即时刷新「翻译形式」的中文置灰态；自定义内容为空按中文处理。
       langApply 同时供「整理字段」识别到语言标签时回写本表单。 */
    const fLang = view.querySelector('#fLang');
    const fLangCustom = view.querySelector('#fLangCustom');
    const langCustomRow = view.querySelector('#langCustomRow');
    function paintLangCustom() {
      langCustomRow.style.display = fLang.value === LANG_CUSTOM ? '' : 'none';
    }
    function langApply(v) {
      const val = langTrim(v) || LANG_DEFAULT;
      const custom = !langIsPreset(val);
      fLang.value = custom ? LANG_CUSTOM : val;
      fLangCustom.value = custom ? val : '';
      paintLangCustom();
      paintLangDisplay();
    }
    fLang.addEventListener('change', () => { paintLangCustom(); paintLangDisplay(); });
    fLangCustom.addEventListener('input', paintLangDisplay);
    paintLangCustom();

    /* 人设输入框：固定 200px 框内滚动；实时字数统计；上限 10000 字（超出拦截并提示）；
       超过 5000 字提示会压缩世界书与记忆的可用空间（只提示，不拦截） */
    const PERSONA_MAX = VP.store.roleForm.limits.personaMax;
    const PERSONA_WARN = VP.store.roleForm.limits.personaWarn;
    const pArea = view.querySelector('#fPersona');
    const pCount = view.querySelector('#pCount');
    const pWarn = view.querySelector('#pWarn');
    const orgBtn = view.querySelector('#orgBtn');
    /* 人设为空（含只有空白）时「整理字段」置灰不可点，随输入实时切换 */
    const syncOrgBtn = () => { if (orgBtn) orgBtn.disabled = !pArea.value.trim(); };
    const setPersona = (text) => {
      let t = String(text == null ? '' : text);
      if (t.length > PERSONA_MAX) {
        t = t.slice(0, PERSONA_MAX);
        VP.toast(`人设正文最多 ${PERSONA_MAX} 字，超出的部分已截去`, true);
      }
      pArea.value = t;
      pCount.textContent = String(t.length);
      pCount.style.color = t.length >= PERSONA_MAX ? '#c0564f' : '';
      if (pWarn) pWarn.hidden = t.length <= PERSONA_WARN;
      syncOrgBtn();
    };
    pCount.textContent = String(pArea.value.length);
    if (pWarn) pWarn.hidden = pArea.value.length <= PERSONA_WARN;
    pArea.addEventListener('input', () => setPersona(pArea.value));
    syncOrgBtn();

    /* 整理字段：只做字符串解析，把「名字 / 年龄 / 性别 / 语言 / 外貌」标签片段提取到对应输入框，
       确认后从人设正文里删掉这些段落；取消不做任何修改。 */
    if (orgBtn) orgBtn.onclick = () => {
      const raw = pArea.value;
      if (!raw.trim()) { VP.toast('人设正文为空，没有可整理的内容', true); return; }
      openOrganizePanel({
        raw,
        current: {
          name: view.querySelector('#fName').value,
          remark: view.querySelector('#fRemark').value,
          age: view.querySelector('#fAge').value,
          gender: view.querySelector('#fGender').value,
          language: langFormValue(fLang, fLangCustom),
          appearance: view.querySelector('#fLook').value,
          persona: pArea.value
        },
        onApply: (set, rest) => {
          /* 收窄、去空白、换行折叠、年龄数字化、性别归一都已在解析器里完成，
             这里只把预览显示的最终值原样写入，保证「所见即所写」。 */
          const touched = [];
          if (set.name != null) {
            view.querySelector('#fName').value = set.name;
            if (set.name) touched.push('名字');
          }
          if (set.remark != null) {
            view.querySelector('#fRemark').value = set.remark;
            if (set.remark) touched.push('备注');
          }
          if (set.age != null) {
            view.querySelector('#fAge').value = set.age;
            if (set.age) touched.push('年龄');
          }
          if (set.gender != null) {
            view.querySelector('#fGender').value = set.gender || '未填写';
            if (set.gender && set.gender !== '未填写') touched.push('性别');
          }
          if (set.language != null) {
            /* 语言不是普通输入框：预设 → 选下拉；非预设 → 选「自定义」并回填输入框；
               识别到空值按「中文」处理。回写后同步刷新自定义行与翻译形式置灰态。 */
            langApply(set.language || LANG_DEFAULT);
            if (set.language) touched.push('语言');
          }
          if (set.appearance != null) {
            view.querySelector('#fLook').value = set.appearance;
            if (set.appearance) touched.push('外貌');
          }
          /* 语义归类：描述类走 set.persona（融合后的完整正文），其余沿用删段后的 rest */
          if (set.persona != null) {
            setPersona(set.persona);
            touched.push('描述');
          } else {
            setPersona(rest);
          }
          VP.toast(touched.length ? `已整理：${touched.join(' / ')}` : '已删除对应段落');
        }
      });
    };

    /* ===== 翻译形式：语言行下方的三选项单选（自定义输入框出现时排在其后） =====
       点击即刻落库并广播（聊天页订阅后重绘），不等页面右上角「保存」按钮；
       新建角色还没有 id，先存内存，随保存一起写入；实际语言为中文时全部置灰不可点。
       因为它已经即时生效，所以故意不计入「未保存草稿」的 snapshot。 */
    const ldRow = view.querySelector('#ldRow');
    const ldOpts = view.querySelector('#ldOpts');
    let curLangDisplay = VP.langDisplay.of(role);
    /* 中文判定改读表单的实际语言值：自定义语言不能被 VP.langDisplay.isChinese
       （内部走 store.languageOf → 未知值归一成中文）误判为中文而错误置灰。 */
    const ldChinese = () => langFormValue(fLang, fLangCustom) === LANG_DEFAULT;
    function paintLangDisplay() {
      const off = ldChinese();
      ldRow.classList.toggle('is-off', off);
      ldOpts.querySelectorAll('[data-ld]').forEach(btn => {
        const on = btn.dataset.ld === curLangDisplay;
        btn.classList.toggle('is-on', on);
        btn.disabled = off;
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    ldOpts.querySelectorAll('[data-ld]').forEach(btn => {
      btn.onclick = async () => {
        if (ldChinese() || btn.dataset.ld === curLangDisplay) return;
        curLangDisplay = VP.langDisplay.normalize(btn.dataset.ld);
        paintLangDisplay();
        if (!isNew) {
          try { await VP.langDisplay.set(role.id, curLangDisplay); }
          catch (e) { VP.toast('翻译形式保存失败：' + String((e && e.message) || e), true); }
        }
      };
    });
    /* #fLang 的 change（显隐自定义行 + 刷新置灰）已在上方语言控件块统一绑定 */
    paintLangDisplay();

    /* ===== 新建 Char：绑定 User 面具（草稿态，仅新增角色页显示） =====
       紧接备注 / 基础信息卡，复用身份模块的两段式绑定弹窗（同一套 masks/bindings）。
       新建时角色还没有 charId，弹窗只回传内存草稿，不落库；真正写 bindings 放在
       #saveBtn 拿到 createRole 返回 id 之后。入口与弹窗都没有性别选择器，
       身份体系本身也没有 gender 字段（注入里的性别是固定常量，与角色性别无关）。 */
    let bindDraft = null;                 /* null 或 maskId 为空 = 使用默认身份，不写绑定 */
    const bindMaskRow = view.querySelector('#rowBindMask');
    const bindMaskVal = view.querySelector('#bindMaskVal');
    const paintBindMask = () => {
      if (!bindMaskVal) return;
      const defName = (VP.identity && VP.identity.DEFAULT_MASK_NAME) || '默认身份';
      bindMaskVal.textContent = (bindDraft && bindDraft.maskId)
        ? (String(bindDraft.maskName || '').trim() || defName) + ' ›'
        : defName + ' ›';
    };
    if (bindMaskRow) bindMaskRow.onclick = () => {
      if (!VP.identity || !VP.identity.openBindDialog) { VP.toast('身份模块未加载', true); return; }
      VP.identity.openBindDialog('', (draft) => {
        bindDraft = (draft && draft.maskId) ? draft : null;
        paintBindMask();
        VP.toast(bindDraft ? '已选择身份，保存角色后生效' : '已设为默认身份');
      }, { draft: true, title: '绑定 User 面具', initial: bindDraft });
    };
    paintBindMask();

    /* 离开编辑页时若有未保存修改，先确认（保存/正常退出不受影响） */
    const snapshot = () => [
      view.querySelector('#fName').value, view.querySelector('#fAge').value,
      view.querySelector('#fGender').value, view.querySelector('#fLang').value,
      view.querySelector('#fLangCustom').value,
      view.querySelector('#fLook').value,
      view.querySelector('#fRemark').value,
      pArea.value, view.querySelector('#fOpening').value,
      avatarData,
      view.querySelector('#swOpen').classList.contains('on'),
      view.querySelector('#swTree2').classList.contains('on'),
      view.querySelector('#swAuto2').classList.contains('on'),
      [...view.querySelectorAll('#wtPick input:checked')].map(i => i.value).sort().join(','),
      view.querySelector('#fChatApi').value, view.querySelector('#fImgApi').value,
      bindDraft ? [bindDraft.maskId, bindDraft.meetStory, bindDraft.relationship].join('\u0002') : ''
    ].join('\u0001');
    let savedSnapshot = snapshot();

    /* 删除角色时：编辑态未保存内容直接作废，不提示保存、不回写数据库、不触发返回确认 */
    if (!isNew) {
      VP.roleState.register(role.id, () => {
        view.querySelectorAll('input, textarea, select').forEach(el => {
          if (el.type === 'checkbox') el.checked = false; else el.value = '';
        });
        avatarData = '';
        savedSnapshot = snapshot();
        if (VP.viewLife && VP.viewLife.clearGuard) VP.viewLife.clearGuard();
      });
    }

    /* 离开守卫统一交给 viewLife：返回 / Esc / Home / replace 都会先问是否放弃修改 */
    if (VP.viewLife && VP.viewLife.setGuard) VP.viewLife.setGuard(() => snapshot() !== savedSnapshot);
    view.querySelector('[data-back]').onclick = () => VP.back();
    const sw = (id) => {
      const b = view.querySelector(id);
      b.onclick = () => b.classList.toggle('on');
      return b;
    };
    sw('#swOpen');
    const swTree2 = sw('#swTree2');
    sw('#swAuto2');
    /* 绑定世界书开启 → 显示世界书多选；关闭 → 隐藏（只做显隐，已选值保持不动） */
    const wtField = view.querySelector('#wtField');
    const syncWorldBookRow = () => {
      const on = swTree2.classList.contains('on');
      wtField.style.display = on ? '' : 'none';
    };
    swTree2.addEventListener('click', syncWorldBookRow);
    syncWorldBookRow();

    /* 顶部卡片：点头像直接上传，不再有独立「上传头像」按钮；
       清除只在已有自定义头像时以角标形式出现，点它不触发上传。 */
    const avatarBox = view.querySelector('#avatarBox');
    const clrAvatar = view.querySelector('#clrAvatar');
    const paintAvatar = () => {
      const box = avatarBox.querySelector('.avatar');
      const r = { name: view.querySelector('#fName').value || '新', avatar: avatarData, avatarColor: role ? role.avatarColor : '#7d8f9e' };
      if (box) box.outerHTML = VP.avatarHtml(r, 'lg');
      else avatarBox.insertAdjacentHTML('afterbegin', VP.avatarHtml(r, 'lg'));
      clrAvatar.hidden = !avatarData;
    };
    avatarBox.onclick = (ev) => {
      if (ev.target.closest('#clrAvatar')) return;
      VP.pickImageFile((f, dataUrl) => {
        VP.shrinkImage(dataUrl, 240, (shrunk) => { avatarData = shrunk; paintAvatar(); });
      });
    };
    clrAvatar.onclick = (ev) => {
      ev.stopPropagation();
      avatarData = '';
      paintAvatar();
    };

    /* 人设文件导入：txt 直接读；docx 用项目内置的 mammoth（lib/mammoth.browser.min.js）
       本地解析，不请求任何 CDN，断网 / APK 内同样可用。读取中显示加载层并挡住重复点击。 */
    view.querySelector('#impPersona').onclick = () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.txt,.docx';
      inp.onchange = async () => {
        const f = inp.files[0];
        if (!f) return;
        const ext = f.name.split('.').pop().toLowerCase();
        if (ext === 'txt') {
          try {
            const text = await f.text();
            setPersona(text);
            VP.toast(`已导入 ${f.name}（${text.length} 字）`);
          } catch (e) {
            VP.toast('文件读取失败，请重试或换个文件', true);
          }
          return;
        }
        if (ext === 'docx') {
          VP.busy('正在本地解析 docx' + VP.docxSizeHint(f) + '…');
          let text = '', errText = '';
          try {
            text = await VP.extractDocxText(f);
          } catch (e) {
            errText = VP.docxErrorText(e) || 'docx 解析失败，可另存为 txt 或 md 后再导入';
          } finally {
            VP.busyEnd();
          }
          if (errText) { VP.toast(errText, true); return; }
          if (!String(text).trim()) { VP.toast('这份 docx 没有可提取的正文文字（可能只有图片）', true); return; }
          /* 结果写进文本框，用户仍可继续手动编辑 */
          setPersona(text);
          VP.toast(`已导入 ${f.name}（${text.length} 字，仅提取正文文字）`);
          return;
        }
        VP.toast('仅支持 txt 与 docx；docx 只提取正文文字，旧版 .doc 不支持', true);
      };
      inp.style.position = 'fixed';
      inp.style.left = '-9999px';
      inp.style.opacity = '0';
      document.body.appendChild(inp);
      inp._cleanup = () => { if (inp.parentNode) inp.parentNode.removeChild(inp); };
      setTimeout(inp._cleanup, 1000 * 60 * 5);
      try { inp.click(); } catch (e) { inp._cleanup(); }
    };

    view.querySelector('#saveBtn').onclick = async () => {
      const name = view.querySelector('#fName').value.trim();
      /* 必填 / 长度校验与线下初识表单共用 VP.store.roleForm.validate */
      const formErr = VP.store.roleForm.validate({ name, persona: view.querySelector('#fPersona').value });
      if (formErr) { VP.toast(formErr, true); return; }
      /* 世界书：勾选结果拆成两个字段落库（非全局 → worldBookIds；全局被取消 → disabledGlobalIds），
         同时把勾选 id 写回旧字段 worldTreeId，便于旧版本 / 旧导出仍能读懂 */
      const checkedBookIds = [...view.querySelectorAll('#wtPick input:checked')].map(i => i.value);
      const booksPatch = VP.store.booksPatch(worldBooks, checkedBookIds);
      const data = {
        name,
        remark: view.querySelector('#fRemark').value.trim(),
        avatar: avatarData,
        age: VP.store.roleForm.age(view.querySelector('#fAge').value),
        gender: VP.store.roleForm.gender(view.querySelector('#fGender').value),
        /* 存实际值：预设存预设名，自定义存 trim 后 ≤20 字的输入内容（空 = 中文）。
           不调用 store.normalizeLanguage，它会把自定义语言归一成「中文」。 */
        language: langFormValue(fLang, fLangCustom),
        languageDisplay: curLangDisplay,
        appearance: view.querySelector('#fLook').value.trim(),
        persona: view.querySelector('#fPersona').value.trim(),
        enableOpening: view.querySelector('#swOpen').classList.contains('on'),
        openingScript: view.querySelector('#fOpening').value.trim(),
        worldTreeEnabled: view.querySelector('#swTree2').classList.contains('on'),
        worldBookId: null,
        worldTreeId: checkedBookIds,
        worldBookIds: booksPatch.worldBookIds,
        disabledGlobalIds: booksPatch.disabledGlobalIds,
        chatApiSchemeId: view.querySelector('#fChatApi').value || null,
        imageApiSchemeId: view.querySelector('#fImgApi').value || null,
        momentAutoPublish: view.querySelector('#swAuto2').classList.contains('on')
      };
      if (isNew) {
        const r = await VP.store.createRole(data);
        /* createRole → newRole 内部会把 language 过一遍 store.normalizeLanguage，
           非预设（自定义）语言会被归一成「中文」，所以创建后按实际值补写一次。 */
        if (data.language !== VP.store.normalizeLanguage(data.language)) {
          await VP.store.updateRole(r.id, { language: data.language });
        }
        /* newRole 是白名单拷贝，languageDisplay 同样需创建后补写一次 */
        await VP.langDisplay.set(r.id, curLangDisplay);
        /* 草稿绑定：拿到真实 charId 后写入 bindings。saveBinding 会把该 Chat 收敛成
           唯一一条记录、写入 meetStory/relationship/createTime，并写 Char 的 maskId
           快捷指针；选了「使用默认身份」则完全不写，按默认身份处理（不强行写 maskId）。 */
        if (bindDraft && bindDraft.maskId && VP.identity && VP.identity.applyDraftBinding) {
          try { await VP.identity.applyDraftBinding(r.id, bindDraft); }
          catch (e) { VP.toast('身份绑定保存失败：' + String((e && e.message) || e), true); }
        }
        VP.toast('已保存，正在进入对话…');
        if (VP.viewLife && VP.viewLife.clearGuard) VP.viewLife.clearGuard();
        // 创建人设后直接进入该角色的对话界面（新增角色首条会话在此建立）
        VP.go('chat', { roleId: r.id });
      } else {
        await VP.store.updateRole(role.id, data);
        savedSnapshot = snapshot();
        if (VP.viewLife && VP.viewLife.clearGuard) VP.viewLife.clearGuard();
        VP.toast('已保存修改');
        VP.back();
      }
    };

    view.querySelector('#impRoleJson').onclick = () => {
      VP.pickTextFile('.json', async (f, text) => {
        try {
          const r = await VP.store.importRole(text);
          VP.toast(`已导入角色「${VP.store.displayName(r)}」`);
          VP.go('profile', { roleId: r.id });
        } catch (e) { VP.toast(e.message, true); }
      });
    };

    const delBtn = view.querySelector('#delRole');
    if (delBtn) delBtn.onclick = () => VP.roleDelete.confirm(role, { from: 'detail' });

    return view;
  }
  VP.registerView('roleEdit', renderRoleEdit);

  /* ===== 暴露给线下「新建初识角色」表单复用 =====
     语言下拉 / 翻译形式 / 人设「整理字段」与线上新增角色是同一份实现，
     线下只多一个「二人初识背景」字段，其余控件与交互保持完全一致。 */
  VP.roleFormUI = {
    LANG_PRESETS, LANG_CUSTOM, LANG_DEFAULT, LANG_MAX,
    langTrim, langIsPreset, langActual, langFormValue, langDisplayLabel,
    openOrganizePanel
  };
})();
