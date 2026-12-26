/* ===== memory.js · 记忆档案 App =====
   一级：Char 列表（头像 / 显示名 / 总结状态 / 长期记忆条数 / 特殊记忆条数 + 搜索）
   二级：该 Char 的「对话总结（分条）」+「四个分区」+「特殊记忆」。
   数据全部读写已有的 charMemory（aiMemories 表，一角色一行）：
     summaryList     = 对话总结分条（序号按数组下标实时生成，不落库）
     selfFacts / knownAboutUser / sharedEvents / relations = 四个分区数组
     specialMemories = 特殊记忆条目
   与聊天模块共用同一条记录，任一处修改另一处即时可见。 */
(() => {

  /* 显示名与存储名都走 store 的统一入口：
     displayName = 备注 → 名字 → 「未命名角色」（仅展示）；
     realName    = 同一套取值规则但不兜底（落库快照用，绝不写入占位文案）。 */
  const dn = (r) => (VP.store.realName ? VP.store.realName(r) : ((r && r.name) || ''));
  const roleTitle = (r) => (VP.store.displayName ? VP.store.displayName(r) : '未命名角色');

  /* 对话总结状态（按最后一条）：无 → 暂无；manualEdited → 已手动修改；否则自动生成 */
  function summaryState(list) {
    if (!list || !list.length) return { text: '暂无总结', cls: 'chip' };
    return list[list.length - 1].manualEdited
      ? { text: '已手动修改', cls: 'chip amber' }
      : { text: '自动生成', cls: 'chip green' };
  }
  const visibleItemCount = (m) => {
    const arr = Array.isArray(m && m.specialMemories) ? m.specialMemories
      : (Array.isArray(m && m.memoryItems) ? m.memoryItems : []);
    return arr.filter(x => !x.hidden).length;
  };
  /* 记忆模式说明：全局页与单角色弹窗共用一份措辞，避免两处写法漂移 */
  const MODE_DESC = {
    auto: '系统按默认规则总结：每约 10 条消息生成一条回顾，直接生效，你仍可手改。',
    user: '由你定标准：写一条自定义总结指令，按它生成并直接生效。',
    off: '停止新增自动回顾，只保留原始消息和你手动写的记忆；已有记忆不会删除。'
  };
  const modeLabel = (k) => (VP.store.MEMORY_MODE_LABEL && VP.store.MEMORY_MODE_LABEL[k]) || k;
  const sectionTotal = (m) => VP.store.MEMORY_SECTIONS.reduce((n, s) => {
    const arr = Array.isArray(m && m[s.key]) ? m[s.key] : [];
    return n + arr.length;
  }, 0);

  /* 搜索命中高亮：先转义再包 <mark>，只对正文生效（标签 / 对象名不参与匹配也不高亮）。
     用 indexOf 而不是正则，避免用户输入 . * ( 之类字符被当成正则元字符。 */
  function highlight(text, kw) {
    const src = String(text == null ? '' : text);
    const k = String(kw == null ? '' : kw).trim();
    if (!k) return VP.esc(src);
    const low = src.toLowerCase(), kl = k.toLowerCase();
    let out = '', i = 0;
    while (i <= src.length) {
      const at = low.indexOf(kl, i);
      if (at < 0) break;
      out += VP.esc(src.slice(i, at)) + '<mark class="mem-hl">' + VP.esc(src.slice(at, at + k.length)) + '</mark>';
      i = at + k.length;
      if (!k.length) break;
    }
    return out + VP.esc(src.slice(i));
  }

  /* ============ 一级：Char 列表 ============ */
  async function renderMemory() {
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">记忆档案</div></div>
      <div class="body">
        <div class="search">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9aa1a9" stroke-width="1.8"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>
          <input id="memSearch" placeholder="搜索 Char">
        </div>
        <div class="mem-sec">
          <div class="mem-hd">
            <span class="mem-t">默认记忆模式</span>
            <span class="mem-cnt">全局默认 · 单角色可覆盖</span>
          </div>
          <div class="mem-modes" id="modeRow"></div>
          <p class="mem-desc" id="modeDesc"></p>
        </div>
        <div class="mem-sec" id="memUsageCard"></div>
        <div class="list" id="memList"></div>
        <div class="group-gap"></div>
        <div class="note">每个 Char 一条记忆档案。对话按轮数触发，生成一条条「对话回顾」参与对话；四段长期记忆按「自身 → 关于用户 → 共同经历 → 关于他人」注入；特殊记忆只在档案内查看。全部读写同一份数据。</div>
      </div>`;

    const roles = await VP.store.listRoles();
    const rows = await VP.store.listCharMemories();
    const byRole = new Map((rows || []).map(r => [r.aiRoleId, r]));
    const list = view.querySelector('#memList');

    /* 默认记忆模式（全局）：三选一，切换后所有「跟随全局」的角色一起生效 */
    const modeRow = view.querySelector('#modeRow');
    const modeDesc = view.querySelector('#modeDesc');
    const settings = await VP.store.getSettings();
    const curMode = VP.store.normalizeMemoryMode(settings.memoryMode, 'auto');
    modeRow.innerHTML = VP.store.MEMORY_MODES.map(k =>
      `<button type="button" class="mem-mode${k === curMode ? ' on' : ''}" data-m="${k}">${VP.esc(modeLabel(k))}</button>`
    ).join('');
    modeDesc.textContent = MODE_DESC[curMode] || '';
    modeRow.querySelectorAll('[data-m]').forEach(btn => {
      btn.onclick = async () => {
        if (btn.dataset.m === curMode) return;
        await VP.store.saveMemoryMode({ mode: btn.dataset.m });
        VP.toast('默认记忆模式已更新');
        VP.rerender();
      };
    });

    /* 记忆与 API 用量入口：档位 / 近 7 天总结次数 / 预计调用密度，点进去改策略 */
    const usageCard = view.querySelector('#memUsageCard');
    try {
      const stg = await VP.store.memoryStrategyOf();
      const usage = await VP.store.memoryUsage({ days: 7 });
      const presetName = (VP.store.MEMORY_PRESET_LABEL && VP.store.MEMORY_PRESET_LABEL[stg.preset]) || '平衡';
      const estimate = VP.store.memoryCallEstimate(stg);
      usageCard.innerHTML = `
        <div class="mem-hd"><span class="mem-t">记忆与 API 用量</span><span class="mem-cnt">近 7 天 · 仅本地统计</span></div>
        <button class="mem-op" id="btnUsage" style="margin-top:10px">
          <b>调用策略：${VP.esc(presetName)}档 · 每 100 条约 ${estimate} 次总结</b>
          <span>总结 ${usage.summaryCalls} 次 · 聊天 ${usage.chatCalls} 次 · 本地摘要 ${usage.localWrites} 条</span>
        </button>
        <p class="mem-desc">空闲合并 / 关键事件 / 本地摘要 / 副 API：把「每 10 条调一次」压到「聊完只调 1 次」甚至 0 次。</p>`;
      usageCard.querySelector('#btnUsage').onclick = () => VP.go('memoryUsage');
    } catch (e) {
      usageCard.style.display = 'none';
    }

    function draw(keyword) {
      const kw = String(keyword || '').trim().toLowerCase();
      /* 名字与备注都参与匹配（备注存在时也要能按原名搜到），不区分大小写 */
      const hay = (r) => [r.remark, r.name, roleTitle(r)]
        .map(v => String(v == null ? '' : v)).join(' ').toLowerCase();
      const hits = roles.filter(r => !kw || hay(r).includes(kw));
      if (!roles.length) {
        list.innerHTML = VP.empty({ icon: '🧠', title: '没有记忆数据', sub: '先去通讯录新增 Char，聊过天之后这里会自动积累记忆', cta: '新增 Char 角色', id: 'memNewRole' }).replace('class="empty"', 'class="empty" style="padding:34px 20px"');
        return;
      }
      if (!hits.length) {
        list.innerHTML = '<div class="empty" style="padding:28px">没有匹配的 Char</div>';
        return;
      }
      list.innerHTML = '';
      hits.forEach(r => {
        const m = byRole.get(r.id);
        /* 未迁移的老行（只有整段 memoryContent）也按「1 条」显示，避免误报暂无总结 */
        const summaries = (m && Array.isArray(m.summaryList) && m.summaryList.length)
          ? m.summaryList
          : (m && String(m.memoryContent || '').trim() ? [{ manualEdited: m.memorySource === 'manual' }] : []);
        const st = summaryState(summaries);
        const n = visibleItemCount(m);
        const nSec = sectionTotal(m);
        const row = VP.h('row');
        row.innerHTML = `${VP.avatarHtml(r, 'sm')}
          <div class="grow">
            <div class="t">${VP.esc(roleTitle(r))}</div>
            <div class="s">总结：${VP.esc(st.text)} · 长期记忆 ${nSec} 条 · 特殊记忆 ${n} 条</div>
          </div>
          <span class="mem-arw">›</span>`;
        row.onclick = () => VP.go('memoryChar', { roleId: r.id });
        list.appendChild(row);
      });
    }

    view.querySelector('#memSearch').oninput = (e) => draw(e.target.value);
    view.querySelector('[data-back]').onclick = () => VP.back();
    list.addEventListener('click', (e) => { if (e.target.closest('#memNewRole')) VP.go('roleEdit', { mode: 'new' }); });
    if (!roles.length) {
      list.innerHTML = VP.empty({ icon: '🧠', title: '没有记忆数据', sub: '先去通讯录新增 Char，聊过天之后这里会自动积累记忆', cta: '新增 Char 角色', id: 'memNewRole' }).replace('class="empty"', 'class="empty" style="padding:34px 20px"');
    } else draw('');
    return view;
  }
  VP.registerView('memory', renderMemory);

  /* ============ 二级：单个 Char 的记忆档案 ============ */
  async function renderMemoryChar(params) {
    const roleId = params && params.roleId;
    const role = roleId ? await VP.store.getRole(roleId) : null;
    if (!role) {
      const v = VP.h('view');
      v.innerHTML = `<div class="nav"><button class="back" data-back>←</button><div class="title">记忆档案</div></div>
        <div class="body"><div class="empty">角色不存在或已被删除</div></div>`;
      v.querySelector('[data-back]').onclick = () => VP.back();
      return v;
    }

    const roles = await VP.store.listRoles();
    const roleMap = new Map(roles.map(r => [r.id, r]));
    /* 显示名统一走 roleTitle：备注 → 名字 → 「未命名角色」。
       联系人在世时以最新名字为准；已被删除时用条目里的快照；两者都没有才显示「未指定对象」。 */
    const targetName = (it) => {
      const live = it.targetId ? roleMap.get(it.targetId) : null;
      if (live) return roleTitle(live);
      return String(it.targetName || '').trim() || '未指定对象';
    };
    let showHidden = false;
    let tagFilter = '';                  // '' = 全部；否则为 MEMORY_TAGS 的 key
    let selMode = false;                 // 批量选择模式
    const selIds = new Set();            // 已勾选的特殊记忆 id
    let keyword = '';                    // 二级页搜索关键词（空 = 正常视图）
    let searchSeq = 0;                   // 输入竞态令牌：只渲染最后一次输入的结果

    /* 四个分区：标题与注入时完全一致，顺序固定不可调 */
    const secHtml = VP.store.MEMORY_SECTIONS.map(s => `
        <div class="mem-sec">
          <div class="mem-hd">
            <span class="mem-t">${s.title}</span>
            <span class="mem-cnt" id="cnt-${s.key}">0 条</span>
            <button class="mem-add" data-add="${s.key}">＋ 新增</button>
          </div>
          <div id="sec-${s.key}"></div>
        </div>`).join('');

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">${VP.esc(roleTitle(role))}</div></div>
      <div class="body">
        <div class="search mem-search">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9aa1a9" stroke-width="1.8"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>
          <input id="msInput" placeholder="搜索总结 / 分区 / 特殊记忆" autocomplete="off">
        </div>
        <div class="ms-result" id="msResult"></div>

        <div class="mem-sec" id="memHealth"></div>

        <div class="mem-sec">
          <div class="mem-hd">
            <span class="mem-t">对话总结</span>
            <span class="mem-cnt" id="sumStat">0 条</span>
            <button class="mem-add" id="sumClear">全部清空</button>
          </div>
          <div id="sumList"></div>
        </div>

        ${secHtml}

        <div class="mem-sec">
          <div class="mem-hd">
            <span class="mem-t">特殊记忆</span>
            <span class="mem-cnt" id="itemCount">0 条</span>
            <button class="mem-add sub" id="selToggle">选择</button>
            <button class="mem-add" id="addItem">＋ 新增</button>
          </div>
          <div class="mi-filter" id="tagFilter"></div>
          <div class="mi-selbar" id="selBar"></div>
          <div id="itemList"></div>
          <div id="hiddenBar"></div>
        </div>
        <div class="note">对话每满触发轮数就会自动生成一条「对话回顾」，追加在末尾、不覆盖旧条；手动改过的条目标「已手动修改」。四段长期记忆按「自身 → 关于用户 → 共同经历 → 关于他人」的顺序注入，各段不设条数上限。</div>
      </div>`;

    /* ---------- 对话总结（分条） ---------- */
    /* 消息序号表：把 fromMessageId / toMessageId 换算成「第 N–M 条消息」 */
    let msgIndex = new Map();
    async function loadMsgIndex() {
      try {
        const sessions = await VP.db.getAll('chatSessions');
        const s = sessions
          .filter(x => x.aiRoleId === roleId && !x.isGroup)
          .sort((a, b) => (b.lastMessageTime || 0) - (a.lastMessageTime || 0))[0];
        if (!s) return;
        const all = (await VP.db.getAll('chatMessages')).filter(x => x.sessionId === s.id);
        all.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        msgIndex = new Map(all.map((m, i) => [m.id, i + 1]));
      } catch (e) { /* 区间显示降级为「未记录区间」 */ }
    }
    const rangeText = (s) => {
      if (!s.fromMessageId || !s.toMessageId) return '未记录区间';
      const a = msgIndex.get(s.fromMessageId);
      const b = msgIndex.get(s.toMessageId);
      if (!a || !b) return '原消息已删除';
      return `第 ${a}–${b} 条消息`;
    };

    /* ---------- 行模板 + 动作绑定（正常视图与搜索结果共用一套，格式与操作完全一致） ---------- */
    function summaryRowHtml(s, no, kw) {
      return `
        <div class="sum-row" data-id="${s.id}">
          <div class="sum-hd">
            <span class="sum-no">${no}</span>
            <span class="${s.manualEdited ? 'chip amber' : 'chip green'}">${s.manualEdited ? '已手动修改' : '自动生成'}</span>
            ${s.visibility === 'truth' ? '<span class="chip amber">真相</span>' : ''}
            ${s.space === 'alt' ? '<span class="chip">分身</span>' : ''}
            <span class="sum-range">${VP.esc(rangeText(s))}</span>
            <span class="sum-cnt">${s.text.length} 字</span>
          </div>
          <p class="sum-body">${kw ? highlight(s.text, kw) : VP.esc(s.text)}</p>
          <div class="mi-acts">
            <button data-a="edit">编辑</button>
            <button data-a="regen">重新生成</button>
            <button data-a="del" class="danger">删除</button>
          </div>
        </div>`;
    }

    function bindSummaryRows(box, list) {
      box.querySelectorAll('.sum-row').forEach(row => {
        const id = row.dataset.id;
        const item = list.find(x => x.id === id);
        if (!item) return;
        row.querySelectorAll('[data-a]').forEach(btn => {
          btn.onclick = async (e) => {
            e.stopPropagation();
            const a = btn.dataset.a;
            if (a === 'edit') return openSummaryEdit(roleId, item, refreshAll);
            if (a === 'regen') {
              if (btn.disabled) return;
              const old = btn.textContent;
              btn.disabled = true; btn.textContent = '生成中…';
              try {
                await VP.store.regenerateSummary(roleId, id);
                VP.toast('已重新生成');
                await refreshAll();
              } catch (err) {
                VP.toast((err && err.message) || '生成失败，请重试', true);
                btn.disabled = false; btn.textContent = old;
              }
              return;
            }
            if (a === 'del') {
              VP.confirmDanger('删除这条总结', `删除第 ${list.findIndex(x => x.id === id) + 1} 条总结？后面的序号会自动前移。`, async () => {
                await VP.store.deleteSummary(roleId, id);
                VP.toast('已删除');
                await refreshAll();               // 序号按新下标实时重排
              });
            }
          };
        });
      });
    }

    async function drawSummaries() {
      const list = await VP.store.listSummaries(roleId);
      const chars = list.reduce((n, x) => n + x.text.length, 0);
      view.querySelector('#sumStat').textContent = `${list.length} 条 · ${chars} 字`;
      const box = view.querySelector('#sumList');
      if (!list.length) {
        box.innerHTML = '<div class="mem-empty" style="padding:14px 0">还没有对话总结：聊满触发轮数后会自动生成一条，追加在末尾。</div>';
        return;
      }
      box.innerHTML = list.map((s, i) => summaryRowHtml(s, i + 1)).join('');
      bindSummaryRows(box, list);
    }

    /* ---------- 记忆体检卡：当前模式 / 未总结条数 / 最近总结 / 最近失败 ---------- */
    async function drawHealth() {
      const box = view.querySelector('#memHealth');
      if (!box) return;
      let h;
      try { h = await VP.store.memoryHealth(roleId); } catch (e) { box.innerHTML = ''; return; }
      const own = h.source === 'role';
      const sess = h.source === 'session';
      const lastTxt = h.lastAt ? VP.fmtFull(h.lastAt).slice(0, 16) : '还没有';
      box.innerHTML = `
        <div class="mem-hd">
          <span class="mem-t">记忆体检</span>
          <span class="chip ${h.mode === 'off' ? 'amber' : 'green'}">${VP.esc(modeLabel(h.mode))}${sess ? ' · 本会话已覆盖' : (own ? ' · 此角色' : ' · 跟随全局')}</span>
          <button class="mem-add" id="memModeBtn">设置</button>
        </div>
        <div class="mem-health">
          <div><b>${h.unsummarized}</b><span>条未总结</span></div>
          <div><b>${h.count}</b><span>条对话回顾</span></div>
          <div><b>${VP.esc(lastTxt)}</b><span>最近一次总结</span></div>
        </div>
        <p class="mem-desc">${VP.esc(MODE_DESC[h.mode] || '')}</p>
        ${sess ? '<p class="mem-desc">当前模式来自「聊天信息 → 记忆与用量 → 本会话」的覆盖；这里设置的是角色级模式，会被本会话覆盖。</p>' : ''}
        ${(h.paused && h.mode !== 'off') ? '<p class="mem-desc">本会话的自动总结已在聊天设置里手动关闭。</p>' : ''}
        ${h.pending ? `<p class="mem-desc">上次生成失败：${VP.esc(String(h.pending.lastError || '总结生成失败'))}（${Number(h.pending.rounds) || 0} 条待补跑）</p>` : ''}
        ${h.lastError ? `<p class="mem-desc err">最近失败：${VP.esc(h.lastError)}</p>` : ''}`;
      const btn = box.querySelector('#memModeBtn');
      if (btn) btn.onclick = () => openModeDialog(roleId, () => VP.rerender());
    }

    /* 任何一处改动后统一刷新：正常视图 + （搜索中）结果列表 */
    async function refreshAll() {
      await drawHealth();
      await drawSummaries();
      await drawSections();
      await drawItems();
      if (keyword.trim()) await renderSearch();
    }


    /* ---------- 特殊记忆：标签筛选条 ----------
       全部 + 五个标签，每项带该类条数；默认「全部」，点击切换。
       计数只算当前可见范围（展开/收起已隐藏时随之变化），筛选同时生效于批量选择。 */
    function drawTagFilter(all) {
      const pool = showHidden ? all : all.filter(x => !x.hidden);
      const cnt = { '': pool.length };
      VP.store.MEMORY_TAGS.forEach(t => { cnt[t.key] = pool.filter(x => x.tag === t.key).length; });
      const chip = (key, label, cls) => `
        <button type="button" class="mi-fbtn${cls ? ' ' + cls : ''}${tagFilter === key ? ' on' : ''}" data-f="${key}">
          ${label}<span class="mi-fn">${cnt[key] || 0}</span>
        </button>`;
      const box = view.querySelector('#tagFilter');
      box.innerHTML = chip('', '全部')
        + VP.store.MEMORY_TAGS.map(t => chip(t.key, t.label, 'mtag-' + t.key)).join('');
      box.querySelectorAll('[data-f]').forEach(b => {
        b.onclick = () => { tagFilter = b.dataset.f; drawItems(); };
      });
    }

    /* ---------- 特殊记忆：批量选择条 ---------- */
    function drawSelBar(filtered) {
      const bar = view.querySelector('#selBar');
      const toggle = view.querySelector('#selToggle');
      if (toggle) toggle.textContent = selMode ? '完成' : '选择';
      bar.classList.toggle('on', selMode);
      if (!selMode) { bar.innerHTML = ''; return; }
      const allPicked = filtered.length > 0 && filtered.every(x => selIds.has(x.id));
      bar.innerHTML = `
        <span class="mi-seln">已选 <b>${selIds.size}</b> 条</span>
        <button type="button" class="mi-selb" id="selAll">${allPicked ? '取消全选' : '全选'}</button>
        <button type="button" class="mi-selb danger" id="selDel"${selIds.size ? '' : ' disabled'}>删除</button>
        <button type="button" class="mi-selb" id="selCancel">取消</button>`;
      bar.querySelector('#selAll').onclick = () => {
        if (allPicked) filtered.forEach(x => selIds.delete(x.id));
        else filtered.forEach(x => selIds.add(x.id));
        drawItems();
      };
      bar.querySelector('#selDel').onclick = () => {
        const ids = Array.from(selIds);
        if (!ids.length) return;
        VP.confirmDanger('删除特殊记忆', `删除选中的 ${ids.length} 条特殊记忆？`, async () => {
          const n = await VP.store.deleteMemoryItems(roleId, ids);
          selIds.clear();
          VP.toast(`已删除 ${n} 条`);
          await refreshAll();
        });
      };
      bar.querySelector('#selCancel').onclick = () => { selMode = false; selIds.clear(); drawItems(); };
    }

    /* ---------- 特殊记忆：长按快捷菜单（编辑 / 置顶 / 删除） ---------- */
    function openRowMenu(row, item) {
      const r = row.getBoundingClientRect();
      const menu = VP.msgMenu;
      if (!menu || !menu.open) return;
      menu.open({
        anchor: { top: r.top, bottom: r.bottom, left: r.left, width: r.width },
        anchorEl: row,
        actions: [
          { key: 'edit', label: '编辑' },
          { key: 'pin', label: item.pinned ? '取消置顶' : '置顶' },
          { key: 'del', label: '删除', danger: true }
        ],
        onSelect: async (a) => {
          if (!a) return;
          if (a.key === 'edit') return openItemDialog(roleId, item, refreshAll);
          if (a.key === 'pin') {
            await VP.store.toggleMemoryItemPin(roleId, item.id);
            VP.toast(item.pinned ? '已取消置顶' : '已置顶');
            return refreshAll();
          }
          if (a.key === 'del') {
            VP.confirmDanger('删除特殊记忆', `删除这条「${item.tag ? VP.store.memoryTagLabel(item.tag) : '未标标签'}」记忆？`, async () => {
              await VP.store.deleteMemoryItem(roleId, item.id);
              VP.toast('已删除');
              await refreshAll();
            });
          }
        }
      });
    }

    /* 长按 420ms 触发；按下后移动超过 8px 或抬手即取消，与桌面图标长按同一手感 */
    function bindLongPress(row, item) {
      let timer = null;
      let start = null;
      const clear = () => {
        if (timer) { clearTimeout(timer); timer = null; }
        row.classList.remove('is-press');
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', clear, true);
        window.removeEventListener('pointercancel', clear, true);
      };
      const onMove = (ev) => {
        if (!start) return;
        if (Math.abs((ev.clientX || 0) - start.x) > 8 || Math.abs((ev.clientY || 0) - start.y) > 8) clear();
      };
      row.addEventListener('pointerdown', (e) => {
        if (e && e.button != null && e.button > 0) return;
        start = { x: e.clientX || 0, y: e.clientY || 0 };
        row.classList.add('is-press');
        timer = setTimeout(() => {
          timer = null;
          row.classList.remove('is-press');
          start = null;
          window.removeEventListener('pointermove', onMove, true);
          window.removeEventListener('pointerup', clear, true);
          window.removeEventListener('pointercancel', clear, true);
          openRowMenu(row, item);
        }, 420);
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', clear, true);
        window.addEventListener('pointercancel', clear, true);
      });
    }

    /* ---------- 特殊记忆：行模板 + 动作绑定 ---------- */
    function specialRowHtml(it, opts) {
      const o = opts || {};
      const picked = !!o.picked;
      return `
        <div class="mi-row${it.pinned ? ' is-pin' : ''}${it.hidden ? ' is-hidden' : ''}${o.selMode ? ' is-sel' : ''}${picked ? ' is-picked' : ''}" data-id="${it.id}">
          <div class="mi-hd">
            ${o.selMode ? `<span class="mi-chk${picked ? ' on' : ''}">${picked ? '✓' : ''}</span>` : ''}
            ${it.tag
              ? `<span class="mtag mtag-${it.tag}">${VP.esc(VP.store.memoryTagLabel(it.tag))}</span>`
              : '<span class="mtag mtag-none">未标标签</span>'}
            <span class="mi-time">${VP.fmtTime(it.createTime)}</span>
            ${it.pinned ? '<span class="mi-pin">置顶</span>' : ''}
            ${it.hidden ? '<span class="mi-pin" style="color:var(--ink-3)">已隐藏</span>' : ''}
          </div>
          <p class="mi-cn">${o.kw ? highlight(it.text, o.kw) : VP.esc(it.text)}</p>
          <div class="mi-acts">
            <button data-a="edit">编辑</button>
            <button data-a="pin">${it.pinned ? '取消置顶' : '置顶'}</button>
            <button data-a="hide">${it.hidden ? '取消隐藏' : '隐藏'}</button>
            <button data-a="del" class="danger">删除</button>
          </div>
        </div>`;
    }

    function bindSpecialRows(box, list) {
      box.querySelectorAll('.mi-row').forEach(row => {
        const id = row.dataset.id;
        const item = list.find(x => x.id === id);
        if (!item) return;
        bindLongPress(row, item);
        row.querySelectorAll('[data-a]').forEach(btn => {
          btn.onclick = async (e) => {
            e.stopPropagation();
            const a = btn.dataset.a;
            if (a === 'edit') return openItemDialog(roleId, item, refreshAll);
            if (a === 'pin') {
              await VP.store.toggleMemoryItemPin(roleId, id);
              VP.toast(item.pinned ? '已取消置顶' : '已置顶');
              return refreshAll();
            }
            if (a === 'hide') {
              await VP.store.updateMemoryItem(roleId, id, { hidden: !item.hidden });
              VP.toast(item.hidden ? '已取消隐藏' : '已隐藏，可在底部展开恢复');
              return refreshAll();
            }
            if (a === 'del') {
              VP.confirmDanger('删除特殊记忆', `删除这条「${item.tag ? VP.store.memoryTagLabel(item.tag) : '未标标签'}」记忆？`, async () => {
                await VP.store.deleteMemoryItem(roleId, id);
                VP.toast('已删除');
                await refreshAll();
              });
            }
          };
        });
      });
    }

    /* ---------- 特殊记忆列表 ---------- */
    async function drawItems() {
      const all = await VP.store.listMemoryItems(roleId, { includeHidden: true });
      const hiddenCount = all.filter(x => x.hidden).length;
      const pool = all.filter(x => showHidden || !x.hidden);
      const list = tagFilter ? pool.filter(x => x.tag === tagFilter) : pool;
      const box = view.querySelector('#itemList');
      view.querySelector('#itemCount').textContent = `${all.filter(x => !x.hidden).length} 条`;

      drawTagFilter(all);
      drawSelBar(list);

      if (!list.length) {
        box.innerHTML = `<div class="mem-empty" style="padding:16px 0">${
          tagFilter ? '这个标签下还没有记忆'
            : (showHidden ? '还没有特殊记忆' : '还没有特殊记忆，点右上「＋ 新增」记下第一条')
        }</div>`;
      } else {
        box.innerHTML = list.map(it => specialRowHtml(it, {
          selMode, picked: selIds.has(it.id)
        })).join('');
        if (selMode) {
          box.querySelectorAll('.mi-row').forEach(row => {
            const id = row.dataset.id;
            row.onclick = () => {
              if (selIds.has(id)) selIds.delete(id); else selIds.add(id);
              drawItems();
            };
          });
        } else {
          bindSpecialRows(box, list);
        }
      }

      const bar = view.querySelector('#hiddenBar');
      if (hiddenCount && !showHidden) {
        bar.innerHTML = `<button class="mem-hide-toggle" id="showHidden">显示已隐藏（${hiddenCount}）</button>`;
        bar.querySelector('#showHidden').onclick = () => { showHidden = true; drawItems(); };
      } else if (hiddenCount && showHidden) {
        bar.innerHTML = `<button class="mem-hide-toggle" id="foldHidden">收起已隐藏（${hiddenCount}）</button>`;
        bar.querySelector('#foldHidden').onclick = () => { showHidden = false; drawItems(); };
      } else {
        bar.innerHTML = '';
      }
    }

    /* ---------- 四分区：行模板 + 动作绑定 ---------- */
    function sectionRowHtml(it, key, kw) {
      const who = key === 'relations' ? `<span class="mi-who">${VP.esc(targetName(it))}</span>` : '';
      return `<div class="mi-row" data-id="${it.id}">
        ${who ? `<div class="mi-hd">${who}</div>` : ''}
        <p class="mi-cn">${kw ? highlight(it.text, kw) : VP.esc(it.text)}</p>
        <div class="mi-hd" style="margin-top:6px">
          <span class="mi-time">${VP.fmtTime(it.createTime)}</span>
          ${it.isManual ? '<span class="mi-pin" style="color:var(--ink-3)">手动</span>' : ''}
        </div>
        <div class="mi-acts">
          <button data-a="edit">编辑</button>
          <button data-a="del" class="danger">删除</button>
        </div>
      </div>`;
    }

    function bindSectionRows(box, items, key) {
      box.querySelectorAll('.mi-row').forEach(row => {
        const id = row.dataset.id;
        const item = items.find(x => x.id === id);
        if (!item) return;
        row.querySelectorAll('[data-a]').forEach(btn => {
          btn.onclick = async (e) => {
            e.stopPropagation();
            const a = btn.dataset.a;
            if (a === 'edit') return openSectionDialog(roleId, item, key, refreshAll);
            if (a === 'del') {
              VP.confirmDanger('删除记忆', `删除这条「${VP.store.sectionLabel(key)}」记忆？`, async () => {
                await VP.store.deleteMemorySectionItem(roleId, id);
                VP.toast('已删除');
                await refreshAll();
              });
            }
          };
        });
      });
    }

    /* ---------- 四分区列表 ---------- */
    async function drawSections() {
      const sections = await VP.store.listMemorySections(roleId);
      VP.store.MEMORY_SECTIONS.forEach(s => {
        const items = sections[s.key] || [];
        const cnt = view.querySelector(`#cnt-${s.key}`);
        if (cnt) cnt.textContent = `${items.length} 条`;
        const box = view.querySelector(`#sec-${s.key}`);
        if (!box) return;
        if (!items.length) {
          box.innerHTML = '<div class="mem-empty" style="padding:12px 0">这一分区还没有记忆，点「+ 新增」手动补一条</div>';
          return;
        }
        box.innerHTML = items.map(it => sectionRowHtml(it, s.key)).join('');
        bindSectionRows(box, items, s.key);
      });
    }
    /* ---------- 二级页搜索：只匹配正文，按分区分组，命中高亮 ----------
       搜索态隐藏全部分区卡片与标签筛选条，只留结果列表；清空输入恢复原视图。
       不搜标签、不搜对象名；结果行沿用正常视图的行模板与动作绑定，编辑 / 删除照常可用。 */
    /* 搜索态下要收起的块：所有分区卡片（对话总结 + 四分区 + 特殊记忆，含标签筛选条、选择条）
       以及底部的说明文字，保证「只显示结果列表」。 */
    function setSectionsHidden(hide) {
      view.querySelectorAll('.body > .mem-sec, .body > .note')
        .forEach(el => el.classList.toggle('is-hide', !!hide));
    }
    async function renderSearch() {
      const seq = ++searchSeq;
      const kw = keyword.trim();
      const box = view.querySelector('#msResult');
      if (!kw) {
        box.classList.remove('on');
        box.innerHTML = '';
        setSectionsHidden(false);
        return;
      }
      box.classList.add('on');
      setSectionsHidden(true);

      const low = kw.toLowerCase();
      const hit = (text) => String(text == null ? '' : text).toLowerCase().includes(low);

      const summaries = await VP.store.listSummaries(roleId);
      const sections = await VP.store.listMemorySections(roleId);
      const allItems = await VP.store.listMemoryItems(roleId, { includeHidden: true });
      if (seq !== searchSeq) return;                 // 已有更新的输入，丢弃这次结果

      const groups = [];
      const sumHits = summaries
        .map((s, i) => ({ s, no: i + 1 }))
        .filter(x => hit(x.s.text));
      if (sumHits.length) {
        groups.push({
          title: '对话总结', count: sumHits.length, kind: 'summary', list: summaries,
          html: sumHits.map(x => summaryRowHtml(x.s, x.no, kw)).join('')
        });
      }
      VP.store.MEMORY_SECTIONS.forEach(sec => {
        const hits = (sections[sec.key] || []).filter(it => hit(it.text));
        if (!hits.length) return;
        groups.push({
          /* 组标题与分区卡片的标题取同一个字段，避免「卡片叫A、结果组叫B」 */
          title: sec.title, count: hits.length, kind: 'section', key: sec.key, list: hits,
          html: hits.map(it => sectionRowHtml(it, sec.key, kw)).join('')
        });
      });
      const itemHits = allItems.filter(it => !it.hidden && hit(it.text));
      if (itemHits.length) {
        groups.push({
          title: '特殊记忆', count: itemHits.length, kind: 'special', list: itemHits,
          html: itemHits.map(it => specialRowHtml(it, { kw })).join('')
        });
      }

      if (!groups.length) {
        box.innerHTML = '<div class="mem-sec"><div class="mem-empty" style="padding:14px 0">没有匹配的记忆</div></div>';
        return;
      }
      box.innerHTML = groups.map((g, i) => `
        <div class="mem-sec">
          <div class="mem-hd">
            <span class="mem-t">${VP.esc(g.title)}</span>
            <span class="mem-cnt">${g.count} 条</span>
          </div>
          <div data-gi="${i}">${g.html}</div>
        </div>`).join('');
      groups.forEach((g, i) => {
        const host = box.querySelector(`[data-gi="${i}"]`);
        if (!host) return;
        if (g.kind === 'summary') bindSummaryRows(host, g.list);
        else if (g.kind === 'special') bindSpecialRows(host, g.list);
        else bindSectionRows(host, g.list, g.key);
      });
    }

    view.querySelectorAll('[data-add]').forEach(btn => {
      btn.onclick = () => openSectionDialog(roleId, null, btn.dataset.add);
    });

    view.querySelector('#addItem').onclick = () => openItemDialog(roleId, null);
    /* 批量选择：进入后行内出现勾选框，点行切换选中；「完成 / 取消」退出并清空已选 */
    view.querySelector('#selToggle').onclick = () => {
      selMode = !selMode;
      selIds.clear();
      drawItems();
    };

    /* ---------- 对话总结：全部清空 ---------- */
    view.querySelector('#sumClear').onclick = () => {
      VP.confirmDanger('清空全部对话总结', '会删除该 Char 的所有对话回顾条目（长期记忆与特殊记忆不受影响）。', async () => {
        await VP.store.clearSummaries(roleId);
        VP.toast('对话总结已清空');
        VP.rerender();
      });
    };

    view.querySelector('[data-back]').onclick = () => VP.back();
    /* 输入即搜：每次输入直接过滤，不需要确认按钮；清空输入自动回到原视图 */
    const msInput = view.querySelector('#msInput');
    msInput.oninput = () => { keyword = msInput.value; renderSearch(); };
    await loadMsgIndex();
    await drawHealth();
    await drawSummaries();
    await drawSections();
    await drawItems();
    return view;
  }
  VP.registerView('memoryChar', renderMemoryChar);

  /* ============ 对话总结：单独编辑 ============ */
  /* after：改完后的刷新方式。搜索结果里传 refreshAll（保留关键词），
     其它入口不传 → 沿用整页重绘。 */
  function openSummaryEdit(roleId, item, after) {
    VP.alert({
      title: '编辑这条总结',
      okText: '保存',
      html: `<textarea class="inp" id="sumEdit" style="min-height:200px;font-size:13px;line-height:1.6" placeholder="这一段对话的总结">${VP.esc(item.text)}</textarea>
        <p class="wt-tip">不超过 ${VP.store.SUMMARY_TEXT_MAX || 400} 字；保存后这条标注为「已手动修改」，后续自动流程不会覆盖它。</p>`,
      onOk: async () => {
        const text = document.getElementById('sumEdit').value.trim();
        if (!text) { VP.toast('正文不能为空', true); return false; }
        const r = await VP.store.updateSummary(roleId, item.id, { text, manualEdited: true });
        if (!r) { VP.toast('保存失败，请重试', true); return false; }
        VP.toast('已保存');
        if (typeof after === 'function') after(); else VP.rerender();
        return true;
      }
    });
  }

  /* ============ 记忆模式：单角色覆盖 ============
     '' = 跟随全局；auto / user / off = 覆盖。选「用户主导」时可写自定义总结指令。 */
  async function openModeDialog(roleId, after) {
    const role = await VP.store.getRole(roleId);
    if (!role) { VP.toast('角色不存在', true); return; }
    const s = await VP.store.getSettings();
    const globalMode = VP.store.normalizeMemoryMode(s.memoryMode, 'auto');
    const curMode = VP.store.normalizeMemoryMode(role.summaryMode, '');
    const curIns = String(role.summaryInstruction || '').trim();
    let picked = curMode;
    const op = (v, title, desc) => `<button type="button" class="mem-op${curMode === v ? ' on' : ''}" data-m="${v}">
        <b>${title}</b><span>${desc}</span></button>`;
    VP.alert({
      title: '记忆模式 · 此角色',
      okText: '保存',
      html: `<div class="mem-ops" id="modeOps">
          ${op('', '跟随全局', `使用默认记忆模式：${modeLabel(globalMode)}`)}
          ${op('auto', '系统自动', '每约 10 条自动生成一条回顾，直接生效')}
          ${op('user', '用户主导', '按你写的总结指令生成，直接生效')}
          ${op('off', '关闭总结', '停止新增自动回顾，已有记忆保留')}
        </div>
        <div id="insWrap">
          <div class="field" style="padding:12px 0 0"><label>自定义总结指令（仅用户主导生效）</label>
            <textarea class="inp" id="modeIns" style="min-height:110px;font-size:13px;line-height:1.6" placeholder="例如：只记她主动说的家人与工作；吵架只记结论">${VP.esc(curIns)}</textarea></div>
          <p class="wt-tip">会追加在系统四点模板之后；不编造、不写心理分析、不超字数等硬约束始终保留。</p>
        </div>`,
      onMount: (dlg) => {
        const ops = dlg.querySelector('#modeOps');
        const wrap = dlg.querySelector('#insWrap');
        const sync = () => { if (wrap) wrap.style.display = picked === 'user' ? '' : 'none'; };
        ops.querySelectorAll('[data-m]').forEach(b => {
          b.onclick = () => {
            picked = b.dataset.m;
            ops.querySelectorAll('[data-m]').forEach(x => x.classList.toggle('on', x === b));
            sync();
          };
        });
        sync();
      },
      onOk: async () => {
        const el = document.getElementById('modeIns');
        const ins = el ? el.value.trim() : curIns;
        if (picked === 'user' && !ins) { VP.toast('用户主导模式需要写一条总结指令', true); return false; }
        await VP.store.saveMemoryMode({ roleId, mode: picked, instruction: ins });
        VP.toast('记忆模式已保存');
        if (typeof after === 'function') after(); else VP.rerender();
        return true;
      }
    });
  }

  /* ============ 四分区条目的新增 / 编辑弹窗 ============
     从分区卡片的「＋ 新增」进来 → 分区已确定：锁死该分区，不显示分区选择器，标题带分区名；
     编辑已有条目 → 才显示分区选择器（用于把条目移动到另一个分区）。 */
  async function openSectionDialog(roleId, item, sectionKey, after) {
    const isNew = !item;
    const roles = await VP.store.listRoles();
    const others = roles.filter(r => r.id !== roleId);
    /* 新增时锁定来源分区；编辑时始终允许切换分区 */
    const lockedKey = (isNew && VP.store.isMemorySection(sectionKey)) ? sectionKey : null;
    const cur = item || {
      section: lockedKey || 'selfFacts',
      text: '', targetId: '', targetName: '', time: ''
    };
    const curSection = lockedKey
      || (isNew ? (VP.store.isMemorySection(sectionKey) ? sectionKey : 'selfFacts')
        : ((item && VP.store.isMemorySection(item.section)) ? item.section : 'selfFacts'));
    const secOpts = VP.store.MEMORY_SECTIONS
      .map(s => `<option value="${s.key}" ${curSection === s.key ? 'selected' : ''}>${s.label}</option>`).join('');
    /* 原对象已被删除：下拉里把「当前值」补成一项并选中，同时在上方只读展示原对象名，
       避免用户只改内容却把 targetName 快照清空（保存逻辑见 onOk）。 */
    const orphan = !!cur.targetId && !others.some(r => r.id === cur.targetId);
    const orphanLabel = cur.targetName || '已删除的联系人';
    const targetOpts = ['<option value="">未指定对象</option>'].concat(
      orphan ? [`<option value="${VP.esc(cur.targetId)}" selected>${VP.esc(orphanLabel)}（已删除）</option>`] : [],
      others.map(r => `<option value="${r.id}" ${cur.targetId === r.id ? 'selected' : ''}>${VP.esc(roleTitle(r))}</option>`)
    ).join('');
    const syncTarget = (dlg) => {
      const sel = dlg.querySelector('#sfSec');
      const sec = sel ? sel.value : curSection;
      const tf = dlg.querySelector('#sfTargetField');
      const mf = dlg.querySelector('#sfTimeField');
      if (tf) tf.style.display = sec === 'relations' ? '' : 'none';
      if (mf) mf.style.display = sec === 'sharedEvents' ? '' : 'none';
    };
    const secLabel = VP.store.sectionLabel(curSection);
    VP.alert({
      title: isNew ? `新增记忆 · ${secLabel}` : '编辑记忆',
      okText: isNew ? '新增' : '保存',
      html: `
        ${lockedKey ? '' : `<div class="field" style="padding:4px 0 10px"><label>分区（可移动到其他分区）</label>
          <select class="inp" id="sfSec">${secOpts}</select></div>`}
        <div class="field" id="sfTargetField" style="padding:0 0 10px;display:none"><label>对象（通讯联系人）</label>
          ${orphan ? `<p class="wt-tip" id="sfTargetOld" style="margin:0 0 6px">原对象：<b>${VP.esc(orphanLabel)}</b>（该联系人已删除，仅保留原记录，不会清空）</p>` : ''}
          <select class="inp" id="sfTarget">${targetOpts}</select></div>
        <div class="field" id="sfTimeField" style="padding:0 0 10px;display:none"><label>共同经历的时间（选填）</label>
          <input class="inp" id="sfTime" placeholder="例如 去年冬天 / 2026-03-01" value="${VP.esc(cur.time || '')}"></div>
        <div class="field" style="padding:0"><label>内容</label>
          <textarea class="inp" id="sfText" style="min-height:100px" placeholder="一条只写一件事">${VP.esc(cur.text)}</textarea></div>`,
      onOk: async () => {
        const text = document.getElementById('sfText').value.trim();
        if (!text) { VP.toast('内容不能为空', true); return false; }
        const secEl = document.getElementById('sfSec');
        const section = lockedKey || (secEl ? secEl.value : curSection);
        const data = { section, text, isManual: true };
        if (section === 'relations') {
          const targetId = document.getElementById('sfTarget').value || '';
          const r = targetId ? roles.find(x => x.id === targetId) : null;
          data.targetId = targetId;
          /* 联系人还在 → 用最新显示名；已删除但没改对象 → 保留原快照，不清空 */
          data.targetName = r ? dn(r) : (targetId && targetId === cur.targetId ? (cur.targetName || '') : '');
        }
        if (section === 'sharedEvents') data.time = document.getElementById('sfTime').value.trim();
        if (isNew) {
          const made = await VP.store.addMemorySectionItem(roleId, data);
          if (!made) { VP.toast('分区或内容不合法，未写入', true); return false; }
        } else {
          await VP.store.updateMemorySectionItem(roleId, item.id, data);
        }
        VP.toast(isNew ? '已新增记忆' : '已保存');
        if (typeof after === 'function') after(); else VP.rerender();
        return true;
      },
      onMount: (dlg) => {
        syncTarget(dlg);
        const sel = dlg.querySelector('#sfSec');
        if (sel) sel.onchange = () => syncTarget(dlg);
      }
    });
  }

  /* ============ 特殊记忆 新增 / 编辑弹窗 ============ */
  function openItemDialog(roleId, item, after) {
    const isNew = !item;
    const cur = item || { tag: 'moved', text: '' };
    const tagHtml = VP.store.MEMORY_TAGS
      .map(t => `<button type="button" class="mtag mtag-${t.key}${cur.tag === t.key ? ' on' : ''}" data-tag="${t.key}">${t.label}</button>`)
      .join('');
    VP.alert({
      title: isNew ? '新增特殊记忆' : '编辑特殊记忆',
      okText: isNew ? '新增' : '保存',
      html: `
        <div class="field" style="padding:4px 0 12px"><label>标签</label>
          <div class="mtag-pick" id="tagPick">${tagHtml}</div></div>
        <div class="field" style="padding:0"><label>内容</label>
          <textarea class="inp" id="miText" style="min-height:110px" placeholder="记下这段记忆">${VP.esc(cur.text)}</textarea></div>`,
      onOk: async () => {
        const content = document.getElementById('miText').value.trim();
        if (!content) { VP.toast('内容不能为空', true); return false; }
        const on = document.querySelector('#tagPick .mtag.on');
        const tag = on ? on.dataset.tag : cur.tag;
        if (isNew) await VP.store.addMemoryItem(roleId, { tag, text: content });
        else await VP.store.updateMemoryItem(roleId, item.id, { tag, text: content });
        VP.toast(isNew ? '已新增特殊记忆' : '已保存');
        if (typeof after === 'function') after(); else VP.rerender();
        return true;
      },
      onMount: (dlg) => {
        const pick = dlg.querySelector('#tagPick');
        pick.addEventListener('click', (e) => {
          const b = e.target.closest('[data-tag]');
          if (!b) return;
          pick.querySelectorAll('.mtag').forEach(x => x.classList.remove('on'));
          b.classList.add('on');
        });
      }
    });
  }
  /* ============ 记忆与 API 用量（全局调用策略） ============
     三档预设 + 三项高级开关 + 主 / 副 API 分工；用量与记录另开一页。
     这里改的是全局默认，单会话仍可在「聊天信息 → 记忆与用量」里覆盖。 */
  const MEM_SRC_LABEL = {
    count: '按条数', keyword: '关键事件', idle: '空闲合并', end: '会话结束',
    resume: '启动补跑', manual: '手动整理', local: '本地摘要'
  };
  function memTime(ts) {
    const d = new Date(Number(ts) || 0);
    const p2 = (n) => String(n).padStart(2, '0');
    const hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
    return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}-${d.getDate()} ${hm}`;
  }
  const memChip = (source) =>
    `<span class="chip ${source === 'local' ? '' : 'green'}">${VP.esc(MEM_SRC_LABEL[source] || '自动整理')}</span>`;

  async function renderMemoryUsage() {
    const S = VP.store;
    const st = await S.memoryStrategyOf();
    const usage = await S.memoryUsage({ days: 7 });
    const apiInfo = await S.summarySchemeInfo();
    const presetName = S.MEMORY_PRESET_LABEL[st.preset] || '平衡';
    const estimate = S.memoryCallEstimate(st);
    const idleText = st.idleMerge && Number(st.idleMinutes) > 0
      ? `空闲 ${st.idleMinutes} 分钟后统一整理` : '达标立即整理';
    const chatPct = usage.total ? Math.round(usage.chatCalls / usage.total * 100) : 0;
    const sumPct = usage.total ? 100 - chatPct : 0;

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">记忆与 API 用量</div></div>
      <div class="body">
        <div class="mem-sec">
          <div class="mem-hd"><span class="mem-t">一键预设</span><span class="mem-cnt">先选档，再微调</span></div>
          <div class="ms-presets" id="presetRow">
            ${S.MEMORY_PRESETS.map(k => `<button class="mem-op${k === st.preset ? ' on' : ''}" data-preset="${k}">
              <b>${VP.esc(S.MEMORY_PRESET_LABEL[k])}</b><span>${VP.esc(S.MEMORY_PRESET_SUB[k])}</span></button>`).join('')}
          </div>
          <div class="ms-meter">
            <div class="mt"><span>近 7 天请求占比</span><b>总结 ${usage.summaryCalls} 次 · 聊天 ${usage.chatCalls} 次</b></div>
            <div class="ms-bar"><i class="chat" style="width:${chatPct}%"></i><i class="sum" style="width:${sumPct}%"></i></div>
            <div class="ms-legend"><span><i style="background:#8fa3b8"></i>聊天回复</span><span><i style="background:var(--green)"></i>记忆总结</span></div>
          </div>
          <p class="mem-desc">当前档位：<b>${VP.esc(presetName)}</b> —— 每 100 条消息约 <b>${estimate}</b> 次总结请求；${VP.esc(idleText)}。</p>
        </div>

        <div class="mem-sec">
          <div class="mem-hd"><span class="mem-t">高级</span><span class="mem-cnt">三项可独立开关</span></div>
          <div class="ms-row" style="margin-top:8px">
            <div class="grow"><div class="rt">空闲合并总结</div>
              <div class="rs">累计到阈值不立刻请求，空闲后一次性总结整段</div></div>
            <span class="ms-est">100 条 → 1 次</span>
            <button class="switch ${st.idleMerge ? 'on' : ''}" id="swIdle"></button>
          </div>
          <div class="ms-row">
            <div class="grow"><div class="rt">空闲时长</div><div class="rs">多久没有新消息才开始整理</div></div>
            <div class="ms-seg" id="idleSeg">
              ${[1, 3, 5].map(m => `<button data-idle="${m}" class="${Number(st.idleMinutes) === m && st.idleMerge ? 'on' : ''}">${m} 分</button>`).join('')}
            </div>
          </div>
          <div class="ms-row">
            <div class="grow"><div class="rt">关键事件才总结</div>
              <div class="rs">日常闲聊不总结，命中关键词（${VP.esc(st.keywords.slice(0, 4).join(' / '))}…）或会话结束时补记</div></div>
            <span class="ms-est">日常 0 次</span>
            <button class="switch ${st.keyword ? 'on' : ''}" id="swKeyword"></button>
          </div>
          <div class="ms-row">
            <div class="grow"><div class="rt">本地摘要（零调用）</div>
              <div class="rs">只按规则存「时间 + 谁说了什么」的摘录，点「立即整理」才调模型</div></div>
            <span class="ms-est">0 次</span>
            <button class="switch ${st.localDigest ? 'on' : ''}" id="swLocal"></button>
          </div>
        </div>

        <div class="mem-sec">
          <div class="mem-hd"><span class="mem-t">API 方案</span><span class="mem-cnt">主 API 管聊天 · 副 API 管总结</span></div>
          <div class="ms-row" id="rowMain" style="margin-top:8px">
            <div class="grow"><div class="rt">主 API · 聊天回复</div>
              <div class="rs">${apiInfo.main ? VP.esc('跟随全局默认 · ' + apiInfo.main.model) : '未配置方案'}</div></div>
            <span class="chip green">跟随全局</span><span class="mem-arw">›</span>
          </div>
          <div class="ms-row" id="rowSub">
            <div class="grow"><div class="rt">副 API · 记忆总结</div>
              <div class="rs">${apiInfo.separate
        ? VP.esc('已单独指定 · ' + apiInfo.sub.model)
        : '默认复用主 API' + (apiInfo.sub ? VP.esc(' · ' + apiInfo.sub.model) : '')}</div></div>
            <span class="chip">${apiInfo.separate ? '已单独设置' : '复用主 API'}</span><span class="mem-arw">›</span>
          </div>
          <p class="mem-desc">主 API 在「API 配置」里改；副 API 只影响记忆总结，可按更便宜的模型单独指定，方案被停用 / 删除时自动回落主 API。</p>
        </div>

        <div class="mem-sec">
          <div class="mem-hd"><span class="mem-t">用量</span><span class="mem-cnt">近 7 天 · 仅本地统计</span></div>
          <div class="mem-health">
            <div><b>${usage.chatCalls}</b><span>聊天请求</span></div>
            <div><b>${usage.summaryCalls}</b><span>总结请求</span></div>
            <div><b>${usage.summaryFails}</b><span>失败重试</span></div>
          </div>
          <div class="ms-row" id="rowRecords" style="margin-top:4px">
            <div class="grow"><div class="rt">用量与记录</div><div class="rs">每次写入的来源 · 区间 · 撤销 / 重试</div></div>
            <span class="mem-arw">›</span>
          </div>
        </div>
        <div class="note">统计只读本机的调用日志与记忆档案，不上报任何数据；单会话的精细设置在各聊天的「聊天信息 → 记忆与用量」里。</div>
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();
    view.querySelectorAll('#presetRow [data-preset]').forEach((btn) => {
      btn.onclick = async () => {
        if (btn.dataset.preset === st.preset) return;
        await S.applyMemoryPreset(btn.dataset.preset);
        VP.toast('已切换到「' + (S.MEMORY_PRESET_LABEL[btn.dataset.preset] || '') + '」档');
        VP.rerender();
      };
    });
    view.querySelector('#swIdle').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await S.saveMemoryStrategy({ idleMerge: on, idleMinutes: on && !Number(st.idleMinutes) ? 3 : st.idleMinutes });
      VP.toast(on ? '已开启空闲合并' : '已关闭空闲合并（达标立即整理）');
      VP.rerender();
    };
    view.querySelectorAll('#idleSeg [data-idle]').forEach((btn) => {
      btn.onclick = async () => {
        await S.saveMemoryStrategy({ idleMinutes: Number(btn.dataset.idle) || 3, idleMerge: true });
        VP.toast('空闲 ' + (Number(btn.dataset.idle) || 3) + ' 分钟后统一整理');
        VP.rerender();
      };
    });
    view.querySelector('#swKeyword').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await S.saveMemoryStrategy({ keyword: on });
      VP.toast(on ? '已开启关键事件总结' : '已关闭关键事件总结');
      VP.rerender();
    };
    view.querySelector('#swLocal').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await S.saveMemoryStrategy({ localDigest: on });
      VP.toast(on ? '已开启本地摘要（零调用）' : '已关闭本地摘要（改为调模型）');
      VP.rerender();
    };
    view.querySelector('#rowMain').onclick = () => VP.go('api');
    view.querySelector('#rowSub').onclick = async () => {
      const schemes = (await S.listSchemes()).filter(s => s.schemeType === 'chat');
      const opts = [{ value: '', label: '复用主 API（不单独指定）' }].concat(schemes.map(s => ({
        value: s.id,
        label: `${s.schemeName} · ${s.modelName}${s.status === 'active' ? '' : '（已停用）'}`
      })));
      VP.pick({
        title: '副 API · 记忆总结',
        value: st.summarySchemeId || '',
        options: opts,
        onPick: async (v) => {
          await S.saveMemoryStrategy({ summarySchemeId: v || '' });
          VP.toast(v ? '已指定总结专用方案' : '已改回复用主 API');
          VP.rerender();
        }
      });
    };
    view.querySelector('#rowRecords').onclick = () => VP.go('memoryRecords');
    return view;
  }
  VP.registerView('memoryUsage', renderMemoryUsage);

  /* ============ 用量与记录（近 7 天 · 所有角色 · 可撤销） ============ */
  async function renderMemoryRecords() {
    const S = VP.store;
    const usage = await S.memoryUsage({ days: 7 });
    const apiInfo = await S.summarySchemeInfo();
    const writes = usage.writes.slice(0, 12);
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">用量与记录</div></div>
      <div class="body">
        <div class="mem-sec">
          <div class="mem-hd"><span class="mem-t">近 ${usage.days} 天</span><span class="mem-cnt">仅本地统计</span></div>
          <div class="mem-health">
            <div><b>${usage.chatCalls}</b><span>聊天请求</span></div>
            <div><b>${usage.summaryCalls}</b><span>总结请求</span></div>
            <div><b>${usage.summaryFails}</b><span>失败重试</span></div>
          </div>
          <p class="mem-desc">总结占全部请求 <b>${usage.summaryPct}%</b>；平均每次回顾 <b>${usage.avgChars}</b> 字；其中本地摘要（0 调用）<b>${usage.localWrites}</b> 条。</p>
          ${usage.pending.length ? `
          <div class="ms-state" style="align-items:flex-start">
            <span class="ms-dot amber"></span>
            <span>${usage.pending.length} 个会话有未完成的整理（失败待补跑），已按 30 秒 / 5 分 / 30 分退避，不会每条消息都请求。</span>
          </div>` : ''}
        </div>

        <div class="mem-sec">
          <div class="mem-hd"><span class="mem-t">最近写入</span><span class="mem-cnt">可撤销</span></div>
          ${writes.length ? `<table class="ms-tbl">
            <tr><th>时间</th><th>来源</th><th>角色</th><th>操作</th></tr>
            ${writes.map(w => `<tr>
              <td class="num">${memTime(w.createTime)}</td>
              <td>${memChip(w.source)}<div class="m">${w.calls ? w.calls + ' 次调用' : '0 次调用'}</div></td>
              <td class="num">${VP.esc(w.roleName || '')}</td>
              <td><button class="tag-btn" data-undo="${VP.esc(w.id)}" data-role="${VP.esc(w.roleId || '')}">撤销</button></td>
            </tr>`).join('')}
          </table>` : '<p class="mem-desc">近 7 天还没有写入记录。</p>'}
        </div>

        <div class="mem-sec">
          <div class="mem-hd"><span class="mem-t">API 分工</span><span class="mem-cnt">主聊天 / 副总结</span></div>
          <div class="ms-row" style="margin-top:8px">
            <div class="grow"><div class="rt">主 API</div>
              <div class="rs">${apiInfo.main
        ? VP.esc(apiInfo.main.name + ' · ' + apiInfo.main.model + ' · ' + usage.chatCalls + ' 次')
        : '未配置方案'}</div></div>
          </div>
          <div class="ms-row">
            <div class="grow"><div class="rt">副 API</div>
              <div class="rs">${apiInfo.sub
        ? VP.esc(apiInfo.sub.name + ' · ' + apiInfo.sub.model + ' · ' + usage.summaryCalls + ' 次 · 平均 ' + usage.avgChars + ' 字')
        : '未配置方案'}</div></div>
          </div>
          <p class="mem-desc">按 API 分开统计，方便判断副 API 是否真的更省；副 API 选了「复用主 API」时这里就是同一套方案。</p>
        </div>
        <div class="note">撤销只删除那一条自动回顾，原始聊天消息不受影响；删掉后该区间不会再自动重写。</div>
      </div>`;
    view.querySelector('[data-back]').onclick = () => VP.back();
    view.querySelectorAll('[data-undo]').forEach((btn) => {
      btn.onclick = () => {
        VP.confirmDanger('撤销这条回顾', '只删除这条自动写入的回顾，原始聊天消息不受影响。确定撤销？', async () => {
          await S.deleteSummary(btn.dataset.role, btn.dataset.undo);
          VP.toast('已撤销该条回顾');
          VP.rerender();
        });
      };
    });
    return view;
  }
  VP.registerView('memoryRecords', renderMemoryRecords);
})();
