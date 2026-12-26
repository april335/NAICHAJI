/* ===== emotion.js · 单 Char 情绪状态 + 内心思考链条（与面具/记忆/世界书完全独立） =====
   存储：emotionStates 表，id = charId 一条；沙盒角色用各自 charId，与正式角色隔离。
   字段：emotionState（枚举 陌生/初识/友好/亲近/亲密，默认 陌生）、
        emotionLog（[{id, createTime, direction, innerText}]）、showInnerSwitch（默认 false）。
   规则：全程无数字分数；状态只能逐级变化（上升≤亲密、下降≤陌生）；不随时间衰减，只由回复触发。
   模型标记 [[心: 内心文本 | 上升/下降/不变]] 在 flow.js 解析后写入日志，正文里被剥离，绝不进气泡。 */
VP.emotion = (() => {
  const TABLE = 'emotionStates';
  const STATES = ['陌生', '初识', '友好', '亲近', '亲密'];
  /* direction 内部只存三值：up/down/flat；展示文案由 DIR_LABEL 提供 */
  const DIR_LABEL = { up: '上升', down: '下降', flat: '不变' };
  const DIR_GLYPH = { up: '↑', down: '↓', flat: '—' };
  const DIR_CLASS = { up: 'emo-up', down: 'emo-down', flat: 'emo-flat' };

  /* 气泡标识用的内存缓存：key = charId -> {switchOn, dir}。
     聊天页首屏 prime() 加载，bubbleLine 同步读取（不 await）。 */
  const cache = new Map();

  function newRow(id) {
    return { id: id, emotionState: '陌生', emotionLog: [], showInnerSwitch: false };
  }
  async function load(id) {
    if (!id) return newRow('__none__');
    let row = await VP.db.get(TABLE, id);
    if (!row) row = newRow(id);
    return row;
  }
  async function save(row) {
    await VP.db.put(TABLE, row);
  }

  function latestDir(row) {
    const log = (row && row.emotionLog) || [];
    if (!log.length) return 'flat';
    const d = log[log.length - 1].direction;
    return (d === 'up' || d === 'down' || d === 'flat') ? d : 'flat';
  }

  /* 首屏加载缓存（聊天页 renderChat 调用，可 fire-and-forget 也可 await 本地读取） */
  async function prime(charId) {
    if (!charId) return;
    const row = await load(charId);
    cache.set(charId, { switchOn: !!row.showInnerSwitch, dir: latestDir(row) });
  }
  function invalidate(charId) {
    if (charId) cache.delete(charId);
    else cache.clear();
  }

  /* 气泡头像下方标识：闭合调用，开关关 / 未 prime / 群聊(无 prime) 一律返回空串 */
  function indicatorHtml(charId) {
    const c = cache.get(charId);
    if (!c || !c.switchOn) return '';
    const dir = c.dir;
    return `<div class="emo-dir ${DIR_CLASS[dir]}" aria-hidden="true">${DIR_GLYPH[dir]}</div>`;
  }
  /* 把标识包到头像下方：仅在 AI 气泡且已 prime 的 Char 才有标识 */
  function wrapAvatar(charId, avatarHtml) {
    const ind = indicatorHtml(charId);
    if (!ind) return avatarHtml;
    return `<div class="avatar-wrap">${avatarHtml}${ind}</div>`;
  }

  /* 每一轮 system 追加一行；默认 陌生也不会省略 */
  async function systemLine(charId) {
    if (!charId) return '';
    const row = await load(charId);
    const st = STATES.indexOf(row.emotionState) >= 0 ? row.emotionState : '陌生';
    return '当前角色对你的情绪状态：' + st;
  }

  async function getState(charId) {
    const row = await load(charId);
    return {
      emotionState: STATES.indexOf(row.emotionState) >= 0 ? row.emotionState : '陌生',
      showInnerSwitch: !!row.showInnerSwitch,
      log: (row.emotionLog || []).slice()
    };
  }

  async function toggleSwitch(charId, on) {
    const row = await load(charId);
    row.showInnerSwitch = !!on;
    await save(row);
    invalidate(charId);
    await prime(charId);
    return row.showInnerSwitch;
  }

  async function clearLog(charId) {
    const row = await load(charId);
    row.emotionLog = [];
    row.emotionState = '陌生';
    await save(row);
    invalidate(charId);
    await prime(charId);
  }

  /* 解析模型标记：[[心: 内心文本 | 上升/下降/不变]]，可出现在回复任意位置但惯例在末尾另起一行。
     取最后一条；解析失败/格式错误按「不变」处理（由 normalizeDir 兜底）。
     返回 {text(已剥离), innerText, direction} 或 null（无标记）。 */
  function parseMarker(text) {
    if (typeof text !== 'string') return null;
    const re = /\[\[心\s*[:：]\s*([\s\S]*?)\s*\]\]/g;
    let m, last = null;
    while ((m = re.exec(text)) !== null) last = m;
    if (!last) return null;
    const body = last[1];
    let innerText = '', direction = 'flat';
    const sep = body.lastIndexOf('|');
    if (sep >= 0) {
      innerText = body.slice(0, sep).trim();
      direction = normalizeDir(body.slice(sep + 1).trim());
    } else {
      innerText = body.trim();
    }
    /* 去掉标记行：先整段删标记，再把可能的空行收成单换行 */
    const cleaned = text.replace(last[0], '').replace(/\n{2,}/g, '\n').trim();
    return { text: cleaned, innerText: innerText.slice(0, 2000), direction };
  }
  function normalizeDir(s) {
    if (s === '上升' || s === 'up') return 'up';
    if (s === '下降' || s === 'down') return 'down';
    return 'flat'; // 不变 / 空 / 任何无法识别的值
  }

  /* 写入一条日志并按 direction 调整状态（逐级，不越界）。
     单次对话最多调用一次 → 最多新增一条日志。 */
  async function appendLog(charId, patch) {
    if (!charId) return null;
    const row = await load(charId);
    const dir = patch.direction === 'up' ? 'up' : (patch.direction === 'down' ? 'down' : 'flat');
    const entry = {
      id: VP.uuid(),
      createTime: VP.now(),
      direction: dir,
      innerText: String(patch.innerText || '').slice(0, 2000)
    };
    if (!Array.isArray(row.emotionLog)) row.emotionLog = [];
    row.emotionLog.push(entry);
    let idx = STATES.indexOf(row.emotionState);
    if (idx < 0) idx = 0;
    if (dir === 'up') { if (idx < STATES.length - 1) idx++; }
    else if (dir === 'down') { if (idx > 0) idx--; }
    row.emotionState = STATES[idx];
    await save(row);
    invalidate(charId);
    await prime(charId);
    return entry;
  }

  /* ============ 半屏面板（从底部滑出，复用主题变量） ============ */
  function openPanel(charId) {
    if (!charId || !VP.h) return;
    const root = document.getElementById('screenRoot') || document.body;
    root.querySelector('#emoSheet') && root.querySelector('#emoSheet').remove();

    const mask = VP.h('div');
    mask.className = 'emo-mask';
    mask.id = 'emoSheet';
    mask.innerHTML = `
      <div class="emo-sheet">
        <div class="emo-sheet-head">
          <span class="emo-sheet-title">情绪与内心记录</span>
          <button class="emo-close" id="emoClose" aria-label="关闭">×</button>
        </div>
        <div class="emo-sheet-body">
          <div class="emo-switch-row">
            <div class="emo-switch-tx">
              <div class="emo-switch-name">展示内心思考链条</div>
              <div class="emo-switch-note">开启=面板展示内心文本+头像下方显示方向标识；关闭=面板隐藏整个日志区块+头像下方标识消失</div>
            </div>
            <button class="switch" id="emoSwitch" type="button"></button>
          </div>
          <div class="emo-state">当前情绪状态：<b id="emoStateText">—</b></div>
          <div class="emo-log" id="emoLog"></div>
        </div>
        <div class="emo-sheet-foot">
          <button class="emo-clear" id="emoClear">清空全部记录</button>
        </div>
      </div>`;
    root.appendChild(mask);

    const sheet = mask.querySelector('.emo-sheet');
    const sw = mask.querySelector('#emoSwitch');
    const stateText = mask.querySelector('#emoStateText');
    const logEl = mask.querySelector('#emoLog');
    const clearBtn = mask.querySelector('#emoClear');

    async function paint() {
      const st = await getState(charId);
      sw.classList.toggle('on', !!st.showInnerSwitch);
      sw.setAttribute('aria-checked', st.showInnerSwitch ? 'true' : 'false');
      stateText.textContent = st.emotionState;
      if (!st.showInnerSwitch) {
        logEl.innerHTML = '<div class="emo-empty">内心思考链条已关闭，开启后这里会显示记录。</div>';
        clearBtn.hidden = true;
        return;
      }
      clearBtn.hidden = false;
      const list = (st.log || []).slice().sort((a, b) => (b.createTime || 0) - (a.createTime || 0));
      if (!list.length) { logEl.innerHTML = '<div class="emo-empty">暂无记录</div>'; return; }
      logEl.innerHTML = list.map(e => {
        const d = DIR_LABEL[e.direction] || '不变';
        const cls = DIR_CLASS[e.direction] || 'emo-flat';
        const t = e.createTime ? (VP.fmtFull ? VP.fmtFull(e.createTime).slice(5, 16) : new Date(e.createTime).toLocaleString()) : '';
        const txt = VP.esc(e.innerText || '');
        return `<div class="emo-log-item"><span class="emo-log-time">${VP.esc(t)}</span>` +
          `<span class="emo-dir ${cls}">${DIR_GLYPH[e.direction] || '—'}</span>` +
          `<span class="emo-log-dir">${d}</span>` +
          `<span class="emo-log-text">${txt}</span></div>`;
      }).join('');
    }

    sw.onclick = async () => {
      const cur = await getState(charId);
      await toggleSwitch(charId, !cur.showInnerSwitch);
      await paint();
    };
    clearBtn.onclick = () => {
      VP.confirmDanger('清空全部记录',
        '将清空该角色的全部情绪日志，情绪状态重置为「陌生」。此操作不可撤销，聊天记录、身份绑定与记忆不受影响。',
        async () => { try { await clearLog(charId); await paint(); VP.toast('已清空'); } catch (e) { VP.toast('清空失败', true); } });
    };
    const close = () => { mask.classList.remove('is-open'); setTimeout(() => mask.remove(), 240); };
    mask.querySelector('#emoClose').onclick = close;
    mask.onclick = (e) => { if (e.target === mask) close(); };
    /* 进场动画 */
    requestAnimationFrame(() => mask.classList.add('is-open'));
    paint();
  }

  return {
    TABLE, STATES,
    prime, invalidate,
    indicatorHtml, wrapAvatar,
    systemLine, getState, toggleSwitch, clearLog,
    parseMarker, appendLog,
    openPanel
  };
})();
