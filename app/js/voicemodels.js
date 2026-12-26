/* ===== voicemodels.js · 可插拔语音模型注册表与 ASR/TTS 主备降级链 =====
   R4 定稿：首期只做级联（ASR → 现有文本 LLM → TTS），S2S 为二期不可选占位。
   所有 API 调用沿用用户已有 apiSchemes 密钥（AES-GCM 解密），并必落 apiLogs；
   无任何 Key 时浏览器零 Key 默认档可用，失败逐级降级但不阻断文字聊天。 */
VP.voiceModels = (() => {
  const MODELS = {
    asr: [
      { id: 'browser/speech-recognition', provider: 'browser', label: '浏览器语音识别', model: 'SpeechRecognition', costTier: 'zero', auth: 'none', note: '零 Key · Chrome/Edge 可用' },
      { id: 'siliconflow/SenseVoiceSmall', provider: 'siliconflow', label: '硅基流动 SenseVoiceSmall', model: 'FunAudioLLM/SenseVoiceSmall', baseUrl: 'https://api.siliconflow.cn/v1', costTier: 'free', auth: 'key', note: '长期免费 · 需实名' },
      { id: 'groq/whisper-large-v3-turbo', provider: 'groq', label: 'Groq Whisper Turbo', model: 'whisper-large-v3-turbo', baseUrl: 'https://api.groq.com/openai/v1', costTier: 'free', auth: 'key', note: '免费限额 · 海外网络' },
      { id: 'openai/gpt-transcribe', provider: 'openai', label: 'OpenAI GPT Transcribe', model: 'gpt-transcribe', baseUrl: 'https://api.openai.com/v1', costTier: 'paid', auth: 'key', note: '付费 · 稳定' }
    ],
    tts: [
      { id: 'browser/speech-synthesis', provider: 'browser', label: '浏览器朗读', model: 'speechSynthesis', costTier: 'zero', auth: 'none', note: '零 Key · 离线可用' },
      { id: 'aliyun/qwen3-tts-flash', provider: 'aliyun', label: '百炼 Qwen3-TTS Flash', model: 'qwen3-tts-flash', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', costTier: 'quota', auth: 'key', note: '新人额度 · 用完即停' },
      { id: 'minimax/speech-2.6-hd', provider: 'minimax', label: 'MiniMax Speech 2.6 HD', model: 'speech-2.6-hd', baseUrl: 'https://api.minimaxi.com/v1', costTier: 'paid', auth: 'key', note: '付费 · 情绪演绎强' },
      { id: 'openai/gpt-4o-mini-tts', provider: 'openai', label: 'OpenAI Mini TTS', model: 'gpt-4o-mini-tts', baseUrl: 'https://api.openai.com/v1', costTier: 'paid', auth: 'key', note: '付费 · OpenAI 兼容' }
    ],
    s2s: [
      { id: 'off', provider: 'none', label: '关闭（使用级联接力）', model: '', costTier: 'zero', auth: 'none', note: '首期默认，二期开放端到端实时通话' }
    ]
  };
  const DEFAULT_CHAIN = {
    asr: ['browser/speech-recognition', 'siliconflow/SenseVoiceSmall', 'groq/whisper-large-v3-turbo'],
    tts: ['browser/speech-synthesis', 'aliyun/qwen3-tts-flash', 'minimax/speech-2.6-hd'],
    s2s: 'off',
    privacyConfirmed: false
  };
  const COST_LABEL = { zero: '零 Key', free: '永久免费', quota: '新人额度', paid: '付费' };
  const byId = (id) => {
    for (const kind of ['asr', 'tts', 's2s']) {
      const hit = MODELS[kind].find(m => m.id === id);
      if (hit) return hit;
    }
    return null;
  };

  async function getConfig() {
    try {
      const s = await VP.store.getSettings();
      const c = s.voiceModels || {};
      return {
        asr: Array.isArray(c.asr) && c.asr.length ? c.asr : DEFAULT_CHAIN.asr.slice(),
        tts: Array.isArray(c.tts) && c.tts.length ? c.tts : DEFAULT_CHAIN.tts.slice(),
        s2s: 'off', privacyConfirmed: !!c.privacyConfirmed
      };
    } catch (e) { return { ...DEFAULT_CHAIN, asr: DEFAULT_CHAIN.asr.slice(), tts: DEFAULT_CHAIN.tts.slice() }; }
  }
  async function setChain(kind, ids) {
    const cfg = await getConfig();
    const pool = MODELS[kind] || [];
    const valid = (Array.isArray(ids) ? ids : [ids]).filter(id => pool.some(m => m.id === id));
    if (kind !== 's2s' && !valid.length) throw new Error('至少选择一个模型');
    cfg[kind] = kind === 's2s' ? 'off' : Array.from(new Set(valid));
    await VP.store.saveSettings({ voiceModels: cfg });
    return cfg;
  }
  async function resetDefault() {
    const cfg = { ...DEFAULT_CHAIN, asr: DEFAULT_CHAIN.asr.slice(), tts: DEFAULT_CHAIN.tts.slice() };
    await VP.store.saveSettings({ voiceModels: cfg });
    return cfg;
  }
  async function setPrivacyConfirmed(v) {
    const cfg = await getConfig();
    cfg.privacyConfirmed = !!v;
    await VP.store.saveSettings({ voiceModels: cfg });
    return cfg;
  }

  /* 按 provider 域名从用户已有 apiSchemes 找可用方案并解密密钥；找不到则跳过该模型 */
  async function schemeFor(model) {
    if (!model || !model.baseUrl) return null;
    let schemes = [];
    try { schemes = await VP.db.getAll('apiSchemes'); } catch (e) { return null; }
    const host = String(model.baseUrl).replace(/^https?:\/\//i, '').split('/')[0].toLowerCase();
    const hit = schemes.find(s => s && String(s.baseUrl || '').toLowerCase().indexOf(host) >= 0 && (s.apiKeyEnc || s.apiKey));
    if (!hit) return null;
    try {
      let key = hit.apiKey || '';
      if (hit.apiKeyEnc && VP.crypto && VP.crypto.decrypt) key = await VP.crypto.decrypt(hit.apiKeyEnc);
      return { ...hit, apiKey: key };
    } catch (e) { return null; }
  }
  async function logVoice({ purpose, model, scheme, ok, httpCode, errText, summary, costTime, silentFail }) {
    try {
      const log = VP.ai.makeLog('voice', {
        aiRoleId: '', aiName: '',
        schemeId: (scheme && scheme.id) || '', schemeName: (scheme && scheme.schemeName) || (model && model.label) || '',
        purpose, silentFail: silentFail !== false
      }, !!ok, httpCode, errText, `${purpose.toUpperCase()} [${model ? model.id : 'none'}] ${summary || ''}`.slice(0, 300), costTime, null);
      await VP.ai.writeLog(log);
      return log.id;
    } catch (e) { return ''; }
  }

  /* ===== ASR：主备链 → 浏览器识别 → 手补文字 =====
     Web Speech API 不能直接转写已录制的 Blob，因此录音期间并行启动实时识别，
     停止时取 liveTranscript；未拿到时再按主备顺序调用兼容 /audio/transcriptions 接口。 */
  let liveRec = null;
  function startBrowserRecognition(lang) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { liveRec = null; return false; }
    try {
      stopBrowserRecognition();
      const rec = new SR();
      rec.lang = lang || 'zh-CN';
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 1;
      liveRec = { rec, final: '', interim: '' };
      rec.onresult = (ev) => {
        if (!liveRec) return;
        let fin = '', inter = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          const t = r && r[0] ? String(r[0].transcript || '') : '';
          if (r && r.isFinal) fin += t;
          else inter += t;
        }
        if (fin) liveRec.final = (liveRec.final + fin).trim();
        liveRec.interim = inter.trim();
      };
      rec.onerror = () => { /* 识别失败不阻断录音，转写再走 API */ };
      rec.onend = () => { if (liveRec && liveRec.rec === rec) liveRec.ended = true; };
      rec.start();
      return true;
    } catch (e) { liveRec = null; return false; }
  }
  function stopBrowserRecognition() {
    const cur = liveRec;
    liveRec = null;
    if (!cur) return '';
    try { cur.rec.stop(); } catch (e) { /* 忽略 */ }
    return String(cur.final || cur.interim || '').trim();
  }
  const browserTranscribe = async () => ({ ok: false, reason: '浏览器实时识别未产生结果' });
  async function apiTranscribe(model, scheme, blob) {
    const t0 = performance.now();
    const url = VP.ai.joinUrl(scheme.baseUrl, '/audio/transcriptions');
    const form = new FormData();
    form.append('file', blob, 'voice.webm');
    form.append('model', model.model);
    form.append('language', 'zh');
    form.append('response_format', 'json');
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 25000);
      let res, bodyText = '';
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + (scheme.apiKey || '') },
          body: form, signal: ctrl.signal
        });
        bodyText = await res.text();
      } finally { clearTimeout(timer); }
      let data = null;
      try { data = bodyText ? JSON.parse(bodyText) : null; } catch (e) { /* 忽略 */ }
      const text = (data && (data.text || (data.results && data.results[0] && data.results[0].text))) || '';
      const ok = !!res.ok && !!String(text).trim();
      await logVoice({
        purpose: 'asr', model, scheme, ok, httpCode: res ? res.status : 0,
        errText: ok ? '' : (bodyText.slice(0, 400) || '转写结果为空'),
        summary: `${(blob && blob.size) || 0} 字节`, costTime: Math.round(performance.now() - t0), silentFail: true
      });
      return ok ? { ok: true, text: String(text).trim(), asr: 'api', modelId: model.id } : { ok: false, reason: '接口转写失败' };
    } catch (e) {
      await logVoice({
        purpose: 'asr', model, scheme, ok: false, httpCode: 0, errText: String(e.message || e),
        summary: '网络/超时', costTime: Math.round(performance.now() - t0), silentFail: true
      });
      return { ok: false, reason: '接口不可用' };
    }
  }
  async function transcribe(blob, opts) {
    opts = opts || {};
    if (!blob || !blob.size) return { ok: false, asr: 'none', reason: '录音为空' };
    const cfg = await getConfig();
    const chain = opts.chain || cfg.asr;
    const trace = [];
    /* 浏览器实时识别结果（零 Key）优先 */
    const live = String(opts.liveTranscript || '').trim();
    if (live && chain.indexOf('browser/speech-recognition') >= 0) {
      return { ok: true, text: live, asr: 'browser', trace: [{ id: 'browser/speech-recognition', ok: true }] };
    }
    /* 否则依次尝试主备 API；apiLogs 记录每次成功与失败 */
    for (const id of chain) {
      const m = byId(id);
      if (!m || m.provider === 'browser' || m.provider === 'none') continue;
      const scheme = await schemeFor(m);
      if (!scheme) { trace.push({ id, ok: false, reason: '未配置对应 API 方案' }); continue; }
      const r = await apiTranscribe(m, scheme, blob);
      trace.push({ id, ok: r.ok });
      if (r.ok) return { ...r, trace };
    }
    if (live) return { ok: true, text: live, asr: 'browser', trace };
    return { ok: false, asr: 'none', reason: '未识别，请补一句文字后发送', trace };
  }

  /* ===== TTS：主备链 → speechSynthesis → 纯文字气泡 ===== */
  function browserSpeak(text, voiceCfg) {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) return resolve({ ok: false, reason: '浏览器不支持朗读' });
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(String(text || '').slice(0, 800));
        u.lang = 'zh-CN';
        u.rate = Math.min(2, Math.max(0.5, Number(voiceCfg && voiceCfg.speed) || 1));
        u.pitch = Math.min(2, Math.max(0.5, Number(voiceCfg && voiceCfg.pitch) || 1));
        const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
        const vid = voiceCfg && voiceCfg.voiceId;
        const hit = vid && voices.find(v => v && (v.name === vid || v.voiceURI === vid))
          || voices.find(v => v && /zh[-_]?CN/i.test(v.lang || ''));
        if (hit) u.voice = hit;
        let settled = false;
        const done = (v) => { if (!settled) { settled = true; resolve(v); } };
        u.onend = () => done({ ok: true, engine: 'browser' });
        u.onerror = (e) => done({ ok: false, reason: '朗读失败：' + ((e && e.error) || 'unknown') });
        const timer = setTimeout(() => { try { window.speechSynthesis.cancel(); } catch (e) { /* 忽略 */ } done({ ok: false, reason: '朗读超时' }); }, 20000);
        const clear = () => clearTimeout(timer);
        u.onend = () => { clear(); done({ ok: true, engine: 'browser' }); };
        u.onerror = (e) => { clear(); done({ ok: false, reason: '朗读失败：' + ((e && e.error) || 'unknown') }); };
        window.speechSynthesis.speak(u);
      } catch (e) { resolve({ ok: false, reason: String(e.message || e) }); }
    });
  }
  async function apiSpeak(model, scheme, text, voiceCfg) {
    const t0 = performance.now();
    const url = VP.ai.joinUrl(scheme.baseUrl, '/audio/speech');
    const body = {
      model: model.model,
      input: String(text || '').slice(0, 1500),
      voice: (voiceCfg && voiceCfg.voiceId) || 'alloy',
      response_format: 'mp3'
    };
    if (voiceCfg && voiceCfg.speed) body.speed = Math.min(2, Math.max(0.5, Number(voiceCfg.speed) || 1));
    if (voiceCfg && voiceCfg.style) body.instructions = String(voiceCfg.style).slice(0, 300);
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 25000);
      let res, buf;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (scheme.apiKey || '') },
          body: JSON.stringify(body), signal: ctrl.signal
        });
        buf = res.ok ? await res.blob() : null;
      } finally { clearTimeout(timer); }
      const ok = !!res.ok && !!buf && buf.size > 0;
      let dataUrl = '';
      if (ok && VP.media && VP.media.saveAudio) dataUrl = await VP.media.saveAudio(buf, { mime: buf.type || 'audio/mpeg' });
      await logVoice({
        purpose: 'tts', model, scheme, ok, httpCode: res ? res.status : 0,
        errText: ok ? '' : `HTTP ${res ? res.status : 0}`,
        summary: `${body.input.length} 字 · ${body.voice}`, costTime: Math.round(performance.now() - t0), silentFail: true
      });
      return ok ? { ok: true, engine: 'api', modelId: model.id, audio: dataUrl } : { ok: false, reason: '合成失败' };
    } catch (e) {
      await logVoice({
        purpose: 'tts', model, scheme, ok: false, httpCode: 0, errText: String(e.message || e),
        summary: '网络/超时', costTime: Math.round(performance.now() - t0), silentFail: true
      });
      return { ok: false, reason: '接口不可用' };
    }
  }
  async function synthesize(text, opts) {
    opts = opts || {};
    if (!text) return { ok: false, reason: '内容为空' };
    const cfg = await getConfig();
    const chain = opts.chain || cfg.tts;
    const trace = [];
    for (const id of chain) {
      const m = byId(id);
      if (!m || m.provider === 'browser') continue;
      const scheme = await schemeFor(m);
      if (!scheme) { trace.push({ id, ok: false, reason: '未配置对应 API 方案' }); continue; }
      const r = await apiSpeak(m, scheme, text, opts.voiceConfig);
      trace.push({ id, ok: r.ok });
      if (r.ok) return { ...r, trace };
    }
    const b = await browserSpeak(text, opts.voiceConfig);
    trace.push({ id: 'browser/speech-synthesis', ok: b.ok });
    if (b.ok) return { ...b, trace };
    return { ok: false, reason: '语音播报不可用，已显示文字', trace };
  }

  return {
    MODELS, DEFAULT_CHAIN, COST_LABEL, byId, getConfig, setChain, resetDefault, setPrivacyConfirmed,
    schemeFor, logVoice, transcribe, synthesize, browserSpeak,
    startBrowserRecognition, stopBrowserRecognition
  };
})();
