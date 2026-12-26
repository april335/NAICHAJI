/* ===== replylen.js · Char「回复设置」页（角色详情页 → 二级入口）
   页面按主题分组，每组一张卡片，统一使用 .vcard / .vgroup-hd / .vrow / .vr-k / .vr-v / .vsub：
   1) 角色：当前 Char 显示名
   2) 回复方式：即时回复 / 合并回复 两行单选（左侧标签、右侧控件）+ 合并等待时间
   3) 长度限制：启用开关 + 三项上限，每个选项的说明紧跟在该选项下方
   4) 气泡：拆成多条气泡发送
   5) 示例效果预览
   两个设置区块共用右上角同一个保存按钮，保存后下一次请求立即生效。 ===== */
(() => {

  const SAMPLE = '刚下课，外面一直下着雨，我抱着书站在教学楼门口躲雨发呆，忽然想起你早上出门的时候好像没有带伞，不知道你现在那边是不是也在下雨，有没有被淋到。';

  async function renderReplyLen(params) {
    const roleId = params.roleId;
    const role = await VP.store.getRole(roleId);
    if (!role) { VP.toast('角色不存在', true); return VP.h('view', 'div'); }

    const cfg = await VP.replyCfg.loadConfig(roleId);
    const modeList = VP.replyCfg.REPLY_MODES || [];
    const view = VP.h('view');

    /* 回复方式：行式单选（整行可点），说明文字紧跟该选项下方 */
    const modeHtml = modeList.map(m => `
      <div class="vitem">
        <button type="button" class="vrow rl-opt ${cfg.replyMode === m.key ? 'is-on' : ''}" data-mode="${m.key}">
          <span class="vr-k">${VP.esc(m.label)}</span>
          <span class="rl-radio" aria-hidden="true"></span>
        </button>
        <p class="vsub">${VP.esc(m.desc)}</p>
      </div>`).join('');

    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">回复设置</div><button class="act" id="rlSave">保存</button></div>
      <div class="body">
        <div class="op-results"><div class="op-result" data-feedback-for="replyLen" hidden></div></div>

        <div class="vgroup-hd">角色</div>
        <div class="vcard">
          <div class="vrow"><div class="vr-k">角色</div><div class="vr-v">${VP.esc(VP.store.displayName(role))}</div></div>
          <div class="vrow"><div class="vr-k">语言</div><div class="vr-v">${VP.esc(VP.store.languageOf(role))}</div></div>
          <div class="vrow ld-row" id="ldRow">
            <div class="vr-k">翻译形式</div>
            <div class="vr-v vrow-ctl ld-opts" id="ldOpts">${VP.langDisplay.OPTIONS
              .map(o => `<button type="button" class="ld-opt${VP.langDisplay.of(role) === o.key ? ' is-on' : ''}" data-ld="${o.key}" aria-pressed="false">${VP.esc(o.label)}</button>`).join('')}</div>
          </div>
        </div>

        <div class="vgroup-hd">回复方式</div>
        <div class="vcard" id="rlMode">
          ${modeHtml}
          <div class="vitem" id="rlDelayRow">
            <div class="vrow">
              <div class="vr-k">合并等待时间</div>
              <label class="num-field" for="rlDelay"><input id="rlDelay" inputmode="decimal" maxlength="4" value="${cfg.replyCoalesceDelay}" aria-label="合并等待时间"><span class="num-unit">秒</span></label>
            </div>
            <p class="vsub">连发多条时，等待这段时间后一起回复；设为 0 表示每条立即回复。范围 0~10，支持一位小数。</p>
          </div>
        </div>

        <div class="vgroup-hd">长度限制</div>
        <div class="vcard">
          <div class="vitem">
            <div class="vrow"><div class="vr-k">启用长度限制</div>
              <button class="switch ${cfg.enabled ? 'on' : ''}" id="rlOn" aria-label="启用长度限制"></button>
            </div>
            <p class="vsub">关闭后 TA 恢复原始长回复，不做任何截断；三项上限全部填 0 也等同于关闭全部约束。</p>
          </div>
          <div class="vitem">
            <div class="vrow"><div class="vr-k">单条回复最多字数</div>
              <label class="num-field" for="rlChars"><input id="rlChars" inputmode="numeric" maxlength="3" value="${cfg.maxChars}" aria-label="单条回复最多字数"><span class="num-unit">字</span></label>
            </div>
            <p class="vsub">范围 1~500 字，0 = 不限制。</p>
          </div>
          <div class="vitem">
            <div class="vrow"><div class="vr-k">最多句数</div>
              <label class="num-field" for="rlSents"><input id="rlSents" inputmode="numeric" maxlength="2" value="${cfg.maxSentences}" aria-label="最多句数"><span class="num-unit">句</span></label>
            </div>
            <p class="vsub">范围 1~10 句，0 = 不限制。</p>
          </div>
          <div class="vitem">
            <div class="vrow"><div class="vr-k">每句最多字数</div>
              <label class="num-field" for="rlPer"><input id="rlPer" inputmode="numeric" maxlength="3" value="${cfg.maxCharsPerSentence}" aria-label="每句最多字数"><span class="num-unit">字</span></label>
            </div>
            <p class="vsub">范围 1~100 字，0 = 不限制。</p>
          </div>
        </div>

        <div class="vgroup-hd">气泡</div>
        <div class="vcard">
          <div class="vitem">
            <div class="vrow"><div class="vr-k">拆成多条气泡发送</div>
              <button class="switch ${cfg.splitBubble ? 'on' : ''}" id="rlSplit" aria-label="拆成多条气泡发送"></button>
            </div>
            <p class="vsub">开启后多句回复会拆成多条独立消息气泡，依次间隔约 0.3~0.8 秒发出，更像真人打字。</p>
          </div>
        </div>

        <div class="vgroup-hd">示例效果预览</div>
        <div class="vcard">
          <div class="rl-preview" id="rlPreview"></div>
          <p class="vsub">以上限规则对一段示例长文截断后的效果（实际回复由 TA 生成，这里只演示边界）。</p>
        </div>

        <div class="note">配置只对「${VP.esc(VP.store.displayName(role))}」这一个角色生效，保存在独立的 aiReplyConfig 表里，不改写角色人设；两项设置都是保存后立即生效，无需重进页面。绑定邀请等结构化输出不受此限制影响。</div>
      </div>`;

    const $ = (id) => view.querySelector(id);
    const splitSwitch = $('#rlSplit');
    const inputs = [$('#rlChars'), $('#rlSents'), $('#rlPer')];
    const modeWrap = $('#rlMode');
    const delayRow = $('#rlDelayRow');
    const delayInput = $('#rlDelay');
    let curMode = VP.replyCfg.normalizeMode(cfg.replyMode);

    /* 删除角色时，本页未保存的表单内容直接作废（配置记录由 deleteRole 一并清除） */
    VP.roleState.register(roleId, () => {
      view.querySelectorAll('input, textarea').forEach(el => { el.value = ''; });
      view.querySelectorAll('.switch').forEach(el => el.classList.remove('on'));
    });

    const readForm = () => ({
      aiRoleId: roleId,
      replyMode: curMode,
      replyCoalesceDelay: delayInput.value.trim(),
      enabled: $('#rlOn').classList.contains('on'),
      maxChars: $('#rlChars').value.trim(),
      maxSentences: $('#rlSents').value.trim(),
      maxCharsPerSentence: $('#rlPer').value.trim(),
      splitBubble: splitSwitch.classList.contains('on')
    });

    /* 数字宽度随内容自适应：只维护无量纲的位数变量，实际宽度由 CSS 的 1ch 计算 */
    const syncWidth = (inp) => {
      const len = String(inp.value || '').length;
      inp.style.setProperty('--rl-digits', String(Math.max(1, len) + 0.5));
    };
    /* 输入框仅允许纯数字 */
    inputs.forEach(inp => {
      syncWidth(inp);
      inp.addEventListener('input', () => {
        inp.value = VP.replyCfg.normalizeInput(inp.value);
        syncWidth(inp);
        refreshPreview();
      });
    });

    /* 合并等待时间：数字 + 一位小数，超出 0~10 时在失焦/保存时收敛（校验由 toDelay 统一做） */
    syncWidth(delayInput);
    delayInput.addEventListener('input', () => {
      delayInput.value = VP.replyCfg.normalizeDelayInput(delayInput.value);
      syncWidth(delayInput);
    });
    delayInput.addEventListener('blur', () => {
      delayInput.value = String(VP.replyCfg.toDelay(delayInput.value));
      syncWidth(delayInput);
    });

    /* 回复模式：单选（点整行切换），选中项标签高亮 + 右侧圆点；
       即时回复时等待时间不生效，整行置灰禁用但保留已填的值，切回合并回复即恢复。 */
    function paintMode() {
      modeWrap.querySelectorAll('[data-mode]').forEach(el => {
        el.classList.toggle('is-on', el.dataset.mode === curMode);
      });
      const off = curMode !== 'merge';
      delayRow.classList.toggle('is-off', off);
      delayInput.disabled = off;
    }
    modeWrap.querySelectorAll('[data-mode]').forEach(el => {
      el.onclick = () => { curMode = el.dataset.mode; paintMode(); refreshPreview(); };
    });

    $('#rlOn').onclick = (e) => { e.target.classList.toggle('on'); refreshPreview(); };
    splitSwitch.onclick = (e) => { e.target.classList.toggle('on'); refreshPreview(); };

    function refreshPreview() {
      const box = $('#rlPreview');
      if (!box) return;
      const c = readForm();
      const enabled = c.enabled;
      if (!enabled) {
        box.innerHTML = `<div class="rl-bubble">${VP.esc(VP.replyCfg.cleanText(SAMPLE)) || '（关闭限制时不截断）'}</div>
          <div class="rl-meta">限制已关闭 · 原文 ${SAMPLE.length} 字完整输出</div>`;
        return;
      }
      const r = VP.replyCfg.enforceLimits(SAMPLE, c);
      const parts = VP.replyCfg.splitBubbles(r.text, c);
      box.innerHTML = parts.map(p => `<div class="rl-bubble">${VP.esc(p)}</div>`).join('')
        + `<div class="rl-meta">${SAMPLE.length} 字 → ${r.keptLen} 字 · ${r.sents.length} 句 · ${parts.length} 条气泡${r.ratio > 0 ? ` · 截掉了 ${Math.round(r.ratio * 100)}%` : ''}</div>`;
    }

    async function doSave() {
      const c = readForm();
      const errs = VP.replyCfg.validate(c);
      if (errs.length) {
        VP.feedback('replyLen', '保存', '被拦截 · ' + errs[0], 'err');
        return;
      }
      /* 等待时间按边界收敛后再回填输入框，避免「保存了但显示的还是旧值」 */
      delayInput.value = String(VP.replyCfg.toDelay(c.replyCoalesceDelay));
      syncWidth(delayInput);
      VP.feedback('replyLen', '保存', '正在保存…', 'busy');
      try {
        const row = await VP.replyCfg.saveConfig(c);
        const modeText = row.replyMode === 'merge'
          ? `合并回复 · 等待 ${row.replyCoalesceDelay} 秒`
          : '即时回复';
        const lengthText = row.enabled
          ? ('已启用：≤' + (row.maxChars || '不限') + ' 字 / ' + (row.maxSentences || '不限') + ' 句 / 每句 ≤' + (row.maxCharsPerSentence || '不限') + ' 字' + (row.splitBubble ? '，多句拆多条气泡' : ''))
          : '已关闭长度限制，TA 将恢复原始长回复';
        VP.feedback('replyLen', '保存', '成功 · ' + modeText + '；' + lengthText + '；下一次对话立即生效');
      } catch (e) {
        VP.feedback('replyLen', '保存', '失败 · ' + String((e && e.message) || e), 'err');
      }
    }
    $('[data-back]').onclick = () => VP.back();
    $('#rlSave').onclick = doSave;

    /* 翻译形式：语言行下方三选项单选，点选即刻落库并广播（不等本页「保存」按钮）。
       语言为中文时整行置灰不可点；与编辑页共用 VP.langDisplay，两个入口互相即时同步。 */
    const ldRow = $('#ldRow');
    const ldOpts = $('#ldOpts');
    const ldOff = VP.langDisplay.isChinese(role);
    let curLangDisplay = VP.langDisplay.of(role);
    function paintLangDisplay() {
      ldRow.classList.toggle('is-off', ldOff);
      ldOpts.querySelectorAll('[data-ld]').forEach(btn => {
        const on = btn.dataset.ld === curLangDisplay;
        btn.classList.toggle('is-on', on);
        btn.disabled = ldOff;
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    ldOpts.querySelectorAll('[data-ld]').forEach(btn => {
      btn.onclick = async () => {
        if (ldOff || btn.dataset.ld === curLangDisplay) return;
        curLangDisplay = VP.langDisplay.normalize(btn.dataset.ld);
        paintLangDisplay();
        try { await VP.langDisplay.set(roleId, curLangDisplay); }
        catch (e) { VP.toast('翻译形式保存失败：' + String((e && e.message) || e), true); }
      };
    });
    paintLangDisplay();

    paintMode();
    refreshPreview();
    return view;
  }
  VP.registerView('replyLen', renderReplyLen);
})();
