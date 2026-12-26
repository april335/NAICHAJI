/* ===== voicesettings.js · 设置侧 5 屏（语音与权限 / 语音模型 / 角色声线 / 权限状态 / 通话记录） =====
   严格沿用 app.css 的 .nav / .body / .sec-head / .list / .row / .switch / .chip / .note 组件，
   视觉跟随「暖墨白心」默认主题（彩边白心胶囊 + 暖墨灰开关），不另造配色。 */
(() => {
  const P = () => VP.voicePerm;
  const M = () => VP.voiceModels;
  const chip = (text, cls) => `<span class="chip ${cls || ''}">${VP.esc(text)}</span>`;
  const back = (v) => { const b = v.querySelector('[data-back]'); if (b) b.onclick = () => VP.back(); };

  /* ============ 屏 ② 语音与权限 ============ */
  async function renderVoiceSettings() {
    const cfg = await P().get();
    const mc = await M().getConfig();
    await P().refresh();
    const micState = P().state('mic'), camState = P().state('camera');
    const mainOf = (kind) => M().byId((mc[kind] || [])[0]);
    const asr = mainOf('asr'), tts = mainOf('tts');

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">语音与权限</div></div>
      <div class="body">
        <div class="sec-head">设备权限（逐项授权，随时可关）</div>
        <div class="list">
          <div class="row">
            <div class="grow"><div class="t">麦克风 ${chip(P().stateLabel(micState))}</div>
              <div class="s">仅录音 / 通话时调用，用完立即释放轨道</div></div>
            <button class="switch ${cfg.mic !== 'off' ? 'on' : ''}" id="swMic"></button>
          </div>
          <div class="row">
            <div class="grow"><div class="t">摄像头 ${chip(P().stateLabel(camState))}</div>
              <div class="s">仅视频通话开启时请求，画面仅本地预览</div></div>
            <button class="switch ${cfg.camera === 'on' ? 'on' : ''}" id="swCamera"></button>
          </div>
          <div class="row">
            <div class="grow"><div class="t">扬声器 · 自动播报</div>
              <div class="s">角色回复后自动朗读，可在设置里静音</div></div>
            <button class="switch ${cfg.speaker ? 'on' : ''}" id="swSpeaker"></button>
          </div>
          <div class="row">
            <div class="grow"><div class="t">角色主动来电</div>
              <div class="s">默认关；关闭时角色永远不会主动发起通话</div></div>
            <button class="switch ${cfg.autoAnswer ? 'on' : ''}" id="swAutoAnswer" disabled></button>
          </div>
          <div class="row">
            <div class="grow"><div class="t">显示语气标签</div>
              <div class="s">在语音消息上显示平静 / 激动 / 犹豫等线索</div></div>
            <button class="switch ${cfg.toneTag ? 'on' : ''}" id="swToneTag"></button>
          </div>
        </div>
        <div class="note">设备权限与角色能力分离：关闭「角色主动来电」不影响你主动拨打；被拒绝的权限只影响对应功能，文字聊天始终可用。</div>

        <div class="sec-head">语音模型（全部可零成本）</div>
        <div class="list">
          <div class="row" id="rowVoiceModels">
            <div class="grow"><div class="t">ASR 语音转写 ${chip((asr && M().COST_LABEL[asr.costTier]) || '零 Key')}</div>
              <div class="s">主：${VP.esc(asr ? asr.label : '浏览器识别')} · 备选 API 逐级降级</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>
          <div class="row" id="rowVoiceModelsTts">
            <div class="grow"><div class="t">TTS 角色发语音 ${chip((tts && M().COST_LABEL[tts.costTier]) || '零 Key')}</div>
              <div class="s">主：${VP.esc(tts ? tts.label : '浏览器朗读')} · 失败回落纯文字</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>
          <div class="row" id="rowVoiceModelsS2s">
            <div class="grow"><div class="t">S2S 实时通话 ${chip('未启用')}</div>
              <div class="s">首期使用级联通话态；端到端实时通话二期开放</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>
        </div>

        <div class="sec-head">通话与隐私</div>
        <div class="list">
          <div class="row">
            <div class="grow"><div class="t">视频画面不上传</div>
              <div class="s">仅本地预览，需主动截图并确认才会发送</div></div>
            <button class="switch ${cfg.videoNoUpload ? 'on' : ''}" id="swNoUpload"></button>
          </div>
          <div class="row" id="rowCallLogs">
            <div class="grow"><div class="t">通话记录</div>
              <div class="s">仅存时长、轮次与文字摘要，不含音频原文</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>
          <div class="row" id="rowPermStatus">
            <div class="grow"><div class="t">设备权限状态与降级说明</div>
              <div class="s">三态实时查询 · 非安全上下文与无引擎处理</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>
          <div class="row" id="rowVoiceVoice">
            <div class="grow"><div class="t">角色声线</div>
              <div class="s">为每个角色固定声线，冲突提醒</div></div>
            <span style="color:#c3c9cf">›</span>
          </div>
        </div>
        <div class="note">录音与通话期间才会持有麦克风 / 摄像头轨道，挂断、切页或页面隐藏时立即释放；语音素材默认不进整机备份。</div>
      </div>`;

    back(view);
    view.querySelector('#swMic').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await P().set({ mic: on ? 'ask' : 'off' });
      VP.toast(on ? '麦克风已允许：首次录音时再向浏览器请求授权' : '麦克风已关闭');
    };
    view.querySelector('#swCamera').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await P().set({ camera: on ? 'on' : 'off' });
      VP.toast(on ? '摄像头已允许：仅开启视频通话时才请求授权' : '摄像头已关闭');
    };
    view.querySelector('#swSpeaker').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await P().set({ speaker: on });
      VP.toast(on ? '已开启角色语音播报' : '已静音：角色回复仍以文字显示');
    };
    view.querySelector('#swToneTag').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await P().set({ toneTag: on }); VP.voice.refreshToneVisible();
      VP.toast(on ? '已显示语气标签' : '已隐藏语气标签');
    };
    view.querySelector('#swNoUpload').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await P().set({ videoNoUpload: on });
      VP.toast(on ? '视频画面仅本地预览' : '已允许主动发送当前画面（仍需逐次确认）');
    };
    view.querySelector('#rowVoiceModels').onclick = () => VP.go('voiceModels');
    view.querySelector('#rowVoiceModelsTts').onclick = () => VP.go('voiceModels');
    view.querySelector('#rowVoiceModelsS2s').onclick = () => VP.go('voiceModels');
    view.querySelector('#rowCallLogs').onclick = () => VP.go('callLogs');
    view.querySelector('#rowPermStatus').onclick = () => VP.go('voicePermStatus');
    view.querySelector('#rowVoiceVoice').onclick = () => VP.go('voiceVoice');
    return view;
  }
  VP.registerView('voiceSettings', renderVoiceSettings);

  /* ============ 屏 ③ 语音模型（主备与降级链） ============ */
  async function renderVoiceModels() {
    const cfg = await M().getConfig();
    const optHtml = (kind, selected) => M().MODELS[kind].map(m =>
      `<option value="${VP.esc(m.id)}" ${m.id === selected ? 'selected' : ''}>${VP.esc(m.label)} · ${M().COST_LABEL[m.costTier] || ''}</option>`
    ).join('');
    const selOf = (kind, idx) => `<select data-kind="${kind}" data-idx="${idx}">${optHtml(kind, (cfg[kind] || [])[idx] || '')}</select>`;
    const chainText = (kind) => (cfg[kind] || []).map(id => (M().byId(id) || {}).label || id).join(' → ');

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">语音模型</div>
        <button class="act" id="btnReset" style="color:var(--blue)">恢复默认</button></div>
      <div class="body">
        <div class="sec-head">ASR · 听懂用户说什么</div>
        <div class="vp-vmodel">
          <div class="vp-vm-h">主模型 <span>零 Key 优先</span></div>
          ${selOf('asr', 0)}
          <div class="vp-vm-h">备选 ①</div>${selOf('asr', 1)}
          <div class="vp-vm-h">备选 ②</div>${selOf('asr', 2)}
          <div class="vp-vm-f">降级：${VP.esc(chainText('asr'))} → 手补文字</div>
        </div>
        <div class="sec-head">TTS · 让对面发语音</div>
        <div class="vp-vmodel">
          <div class="vp-vm-h">主模型 <span>离线零 Key</span></div>
          ${selOf('tts', 0)}
          <div class="vp-vm-h">备选 ①</div>${selOf('tts', 1)}
          <div class="vp-vm-h">备选 ②</div>${selOf('tts', 2)}
          <div class="vp-vm-f">降级：${VP.esc(chainText('tts'))} → 纯文字气泡</div>
        </div>
        <div class="sec-head">S2S · 实时端到端通话</div>
        <div class="list">
          <div class="row"><div class="grow"><div class="t">暂未启用 ${chip('二期')}</div>
            <div class="s">首期使用级联通话态：ASR + 现有文本 LLM + TTS，人设 / 记忆 / 关系网 / 分身边界全部生效</div></div>
            <select disabled style="border:0;background:transparent;color:var(--ink-3);font:inherit;font-size:13px">
              <option>关闭（使用级联）</option>
            </select>
          </div>
        </div>
        <div class="vp-vchain">
          <div><b>降级链</b></div>
          <div>① ASR：主 API → 备选 API → 浏览器识别 → 手补文字</div>
          <div>② TTS：主 API → 备选 API → 浏览器朗读 → 纯文字气泡</div>
          <div>③ 通话：S2S 不可用时自动切回级联通话态，不中断通话</div>
        </div>
        <div class="row" id="rowVoiceLogs"><div class="grow"><div class="t">调用日志</div><div class="s">engine / model / 耗时 / 错误码 / 降级去向</div></div><span style="color:#c3c9cf">›</span></div>
        <div class="note">免费模型名单与额度会轮换，请以控制台实时显示为准；阿里云百炼建议开启「免费额度用完即停」防扣费。所有语音调用如实写入 apiLogs，失败不弹重复报错。</div>
      </div>`;

    back(view);
    view.querySelectorAll('select[data-kind]').forEach(sel => {
      sel.onchange = async () => {
        const kind = sel.dataset.kind, idx = Number(sel.dataset.idx) || 0;
        const cur = await M().getConfig();
        const list = (cur[kind] || []).slice();
        list[idx] = sel.value;
        /* 去重并补齐到 3 档，保证下拉始终有主 + 两备选 */
        const uniq = Array.from(new Set(list.filter(Boolean)));
        M().MODELS[kind].forEach(m => { if (uniq.length < 3 && uniq.indexOf(m.id) < 0) uniq.push(m.id); });
        await M().setChain(kind, uniq.slice(0, 3));
        VP.toast('语音模型链已更新');
        VP.rerender();
      };
    });
    view.querySelector('#btnReset').onclick = async () => {
      await M().resetDefault();
      VP.toast('已恢复零 Key 默认档'); VP.rerender();
    };
    view.querySelector('#rowVoiceLogs').onclick = () => VP.go('logs');
    return view;
  }
  VP.registerView('voiceModels', renderVoiceModels);

  /* ============ 屏 ④ 角色声线（固定 voiceId + 冲突仅警告） ============ */
  async function renderVoiceVoice() {
    const roles = await VP.store.listRoles().catch(() => []);
    /* R6：仅对不同 roleId 共用同一 voiceId 警告；同一角色主/分身共用声线属预期，不报 */
    const used = new Map();
    roles.forEach(r => {
      const v = r.voiceConfig && r.voiceConfig.voiceId;
      if (v) used.set(v, (used.get(v) || []).concat(r.id));
    });
    const conflicts = [];
    used.forEach((ids, vid) => {
      if (ids.length > 1) conflicts.push({ vid, names: ids.map(id => (roles.find(r => r.id === id) || {}).name || '角色') });
    });
    const PRESETS = [
      { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓 · 温和女声' },
      { id: 'zh-CN-YunxiNeural', label: '云希 · 清朗男声' },
      { id: 'zh-CN-YunjianNeural', label: '云健 · 沉稳男声' },
      { id: 'zh-CN-XiaoyiNeural', label: '晓伊 · 轻柔女声' },
      { id: 'alloy', label: 'Alloy · API 通用声线' }
    ];

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">角色声线</div></div>
      <div class="body">
        ${conflicts.length ? `<div class="vp-vwarn">${conflicts.map(c =>
          `声线冲突：${VP.esc(c.names.join('、'))} 共用 ${VP.esc(c.vid)}，听感可能难以区分（可自行决定是否调整）`
        ).join('<br>')}</div>` : ''}
        <div class="sec-head">已绑定角色</div>
        <div class="list">
          ${roles.length ? roles.map(r => {
            const vc = r.voiceConfig || {};
            return `<div class="row vp-vrole" data-role="${VP.esc(r.id)}">
              ${VP.avatarHtml(r, 'sm')}
              <div class="grow"><div class="t">${VP.esc(VP.store.displayName(r))}</div>
                <div class="s">${VP.esc(vc.voiceId || '跟随全局默认')} · 语速 ${vc.speed || 1}${vc.style ? ' · ' + VP.esc(vc.style) : ''}</div></div>
              <button class="vp-vmini" data-edit="${VP.esc(r.id)}">配置</button>
              <button class="vp-vmini" data-try="${VP.esc(r.id)}">试听</button>
            </div>`;
          }).join('') : VP.empty({ icon: '👤', title: '还没有角色', sub: '先在通讯录创建 Char' })}
        </div>
        <div class="sec-head">全局默认声线</div>
        <div class="list">
          <div class="row"><div class="grow"><div class="t">未配置角色回落</div>
            <div class="s">浏览器 zh-CN-XiaoxiaoNeural · 零 Key</div></div>${chip('默认')}</div>
        </div>
        <div class="note">同一角色所有语音消息与通话使用固定 voiceId + 参数，保证「听起来是同一个人」；不同角色共用声线仅提醒、不硬阻止。S2S 不支持 voiceId 时改用角色音色描述写入 instructions。</div>
      </div>`;

    back(view);
    view.querySelectorAll('[data-try]').forEach(btn => {
      btn.onclick = async () => {
        const r = roles.find(x => x.id === btn.dataset.try);
        if (!r) return;
        const res = await M().synthesize('你好，我是' + VP.store.displayName(r) + '，今天过得怎么样？', r.id, { voiceConfig: r.voiceConfig });
        if (!res.ok) VP.toast(res.reason || '试听不可用', true);
      };
    });
    view.querySelectorAll('[data-edit]').forEach(btn => {
      btn.onclick = () => {
        const r = roles.find(x => x.id === btn.dataset.edit);
        if (!r) return;
        const vc = r.voiceConfig || {};
        VP.alert({
          title: VP.store.displayName(r) + ' · 声音设置',
          html: `<div style="font-size:12px;color:var(--ink-2);line-height:1.6;margin-bottom:10px">固定声线后，该角色的语音消息与通话听感一致。</div>
            <div style="font-size:12px;margin-bottom:4px">音色</div>
            <select id="vcfgVoice" class="inp" style="width:100%">${PRESETS.map(p =>
              `<option value="${p.id}" ${vc.voiceId === p.id ? 'selected' : ''}>${p.label}</option>`).join('')}</select>
            <div style="font-size:12px;margin:10px 0 4px">语速 <span id="vcfgSpeedVal">${vc.speed || 1}</span></div>
            <input id="vcfgSpeed" type="range" min="0.6" max="1.6" step="0.1" value="${vc.speed || 1}" style="width:100%">
            <div style="font-size:12px;margin:10px 0 4px">风格 / 情绪提示（可选）</div>
            <input id="vcfgStyle" class="inp" style="width:100%" maxlength="80" value="${VP.esc(vc.style || '')}" placeholder="如：温柔、略带慵懒">`,
          okText: '保存',
          onMount: (dlg) => {
            const rEl = dlg.querySelector('#vcfgSpeed');
            if (rEl) rEl.oninput = () => { dlg.querySelector('#vcfgSpeedVal').textContent = rEl.value; };
          },
          onOk: async () => {
            const g = (id) => document.getElementById(id);
            const patch = {
              voiceId: (g('vcfgVoice') && g('vcfgVoice').value) || 'zh-CN-XiaoxiaoNeural',
              speed: Number((g('vcfgSpeed') && g('vcfgSpeed').value) || 1),
              style: String((g('vcfgStyle') && g('vcfgStyle').value) || '').trim().slice(0, 80)
            };
            await VP.db.put('aiRoles', { ...r, voiceConfig: { ...(r.voiceConfig || {}), ...patch } });
            VP.toast('声线已保存'); VP.rerender();
          }
        });
      };
    });
    return view;
  }
  VP.registerView('voiceVoice', renderVoiceVoice);

  /* ============ 屏 ⑤ 设备权限状态与降级 ============ */
  async function renderVoicePermStatus() {
    await P().refresh();
    const secure = P().isSecure();
    const micState = P().state('mic'), camState = P().state('camera');
    const cfg = await P().get();
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">设备权限状态</div></div>
      <div class="body">
        <div class="sec-head">实时状态（与本机浏览器权限分离）</div>
        <div class="list">
          <div class="row"><div class="grow"><div class="t">麦克风 ${chip(P().stateLabel(micState), micState === 'granted' ? 'green' : '')}</div>
            <div class="s">not-requested / granted / denied · 按需调用并立即释放</div></div></div>
          <div class="row"><div class="grow"><div class="t">摄像头 ${chip(P().stateLabel(camState), camState === 'granted' ? 'green' : '')}</div>
            <div class="s">仅视频通话开启时请求，画面仅本地预览</div></div></div>
          <div class="row"><div class="grow"><div class="t">安全上下文 ${chip(secure ? '可用' : '不可用', secure ? 'green' : 'red')}</div>
            <div class="s">${secure ? '当前环境允许调用 getUserMedia' : '需 HTTPS / localhost，录音与通话入口置灰'}</div></div></div>
        </div>
        <div class="sec-head">无引擎降级口径</div>
        <div class="list">
          <div class="row"><div class="grow"><div class="t">文字聊天与语音播报 ${chip('可用')}</div>
            <div class="s">speechSynthesis 不依赖麦克风权限，零影响</div></div></div>
          <div class="row"><div class="grow"><div class="t">ASR 不可用</div>
            <div class="s">保留语音气泡与播放，提示手补文字后发送</div></div></div>
          <div class="row"><div class="grow"><div class="t">TTS 不可用</div>
            <div class="s">角色回复以纯文字气泡显示，不阻断对话</div></div></div>
        </div>
        <div class="row" id="rowRefresh"><div class="grow"><div class="t">重新查询浏览器权限</div><div class="s">在系统设置更改后点此刷新</div></div><button class="btn sm">刷新</button></div>
        <div class="note">拒绝麦克风权限不会循环弹授权框；${cfg.autoAnswer ? '角色主动来电已开启' : '角色主动来电默认关闭，角色永远不会主动发起通话'}。</div>
      </div>`;
    back(view);
    view.querySelector('#rowRefresh').onclick = () => { P().refresh().then(() => VP.rerender()); };
    return view;
  }
  VP.registerView('voicePermStatus', renderVoicePermStatus);

  /* ============ 通话记录 ============ */
  async function renderCallLogs() {
    const logs = (await VP.db.getAll('callLogs')).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    const roles = await VP.store.listRoles().catch(() => []);
    const nameOf = (id) => {
      const r = roles.find(x => x.id === id);
      return r ? VP.store.displayName(r) : '已删除角色';
    };
    const curSpace = VP.space ? VP.space.get() : 'main';
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">通话记录</div></div>
      <div class="body">
        <div class="sec-head">当前空间：${curSpace === 'alt' ? '通讯分身' : '主通讯'} · ${logs.filter(l => (l.space || 'main') === curSpace).length} 条</div>
        ${logs.length ? `<div class="list">${logs.map(l => `
          <div class="row vp-vlog">
            <div class="grow"><div class="t">${VP.esc(nameOf(l.roleId))}
              ${chip(l.kind === 'video' ? '视频' : '语音')}${chip((l.space || 'main') === 'alt' ? '分身' : '主机')}</div>
              <div class="s">${Math.floor((l.durationSec || 0) / 60)}分${(l.durationSec || 0) % 60}秒 · ${l.turns || 0} 轮 · ${VP.fmtTime(l.startedAt)}</div>
              ${l.summary ? `<div class="s" style="margin-top:4px">摘要：${VP.esc(l.summary)}</div>` : ''}</div>
            <button class="vp-vmini" data-del="${VP.esc(l.id)}">删除</button>
          </div>`).join('')}</div>` : VP.empty({ icon: '📞', title: '还没有通话记录', sub: '在聊天页点电话或视频即可发起' })}
        <div class="note">仅保存时长、轮次与文字摘要，不含音频原文；主通讯与通讯分身两空间独立记录。</div>
      </div>`;
    back(view);
    view.querySelectorAll('[data-del]').forEach(btn => {
      btn.onclick = () => VP.confirmDanger('删除通话记录', '只删除这条通话摘要，聊天消息不受影响。', async () => {
        await VP.db.del('callLogs', btn.dataset.del);
        VP.toast('已删除'); VP.rerender();
      });
    });
    return view;
  }
  VP.registerView('callLogs', renderCallLogs);
})();
