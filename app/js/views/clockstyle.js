/* ===== views/clockstyle.js · 桌面时钟小组件设置 =====
   数据唯一真相 settings.clockConfig（store.js · normalizeClock）：
   每次改动即刻落库，并调用 VP.clock.renderClockView 重绘预览，
   预览与桌面时钟走同一套渲染（js/clock.js），不会出现「设置里好看、桌面不生效」。
   本页只管配置，不碰拖拽 / 网格排序 / 定时刷新。 */
VP.registerView('clockStyle', async () => {
  const SIZE_NAMES = VP.clock.SIZE_NAMES;
  const FONT_NAMES = VP.clock.FONT_NAMES;
  const ALIGN_NAMES = VP.clock.ALIGN_NAMES;
  const LIMITS = (VP.store.CLOCK_LIMITS) || { timeGap: [0, 40, 1], borderRadius: [0, 28, 1] };

  let cfg = await VP.clock.getClockConfig();

  const view = VP.h('view');
  view.innerHTML = `
    <div class="nav"><button class="back" data-back>←</button><div class="title">时钟组件</div></div>
    <div class="body">
      <div class="clk-preview" id="clkPreview"></div>

      <div class="bm-sec">小组件基础设置<span class="bm-hint">作用于桌面时钟</span></div>
      <div class="bm-group">
        <div class="bm-row">
          <div class="t">桌面组件总开关</div>
          <button class="switch" id="clkEnable" aria-label="桌面时钟开关"></button>
        </div>
        <div class="bm-row">
          <div class="t">显示秒数</div>
          <button class="switch" id="clkSecond" aria-label="显示秒数"></button>
        </div>
        <div class="bm-field" style="display:block">
          <div class="t" style="margin-bottom:10px">组件形态</div>
          <div class="clk-chips" id="clkSizes">
            ${VP.clock.SIZES.map((k) => `<button type="button" class="clk-chip" data-size="${k}">${SIZE_NAMES[k] || k}</button>`).join('')}
          </div>
        </div>
      </div>

      <div class="bm-sec">时钟独立美化<span class="bm-hint">仅作用于时钟</span></div>
      <div class="bm-group">
        <div class="bm-field"><div class="t">字体</div>
          <select class="inp" id="clkFont">
            ${VP.clock.FONTS.map((k) => `<option value="${k}">${FONT_NAMES[k] || k}</option>`).join('')}
          </select>
        </div>
        <div class="bm-field"><div class="t">字重</div>
          <select class="inp" id="clkWeight">
            <option value="normal">normal</option>
            <option value="bold">bold</option>
          </select>
        </div>
        <div class="bm-field"><div class="t">对齐方式</div>
          <select class="inp" id="clkAlign">
            ${VP.clock.ALIGNS.map((k) => `<option value="${k}">${ALIGN_NAMES[k] || k}</option>`).join('')}
          </select>
        </div>
        <div class="bm-slide">
          <div class="lab"><span>行间距</span><b id="clkGapVal">${cfg.timeGap}px</b></div>
          <input type="range" class="bm-range" id="clkGap" min="${LIMITS.timeGap[0]}" max="${LIMITS.timeGap[1]}" step="1" value="${cfg.timeGap}">
          <div class="bm-tip">控制时间与日期两行之间的距离</div>
        </div>
        <div class="bm-row">
          <div class="t">独立背景色</div>
          <button class="switch" id="clkBgSw" aria-label="独立背景色"></button>
        </div>
        <div class="bm-field sp-hide" id="clkBgWrap"><div class="t">背景颜色</div>
          <div class="bm-colorbar"><input type="color" id="clkBgColor" value="${cfg.bgColor || '#ffffff'}"><span id="clkBgVal">${cfg.bgColor || '#ffffff'}</span></div>
        </div>
        <div class="bm-row">
          <div class="t">独立文字色</div>
          <button class="switch" id="clkInkSw" aria-label="独立文字色"></button>
        </div>
        <div class="bm-field sp-hide" id="clkInkWrap"><div class="t">文字颜色</div>
          <div class="bm-colorbar"><input type="color" id="clkInkColor" value="${cfg.textColor || '#1a2530'}"><span id="clkInkVal">${cfg.textColor || '#1a2530'}</span></div>
        </div>
        <div class="bm-slide">
          <div class="lab"><span>圆角</span><b id="clkRadiusVal">${cfg.borderRadius}px</b></div>
          <input type="range" class="bm-range" id="clkRadius" min="${LIMITS.borderRadius[0]}" max="${LIMITS.borderRadius[1]}" step="1" value="${cfg.borderRadius}">
        </div>
        <div class="bm-row">
          <div class="t">卡片阴影</div>
          <button class="switch" id="clkShadow" aria-label="卡片阴影"></button>
        </div>
      </div>

      <div class="bm-sec">操作</div>
      <div class="bm-group">
        <button class="clk-reset" id="clkReset">恢复时钟默认设置</button>
      </div>
      <div class="note" style="margin-bottom:18px">配色默认跟随全局美化（主题切换自动同步）。开启独立背景 / 独立文字色后，只覆盖时钟，不受主题影响。</div>
    </div>`;

  const $ = (sel) => view.querySelector(sel);
  const preview = $('#clkPreview');

  /* 预览节点：与桌面用同一个构造函数，保证样式完全一致 */
  preview.appendChild(VP.clock.renderDesktopClockWidget(cfg));

  function syncUI() {
    $('#clkEnable').classList.toggle('on', cfg.widgetEnable !== false);
    $('#clkSecond').classList.toggle('on', !!cfg.showSecond);
    [...view.querySelectorAll('#clkSizes .clk-chip')].forEach((b) => {
      b.classList.toggle('on', b.dataset.size === cfg.widgetSize);
    });
    $('#clkFont').value = cfg.fontFamily;
    $('#clkWeight').value = cfg.fontWeight;
    $('#clkAlign').value = cfg.textAlign;
    $('#clkGap').value = cfg.timeGap;
    $('#clkGapVal').textContent = cfg.timeGap + 'px';
    $('#clkRadius').value = cfg.borderRadius;
    $('#clkRadiusVal').textContent = cfg.borderRadius + 'px';
    $('#clkBgSw').classList.toggle('on', !!cfg.customBg);
    $('#clkBgWrap').classList.toggle('sp-hide', !cfg.customBg);
    $('#clkBgColor').value = cfg.bgColor || '#ffffff';
    $('#clkBgVal').textContent = cfg.bgColor || '#ffffff';
    $('#clkInkSw').classList.toggle('on', !!cfg.textColor);
    $('#clkInkWrap').classList.toggle('sp-hide', !cfg.textColor);
    $('#clkInkColor').value = cfg.textColor || '#1a2530';
    $('#clkInkVal').textContent = cfg.textColor || '#1a2530';
    $('#clkShadow').classList.toggle('on', !!cfg.shadowEnable);
  }

  /* 唯一写入口：落库 → 用归一后的值回填控件 → 实时重绘预览 */
  async function commit(patch) {
    cfg = await VP.store.saveClock(patch);
    VP.clock.renderClockView(cfg, preview);
    syncUI();
  }

  view.querySelector('[data-back]').onclick = () => VP.back();

  $('#clkEnable').onclick = (e) => {
    const on = e.currentTarget.classList.toggle('on');
    commit({ widgetEnable: on });
  };
  $('#clkSecond').onclick = (e) => {
    const on = e.currentTarget.classList.toggle('on');
    commit({ showSecond: on });
  };
  [...view.querySelectorAll('#clkSizes .clk-chip')].forEach((b) => {
    b.onclick = () => commit({ widgetSize: b.dataset.size });
  });
  $('#clkFont').onchange = (e) => commit({ fontFamily: e.target.value });
  $('#clkWeight').onchange = (e) => commit({ fontWeight: e.target.value });
  $('#clkAlign').onchange = (e) => commit({ textAlign: e.target.value });
  /* 滑块拖动时只更新预览与数字，松手才落库，避免每像素写一次库 */
  $('#clkGap').oninput = (e) => {
    $('#clkGapVal').textContent = e.target.value + 'px';
    const draft = { ...cfg, timeGap: Number(e.target.value) };
    VP.clock.renderClockView(draft, preview);
  };
  $('#clkGap').onchange = (e) => commit({ timeGap: Number(e.target.value) });
  $('#clkRadius').oninput = (e) => {
    $('#clkRadiusVal').textContent = e.target.value + 'px';
    const draft = { ...cfg, borderRadius: Number(e.target.value) };
    VP.clock.renderClockView(draft, preview);
  };
  $('#clkRadius').onchange = (e) => commit({ borderRadius: Number(e.target.value) });
  $('#clkBgSw').onclick = (e) => {
    const on = e.currentTarget.classList.toggle('on');
    /* 开启时没有色值就落默认白，关闭时清空色值（回到跟随主题） */
    commit({ customBg: on, bgColor: on ? (cfg.bgColor || '#ffffff') : '' });
  };
  $('#clkBgColor').oninput = (e) => {
    $('#clkBgVal').textContent = e.target.value;
    VP.clock.renderClockView({ ...cfg, customBg: true, bgColor: e.target.value }, preview);
  };
  $('#clkBgColor').onchange = (e) => commit({ customBg: true, bgColor: e.target.value });
  $('#clkInkSw').onclick = (e) => {
    const on = e.currentTarget.classList.toggle('on');
    commit({ textColor: on ? (cfg.textColor || '#1a2530') : '' });
  };
  $('#clkInkColor').oninput = (e) => {
    $('#clkInkVal').textContent = e.target.value;
    VP.clock.renderClockView({ ...cfg, textColor: e.target.value }, preview);
  };
  $('#clkInkColor').onchange = (e) => commit({ textColor: e.target.value });
  $('#clkShadow').onclick = (e) => {
    const on = e.currentTarget.classList.toggle('on');
    commit({ shadowEnable: on });
  };

  $('#clkReset').onclick = () => {
    VP.confirmDanger('恢复时钟默认设置', '所有时钟参数将重置为默认值，配色切回跟随全局美化。桌面图标顺序不受影响。', async () => {
      cfg = await VP.store.saveClock({ ...(VP.store.CLOCK_DEFAULT || {}) });
      VP.clock.renderClockView(cfg, preview);
      syncUI();
      VP.toast('时钟已恢复默认');
    });
  };

  syncUI();
  return view;
});
