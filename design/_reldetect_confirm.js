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
        <div class="smallcap">来自「${VP.esc(anchorName)}」的${customText ? '粘贴内容' : (sourceNames.length ? sourceNames.join(' / ') + ' 等来源') : '角色资料'} · 勾选要导入的条目</div>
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
