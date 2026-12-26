/* ===== apiclient.js · 对话/生图统一调用封装，每次调用都落 apiLogs ===== */
VP.ai = (() => {

  function joinUrl(base, path) {
    let b = String(base || '').trim().replace(/\/+$/, '');
    if (!b) return '';
    if (/\/chat\/completions$/.test(b) || /\/images\/generations$/.test(b) || /\/models$/.test(b)) return b;
    if (/\/v\d+(\/.*)?$/.test(b)) return b + path;
    return b + '/v1' + path;
  }

  function classify(httpCode, errText) {
    const t = String(errText || '').toLowerCase();
    if (httpCode === 401 || /invalid.*api key|incorrect api key|unauthorized/.test(t)) return '密钥无效';
    if (httpCode === 402 || /insufficient_quota|quota|billing/.test(t)) return '额度耗尽';
    if (httpCode === 429 || /rate limit/.test(t)) return '请求频率超限';
    if (/context_length|maximum context|too long/.test(t)) return '上下文超长';
    if (/model.*not.*(found|exist)|does not exist|invalid model/.test(t)) return '模型名错误';
    if (httpCode === 0 && /timeout|aborted/i.test(t)) return '请求超时';
    if (httpCode === 0) return '网络/地址错误';
    if (httpCode >= 500) return '服务端异常';
    return '其他错误';
  }

  function makeLog(callType, opts, ok, httpCode, errText, requestSummary, costTime, extra) {
    return {
      id: VP.uuid(),
      aiRoleId: opts.aiRoleId || null,
      aiName: opts.aiName || '',
      schemeId: opts.schemeId || '',
      schemeName: opts.schemeName || '',
      callType,               // chat / image
      /* 调用用途：'summary' = 记忆总结（副 API）；空 = 普通聊天回复。
         用量页据此把「聊天请求 / 总结请求」分开统计 */
      purpose: opts.purpose || '',
      callStatus: ok ? 'success' : 'failed',
      httpCode: httpCode == null ? null : httpCode,
      errCategory: ok ? '' : classify(httpCode, errText),
      errorMsg: ok ? '' : String(errText || '').slice(0, 2000),
      requestSummary: String(requestSummary || '').slice(0, 300),
      costTime,
      payloadJson: extra && extra.payload ? JSON.stringify(extra.payload).slice(0, 20000) : '',
      createdAt: VP.now()
    };
  }

  /* 失败提示队列：并发 / 连续失败时串行弹窗，同类错误 10 秒内合并计数，
     避免多个 modal 叠在一起或把用户正在填的弹窗顶掉。 */
  const failQueue = [];
  let failDraining = false;
  const failRecent = new Map();
  function pruneFailRecent(now) {
    failRecent.forEach((v, k) => { if (now - v.ts > 30000) failRecent.delete(k); });
  }
  function drainFailQueue() {
    const mask = document.getElementById('maskGeneric');
    if (mask && mask.classList.contains('show')) { setTimeout(drainFailQueue, 180); return; }
    if (!failQueue.length) { failDraining = false; return; }
    failDraining = true;
    const item = failQueue.shift();
    const log = item.log;
    VP.alert({
      title: 'API 调用失败',
      html: `<div style="margin-bottom:8px"><span class="chip red">${VP.esc(log.errCategory)}</span>
             ${log.httpCode ? `<span class="chip">HTTP ${log.httpCode}</span>` : ''}</div>
             <div class="mono" style="font-size:11.5px;word-break:break-all">${VP.esc(String(log.errorMsg || '').slice(0, 300))}</div>
             <p style="margin:8px 0 0;font-size:11.5px">关联：${VP.esc(log.aiName || '无')} · ${VP.esc(log.schemeName)}</p>`,
      okText: '查看详情',
      onOk: () => { VP.go('logDetail', { logId: log.id }); },
      danger: false
    });
    setTimeout(drainFailQueue, 200);
  }
  function enqueueFailAlert(log) {
    const key = String(log.errCategory || '') + '|' + String(log.httpCode || 0) + '|' + String(log.aiName || '');
    const now = Date.now();
    pruneFailRecent(now);
    const rec = failRecent.get(key);
    if (rec && now - rec.ts < 10000) {
      rec.count++;
      if (rec.count === 2 || rec.count % 5 === 0) {
        VP.toast(`同类错误（${log.errCategory || '请求失败'}）已合并 ${rec.count} 次，详情见 API 日志`, true);
      }
      return;
    }
    failRecent.set(key, { ts: now, count: 1 });
    failQueue.push({ log });
    if (!failDraining) drainFailQueue();
  }

  async function writeLog(log) {
    try { await VP.db.put('apiLogs', log); } catch (e) { console.warn('日志写入失败', e); }
    if ((!log.callStatus || log.callStatus === 'failed') && !log.silentFail) {
      enqueueFailAlert(log);
    }
    return log.id;
  }

  /* ctx（可选）：{ roleId } —— 登记在途请求，删除角色时由 VP.requests 主动中断。
     句柄回写在 ctx.handle，调用方可判断中断是否由删除引起（避免写入误导性日志）。 */
  async function fetchJson(url, init, timeoutMs, ctx) {
    const ctrl = new AbortController();
    const handle = (VP.requests && ctx && ctx.roleId) ? VP.requests.register(ctx.roleId, ctrl) : null;
    if (ctx) ctx.handle = handle;
    /* 视图级登记：离开页面时由 VP.viewLife 主动中断在途请求，不驻留连接与主线程 */
    const untrack = (VP.viewLife && VP.viewLife.trackRequest)
      ? VP.viewLife.trackRequest(ctrl) : null;
    const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'AbortError')), timeoutMs || 60000);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      let bodyText = '';
      try { bodyText = await res.text(); } catch (e) { bodyText = ''; }
      let data = null;
      try { data = bodyText ? JSON.parse(bodyText) : null; } catch (e) { data = null; }
      return { res, data, bodyText };
    } finally {
      clearTimeout(timer);
      if (handle) handle.done();
      if (untrack) untrack();
      if (ctx && ctrl._vpViewAborted) ctx.viewAborted = true;
    }
  }

  /* ============ 对话调用 ============ */
  async function callChat(opts) {
    // opts: {scheme(含解密后的 apiKey), messages, aiRoleId, aiName, promptText?}
    const s = opts.scheme;
    const t0 = performance.now();
    const url = joinUrl(s.baseUrl, '/chat/completions');
    const body = {
      model: s.modelName,
      messages: opts.messages,
      temperature: s.temperature != null ? Number(s.temperature) : 0.8,
      max_tokens: s.maxToken != null ? Number(s.maxToken) : 1024
    };
    const summary = `[${s.modelName}] ${opts.messages.length} 条消息 · 温度 ${body.temperature}`;
    let ok = false, httpCode = null, errText = '', content = '';
    const ctx = { roleId: opts.aiRoleId };
    /* 自动触发的请求（如恋恋跳转带起的绑定邀请）可传更短的超时，
       避免接口不响应时静默等待几十秒；普通聊天不传则保持原 60s。 */
    const timeoutMs = Math.max(1000, Number(opts.timeoutMs) || 60000);
    try {
      if (!s.baseUrl || !s.modelName) throw Object.assign(new Error('方案配置不完整（缺少地址或模型名）'), { code: 0 });
      const { res, data, bodyText } = await fetchJson(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (s.apiKey || '') },
        body: JSON.stringify(body)
      }, timeoutMs, ctx);
      httpCode = res.status;
      if (!res.ok) {
        errText = (data && data.error && data.error.message) || bodyText.slice(0, 500) || `HTTP ${res.status}`;
      } else if (data && data.choices && data.choices[0] && data.choices[0].message) {
        content = data.choices[0].message.content || '';
        if (Array.isArray(content)) content = content.map(p => p.text || '').join(''); // 兼容分段输出
        ok = true;
      } else {
        errText = '响应格式异常：未找到 choices[0].message';
      }
    } catch (e) {
      /* 删除角色导致的主动中断：既不写失败日志，也不返回内容，交由上层守卫丢弃本轮回复 */
      if ((ctx.handle && ctx.handle.cancelledByDelete) || ctx.viewAborted) {
        /* 删除角色 / 离开页面导致的中止：不写误导性失败日志 */
        return { ok: false, aborted: true, content: '', logId: null, log: null };
      }
      httpCode = 0;
      errText = /AbortError|timeout/i.test(String(e))
        ? `请求超时（${Math.round(timeoutMs / 1000)}s）`
        : (e.message || '网络错误：无法连接接口地址');
    }
    const cost = Math.round(performance.now() - t0);
    const log = makeLog('chat', opts, ok, httpCode, errText, summary, cost, { payload: { messages: opts.messages.slice(-12) } });
    log.replyText = ok ? content.slice(0, 200) : '';
    /* 主动触发的轻量请求（如「让 Char 先说」）失败由调用方用 toast 反馈，
       日志照常落库，但不弹全局失败弹窗，避免两层提示同时出现。 */
    if (opts.silentFail) log.silentFail = true;
    await writeLog(log);
    return { ok, content, logId: log.id, log };
  }

  /* ============ 对话调用（流式 SSE，回复长度限制模式 1 优先走这里） ============
     opts: {scheme, messages, aiRoleId, aiName,
            onDelta(accText, delta)   每收到增量回调（可用来驱动实时上屏）
            shouldStop(accText)       返回 true 时主动 abort，停止接收后续 token}
     返回: {ok, content, stopped, degrade, logId, log}
       degrade=true 表示该模型/中转不支持流式（HTTP 错误或返回的是整体 JSON），
       调用方应降级走 callChat 非流式分支；网络类错误 degrade=false，直接按失败处理 */
  async function callChatStream(opts) {
    const s = opts.scheme;
    const t0 = performance.now();
    const url = joinUrl(s.baseUrl, '/chat/completions');
    const body = {
      model: s.modelName,
      messages: opts.messages,
      temperature: s.temperature != null ? Number(s.temperature) : 0.8,
      max_tokens: s.maxToken != null ? Number(s.maxToken) : 1024,
      stream: true
    };
    const summary = `[${s.modelName}] ${opts.messages.length} 条消息 · 温度 ${body.temperature} · 流式`;
    let ok = false, httpCode = null, errText = '', content = '';
    let degrade = false, stopped = false;
    const ctrl = new AbortController();
    /* 删除角色时可中断本条流；句柄在 finally 注销，abortRole 会等它收尾 */
    const handle = (VP.requests && opts.aiRoleId) ? VP.requests.register(opts.aiRoleId, ctrl) : null;
    const untrack = (VP.viewLife && VP.viewLife.trackRequest)
      ? VP.viewLife.trackRequest(ctrl) : null;
    const timeoutMs = Math.max(1000, Number(opts.timeoutMs) || 120000);
    const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'AbortError')), timeoutMs);
    try {
      if (!s.baseUrl || !s.modelName) throw Object.assign(new Error('方案配置不完整（缺少地址或模型名）'), { code: 0 });
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (s.apiKey || '') },
        body: JSON.stringify(body),
        signal: ctrl.signal
      });
      httpCode = res.status;
      const ctype = String((res.headers && res.headers.get) ? (res.headers.get('content-type') || '') : '');
      if (!res.ok) {
        /* 接口拒绝了 stream 参数等：交给调用方降级走非流式 */
        let bodyText = '';
        try { bodyText = await res.text(); } catch (e) { bodyText = ''; }
        let data = null;
        try { data = bodyText ? JSON.parse(bodyText) : null; } catch (e) { data = null; }
        errText = (data && data.error && data.error.message) || bodyText.slice(0, 500) || `HTTP ${res.status}`;
        degrade = httpCode >= 400;
      } else if (/application\/json/i.test(ctype)) {
        /* 中转聚合：接受 stream:true 但一次性返回完整 JSON → 视为不支持流式 */
        const bodyText = await res.text();
        let data = null;
        try { data = bodyText ? JSON.parse(bodyText) : null; } catch (e) { data = null; }
        if (data && data.choices && data.choices[0] && data.choices[0].message) {
          content = data.choices[0].message.content || '';
          if (Array.isArray(content)) content = content.map(p => p.text || '').join('');
          ok = !!content;
          degrade = true; // 内容拿到了，但不是流：调用方按非流式做后处理（含重生成判断）
        } else {
          errText = '响应格式异常：未找到 choices[0].message';
        }
      } else if (res.body && typeof res.body.getReader === 'function') {
        /* 标准 SSE 分支 */
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buf = '';
        let acc = '';
        let doneFlag = false;
        const feed = async () => {
          while (!doneFlag) {
            const r = await reader.read();
            if (r.done) break;
            buf += decoder.decode(r.value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop();
            for (const line of lines) {
              const t = line.trim();
              if (!t || !/^data:/.test(t)) continue;
              const payload = t.replace(/^data:\s?/, '').trim();
              if (payload === '[DONE]') { doneFlag = true; break; }
              let obj = null;
              try { obj = JSON.parse(payload); } catch (e) { continue; }
              const ch = obj && obj.choices && obj.choices[0];
              if (!ch) continue;
              const d = (ch.delta && (ch.delta.content || ch.delta.text))
                || (ch.message && ch.message.content) || '';
              if (!d) continue;
              acc += String(d);
              if (opts.onDelta) { try { opts.onDelta(acc, String(d)); } catch (e) { /* 回调异常不停流 */ } }
              if (opts.shouldStop && opts.shouldStop(acc)) { stopped = true; doneFlag = true; break; }
            }
            if (doneFlag) break;
          }
        };
        try {
          await feed();
          if (!stopped) { buf += decoder.decode(); }
        } catch (e) {
          /* 主动 abort（达到上限停流）引发的读取中断属正常收尾 */
          if (!(stopped && /AbortError/i.test(String(e)))) { throw e; }
        }
        try { reader.cancel().catch(() => { }); } catch (e) { /* 忽略 */ }
        content = acc;
        ok = !!content;
      } else {
        /* 拿不到 reader 的老环境：读全文尝试按 SSE 解析 */
        const bodyText = await res.text();
        const acc = [];
        bodyText.split('\n').forEach(line => {
          const t = line.trim();
          if (!/^data:/.test(t)) return;
          const payload = t.replace(/^data:\s?/, '').trim();
          if (payload === '[DONE]') return;
          try {
            const obj = JSON.parse(payload);
            const ch = obj.choices && obj.choices[0];
            const d = (ch.delta && (ch.delta.content || ch.delta.text)) || '';
            if (d) acc.push(String(d));
          } catch (e) { /* 忽略坏行 */ }
        });
        content = acc.join('');
        ok = !!content;
        degrade = !ok; // 全文文本但一行 data 都没解析出来 → 大概率不是 SSE
      }
    } catch (e) {
      /* 删除角色导致的主动中断：直接返回中断结果，不写日志、不返回内容 */
      if ((handle && handle.cancelledByDelete) || ctrl._vpViewAborted) {
        return { ok: false, aborted: true, content: '', stopped: false, degrade: false, logId: null, log: null };
      }
      httpCode = 0;
      const isAbort = /AbortError|timeout/i.test(String(e));
      if (stopped && isAbort) {
        /* 达到上限主动停流：属成功 */
        ok = true;
      } else {
        errText = isAbort ? `流式请求超时（${Math.round(timeoutMs / 1000)}s）` : (e.message || '网络错误：无法连接接口地址');
        degrade = false; // 网络类错误不降级重试，直接失败
      }
    } finally { clearTimeout(timer); if (handle) handle.done(); if (untrack) untrack(); }
    /* 删除 / 切页中断但流已读完（极小概率）：也按中断返回，避免上层把内容写进已删除的会话 */
    if ((handle && handle.cancelledByDelete) || ctrl._vpViewAborted) {
      return { ok: false, aborted: true, content: '', stopped: false, degrade: false, logId: null, log: null };
    }
    const cost = Math.round(performance.now() - t0);
    const log = makeLog('chat', opts, ok, httpCode, errText, summary + (stopped ? ' · 已停流' : degrade ? ' · 降级' : ''), cost, { payload: { messages: opts.messages.slice(-12), stream: true } });
    log.replyText = ok ? String(content).slice(0, 200) : '';
    log.stream = true;
    log.stopped = !!stopped;
    await writeLog(log);
    return { ok, content, stopped, degrade, logId: log.id, log };
  }

  /* ============ 生图调用（OpenAI images 兼容） ============ */
  async function callImage(opts) {
    const s = opts.scheme;
    const t0 = performance.now();
    const url = joinUrl(s.baseUrl, '/images/generations');
    const cid = opts.chatId || opts.aiRoleId || '';
    /* 提示词组装：角色形象类生图（withRef）先读角色资料的「外貌」原文作基础部分，
       再把调用方传入的指令/场景作追加部分；两者来源不同、互不覆盖。
       外貌只读不写，不改角色资料，也不改动调用方的其他生图参数。 */
    let prompt = String(opts.prompt || '').trim();
    let look = '';
    if (opts.withRef) {
      try {
        const role = await VP.db.get('aiRoles', cid);
        look = String((role && role.appearance) || '').trim();
      } catch (e) { look = ''; }
      if (look) prompt = prompt ? `${look}，${prompt}` : look;
    }
    const body = { model: s.modelName, prompt, n: 1, response_format: 'b64_json' };
    /* 生图参考图：仅在调用方声明 withRef（角色形象类生图）时读取当前会话的
       chat_setting_{chatId}；refEnabled === true 且 refImage 非空才携带，
       权重限定 0.1~1.0（缺省 0.6）。开关关闭时即使有图也不带任何参考参数。 */
    let refTooLarge = false;
    if (opts.withRef) {
      const ref = (VP.chatSetting ? VP.chatSetting(cid) : {}) || {};
      const refImg = String(ref.refImage || '');
      const maxLen = Number(VP.REF_IMAGE_MAX) || 6 * 1024 * 1024;
      if (ref.refEnabled === true && refImg) {
        if (refImg.length > maxLen) {
          /* 体积超限：不带参考图照常生图，同时把原因回传给调用方提示用户 */
          refTooLarge = true;
          console.warn('[生图] 参考图超出体积上限，本次不携带', {
            chatId: cid, chars: refImg.length, limit: maxLen
          });
        } else {
          const w = Number(ref.refWeight);
          body.image = refImg;
          body.image_weight = Math.min(1, Math.max(0.1, isFinite(w) && w > 0 ? w : 0.6));
        }
      }
      /* 排查用：读取到的外貌、参考图配置与最终 body 全貌（base64 只打印长度，不打印本体） */
      const bodyLog = Object.assign({}, body);
      if (bodyLog.image) bodyLog.image = `[参考图 base64 ${String(body.image).length} 字符]`;
      console.info('[生图] 请求组装', {
        chatId: cid,
        appearance: look,
        prompt,
        refEnabled: ref.refEnabled === true,
        refWeight: ref.refWeight == null ? null : ref.refWeight,
        hasRefImage: !!refImg,
        refChars: refImg.length,
        refTooLarge,
        image: body.image ? '已附带参考图' : '无',
        image_weight: body.image_weight == null ? null : body.image_weight,
        body: bodyLog
      });
    }
    const summary = `[${s.modelName}] ${prompt.slice(0, 80)}`;
    let ok = false, httpCode = null, errText = '', imageBase64 = null;
    try {
      if (!s.baseUrl || !s.modelName) throw Object.assign(new Error('方案配置不完整'), { code: 0 });
      const { res, data, bodyText } = await fetchJson(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (s.apiKey || '') },
        body: JSON.stringify(body)
      }, 120000);
      httpCode = res.status;
      if (!res.ok) {
        errText = (data && data.error && data.error.message) || bodyText.slice(0, 500) || `HTTP ${res.status}`;
      } else if (data && Array.isArray(data.data) && data.data.length) {
        const item = data.data[0];
        if (item.b64_json) { imageBase64 = 'data:image/png;base64,' + item.b64_json; ok = true; }
        else if (item.url) {
          try {
            const imgRes = await fetch(item.url);
            const blob = await imgRes.blob();
            imageBase64 = await new Promise((res2, rej2) => {
              const r = new FileReader();
              r.onload = () => res2(r.result);
              r.onerror = rej2;
              r.readAsDataURL(blob);
            });
            ok = true;
          } catch (e) { errText = '生图成功但图片下载失败（跨域限制）：' + item.url; }
        } else { errText = '响应中不含 b64_json 或 url 字段'; }
      } else { errText = '响应格式异常：未找到 data[0]'; }
    } catch (e) {
      httpCode = 0;
      errText = /AbortError|timeout/i.test(String(e)) ? '生图请求超时（120s）' : (e.message || '网络错误');
    }
    const cost = Math.round(performance.now() - t0);
    const log = makeLog('image', opts, ok, httpCode, errText, summary, cost, { payload: { prompt } });
    await writeLog(log);
    return {
      ok, imageBase64, logId: log.id, log, prompt, refUsed: !!body.image,
      refError: refTooLarge ? '参考图超过体积上限（约 6MB），本次未携带参考图' : ''
    };
  }

  /* ============ 拉取可用模型列表 ============ */
  async function listModels(url, apiKey) {
    const t0 = performance.now();
    const apiUrl = joinUrl(url, '/models');
    try {
      if (!url) throw Object.assign(new Error('未配置接口地址'), { code: 0 });
      const { res, data, bodyText } = await fetchJson(apiUrl, {
        method: 'GET',
        headers: { 'Authorization': 'Bearer ' + (apiKey || '') }
      }, 20000);
      if (!res.ok) {
        const err = (data && data.error && data.error.message) || bodyText.slice(0, 300) || `HTTP ${res.status}`;
        return { ok: false, httpCode: res.status, errText: err, models: [] };
      }
      const arr = Array.isArray(data && data.data) ? data.data : [];
      const models = arr
        .map(m => (typeof m === 'string' ? m : (m.id || m.name || '')))
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b));
      const cost = Math.round(performance.now() - t0);
      const log = makeLog('chat', { schemeName: '模型列表' }, true, res.status, '', `GET /models → ${models.length} 个模型`, cost, null);
      await writeLog(log);
      return { ok: true, models };
    } catch (e) {
      const errText = /AbortError|timeout/i.test(String(e)) ? '请求超时（20s）' : (e.message || '无法连接接口地址');
      const cost = Math.round(performance.now() - t0);
      const log = makeLog('chat', { schemeName: '模型列表' }, false, 0, errText, 'GET /models', cost, null);
      await writeLog(log);
      return { ok: false, errText, models: [] };
    }
  }

  /* ============ 连通性测试 ============ */
  async function testScheme(scheme) {
    const t0 = performance.now();
    const url = joinUrl(scheme.baseUrl, '/models');
    let ok = false, httpCode = null, errText = '', modelCount = 0;
    try {
      if (!scheme.baseUrl) throw Object.assign(new Error('未配置接口地址'), { code: 0 });
      const { res, data, bodyText } = await fetchJson(url, {
        method: 'GET',
        headers: { 'Authorization': 'Bearer ' + (scheme.apiKey || '') }
      }, 20000);
      httpCode = res.status;
      if (res.ok) {
        ok = true;
        modelCount = data && Array.isArray(data.data) ? data.data.length : 0;
      } else {
        errText = (data && data.error && data.error.message) || bodyText.slice(0, 300) || `HTTP ${res.status}`;
      }
    } catch (e) {
      httpCode = 0;
      errText = /AbortError|timeout/i.test(String(e)) ? '超时（20s）' : (e.message || '无法连接');
    }
    const cost = Math.round(performance.now() - t0);
    const log = makeLog(scheme.schemeType === 'image' ? 'image' : 'chat',
      { schemeId: scheme.id, schemeName: scheme.schemeName }, ok, httpCode, errText, '连通性测试 GET /models', cost, null);
    log.aiName = '';
    await writeLog(log);
    return { ok, httpCode, modelCount, errText, cost };
  }

  return { callChat, callChatStream, callImage, testScheme, listModels, classify, joinUrl, makeLog, writeLog };
})();
