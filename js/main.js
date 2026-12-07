// ============================================================
//  《守桥》启动器
//  职责：尺寸/DPR 适配、输入接管、RAF 主循环、DOM 与游戏状态同步
// ============================================================

import { Camera } from './camera.js';
import { Sound } from './audio.js';
import { Game, STATE } from './game.js';
import { Renderer, TAG_COLOR } from './render.js';
import { CFG, isHordeWave, isBossWave, isEndless, isWordMode, findLevel, levelIndexOf, HEROES, HERO_KEY } from './config.js';
import { WORD_LOOKUP, WORD_BANKS, bankName } from './words-bank.js';
import { learnedList, wrongList, bookStats } from './wordbook.js';

// 错词本要显示释义：建一张 词 → 释义 的表（800 条，开机一次）
// 三套词库并集的查表（错词本按单词反查释义）
const CET4_LOOKUP = WORD_LOOKUP;
import { QUALITY } from './quality.js';
import { I18N } from './i18n.js';
import { CHANGELOG } from './changelog.js';
import { artLoad } from './art.js';

const $ = (id) => document.getElementById(id);

const el = {
  app: $('app'),
  canvas: $('game'),
  hudTop: $('hudTop'),
  hudMid: $('hudMid'),
  score: $('score'),
  waveLabel: $('waveLabel'),
  bestLabel: $('bestLabel'),
  tierLabel: $('tierLabel'),
  prepLabel: $('prepLabel'),
  gainToast: $('gainToast'),
  muteBtn: $('muteBtn'),
  startOverlay: $('startOverlay'),
  startBtn: $('startBtn'),
  startBest: $('startBest'),
  menuRole: $('menuRole'),
  menuLevel: $('menuLevel'),
  menuLevelNote: $('menuLevelNote'),
  guideOverlay: $('guideOverlay'),
  guideBtn: $('guideBtn'),
  guideClose: $('guideClose'),
  menuHint: $('menuHint'),
  langBtn: $('langBtn'),
  logBtn: $('logBtn'),
  logOverlay: $('logOverlay'),
  logList: $('logList'),
  logClose: $('logClose'),
  overOverlay: $('overOverlay'),
  overTitle: $('overTitle'),
  newBest: $('newBest'),
  overScore: $('overScore'),
  overBest: $('overBest'),
  overWave: $('overWave'),
  overKills: $('overKills'),
  overTier: $('overTier'),
  againBtn: $('againBtn'),
  clearOverlay: $('clearOverlay'),
  clearScore: $('clearScore'),
  clearKills: $('clearKills'),
  clearCombo: $('clearCombo'),
  clearTotal: $('clearTotal'),
  clearAgain: $('clearAgain'),
  clearMenu: $('clearMenu'),
  clearNext: $('clearNext'),
  clearTitle: $('clearTitle'),
  talkOverlay: $('talkOverlay'),
  talkPortrait: $('talkPortrait'),
  talkName: $('talkName'),
  talkText: $('talkText'),
  talkStamp: $('talkStamp'),
  talkMore: $('talkMore'),
  talkActions: $('talkActions'),
  talkStart: $('talkStart'),
  // 选关面板：第 1~4 关真能进，第 5 关分上下（特典关卡，敬请期待~），
  // 6~10 关的按钮已按用户 m14093 删掉；下面两个整行按钮是模式（无尽 / 单词）
  levelOverlay: $('levelOverlay'),
  levelGrid: $('levelGrid'),
  levelHint: $('levelHint'),
  levelClose: $('levelClose'),
  lv1: $('lv1'),
  lv2: $('lv2'),
  lv3: $('lv3'),
  lv4: $('lv4'),
  lv5a: $('lv5a'),
  lv5b: $('lv5b'),
  modeEndless: $('modeEndless'),
  modeWord: $('modeWord'),
  wordBookBtn: $('wordBookBtn'),
  wordBookBtnNote: $('wordBookBtnNote'),
  wordBookOverlay: $('wordBookOverlay'),
  wordBookClose: $('wordBookClose'),
  bookTabLearned: $('bookTabLearned'),
  bookTabWrong: $('bookTabWrong'),
  bookTabLearnedN: $('bookTabLearnedN'),
  bookTabWrongN: $('bookTabWrongN'),
  bookList: $('bookList'),
  wordBookHint: $('wordBookHint'),
  wordDoneEgg: $('wordDoneEgg'),
  wordDoneEggSub: $('wordDoneEggSub'),
  wordDoneBook: $('wordDoneBook'),
  wordDoneBookNote: $('wordDoneBookNote'),
  wordPickOverlay: $('wordPickOverlay'),
  wordPickClose: $('wordPickClose'),
  wordPickSub: $('wordPickSub'),
  wbCet4: $('wbCet4'),
  wbCet6: $('wbCet6'),
  wbKaoyan: $('wbKaoyan'),
  wc10: $('wc10'),
  wc30: $('wc30'),
  wc50: $('wc50'),
  wc100: $('wc100'),
  wcReview: $('wcReview'),
  wcWrong: $('wcWrong'),
  wcReviewN: $('wcReviewN'),
  wcWrongN: $('wcWrongN'),
  wordConfirmOverlay: $('wordConfirmOverlay'),
  wordConfirmTip: $('wordConfirmTip'),
  wordConfirmCard: $('wordConfirmCard'),
  wordConfirmGo: $('wordConfirmGo'),
  wordConfirmCancel: $('wordConfirmCancel'),
  wordWrongOverlay: $('wordWrongOverlay'),
  wordWrongRows: $('wordWrongRows'),
  wordWrongNext: $('wordWrongNext'),
  wordDoneOverlay: $('wordDoneOverlay'),
  wordDoneTotal: $('wordDoneTotal'),
  wordDoneRight: $('wordDoneRight'),
  wordDoneWrong: $('wordDoneWrong'),
  wordDoneAcc: $('wordDoneAcc'),
  wordDoneBest: $('wordDoneBest'),
  wordDoneTime: $('wordDoneTime'),
  wordDoneAgain: $('wordDoneAgain'),
  wordDoneMenu: $('wordDoneMenu'),
  // 角色面板（用户 m04749）：勇者 / 花仙子，只在第四关生效
  heroOverlay: $('heroOverlay'),
  heroGrid: $('heroGrid'),
  heroHint: $('heroHint'),
  heroClose: $('heroClose'),
  heroKnight: $('heroKnight'),
  heroFairy: $('heroFairy'),
  heroAuto: $('heroAuto'),
  // 局内左下角：返回主界面 / 暂停；以及暂停面板
  ingameBtns: $('ingameBtns'),
  backBtn: $('backBtn'),
  pauseBtn: $('pauseBtn'),
  pauseOverlay: $('pauseOverlay'),
  resumeBtn: $('resumeBtn'),
  pauseMenu: $('pauseMenu'),
  // 暂停面板上的音效自检那一行（用户说"经常没声音"，得让他能一眼看出是哪一种）
  audioState: $('audioState'),
};

// ---------------------------------------------------------
//  中英双语（用户 m02901）
//  按钮上永远写"另一种语言"：中文界面显示 English，英文界面显示 中文
// 【用户 m17062 更正】单词模式不再整局切中文/关翻译：
// 要"不翻译"的只有题面那部分 canvas 文字（英文单词 + 四个中文释义），
// 那几处已经直接用 ctx.__rawFillText 画了；界面语言照用户选的来。
function syncLangBtn() {
  if (!el.langBtn) return;
  el.langBtn.textContent = I18N.isEn() ? '中文' : 'English';
  el.langBtn.setAttribute('aria-label', I18N.isEn() ? '切换到中文' : 'Switch to English');
}

if (el.langBtn) {
  el.langBtn.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    I18N.toggle(); // set() 内部会重扫一遍 DOM
    syncLangBtn();
    document.documentElement.setAttribute('data-lang', I18N.isEn() ? 'en' : 'zh');
  });
}
document.documentElement.setAttribute('data-lang', I18N.isEn() ? 'en' : 'zh');

// ---------------------------------------------------------
//  核心对象
// ---------------------------------------------------------

const cam = new Camera();
const sfx = new Sound();
const game = new Game(cam, sfx);
const renderer = new Renderer(el.canvas, cam, game);

// ---------------------------------------------------------
//  尺寸适配
//  - 相机与渲染都用 CSS 像素坐标，渲染器内部再乘 dpr 到物理像素
//  - dpr 封顶 2：iPhone 是 3，按 3 渲染像素量是 2 倍时的 2.25 倍，
//    而本游戏全是矢量图，2 倍已经很干净，能省一大截填充率
// ---------------------------------------------------------

const MUTE_KEY = 'hold-the-bridge:muted';

function measureTopHud() {
  // canvas 上画的心形血量要排在 DOM 顶部 HUD 的正下方，所以量出来交给渲染器
  const r = el.hudTop.getBoundingClientRect();
  renderer.safeTop = Math.round(r.bottom) + 4;
  // 【用户 m12944】iPhone 刘海屏底部还有一条安全区，大招按钮要跟着往上让
  const probe = document.getElementById('sabProbe');
  renderer.safeBottom = probe ? Math.round(probe.getBoundingClientRect().height) : 0;
}

/**
 * 【用户 m12944】微信 iPhone：空袭/大招按钮"下沉错位"，点了没反应。
 * 原因是微信内置浏览器不认 dvh，退回 100vh 时拿到的是地址栏收起后的大视口，
 * 画布比肉眼可见的区域高一截，右下角那个圈就被顶到底边外面去了。
 * 这里把 visualViewport（真正的可视高度）写进 --app-h，CSS 直接用它。
 */
function syncViewportHeight() {
  if (typeof document === 'undefined') return;
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  const base = (vv && vv.height) || (typeof window !== 'undefined' ? window.innerHeight : 0);
  let h = Math.round(base || 0);
  if (!(h > 0)) return;
  // 微信里地址栏弹出/收起时 visualViewport 会先报一个中间值，抖动一两帧再稳定；
  // 差 1~2px 不必重排（省一次 resize 引发的 canvas 重设）。
  if (Math.abs(h - syncViewportHeight.last) < 2) return;
  syncViewportHeight.last = h;
  document.documentElement.style.setProperty('--app-h', `${h}px`);
}
syncViewportHeight.last = 0;

function fit() {
  syncViewportHeight();
  const w = Math.max(1, el.app.clientWidth || window.innerWidth);
  const h = Math.max(1, el.app.clientHeight || window.innerHeight);
  // 【用户 m02901】DPR 上限跟画质档走：真机上"全屏半透明叠好几层"是填充率大头，
  // 2 → 1.5 就少画 44% 的像素。档位由 QUALITY 盯着真实帧时间自动调。
  const dpr = Math.min(window.devicePixelRatio || 1, QUALITY.prop.dpr);
  cam.resize(w, h);
  renderer.resize(w, h, dpr);
  measureTopHud();
}

let fitPending = false;
function scheduleFit() {
  if (fitPending) return;
  fitPending = true;
  requestAnimationFrame(() => {
    fitPending = false;
    fit();
    // 【2026-11-24】resize 会把 canvas 的 width 重新赋值 = **清空整张画布**。
    // 如果这一帧刚好没有别的绘制（比如页面切换 / 玩家停手），
    // 屏幕上就是一片黑 —— 用户报的"进去到处都是空白"有一半是这个窗口。
    // 所以 fit 完立刻补一帧，保证任何一次重排都不会留下一张空画布。
    repaintNow();
  });
}

/** 同步补一帧（不推进世界，dt=0）；失败也不能把主循环带崩 */
function repaintNow() {
  try {
    if (game.state === STATE.START) return; // 首页归主循环画，别抢
    renderer.draw(game, 0);
  } catch (_) {}
}

// ---------------------------------------------------------
//  输入
//  用 Pointer Events（iOS 13+ Safari 全支持），比 touch 更省心；
//  配合 CSS 的 touch-action:none，不会触发双击缩放和橡皮筋
// ---------------------------------------------------------

let activePointer = null;

function canvasX(e) {
  const r = el.canvas.getBoundingClientRect();
  return e.clientX - r.left;
}

function canvasY(e) {
  const r = el.canvas.getBoundingClientRect();
  return e.clientY - r.top;
}

el.canvas.addEventListener('pointerdown', (e) => {
  // 遮罩打开时不接受拖动
  if (game.state !== STATE.PREP && game.state !== STATE.FIGHT) return;
  sfx.unlock();

  // 先判右下角的空袭按钮：命中就不算走位拖动。
  // 判定半径在渲染器里比画出来的圆大一圈（手指比鼠标粗）。
  // 注意这一判要放在 activePointer 检查之前：手机上是"一根手指一直按着走位"，
  // 这时候只能用另一根手指去点空袭；被 activePointer 挡住的话就永远点不出来。
  const bx = canvasX(e);
  const by = canvasY(e);
  // 【用户 m16141】单词模式：点四张中文卡，别的（走位、技能）一概不动
  if (isWordMode()) {
    const cards = renderer.wordCards || [];
    for (const c of cards) {
      if (bx >= c.x && bx <= c.x + c.w && by >= c.y && by <= c.y + c.h) {
        if (game.pickWord(c.i)) e.preventDefault();
        return;
      }
    }
    return;
  }
  // 【用户 m14093】无尽模式：右下角竖着四个技能键，谁被打中就放哪一个
  // （四个共享同一圈充能，canStrike 为假时四个一起按不动）。
  const sbs = renderer.strikeBtns;
  if (sbs && sbs.length) {
    for (const b of sbs) {
      if (Math.hypot(bx - b.x, by - b.y) <= b.r) {
        if (game.triggerSkill(b.id)) {
          e.preventDefault();
          return;
        }
        return; // 没充能：这一下就当点在按钮上，别让走位接手
      }
    }
  }
  const sb = renderer.strikeBtn;
  if (sb && game.canStrike() && Math.hypot(bx - sb.x, by - sb.y) <= sb.r) {
    if (game.triggerStrike()) {
      e.preventDefault();
      return;
    }
  }

  if (activePointer !== null) return;
  activePointer = e.pointerId;
  try { el.canvas.setPointerCapture(e.pointerId); } catch (_) {}
  game.pointerDown(bx, by);
  e.preventDefault();
}, { passive: false });

el.canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== activePointer) return;
  game.pointerMove(canvasX(e), canvasY(e));
  e.preventDefault();
}, { passive: false });

function endPointer(e) {
  if (e.pointerId !== activePointer) return;
  activePointer = null;
  game.pointerUp();
}

el.canvas.addEventListener('pointerup', endPointer);
el.canvas.addEventListener('pointercancel', endPointer);
el.canvas.addEventListener('lostpointercapture', endPointer);

// 双指缩放 / 双击放大 / 长按菜单 全部掐掉
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('gesturechange', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => {
  if (e.touches.length > 1) e.preventDefault();
}, { passive: false });
el.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

/** 绑定"按下即响应"的点击（比 click 快，且不会触发 iOS 的延迟） */
function onTap(node, fn) {
  // 用 -Infinity 而不是 0：performance.now() 在页面刚打开时接近 0，
  // 初始值若为 0 会把加载后 300ms 内的第一次点击吞掉
  let last = -Infinity;
  node.addEventListener('pointerdown', (e) => {
    const now = performance.now();
    if (now - last < 300) return;
    last = now;
    e.preventDefault();
    e.stopPropagation();
    fn(e);
  }, { passive: false });
}

// 点一下就收起来的面板（选关、暂停、主界面）有个坑：pointerdown 里把面板 display:none
// 之后，手指抬起时浏览器还会补一个 click —— 这时候面板已经不在，click 就落到下面那层
// 的元素上。用户实测：选关面板的「返回」正好压在首页那条文字上，于是点返回却跳走了。
// 所以凡是"按下就收面板"的按钮，收完顺手把这 500ms 内的 click 吞掉。
let swallowClickUntil = 0;
function guardClick() {
  swallowClickUntil = performance.now() + 500;
}
document.addEventListener(
  'click',
  (e) => {
    if (performance.now() < swallowClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  },
  true
);

// 开始：只认「开 始 挑 战」这一个按钮。
// 用户 m03061 反馈：整块遮罩"按下即开局"会导致随手双击屏幕就进游戏
// （想点四个入口却点偏、想点使用说明却点歪，全都直接开局）。
// 所以遮罩空白处不再响应，只有按钮算。
function startGame() {
  sfx.unlock();
  sfx.uiClick();
  hideGuide();
  game.newRun(0); // 主界面的「开始挑战」永远从第一关开始
}
onTap(el.startBtn, startGame);

// ---- 三关的进场对话 ----
// 用户 m01451：进第二关要有一段简短对话（英雄报告城市守住了 → 说明海洋还有僵尸威胁）。
// 用户 m02771：第三关是植物大战僵尸，开场必须是戴夫那句「歪比巴布」。
// 用户 m02399：① 每句都标"谁在说"，头像跟着说话人换（以前一整段只有一个头像，
//   司令说话时却挂着英雄的照片，看着莫名其妙）；② 补上第一关的交代，
//   让三关在剧情上接得上：守桥 → 城市保住了但海里爬上来 → 桥面长草、僵王来了；
//   ③ 每段的最后一句都把"要干什么"讲清楚。
// 头像文件在 hold-the-bridge/img/portrait-*.png（viz/portraits.mjs 生成）。
const TALKS = {
  city: {
    start: '守 住 大 桥 ！',
    lines: [
      { p: 'cmd', who: '司 令', text: '这座桥是城里最后一条退路。桥断了，后面的人一个都走不掉。' },
      { p: 'hero', who: '英 雄', text: '明白。给我弹药和路障，我站在桥头。' },
      { p: 'cmd', who: '司 令', text: '它们会一波接一波地来，最后那只是大家伙。守满 15 波 —— 一秒都别退。' },
    ],
  },
  ocean: {
    start: '疯 狂 水 世 界 · 启 动 ！',
    lines: [
      { p: 'uncle', who: '大 叔', text: '报告司令 —— 城市守住了，桥还在我们手里，清理已经收尾。' },
      { p: 'cmd', who: '司 令', text: '干得好。可海面不太平：声呐里全是心跳，它们从水里爬上来了。' },
      { p: 'uncle', who: '大 叔', text: '……那就下水。把我的鱼叉枪修好，码头就交给我。' },
    ],
  },
  dave: {
    start: '好 了 · 开 打 ！',
    lines: [
      { p: 'dave', who: '戴 夫', text: '歪比巴布！！……咳，我是说：歪、比、巴、布。' },
      { p: 'dave', who: '戴 夫', text: '看见没？桥面已经全是草坪了。草坪 + 僵尸 = 热闹，你懂我意思吧。' },
      { p: 'dave', who: '戴 夫', text: '甭慌 —— 你有豌豆，天上掉的阳光记得捡，攒满了扔樱桃。' },
    ],
  },
  // 【用户 m04749】第四关「穿越异世界」的开场：哥布林袭击村庄 → 勇者前去清剿。
  // 【用户 m06012】说话人不再用"村长"这张手绘头像（和用户给的立绘放一起太丑），
  // 改成 p: 'self'（玩家当前选的角色）/ p: 'ally'（另一个伙伴）——
  // 立绘直接用用户给的全身图裁出来的头肩像，谁上场头像就是谁。台词写成中性的，
  // 换成花仙子当主角时也不会出戏。
  fantasy: {
    start: '出 发 · 清 剿 ！',
    lines: [
      { p: 'ally', who: 'ally', text: '哥布林天刚亮就冲进村子了 —— 牲口全被赶走，麦田也点了火。' },
      { p: 'self', who: 'self', text: '先把大伙撤进教堂。剩下的交给我，一步都不退。' },
      { p: 'ally', who: 'ally', text: '往东就是它们的巢穴……听说那头恶龙也醒了，会喷火，还会召哥布林。' },
    ],
  },
};
let talkSet = TALKS.city;
let talkIdx = 0;
let portraitKey = ''; // 当前 <img> 里是哪张立绘（避免重复写 src 触发重新解码）

// ---------------------------------------------------------
// 【用户 m04749】"对话头像需要等一会才能加载出来"
// 原来立绘是在 renderTalk() 里才第一次设 src —— 图就在那一刻才去
// 取文件 + 解码（手机上尤其明显：对话弹出来先是一个空框，过一会儿才出人）。
// 现在启动时就把所有出场过的立绘预热好，再进对话就是"插上就有"。
// 名单从 TALKS 里自动收集（以后加说话人不用记得改这里）。
// ---------------------------------------------------------
const PORTRAIT_KEYS = (() => {
  const set = new Set(['hero', 'knight', 'fairy']); // 第四关两个角色（用户给的立绘）
  for (const t of Object.values(TALKS)) {
    for (const l of t.lines || []) {
      if (l.p === 'self' || l.p === 'ally') continue; // 运行时才决定是谁，两张都预热了
      set.add(l.p || 'hero');
    }
  }
  return [...set];
})();
// 【用户 m08343】两张第四关头肩立绘换 webp（220KB→37KB、239KB→36KB），
// 老的四张（hero/cmd/dave/uncle）本来就是 40KB 左右，没必要动。
const WEBP_PORTRAITS = { knight: 1, fairy: 1 };
const portraitSrc = (p) => `./img/portrait-${p}.${WEBP_PORTRAITS[p] ? 'webp' : 'png'}`;

// 头肩像不再单独预热：loadBootPack() 已经把这批 URL 统一下完并解码，
// 再起一份 requestIdleCallback 只会把同一张图重复解码一遍。

// ---------------------------------------------------------
// 启动资源包（后台下载，不挡首屏）
//   【用户 m06896】原设计是"加载页真的在等资源下完"；本次要求 3s 内能加载完
//   就不显示加载动画。实测首屏包（小卡图 130KB + 对话头肩像 243KB + 字体 187KB）
//   线上并行 1.26s 到齐，所以改成：首屏立刻可交互，资源后台下；
//   只有超过 BOOT_SLOW_MS 仍未下完，才把加载页露出来兜底。
//   第四关全身立绘依旧不在首屏等，仍由 warmHeroArt / LEVEL_ART 管。
// ---------------------------------------------------------
const BOOT_SLOW_MS = 3000;
const BOOT_HARD_MS = 12000; // 资源包万一卡住，也不能把玩家按在加载页上
let bootClosed = false;
let bootPackPromise = null;
let bootProgress = 0;      // 首屏资源包真实完成量（0..1），加载页露出时用它定进度条

/**
 * 一张图：取文件 + 解码都做完才算完。
 * 统一走 js/art.js 的共享缓存 —— 加载页解码过的那张 Image 会被渲染层直接拿去用，
 * 不再"缓存命中也要重新解码一次"。9s 兜底，单张卡住不拖累整包。
 * @returns {Promise<Image|null>} 成功给 Image，失败给 null（调用方可以据此重试）
 */
function preloadImage(url) {
  return artLoad(url, { tries: 2, timeout: 9000 });
}

/** 字体：document.fonts.load 会真的去取 woff2；3s 拿不到就用回退字体（swap），
 *  别让一个字体请求把整个资源包卡死 */
function fontTask() {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  const done = () => Promise.resolve();
  let p;
  if (typeof document.fonts.load === 'function') {
    p = Promise.resolve(document.fonts.load('1em "Smiley Sans"'))
      .then(() => (document.fonts.ready || done()))
      .catch(done);
  } else {
    p = Promise.resolve(document.fonts.ready || done()).catch(done);
  }
  return Promise.race([p, new Promise((res) => setTimeout(res, 3000))]);
}

/** 首屏加载页的进度条：只读真实完成量。
 *  2026-11-24 之前 `#bootBar` 的宽度没有任何代码推进 —— 一旦慢网露出加载页，
 *  玩家看到的就是一条永远停在 8% 的死条（比没有进度条更像卡死）。 */
function setBootBar(f) {
  bootProgress = Math.min(1, Math.max(0, f || 0));
  const bar = document.getElementById('bootBar');
  if (!bar) return;
  bar.style.width = (8 + 90 * bootProgress).toFixed(1) + '%';
}

/** 开局资源包：后台下完对话头像与字体；角色卡图走 heroPanelCardsReady 单独就绪。
 *  两者共用同一个 Promise，不会把同一张图下载 / 解码两遍。
 *  @param onProgress 可选，每完成一项回调一次（0..1），只对第一次调用有意义 */
function loadBootPack(onProgress) {
  if (bootPackPromise) return bootPackPromise;
  if (typeof Image === 'undefined') { // 冒烟测试的桩环境
    bootPackPromise = Promise.resolve();
    return bootPackPromise;
  }
  const seen = new Set();
  for (const img of heroPanelImgs()) {
    const u = img.getAttribute('data-src') || img.getAttribute('src');
    if (u) seen.add(u);
  }
  const tasks = [heroPanelCardsReady()];
  for (const p of PORTRAIT_KEYS) {
    const u = portraitSrc(p);
    if (!seen.has(u)) { seen.add(u); tasks.push(preloadImage(u)); }
  }
  for (const u of HERO_PANEL_ART) {
    if (!seen.has(u)) { seen.add(u); tasks.push(preloadImage(u)); }
  }
  tasks.push(fontTask());
  let done = 0;
  const bump = () => {
    done += 1;
    if (onProgress) onProgress(done / tasks.length);
  };
  bootPackPromise = Promise.all(tasks.map((t) => Promise.resolve(t).then(
    (v) => { bump(); return v; },
    (e) => { bump(); return e; }, // 单张失败不拖累整包，进度照样往前走
  )));
  return bootPackPromise;
}

function closeBoot() {
  if (bootClosed) return;
  bootClosed = true;
  // 给自动化留个数：页面自己的时钟才准
  try {
    if (!window.__HBT_BOOT_MS) window.__HBT_BOOT_MS = Math.round(performance.now());
  } catch (_) { /* 无 window 的桩环境 */ }
  const el = document.getElementById('bootOverlay');
  if (!el) return;
  el.classList.add('done');
  // 节点保留（用户 m13363 的那层 DOM 只有这一处），不再被其他流程复用 ——
  // 2026-11-24 起进关卡 / 角色面板都不盖加载页了（用户："加载页不要滥用"）。
}

/** 启动：3s 内下完就完全不显示加载页；真慢才露出来，点一下可提前收掉。 */
function runBootLoader() {
  const el = document.getElementById('bootOverlay');
  if (!el) return;
  if (typeof requestAnimationFrame !== 'function') {
    el.classList.add('done');
    if (el.parentNode) el.parentNode.removeChild(el);
    bootClosed = true;
    return;
  }
  const slowTimer = setTimeout(() => {
    // 只有还停在首页才盖；玩家已经开打就别突然挡一层
    if (game.state === STATE.START) {
      el.style.display = 'flex';
      setBootBar(bootProgress);
    }
  }, BOOT_SLOW_MS);
  el.addEventListener('pointerdown', closeBoot);
  const hardTimer = setTimeout(closeBoot, BOOT_HARD_MS);
  // 先让首帧画出来再抢带宽；同时避开 heroPanelCardsReady 里那些变量的 TDZ
  //（定义在文件后面，同步调用会在模块还没执行完时踩 ReferenceError）
  requestAnimationFrame(() => {
    setBootBar(0);
    loadBootPack(setBootBar)
      .then(() => {
        clearTimeout(slowTimer);
        clearTimeout(hardTimer);
        setBootBar(1);
        closeBoot();
      });
  });
}

// 第四关的全身立绘（两张共 ~800KB）只在"真的要打那关"时才取：
// 对话一弹出来就开始预热，等玩家读完三句点「出 发」时图早就到了，
// 开打不会出现"先一个手绘小人、过一会才换成立绘"。
let warmHeroArtKey = '';
function warmHeroArt(id) {
  const key = id === 'fairy' ? 'fairy' : 'knight';
  if (warmHeroArtKey === key) return;
  warmHeroArtKey = key;
  if (typeof Image === 'undefined') return; // 冒烟测试的桩环境没有 Image
  // 走共享缓存：预热解出来的图，渲染层的 _heroArt 能同步拿走 ——
  // 以前这里自己 new 一张，等于白解码，进关卡还得再解一遍。
  for (const u of HERO_ART[key] || [`./img/hero-${key}.webp`]) artLoad(u);
}

// ---------------------------------------------------------
// 【用户 m07770】"进页面或关卡前先进入加载页面后台加载需要的资源"
//   这张表的定位在 2026-11-24 变过一次，别再按旧注释理解：
//   - 不再"进关卡前盖一层加载页等它下完"（用户："加载页不要滥用"、"老是重试"）；
//   - 现在它是**菜单期预取清单**：选关 / 挑角色的那几秒把图悄悄取回共享缓存，
//     进关卡时同帧开门；图万一没到也只是先画手绘兜底，下一帧自动换上。
//   第四关那两张全身立绘共 ~1.7MB，所以仍然只在真的要打那关时才取。
// ---------------------------------------------------------
const LEVEL_ART = {
  fantasy: [
    './img/hero-knight.webp',
    './img/hero-fairy.webp',
    // 【用户 m09695 翅膀扇动】花仙子的立绘拆成「身体 + 翅膀」两层，翅膀要单独绕翅根转
    './img/hero-fairy-body.webp',
    './img/hero-fairy-wings.webp',
    './img/portrait-knight.webp',
    './img/portrait-fairy.webp',
  ],
};

// 勇者 / 花仙子从 m12944 起四关都能用 —— 所以**不能只在第四关预载**。
// 以前只有 fantasy 皮肤才等贴图，选了花仙子去打第 1~3 关就是"人先到、图后到"，
// 慢机上要等两三秒才换过来。这张表按角色列出，startLevel 里按当前选择合并。
const HERO_ART = {
  knight: ['./img/hero-knight.webp'],
  // 花仙子是三层：整图（兜底）+ 身体 + 翅膀（分层扇动）
  fairy: ['./img/hero-fairy.webp', './img/hero-fairy-body.webp', './img/hero-fairy-wings.webp'],
};

/**
 * 开局入口。
 *
 * 原则（2026-11-24 用户："加载动画的本质是隐藏贴图的加载时间，给玩家平滑过渡"）：
 *   1) 贴图在**菜单期**就取好（prefetchHeroArt）—— 这才是"隐藏加载时间"；
 *   2) 进门本身不等图，一帧都不拖：点下去就是新关卡，绝不会被挡在门外；
 *   3) 万一图还没到，就多画几帧手绘兜底，图到了下一帧自然换过来；
 *   4) 渲染层保证"没就绪的图不烘焙"（art.js 的 READY_DELAY + _heroBake 连烘两次），
 *      所以兜底之后**不会**出现"人物变成空白"那种永久损伤。
 */
function startLevel(idx) {
  const lv = (CFG.levels && CFG.levels[idx]) || {};
  const urls = [...((lv.skin && LEVEL_ART[lv.skin]) || [])];
  // 花仙子 / 勇者可能在任意一关出场；「默认」只有第四关画勇者
  const picked = (game.heroId === 'fairy' || game.heroId === 'knight')
    ? game.heroId
    : (lv.skin === 'fantasy' ? 'knight' : '');
  if (picked && HERO_ART[picked]) urls.push(...HERO_ART[picked]);
  // 后台取（artLoad 自带去重与重试）——已经取过的会立刻命中
  for (const u of new Set(urls)) artLoad(u);
  game.beginLevel(idx);
}

// 告诉 js/failsafe.js（普通脚本，先于本模块执行）「模块已经跑起来了」——
// 否则 5 秒后它会以为脚本死了，盖上一层"资源没加载完"（慢机首开就会误弹）。
try { window.__HBT_READY = true; } catch (_) { /* 桩环境 */ }

// 立刻开始等（外壳已经由 Service Worker 缓存优先返回了，这里主要是几张立绘）
runBootLoader();

// 调试/截图：?lv=N 自动点进第 N 关（0 基），走**真实**的 startLevel 路径。
// 存在的理由：headless 里没法点按钮，而"进门那一瞬间画面是不是空的"只能这样复现。
try {
  if (typeof location !== 'undefined') {
    const lvq = new URLSearchParams(location.search).get('lv');
    if (lvq != null) {
      const n = Math.max(0, Math.min(CFG.levels.length - 1, parseInt(lvq, 10) || 0));
      setTimeout(() => startLevel(n), 900);
    }
  }
} catch (_) { /* 桩环境 */ }

function renderTalk() {
  const lines = talkSet.lines;
  const line = lines[Math.min(talkIdx, lines.length - 1)];
  // 【用户 m06012】说话人可以是 'self'（玩家当前选的角色）或 'ally'（另一个伙伴），
  // 这样第四关的对话头像就是用户给的立绘，谁上场就是谁。
  const heroId = (game.heroId === 'fairy') ? 'fairy' : 'knight';
  const otherId = heroId === 'fairy' ? 'knight' : 'fairy';
  const heroName = (HEROES.find((h) => h.id === heroId) || HEROES[0]).name;
  const otherName = (HEROES.find((h) => h.id === otherId) || HEROES[0]).name;
  const who = (p) => (p === 'self' ? heroName : p === 'ally' ? otherName : p);
  const portrait = (p) => (p === 'self' ? heroId : p === 'ally' ? otherId : (p || 'hero'));
  // 【用户 m06896】第四关的全身立绘在对话这一屏预热：等玩家读完三句，
  // 开打时贴图已经在缓存里，不会出现"先手绘小人、随后忽然换人"的跳变。
  if (CFG.level && CFG.level.skin === 'fantasy') warmHeroArt(heroId);
  setText(el.talkName, 'tkN', who(line.who));
  setText(el.talkText, 'tkT', line.text);
  setText(el.talkStamp, 'tkS', `${String(Math.min(talkIdx + 1, lines.length)).padStart(2, '0')} / 0${lines.length}`);
  setText(el.talkStart, 'tkStart', talkSet.start);
  // 【用户 m02399】头像跟着说话人换（每个说话人一张立绘）
  // 【用户 m04749】说话人没变就别再写 src：重复赋值会让浏览器重新解码一遍
  if (el.talkPortrait) {
    const p = portrait(line.p);
    if (portraitKey !== p) {
      portraitKey = p;
      el.talkPortrait.src = portraitSrc(p);
    }
    el.talkPortrait.alt = who(line.who);
  }
  const done = talkIdx >= lines.length;
  el.talkMore.classList.toggle('hidden', done);
  el.talkActions.classList.toggle('show', done);
}

function talkNext() {
  if (talkIdx >= talkSet.lines.length) return; // 翻完了，后面的按钮自己接事件
  sfx.unlock();
  sfx.uiClick();
  talkIdx += 1;
  renderTalk();
}
onTap(el.talkOverlay, talkNext);

// 进场对话只有一个按钮（用户 m02264：进了第二关的对话就只留「疯狂水世界 · 启动！」）
onTap(el.talkStart, (e) => {
  e.stopPropagation();
  sfx.uiClick();
  game.releaseTalk();
});

// ---- 使用说明弹窗 ----
// 第一次进来自动弹一次（本地记一笔），之后只能从首页的「使用说明」按钮打开
const GUIDE_KEY = 'hold-the-bridge:guide';

function showGuide() {
  el.guideOverlay.classList.add('show');
  try { localStorage.setItem(GUIDE_KEY, '1'); } catch (_) {}
}

function hideGuide() {
  el.guideOverlay.classList.remove('show');
}

onTap(el.guideBtn, () => {
  sfx.unlock();
  sfx.uiClick();
  showGuide();
});
onTap(el.guideClose, () => {
  sfx.uiClick();
  hideGuide();
});

// ---- 更新说明弹窗（用户 m04486：版本号左边的那个小按钮） ----
// 条目写在 js/changelog.js，这里只管排序和渲染。
// 排序按日期倒序 —— 打开第一眼看到的就是最新那条。
// 写进去的是纯中文文本节点，界面上的字典机制会照当前语言翻成英文，
// 所以新增条目时要一起往 js/i18n.js 的 EN 表补英文（否则守卫会红）。
function logTime(row) {
  // 'YY/MM/DD' → 可直接比大小的数字；格式不对的条目排到最后（不丢弃，免得"写了却看不到"）
  const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(String(row.date || ''));
  return m ? (+m[1]) * 10000 + (+m[2]) * 100 + (+m[3]) : -1;
}

function renderChangelog() {
  if (!el.logList) return;
  el.logList.textContent = '';
  for (const row of CHANGELOG.slice().sort((a, b) => logTime(b) - logTime(a))) {
    const card = document.createElement('div');
    card.className = 'log-item';
    const head = document.createElement('div');
    head.className = 'log-head';
    const date = document.createElement('span');
    date.className = 'log-date';
    date.textContent = row.date;
    const ver = document.createElement('span');
    ver.className = 'log-ver';
    ver.textContent = `v${row.version}`;
    head.appendChild(date);
    head.appendChild(ver);
    card.appendChild(head);
    // 【用户 m17134】条目分组：新增 / 优化 / 修复 三段，顺序固定
    const GROUP_TITLE = { new: '新增', polish: '优化', fix: '修复' };
    const groups = row.groups && row.groups.length
      ? row.groups
      : [{ k: 'new', items: row.items || [] }];
    for (const g of groups) {
      const items = (g.items || []).filter(Boolean);
      if (!items.length) continue;
      const gh = document.createElement('div');
      gh.className = `log-group log-group-${g.k}`;
      const gd = document.createElement('i');
      gd.className = 'log-dot';
      const gt = document.createElement('span');
      gt.className = 'log-glabel';
      gt.textContent = GROUP_TITLE[g.k] || '新增';
      gh.appendChild(gd);
      gh.appendChild(gt);
      card.appendChild(gh);
      const ul = document.createElement('ul');
      ul.className = 'log-ul';
      for (const line of items) {
        const li = document.createElement('li');
        li.textContent = line;
        ul.appendChild(li);
      }
      card.appendChild(ul);
    }
    // 【用户 m10949】更新预告单独一行 + 「即将上线」小标签（方案 B）。
    // 文案照样是纯中文文本节点，由界面字典翻成英文，所以 EN 表里要有对应键。
    if (row.preview) {
      const pv = document.createElement('div');
      pv.className = 'log-preview';
      const badge = document.createElement('span');
      badge.className = 'log-badge';
      badge.textContent = '更新预告';
      const txt = document.createElement('span');
      txt.className = 'log-preview-txt';
      txt.textContent = row.preview;
      pv.appendChild(badge);
      pv.appendChild(txt);
      card.appendChild(pv);
    }
    el.logList.appendChild(card);
  }
}

function showLog() {
  renderChangelog();
  el.logOverlay.classList.add('show');
}

function hideLog() {
  el.logOverlay.classList.remove('show');
}

// 先在页面上放好（不显示），这样 MutationObserver 有机会把它们翻成当前语言
renderChangelog();

onTap(el.logBtn, () => {
  sfx.unlock();
  sfx.uiClick();
  showLog();
});
onTap(el.logClose, () => {
  sfx.uiClick();
  hideLog();
});

// 三条命没了不能一点就重开（玩家可能正在猛戳屏幕走位）
let overAt = 0;
let clearAt = 0;
onTap(el.againBtn, () => {
  if (performance.now() - overAt < 600) return;
  sfx.uiClick();
  game.newRun();
});

// 通关结算：同样留 600ms 缓冲（最后一波刚清完玩家手还在屏幕上）
onTap(el.clearAgain, () => {
  if (performance.now() - clearAt < 600) return;
  sfx.uiClick();
  game.newRun(); // 不带参数 = 重打刚打完的这一关（第二关通关后也重打第二关）
});
onTap(el.clearMenu, () => {
  if (performance.now() - clearAt < 600) return;
  sfx.uiClick();
  game.backToMenu();
});
// 「下一关 →」：按 lastReward 给的下一关 id 进场（有进场对话的会先停在对话）
onTap(el.clearNext, () => {
  if (performance.now() - clearAt < 600) return;
  const nextId = (game.lastReward && game.lastReward.nextLevel) || 0;
  if (!nextId) return;
  sfx.uiClick();
  startLevel(levelIndexOf(nextId));
});

// ---- 主界面四个入口 ----
// 「角色」已经接好了（用户 m04749）；武器 / 商店还是占位提示。
const MENU_ENTRIES = [
];
for (const [node, name] of MENU_ENTRIES) {
  onTap(node, (e) => {
    sfx.unlock();
    sfx.uiClick();
    // 提示词给到"未实装"，而且不能只靠 #gainToast —— 它在画布 HUD 层，
    // 被开始遮罩压着看不见，玩家点了会以为按钮坏了。
    const tip = `${name} · 该功能未实装`;
    showHint(tip, '#7df9ff');
    setText(el.menuHint, 'menuHint', tip);
    el.menuHint.classList.add('show');
    e.stopPropagation();
  });
}

// ---- 角色面板（首页「角色」入口，用户 m04749）----
// 默认「勇者」，可换「花仙子」（免费解锁）。两个角色**只在第四关生效**，
// 前三关保持原来的主角 —— 选择存在 localStorage 的 HERO_KEY 里。
function loadHero() {
  let id = '';
  try { id = localStorage.getItem(HERO_KEY) || ''; } catch (_) {}
  // 调试/截图：?hero=fairy 直接指定上场角色（只影响本次，不写存档）。
  // 没有这条时，headless 里永远拿不到"花仙子在场"，蝴蝶和花环就只能靠人眼看。
  try {
    const q = new URLSearchParams(location.search).get('hero');
    if (q && HEROES.some((h) => h.id === q)) id = q;
  } catch (_) {}
  // 【用户 m12944】不合法（含"从来没选过"）就落到「默认」：每关原本的主角
  if (!HEROES.some((h) => h.id === id)) id = 'auto';
  game.heroId = id;
}

const HERO_PANEL_ART = [
  // 【用户 m12944】面板只放**小卡片图**（330/360 宽的 webp，共 130KB）：
  // 原来这里挂的是 640×960 和 1024×1536 的原图（1.7MB，花仙子那张解码要 4.7MB 内存），
  // 微信里点开角色面板要等它解码，花仙子最明显。大图仍然留给第四关的战场立绘。
  './img/hero-knight-card.webp',
  './img/hero-fairy-card.webp',
  './img/portrait-knight.webp',
  './img/portrait-fairy.webp',
];
// 角色面板的就绪状态单独跟踪（见下面的 heroPanelCardsReady）：
// 只等面板那两张卡图，不跟字体 / 对话头像的整包绑在一起。
let heroPanelReady = false;
let heroPanelPromise = null;

/**
 * 【用户 m08143】角色面板的体感问题：点开先看到加载页，加载页收掉后又是主页，
 * 过几秒面板才冒出来，而且两张立绘还是"从上往下刷"。
 *
 * ★ 2026-11-24 起这个面板**不再盖任何加载页**（用户："加载页不要滥用"）：
 *   面板先摆好，卡图在后台取，到了直接画上去；没到就是卡片底色。
 *   这里保留的只是一个"卡图就绪"的信号，给启动资源包统计用。
 */
function panelImgReady(img) {
  if (!img) return Promise.resolve();
  if (!img.getAttribute('src') && img.getAttribute('data-src')) img.setAttribute('src', img.getAttribute('data-src'));
  if (typeof Image === 'undefined' || typeof img.decode !== 'function') return Promise.resolve();
  // decode() 自带「等加载 + 解码」语义，不用自己挂 load 监听：
  // 缓存命中时 load 事件可能在挂监听前就派发，Promise 会一直卡到超时才 resolve。
  // 3s 兜底：图坏了也不能把玩家按在加载页上（原来是 9s）。
  return Promise.race([
    img.decode().catch(() => {}),
    new Promise((res) => setTimeout(res, 3000)),
  ]);
}

/** 面板里那两张全身立绘的 <img>（冒烟测试的 DOM 桩没有 querySelectorAll，要容错） */
function heroPanelImgs() {
  if (typeof document.querySelectorAll !== 'function') return [];
  return Array.prototype.slice.call(document.querySelectorAll('.lv.hero .hero-art img'));
}

/**
 * 角色面板只等自己那两张卡图解码完。
 * 【本次修复】原来 openHeroes() 等的是整个 loadBootPack()（含字体 3s 超时、
 * 6 张对话头像），任一项慢就把面板拖住 —— 这就是「每次开角色页都要等很久」。
 * 两张卡图共 135KB，启动后台就开始解码，玩家点到时通常已经 ready。
 */
function heroPanelCardsReady() {
  if (heroPanelPromise) return heroPanelPromise;
  if (typeof Image === 'undefined') { // 冒烟测试的桩环境
    heroPanelReady = true;
    heroPanelPromise = Promise.resolve();
    return heroPanelPromise;
  }
  heroPanelPromise = Promise.all(heroPanelImgs().map(panelImgReady))
    .then(() => { heroPanelReady = true; });
  return heroPanelPromise;
}

function openHeroes() {
  // 面板先摆好（图到了就画上去，没到就是卡片底色 —— 不为两张卡图盖一层加载页）
  heroPanelShow();
  heroPanelCardsReady();
}

function heroPanelShow() {
  for (const h of HEROES) {
    const node = el['hero' + h.id.charAt(0).toUpperCase() + h.id.slice(1)];
    if (!node) continue;
    node.classList.toggle('sel', game.heroId === h.id);
    node.classList.toggle('done', game.heroId === h.id);
    // 【用户 m06012】全身立绘用 data-src 挂着，打开面板时才真正去取 ——
    // 不然每个进首页的玩家都要先拖 800KB 立绘，没进第四关的人白付这笔带宽。
    const img = node.querySelector && node.querySelector('img[data-src]');
    if (img && !img.getAttribute('src')) img.setAttribute('src', img.getAttribute('data-src'));
  }
  setText(el.heroHint, 'heroHint', '勇者 / 花仙子四关都能用 · 默认 = 每关原本的主角');
  el.heroOverlay.classList.add('show');
}

function hideHeroes() {
  el.heroOverlay.classList.remove('show');
}

function pickHero(id) {
  if (!HEROES.some((h) => h.id === id)) return;
  game.heroId = id;
  try { localStorage.setItem(HERO_KEY, id); } catch (_) {}
  prefetchHeroArt(); // 玩家在面板里挑人的这几秒，正好把立绘取回来
  openHeroes();
}

/**
 * 【2026-11-24】把"进关卡要用的贴图"提前到**菜单期**取。
 *
 * 用户的话：加载动画的本质是隐藏贴图的加载时间。那就别让它出现在进关卡那一秒 ——
 * 玩家在选关、看说明、挑角色的这几秒就是天然的加载窗口。
 * 现在只预取当前选中角色的立绘（auto = 勇者），点了花仙子再取她那三张，
 * 不白花流量。等到点进关卡时，缓存里早就有了，进门第一帧就是立绘。
 */
function prefetchHeroArt() {
  const id = game.heroId === 'fairy' ? 'fairy' : 'knight';
  for (const u of HERO_ART[id]) artLoad(u);
}

onTap(el.menuRole, (e) => {
  sfx.unlock();
  sfx.uiClick();
  openHeroes();
  e.stopPropagation();
});
onTap(el.heroKnight, (e) => { sfx.uiClick(); pickHero('knight'); e.stopPropagation(); });
onTap(el.heroFairy, (e) => { sfx.uiClick(); pickHero('fairy'); e.stopPropagation(); });
onTap(el.heroAuto, (e) => { sfx.uiClick(); pickHero('auto'); e.stopPropagation(); });
onTap(el.heroClose, (e) => { sfx.uiClick(); hideHeroes(); guardClick(); e.stopPropagation(); });

// ---- 选关面板（首页「关卡」入口）----
// 第 1~4 关真能进；第 5 关是特典关卡（上下两半，敬请期待~）；
// 第 6~10 关的按钮按用户 m14093 删掉了；下面两个整行按钮是无尽 / 单词模式。
function openLevels() {
  bookCounts();
  // 已经通关过的关卡打个「已通关」记号；按钮里的两行字是 index.html 写死的，
  // 这里只加 class，别用 textContent 写，否则会把「第 1 关 / 血色大桥」两行抹掉。
  for (let i = 1; i <= 4; i++) {
    const node = el['lv' + i];
    if (!node) continue;
    const lv = findLevel(i);
    node.classList.toggle('done', !!lv && game.clearedLevel >= i);
  }
  // 第 5 关·上篇是独立页面，它的"通关"不写进数字进度，只留一个布尔标记
  // （sea.html 走到结局时写入）。读不到就当没看过，不影响别的。
  try {
    if (el.lv5a) el.lv5a.classList.toggle('done', !!localStorage.getItem('hold-the-bridge:sea'));
  } catch (_) {}
  setText(el.levelHint, 'lvH', game.clearedLevel >= 3 ? '第 1~5 关都能进 · 无尽模式随时能进' : game.clearedLevel >= 2 ? '第 1~5 关都能进 · 选一关开打' : game.clearedLevel >= 1 ? '第 2~5 关已解锁 · 选一关开打' : '先打第 1 关 · 第 2~5 关也可以直接进');
  el.levelOverlay.classList.add('show');
}

function hideLevels() {
  el.levelOverlay.classList.remove('show');
}

onTap(el.menuLevel, (e) => {
  sfx.unlock();
  sfx.uiClick();
  openLevels();
  e.stopPropagation();
});
onTap(el.levelClose, (e) => {
  sfx.uiClick();
  hideLevels();
  guardClick();
  e.stopPropagation();
});
for (let i = 1; i <= 4; i++) {
  const node = el['lv' + i];
  if (!node) continue;
  onTap(node, (e) => {
    sfx.unlock();
    e.stopPropagation();
    const lv = findLevel(i);
    if (!lv) {
      // 占位关：只说一句，面板不关（玩家可以接着点别的）
      sfx.uiClick();
      setText(el.levelHint, 'lvH', `第 ${i} 关 · 敬请期待~`);
      showHint(`第 ${i} 关 · 敬请期待~`, '#7df9ff');
      return;
    }
    sfx.uiClick();
    hideLevels();
    guardClick(); // 收面板的那一下别让落空的 click 打到下面那层
    startLevel(levelIndexOf(i));
  });
}

// 【用户 m14093】第 5 关特典关卡分上下两篇。
// 上篇《跃》已经上线，而且它是**另一套游戏**：自由游动的相机、只有呼吸和声，
// 前四关的桥/枪/波次在这里一条都不成立。硬塞进 startLevel 会把两个引擎搅在一起，
// 所以它是一整页独立游戏（sea.html），这里只负责跳过去。
onTap(el.lv5a, (e) => {
  sfx.unlock();
  sfx.uiClick();
  e.stopPropagation();
  location.href = 'sea.html';
});
// 下篇《止战之殇》还没做，保持原来的"敬请期待"。
onTap(el.lv5b, (e) => {
  sfx.uiClick();
  e.stopPropagation();
  setText(el.levelHint, 'lvH', '第 5 关 · 下 · 敬请期待~');
  showHint('特典关卡 · 敬请期待~', '#f6e2a8');
});

// 无尽模式：直接开打（没有通关、没有 BOSS）
onTap(el.modeEndless, (e) => {
  sfx.unlock();
  sfx.uiClick();
  e.stopPropagation();
  const idx = CFG.levels.findIndex((l) => l && l.endless);
  if (idx < 0) return;
  hideLevels();
  guardClick();
  startLevel(idx);
});
// 【用户 m16141】单词模式（Beta）：开局先让玩家选本轮背多少个
onTap(el.modeWord, (e) => {
  sfx.unlock();
  sfx.uiClick();
  e.stopPropagation();
  // 【用户 m16607】先把选关面板收起来，否则词量弹层被压在下面，还得再点一次「返回」
  hideLevels();
  guardClick();
  refreshWordModes();
  refreshBanks();
  el.wordPickOverlay.classList.add('show');
});
onTap(el.wordPickClose, (e) => {
  sfx.uiClick();
  e.stopPropagation();
  el.wordPickOverlay.classList.remove('show');
  // 退回来是"选关"，不是主界面
  openLevels();
});

/** 选好词量 → 关面板 → 进单词模式关卡（mode: all / review / wrong，用户 m16883） */
function startWordGame(count, mode) {
  const idx = CFG.levels.findIndex((l) => l && l.wordMode);
  if (idx < 0) return;
  game.pendingWordTotal = count;
  game.pendingWordMode = mode || 'all';
  game.pendingWordBank = wordBank; // 【用户 m17229】这轮背的是四级 / 六级 / 考研
  wordDoneShown = false;
  wordWrongShown = false;
  el.wordPickOverlay.classList.remove('show');
  el.wordDoneOverlay.classList.remove('show');
  el.wordWrongOverlay.classList.remove('show');
  hideLevels();
  guardClick();
  startLevel(idx);
}
let lastWordCount = 10;
for (const [node, n] of [[el.wc10, 10], [el.wc30, 30], [el.wc50, 50], [el.wc100, 100]]) {
  if (!node) continue;
  onTap(node, (e) => {
    sfx.unlock();
    sfx.uiClick();
    e.stopPropagation();
    lastWordCount = n;
    startWordGame(n, 'all');
  });
}

// 【用户 m17229】四级 / 六级 / 考研 三套词库，选中的那套写进 game.pendingWordBank
let wordBank = 'cet4';
// 记住上次选的那套词库，下次进来不用重选（localStorage 挂了就退回四级）
try {
  const savedBank = window.localStorage && window.localStorage.getItem('htb.wordBank');
  if (savedBank && WORD_BANKS.some((b) => b.id === savedBank)) wordBank = savedBank;
} catch (e) { /* 隐私模式 */ }
function refreshBanks() {
  for (const b of WORD_BANKS) {
    const node = el['wb' + b.id[0].toUpperCase() + b.id.slice(1)];
    if (!node) continue;
    node.classList.toggle('sel', b.id === wordBank);
    node.setAttribute('aria-pressed', b.id === wordBank ? 'true' : 'false');
  }
  if (el.wordPickSub) setText(el.wordPickSub, 'wbsub', `这轮背${bankName(wordBank)}的词，答完就结算`);
}
for (const b of WORD_BANKS) {
  const key = 'wb' + b.id[0].toUpperCase() + b.id.slice(1);
  onTap(el[key], (e) => {
    sfx.unlock();
    sfx.uiClick();
    e.stopPropagation();
    wordBank = b.id;
    try { window.localStorage && window.localStorage.setItem('htb.wordBank', wordBank); } catch (err) { /* 忽略 */ }
    refreshBanks();
  });
}

/** 复习 / 错词两个入口的实时计数 + 空池禁用（用户 m16883） */
function refreshWordModes() {
  const stats = bookStats();
  const rev = stats.learned;
  const bad = stats.wrong;
  if (el.wcReviewN) setText(el.wcReviewN, 'wmr', rev > 0 ? `已背 ${rev} 词` : '还没背过词');
  if (el.wcWrongN) setText(el.wcWrongN, 'wmw', bad > 0 ? `错词 ${bad} 个` : '错词本是空的');
  if (el.wcReview) el.wcReview.classList.toggle('locked', rev <= 0);
  if (el.wcWrong) el.wcWrong.classList.toggle('locked', bad <= 0);
}

// 复习模式：只考背过的词，数量沿用上次选的（不够就按池子大小）
onTap(el.wcReview, (e) => {
  sfx.unlock();
  sfx.uiClick();
  e.stopPropagation();
  const n = bookStats().learned;
  if (n <= 0) { setText(el.wordPickHint || el.wcReviewN, 'wmr0', '先随便背几个词再来复习'); return; }
  startWordGame(Math.min(lastWordCount, n), 'review');
});

// 错词模式：先确认，再开局（用户 m16883：进错词模式前要提示确认）
let wordConfirmCount = 0;
onTap(el.wcWrong, (e) => {
  sfx.unlock();
  sfx.uiClick();
  e.stopPropagation();
  const list = wrongList();
  if (!list.length) { setText(el.wcWrongN, 'wmw0', '错词本是空的'); return; }
  wordConfirmCount = Math.min(lastWordCount, list.length);
  const top = list.slice(0, 4).map((r) => `${r.w} ×${r.n}`).join('　');
  if (el.wordConfirmTip) {
    setText(el.wordConfirmTip, 'wct',
      `只考错词本里的 ${list.length} 个词，这轮 ${wordConfirmCount} 题；答对一次就移出错词本`);
  }
  if (el.wordConfirmCard) el.wordConfirmCard.textContent = top;
  el.wordConfirmOverlay.classList.add('show');
});
onTap(el.wordConfirmGo, (e) => {
  sfx.uiClick();
  e.stopPropagation();
  el.wordConfirmOverlay.classList.remove('show');
  startWordGame(wordConfirmCount, 'wrong');
});
onTap(el.wordConfirmCancel, (e) => {
  sfx.uiClick();
  e.stopPropagation();
  el.wordConfirmOverlay.classList.remove('show');
});

// 答错弹窗：把四个词列出来（红 = 你选的，绿 = 正确答案），点「继续」接着来
let wordWrongShown = false;
let wordDoneShown = false;
let wordDoneAt = 0;
onTap(el.wordWrongNext, (e) => {
  sfx.uiClick();
  e.stopPropagation();
  el.wordWrongOverlay.classList.remove('show');
  wordWrongShown = false;
  game.wordContinue();
});

// ---------------------------------------------------------
//  错词本（用户 m16607）
//   - 选关界面的绿色按钮：实心草绿
//   - 结算界面的入口：白底绿描边（.done-book）
//  两个入口打开同一个面板，关闭时回到进来的地方
// ---------------------------------------------------------
let bookTab = 'learned';
let bookFrom = 'levels'; // 'levels' | 'done'

function bookCounts() {
  const st = bookStats();
  setText(el.wordBookBtnNote, 'bkN', `已背 ${st.learned} · 错词 ${st.wrong}`);
  setText(el.bookTabLearnedN, 'bt1', String(st.learned));
  setText(el.bookTabWrongN, 'bt2', String(st.wrong));
}

function renderBook() {
  const isWrong = bookTab === 'wrong';
  el.bookTabLearned.classList.toggle('on', !isWrong);
  el.bookTabWrong.classList.toggle('on', isWrong);
  setText(el.wordBookHint, 'bkh', isWrong ? '按错得多的排在前面 · 再考一次答对才算过' : '背过的词都在这儿，最近背的在上面');
  let html = '';
  if (isWrong) {
    const rows = wrongList();
    html = rows.length
      ? rows.map((r) => {
          const def = (CET4_LOOKUP.get(r.w) || {}).z || '';
          return `<div class="book-row"><span class="bw">${esc(r.w)}</span><span class="bz">${esc(def)}</span><span class="bn">×${r.n}</span></div>`;
        }).join('')
      : `<div class="book-empty">${esc('还没有错词 · 继续保持')}</div>`;
  } else {
    const rows = learnedList();
    html = rows.length
      ? rows.map((w) => {
          const def = (CET4_LOOKUP.get(w) || {}).z || '';
          return `<div class="book-row"><span class="bw">${esc(w)}</span><span class="bz">${esc(def)}</span></div>`;
        }).join('')
      : `<div class="book-empty">${esc('这一轮背过的词会记在这儿')}</div>`;
  }
  el.bookList.innerHTML = html;
  bookCounts();
}

function openBook(from) {
  bookFrom = from || 'levels';
  bookTab = 'learned';
  bookCounts();
  renderBook();
  el.wordBookOverlay.classList.add('show');
}

onTap(el.wordBookBtn, (e) => {
  sfx.unlock();
  sfx.uiClick();
  e.stopPropagation();
  openBook('levels');
});
onTap(el.wordDoneBook, (e) => {
  sfx.uiClick();
  e.stopPropagation();
  openBook('done');
});
onTap(el.bookTabLearned, (e) => {
  sfx.uiClick();
  e.stopPropagation();
  bookTab = 'learned';
  renderBook();
});
onTap(el.bookTabWrong, (e) => {
  sfx.uiClick();
  e.stopPropagation();
  bookTab = 'wrong';
  renderBook();
});
onTap(el.wordBookClose, (e) => {
  sfx.uiClick();
  e.stopPropagation();
  el.wordBookOverlay.classList.remove('show');
  if (bookFrom === 'levels') openLevels();
});

// 结算面板：再来一轮（同样的词量）/ 回主界面（留 500ms 缓冲，别被连点带走）
onTap(el.wordDoneAgain, (e) => {
  if (performance.now() - wordDoneAt < 500) return;
  sfx.uiClick();
  e.stopPropagation();
  const n = game.wordTotal || CFG.word.counts[0];
  el.wordDoneOverlay.classList.remove('show');
  wordDoneShown = false;
  startWordGame(n);
});
onTap(el.wordDoneMenu, (e) => {
  if (performance.now() - wordDoneAt < 500) return;
  sfx.uiClick();
  e.stopPropagation();
  el.wordDoneOverlay.classList.remove('show');
  wordDoneShown = false;
  game.backToMenu();
});

// ---- 局内左下角：返回主界面 / 暂停 ----
// 用户 m02534：打着打着想回主界面或喘口气，原来只能靠刷新页面。
let paused = false;
let backAt = 0; // 第一次点「返回」的时间戳（0 = 没在等确认）
const BACK_WINDOW = 2500; // 秒数换算用毫秒比较，2.5 秒内再点一下才算确认

function resetBack() {
  backAt = 0;
  setText(el.backBtn, 'bk', '返回');
  el.backBtn.classList.remove('warn');
}

/**
 * 右上角那颗音量键的样子。静音时除了换成 🔇，还要挂个 .off：
 * 只靠"透明度降到 0.55"太不显眼了 —— 玩家很容易以为游戏坏了（没声音），
 * 其实是自己上次误点了一下，而且这个偏好还被存进了 localStorage。
 */
function applyMuteUI(m) {
  el.muteBtn.textContent = m ? '🔇' : '🔊';
  el.muteBtn.classList.toggle('off', !!m);
  el.muteBtn.setAttribute('aria-label', m ? '音效已关，点一下打开' : '音效已开，点一下关闭');
}

function pauseGame() {
  // 只有真正在打的时候能暂停：主界面/结算/失守界面上按暂停没有意义
  if (paused) return;
  if (game.state !== STATE.PREP && game.state !== STATE.FIGHT) return;
  paused = true;
  // 丢掉正按着的那根手指：否则恢复时英雄会朝那个旧坐标窜一下
  activePointer = null;
  game.pointerUp();
  resetBack();
  el.pauseOverlay.classList.add('show');
  syncAudioState();
}

/**
 * 暂停面板上那行「音效：xxx」。
 * 用户 m01157：经常没声音，不知道什么问题 —— iOS 上没声音有好几种原因，
 * 与其在聊天里来回猜，不如把答案写在暂停面板上，一看就知道该点哪儿。
 */
function syncAudioState() {
  if (!el.audioState) return;
  const s = sfx.status;
  if (syncAudioState._last === s) return; // 每帧都会调，状态没变就一个字都别写
  syncAudioState._last = s;
  setText(el.audioState, 'au', `音效：${s}`);
  el.audioState.classList.toggle('warn', s !== '正常');
}

function resumeGame() {
  if (!paused) return;
  paused = false;
  el.pauseOverlay.classList.remove('show');
  last = 0; // 计时基准归零：暂停这段时间不算进去，否则恢复瞬间画面会跳一大步
}

onTap(el.pauseBtn, () => {
  sfx.uiClick();
  pauseGame();
});

onTap(el.resumeBtn, () => {
  sfx.uiClick();
  guardClick();
  resumeGame();
});

onTap(el.pauseMenu, () => {
  sfx.uiClick();
  guardClick();
  resumeGame();
  game.backToMenu();
});

// 「返回」要点两下：第一下变成「确认返回」，2.5 秒不点就自己变回去。
// 它就蹲在左下角，打起来拇指很容易蹭到，一下就把整局送掉太亏。
onTap(el.backBtn, () => {
  sfx.uiClick();
  const now = performance.now();
  if (backAt && now - backAt <= BACK_WINDOW) {
    resetBack();
    resumeGame();
    guardClick();
    game.backToMenu();
    return;
  }
  backAt = now;
  setText(el.backBtn, 'bk', '确认返回');
  el.backBtn.classList.add('warn');
});

onTap(el.muteBtn, (e) => {
  sfx.unlock(); // 这一下本身就是用户手势，顺手把上下文建起来/叫醒
  const m = sfx.toggleMute();
  applyMuteUI(m);
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (_) {}
  syncAudioState();
  e.stopPropagation();
});

// ---------------------------------------------------------
//  吃到奖励的提示条
//  v1 这里是"三选一卡片弹窗"。用户反馈不要弹窗（参考视频里玩家
//  是撞上桥边的物件直接吃加成），所以加成改成桥上左右两块门，
//  这里只负责吃到之后飘一条提示，让玩家确认自己拿到了什么。
// ---------------------------------------------------------

let lastSeq = -1;
let gainT = 0;

/**
 * 【用户 m04749】"频繁出现没有声音"。
 * 音频自愈在 frame() 里每秒跑一次，但玩家不一定知道"没声音"是可以点一下救回来的。
 * 进局时如果确认没在出声（既不是静音、也不是"还没启动"），就用提示条说一句 ——
 * 一个会话只提一次，避免每次开局都刷屏；点过音量键或自己修好了就不再提。
 */
let audioHinted = false;
function audioHintCheck() {
  if (audioHinted) return;
  if (game.state !== STATE.PREP && game.state !== STATE.FIGHT) return;
  if (sfx.muted || !sfx.ready || sfx.running) return;
  audioHinted = true;
  showHint('音效没开 · 点一下画面', '#ffd166');
}

function syncGain(dt) {
  if (game.upgradeSeq !== lastSeq) {
    lastSeq = game.upgradeSeq;
    const g = game.lastGain;
    if (g) {
      setText(el.gainToast, 'gain', `${g.op}${g.amt}  ${g.name}`);
      // 【用户 2026-12-07】奖励墙逐条有自己的颜色，飘字跟着那条走，别再用类别色
      el.gainToast.style.setProperty('--c', g.color || TAG_COLOR[g.tag] || '#ffd166');
      gainT = 1.7;
    }
  }
  if (gainT > 0) gainT -= dt;
  const on = gainT > 0;
  if (cache.gainOn !== on) {
    cache.gainOn = on;
    el.gainToast.classList.toggle('show', on);
  }
}

// ---------------------------------------------------------
//  DOM 同步（只在内容变化时写，避免每帧触发重排）
// ---------------------------------------------------------

const cache = {};

function setText(node, key, val) {
  if (cache[key] === val) return;
  cache[key] = val;
  node.textContent = val;
}

function showGameOver() {
  // 【用户 m04749】第三关（植物大战僵尸那套皮）失守不用「桥头失守」，
  // 换成 PvZ 名场面：僵尸吃掉了你的脑子。类名 .pvz 顺带把面板/背景
  // 切成草坪配色（见 styles.css 的「第三关失守」一段）。
  // 中英各一份文案，写在下面的常量里，双语守卫跟着一起查。
  const pvz = !!(CFG.level && CFG.level.skin === 'pvz');
  el.overOverlay.classList.toggle('pvz', pvz);
  setText(el.overTitle, 'oTitle', pvz ? '你的脑子被僵尸吃掉了' : '桥 头 失 守');
  setText(el.overScore, 'oS', String(game.score));
  setText(el.overBest, 'oB', String(game.best));
  setText(el.overWave, 'oW', String(game.wave));
  setText(el.overKills, 'oK', String(game.kills));
  setText(el.overTier, 'oT', game.tier.name);
  el.newBest.classList.toggle('show', !!game.newBest);
  overAt = performance.now();
}

/** 通用提示条：主界面的四个入口点下去就用它提示"即将开放" */
function showHint(text, color = '#ffd166') {
  setText(el.gainToast, 'gain', text);
  el.gainToast.style.setProperty('--c', color);
  gainT = 1.6;
}

/** 通关结算面板（第一关 / 第二关共用，按钮按"有没有下一关"变） */
function showClear() {
  const r = game.lastReward || { score: game.score, kills: game.kills, combo: game.comboBest };
  setText(el.clearTitle, 'cTi', `${r.levelName || '本 关'} · 通 关`);
  setText(el.clearScore, 'cS', String(r.score));
  setText(el.clearKills, 'cK', String(r.kills));
  setText(el.clearCombo, 'cX', String(r.combo || 0));
  // 有下一关就顶一个主按钮出来（「下一关 →」），没有下一关才给「再玩一次」
  const nl = findLevel(r.nextLevel);
  el.clearNext.classList.toggle('hidden', !nl);
  el.clearAgain.classList.toggle('hidden', !!nl);
  clearAt = performance.now();
}

let lastState = null;
let lastSkin = null;

function syncState() {
  const st = game.state;

  // 【用户 m06012】「从这关开始 UI 等视觉效果必须全面提升」：
  // 第四关（skin=fantasy）的对话面板换成幻想绘卷皮肤 —— 立绘放大成半身胸像、金绿描边。
  // 同时给 <body> 挂 skin-fantasy，让顶部 HUD / 返回暂停按钮 / 提示气泡也跟着换皮
  // （画布那部分在 render.js 的 _drawHudCanvas 里按皮肤分支）。
  // 只在皮肤真的换了才碰 DOM（这个函数每帧都跑）。
  const skin = (CFG.level && CFG.level.skin) || 'city';
  if (skin !== lastSkin) {
    lastSkin = skin;
    el.talkOverlay.classList.toggle('fantasy', skin === 'fantasy');
    document.body.classList.toggle('skin-fantasy', skin === 'fantasy');
  }

  document.body.classList.toggle('wordmode', isWordMode());

  if (st !== lastState) {
    if (st === STATE.OVER) showGameOver();
    if (st === STATE.CLEAR) showClear();
    if (st === STATE.TALK) {
      // 按这一关的 intro 选对话（city = 第一关守桥 / ocean = 大叔下水 / dave = 戴夫）
      talkSet = TALKS[CFG.level.intro] || TALKS.city;
      talkIdx = 0;
      renderTalk();
    }
    if (st === STATE.START) {
      setText(el.startBest, 'sB', String(game.best));
      // 关卡入口显示进度（通关第一关后主界面能看出来第二关解锁了）
      // 「关卡」那格的角标：点开是选关面板，所以这里只说到"能选几关"
      // 【用户 m04749】第 4 关上线后，四关都能直接进（选关面板里的提示也这么说）
      setText(el.menuLevelNote, 'mL', game.clearedLevel >= 1 ? '第 1~5 关 可选' : '第 1 关 可打');
    }

    el.startOverlay.classList.toggle('show', st === STATE.START);
    el.overOverlay.classList.toggle('show', st === STATE.OVER);
    el.clearOverlay.classList.toggle('show', st === STATE.CLEAR);
    el.talkOverlay.classList.toggle('show', st === STATE.TALK);
    // 左下角的「返回 / 暂停」只在打的时候出现（备战倒计时 + 开打），
    // 主界面/对话/结算/失守时收起来，免得挡着面板或者点出界
    const playing = st === STATE.PREP || st === STATE.FIGHT;
    el.ingameBtns.classList.toggle('show', playing);
    // 顶部/中部 HUD 只在打的时候露脸：开始界面、说明、对话、结算都是半透明面板，
    // 底下的分数 / 波次 / 档位透出来会像两套 UI 叠在一起。
    // 用 opacity（.hide）而不是 display:none —— measureTopHud() 要靠 .hud-top 的
    // 实际高度来定位画布上那排心形，元素从布局里拿掉会让测量结果变 0。
    el.hudTop.classList.toggle('hide', !playing);
    el.hudMid.classList.toggle('hide', !playing);
    if (!playing) {
      // 死了、通关了、回主界面了：暂停状态跟着解除，否则暂停面板会一直卡在画面上
      resumeGame();
      resetBack();
    }
    if (st !== STATE.START) hideLevels(); // 开局了就把选关面板收掉，别压在画面上
    lastState = st;
  }
}

function syncHud() {
  const st = game.state;

  // 【用户 m16141】单词模式：HUD 换成"第几个 / 一共几个"，并负责弹窗开关
  if (isWordMode()) {
    syncWordHud();
    return;
  }

  // 【用户 m14093】无尽模式没有"第 N / 15 波"这种东西，波次只报"打了多少波"
  const endless = isEndless();
  setText(el.score, 'sc', String(game.score));
  setText(el.bestLabel, 'sb', String(game.best));
  setText(
    el.waveLabel,
    'wv',
    endless
      ? (game.wave > 0 && st !== STATE.START ? `${game.wave}` : '0')
      : game.wave > 0 && st !== STATE.START ? `${game.wave}/${CFG.level.waves}` : `0/${CFG.level.waves}`
  );

  // 武器质变等级（第三关还挂上"阳光攒出来的攻击加成"，让成长看得见）
  const ti = game.weapon.tierIdx;
  const sunAtk = game.sunAtk || 0;
  setText(
    el.tierLabel,
    'tn',
    sunAtk > 0.001 ? `${game.tier.name} · 攻+${Math.round(sunAtk * 100)}%` : game.tier.name
  );
  if (cache.tc !== ti) {
    cache.tc = ti;
    el.tierLabel.className = 'tier' + (ti > 0 ? ' t' + (ti + 1) : '');
  }

  // 备战提示：有奖励门的时候提示走位，没有就只是倒计时
  if (st === STATE.PREP && st !== STATE.START) {
    if (game.gates) {
      setText(el.prepLabel, 'pp', `← 走位吃奖励 →`);
    } else {
      const nw = game.wave + 1;
      const tag = isBossWave(nw) ? 'BOSS ' : isHordeWave(nw) ? '尸潮 ' : '';
      setText(
        el.prepLabel,
        'pp',
        endless
          ? `第 ${nw} 波 ${tag}来袭 · ${Math.max(0, Math.ceil(game.prepT))}`
          : `第 ${nw}/${CFG.level.waves} 波 ${tag}来袭 · ${Math.max(0, Math.ceil(game.prepT))}`
      );
    }
    el.prepLabel.classList.add('on');
  } else {
    el.prepLabel.classList.remove('on');
  }
}

// ---------------------------------------------------------
//  单词模式 HUD（【用户 m16141】）
//  没有波次 / 没有血条：只报进度、自动开关"答错复盘"和"结算"两个面板
// ---------------------------------------------------------
function syncWordHud() {
  const g = game;
  setText(el.score, 'sc', String(g.score));
  setText(el.waveLabel, 'wv', `${Math.min(g.wordDone + 1, g.wordTotal)}/${g.wordTotal}`);

  // 答错 → 弹出复盘（只弹一次；玩家点「继续」后 game.wordWrongInfo 被清空）
  // 【用户 m16607】答错先让画面抖一下、红边闪一下，0.45 秒后再弹复盘，别一上来就盖住
  if (g.wordWrongInfo && !wordWrongShown && (g.wordHold || 0) <= CFG.word.holdWrong - 0.45) {
    wordWrongShown = true;
    const rows = g.wordWrongInfo.rows || [];
    el.wordWrongRows.innerHTML = rows
      .map((r, i) => {
        const cls = r.ok ? 'ok' : i === g.wordWrongInfo.picked ? 'bad' : '';
        return `<div class="word-row ${cls}"><span class="en">${esc(r.w)}</span><span class="cn">${esc(r.z)}</span></div>`;
      })
      .join('');
    el.wordWrongOverlay.classList.add('show');
  }

  // 答完 → 结算
  if (g.wordFinished && !wordDoneShown) {
    wordDoneShown = true;
    const total = g.wordTotal || 0;
    // 正确/错误按「这轮哪些词一次就答对」算：两个数加起来正好等于词汇量
    const missedCnt = g.wordMissSet ? g.wordMissSet.size : (g.wordWrong || 0);
    const right = Math.max(0, total - missedCnt);
    setText(el.wordDoneTotal, 'wd1', String(total));
    setText(el.wordDoneRight, 'wd2', String(right));
    setText(el.wordDoneWrong, 'wd3', String(g.wordMissSet ? g.wordMissSet.size : (g.wordWrong || 0)));
    // 正确率 = 一次就答对的词 / 词汇量（错词重考也不再拉低，玩家看得舒服）
    setText(el.wordDoneAcc, 'wd4', total ? `${Math.round((right / total) * 100)}%` : '0%');
    setText(el.wordDoneBest, 'wd5', String(g.wordBest || 0));
    const sec = Math.max(1, Math.round(g.time || 0));
    setText(el.wordDoneTime, 'wd6', `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
    // 【用户 m16607】结算界面上的错词本入口写清"这轮错了几个"
    const st = bookStats();
    setText(
      el.wordDoneBookNote,
      'bdn',
      `这轮错了 ${missedCnt} 个 · 本子上共 ${st.wrong} 个错词`
    );
    // 【用户 m17229】零失误彩蛋：一个都没错才亮出来
    if (el.wordDoneEgg) {
      const perfect = !!g.wordPerfect;
      el.wordDoneEgg.classList.toggle('show', perfect);
      if (perfect) {
        setText(el.wordDoneEggSub, 'egg1', `${total} 个词一个都没错 · ${bankName(g.wordBank)}专场`);
      }
    }
    el.wordDoneOverlay.classList.add('show');
    wordDoneAt = performance.now();
  }
}

/** 往 HTML 里塞用户数据时的最小转义（词表里目前没有尖括号，以防万一） */
function esc(str) {
  return String(str == null ? '' : str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

// ---------------------------------------------------------
//  主循环
// ---------------------------------------------------------

let last = 0;
let audioKickAt = 0; // 上一次"音频自愈"的时间戳（RAF 的 now，和 performance.now 同源）

/** 一帧里某一块抛错，只丢这一块，不牵连别的块（HUD 照更新、画面照画）。
 *  只记前 5 条，避免每帧刷爆控制台；真出问题时这几条就是唯一的线索。 */
let frameErrs = 0;
function safeFrame(label, fn) {
  try {
    fn();
  } catch (e) {
    if (frameErrs < 5) {
      frameErrs += 1;
      console.error('[frame] ' + label, e);
    }
  }
}

function frame(now) {
  // 【2026-11-24】先把下一帧排上，再做这一帧的活。
  // 旧写法把 requestAnimationFrame 放在函数末尾：任何一次异常（贴图、DOM、音频）
  // 都会让主循环**永久停掉**，屏幕上就只剩一张黑画布 —— 用户看到的"到处都是空白"。
  // 现在最坏情况是掉一帧，下一帧照常。
  requestAnimationFrame(frame);
  if (!last) last = now;
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1; // 切回前台 / 首帧跳变

  // 【用户 m02901】画质自适应：把真实帧时间喂给守门员；档位一变（DPR 变了）就地重新 fit
  if (QUALITY.auto) {
    QUALITY.sample(dt * 1000);
    if (QUALITY.dirty) {
      QUALITY.dirty = false;
      fit();
    }
  }

  // 「返回」等确认的 2.5 秒过了就自己变回「返回」
  // （用 performance.now() 对齐 onTap 里记的时间戳：RAF 的 now 起点跟它不是一个基准）
  if (backAt && performance.now() - backAt > BACK_WINDOW) resetBack();

  if (paused) {
    // 暂停：世界完全静止（dt=0），但画布照画 —— 暂停面板底下还能看见战场
    safeFrame('draw', () => renderer.draw(game, 0));
    safeFrame('hud', () => { syncState(); syncHud(); syncAudioState(); syncGain(0); });
    return;
  }

  safeFrame('update', () => game.update(dt));
  safeFrame('draw', () => renderer.draw(game, dt));
  safeFrame('hud', () => { syncState(); syncHud(); syncGain(dt); });

  // 音频自愈：iOS 会在后台、来电、锁屏之后把 AudioContext 挂起，
  // 而光靠"下一次触摸"不一定能碰上（比如玩家一直按着屏幕不动）。
  // 这里每秒顺手叫一次，resume 不需要用户手势时就能自己爬回来；
  // 要是这次被系统拒了也不影响：下一次触摸还会再叫。
  if (sfx.ready && !sfx.muted && !document.hidden && !sfx.running && now - audioKickAt > 1000) {
    audioKickAt = now;
    sfx.wake();
  }
  audioHintCheck();
}

// ---------------------------------------------------------
//  启动
// ---------------------------------------------------------

// 静音偏好
try {
  if (localStorage.getItem(MUTE_KEY) === '1') {
    sfx.setMuted(true);
    applyMuteUI(true);
  } else {
    applyMuteUI(false);
  }
} catch (_) {
  applyMuteUI(false);
}

// 使用说明：只有第一次打开才自动弹（之后点首页的「使用说明」按钮才显示）
try {
  // ?lv=N 是"自动进关"的调试参数，这条路径不弹首次引导（否则截图全被说明页盖住）
  const autoLv = new URLSearchParams(location.search).get('lv');
  if (autoLv == null && localStorage.getItem(GUIDE_KEY) !== '1') showGuide();
} catch (_) {
  showGuide();
}

// 角色（用户 m04749）：把玩家上次选的角色读回来（不合法就回落成勇者）
loadHero();
// 菜单一出现就开始取主角立绘 —— 等玩家点进关卡时，图早就好了
prefetchHeroArt();

window.addEventListener('resize', scheduleFit);
window.addEventListener('orientationchange', scheduleFit);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', scheduleFit);
  // 微信里"地址栏伸缩"只发 visualViewport 的 scroll，不发 resize
  window.visualViewport.addEventListener('scroll', scheduleFit);
}
window.addEventListener('pageshow', scheduleFit);
document.addEventListener('visibilitychange', () => {
  // 回到前台时重置计时基准，避免一帧跳掉一大段时间；
  // 顺便把音频叫醒：切后台 / 锁屏回来 AudioContext 是被系统挂起的
  // （这是"玩着玩着就没声音了"最常见的一种）
  if (!document.hidden) {
    last = 0;
    sfx.wake();
  }
});

// 任何一次触摸都顺手唤醒一次音频。iOS 只认"用户手势里的 resume"，
// 所以这条兜底比什么都管用：不管前面被切后台还是被来电打断，
// 玩家下一次碰屏幕就该有声音。
window.addEventListener('pointerdown', () => sfx.wake(), true);
window.addEventListener('touchstart', () => sfx.wake(), { passive: true });
window.addEventListener('focus', () => sfx.wake());
window.addEventListener('pageshow', () => sfx.wake());

fit();
syncState();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (!isLocal) {
    window.addEventListener('load', () => {
      // 【用户 m10551】"换成勇者还是有蝴蝶 / 这不还是糊吗" —— 查下来是**浏览器还在跑旧代码**：
      // 部署时 sw 换了 CACHE 名、也 skipWaiting 了，但已经打开的页面不会自己换，
      // 用户看到的仍是上一版。这里监听 controllerchange，新版一接管就自动刷一次。
      // 只在"本来就有 sw 在管"的时候刷（首次注册也会触发 controllerchange，
      // 那时候刷会白闪一下，所以用 hadController 卡住）。
      const hadController = !!navigator.serviceWorker.controller;
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloaded) return;
        reloaded = true;
        location.reload();
      });
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

// 字体就位再开第一帧：得意黑（184 KB woff2）没加载完就画，第一帧的字会闪一下系统字体。
// 最多等 1.2 秒 —— 字体挂了也不能让游戏卡住。
const fontReady =
  typeof document !== 'undefined' && document.fonts && document.fonts.load
    ? Promise.race([
        Promise.allSettled([
          document.fonts.load('900 40px "Smiley Sans"'),
          document.fonts.load('700 20px "Smiley Sans"'),
        ]),
        new Promise((r) => setTimeout(r, 1200)),
      ])
    : Promise.resolve();
fontReady.then(() => {
  // 语言：先把已有 DOM 翻一遍，再挂上观察器 —— 之后任何界面文案变化都会自动跟着切
  I18N.applyDom();
  I18N.watchDom();
  syncLangBtn();
  syncState();
  // 从这里开始让画质守门员盯真实帧时间（离线渲染工具不会打开这个开关）
  QUALITY.auto = true;
  if (QUALITY.dirty) {
    QUALITY.dirty = false;
    fit();
  }
  requestAnimationFrame(frame);
});

// 调试/自测钩子：给自动化冒烟测试留一个入口（对玩家无副作用）
window.__HBT = {
  game,
  cam,
  sfx,
  renderer,
  fit,
  frame,
  STATE,
  showGuide,
  hideGuide,
  pauseGame,
  resumeGame,
  isPaused: () => paused,
  // 画布文字是运行时翻译的（见 js/i18n.js 的 installCanvas），
  // 版面对齐体检要拿到"真正画出去的那串"来量宽度，所以把翻译器也挂出来
  i18n: I18N,
  // 进关卡的入口：探针可以直接触发「选关 → 开局」（2026-11-24 起进门不再等贴图）
  startLevel,
  LEVEL_ART,
};

// 第五关上篇《跃》的神圣结局里点「下一关」会带 ?next=sea 回到这里。
// 下篇《止战之殇》还没做，所以不假装能进：直接打开选关面板，
// 把「第 5 关 · 下 · 敬请期待~」说清楚 —— 这个按钮至少要把人带到正确的地方。
if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('next') === 'sea') {
  setTimeout(() => {
    openLevels();
    setText(el.levelHint, 'lvH', '第 5 关 · 下 · 敬请期待~');
    showHint('特典关卡 · 敬请期待~', '#f6e2a8');
  }, 120);
}
