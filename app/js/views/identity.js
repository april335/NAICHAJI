/* ===== views/identity.js · 身份（masks）+ Chat 绑定（bindings）+ 注入四段 =====
   数据表：masks（身份：name/age/intro/background/history）
           bindings（每个 Chat × 每个身份一条：charId/maskId/meetStory/relationship/createTime）
   注入：flow.buildSystemPrompt() 把四段拼到 system 最前方，flow.historyBudget() 把它们
         的 token 减回去，因此四段完整注入、不参与对话历史的预算截断。
   视图：maskList（身份列表，副标显示绑定 Chat 数）/ maskEdit（身份资料 + 绑定的 Chat 分区）；
         弹窗 openBindDialog(charId, onDone, opts) 同时服务资料页绑定、身份编辑页换绑、
         以及新建 Char 页的草稿选择（opts.draft，保存角色后由 applyDraftBinding 落库）。
   反查：listBindingsByMask(maskId) 按 createTime 升序列出该身份的全部 bindings，
         角色名 / 头像每次实时读 aiRoles，以 bindings 为准并标注 Char 指针是否一致。
   说明：Char 原有的 maskId 字段保留作为「当前绑定」，bindings 是完整记录；
         身份与绑定都是独立新表，不改会话 / 记忆 / 关系 / 角色档案 / 世界书结构。
         身份不带头像：所有位置统一取 userProfile.avatar（全局唯一）。
         身份不带性别：注入固定输出「女」。 */
(() => {
  const MASK_TABLE = 'masks';
  const BIND_TABLE = 'bindings';
  const IDENTITY_GENDER = '女';
  const IDENTITY_HEAD = '对话对象：';
  /* 「默认身份」只作展示与兜底名，不写任何 gender / maskId 字段 */
  const DEFAULT_MASK_NAME = '默认身份';

  const str = (v) => String(v == null ? '' : v);
  const trim = (v) => str(v).trim();
  /* 多行文本：只去首尾空白，保留段内换行（background / history / meetStory） */
  const multi = (v) => str(v).trim();
  const numAge = (v) => {
    const raw = trim(v);
    if (!raw) return null;
    const n = Number(raw);
    return (isFinite(n) && n > 0 && n <= 150) ? Math.round(n) : null;
  };
  async function safeAll(t) {
    try { const r = await VP.db.getAll(t); return Array.isArray(r) ? r : []; }
    catch (e) { return []; }          /* 表不存在 / IDB 异常一律兜底成空数组 */
  }
  async function safeGet(t, id) {
    if (!id) return null;
    try { return await VP.db.get(t, id); } catch (e) { return null; }
  }

  /* ==================== masks ==================== */
  /* 全局头像：身份不存头像，所有位置统一读这份
     （userProfile 里 id=me 那一行优先，兼容旧首行与 appSettings 内嵌） */
  async function userAvatar() {
    try {
      const rows = await VP.db.getAll('userProfile');
      const list = Array.isArray(rows) ? rows : [];
      const me = list.find(x => x && String(x.id) === 'me') || list[0] || null;
      if (me && trim(me.avatar)) return trim(me.avatar);
    } catch (e) { /* 表不存在继续兜底 */ }
    try {
      const s = await VP.db.get('appSettings', 'globalSetting');
      if (s && s.userProfile && trim(s.userProfile.avatar)) return trim(s.userProfile.avatar);
    } catch (e) { /* 忽略 */ }
    return '';
  }
  /* 身份展示用的头像对象：名字取身份名，头像取全局 */
  async function maskAvatar(mask) {
    return { name: mask ? mask.name : '', avatar: await userAvatar(), avatarColor: '#7d8f9e' };
  }

  function normalizeMask(d) {
    d = d || {};
    return {
      id: d.id || VP.uuid(),
      name: trim(d.name),
      age: numAge(d.age),                     /* 数字，可为空 → null */
      intro: trim(d.intro),
      background: multi(d.background),        /* 多行文本 */
      history: multi(d.history),              /* 多行文本 */
      isDefault: !!d.isDefault,
      createTime: d.createTime || VP.now(),
      updateTime: VP.now()
    };
  }
  async function listMasks() {
    const rows = await safeAll(MASK_TABLE);
    return rows.sort((a, b) => (a.createTime || 0) - (b.createTime || 0));
  }
  /* 取默认身份：isDefault 优先，其次第一条。不做任何写入。 */
  async function defaultMask() {
    const rows = await listMasks();
    return rows.find(m => m && m.isDefault) || rows[0] || null;
  }
  /* 首次使用时自动建一个默认身份，保证「不建身份也能绑定」这条路有落脚点。
     已有任何身份则不动；建失败静默返回 null，不影响绑定流程。 */
  async function ensureDefaultMask() {
    const rows = await listMasks();
    if (rows.length) return rows.find(m => m && m.isDefault) || rows[0];
    try {
      return await saveMask({ name: DEFAULT_MASK_NAME, isDefault: true });
    } catch (e) { return null; }
  }
  const getMask = (id) => safeGet(MASK_TABLE, id);

  async function saveMask(data) {
    const name = trim(data.name);
    if (!name) throw new Error('名字必填');
    const row = normalizeMask(Object.assign({}, data, { name }));
    await VP.db.put(MASK_TABLE, row);
    if (row.isDefault) {
      const others = (await safeAll(MASK_TABLE)).filter(m => m.id !== row.id && m.isDefault);
      for (const m of others) { m.isDefault = false; await VP.db.put(MASK_TABLE, m); }
    }
    return row;
  }

  /* 删除身份：连同它的 bindings 记录一起删（其它身份 / 其它 Chat 的记录不动）。
     同时清掉指向这个身份的 Char 指针；读取侧 currentBinding() 会回退默认身份，
     所以「对应 Chat 回退默认身份」不需要在这里写任何新指针。 */
  async function deleteMask(id) {
    const rows = (await safeAll(BIND_TABLE)).filter(b => String(b.maskId) === String(id));
    await VP.db.del(MASK_TABLE, id);
    for (const b of rows) {
      await VP.db.del(BIND_TABLE, b.id);
      await clearPointer(String(b.charId), String(id));
    }
  }

  /* ==================== bindings ====================
     用确定性主键保证「每个 Chat 与每个身份只有一条记录」，重复保存是覆盖不是新增。 */
  const spaceOf = (b) => (VP.space && b && b.space) ? VP.space.ofRow(b) : 'main';
  const bindKey = (charId, maskId, space) =>
    (spaceOf({ space }) === 'alt' ? `bind-alt-${charId}-${maskId}` : `bind-${charId}-${maskId}`);
  async function getBinding(charId, maskId, space) {
    if (!charId || !maskId) return null;
    const sp = spaceOf({ space });
    const hit = await safeGet(BIND_TABLE, bindKey(charId, maskId, sp));
    if (hit && spaceOf(hit) === sp) return hit;
    /* 兼容外部写入 / 旧数据：主键不规整时按 charId + maskId + space 扫一遍 */
    const rows = await safeAll(BIND_TABLE);
    return rows.find(b => String(b.charId) === String(charId) &&
      String(b.maskId) === String(maskId) && spaceOf(b) === sp) || null;
  }
  async function listBindings(charId, space) {
    const rows = await safeAll(BIND_TABLE);
    return rows.filter(b => (!charId || String(b.charId) === String(charId))
      && (!space || spaceOf(b) === spaceOf({ space })));
  }
  /* 按身份反查：指定 maskId 下的全部 bindings，按 createTime 升序。
     与 listBindings(charId) 共用同一张表，只是筛选方向相反；每次都实时读库。 */
  async function listBindingsByMask(maskId) {
    if (!maskId) return [];
    const rows = await safeAll(BIND_TABLE);
    return rows.filter(b => String(b.maskId) === String(maskId))
      .sort((a, b) => (Number(a.createTime) || 0) - (Number(b.createTime) || 0));
  }
  async function saveBinding(charId, maskId, patch, exclusive, space) {
    patch = patch || {};
    const sp = spaceOf({ space });
    const old = await getBinding(charId, maskId, sp);
    /* 一个 Char 在一个空间内只有一条绑定；另一空间（通讯分身）的绑定互不干扰。 */
    if (exclusive !== false) {
      const others = (await safeAll(BIND_TABLE)).filter(b =>
        String(b.charId) === String(charId) && spaceOf(b) === sp && String(b.maskId) !== String(maskId));
      for (const b of others) await VP.db.del(BIND_TABLE, b.id);
    }
    const row = {
      id: old ? old.id : bindKey(charId, maskId, sp),
      charId: String(charId),
      maskId: String(maskId),
      space: sp,
      meetStory: multi(patch.meetStory),
      relationship: multi(patch.relationship).slice(0, 20),
      requestDirection: patch.requestDirection || '',
      requestMessage: multi(patch.requestMessage).slice(0, 200),
      createTime: old ? (old.createTime || VP.now()) : VP.now(),
      updateTime: VP.now()
    };
    await VP.db.put(BIND_TABLE, row);
    /* 快捷指针只跟随主号空间更新，避免通讯分身把主号的绑定指针改掉 */
    if (sp === 'main' && VP.store && VP.store.updateRole) {
      try { await VP.store.updateRole(String(charId), { maskId: String(maskId) }); }
      catch (e) { /* 指针写失败不影响绑定记录本身 */ }
    }
    return row;
  }

  /* ===== 反向管理：解绑 / 换绑（都只作用于传入的这一个 charId） ===== */
  /* 清 Char 的 maskId 指针；onlyIfMaskId 有值时只在指针确实指向该身份才清，
     避免删除身份时误清掉指向其它身份的指针。 */
  async function clearPointer(charId, onlyIfMaskId) {
    if (!VP.store || !VP.store.getRole || !VP.store.updateRole) return;
    try {
      const role = await VP.store.getRole(charId);
      if (!role) return;
      const cur = String(role.maskId || '');
      if (onlyIfMaskId && cur !== String(onlyIfMaskId)) return;
      if (cur) await VP.store.updateRole(String(charId), { maskId: '' });
    } catch (e) { /* 指针写失败不影响 bindings 记录本身 */ }
  }
  /* 解绑：删该 (charId, maskId) 的绑定记录 + 清指针；不碰聊天记录与记忆 */
  async function unbind(charId, maskId) {
    const rows = (await safeAll(BIND_TABLE)).filter(b =>
      String(b.charId) === String(charId) && String(b.maskId) === String(maskId));
    for (const b of rows) await VP.db.del(BIND_TABLE, b.id);
    await clearPointer(String(charId));
  }
  /* 换绑：先删该 Chat 的全部旧记录，再按新 maskId 建唯一一条（覆盖，不是新增）。
     只删 bindings，不动角色档案 / 世界书 / 记忆 / 关系网 / 会话。 */
  async function rebind(charId, toMaskId, patch) {
    const rows = (await safeAll(BIND_TABLE)).filter(b => String(b.charId) === String(charId));
    for (const b of rows) await VP.db.del(BIND_TABLE, b.id);
    return await saveBinding(charId, toMaskId, patch);
  }
  /* 新建 Char 页的草稿绑定：新建时角色还没有 charId，弹窗只把选择留在内存；
     保存拿到真实 charId 后走这里，复用与资料页完全相同的 saveBinding
     （收敛成该 Chat 唯一一条记录 + 写 maskId 快捷指针）。
     maskId 为空 = 使用默认身份：不写 bindings，也不给 Char 写 maskId。 */
  async function applyDraftBinding(charId, draft) {
    if (!charId || !draft || !trim(draft.maskId)) return null;
    return await saveBinding(String(charId), trim(draft.maskId), {
      meetStory: draft.meetStory,
      relationship: draft.relationship
    });
  }
  /* 绑定变更后：让会话首页缓存失效；若聊天页 / 资料页正在前台，回上一级或重绘，
     保证返回时看到的身份与列表都是新的（身份编辑页本身由 repaint() 局部刷新）。 */
  function afterBindingChange() {
    try { if (VP.chatsData && VP.chatsData.invalidate) VP.chatsData.invalidate(); } catch (e) { }
    const cur = String(VP.currentView || '');
    if (cur === 'chat') { try { VP.back(); } catch (e) { } }
    else if (cur === 'profile') { try { VP.rerender(); } catch (e) { } }
  }

  /* 当前 Chat 生效的身份 + 它在这条 Chat 里的绑定记录；未绑定 / 身份已删 → null。
     资料页对 null 会自己回退显示默认身份（profile.js 既有逻辑），
     所以解绑 / 删除身份只需清掉 maskId 指针，不要在这里偷偷给所有 Chat 注入默认身份。 */
  async function currentBinding(charId, space) {
    const sp = spaceOf({ space });
    const role = sp === 'main' && (VP.store && VP.store.getRole)
      ? await VP.store.getRole(charId) : null;
    let maskId = role && role.maskId ? String(role.maskId) : '';
    let binding = maskId ? await getBinding(charId, maskId, sp) : null;
    if (!binding) {
      /* maskId 只是快捷引用：指针为空 / 指向已删身份 / 与记录不一致时，
         一律以该空间的 bindings 表为准取最近更新的一条。 */
      const rows = (await listBindings(charId, sp)).sort((a, b) =>
        (Number(b.updateTime || b.createTime) || 0) - (Number(a.updateTime || a.createTime) || 0));
      if (!rows.length) return null;
      binding = rows[0];
      maskId = String(binding.maskId || '');
    }
    if (!maskId) return null;
    const mask = await getMask(maskId);
    if (!mask || !trim(mask.name)) return null;
    return { mask, binding: binding || {} };
  }

  /* ==================== 注入：system 最前方四段 ====================
     每段空值省略；关系定位并入「对话对象」段末尾（如「，同事关系」）。
     全部取自当前 Chat 的 maskId → masks / bindings，不硬编码任何示例值。
     _blocks 缓存已产出过的段文本，供 flow.historyBudget() 按 sys 前缀反查 token。 */
  const _blocks = [];
  function remember(block) {
    if (!block || _blocks.some(b => b.text === block)) return;
    _blocks.push({ text: block, len: block.length, tokens: VP.estimateTokens(block + '\n\n') });
    if (_blocks.length > 24) _blocks.shift();
  }
  function tokensOf(sys) {
    const s = str(sys);
    if (!s) return 0;
    let best = 0, bestLen = -1;
    for (const b of _blocks) {
      if (s.indexOf(b.text) === 0 && b.len > bestLen) { best = b.tokens; bestLen = b.len; }
    }
    return Math.min(best, VP.estimateTokens(s));
  }
  async function buildPromptText(roleId, space) {
    const cur = await currentBinding(roleId, space);
    /* 默认身份规则：未绑定（按默认身份处理）或绑定的是「默认身份」本身时，
       只输出「对话对象」这一段，不输出背景 / 经历 / 相识经过三段。
       默认身份没有真实档案时只取一个兜底名，不写库、不引入任何新字段。 */
    let m, b, defaultOnly = false;
    if (!cur) {
      const def = await defaultMask();
      m = (def && trim(def.name)) ? def : { name: DEFAULT_MASK_NAME };
      b = {};
      defaultOnly = true;
    } else {
      m = cur.mask || {};
      b = cur.binding || {};
      defaultOnly = !!m.isDefault || trim(m.name) === DEFAULT_MASK_NAME;
    }
    const obj = [trim(m.name)].filter(Boolean);
    obj.push(IDENTITY_GENDER);                 /* 性别固定为女，不读任何其它来源 */
    const age = numAge(m.age);
    if (age) obj.push(age + ' 岁');
    if (trim(m.intro)) obj.push(trim(m.intro));
    const rel = trim(b.relationship);
    if (rel) obj.push(/关系$/.test(rel) ? rel : rel + '关系');   /* 避免「同事关系关系」 */
    const lines = [];
    if (obj.length) lines.push(IDENTITY_HEAD + obj.join('，'));
    if (!defaultOnly) {
      const bg = multi(m.background); if (bg) lines.push('你的背景：' + bg);
      const his = multi(m.history); if (his) lines.push('你的经历：' + his);
      const meet = multi(b.meetStory); if (meet) lines.push('你们如何相识：' + meet);
    }
    const block = lines.join('\n');
    remember(block);
    return block;
  }

  /* ==================== 反向列表：视图辅助 ====================
     只把 charId 留在内存里，角色名 / 头像每次都实时读 aiRoles，
     绝不复制进 bindings，所以角色改名后身份页立刻显示新名。 */
  const BRIEF_MAX = 20;
  function briefOf(text, max) {
    const t = multi(text).replace(/\s+/g, ' ');
    const n = max || BRIEF_MAX;
    return t.length > n ? t.slice(0, n) + '…' : t;
  }
  async function boundChatsOf(maskId) {
    const binds = await listBindingsByMask(maskId);
    const out = [];
    for (const b of binds) {
      const cid = String(b.charId || '');
      let role = null;
      try { role = (VP.store && VP.store.getRole) ? await VP.store.getRole(cid) : null; }
      catch (e) { /* 角色被删也按占位显示，不让整页失败 */ }
      const curId = role ? String(role.maskId || '') : '';
      out.push({
        charId: cid,
        role,
        name: (VP.store && VP.store.displayName) ? VP.store.displayName(role) : '未命名角色',
        relationship: trim(b.relationship),
        meetStory: multi(b.meetStory),
        pointerMatch: !!role && curId === String(maskId),
        pointerTo: curId
      });
    }
    return out;
  }

  /* ==================== 视图：身份列表 ==================== */
  async function renderMaskList() {
    const [masks, allBinds, gAvatar] = await Promise.all([
      listMasks(), safeAll(BIND_TABLE), userAvatar()
    ]);
    const countOf = (id) => allBinds.filter(b => String(b.maskId) === String(id)).length;
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">身份</div>
        <button class="act" id="mlNew">新建</button></div>
      <div class="body">
        <div class="vgroup-hd">共 ${masks.length} 个身份</div>
        <div class="vcard">
          ${masks.length ? masks.map(m => `
            <div class="vrow id-list-row" data-mask="${VP.esc(m.id)}" style="cursor:pointer">
              <div class="vr-k id-list-main">${VP.avatarHtml({ name: m.name, avatar: gAvatar }, 'sm')}
                <div class="id-list-tx">
                  <div class="id-list-name">${VP.esc(m.name || '未命名')}</div>
                  <div class="id-list-sub">${countOf(m.id)} 个 Chat</div>
                </div></div>
              <div class="vr-v id-list-side">${m.isDefault ? '<span class="chip green">默认</span>' : ''}<span class="id-arrow">›</span></div>
            </div>`).join('')
              : '<div class="vrow"><div class="vr-k"><span class="v-empty">还没有身份，点右上角「新建」创建</span></div></div>'}
        </div>
        <div class="note">身份是你在不同 Chat 里扮演的「你」。点身份可编辑资料并查看、解绑、换绑它绑定的 Chat；在每个 Chat 的「详细资料 → 你的身份」里也可以发起绑定。头像统一使用你的全局头像。</div>
      </div>`;
    view.querySelector('#mlNew').onclick = () => VP.go('maskEdit');
    view.querySelectorAll('[data-mask]').forEach(el => {
      el.onclick = () => VP.go('maskEdit', { maskId: el.dataset.mask });
    });
    return view;
  }
  VP.registerView('maskList', renderMaskList);

  /* ==================== 视图：身份编辑 ====================
     字段顺序固定：名字 → 年龄 → 简介 → 背景 → 经历；
     简介为单行、背景与经历为各自独立的多行文本域；只有名字必填。
     不提供头像与性别：头像统一用全局头像，性别固定为女。 */
  async function renderMaskEdit(params) {
    const id = params && params.maskId;
    const mask = id ? await getMask(id) : null;
    if (id && !mask) { VP.toast('身份不存在', true); return VP.h('view', 'div'); }
    const isNew = !mask;
    const allMasks = await listMasks();
    const defaultOn = mask ? !!mask.isDefault : (allMasks.length === 0);

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button>
        <div class="title">${isNew ? '新建身份' : '编辑身份'}</div>
        <button class="act" id="meSaveTop">保存</button></div>
      <div class="body id-edit">
        <div class="vgroup-hd">基础信息</div>
        <div class="vcard">
          <div class="vrow"><div class="vr-k">名字</div><div class="vr-v vrow-ctl">
            <input class="vinp" id="meName" maxlength="30" placeholder="必填" autocomplete="off"></div></div>
          <div class="vrow"><div class="vr-k">年龄</div><div class="vr-v vrow-ctl">
            <input class="vinp" id="meAge" type="number" min="1" max="150" placeholder="选填" autocomplete="off"></div></div>
          <div class="vrow"><div class="vr-k">简介</div><div class="vr-v vrow-ctl">
            <input class="vinp" id="meIntro" maxlength="60" placeholder="一句话介绍，单行" autocomplete="off"></div></div>
        </div>
        <div class="vgroup-hd">背景</div>
        <div class="vcard"><div class="vcard-body">
          <textarea class="vcard-ta" id="meBackground" placeholder="职业、生活状况、当下的处境…（多行）"></textarea>
        </div></div>
        <div class="vgroup-hd">经历</div>
        <div class="vcard"><div class="vcard-body">
          <textarea class="vcard-ta" id="meHistory" placeholder="过去发生过的事、重要转折…（多行）"></textarea>
        </div></div>
        <div class="vcard">
          <div class="vrow is-kv"><div class="vr-k">设为默认身份</div><div class="vr-v" style="display:flex;justify-content:flex-end;max-width:none">
            <button class="switch ${defaultOn ? 'on' : ''}" id="meDefault" type="button"></button>
          </div></div>
        </div>
        <div class="vgroup-hd" id="meBindHd">绑定的 Chat（0）</div>
        <div class="vcard" id="meBindCard">${isNew
          ? '<div class="vrow"><div class="vr-k"><span class="v-empty">该身份还没有绑定任何 Chat</span></div></div>'
          : '<div class="vrow"><div class="vr-k"><span class="v-empty">读取中…</span></div></div>'}</div>
        <div class="btns">
          <button class="btn primary" id="meSave">保存</button>
          ${isNew ? '' : '<button class="btn danger" id="meDel">删除身份</button>'}
        </div>
        <div class="note">名字必填，其余选填。头像统一使用你的全局头像，性别固定为女。修改背景 / 经历后，所有绑定该身份的 Chat 在下一次对话时会自动读到新内容。</div>
      </div>`;

    /* 回显：值直接写进 DOM（input.value / textarea.value），避免转义问题 */
    view.querySelector('#meName').value = mask ? (mask.name || '') : '';
    view.querySelector('#meAge').value = (mask && mask.age) ? String(mask.age) : '';
    view.querySelector('#meIntro').value = mask ? (mask.intro || '') : '';
    view.querySelector('#meBackground').value = mask ? (mask.background || '') : '';
    view.querySelector('#meHistory').value = mask ? (mask.history || '') : '';

    view.querySelector('#meDefault').onclick = (e) => {
      e.currentTarget.classList.toggle('on');
    };

    const doSave = async () => {
      const name = trim(view.querySelector('#meName').value);
      if (!name) { VP.toast('名字必填', true); return; }
      try {
        await saveMask({
          id: mask ? mask.id : undefined,
          createTime: mask ? mask.createTime : undefined,
          name,
          age: view.querySelector('#meAge').value,
          intro: view.querySelector('#meIntro').value,
          background: view.querySelector('#meBackground').value,
          history: view.querySelector('#meHistory').value,
          isDefault: view.querySelector('#meDefault').classList.contains('on')
        });
        VP.toast('已保存');
        VP.back();
      } catch (e) { VP.toast(e.message || '保存失败', true); }
    };
    view.querySelector('#meSaveTop').onclick = doSave;
    view.querySelector('#meSave').onclick = doSave;

    const del = view.querySelector('#meDel');
    if (del) del.onclick = () => {
      VP.confirmDanger('删除身份',
        `将删除「${VP.esc(mask.name || '')}」及其全部绑定记录；已绑定该身份的 Chat 会回退到默认身份（没有身份时显示「未设置」）。此操作不可撤销。`,
        async () => {
          try {
            await deleteMask(mask.id);
            afterBindingChange();
            VP.toast('已删除');
            VP.back();
          } catch (e) { VP.toast(e.message || '删除失败', true); }
        });
    };

    /* ===== 绑定的 Chat（N）：反向查看 + 解绑 / 换绑 =====
       首屏先挂载占位，列表在挂载后异步填充；每次 repaint 都实时重读 bindings + aiRoles，
       因此角色改名 / 备注修改后列表立刻显示新名，且不会把名字或头像写进 bindings。 */
    const bindHd = view.querySelector('#meBindHd');
    const bindCard = view.querySelector('#meBindCard');
    let boundRows = [];

    const bindRowHtml = (it) => `
      <div class="vrow id-bind-row" data-bind="${VP.esc(it.charId)}">
        <div class="id-bind-main">
          ${VP.avatarHtml(it.role || { name: it.name }, 'sm')}
          <div class="id-bind-tx">
            <div class="id-bind-name"><span class="id-bind-nm">${VP.esc(it.name)}</span>${it.pointerMatch
              ? '<span class="chip green">当前</span>'
              : '<span class="chip amber">指针不一致</span>'}</div>
            <div class="id-bind-rel">${VP.esc(it.relationship || '未填写关系定位')}</div>
            <div class="id-bind-meet">${VP.esc(briefOf(it.meetStory) || '未填写相识经过')}</div>
          </div>
        </div>
        <div class="id-bind-ops">
          <button class="btn sm" type="button" data-act="rebind">换绑</button>
          <button class="btn sm danger" type="button" data-act="unbind">解绑</button>
        </div>
      </div>`;

    const paintBindings = () => {
      if (!bindCard) return;
      bindHd.textContent = `绑定的 Chat（${boundRows.length}）`;
      bindCard.innerHTML = boundRows.length
        ? boundRows.map(bindRowHtml).join('')
        : '<div class="vrow"><div class="vr-k"><span class="v-empty">该身份还没有绑定任何 Chat</span></div></div>';
      bindCard.querySelectorAll('[data-bind]').forEach(row => {
        const it = boundRows.find(x => x.charId === row.dataset.bind);
        if (!it) return;
        row.querySelectorAll('[data-act]').forEach(btn => {
          btn.onclick = (e) => {
            e.stopPropagation();
            if (btn.dataset.act === 'unbind') askUnbind(it);
            else askRebind(it);
          };
        });
      });
    };

    const repaintBindings = async () => {
      boundRows = isNew ? [] : await boundChatsOf(mask.id);
      paintBindings();
    };

    /* 解绑：二次确认 → 删记录 + 清指针 → 局部刷新（数量减一） */
    const askUnbind = (it) => {
      VP.confirmDanger('解除绑定',
        `将解除「${VP.esc(it.name)}」与身份「${VP.esc(mask ? mask.name : '')}」的绑定，该 Chat 回到默认身份，此 Chat 的相识经过与关系定位一并清除。<br><br>作用范围仅限这个 Chat，其它 Chat 以及聊天记录、记忆不受影响。`,
        async () => {
          try {
            await unbind(it.charId, mask.id);
            afterBindingChange();
            await repaintBindings();
            VP.toast('已解绑');
          } catch (e) { VP.toast(e.message || '解绑失败', true); }
        });
    };

    /* 换绑：二次确认 → 复用两段式绑定弹窗（进入时已选中当前身份） → 局部刷新 */
    const askRebind = (it) => {
      VP.confirm('换绑身份',
        `将把「${VP.esc(it.name)}」从身份「${VP.esc(mask ? mask.name : '')}」换绑到其它身份。切换身份后相识经过与关系定位会清空，需要重新填写；旧绑定记录会被新记录替换。<br><br>作用范围仅限这个 Chat，其它 Chat 不受影响。`,
        () => {
          openBindDialog(it.charId, async () => {
            afterBindingChange();
            await repaintBindings();
          }, { mode: 'rebind', fromMaskId: mask.id, title: '换绑身份' });
        });
    };

    if (isNew) paintBindings();                  /* 新建身份：空列表，无需提前绑定 */
    else if (VP.viewLife && VP.viewLife.defer) {
      VP.viewLife.defer(view, async () => {
        if (!view.isConnected) return;
        try { await repaintBindings(); }
        catch (e) {
          if (bindCard) bindCard.innerHTML = '<div class="vrow"><div class="vr-k"><span class="v-empty">读取绑定失败，请重进本页</span></div></div>';
        }
      }, 'maskEdit.bindings');
    } else { repaintBindings().catch(() => { }); }
    return view;
  }
  VP.registerView('maskEdit', renderMaskEdit);

  /* ============ 两段式绑定弹窗（资料页绑定 / 身份编辑页换绑 / 新建 Char 草稿共用） ============
     上半选择身份；下半填写「该 Chat 专属」的相识经过与关系定位。
     切换身份时清空下半部分（需重新填写）；保存后该 Chat 只保留一条 bindings 记录。
     首次绑定且相识经过为空时弹提示，可「跳过」直接保存，或「去填写」回到输入框。
     opts.draft = true 用于「新建 Char」页：角色还没有 charId，保存时不落库，
     只把 {maskId, maskName, meetStory, relationship} 通过 onDone 回传成内存草稿，
     并额外提供「使用默认身份」选项（maskId 为空 → 创建角色时不写 bindings / maskId）。 */
  function openBindDialog(charId, onDone, opts) {
    /* opts: {mode:'rebind', fromMaskId, title} —— 从身份编辑页「换绑」进入时，
       强制选中该身份（以 bindings 为准），保存时删除旧记录并按新 maskId 重建。
       opts: {draft:true, initial} —— 新建角色页的草稿态，重复打开时按 initial 回显。
       Chat 资料页的普通调用不传 opts，行为完全不变。 */
    opts = opts || {};
    const isRebind = opts.mode === 'rebind';
    const isDraft = opts.draft === true;
    const root = document.getElementById('screenRoot') || document.body;
    if (!root || document.getElementById('idBindMask')) return;

    const layer = document.createElement('div');
    layer.className = 'id-mask';
    layer.id = 'idBindMask';
    layer.innerHTML = `
      <div class="id-sheet">
        <div class="id-hd">
          <button type="button" data-id="cancel">取消</button>
          <strong>${VP.esc(opts.title || '你的身份')}</strong>
          <button type="button" class="primary" data-id="save">保存</button>
        </div>
        <div class="id-scroll">
          <div class="id-part-hd">① 选择身份</div>
          <div class="id-opts" id="idOpts"><div class="id-empty">加载中…</div></div>
          <div class="id-part-hd">② 该 Chat 专属</div>
          <div class="id-field">
            <label for="idMeet">相识经过</label>
            <textarea id="idMeet" class="id-ta" rows="3" placeholder="描述在这个 Chat 里，你与它如何相识（多行）"></textarea>
          </div>
          <div class="id-field">
            <label for="idRel">关系定位</label>
            <input id="idRel" class="id-inp" maxlength="20" placeholder="例如同事、邻居、网友、旧识">
          </div>
          <div class="id-note" id="idNote"></div>
        </div>
      </div>`;
    root.appendChild(layer);

    const optsEl = layer.querySelector('#idOpts');
    const meetEl = layer.querySelector('#idMeet');
    const relEl = layer.querySelector('#idRel');
    const noteEl = layer.querySelector('#idNote');
    let masks = [], binds = [], selected = '', promptLayer = null, gAvatar = '';
    const fromMaskId = opts.fromMaskId ? String(opts.fromMaskId) : '';

    const closePrompt = () => {
      if (promptLayer && promptLayer.parentNode) promptLayer.remove();
      promptLayer = null;
    };
    const close = () => {
      closePrompt();
      document.removeEventListener('keydown', onKey, true);
      if (layer.parentNode) layer.remove();
    };
    const onKey = (e) => {
      if (!e || e.key !== 'Escape' && e.keyCode !== 27) return;
      if (promptLayer) closePrompt(); else close();
    };
    document.addEventListener('keydown', onKey, true);

    /* 草稿态额外提供「使用默认身份」选项：复用同一套 .id-opt 单选列表样式，
       data-mask 为空串即代表不绑定（创建角色时不写 bindings，也不写 maskId）。 */
    const defaultOptHtml = () => isDraft ? `
      <div class="id-opt${selected === '' ? ' is-on' : ''}" data-mask="">
        ${VP.avatarHtml({ name: DEFAULT_MASK_NAME, avatar: gAvatar }, 'sm')}
        <div class="id-opt-tx">
          <div class="id-opt-name">使用默认身份</div>
          <div class="id-opt-sub">不写入绑定，按默认身份处理</div>
        </div>
        <span class="id-opt-check">${selected === '' ? '✓' : ''}</span>
      </div>` : '';
    const paintOpts = () => {
      if (!masks.length) {
        optsEl.innerHTML = defaultOptHtml() + (isDraft
          ? '<div class="id-empty">还没有自建身份，将按默认身份处理；保存角色后可在资料页新建并绑定。</div>'
          : '<div class="id-empty">还没有身份，请先新建身份。<button type="button" class="id-new" data-id="new">新建身份</button></div>');
        return;
      }
      optsEl.innerHTML = defaultOptHtml() + masks.map(m => {
        const bound = binds.some(b => String(b.maskId) === String(m.id));
        const sub = [m.age ? m.age + ' 岁' : '', m.intro || ''].filter(Boolean).join(' · ');
        return `<div class="id-opt${String(m.id) === String(selected) ? ' is-on' : ''}" data-mask="${VP.esc(m.id)}">
          ${VP.avatarHtml({ name: m.name, avatar: gAvatar }, 'sm')}
          <div class="id-opt-tx">
            <div class="id-opt-name">${VP.esc(m.name || '未命名')}</div>
            <div class="id-opt-sub">${VP.esc(sub || '未填写资料')}</div>
          </div>
          ${bound ? '<span class="chip green id-opt-chip">已绑定</span>' : ''}
          <span class="id-opt-check">${String(m.id) === String(selected) ? '✓' : ''}</span>
        </div>`;
      }).join('');
    };

    const pick = (id) => {
      if (String(id) === String(selected)) return;
      selected = String(id);
      /* 切换身份：不把上一个身份的内容带过来，需重新填写；
         其它身份 / 其它 Chat 的旧记录仍原样留在 bindings 表里。 */
      meetEl.value = '';
      relEl.value = '';
      const had = binds.some(b => String(b.maskId) === String(selected));
      noteEl.textContent = (isDraft && !selected)
        ? '使用默认身份：创建角色后不写入绑定，按默认身份处理。'
        : isRebind
          ? '切换身份需重新填写相识经过与关系定位；保存后旧绑定记录会被新记录替换。'
          : isDraft
            ? '保存角色后会把这个身份、相识经过与关系定位写入该 Chat 的绑定记录。'
            : (had
              ? '该身份在此 Chat 已有记录；留空保存会保留原记录，重新填写则更新它。'
              : '切换身份需重新填写相识经过与关系定位；保存后该 Chat 只保留新身份的记录。');
      paintOpts();
    };

    const showFirstPrompt = () => {
      if (promptLayer) return;
      promptLayer = document.createElement('div');
      promptLayer.className = 'id-prompt-mask';
      promptLayer.innerHTML = `
        <div class="id-prompt">
          <div class="id-prompt-h">首次绑定该身份</div>
          <div class="id-prompt-c">建议填写「相识经过」，让这个 Chat 的对话更连贯。也可以跳过，之后随时回来补充。</div>
          <div class="id-prompt-foot">
            <button type="button" data-first="skip">跳过</button>
            <button type="button" class="primary" data-first="fill">去填写</button>
          </div>
        </div>`;
      root.appendChild(promptLayer);
      promptLayer.addEventListener('click', (e) => {
        const b = e.target.closest('[data-first]');
        if (!b) { if (e.target === promptLayer) closePrompt(); return; }
        if (b.dataset.first === 'fill') { closePrompt(); try { meetEl.focus(); } catch (err) { } return; }
        closePrompt();
        doSave(true);
      });
    };

    const doSave = async (skipped) => {
      const meetStory = trim(meetEl.value);
      const relationship = trim(relEl.value);
      if (isDraft) {
        /* 草稿态：不落库、不读角色、不弹首次绑定提示。选中「使用默认身份」时
           maskId 为空，新建页保存时不会写 bindings / maskId。 */
        const chosen = masks.find(m => String(m.id) === String(selected));
        close();
        const draft = {
          maskId: selected,
          maskName: chosen ? trim(chosen.name) : '',
          meetStory,
          relationship
        };
        if (typeof onDone === 'function') onDone(draft);
        else VP.toast('已选择身份');
        return;
      }
      if (!selected) { VP.toast('请先选择身份', true); return; }
      const existing = await getBinding(charId, selected);
      if (!existing && !meetStory && !skipped) { showFirstPrompt(); return; }
      /* 普通绑定：切到已有记录的身份却没重新填写时原样保留旧记录，不覆盖成空。
         换绑：切换身份后下半部分需重新填写，留空即按空值重建记录。 */
      const payload = (!isRebind && existing && !meetStory && !relationship)
        ? { meetStory: str(existing.meetStory), relationship: str(existing.relationship) }
        : { meetStory, relationship };
      try {
        if (isRebind) {
          /* 该 Chat 的旧 bindings 全部删除，再按新 maskId 建唯一一条（覆盖，不是新增） */
          await rebind(charId, selected, payload);
        } else {
          await saveBinding(charId, selected, payload);
        }
        close();
        VP.toast(isRebind ? '已换绑身份' : '已绑定身份');
        if (typeof onDone === 'function') onDone();
        else if (VP.rerender) VP.rerender();
      } catch (e) { VP.toast(e.message || '保存失败', true); }
    };

    layer.addEventListener('click', (e) => {
      const act = e.target.closest('[data-id]');
      if (act && layer.contains(act)) {
        const k = act.dataset.id;
        if (k === 'cancel') { close(); return; }
        if (k === 'save') { doSave(); return; }
        if (k === 'new') { close(); VP.go('maskEdit'); return; }
      }
      const opt = e.target.closest('[data-mask]');
      if (opt && layer.contains(opt)) { pick(opt.dataset.mask); return; }
      if (e.target === layer) close();
    });

    /* 首屏同步挂载弹窗，读数放到下一个微任务，不阻塞点击反馈；
       当前绑定回显它自己的相识经过 / 关系定位，便于只改某一 Chat。
       未绑定时默认选中「默认身份」，产出不建身份也能直接填相识经过这条路。 */
    (async () => {
      try {
        const [, allBinds, role] = await Promise.all([
          ensureDefaultMask(), safeAll(BIND_TABLE),
          (!isDraft && VP.store && VP.store.getRole) ? VP.store.getRole(charId) : null
        ]);
        gAvatar = await userAvatar();
        masks = await listMasks();
        binds = isDraft ? [] : allBinds.filter(b => String(b.charId) === String(charId));
        const curId = role && role.maskId ? String(role.maskId) : '';
        const initial = opts.initial || null;
        const initId = initial && initial.maskId ? String(initial.maskId) : '';
        if (isDraft) {
          /* 草稿首次打开默认「使用默认身份」（不绑定）；重复打开按上次选择回显 */
          selected = (initId && masks.some(m => String(m.id) === initId)) ? initId : '';
        } else if (fromMaskId && masks.some(m => String(m.id) === fromMaskId)) {
          /* 换绑从身份编辑页进入：以 bindings 记录为准强制选中该身份，
             即使 Char 的 maskId 指针暂时指向别处（列表已标注「指针不一致」） */
          selected = fromMaskId;
        } else if (masks.some(m => String(m.id) === curId)) {
          selected = curId;                       /* 已绑定：回显它自己 */
        } else {
          const def = masks.find(m => m && m.isDefault) || masks[0];
          selected = def ? String(def.id) : '';   /* 未绑定：默认选中默认身份 */
        }
        const cur = binds.find(b => String(b.maskId) === String(selected));
        if (isDraft && initial && selected) {
          meetEl.value = str(initial.meetStory);
          relEl.value = str(initial.relationship);
        } else if (cur) { meetEl.value = str(cur.meetStory); relEl.value = str(cur.relationship); }
        paintOpts();
        if (isDraft) noteEl.textContent = selected
          ? (initId ? '当前是已选择的身份，可改选或改用默认身份；保存角色后写入绑定。'
                    : '选好身份后点保存，创建角色时写入该 Chat 的绑定记录。')
          : '使用默认身份：创建角色后不写入绑定，按默认身份处理。';
        else if (isRebind) noteEl.textContent = '已选中当前身份；改成其它身份后需重新填写相识经过与关系定位，保存后旧记录会被替换。';
        else if (cur) noteEl.textContent = '显示的是该身份在此 Chat 的现有记录，修改只会影响这个 Chat。';
        else if (selected) noteEl.textContent = '这个身份在此 Chat 还没有记录，可直接填写后保存。';
      } catch (e) {
        optsEl.innerHTML = '<div class="id-empty">读取身份失败，请关闭后重试</div>';
      }
    })();
  }

  VP.identity = {
    listMasks, getMask, saveMask, deleteMask, defaultMask, ensureDefaultMask,
    userAvatar, maskAvatar,
    getBinding, listBindings, listBindingsByMask, saveBinding, applyDraftBinding,
    unbind, rebind, boundChatsOf, briefOf, afterBindingChange,
    currentBinding, buildPromptText, tokensOf, openBindDialog,
    DEFAULT_MASK_NAME
  };
})();
