/* ===== apilogs.js · API 日志列表 + 错误详情页 ===== */
(() => {

  let filter = { status: 'all', type: 'all' };

  /* ============ 日志列表 ============ */
  async function renderLogs() {
    const [logs, roles, schemes] = await Promise.all([
      VP.store.listLogs(), VP.store.listRoles(), VP.store.listSchemes()
    ]);
    const nameOf = id => { const r = roles.find(x => x.id === id); return r ? VP.store.displayName(r) : ''; };

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">API 日志 · ${logs.length} 条</div><button class="act" id="clearBtn">清空</button></div>
      <div class="body">
        <div style="display:flex;gap:8px;padding:10px 14px;background:#fff;border-bottom:1px solid var(--line);flex-wrap:wrap">
          <span class="chip ${filter.status === 'all' ? 'green' : ''}" data-f="status:all">全部</span>
          <span class="chip ${filter.status === 'success' ? 'green' : ''}" data-f="status:success">成功</span>
          <span class="chip ${filter.status === 'failed' ? 'green' : ''}" data-f="status:failed">失败</span>
          <span class="chip ${filter.type === 'chat' ? 'blue' : ''}" data-f="type:chat">对话</span>
          <span class="chip ${filter.type === 'image' ? 'blue' : ''}" data-f="type:image">生图</span>
          <span class="chip ${filter.type === 'voice' ? 'blue' : ''}" data-f="type:voice">语音</span>
        </div>
        <div id="logList"></div>
        <div class="note">每次调用无论成功或失败都会落一条日志，失败同时弹出即时提醒并带「查看详情」入口。日志不保存完整 API Key。</div>
      </div>`;

    function draw() {
      const list = logs.filter(l =>
        (filter.status === 'all' || l.callStatus === filter.status) &&
        (filter.type === 'all' || l.callType === filter.type));
      const el = view.querySelector('#logList');
      el.innerHTML = '';
      if (!list.length) {
        el.innerHTML = `<div class="empty">没有符合条件的日志</div>`;
        return;
      }
      list.slice(0, 200).forEach(l => {
        const row = VP.h('logrow');
        row.innerHTML = `
          <div class="dot ${l.callStatus === 'failed' ? 'f' : ''}"></div>
          <div class="tx">
            <div class="l1">
              <span>${VP.esc(l.aiName || nameOf(l.aiRoleId) || '无关联角色')}</span>
              <span class="chip">${l.callType === 'voice' ? ('语音 · ' + VP.esc(l.purpose || '')) : (l.callType === 'chat' ? '对话' : '生图')}</span>
              <span class="chip ${l.callStatus === 'success' ? 'green' : 'red'}">${l.callStatus === 'success' ? '成功' : '失败'}</span>
            </div>
            <div class="l2">${VP.fmtFull(l.createdAt)} · ${VP.esc(l.schemeName || '')} · ${VP.esc(l.callStatus === 'success'
              ? `耗时 ${l.costTime}ms` : (l.errCategory || '') + ' ' + (l.httpCode != null ? 'HTTP ' + l.httpCode : ''))}</div>
          </div>`;
        row.onclick = () => VP.go('logDetail', { logId: l.id });
        el.appendChild(row);
      });
    }
    view.querySelectorAll('[data-f]').forEach(c => {
      c.onclick = () => {
        const [k, v] = c.dataset.f.split(':');
        if (k === 'status') filter.status = v; else filter.type = v;
        VP.rerender();
      };
    });

    view.querySelector('[data-back]').onclick = () => VP.back();
    view.querySelector('#clearBtn').onclick = () => {
      VP.confirmDanger('清空日志', '将删除全部 API 调用日志，此操作不可撤销。', async () => {
        await VP.store.clearLogs();
        VP.toast('已清空全部日志');
        VP.rerender();
      });
    };
    draw();
    return view;
  }
  VP.registerView('logs', renderLogs);

  /* ============ 错误详情页 ============ */
  async function renderLogDetail(params) {
    const log = await VP.db.get('apiLogs', params.logId);
    if (!log) {
      const v = VP.h('view');
      v.innerHTML = `<div class="nav"><button class="back" data-back>←</button><div class="title">错误详情</div></div>
        <div class="body"><div class="empty">日志不存在或已被删除</div></div>`;
      v.querySelector('[data-back]').onclick = () => VP.back();
      return v;
    }
    const [roles, schemes] = await Promise.all([VP.store.listRoles(), VP.store.listSchemes()]);
    const role = roles.find(r => r.id === log.aiRoleId);
    const scheme = schemes.find(s => s.id === log.schemeId);

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">${log.callStatus === 'success' ? '调用详情' : '错误详情'}</div></div>
      <div class="body">
        <div class="card">
          <div class="kv"><div class="k">状态</div><div class="v">
            <span class="chip ${log.callStatus === 'success' ? 'green' : 'red'}">${log.callStatus === 'success' ? '成功' : '失败'}</span>
            <span class="chip">${log.callType === 'voice' ? ('语音 · ' + VP.esc(log.purpose || '')) : (log.callType === 'chat' ? '对话' : '生图')}</span>
            ${log.callStatus === 'failed' && log.errCategory ? `<span class="chip red">${VP.esc(log.errCategory)}</span>` : ''}
          </div></div>
          <div class="kv"><div class="k">HTTP 状态</div><div class="v mono">${log.httpCode == null ? '—' : log.httpCode}</div></div>
          <div class="kv"><div class="k">关联角色</div><div class="v">${VP.esc(role ? VP.store.displayName(role) : (log.aiName || '无'))}</div></div>
          <div class="kv"><div class="k">API 方案</div><div class="v">${VP.esc(log.schemeName || (scheme ? scheme.schemeName : '已删除方案'))}</div></div>
          <div class="kv"><div class="k">调用时间</div><div class="v mono">${VP.fmtFull(log.createdAt)} · 耗时 ${log.costTime}ms</div></div>
          <div class="kv"><div class="k">请求摘要</div><div class="v mono">${VP.esc(log.requestSummary)}</div></div>
          ${log.errorMsg ? `<div class="kv"><div class="k">原始报错</div><div class="v mono" style="word-break:break-all">${VP.esc(log.errorMsg)}</div></div>` : ''}
          ${log.replyText ? `<div class="kv"><div class="k">回复摘要</div><div class="v">${VP.esc(log.replyText)}</div></div>` : ''}
        </div>
        <div class="note">分类由状态码与报错文本共同判定：密钥无效、额度耗尽、频率超限、上下文超长、模型名错误、地址错误、超时、服务端异常。</div>
        <div class="btns">
          ${log.callType === 'voice' ? '' : '<button class="btn primary" id="retryBtn">重试本次请求</button>'}
          <button class="btn" id="toApi">跳转 API 配置</button>
          <button class="btn danger" id="delBtn">删除本条</button>
        </div>
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();
    view.querySelector('#toApi').onclick = () => VP.go('api');
    view.querySelector('#delBtn').onclick = () => {
      VP.confirmDanger('删除日志', '删除这条日志记录？', async () => {
        await VP.db.del('apiLogs', log.id);
        VP.toast('已删除本条日志');
        VP.back();
      });
    };
    const retryBtn = view.querySelector('#retryBtn');
    if (retryBtn) retryBtn.onclick = async () => {
      let payload = null;
      try { payload = log.payloadJson ? JSON.parse(log.payloadJson) : null; } catch (e) { payload = null; }
      if (!payload || (!payload.messages && !payload.prompt)) {
        VP.toast('该日志没有保存可重试的请求负载，无法重试', true);
        return;
      }
      // 方案解析：优先原方案，删除/停用则回落该角色的生效方案
      let scheme = await VP.store.getScheme(log.schemeId);
      if (!scheme || scheme.status !== 'active') {
        scheme = log.aiRoleId ? await VP.store.resolveScheme(log.aiRoleId, log.callType) : null;
      }
      if (!scheme) { VP.toast('没有可用的 API 方案，请先在 API 配置中创建', true); VP.go('api'); return; }
      const apiKey = await VP.crypto.decrypt(scheme.apiKeyEnc);
      if (apiKey === null) { VP.toast('API Key 解密失败，请重新填写', true); return; }
      VP.toast('正在重试…');
      const full = { ...scheme, apiKey };
      let res;
      if (log.callType === 'chat') {
        res = await VP.ai.callChat({ scheme: full, messages: payload.messages, aiRoleId: log.aiRoleId, aiName: log.aiName });
      } else {
        res = await VP.ai.callImage({ scheme: full, prompt: payload.prompt, aiRoleId: log.aiRoleId, aiName: log.aiName });
      }
      if (res.ok) VP.toast('重试成功，已生成一条新日志');
      else VP.toast('重试仍失败，已记录新日志', true);
      VP.rerender();
    };
    return view;
  }
  VP.registerView('logDetail', renderLogDetail);
})();
