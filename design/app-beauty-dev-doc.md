# 应用级美化（单应用美化）开发文档

> 版本：v0.1 草案（仅设计，不含代码改动）
> 目标读者：前端 / 设计
> 范围：在现有「全局主题 + 全局自定义 CSS」之上，增加「每个应用自己的默认美化 + 用户自定义美化」

---

## 1. 背景与要解决的问题

现状（已核对代码）：

- 全局主题：`<html data-beautify="default|editorial|pixel|brutal|night">` + `<html data-theme="dark">`，由 [beauty.js](../app/js/beauty.js) 的 `applyPreset` / `VP.applyTheme` 落到 DOM，配色全部读 CSS 变量。
- 全局自定义 CSS：`cssSkins` 表 + [flow.js](../app/js/flow.js) 的 `prefixCss` / `applySkinCss` / `bootSkin`，注入单一 `<style id="vp-user-skin">`，作用域固定 `.vp-scope`。
- 每个视图挂载时都会写入 `el.dataset.view = id`（[app.js](../app/js/app.js)），这是应用级作用域现成的锚点。
- 强风格主题（pixel / brutal 等）在 [app.css](../app/css/app.css) 大量使用 `.home` 与内页专用类 + `!important`。

缺口：主题只能「全机一套」。用户无法做到「聊天用微信风、论坛用杂志风、恋恋保持粉调」，也无法只给某个应用单独加 CSS。

本功能要补的就是这一层：**应用级美化（App Beauty）**，并且明确分成两件事：

1. **应用默认美化**：应用自带的一套独立视觉（不依赖全局主题），例如「对话通讯 · 微信风」「论坛 · 杂志风」；
2. **应用自定义美化**：用户在该应用上改颜色 / 圆角 / 字体 / 写一段只作用于该应用的 CSS。

---

## 2. 设计目标与非目标

### 2.1 目标

- 一个应用可以在三种基底中选一种：`跟随全局主题` / `应用默认风格` / `自定义`。
- 应用级设置只影响该应用，不影响桌面、其它应用、全局弹窗与提示。
- 应用级自定义 CSS 有独立作用域与失败回退，不与全局自定义 CSS 互相覆盖。
- 不改变现有用户的默认体验：未配置 = 完全跟随全局主题。
- 复用现有能力：CSS 变量体系、`prefixCss` / `validateCss`、皮肤编辑器的校验与预览流程、`data-view` 作用域。

### 2.2 非目标（本期不做）

- 不做应用内「按页面 / 按组件」级别的更细粒度美化（如只改聊天气泡）。
- 不做应用商店式的皮肤市场、在线下载皮肤。
- 不做桌面图标本身的外观编辑（图标底色 / 形状 / 大小）；桌面属于「桌面应用」，另行讨论。
- 不改动开屏动画、全局主题预设本身。

---

## 3. 核心概念

| 术语 | 含义 | 示例 |
| --- | --- | --- |
| 应用（App） | 一个独立视图 / 视图组 | `chat`、`forum`、`love`、`offline` |
| 全局主题 | 现有的五套预设 + 夜间开关 | `pixel`、`night` |
| 应用默认风格（App Skin） | 应用内置的一套独立视觉，代码常量，不入库 | `chat.wechat`、`chat.minimal`、`forum.magazine` |
| 应用自定义 | 用户在该应用上改 token / CSS | 气泡改成蓝紫、圆角 4px |
| 基底（base） | 该应用以什么为底 | `theme` / `app` |
| 覆盖（override） | 在基底之上叠的用户改动 | tokens + css |

关键判断：**「默认美化」不是第六套全局主题，而是每个应用各自的一套内置皮肤。** 它必须能在全局主题为 `pixel` 时依然呈现微信风，因此不能复用 `data-beautify`，要有独立属性 `data-appskin`。

---

## 4. 分层模型与优先级

```
L0  基础 Token         :root 变量（颜色 / 圆角 / 字体）
L1  全局主题           :root[data-beautify="x"] 相关规则（含夜间）
L2  应用默认风格       [data-view="chat"][data-appskin="wechat"] 变量集 + 少量结构规则
L3  应用 Token 覆盖    视图根节点行内 CSS 变量（用户改色）
L4  应用自定义 CSS     <style id="vp-app-skin-chat">（用户写 CSS）
```

生效优先级：**L4 > L3 > L2 > L1 > L0**。

实现要点（重要，决定这套方案成本高低）：

- 本项目绝大多数内页组件已经读 CSS 变量（`--card` / `--line` / `--ink` / `--bubble-me` / `--nav-bg` …）。
  因此 **L2 的 90% 可以只用「作用域内的一组变量覆盖」实现**，不必为每个组件重写结构。
- L3 用 `viewEl.style.setProperty('--token', value)`，天然只作用于该视图子树，无需生成 CSS 文本。
- L4 用现有 `prefixCss(css, '[data-view="chat"]')` 改写选择器，注入独立的 `<style>`，放在全局皮肤 `<style>` 之后（同优先级时靠源码顺序取胜）。
- 与强主题 `!important` 的对抗：应用皮肤规则统一写成
  `:root[data-beautify] [data-view="chat"][data-appskin="wechat"] …`，
  比主题的 `:root[data-beautify="pixel"] .xxx` 多一个属性选择器，同 `!important` 时特异性更高，可稳定覆盖；**禁止**在应用皮肤里写全局选择器。

### 4.1 夜间模式

- `base = theme`：完全继承全局，包括夜间。行为与现在一致。
- `base = app`：皮肤自带 `light / night` 两套 palette，由 CSS 自动切换：
  `:root[data-theme="dark"] [data-view="chat"][data-appskin="wechat"] { … }`
  皮肤未提供夜间 palette 时，详情页显示提示「该风格暂无夜间配色，夜间将沿用浅色」，不强行反色。
- 用户 token 覆盖默认只存一套；详情页提供「夜间跟随同一套配色」开关（默认开）。

---

## 5. 数据模型

### 5.1 存储位置

新增独立表 `appBeauty`（keyPath `id` = appId），**不塞进 `appSettings.beautyConfig`**：

- 避免与 `desktopConfig` / `clockConfig` 共用单行造成的并发读写覆盖（现有 `persistOrder` 读改写已有此类风险）；
- 单应用重置 / 备份恢复粒度更清晰；
- 12 个应用的配置不会把全局 settings 撑大。

`db.js` 的 `TABLES` 增加 `appBeauty`；备份 / 恢复逻辑跟随现有表清单即可。

### 5.2 配置结构

```js
// appBeauty 表，一条记录 = 一个应用
{
  id: 'chat',                 // 应用 id，与 data-view 对齐
  v: 1,                       // 结构版本
  base: 'theme',              // 'theme' | 'app'
  skin: '',                   // base='app' 时必填，取自 SKINS[appId]
  custom: false,              // 是否启用用户自定义（tokens / css 任一生效）
  tokens: {},                 // 只存被用户改过的项：{ 'bubble-me': '#cfe3ff' }
  css: { enabled: false, code: '' },
  updatedAt: 0
}
```

默认值（不存在记录时）：

```js
{ base: 'theme', skin: '', custom: false, tokens: {}, css: { enabled: false, code: '' } }
```

### 5.3 内置皮肤 registry（代码常量）

```js
VP.appBeauty.SKINS = {
  chat: [
    { id: 'wechat',  name: '微信风',   desc: '绿气泡 · 灰底 · 圆角', palette: 'light+night' },
    { id: 'minimal', name: '极简白',   desc: '纯白 · 细线 · 小圆角', palette: 'light+night' }
  ],
  forum: [
    { id: 'magazine', name: '杂志风', desc: '衬线标题 · 纸感卡片', palette: 'light' }
  ],
  love: [
    { id: 'blush', name: '柔粉', desc: '粉调 · 大圆角' }
  ]
  // 其余应用先只提供「跟随主题」，后续按需补
};
```

### 5.4 可改 Token 白名单（按应用）

只暴露少量高感知项，避免面板变成调色板地狱。示例：

| 应用 | Token |
| --- | --- |
| chat | `--bubble-me`、`--bubble-ai`、`--chat-bg`、`--nav-bg`、`--send`、`--radius-md` |
| forum | `--card`、`--line`、`--ink`、`--green`、`--radius-md` |
| love | `--card`、`--line`、`--green`、`--radius-lg` |
| offline | `--ol`、`--ol-surface`、`--ol-ink`、`--radius-md` |

白名单在 `VP.appBeauty.TOKENS[appId]` 中声明，UI 据此生成颜色行；不在白名单的 key 一律忽略（防脏数据）。

---

## 6. 运行时架构

### 6.1 API 草案

```js
VP.appBeauty = {
  APPS,                          // [{ id, name }]，与桌面 APPS 共用一份清单（需先消除三处重复维护）
  SKINS, TOKENS,
  get(appId) -> config,
  list() -> { [appId]: config },
  set(appId, patch) -> config,   // 深合并 + 白名单校验后落库
  reset(appId),
  resetAll(),
  boot(),                        // 启动：读取全部配置，注入 L4 自定义 CSS
  apply(viewEl, appId),          // 每次 show() 挂载后调用：data-appskin + 行内 token
  refresh(appId)                 // 运行中改配置：重挂 token / 重写 style
}
```

### 6.2 生命周期

| 时机 | 动作 |
| --- | --- |
| 启动 `beauty.boot()` 之后 | `appBeauty.boot()`：一次性读表，为启用了自定义 CSS 的应用各注入一个 `<style>` |
| `show(id)` 挂载完成 | `VP.appBeauty.apply(el, id)`：设置 `data-appskin`、行内 token |
| 详情页保存 | `set()` → `refresh(appId)`；若正停留在该应用，立即重绘当前视图 |
| 切换全局主题 / 夜间 | 无需重算：L1 / L2 / token 都是变量，自动联动（L2 夜间 palette 由 CSS 选择器接管） |
| 删除 / 重置应用配置 | 移除 `data-appskin` 与行内 token，删除对应 `<style>` |

### 6.3 CSS 注入与回退

- 全局皮肤：`#vp-user-skin`（现有），不在本功能内改动。
- 应用皮肤：`#vp-app-skin-{appId}`，内容 = `prefixCss(css, '[data-view="{appId}"]')`。
- 注入顺序固定：应用皮肤在全局皮肤之后 append；两者都启用时，作用域不重叠，互不影响（全局皮肤作用于 `.vp-scope`，应用皮肤作用于 `[data-view]`）。
- 失败回退：复用 `validateCss` 前置校验 + 插入后规则数 sanity check；失败保留上一份，toast 提示，不阻塞页面。

### 6.4 作用域边界（必须写进实现约束）

- `data-view` 只覆盖视图内部。**挂在 `document.body` 的弹窗 / 遮罩 / toast 不在应用作用域内**，本期明确「跟随全局主题」，不随应用美化变化。
- 若后续要让弹窗也跟随，方案是打开弹窗时给浮层根节点打 `data-view`（或在 `show()` 时同步 `body[data-app-view]`），属于二期。

---

## 7. UI / 交互设计

完整静态高保真稿见：`design/app-beauty-mockup.html`（四个界面：美化首页 / 应用列表 / 应用详情 / 桌面长按菜单）。

### 7.1 入口

1. **美化 App 首页**：现有「主题美化 / 开屏」两个横框，新增第三个「应用美化」，副标题「单个应用独立配色 · 默认风格 · 自定义 CSS」，右侧显示状态「已独立 2 个」。
2. **桌面长按图标**（可选二期）：长按进入拖拽后**未移动就松手**，弹出快捷菜单：`打开` / `应用美化` / `编辑名称` / `取消`。现有逻辑是「未移动松手静默取消」，改造成本低，且不破坏拖拽。
3. 应用内不放入口，避免侵入业务界面。

### 7.2 应用列表页

- 顶部分段筛选：`全部` / `已独立 (n)` / `跟随主题`。
- 行：应用图标 + 名称 + 状态 chip（`跟随主题` 灰 / `微信风` 蓝 / `自定义` 深色）+ `›`。
- 底部：「全部恢复跟随主题」（二次确认）。

### 7.3 应用详情页（核心）

自上而下：

1. **实时预览**：抽象缩略图（导航条 + 两个气泡 + 输入栏 + 一张卡片），由该应用当前 token / skin 驱动，改色即时变化。不做真实业务页面截图，保证轻量、跨应用通用。
2. **基底**：两个大卡
   - `跟随全局主题`（默认）：说明「随主题一起变，包括夜间」；
   - `应用默认风格`：选中后出现横向风格卡（微信风 / 极简白 / …），带迷你色条预览。
3. **自定义**：开关「启用自定义」→
   - 颜色行（来自 Token 白名单）：色块 + 名称 + 当前值，点击打开取色 / 预设色板；
   - 圆角 / 密度：分段选择（小 / 中 / 大）；
   - 字体：跟随主题 / 圆润 / 衬线 / 等宽；
   - 自定义 CSS：入口跳转复用现有 CSS 编辑器（作用域固定为该应用，不能改成别的应用）。
4. **底部**：`保存`（草稿式，参照开屏页：改完不保存返回会提示）+ `重置此应用`。
5. **状态提示**：`已跟随主题` / `已使用微信风` / `已自定义（3 处颜色，1 段 CSS）`。

### 7.4 关键文案

- 应用列表副标题：「只影响这个应用，桌面和其它应用不变。」
- 独立风格提示：「独立风格不会跟随全局主题；夜间是否跟随由风格自带的夜间配色决定。」
- 重置确认：「将清除「对话通讯」的全部美化，恢复为跟随全局主题。」

---

## 8. 与现有能力的衔接

| 现有能力 | 衔接方式 |
| --- | --- |
| `data-view` | 直接作为应用作用域锚点，无需新增包裹层 |
| CSS 变量体系 | L2/L3 主要手段，成本最低 |
| `prefixCss` / `validateCss` | 应用自定义 CSS 直接复用，只换 scope 参数 |
| `cssSkins` 表 | 不复用：全局皮肤与应用皮肤语义不同，避免一条记录被两头激活 |
| 美化编辑器 | 详情页「自定义 CSS」复用同一编辑器组件，锁定作用域 |
| 备份 / 恢复 | `appBeauty` 表加入现有备份表清单 |
| 桌面 APP 清单 | 现在 `desktop.js` / `store.js` / `personalize.js` 三处重复，本期先抽成 `VP.appRegistry` 单一来源，美化列表直接读它 |

---

## 9. 边界与异常

| 场景 | 行为 |
| --- | --- |
| 应用无配置 | 视为 `base:'theme'`，与现状完全一致 |
| `skin` 非法 / 已下线 | 回落 `base:'theme'`，列表标「风格已失效」 |
| 自定义 CSS 语法错误 | 校验拦截；运行中加载失败回退上一份并 toast |
| 全局主题切换 | 应用 `base:theme` 自动跟随；`base:app` 不受影响 |
| 夜间开启 + 应用独立浅色风格 | 若有夜间 palette 自动切换；否则显示提示，不强行反色 |
| 删除应用 / 重命名 key | 配置留库但列表不展示；不参与 apply |
| 弹窗 / toast / 遮罩 | 本期跟随全局主题，不受应用美化影响 |
| 多标签页 | 沿用现有 settings 变更广播即可；`appBeauty` 写后 emit |

---

## 10. 分期实施

| 阶段 | 内容 | 产出 |
| --- | --- | --- |
| P0 | 应用清单单一来源；`appBeauty` 表；`VP.appBeauty` 骨架；`apply()` 接入 `show()` | 功能开关全关时行为零变化 |
| P1 | 美化首页入口 + 应用列表页 + 详情页（仅「跟随主题 / 应用默认风格」两态） | 可切换内置风格 |
| P2 | 3 个高频应用的内置风格（chat / forum / love） | 每套含夜间 palette |
| P3 | Token 自定义 + 色板；圆角 / 字体 | 不写代码也能改色 |
| P4 | 应用自定义 CSS（复用编辑器 + 独立注入） | 高级用户可用 |
| P5 | 桌面长按快捷菜单；批量恢复；备份恢复接入 | 完整体验 |

---

## 11. 测试清单

1. 未配置任何应用：五套主题切换，界面与改动前完全一致。
2. `chat` 选「微信风」后：切到 pixel / brutal，聊天页仍是微信风；桌面与论坛仍跟随主题。
3. `base:theme` 的应用：切夜间，自动变深；`base:app` 且有夜间 palette 的应用同样正确。
4. 改 `--bubble-me` 只影响聊天页气泡，不影响论坛 / 恋恋。
5. 应用自定义 CSS 写在 `[data-view]` 内生效；写 `:root` 不会污染全局（被 scope 改写）。
6. 应用 CSS 语法错误：拦截 + 提示；运行中失败回退上一份。
7. 重置单个应用 / 全部恢复：行内 token、`data-appskin`、`<style>` 全部清理干净。
8. 退出重进、刷新、备份恢复后配置仍在。
9. 1280 大屏壳、391 竖屏、横屏三种尺寸下详情页预览不变形。
10. 五套主题 × 列表 / 详情页的可读性（重点 default 白底与 night 深底）。
11. 控制台无报错；`sw.js` 版本递增。

---

## 12. 待你确认的决策点

1. 应用「默认风格」每个应用提供几套？先做哪几个应用？（建议：先 chat / forum / love，各 1~2 套）
2. 独立风格是否必须提供夜间配色，还是允许「夜间仍用浅色 + 提示」？
3. 应用自定义的边界：是否要求连该应用的弹窗 / 浮层也一起变？（本期建议不变）
4. 桌面图标本身是否纳入应用美化（图标底色 / 形状）？
5. 是否接受「桌面长按未移动松手 → 弹快捷菜单」这个入口改造？
6. 应用自定义 CSS 是否要对普通用户隐藏（进阶开关），避免误操作？

---

## 13. 交付物

- 本文档：`design/app-beauty-dev-doc.md`
- 高保真静态稿：`design/app-beauty-mockup.html`（四屏：美化首页 / 应用列表 / 应用详情 / 桌面长按菜单）
- 本次**未修改任何业务代码**（未动 `app/js`、`app/css`、`sw.js`）。
