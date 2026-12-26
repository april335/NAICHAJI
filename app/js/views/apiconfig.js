/* ===== apiconfig.js · API 配置 APP + 方案编辑页 ===== */
(() => {

  /* ============ 方案列表 ============ */
  async function renderApi() {
    const [schemes, roles] = await Promise.all([VP.store.listSchemes(), VP.store.listRoles()]);
    const chatSchemes = schemes.filter(s => s.schemeType === 'chat');
    const imgSchemes = schemes.filter(s => s.schemeType === 'image');

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">API 配置</div><button class="act" id="addBtn">＋ 新增</button></div>
      <div class="body">
        <div class="op-results">
          <div class="op-result" data-feedback-for="apiTest" hidden></div>
          <div class="op-result" data-feedback-for="apiSave" hidden></div>
        </div>
        <div class="sec-head">对话 API · ${chatSchemes.length} 套</div>
        <div id="chatApiList"></div>
        <div class="sec-head" style="margin-top:10px">生图 API · ${imgSchemes.length} 套（可选）</div>
        <div id="imageApiList"></div>
        <div class="card">
          <div class="hd">全局默认绑定</div>
          <div class="kv"><div class="k">对话 API</div><div class="v" id="defChat">未设置</div></div>
          <div class="kv"><div class="k">生图 API</div><div class="v" id="defImg">未设置</div></div>
        </div>
        <div class="note">绑定优先级：单个 Char 专属方案 高于 全局默认方案。专属方案被停用或删除时自动回落全局默认并提示。生图 API 为可选，仅配置对话 API 即可正常聊天、发文字朋友圈。</div>
        <div class="btns"><button class="btn primary" id="toLogs">打开 API 日志</button></div>
      </div>`;

    const defC = chatSchemes.find(s => s.isGlobalDefault);
    const defI = imgSchemes.find(s => s.isGlobalDefault);
    view.querySelector('#defChat').textContent = defC ? `${defC.schemeName} · ${defC.modelName}` : '未设置';
    view.querySelector('#defImg').textContent = defI ? `${defI.schemeName} · ${defI.modelName}` : '未设置';

    function drawScheme(container, s) {
      const bound = roles.filter(r =>
        (s.schemeType === 'chat' ? r.chatApiSchemeId : r.imageApiSchemeId) === s.id);
      const el = VP.h('row');
      el.innerHTML = `
        <div class="grow">
          <div class="t">${VP.esc(s.schemeName)}</div>
          <div class="s">${VP.esc(s.modelName || '未设模型')} · 温度 ${s.temperature} · max ${s.maxToken}</div>
        </div>
        ${s.isGlobalDefault ? '<span class="chip green">全局默认</span>' : ''}
        ${s.status !== 'active' ? '<span class="chip amber">停用</span>' : ''}
        ${bound.length ? `<span class="chip blue">专属×${bound.length}</span>` : ''}`;
      el.onclick = () => VP.go('apiEdit', { schemeId: s.id });
      container.appendChild(el);
      const btns = VP.h('btns');
      btns.innerHTML = `
        <button class="btn sm" data-a="test">测试连通</button>
        <button class="btn sm" data-a="default">设为全局默认</button>
        <button class="btn sm" data-a="toggle">${s.status === 'active' ? '停用' : '启用'}</button>
        <button class="btn sm danger" data-a="del">删除</button>`;
      btns.querySelectorAll('button').forEach(b => {
        b.onclick = async (e) => {
          e.stopPropagation();
          const a = b.dataset.a;
          if (a === 'test') {
            VP.feedback('apiTest', '测试连通', `正在测试「${s.schemeName}」…`, 'busy');
            try {
              // 直接用该方案测试（解密 Key）
              const apiKey = await VP.crypto.decrypt(s.apiKeyEnc);
              if (apiKey === null) {
                VP.feedback('apiTest', '测试连通', '失败 · API Key 解密失败，请重新编辑填写', 'err');
                return;
              }
              const res = await VP.ai.testScheme({ ...s, apiKey });
              if (res.ok) VP.feedback('apiTest', '测试连通', `成功 · 「${s.schemeName}」连通正常，/models 返回 ${res.modelCount} 个模型，耗时 ${res.cost}ms`);
              else VP.feedback('apiTest', '测试连通', `失败 · ${String(res.errText || '未知错误').slice(0, 80)}`, 'err');
            } catch (e) {
              VP.feedback('apiTest', '测试连通', `失败 · ${String((e && e.message) || e)}`, 'err');
            }
          } else if (a === 'default') {
            await VP.store.setGlobalDefault(s.id);
            VP.toast(`已将「${s.schemeName}」设为全局默认`);
            VP.rerender();
          } else if (a === 'toggle') {
            await VP.store.saveScheme({ ...s, status: s.status === 'active' ? 'disabled' : 'active' });
            VP.toast(s.status === 'active' ? '方案已停用，引用它的角色将回落全局默认' : '方案已启用');
            VP.rerender();
          } else if (a === 'del') {
            VP.confirmDanger('删除方案', `删除「${VP.esc(s.schemeName)}」？绑定了该方案的角色将自动回落全局默认。`, async () => {
              await VP.store.deleteScheme(s.id);
              VP.toast('方案已删除');
              VP.rerender();
            });
          }
        };
      });
      container.appendChild(btns);
    }

    const cL = view.querySelector('#chatApiList');
    const iL = view.querySelector('#imageApiList');
    if (!chatSchemes.length) cL.innerHTML = '<div class="empty" style="padding:20px">暂无对话 API 方案<br>新增一套即可开始聊天</div>';
    chatSchemes.forEach(s => drawScheme(cL, s));
    if (!imgSchemes.length) iL.innerHTML = '<div class="empty" style="padding:20px">暂无生图 API 方案<br>未配置时朋友圈走场景文字占位</div>';
    imgSchemes.forEach(s => drawScheme(iL, s));

    view.querySelector('[data-back]').onclick = () => VP.back();
    view.querySelector('#addBtn').onclick = () => VP.go('apiEdit', { mode: 'new' });
    view.querySelector('#toLogs').onclick = () => VP.go('logs');
    return view;
  }
  VP.registerView('api', renderApi);

  /* ============ 方案编辑页 ============ */
  async function renderApiEdit(params) {
    const isNew = !params.schemeId;
    const scheme = isNew ? null : await VP.store.getScheme(params.schemeId);
    if (!isNew && !scheme) { VP.toast('方案不存在', true); return VP.h('view', 'div'); }

    const keyPlaceholder = scheme ? '已保存，留空不修改' : 'sk-...';

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">${isNew ? '新增 API 方案' : '编辑 · ' + VP.esc(scheme.schemeName)}</div><button class="act" id="saveBtn">保存</button></div>
      <div class="body">
        <div class="op-results">
          <div class="op-result" data-feedback-for="apiTest" hidden></div>
          <div class="op-result" data-feedback-for="apiSave" hidden></div>
        </div>
        <div class="card">
          <div class="field"><label>方案名称</label><input class="inp" id="sName" value="${VP.esc(scheme ? scheme.schemeName : '')}" placeholder="例如：主对话模型"></div>
          <div class="field"><label>方案类型</label>
            <select class="inp" id="sType" ${scheme ? 'disabled' : ''}>
              <option value="chat" ${!scheme || scheme.schemeType === 'chat' ? 'selected' : ''}>对话 API（OpenAI 兼容 /chat/completions）</option>
              <option value="image" ${scheme && scheme.schemeType === 'image' ? 'selected' : ''}>生图 API（OpenAI 兼容 /images/generations）</option>
            </select></div>
          <div class="field"><label>接口地址 baseUrl（自动补 /v1）</label><input class="inp mono" id="sUrl" value="${VP.esc(scheme ? scheme.baseUrl : '')}" placeholder="https://api.example.com"></div>
          <div class="field"><label>API Key（本地 Base64 + 异或编码存储，兼容所有运行环境${scheme ? '，留空则保持原有 Key' : ''}）</label>
            <input class="inp mono" id="sKey" type="password" autocomplete="off" placeholder="${keyPlaceholder}"></div>
          <div class="field"><label>模型（填接口地址后可一键拉取，或手动输入）</label>
            <div class="api-model-row">
              <select class="inp mono" id="sModel"></select>
              <button class="btn sm" id="fetchModels">拉取列表</button>
            </div>
            <input class="inp mono api-model-manual is-hide" id="sModelManual" autocomplete="off" spellcheck="false" placeholder="输入模型名，例如 gpt-4o-mini">
            <div id="modelHint" class="api-model-hint">填好接口地址与 Key 后点「拉取列表」，自动读取该地址返回的可选模型；列表里没有的模型，选「手动输入其他模型」。</div>
          </div>
          <div class="field"><label>温度 temperature</label><input class="inp" id="sTemp" type="number" step="0.1" min="0" max="2" value="${scheme ? scheme.temperature : 0.8}"></div>
          <div class="field"><label>max_tokens</label><input class="inp" id="sMax" type="number" min="64" max="128000" value="${scheme ? scheme.maxToken : 1024}"></div>
          <div class="field"><div class="rowline"><label style="margin:0">启用状态</label><button class="switch ${!scheme || scheme.status === 'active' ? 'on' : ''}" id="swStatus"></button></div></div>
          <div class="field"><div class="rowline"><label style="margin:0">设为该类型全局默认</label><button class="switch ${scheme && scheme.isGlobalDefault ? 'on' : ''}" id="swDefault"></button></div></div>
        </div>
        <div class="btns">
          <button class="btn" id="testBtn">测试连通</button>
          ${isNew ? '' : '<button class="btn danger" id="delBtn">删除方案</button>'}
        </div>
        <div class="note">Key 入库前经 Base64 + 异或编码，避免明文直接落库；日志中不出现完整 Key。此方式不依赖 Web Crypto，本地文件、局域网、WebView 等环境都能正常保存和读取；备份跨设备导入后也可直接使用（无需重填）。注意：这是轻量混淆、不是强加密，请勿在公用设备存放高价值 Key。</div>
      </div>`;

    /* ===== 模型：下拉 / 手动输入 二选一 =====
       任何时刻只有一个值生效：来源由下拉当前项决定（manual 项 = 手动输入）。
       modelSource 落库（list | manual），回显时据此还原输入方式。 */
    const MANUAL_MODEL = '__vp_manual_model__';
    const selModel = view.querySelector('#sModel');
    const inpManual = view.querySelector('#sModelManual');
    const modelHint = view.querySelector('#modelHint');
    const savedModel = scheme ? String(scheme.modelName || '').trim() : '';
    const savedManual = !!(scheme && scheme.modelSource === 'manual');

    function fillModelSelect(models, value) {
      const list = [];
      (models || []).forEach(m => {
        m = String(m == null ? '' : m).trim();
        if (m && list.indexOf(m) < 0) list.push(m);
      });
      /* 已保存但不在本次拉取结果里的模型补一项，避免回显时被吞掉 */
      if (value && value !== MANUAL_MODEL && list.indexOf(value) < 0) list.push(value);
      let html = list.length ? '' : '<option value="">尚未拉取模型</option>';
      list.forEach(m => { html += `<option value="${VP.esc(m)}">${VP.esc(m)}</option>`; });
      html += `<option value="${MANUAL_MODEL}">手动输入其他模型</option>`;
      selModel.innerHTML = html;
      selModel.value = value || (list.length ? list[0] : '');
      if (selModel.selectedIndex < 0) selModel.value = MANUAL_MODEL;
    }

    /* 下拉选中「手动输入其他模型」→ 显示输入框并聚焦，下拉置灰（仍可点回具体模型）；
       切回具体模型 → 清空并隐藏输入框，保证只留一个生效值。 */
    function syncModelMode(focus) {
      const manual = selModel.value === MANUAL_MODEL;
      inpManual.classList.toggle('is-hide', !manual);
      selModel.classList.toggle('is-manual', manual);
      if (!manual) inpManual.value = '';
      if (manual && focus) { try { inpManual.focus(); } catch (e) { /* 忽略聚焦失败 */ } }
    }

    function currentModelValue() {
      const raw = selModel.value === MANUAL_MODEL ? inpManual.value : selModel.value;
      return String(raw == null ? '' : raw).trim();
    }

    function currentModelSource() {
      return selModel.value === MANUAL_MODEL ? 'manual' : 'list';
    }

    fillModelSelect(savedModel && !savedManual ? [savedModel] : [],
      savedManual ? MANUAL_MODEL : savedModel);
    if (savedManual) inpManual.value = savedModel;
    syncModelMode(false);

    selModel.onchange = () => {
      if (selModel.value === MANUAL_MODEL) {
        syncModelMode(true);
        modelHint.textContent = '手动输入模式：填写接口实际支持的模型名，保存时以下方输入框为准。';
      } else {
        syncModelMode(false);
        modelHint.textContent = '已切回下拉选择；保存时以下拉中的模型为准，手动输入内容已清空。';
      }
    };

    view.querySelector('[data-back]').onclick = () => VP.back();
    ['#swStatus', '#swDefault'].forEach(id => {
      const b = view.querySelector(id);
      b.onclick = () => b.classList.toggle('on');
    });

    /* 拉取可用模型列表：填接口地址 + Key 后，一键读取该地址返回的模型填入下拉框 */
    view.querySelector('#fetchModels').onclick = async () => {
      const url = view.querySelector('#sUrl').value.trim();
      const keyPlain = view.querySelector('#sKey').value.trim();
      if (!url) { VP.toast('请先填写接口地址', true); return; }
      let apiKey = '';
      if (keyPlain) apiKey = keyPlain;
      else if (scheme) apiKey = (await VP.crypto.decrypt(scheme.apiKeyEnc)) || '';
      const hint = view.querySelector('#modelHint');
      hint.textContent = '正在拉取模型列表…';
      VP.toast('正在拉取模型列表…');
      const res = await VP.ai.listModels(url, apiKey);
      if (res.ok) {
        if (!res.models.length) { hint.textContent = '该地址未返回可用模型，请选「手动输入其他模型」填写。'; VP.toast('地址未返回模型列表，可手动填写', true); return; }
        /* 拉取只刷新下拉候选，不改变当前输入方式：手动输入态继续保留手动内容 */
        const keepManual = selModel.value === MANUAL_MODEL;
        fillModelSelect(res.models, keepManual ? MANUAL_MODEL : (selModel.value || savedModel));
        syncModelMode(false);
        hint.textContent = keepManual
          ? `已拉取 ${res.models.length} 个模型，可直接从下拉切换选择，也可继续手动输入。`
          : `已拉取 ${res.models.length} 个模型，点击下拉框选择即可。`;
        VP.toast(`已拉取 ${res.models.length} 个模型`);
      } else {
        hint.textContent = '拉取失败：' + (res.errText || '未知错误') + '（可手动输入模型名）';
        VP.toast('拉取失败：' + (res.errText || '未知错误').slice(0, 60), true);
      }
    };

    /* 校验失败也要给出「对应操作」的文字反馈，而不是只弹一个会被覆盖的 toast */
    async function collect(fbKey, fbTitle) {
      const name = view.querySelector('#sName').value.trim();
      const url = view.querySelector('#sUrl').value.trim();
      const model = currentModelValue();
      const modelSource = currentModelSource();
      const invalid = (msg) => {
        VP.feedback(fbKey, fbTitle, `未执行 · ${msg}`, 'err');
        return null;
      };
      if (!name) return invalid('方案名称必填');
      if (!url) return invalid('接口地址必填');
      if (!model) return invalid('请选择或输入模型名');
      const keyPlain = view.querySelector('#sKey').value.trim();
      const apiKeyEnc = keyPlain ? await VP.crypto.encrypt(keyPlain)
        : (scheme ? await VP.crypto.normalize(scheme.apiKeyEnc) : '');
      return {
        schemeName: name,
        schemeType: view.querySelector('#sType').value,
        baseUrl: url, apiKeyEnc, modelName: model, modelSource,
        temperature: Number(view.querySelector('#sTemp').value) || 0.8,
        maxToken: Number(view.querySelector('#sMax').value) || 1024,
        status: view.querySelector('#swStatus').classList.contains('on') ? 'active' : 'disabled',
        isGlobalDefault: view.querySelector('#swDefault').classList.contains('on')
      };
    }

    /* 手动输入不拦截空格 / 特殊字符，但保存前提示确认一次 */
    function modelNeedsConfirm(v) {
      return /\s/.test(v) || !/^[A-Za-z0-9._:\/\-@+]+$/.test(v);
    }

    /* 保存 API：独立结果条 apiSave，成功/失败/异常都有明确文字，且不受测试连通影响 */
    view.querySelector('#saveBtn').onclick = async () => {
      let data;
      try {
        data = await collect('apiSave', '保存 API');
      } catch (e) {
        VP.feedback('apiSave', '保存 API', `失败 · ${String((e && e.message) || e)}`, 'err');
        return;
      }
      if (!data) return; // collect 已写入校验失败提示

      let saving = false;
      const doSave = async () => {
        if (saving) return;
        saving = true;
        VP.feedback('apiSave', '保存 API', '正在保存方案…', 'busy');
        try {
          const s = isNew ? await VP.store.newScheme(data) : await VP.store.saveScheme({ ...scheme, ...data });
          VP.feedback('apiSave', '保存 API', `成功 · 方案「${s.schemeName}」已保存（${s.modelName || '未设模型'}）`);
          VP.toast('方案已保存');
          VP.back();
        } catch (e) {
          saving = false;
          VP.feedback('apiSave', '保存 API', `失败 · ${String((e && e.message) || e)}`, 'err');
        }
      };

      if (data.modelSource === 'manual' && modelNeedsConfirm(data.modelName)) {
        VP.confirm('模型名确认',
          `手动输入的模型名「${VP.esc(data.modelName)}」含有空格或特殊字符，部分接口可能无法识别。<br>仍要按此名称保存吗？`,
          doSave);
        return;
      }
      await doSave();
    };

    /* 测试连通：独立结果条 apiTest，与保存提示互不影响 */
    view.querySelector('#testBtn').onclick = async () => {
      VP.feedback('apiTest', '测试连通', '正在测试连通…', 'busy');
      let data, apiKey, res;
      try {
        data = await collect('apiTest', '测试连通');
        if (!data) return; // collect 已写入校验失败提示
        apiKey = data.apiKeyEnc ? await VP.crypto.decrypt(data.apiKeyEnc) : '';
        res = await VP.ai.testScheme({ ...data, apiKey });
      } catch (e) {
        VP.feedback('apiTest', '测试连通', `失败 · ${String((e && e.message) || e)}`, 'err');
        return;
      }
      if (res.ok) VP.feedback('apiTest', '测试连通', `成功 · 连通正常，/models 返回 ${res.modelCount} 个模型，耗时 ${res.cost}ms`);
      else VP.feedback('apiTest', '测试连通', `失败 · ${String(res.errText || '未知错误').slice(0, 80)}`, 'err');
    };

    const delBtn = view.querySelector('#delBtn');
    if (delBtn) delBtn.onclick = () => {
      VP.confirmDanger('删除方案', `删除「${VP.esc(scheme.schemeName)}」？绑定它的角色将回落全局默认。`, async () => {
        await VP.store.deleteScheme(scheme.id);
        VP.toast('方案已删除');
        VP.back();
      });
    };

    return view;
  }
  VP.registerView('apiEdit', renderApiEdit);
})();
