# -*- coding: utf-8 -*-
import io, sys

base = r'E:/xiaoshouji/design/'
src = io.open(base + 'offline-ui-v4.html', 'r', encoding='utf-8').read()
css = io.open(base + '_v5_style.css', 'r', encoding='utf-8').read()

def rep(s, old, new, count=1):
    n = s.count(old)
    if n != count:
        raise SystemExit('NOT FOUND (%d): %r' % (n, old[:80]))
    return s.replace(old, new)

# 1) html attrs
s = rep(src, '<html lang="zh-CN">', '<html lang="zh-CN" data-theme="light" data-beautify="default">')
s = rep(s, '<title>线下邂逅 · 文游舞台 UI 方案</title>', '<title>线下邂逅 · 文游舞台 UI · 全局视觉统一 v5</title>')

# 2) replace style block
a = s.index('<style>') + len('<style>')
b = s.index('</style>')
s = s[:a] + css + '\n' + s[b:]

# 3) header
h0 = s.index('  <header class="phead">')
h1 = s.index('</header>') + len('</header>')
new_header = '''  <header class="phead">
    <div class="eyebrow">绵绵机 · 线下文游舞台 · 全局主题统一版</div>
    <h1>文游的结构，接进绵绵机的全局视觉体系</h1>
    <p class="lede">线下演出保留<b>文游（文字冒险）</b>的交互结构：全屏场景、角色立绘、底部对白、分支选项与自由行动。界面层不再另起一套配色，<b>全部读绵绵机全局 token</b>——页底 <code>--screen</code>、卡片 <code>--card</code>、正文 <code>--ink</code>、线条 <code>--ui-border</code>、主按钮走全局主按钮样式、强调与链接 <code>--ui-primary</code>。下方切预设或夜间模式，整套舞台 UI 与线上页面<b>同步联动</b>。约束不变：<b>哪怕用户只有一张参考图也能直接开场</b>。</p>
    <div class="chips">
      <span class="hot">读全局 token · 五套预设联动</span>
      <span>--screen / --card / --ink</span>
      <span>主按钮 = 全局主按钮样式</span>
      <span>--ui-primary</span>
      <span>单参考图即可开场</span>
      <span>内置默认场景</span>
      <span>线上零配置</span>
      <span>向导可跳过</span>
    </div>
    <div class="themesw" id="themesw">
      <span class="tlab">全局主题联动</span>
      <button type="button" data-preset="default" class="on">暖墨白心</button>
      <button type="button" data-preset="editorial">编辑杂志</button>
      <button type="button" data-preset="pixel">复古掌机</button>
      <button type="button" data-preset="brutal">撞色贴纸</button>
      <button type="button" data-preset="night">暗夜黑</button>
      <button type="button" class="dtog" id="darkTog">夜间模式：关</button>
    </div>
  </header>'''
s = s[:h0] + new_header + s[h1:]

# 4) captions
caps = [
("<p>全屏场景 + 居中立绘。<b>对白改用与全局一致的透明白卡</b>（12px 圆角、系统字体、#191919 正文），说话人用微信链接蓝 #576B95；右下绿色 ▼「轻触」；顶部地点 / 好感 / ⚙ 为白色胶囊；底栏四枚等宽按钮，主操作「说句话」用全局主色 #07C160。</p>",
 "<p>全屏场景 + 居中立绘。<b>对白卡读全局 <code>--card</code> + <code>--ui-border</code></b>（<code>--r-card</code> 圆角、<code>--font-ui</code> 字体、<code>--ink</code> 正文），说话人用 <code>--ui-primary</code>；右下 ▼「轻触」同色。顶部地点 / 好感 / ⚙ 为 <code>--card</code> 胶囊；底栏四枚等宽按钮，主操作「说句话」走全局主按钮样式（默认预设＝彩边白心胶囊，其余预设随主题换形）。</p>"),
("<p>AI 在叙事停顿处给出 <b>3 条选项</b>，样式与全局列表 / 弹窗同一套白底灰描边 + 8px 圆角，序号用浅绿底绿字；下方保留虚线「自由行动」入口，文字用链接蓝 #576B95。不再有金色描边与衬线体。</p>",
 "<p>AI 在叙事停顿处给出 <b>3 条选项</b>，读 <code>--card</code> + <code>--ui-border</code> + <code>--r-ctl</code> 圆角，序号用 <code>--ui-primary</code> 浅底同色字；下方虚线「自由行动」入口同样读 <code>--ui-primary</code>。没有另起的金色描边或独立字体。</p>"),
("<p>底部浅灰抽屉（顶部 14px 圆角 + 拖动条）：白底多行输入、白底蓝字快捷建议 chip，右下「行动」为 #07C160 全局主按钮——结构与文游一致，控件语言与全局一致。</p>",
 "<p>底部 <code>--screen</code> 抽屉（<code>--r-card</code> 顶部圆角 + 拖动条）：<code>--card</code> 多行输入、<code>--ui-primary</code> 字色的快捷建议 chip，右下「行动」走全局主按钮样式——结构是文游，控件语言读全局。</p>"),
("<p>舞台压暗 → 浅灰底（#F7F7F7）抽屉。<b>2×2 白卡</b> + 浅色立绘预览底；正在穿的卡片绿色描边 + 绿色 ✓；未单独更换的卡片标灰<b>「沿用参考图」</b>，只有一张图时四套也都能点。</p>",
 "<p>舞台压暗 → <code>--screen</code> 底抽屉。<b>2×2 <code>--card</code> 卡片</b> + 浅色立绘预览底；选中卡用全局选中态（<code>--ui-selected-bg</code> + <code>--ui-selected-border</code> + 圆点 ✓）；未单独更换的卡用 <code>--ink-2</code> 标<b>「沿用参考图」</b>，只有一张图时四套也都能点。</p>"),
("<p>浅灰抽屉里三张场景卡（<b>两内置 + 自定义</b>），选中绿色描边 + ✓；「上传图片」与「AI 生成」为白底 1px 灰线控件，「生成」为浅绿次级按钮；底部主按钮绿色，与全局按钮体系一致。</p>",
 "<p>抽屉里三张场景卡（<b>两内置 + 自定义</b>），选中态用全局 <code>--ui-selected-*</code> + ✓；「上传图片」与「AI 生成」为 <code>--card</code> 次级控件，底部主按钮走全局主按钮样式——五套预设下自动换形。</p>"),
("<p>四个来源：<b>沿用当前图（默认选中）/ 上传 / 预设 / AI 生成</b>。白色单选卡 + 绿色单选点；预设缩略图浅色底；写回角色同一份 <code>refImage</code>，线上与线下生图共用。</p>",
 "<p>四个来源：<b>沿用当前图（默认选中）/ 上传 / 预设 / AI 生成</b>。<code>--card</code> 单选卡 + 全局选中边框 / 单选点；预设缩略图 <code>--screen</code> 底；写回角色同一份 <code>refImage</code>，线上与线下生图共用。</p>"),
("<p>整页复用<b>全局设置页规范</b>：页底 #EDEDED、白色圆角分组卡、50px 行高、灰色分组标题、#07C160 开关、蓝色跳转。内容仍是文游专属：立绘显隐、状态气泡、对话样式（白卡 / 透明）、字号、文字速度、重播本章、回到开场准备、素材。</p>",
 "<p>整页复用<b>全局设置页规范</b>：<code>--screen</code> 页底、<code>--card</code> 圆角分组卡、50px 行高、<code>--ink-2</code> 分组标题、绿色开关、<code>--ui-primary</code> 跳转。内容仍是文游专属：立绘显隐、状态气泡、对话样式（白卡 / 透明）、字号、文字速度、重播本章、回到开场准备、素材。</p>"),
("<p>浅灰页底 + 白色参考卡 + 四个浅色预览槽位，顶部进度条为绿色。文案承诺不变：<b>只有一张参考图也能过</b>；右上「跳过」点了用默认配置进入下一步。</p>",
 "<p><code>--screen</code> 页底 + <code>--card</code> 参考卡 + 四个浅色预览槽位，进度条读 <code>--ui-primary</code>。文案承诺不变：<b>只有一张参考图也能过</b>；右上「跳过」点了用默认配置进入下一步。</p>"),
("<p>白卡场景格（旧书店默认 / 雨夜便利店 / 自定义＋）与上传、AI 生成一行；底部「上一步」白底描边 + 「下一步」绿色主按钮，与全局按钮体系完全一致。</p>",
 "<p><code>--card</code> 场景格（旧书店默认 / 雨夜便利店 / 自定义＋）与上传、AI 生成一行；底部「上一步」次级按钮 + 「下一步」全局主按钮，五套预设下形态自动跟随。</p>"),
("<p>用<b>真实舞台组件缩小预演</b>（场景 + 立绘 + 透明白卡对白），下方白色摘要卡列出「服装 常服·沿用参考图 / 场景 旧书店·内置默认」。点「完成 · 开演」→ <code>setupDone = true</code> → 进入舞台。</p>",
 "<p>用<b>真实舞台组件缩小预演</b>（场景 + 立绘 + <code>--card</code> 对白），下方 <code>--card</code> 摘要卡列出「服装 常服·沿用参考图 / 场景 旧书店·内置默认」。点「完成 · 开演」→ <code>setupDone = true</code> → 进入舞台。</p>"),
("<li><span class=\"dot\">4</span><span><b>一份配置驱动两个入口。</b>线上邀约卡触发后读 <code>setupDone</code>：未设置才弹向导（可跳过），已设置直接进舞台；舞台里的 ⚙ / 换装 / 换景 / 换参考图都写回同一份配置并即时重绘。</span></li>",
 "<li><span class=\"dot\">4</span><span><b>一份配置驱动两个入口。</b>线上邀约卡触发后读 <code>setupDone</code>：未设置才弹向导（可跳过），已设置直接进舞台；舞台里的 ⚙ / 换装 / 换景 / 换参考图都写回同一份配置并即时重绘；界面颜色统一读全局主题变量，切预设 / 夜间自动联动。</span></li>"),
]
for old, new in caps:
    s = rep(s, old, new)

# 5) theme switcher script
script = '''
<script>
(function(){
  var root = document.documentElement;
  var cur = 'default', dark = false;
  function apply(){
    root.setAttribute('data-beautify', cur);
    root.setAttribute('data-theme', (cur === 'night' || dark) ? 'dark' : 'light');
    document.querySelectorAll('#themesw [data-preset]').forEach(function(b){
      b.classList.toggle('on', b.getAttribute('data-preset') === cur);
    });
    var isDark = root.getAttribute('data-theme') === 'dark';
    var dt = document.getElementById('darkTog');
    dt.textContent = '夜间模式：' + (isDark ? '开' : '关');
    dt.classList.toggle('on', isDark);
  }
  document.getElementById('themesw').addEventListener('click', function(e){
    var b = e.target.closest('[data-preset]');
    if (b){ cur = b.getAttribute('data-preset'); if (cur === 'night') dark = false; apply(); return; }
    if (e.target.closest('#darkTog')){
      if (cur === 'night'){ cur = 'default'; dark = false; }
      else { dark = !dark; }
      apply();
    }
  });
  apply();
})();
</script>
'''
s = rep(s, '</body>', script + '</body>')

out = base + 'offline-ui-v5.html'
io.open(out, 'w', encoding='utf-8').write(s)
print('OK', len(s))
