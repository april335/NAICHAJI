/* ===== replyconfig.js · Char 回复长度设置（按角色，独立表 aiReplyConfig，不写入 aiRoles）
   双模式：
   - 模式1（支持流式）：SSE 实时计数，触达句数/单句字数/总字数上限 → 主动停流，半句补句号
   - 模式2（不支持流式）：一次性返回后 Prompt 约束 + 整句兜底截断 + 截断超 40% 自动重生成一次
   结构化输出（恋爱绑定邀请、解绑请求等带 extraSystem/meta/cleanReply 的流程）全部豁免。 ===== */
VP.replyCfg = (() => {

  const TB = 'aiReplyConfig';

  /* 定稿默认值：enabled=true, maxChars=60, maxSentences=3, maxCharsPerSentence=25, splitBubble=true
     replyMode：instant（即时回复，默认）| merge（合并回复）
     replyCoalesceDelay：合并等待时间（秒，0~10，允许一位小数），默认 2 */
  const DEFAULTS = {
    enabled: true,
    maxChars: 60,
    maxSentences: 3,
    maxCharsPerSentence: 25,
    splitBubble: true,
    replyMode: 'instant',
    replyCoalesceDelay: 2
  };

  /* 回复方式：两个选项与各自说明（说明文案同时也是设置页的展示来源） */
  const REPLY_MODES = [
    { key: 'instant', label: '即时回复', desc: '每发一条立即收到回复' },
    { key: 'merge', label: '合并回复', desc: '可连续发送多条，等待结束后一起回复' }
  ];

  const DELAY_MIN = 0;
  const DELAY_MAX = 10;

  const LIMITS = {
    maxChars: [1, 500],
    maxSentences: [1, 10],
    maxCharsPerSentence: [1, 100]
  };

  /* ---------- 输入归一：输入框只留纯数字（禁止负数、字母） ---------- */
  function normalizeInput(v) {
    const s = String(v == null ? '' : v).replace(/[^\d]/g, '');
    return s === '' ? '' : String(parseInt(s, 10));
  }

  function toNum(v) {
    const n = Number(normalizeInput(v));
    return isNaN(n) ? 0 : n;
  }

  /* ---------- 回复方式 ---------- */
  function normalizeMode(v) {
    return String(v == null ? '' : v) === 'merge' ? 'merge' : 'instant';
  }

  /* 等待时间输入归一：只留数字与一个小数点，最多一位小数（允许留空，留空按默认 2 秒） */
  function normalizeDelayInput(v) {
    let s = String(v == null ? '' : v).replace(/[^\d.]/g, '');
    const dot = s.indexOf('.');
    if (dot >= 0) {
      s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '');
      s = s.slice(0, dot + 2);                     // 一位小数
    }
    if (s.startsWith('.')) s = '0' + s;
    return s;
  }

  /* 等待时间取值（秒）：空 / 非法 → 默认 2；超出 0~10 → 收敛到边界；保留一位小数 */
  function toDelay(v) {
    const norm = normalizeDelayInput(v);
    if (norm === '') return DEFAULTS.replyCoalesceDelay;
    let n = Number(norm);
    if (isNaN(n)) return DEFAULTS.replyCoalesceDelay;
    n = Math.round(n * 10) / 10;
    if (n < DELAY_MIN) n = DELAY_MIN;
    if (n > DELAY_MAX) n = DELAY_MAX;
    return n;
  }

  /* 该配置实际需要等待的毫秒数：只有「合并回复」且等待时间 > 0 才合并；
     即时回复、或合并等待设为 0 → 返回 0，调用方按每条立即请求处理（与改动前一致）。 */
  function coalesceMs(cfg) {
    const c = cfg || {};
    if (normalizeMode(c.replyMode) !== 'merge') return 0;
    return Math.round(toDelay(c.replyCoalesceDelay) * 1000);
  }

  /* ---------- 校验：返回错误数组（空数组 = 可保存） ----------
     0 = 该项不限制；三项全 0 等同关闭全部约束（允许保存） */
  function validate(cfg) {
    const c = cfg || {};
    const errs = [];
    const items = [
      ['maxChars', '单条回复最多字数'],
      ['maxSentences', '最多句数'],
      ['maxCharsPerSentence', '每句最多字数']
    ];
    items.forEach(([k, label]) => {
      const v = toNum(c[k]);
      if (v !== 0 && (v < LIMITS[k][0] || v > LIMITS[k][1])) {
        errs.push(`${label}需在 ${LIMITS[k][0]}~${LIMITS[k][1]} 之间，或填 0 表示不限制`);
      }
    });
    /* 交叉校验：每句字数 × 句数 明显小于 总字数上限 → 参数冲突 */
    const per = toNum(c.maxCharsPerSentence), sen = toNum(c.maxSentences), total = toNum(c.maxChars);
    if (per > 0 && sen > 0 && total > 0 && per * sen < total * 0.5) {
      errs.push(`参数冲突：每句 ${per} 字 × ${sen} 句 = ${per * sen} 字，远小于总上限 ${total} 字，三项约束互相矛盾`);
    }
    return errs;
  }

  function hasAnyLimit(cfg) {
    const c = cfg || {};
    return toNum(c.maxChars) > 0 || toNum(c.maxSentences) > 0 || toNum(c.maxCharsPerSentence) > 0;
  }

  /* ---------- 存取 ---------- */
  async function getRow(aiRoleId) {
    if (!aiRoleId) return null;
    const rows = await VP.db.getAll(TB);
    return rows.find(r => r.aiRoleId === aiRoleId) || null;
  }

  /* 设置页回显用：没有保存过的角色展示默认值（不落库） */
  async function loadConfig(aiRoleId) {
    const row = await getRow(aiRoleId);
    const base = row ? Object.assign({}, DEFAULTS, row, { defaults: false }) : Object.assign({ aiRoleId, defaults: true }, DEFAULTS);
    return normalizeRow(base);
  }

  /* 发送时生效配置：没有保存过 = 该角色从未配置过，保持原有行为（不做任何限制） */
  async function effective(aiRoleId) {
    const row = await getRow(aiRoleId);
    if (!row) return null;
    return normalizeRow(Object.assign({}, DEFAULTS, row));
  }

  /* 统一把存库里的两个新字段归一：老记录没有这两个字段 → 即时回复 + 2 秒 */
  function normalizeRow(cfg) {
    const c = cfg || {};
    c.replyMode = normalizeMode(c.replyMode);
    c.replyCoalesceDelay = toDelay(c.replyCoalesceDelay);
    return c;
  }

  async function saveConfig(payload) {
    const p = payload || {};
    const aiRoleId = String(p.aiRoleId || '');
    if (!aiRoleId) throw new Error('缺少 Char 角色参数');
    const errs = validate(p);
    if (errs.length) throw new Error(errs[0]);
    const row = {
      id: (p.id || (await getRow(aiRoleId) || {}).id) || VP.uuid(),
      aiRoleId,
      enabled: !!p.enabled,
      maxChars: toNum(p.maxChars),
      maxSentences: toNum(p.maxSentences),
      maxCharsPerSentence: toNum(p.maxCharsPerSentence),
      splitBubble: !!p.splitBubble,
      replyMode: normalizeMode(p.replyMode),
      replyCoalesceDelay: toDelay(p.replyCoalesceDelay),
      updatedAt: VP.now()
    };
    await VP.db.put(TB, row);
    return row;
  }

  /* ---------- Prompt 注入（追加在 systemPrompt 末尾，优先级高于人设表达） ---------- */
  function constraintPrompt(cfg) {
    const c = cfg || {};
    const per = toNum(c.maxCharsPerSentence), sen = toNum(c.maxSentences), total = toNum(c.maxChars);
    return `【回复长度约束，必须遵守】
1. 本次回复不超过 ${sen || '不限'} 句，每句不超过 ${per || '不限'} 字，总字数不超过 ${total || '不限'} 字。
2. 逐句生成，达到句数上限立刻停止，不要续写后续内容。
3. 只输出对话本身，禁止分点罗列、小标题、多余分段换行，括号动作描写控制在10字内。
4. 禁止复述用户原话、禁止多余总结解释。
5. 内容超限优先删减修饰铺垫，保留核心语义。`;
  }

  /* ---------- 句子工具：按 。！？… 切分，保留标点；清理换行与多余空格 ---------- */
  const SENT_SPLIT = /[^。！？…!?]*[。！？…!?]+|[^。！？…!?]+/g;

  function cleanText(raw) {
    return String(raw == null ? '' : raw)
      .replace(/\r/g, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n+/g, '')
      .trim();
  }

  function splitSentences(raw) {
    const t = cleanText(raw);
    if (!t) return [];
    return (t.match(SENT_SPLIT) || [])
      .map(s => s.trim())
      .filter(Boolean);
  }

  /* ---------- 非流式硬截断（按定稿顺序执行） ----------
     返回 { text, sents, ratio, keptLen, rawLen }；保证非空（验收 5）。 */
  function enforceLimits(raw, cfg) {
    const c = cfg || {};
    const per = toNum(c.maxCharsPerSentence), sen = toNum(c.maxSentences), total = toNum(c.maxChars);
    const rawText = String(raw == null ? '' : raw);
    let sents = splitSentences(rawText);

    /* 句数超限 → 只保留前 N 句 */
    if (sen > 0 && sents.length > sen) sents = sents.slice(0, sen);

    /* 单句超限 → 优先在最后一个逗号处截断，否则硬截断，末尾补句号 */
    sents = sents.map(s => {
      if (per > 0 && s.length > per) {
        const head = s.slice(0, per);
        const cut = Math.max(head.lastIndexOf('，'), head.lastIndexOf(','));
        const body = cut > 3 ? head.slice(0, cut + 1) : head;
        return body.replace(/[，,、\s]+$/, '') + '。';
      }
      return s;
    });

    /* 总字数超限 → 从末尾整句删除，禁止半句截断 */
    const lenOf = (arr) => arr.join('').length;
    if (total > 0) {
      while (sents.length > 1 && lenOf(sents) > total) sents.pop();
      if (sents.length === 1 && sents[0].length > total) {
        /* 只剩一句且仍超长（说明没设单句限制）：硬截断到上限内，尽量在逗号收口 */
        let head = sents[0].slice(0, Math.max(1, total - 1));
        const cut = Math.max(head.lastIndexOf('，'), head.lastIndexOf(','));
        sents[0] = (cut > 3 ? head.slice(0, cut + 1) : head).replace(/[，,、\s]+$/, '') + '。';
      }
    }

    /* 空回复兜底：至少保留一句完整内容 */
    if (!sents.length || !sents.join('').trim()) {
      const n = total > 0 ? Math.min(Math.max(total, 4), 20) : 12;
      const fb = cleanText(rawText).slice(0, n);
      sents = [fb ? fb + '。' : '……。'];
    }

    const text = sents.join('');
    return {
      text, sents,
      rawLen: rawText.length,
      keptLen: text.length,
      ratio: rawText.length ? Math.max(0, (rawText.length - text.length) / rawText.length) : 0
    };
  }

  /* ---------- 气泡拆分：多句 → 多条气泡文本 ---------- */
  function splitBubbles(finalText, cfg) {
    const c = cfg || {};
    const sents = splitSentences(finalText);
    if (!c.splitBubble || sents.length <= 1) return [String(finalText == null ? '' : finalText)];
    return sents;
  }

  /* ---------- 流式实时计数（模式 1） ----------
     push 累加增量，check 返回是否应立即停流：
     - 累计句数 ≥ maxSentences
     - 当前句子字数 ≥ maxCharsPerSentence
     - 全文总字数 ≥ maxChars */
  function makeStreamGuard(cfg) {
    const c = cfg || {};
    const per = toNum(c.maxCharsPerSentence), sen = toNum(c.maxSentences), total = toNum(c.maxChars);
    let acc = '';
    const stats = () => {
      const done = (acc.match(/[。！？…!?]+/g) || []).length;   // 已完成句数（标点组）
      let lastEnd = -1;
      '。！？…!?'.split('').forEach(ch => { const i = acc.lastIndexOf(ch); if (i > lastEnd) lastEnd = i; });
      const cur = lastEnd >= 0 ? acc.length - (lastEnd + 1) : acc.length; // 当前未完句字数
      return { totalLen: acc.length, done, cur };
    };
    return {
      push(delta) { acc += String(delta == null ? '' : delta); },
      check() {
        const s = stats();
        if (total > 0 && s.totalLen >= total) return true;
        if (sen > 0 && s.done >= sen) return true;
        if (per > 0 && s.cur >= per) return true;
        return false;
      },
      text() { return acc; }
    };
  }

  /* 停流收尾：半句自动补句号，再过一遍硬截断保证全部上限成立、非空 */
  function finishStreamText(acc, cfg) {
    let t = String(acc == null ? '' : acc).replace(/[ \n]+$/, '').trim();
    if (t && !/[。！？…!?」』"']$/.test(t)) t += '。';
    const r = enforceLimits(t, cfg);
    return r;
  }

  return {
    TB, DEFAULTS, LIMITS, REPLY_MODES, DELAY_MIN, DELAY_MAX,
    normalizeInput, toNum, validate, hasAnyLimit,
    normalizeMode, normalizeDelayInput, toDelay, coalesceMs,
    getRow, loadConfig, effective, saveConfig,
    constraintPrompt, cleanText, splitSentences, enforceLimits, splitBubbles,
    makeStreamGuard, finishStreamText
  };
})();
