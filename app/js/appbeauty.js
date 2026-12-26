/* ===== appbeauty.js · 应用级美化（单应用独立风格） =====
   解决的是「主题只能全机一套」的问题：每个应用可以单独选
     ① 跟随全局主题（默认，一行都不写，行为与改动前完全一致）
     ② 应用默认风格（应用自带一套独立视觉，不跟全局主题）
     ③ 自定义（颜色 / CSS 覆盖，后续阶段开放）
   ── 实现要点（为什么不复用 data-beautify）──
   · 全局主题挂在 <html data-beautify="x"> 上，改它会连带桌面与其它应用；
     应用风格必须挂在「当前视图根节点」上，才有独立作用域。
   · 视图根节点由 app.js 的 show() 统一写入 data-view / data-app，
     本文件在其后调用 apply(el, viewId) 补上 data-appskin 与用户 token。
   · 风格 id 全局唯一（th-pixel / chats-wechat…），因此一条
     [data-appskin="th-pixel"] 变量规则就能服务所有选了这个风格的应用，
     不需要为「应用 × 主题」手写 60 份 CSS：
     变量表在 JS 里是同一份数据，启动时生成一张 <style id="vp-appskin-css">。
   · 变量写在视图根节点的「自身声明」上，天然压过 :root 上的主题变量
     （自定义属性只在元素自身没声明时才继承），所以「独立风格 + 全局主题切换」
     不会互相串。
   · 少数主题用 !important 直接写死属性（pixel / brutal 的硬边框、等宽字体），
     这类差异由 FX 结构层补：选择器 [data-appskin] 与主题的
     :root[data-beautify] 特异性相同，本文件注入更晚 → 同权重靠源码顺序生效。 */
VP.appbeauty = (() => {

  const BASE_STYLE_ID = 'vp-appskin-css';
  const CUSTOM_ID = (appId) => 'vp-app-skin-' + appId;

  /* ---------- 五个全局主题对应的「应用内独立风格」配色 ----------
     每套都是完整变量集：选了它就等于把该应用的底色 / 卡片 / 文字 / 气泡 /
     圆角 / 阴影一次性换成这套，与当前全局主题无关。
     dark 为该风格的夜间配色（全局夜间开启时自动接管）。 */
  const PALETTES = [
    {
      key: 'default', name: '暖墨白心', desc: '白卡 · 暖墨灰 · 胶囊按钮', fx: 'soft',
      sw: ['#f4f6f9', '#e5e9ef', '#63717e'],
      light: {
        '--screen': '#f6f7f8', '--card': '#ffffff', '--line': '#eef0f3',
        '--ink': '#16181c', '--ink-2': '#5b626b', '--ink-3': '#9aa1a9',
        '--green': '#07c160', '--green-d': '#06a550', '--warn': '#c9372c', '--amber': '#b8801f', '--blue': '#2f6fdb',
        '--bubble-me': '#95ec69', '--bubble-me-bd': '#8ad861', '--bubble-ai': '#ffffff',
        '--field': '#ffffff', '--bar': '#f7f8f9', '--tool': '#ffffff',
        '--nav-bg': 'rgba(246,247,248,.94)', '--tab-bg': 'rgba(246,247,248,.94)', '--chat-bg': '#f2f4f5',
        '--ol': '#63717e', '--ol-ink': '#485561', '--ol-surface': '#ffffff', '--ol-ring': 'rgba(99,113,126,.28)',
        '--ui-card-bg': '#ffffff', '--ui-border': '#d8dee6', '--ui-selected-bg': '#eef2f8', '--ui-primary': '#2f6fdb',
        '--r-ctrl': '8px', '--r-btn': '12px', '--r-card': '16px', '--r-dialog': '22px',
        '--radius-sm': '8px', '--radius-md': '14px', '--radius-lg': '16px', '--radius-xl': '20px',
        '--card-shadow': '0 2px 10px rgba(30,50,75,.055)', '--btn-shadow': '0 1px 2px rgba(30,50,75,.05)'
      },
      dark: {
        '--screen': '#0f1318', '--card': '#171c22', '--line': '#232a31',
        '--ink': '#e7ebf0', '--ink-2': '#aab2bd', '--ink-3': '#79828d',
        '--bubble-me': '#2f6b3f', '--bubble-me-bd': '#3a7c4a', '--bubble-ai': '#1f262e',
        '--field': '#262d34', '--bar': '#141a20', '--tool': '#1b2128',
        '--nav-bg': 'rgba(20,26,32,.94)', '--tab-bg': 'rgba(20,26,32,.94)', '--chat-bg': '#0f1318',
        '--ol': '#9aa7b4', '--ol-ink': '#c6d0da', '--ol-surface': '#1b2128', '--ol-ring': 'rgba(154,167,180,.3)',
        '--ui-card-bg': '#171c22', '--ui-border': '#2c343d', '--ui-selected-bg': '#1d2530',
        '--card-shadow': '0 2px 10px rgba(0,0,0,.28)', '--btn-shadow': '0 1px 2px rgba(0,0,0,.3)'
      }
    },
    {
      key: 'editorial', name: '编辑杂志', desc: '纸感底色 · 衬线标题 · 细线卡片', fx: 'paper',
      sw: ['#f9f7f1', '#e3ded2', '#a6533b'],
      light: {
        '--screen': '#f9f7f1', '--card': '#f9f7f1', '--line': '#e3ded2',
        '--ink': '#2a2721', '--ink-2': '#7a7468', '--ink-3': '#a9a295',
        '--green': '#a6533b', '--green-d': '#8c442f', '--warn': '#a6533b', '--amber': '#a6533b', '--blue': '#a6533b',
        '--bubble-me': '#efeae0', '--bubble-me-bd': '#dfd8c8', '--bubble-ai': '#f9f7f1',
        '--field': '#f9f7f1', '--bar': '#f9f7f1', '--tool': '#f9f7f1',
        '--nav-bg': '#f9f7f1', '--tab-bg': '#f9f7f1', '--chat-bg': '#f9f7f1',
        '--ol': '#a6533b', '--ol-ink': '#8c442f', '--ol-surface': '#f9f7f1', '--ol-ring': 'rgba(166,83,59,.22)',
        '--ui-card-bg': '#f9f7f1', '--ui-border': '#e3ded2', '--ui-selected-bg': '#f1eadd', '--ui-primary': '#a6533b',
        '--r-ctrl': '4px', '--r-btn': '6px', '--r-card': '8px', '--r-dialog': '12px',
        '--radius-sm': '4px', '--radius-md': '8px', '--radius-lg': '10px', '--radius-xl': '12px',
        '--card-shadow': 'none', '--btn-shadow': 'none'
      },
      dark: {
        '--screen': '#17140f', '--card': '#1f1b14', '--line': '#3a332a',
        '--ink': '#f0e9dc', '--ink-2': '#bdb3a2', '--ink-3': '#8b8272',
        '--green': '#c97a5f', '--green-d': '#b26448',
        '--bubble-me': '#3a2f22', '--bubble-me-bd': '#4a3d2c', '--bubble-ai': '#241f17',
        '--field': '#241f17', '--bar': '#17140f', '--tool': '#221d15',
        '--nav-bg': 'rgba(23,20,15,.94)', '--tab-bg': '#17140f', '--chat-bg': '#17140f',
        '--ol': '#c97a5f', '--ol-ink': '#e0b6a2', '--ol-surface': '#241f17',
        '--ui-card-bg': '#1f1b14', '--ui-border': '#3a332a', '--ui-selected-bg': '#2b2519',
        '--card-shadow': 'none'
      }
    },
    {
      key: 'pixel', name: '复古掌机', desc: '像素绿屏 · 硬边零圆角 · 等宽字', fx: 'pixel',
      sw: ['#c8c3a6', '#9bbc0f', '#0f380f'],
      light: {
        '--screen': '#c8c3a6', '--card': '#9bbc0f', '--line': '#0f380f',
        '--ink': '#0f380f', '--ink-2': '#306230', '--ink-3': '#55802e',
        '--green': '#0f380f', '--green-d': '#0f380f', '--warn': '#0f380f', '--amber': '#0f380f', '--blue': '#0f380f',
        '--bubble-me': '#8bac0f', '--bubble-me-bd': '#0f380f', '--bubble-ai': '#9bbc0f',
        '--field': '#9bbc0f', '--bar': '#c8c3a6', '--tool': '#9bbc0f',
        '--nav-bg': '#9bbc0f', '--tab-bg': '#9bbc0f', '--chat-bg': '#c8c3a6',
        '--ol': '#0f380f', '--ol-ink': '#0f380f', '--ol-surface': '#9bbc0f', '--ol-ring': 'rgba(15,56,15,.3)',
        '--ui-card-bg': '#9bbc0f', '--ui-border': '#0f380f', '--ui-selected-bg': '#8bac0f', '--ui-primary': '#0f380f',
        '--r-ctrl': '0px', '--r-btn': '0px', '--r-card': '0px', '--r-dialog': '0px',
        '--radius-sm': '0px', '--radius-md': '0px', '--radius-lg': '0px', '--radius-xl': '0px',
        '--card-shadow': '4px 4px 0 rgba(15,56,15,.32)', '--btn-shadow': '3px 3px 0 #0f380f'
      },
      dark: {
        '--screen': '#1c2410', '--card': '#26300f', '--line': '#9bbc0f',
        '--ink': '#c8d96b', '--ink-2': '#9bbc0f', '--ink-3': '#7a8a2b',
        '--bubble-me': '#3d4e12', '--bubble-me-bd': '#9bbc0f', '--bubble-ai': '#26300f',
        '--field': '#26300f', '--bar': '#1c2410', '--tool': '#26300f',
        '--nav-bg': '#26300f', '--tab-bg': '#26300f', '--chat-bg': '#1c2410',
        '--ol': '#c8d96b', '--ol-ink': '#c8d96b', '--ol-surface': '#26300f',
        '--ui-card-bg': '#26300f', '--ui-border': '#9bbc0f', '--ui-selected-bg': '#3d4e12',
        '--card-shadow': '4px 4px 0 rgba(0,0,0,.4)'
      }
    },
    {
      key: 'brutal', name: '撞色贴纸', desc: '粗黑描边 · 硬投影 · 亮黄撞色', fx: 'sticker',
      sw: ['#fff6d6', '#ffe45e', '#ff5a5f'],
      light: {
        '--screen': '#fff6d6', '--card': '#ffffff', '--line': '#1a1a1a',
        '--ink': '#1a1a1a', '--ink-2': '#4a4a4a', '--ink-3': '#7a7460',
        '--green': '#ff5a5f', '--green-d': '#e0454a', '--warn': '#ff5a5f', '--amber': '#ffd23f', '--blue': '#4d7cfe',
        '--bubble-me': '#ffd23f', '--bubble-me-bd': '#1a1a1a', '--bubble-ai': '#ffffff',
        '--field': '#ffffff', '--bar': '#fff6d6', '--tool': '#ffffff',
        '--nav-bg': '#fff6d6', '--tab-bg': '#fff6d6', '--chat-bg': '#fff6d6',
        '--ol': '#ff5a5f', '--ol-ink': '#1a1a1a', '--ol-surface': '#ffffff', '--ol-ring': 'rgba(26,26,26,.2)',
        '--ui-card-bg': '#ffffff', '--ui-border': '#1a1a1a', '--ui-selected-bg': '#ffe45e', '--ui-primary': '#ff5a5f',
        '--r-ctrl': '6px', '--r-btn': '8px', '--r-card': '10px', '--r-dialog': '12px',
        '--radius-sm': '6px', '--radius-md': '10px', '--radius-lg': '12px', '--radius-xl': '14px',
        '--card-shadow': '5px 5px 0 #1a1a1a', '--btn-shadow': '3px 3px 0 #1a1a1a'
      },
      dark: {
        '--screen': '#17140f', '--card': '#221d15', '--line': '#f0e9dc',
        '--ink': '#f7f1d6', '--ink-2': '#c9c0a8', '--ink-3': '#9c947f',
        '--bubble-me': '#5a4a12', '--bubble-me-bd': '#ffd23f', '--bubble-ai': '#221d15',
        '--field': '#221d15', '--bar': '#17140f', '--tool': '#221d15',
        '--nav-bg': '#221d15', '--tab-bg': '#17140f', '--chat-bg': '#17140f',
        '--ol': '#ff5a5f', '--ol-ink': '#ffd23f', '--ol-surface': '#221d15',
        '--ui-card-bg': '#221d15', '--ui-border': '#f0e9dc', '--ui-selected-bg': '#3a2f18',
        '--card-shadow': '5px 5px 0 rgba(0,0,0,.55)', '--btn-shadow': '3px 3px 0 rgba(0,0,0,.55)'
      }
    },
    {
      key: 'night', name: '暗夜黑', desc: '深底浅字 · 护眼夜用', fx: 'soft',
      sw: ['#1a2129', '#3a444f', '#07c160'],
      light: {
        '--screen': '#0f1318', '--card': '#171c22', '--line': '#232a31',
        '--ink': '#e7ebf0', '--ink-2': '#aab2bd', '--ink-3': '#79828d',
        '--green': '#07c160', '--green-d': '#06a550', '--warn': '#e06b62', '--amber': '#d7a14a', '--blue': '#5b8de0',
        '--bubble-me': '#2f6b3f', '--bubble-me-bd': '#3a7c4a', '--bubble-ai': '#1f262e',
        '--field': '#262d34', '--bar': '#141a20', '--tool': '#1b2128',
        '--nav-bg': 'rgba(20,26,32,.94)', '--tab-bg': 'rgba(20,26,32,.94)', '--chat-bg': '#0f1318',
        '--ol': '#9aa7b4', '--ol-ink': '#c6d0da', '--ol-surface': '#1b2128', '--ol-ring': 'rgba(154,167,180,.3)',
        '--ui-card-bg': '#171c22', '--ui-border': '#2c343d', '--ui-selected-bg': '#1d2530', '--ui-primary': '#5b8de0',
        '--r-ctrl': '8px', '--r-btn': '12px', '--r-card': '16px', '--r-dialog': '22px',
        '--radius-sm': '8px', '--radius-md': '14px', '--radius-lg': '16px', '--radius-xl': '20px',
        '--card-shadow': '0 2px 10px rgba(0,0,0,.28)', '--btn-shadow': '0 1px 2px rgba(0,0,0,.3)'
      },
      dark: null   // 本身就是夜间配色，不必再来一份 dark 覆盖
    }
  ];

  /* ---------- 应用自有风格（与全局主题无关的内置视觉） ----------
     键 = 应用 key；这些风格 id 全局唯一，可直接作为 data-appskin 值。 */
  const EXTRA = {
    chats: [
      {
        id: 'chats-wechat', name: '微信风', desc: '微信绿气泡 · 灰白底 · 小圆角', fx: 'wechat',
        sw: ['#ededed', '#95ec69', '#07c160'],
        light: {
          '--screen': '#ededed', '--card': '#ffffff', '--line': '#e5e5e5',
          '--ink': '#191919', '--ink-2': '#5b5b5b', '--ink-3': '#9a9a9a',
          '--green': '#07c160', '--green-d': '#06a550',
          '--bubble-me': '#95ec69', '--bubble-me-bd': '#8ad861', '--bubble-ai': '#ffffff',
          '--field': '#ffffff', '--bar': '#f7f7f7', '--tool': '#ffffff',
          '--nav-bg': '#ededed', '--tab-bg': '#f7f7f7', '--chat-bg': '#ededed',
          '--ol': '#576b95', '--ol-ink': '#576b95', '--ol-surface': '#ffffff',
          '--ui-card-bg': '#ffffff', '--ui-border': '#e5e5e5', '--ui-selected-bg': '#f0f0f0',
          '--r-ctrl': '4px', '--r-btn': '6px', '--r-card': '8px', '--r-dialog': '10px',
          '--radius-sm': '4px', '--radius-md': '8px', '--radius-lg': '10px', '--radius-xl': '12px',
          '--card-shadow': 'none', '--btn-shadow': 'none'
        },
        dark: {
          '--screen': '#111111', '--card': '#191919', '--line': '#2a2a2a',
          '--ink': '#e6e6e6', '--ink-2': '#a8a8a8', '--ink-3': '#7a7a7a',
          '--bubble-me': '#2b5c34', '--bubble-me-bd': '#356e40', '--bubble-ai': '#2a2a2a',
          '--field': '#2a2a2a', '--bar': '#191919', '--tool': '#202020',
          '--nav-bg': '#191919', '--tab-bg': '#111111', '--chat-bg': '#111111',
          '--ol': '#7d90b8', '--ol-ink': '#7d90b8', '--ol-surface': '#191919',
          '--ui-card-bg': '#191919', '--ui-border': '#2a2a2a', '--ui-selected-bg': '#232323'
        }
      },
      {
        id: 'chats-minimal', name: '极简白', desc: '纯白 · 细线 · 小圆角 · 无阴影', fx: 'minimal',
        sw: ['#ffffff', '#f4f5f7', '#2f6fdb'],
        light: {
          '--screen': '#ffffff', '--card': '#ffffff', '--line': '#eceef1',
          '--ink': '#111418', '--ink-2': '#5b626b', '--ink-3': '#9aa1a9',
          '--green': '#2f6fdb', '--green-d': '#255bb8',
          '--bubble-me': '#eef2f8', '--bubble-me-bd': '#dde5f0', '--bubble-ai': '#f7f8fa',
          '--field': '#ffffff', '--bar': '#fafbfc', '--tool': '#ffffff',
          '--nav-bg': '#ffffff', '--tab-bg': '#ffffff', '--chat-bg': '#fafbfc',
          '--ol': '#2f6fdb', '--ol-ink': '#255bb8', '--ol-surface': '#ffffff',
          '--ui-card-bg': '#ffffff', '--ui-border': '#eceef1', '--ui-selected-bg': '#f4f6f9',
          '--r-ctrl': '4px', '--r-btn': '6px', '--r-card': '8px', '--r-dialog': '10px',
          '--radius-sm': '4px', '--radius-md': '8px', '--radius-lg': '10px', '--radius-xl': '12px',
          '--card-shadow': 'none', '--btn-shadow': 'none'
        },
        dark: {
          '--screen': '#0f1216', '--card': '#161a1f', '--line': '#242a31',
          '--ink': '#eef1f5', '--ink-2': '#a6aeb8', '--ink-3': '#767e88',
          '--bubble-me': '#22303f', '--bubble-me-bd': '#2c3d50', '--bubble-ai': '#1b2026',
          '--field': '#1b2026', '--bar': '#0f1216', '--tool': '#161a1f',
          '--nav-bg': '#0f1216', '--tab-bg': '#0f1216', '--chat-bg': '#0f1216',
          '--ol': '#5b8de0', '--ol-ink': '#5b8de0', '--ol-surface': '#161a1f',
          '--ui-card-bg': '#161a1f', '--ui-border': '#242a31', '--ui-selected-bg': '#1c222a'
        }
      }
    ],
    forum: [
      {
        id: 'forum-magazine', name: '杂志纸', desc: '米纸底 · 衬线标题 · 细分割线', fx: 'paper',
        sw: ['#fbf8f1', '#e6dfd0', '#8c3b2c'],
        light: {
          '--screen': '#fbf8f1', '--card': '#fffdf8', '--line': '#e6dfd0',
          '--ink': '#241f19', '--ink-2': '#6f6759', '--ink-3': '#a2988a',
          '--green': '#8c3b2c', '--green-d': '#74301f', '--amber': '#8c3b2c', '--blue': '#8c3b2c',
          '--ol': '#8c3b2c', '--ol-ink': '#74301f', '--ol-surface': '#fffdf8',
          '--ui-card-bg': '#fffdf8', '--ui-border': '#e6dfd0', '--ui-selected-bg': '#f2ebdd',
          '--r-ctrl': '2px', '--r-btn': '2px', '--r-card': '2px', '--r-dialog': '4px',
          '--radius-sm': '2px', '--radius-md': '4px', '--radius-lg': '4px', '--radius-xl': '6px',
          '--card-shadow': 'none', '--btn-shadow': 'none'
        },
        dark: {
          '--screen': '#14110d', '--card': '#1d1913', '--line': '#3a3229',
          '--ink': '#f2ebdd', '--ink-2': '#c2b7a5', '--ink-3': '#8d8474',
          '--green': '#c97a5f', '--ol': '#c97a5f', '--ol-surface': '#1d1913',
          '--ui-card-bg': '#1d1913', '--ui-border': '#3a3229', '--ui-selected-bg': '#2a241b'
        }
      }
    ],
    love: [
      {
        id: 'love-blush', name: '柔粉', desc: '淡粉底 · 大圆角 · 玫瑰红', fx: 'soft',
        sw: ['#fdf1f4', '#f8dde4', '#d6607f'],
        light: {
          '--screen': '#fdf1f4', '--card': '#ffffff', '--line': '#f6dde4',
          '--ink': '#2b1e23', '--ink-2': '#7d5f68', '--ink-3': '#b39aa3',
          '--green': '#d6607f', '--green-d': '#c04d6b', '--warn': '#d6607f', '--amber': '#d6607f', '--blue': '#d6607f',
          '--bubble-me': '#fbe3e9', '--bubble-me-bd': '#f3ccd6', '--bubble-ai': '#ffffff',
          '--field': '#ffffff', '--bar': '#fdf1f4', '--tool': '#ffffff',
          '--nav-bg': 'rgba(253,241,244,.94)', '--tab-bg': 'rgba(253,241,244,.94)', '--chat-bg': '#fdf1f4',
          '--ol': '#d6607f', '--ol-ink': '#a8425c', '--ol-surface': '#ffffff',
          '--ui-card-bg': '#ffffff', '--ui-border': '#f0d3db', '--ui-selected-bg': '#fbe9ee', '--ui-primary': '#d6607f',
          '--r-ctrl': '10px', '--r-btn': '14px', '--r-card': '20px', '--r-dialog': '24px',
          '--radius-sm': '10px', '--radius-md': '18px', '--radius-lg': '22px', '--radius-xl': '26px',
          '--card-shadow': '0 4px 14px rgba(214,96,127,.12)', '--btn-shadow': '0 2px 6px rgba(214,96,127,.16)'
        },
        dark: {
          '--screen': '#171216', '--card': '#201a1e', '--line': '#332730',
          '--ink': '#f7e9ee', '--ink-2': '#c4a9b3', '--ink-3': '#8e7580',
          '--green': '#e58aa3', '--bubble-me': '#4a2733', '--bubble-me-bd': '#633646', '--bubble-ai': '#241d21',
          '--field': '#241d21', '--bar': '#171216', '--tool': '#201a1e',
          '--nav-bg': 'rgba(23,18,22,.94)', '--tab-bg': '#171216', '--chat-bg': '#171216',
          '--ol': '#e58aa3', '--ol-ink': '#f0bccb', '--ol-surface': '#201a1e',
          '--ui-card-bg': '#201a1e', '--ui-border': '#332730', '--ui-selected-bg': '#2c2027',
          '--card-shadow': '0 4px 14px rgba(0,0,0,.34)'
        }
      }
    ]
  };

  /* ---------- 结构层：变量改不动的差异（字体 / 硬边框 / 硬投影 / 主题写死的底色） ----------
     只针对选择了独立风格的应用视图，默认（跟随主题）一条都不生效。
     所有选择器都带 #content 前缀：主题里大量规则是
     `:root[data-beautify="x"] .chat-body{background:#F9F7F1!important}` 这种
     「1 伪类 + 1 属性 + 1~2 类」写法，靠 ID 前缀把特异性抬到主题之上，
     否则换了主题仍会有一两条写死底色的规则漏进来（实测 editorial 会盖掉聊天页背景）。
     #content 也是应用视图的真实容器，浮层 / 弹窗挂在 body 上，天然不受影响。 */
  const SANS = '-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';
  const SERIF = 'Georgia,"Songti SC","SimSun",serif';
  const MONO = '"Courier New",monospace';

  /* 主题会强制写死底色 / 边框的常见组件：统一拉回「这套风格自己的变量」 */
  const resetBox = (a, bg) => `
${a} .chat-body{background:var(--chat-bg,#f2f4f5)!important}
${a} .inputbar{background:var(--bar,#f7f8f9)!important;border-top:1px solid var(--line)!important}
${a} .tabbar{background:var(--tab-bg,#f7f8f9)!important;border-top:1px solid var(--line)!important;color:var(--ink)!important}
${a} .inp,${a} .search,${a} .inputbar textarea,${a} .sec-head,${a} .moment,${a} .row,${a} .list{
  background:${bg}!important;border-color:var(--line)!important;color:var(--ink)!important}`;

  const FX = {
    soft: (s) => {
      const a = '#content ' + s;
      return `
${a}{font-family:${SANS}!important}
${a} .nav{background:var(--nav-bg,rgba(246,247,248,.94))!important;border-bottom:1px solid var(--line)!important}
${a} .nav .title{color:var(--ink)!important}
${a} .card,${a} .vcard{background:var(--card)!important;border:1px solid var(--line)!important;border-radius:var(--r-card,16px)!important;box-shadow:var(--card-shadow,none)!important;color:var(--ink)!important}${resetBox(a, 'var(--card)')}`;
    },
    paper: (s) => {
      const a = '#content ' + s;
      return `
${a}{font-family:${SERIF}!important}
${a} .nav{background:var(--nav-bg,#f9f7f1)!important;border-bottom:1px solid var(--line)!important}
${a} .nav .title{color:var(--ink)!important;font-family:${SERIF}!important;font-weight:500!important;letter-spacing:.1em!important}
${a} .card,${a} .vcard{background:var(--card)!important;border:1px solid var(--line)!important;border-radius:var(--r-card,4px)!important;box-shadow:none!important;color:var(--ink)!important}
${a} .btn{border-radius:var(--r-btn,2px)!important;box-shadow:none!important;font-family:${SERIF}!important}${resetBox(a, 'var(--card)')}`;
    },
    pixel: (s) => {
      const a = '#content ' + s;
      return `
${a}{font-family:${MONO}!important}
${a} .nav{background:var(--nav-bg,#9bbc0f)!important;border-bottom:3px solid var(--line)!important}
${a} .nav .title{color:var(--ink)!important;font-family:${MONO}!important;font-weight:900!important;letter-spacing:.1em!important}
${a} .nav .back{color:var(--ink)!important;font-weight:900!important}
${a} .card,${a} .vcard{background:var(--card)!important;border:3px solid var(--line)!important;border-radius:0!important;box-shadow:var(--card-shadow,none)!important;color:var(--ink)!important}
${a} .btn{border-radius:0!important;border:3px solid var(--line)!important;box-shadow:var(--btn-shadow,none)!important;font-family:${MONO}!important;font-weight:900!important}
${a} .chip{border-radius:0!important}
${a} .send{background:var(--green,#0f380f)!important;border:2px solid var(--line)!important}
${a} .bubble{border:2px solid var(--line)!important;border-radius:0!important;color:var(--ink)!important}${resetBox(a, 'var(--card)')}`;
    },
    sticker: (s) => {
      const a = '#content ' + s;
      return `
${a}{font-family:${SANS}!important}
${a} .nav{background:var(--nav-bg,#fff6d6)!important;border-bottom:3px solid var(--line)!important}
${a} .nav .title{color:var(--ink)!important;font-weight:900!important}
${a} .nav .back{color:var(--ink)!important;font-weight:900!important}
${a} .card,${a} .vcard{background:var(--card)!important;border:2.5px solid var(--line)!important;border-radius:var(--r-card,10px)!important;box-shadow:var(--card-shadow,none)!important;color:var(--ink)!important}
${a} .btn{border:2.5px solid var(--line)!important;border-radius:var(--r-btn,8px)!important;box-shadow:var(--btn-shadow,none)!important;font-weight:900!important}
${a} .send{background:var(--green,#ff5a5f)!important;border:2px solid var(--line)!important}
${a} .bubble{border:2px solid var(--line)!important;border-radius:8px!important;box-shadow:3px 3px 0 var(--line)!important;color:var(--ink)!important}
${a} .chip{border:2px solid var(--line)!important;border-radius:5px!important;font-weight:800!important}${resetBox(a, 'var(--card)')}`;
    },
    wechat: (s) => {
      const a = '#content ' + s;
      return `
${a}{font-family:${SANS}!important}
${a} .nav{background:var(--nav-bg,#ededed)!important;border-bottom:1px solid var(--line)!important}
${a} .nav .title{color:var(--ink)!important;font-weight:600!important}
${a} .chat-body{background:var(--chat-bg,#ededed)!important}
${a} .bubble{border-radius:6px!important}
${a} .inputbar{background:var(--bar,#f7f7f7)!important;border-top:1px solid var(--line)!important}
${a} .send{background:var(--green,#07c160)!important;border-color:var(--green,#07c160)!important}
${a} .card,${a} .vcard{background:var(--card)!important;border:1px solid var(--line)!important;border-radius:var(--r-card,8px)!important;box-shadow:none!important}`;
    },
    minimal: (s) => {
      const a = '#content ' + s;
      return `
${a}{font-family:${SANS}!important}
${a} .nav{background:var(--nav-bg,#fff)!important;border-bottom:1px solid var(--line)!important}
${a} .nav .title{color:var(--ink)!important;font-weight:600!important;letter-spacing:.01em!important}
${a} .card,${a} .vcard{background:var(--card)!important;border:1px solid var(--line)!important;border-radius:var(--r-card,8px)!important;box-shadow:none!important;color:var(--ink)!important}
${a} .btn{box-shadow:none!important;border-radius:var(--r-btn,6px)!important}
${a} .bubble{border-radius:8px!important;box-shadow:none!important}${resetBox(a, 'var(--card)')}`;
    }
  };

  /* ---------- 可改 Token 白名单（P3 自定义颜色） ----------
     只暴露高感知项，避免面板变成调色板地狱；不在白名单的 key 一律不认
     （store.js 归一化时还会再过滤一次 key / 值格式）。 */
  const BASE_TOKENS = [
    { k: '--screen', n: '页面底色' },
    { k: '--card', n: '卡片底色' },
    { k: '--line', n: '分隔线' },
    { k: '--ink', n: '主文字' },
    { k: '--ink-2', n: '次要文字' },
    { k: '--green', n: '强调色' }
  ];
  const APP_TOKENS = {
    chats: [
      { k: '--bubble-me', n: '我的气泡' },
      { k: '--bubble-ai', n: '对方气泡' },
      { k: '--chat-bg', n: '聊天背景' },
      { k: '--field', n: '输入框底色' }
    ],
    love: [
      { k: '--bubble-me', n: '我的气泡' },
      { k: '--bubble-ai', n: '对方气泡' },
      { k: '--chat-bg', n: '聊天背景' }
    ],
    offline: [
      { k: '--ol', n: '主色' },
      { k: '--ol-ink', n: '主色文字' },
      { k: '--ol-surface', n: '主色底' }
    ]
  };
  const TOKENS = {};
  VP.appRegistry.KEYS.forEach((id) => { TOKENS[id] = BASE_TOKENS.concat(APP_TOKENS[id] || []); });

  /* 圆角三档：一次改一组半径变量（控件 / 按钮 / 卡片 / 弹窗），单向映射，便于反查当前档位 */
  const RADIUS_PRESETS = [
    {
      key: 'sm', name: '小',
      map: { '--r-ctrl': '4px', '--r-btn': '6px', '--r-card': '8px', '--r-dialog': '10px', '--radius-sm': '4px', '--radius-md': '8px', '--radius-lg': '10px', '--radius-xl': '12px' }
    },
    {
      key: 'md', name: '中',
      map: { '--r-ctrl': '8px', '--r-btn': '12px', '--r-card': '16px', '--r-dialog': '22px', '--radius-sm': '8px', '--radius-md': '14px', '--radius-lg': '16px', '--radius-xl': '20px' }
    },
    {
      key: 'lg', name: '大',
      map: { '--r-ctrl': '14px', '--r-btn': '20px', '--r-card': '24px', '--r-dialog': '28px', '--radius-sm': '14px', '--radius-md': '22px', '--radius-lg': '26px', '--radius-xl': '30px' }
    }
  ];

  /* 字体：空值 = 跟随主题（不写 token）；其余以行内 !important 落到视图根节点，压过风格表里的默认字体 */
  const FONTS = [
    { key: 'theme', name: '跟随主题', value: '' },
    { key: 'sans', name: '圆润', value: SANS },
    { key: 'serif', name: '衬线', value: SERIF },
    { key: 'mono', name: '等宽', value: MONO }
  ];

  /* 反查当前档位（没设过 = 中，中性默认） */
  function radiusKeyOf(tokens) {
    const v = (tokens || {})['--r-card'];
    if (!v) return 'md';
    const hit = RADIUS_PRESETS.find(p => p.map['--r-card'] === v);
    return hit ? hit.key : 'md';
  }
  function fontKeyOf(tokens) {
    const v = (tokens || {})['--app-font'] || '';
    if (!v) return 'theme';
    const hit = FONTS.find(f => f.value && f.value === v);
    return hit ? hit.key : 'theme';
  }

  /* ---------- 风格注册表：每个应用 = 自有风格 + 五套主题变体 ---------- */
  const themeSkins = () => PALETTES.map(p => ({
    id: 'th-' + p.key, name: p.name, desc: p.desc, sw: p.sw, fx: p.fx, light: p.light, dark: p.dark
  }));
  const SKINS = {};
  VP.appRegistry.KEYS.forEach((id) => {
    const base = themeSkins();
    SKINS[id] = (EXTRA[id] || []).concat(base);
  });

  const ALL = {};
  Object.keys(SKINS).forEach((appId) => SKINS[appId].forEach((sk) => { ALL[sk.id] = sk; }));

  const skinsOf = (appId) => SKINS[appId] || [];
  const skinOf = (appId, skinId) => (SKINS[appId] || []).find(s => s.id === skinId) || null;

  const decls = (o) => Object.keys(o || {}).map(k => k + ':' + o[k]).join(';');
  function buildCss() {
    const out = [];
    Object.keys(ALL).forEach((skinId) => {
      const sk = ALL[skinId];
      const sel = `[data-appskin="${skinId}"]`;
      out.push(`${sel}{${decls(sk.light)}}`);
      if (sk.dark) out.push(`:root[data-theme="dark"] ${sel}{${decls(sk.dark)}}`);
      /* 视图根节点自身铺一层底色（只设 background-color，不覆盖页面自己的渐变图），
         否则主题里 .screen 的底色会从透明区域透出来 */
      out.push(`#content ${sel}{background-color:var(--screen,#f6f7f8)!important}`);
      if (sk.fx && FX[sk.fx]) out.push(FX[sk.fx](sel));
    });
    return out.join('\n');
  }

  function injectBaseCss() {
    let st = document.getElementById(BASE_STYLE_ID);
    if (!st) {
      st = document.createElement('style');
      st.id = BASE_STYLE_ID;
      document.head.appendChild(st);
    }
    st.textContent = buildCss();
  }

  /* ---------- 用户自定义 CSS（每应用一个 <style>，作用域固定该应用） ----------
     两条硬约束（实测得出）：
       ① 主题里的写死样式几乎都带 !important（如 pixel 的 .nav .title 颜色），
          用户声明不带 !important 就会被主题压住 → 这里统一给普通声明补上 !important；
       ② 只靠 [data-app] 前缀（0,2,1）仍低于主题的 `:root[data-beautify] .nav .title`（0,3,1），
          所以作用域用 `#content [data-app="x"]`，用 ID 特异性稳定压过主题，
          同时与本文件内置风格层（同一 ID 前缀）靠「后注入」取胜。 */
  function forceImportant(css) {
    return String(css || '').replace(/([^{}]+)\{([^{}]*)\}/g, (m, sel, body) => {
      if (/^\s*@/.test(sel)) return m;
      const decls = body.split(';').map((d) => {
        const t = d.trim();
        if (!t) return '';
        if (/^[-\w]+\s*:/.test(t) && !/!important\s*$/i.test(t)) return t + '!important';
        return t;
      }).filter(Boolean).join(';');
      return sel + '{' + decls + '}';
    });
  }

  function syncCustom(appId, cfg, silent) {
    const id = CUSTOM_ID(appId);
    const old = document.getElementById(id);
    const code = cfg && cfg.css && cfg.css.enabled ? String(cfg.css.code || '') : '';
    if (!code.trim()) { if (old) old.remove(); return; }
    if (old && old.dataset.code === code) return;
    const errs = VP.flow.validateCss ? VP.flow.validateCss(code) : [];
    if (errs.length) {
      if (!silent) VP.toast('自定义 CSS 有语法问题：' + errs[0], true);
      return;
    }
    if (old) old.remove();
    const st = document.createElement('style');
    st.id = id;
    st.dataset.code = code;
    st.textContent = forceImportant(VP.flow.prefixCss(code, `#content [data-app="${appId}"]`));
    document.head.appendChild(st);
  }
  function clearCustom(appId) {
    const old = document.getElementById(CUSTOM_ID(appId));
    if (old) old.remove();
  }

  /* ---------- 运行时 ---------- */
  const cache = {};
  let booted = false;

  function applyTokens(el, cfg) {
    /* 元素每次渲染都是新的，理论上没有残留；refresh 会复用同一节点，这里按记录清理一次 */
    const prev = el._appTokens || [];
    prev.forEach((k) => {
      el.style.removeProperty(k);
      if (k === '--app-font') el.style.removeProperty('font-family');
    });
    el._appTokens = [];
    if (!cfg || !cfg.custom) return;
    const tk = cfg.tokens || {};
    Object.keys(tk).forEach((k) => {
      /* 字体是「直接用」而不是「给子元素继承变量」：风格表里字体是 !important 写死的，
         只有行内 !important 能压过它 */
      if (k === '--app-font') el.style.setProperty('font-family', tk[k], 'important');
      else el.style.setProperty(k, tk[k]);
      el._appTokens.push(k);
    });
  }

  function apply(el, viewId) {
    if (!el || !el.dataset) return;
    const appId = VP.appRegistry.appOf(viewId);
    if (!appId) return;
    el.dataset.app = appId;
    if (!booted) return;
    const cfg = cache[appId];
    const sk = cfg && cfg.base === 'app' ? skinOf(appId, cfg.skin) : null;
    if (sk) el.setAttribute('data-appskin', sk.id);
    else el.removeAttribute('data-appskin');
    applyTokens(el, cfg);
    syncCustom(appId, cfg, true);
  }

  async function boot() {
    injectBaseCss();
    const map = await VP.store.listAppBeauty();
    Object.keys(cache).forEach(k => delete cache[k]);
    Object.keys(map).forEach((id) => {
      cache[id] = map[id];
      if (map[id].css && map[id].css.enabled) syncCustom(id, map[id], true);
    });
    booted = true;
    /* 启动时可能已经有视图挂在页面上（重绘前），补一次 apply */
    const cur = document.querySelector('#content > .view');
    if (cur && VP.currentView) apply(cur, VP.currentView);
    return cache;
  }

  async function set(appId, patch) {
    const cfg = await VP.store.saveAppBeauty(appId, patch);
    cache[appId] = cfg;
    return cfg;
  }

  async function reset(appId) {
    const cfg = await VP.store.resetAppBeauty(appId);
    delete cache[appId];
    clearCustom(appId);
    const cur = document.querySelector('#content > .view');
    if (cur && VP.appRegistry.appOf(VP.currentView) === appId) apply(cur, VP.currentView);
    return cfg;
  }

  async function resetAll() {
    await VP.store.resetAllAppBeauty();
    Object.keys(cache).forEach((id) => { delete cache[id]; clearCustom(id); });
    const cur = document.querySelector('#content > .view');
    if (cur && VP.currentView) apply(cur, VP.currentView);
  }

  /* 运行中改配置：立即套到「当前正停留在该应用」的视图上 */
  async function refresh(appId) {
    const cur = document.querySelector('#content > .view');
    if (!cur) return;
    const curApp = VP.appRegistry.appOf(VP.currentView);
    if (curApp !== appId) return;
    if (!cache[appId]) cache[appId] = await VP.store.getAppBeauty(appId);
    apply(cur, VP.currentView);
  }

  /* 列表 / 详情页用的状态文案 */
  function stateOf(appId, cfg) {
    const c = cfg || cache[appId];
    if (!c) return { kind: 'theme', label: '跟随主题' };
    if (c.base === 'app') {
      const sk = skinOf(appId, c.skin);
      return { kind: 'skin', label: sk ? sk.name : '风格已失效' };
    }
    if (Object.keys(c.tokens || {}).length || (c.css && c.css.enabled)) return { kind: 'custom', label: '自定义' };
    return { kind: 'theme', label: '跟随主题' };
  }

  function countIndependent() {
    return Object.keys(cache).filter((id) => {
      const c = cache[id];
      if (!c) return false;
      if (c.base === 'app') return true;
      return !!(Object.keys(c.tokens || {}).length || (c.css && c.css.enabled));
    }).length;
  }

  /* 详情页预览用：取一套「当前生效」的变量（跟随主题时读 :root 实际计算值） */
  const PV_KEYS = ['--screen', '--card', '--line', '--ink', '--ink-2', '--bubble-me', '--bubble-ai',
    '--nav-bg', '--chat-bg', '--field', '--green', '--r-card', '--r-ctrl', '--radius-md', '--card-shadow'];
  function themeVars() {
    const cs = getComputedStyle(document.documentElement);
    const o = {};
    PV_KEYS.forEach((k) => {
      const v = cs.getPropertyValue(k).trim();
      if (v) o[k] = v;
    });
    return o;
  }
  function previewVars(appId, cfg, skinId) {
    const c = cfg || cache[appId] || { base: 'theme' };
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    let vars = themeVars();
    let fx = '';
    if (c.base === 'app') {
      const sk = skinId ? skinOf(appId, skinId) : skinOf(appId, c.skin);
      if (sk) {
        vars = Object.assign({}, themeVars(), sk.light, (dark && sk.dark) ? sk.dark : {});
        fx = sk.fx || '';
      }
    }
    /* 用户自定义 token 叠在最上面（预览与真实生效顺序一致） */
    if (c.custom && c.tokens) vars = Object.assign({}, vars, c.tokens);
    return { vars, fx };
  }

  return {
    PALETTES, SKINS, EXTRA, FX,
    TOKENS, RADIUS_PRESETS, FONTS, radiusKeyOf, fontKeyOf,
    skinsOf, skinOf, stateOf, countIndependent,
    apply, boot, refresh, set, reset, resetAll,
    previewVars, themeVars,
    customId: CUSTOM_ID, baseStyleId: BASE_STYLE_ID
  };
})();
