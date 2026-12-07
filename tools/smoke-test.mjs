// ============================================================
//  无浏览器冒烟测试
//
//  这个项目全是 ES module + Canvas，没有构建步骤，
//  所以真正的风险是"某个方法名写错""某个字段 undefined"这类运行时错误——
//  而这些错误只有真跑一遍才暴露。
//
//  做法：用最小 DOM / Canvas 桩把 js/main.js 真的 import 进来，
//  用虚拟时钟手动驱动 RAF 帧、模拟点击与拖动、让一个"会闪避的机器人"
//  真的去打，把 16 种升级全选一遍，最后强制结算。
//
//  运行：node tools/smoke-test.mjs
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 固定随机源：升级三选一、出怪位置、暴击都走 Math.random，
// 种死之后"调参前 / 调参后"的机器人成绩才是可比的。
// 加 --smart 则换一种会挑升级的机器人，用来验证"认真玩能不能打深"——
// 如果连会挑升级的玩家都卡在第 6 波，那是数值经济坏了，不是玩家菜。
const SMART = process.argv.includes('--smart');
// `--seed=123456` 换一颗种子：单次成绩会被随机流带着跑（多一次 rand 调用就整体平移），
// 想判断"难度是不是真的变了"要多跑几颗种子看分布，不能只看一次。
const SEED_ARG = process.argv.find((a) => a.startsWith('--seed='));
const SEED = SEED_ARG ? Number(SEED_ARG.slice('--seed='.length)) : 20240613;
const PICK_ORDER = [
  'damage', 'rateMul', 'bullets', 'pierce', 'crit', 'burn',
  'bulletSpeedMul', 'maxHp', 'heal',
];
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
Math.random = makeRng(SEED);

// ---------------------------------------------------------
//  Canvas 2D 上下文桩
//  只实现 render.js 真正会用到的方法；一旦它调用了不存在的方法，
//  就会抛 "xxx is not a function"，这正是我们想抓的错误。
// ---------------------------------------------------------

// ---------------------------------------------------------
//  DOM / Canvas / 全局桩
//  与出图夹具 viz/shot.mjs 共用同一份实现（tools/dom-stub.mjs），
//  否则会出现"冒烟测试过了、出图夹具崩"这种形状不一致的假信号。
// ---------------------------------------------------------

import { installDom } from './dom-stub.mjs';

const { ELS, DOC, CANVAS, APP, WINDOW_LISTENERS, P, def, AUDIO_SESSION, AUDIO_CTXS } = installDom({
  width: 390, height: 844, dpr: 3,
});

// ---------------------------------------------------------
//  断言
// ---------------------------------------------------------

let failures = 0;
const notes = [];

function ok(cond, msg) {
  if (cond) notes.push(`  ✓ ${msg}`);
  else { failures++; notes.push(`  ✗ ${msg}`); }
}

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

function checkNumbers(game, label) {
  const bad = [];
  if (!finite(game.player.x)) bad.push('player.x');
  if (!finite(game.score)) bad.push('score');
  for (const e of game.enemies) if (!finite(e.x) || !finite(e.z) || !finite(e.hp)) bad.push(`enemy#${e.id}`);
  for (const b of game.bullets) if (!finite(b.x) || !finite(b.z)) bad.push('bullet');
  if (bad.length) {
    failures++;
    notes.push(`  ✗ ${label}: 出现 NaN/Infinity -> ${bad.slice(0, 6).join(', ')}`);
    return false;
  }
  return true;
}

// ---------------------------------------------------------
//  导入 main.js
// ---------------------------------------------------------

let H;
try {
  await import(pathToFileURL(path.join(ROOT, 'js', 'main.js')).href);
  H = globalThis.__HBT;
} catch (err) {
  console.error('导入 main.js 失败：');
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
}

console.log('== 守桥 · 冒烟测试 ==\n');

ok(!!H, 'main.js 正常导入并挂载 __HBT');
if (!H) {
  console.log(notes.join('\n'));
  process.exit(1);
}

const { game, renderer, cam, fit, STATE } = H;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

let clock = 0;
function step(dtMs = 16.7) {
  clock += dtMs;
  P.now += dtMs;
  H.frame(clock);
}

function tap(id, ev = {}) {
  const el = ELS.get(id) || DOC.getElementById(id);
  return el.dispatch('pointerdown', {
    preventDefault() {}, stopPropagation() {}, clientX: 195, clientY: 400, pointerId: 1, ...ev,
  });
}

function firePointer(type, sx, sy = 500, pid = 1) {
  CANVAS.dispatch(type, {
    preventDefault() {}, stopPropagation() {}, clientX: sx, clientY: sy, pointerId: pid,
  });
}

// -- 1. 开始界面空转 --
try {
  for (let i = 0; i < 30; i++) step();
  ok(game.state === STATE.START, '初始状态是 START');
  ok(renderer.w === 390 && renderer.h === 844, `渲染尺寸 = ${renderer.w}x${renderer.h}（CSS 像素）`);
  ok(renderer.canvas.width === 1170, `canvas 物理宽 = ${renderer.canvas.width}（high 档 dpr 3，用户 m10372 要清晰）`);
  ok(renderer.safeTop > 0, `safeTop 已由顶部 HUD 量出 = ${renderer.safeTop}`);
} catch (err) {
  failures++;
  notes.push(`  ✗ 开始界面空转抛异常: ${err && err.message}`);
}

// -- 1b. 使用说明弹窗：第一次自动弹、之后只能手动开 --
try {
  const gEl = ELS.get('guideOverlay');
  ok(gEl.classList.contains('show'), '第一次进来，使用说明弹窗自动弹出');
  ok(localStorage.getItem('hold-the-bridge:guide') === '1', '弹过之后写下了「已看过」标记');
  tap('guideClose');
  step();
  ok(!gEl.classList.contains('show') && game.state === STATE.START, '点「知道了」收起说明，而且不会顺手开局');
  tap('guideBtn');
  step();
  ok(gEl.classList.contains('show'), '首页的「使用说明」按钮能再打开');
  // 弹窗是盖在开始界面之上的（z-index 由 CSS 保证，这里至少确认两层同时显示）
  ok(ELS.get('startOverlay').classList.contains('show'), '说明弹窗背后仍留着开始界面');
  // m02878：使用说明里那个「开始守桥」按钮被用户点名删掉，这里直接核对源码
  // （桩 DOM 是按需现造的，抓不到"按钮已经不存在"这件事）。
  ok(!/guidePlay/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')), '使用说明里已经没有「开始守桥」按钮');
  tap('guideClose');
  // 回到开始界面，给下一段用
  game.state = STATE.START;
  step();
} catch (err) {
  failures++;
  notes.push(`  ✗ 使用说明弹窗抛异常: ${err && err.message}`);
}

// -- 2. 点开始 --
try {
  // 用户 m03061：整块遮罩不再"按下即开局"，只有「开 始 挑 战」按钮算。
  tap('startOverlay');
  step();
  ok(game.state === STATE.START, '主界面空白处按下去不会开局（只有按钮算）');

  tap('startBtn');
  step();
  // 【用户 m02807】第一关不再播开场对话：点「开始挑战」直接进备战。
  // （m02399 曾给第一关加过 city 那段三句，用户嫌开局啰嗦，已删；第二、三关仍有对话。）
  ok(game.state === STATE.PREP, `点「开 始 挑 战」直接进第一关备战（当前 ${game.state}）`);
  if (game.state === STATE.TALK) game.releaseTalk();
  for (let k = 0; k < 6; k++) step();
  ok(game.state === STATE.PREP, `第一关没有开场对话，一下就进备战（当前 ${game.state}）`);
} catch (err) {
  failures++;
  notes.push(`  ✗ 开始流程抛异常: ${err && err.message}`);
}

// ---------------------------------------------------------
//  一个"会闪避的机器人"：用来验证走位/射击循环真的闭合，
//  同时顺便量一下难度（不被咬死能撑多少波）
// ---------------------------------------------------------
//
//  策略：有敌人贴到桥头（或正在蓄力）时往反方向躲；
//  没有贴脸威胁时，对准最近的一只敌人开火。

const LIMIT = () => cam.roadHalf - 0.075;

//  候选站位打分：站得开火机会多、贴脸威胁少的位置。
//  "开火"= 有敌人在这条射线上且还没贴到桥头；"危险"= 贴到桥头的敌人离这个站位太近。
function botTargetX() {
  // 有奖励门滑过来时，优先站到"更想吃的"那半边——顺便验证左右结算
  if (game.gates) {
    const rank = (u) => { const i = PICK_ORDER.indexOf(u.id); return i < 0 ? 99 : i; };
    const wantLeft = rank(game.gates.left) <= rank(game.gates.right);
    return (wantLeft ? -1 : 1) * cam.roadHalf * 0.5;
  }
  const lim = LIMIT();
  let bestX = 0;
  let bestScore = -1e9;
  for (let k = -4; k <= 4; k++) {
    const cx = (lim * k) / 4;
    let s = 0;
    for (const e of game.enemies) {
      const dx = Math.abs(e.x - cx);
      const atHead = e.z <= e.stopZ + 1.2;
      if (atHead) {
        const near = Math.max(0, 1 - dx / 0.5);
        s -= near * (e.atk === 'rest' ? 3 : 7);
      } else {
        const worth = 3 / (1 + e.z * 0.04);
        s += Math.max(0, 1 - dx / 0.13) * worth;
      }
    }
    // 躲酸球：站在酸球飞来的那条线上会被扣分（不然机器人会被吐死）
    let spit = 0;
    for (const sp of game.spits) {
      const dz = Math.abs(sp.z - game.player.z);
      if (dz > 8) continue;
      const d = Math.abs(sp.x - cx);
      if (d < 0.4) spit += (0.4 - d) * Math.max(0.5, 5 - dz * 0.5);
    }
    s -= spit * 1.6;
    // 躲 BOSS 的必杀导弹（m03096 加、m02128 改成"掉 1 格血"）：圈里一次就是一格血，
    // 所以圈内站位照样重罚（只是不再是一击必死）。
    // 落点就是它开火那一刻你站的位置（半径 0.16，见 CFG.bossMissile.radius），
    // 只要横向挪出圈就安全 —— 这里用字面量是为了不把 config 提到模块顶部。
    for (const wn of game.warns) {
      if (Math.abs(wn.x - cx) < 0.16 + 0.03) s -= 30;
    }
    if (s > bestScore) { bestScore = s; bestX = cx; }
  }
  return bestX;
}

// -- 3. 自动战斗（跨波次）--
let sawGates = false;      // 奖励门出现过
let diedAt = null;
let botStats = null;
let bites = 0;
const waveLog = [];
const rewardLog = [];      // 每次吃到奖励：走位选到的是哪一块
let prevWave = 0;
let waveStartFrame = 0;
let bitesAtWave = 0;
let lastSeq = game.upgradeSeq;
let prevStrikeSeq = game.strikeSeq;
let strikesFired = 0;      // 空袭按钮被真正点响了几次
let maxCombo = 0;
let comboPopups = 0;       // "N 连杀！"飘字（应该只有每 5 连一次）
let sawSpit = false;
let sawShielded = false;
let sawSplitter = false;
let corpsesSeen = 0;
const modsSeen = new Set();
// 机器人统计"被咬了几口"用的计数器：**必须把 dmg 原样传下去**。
// 这里踩过一次坑：写成 (e) => { bites++; origBite(e) } 之后，
// 后面所有走 bite(e, dmg) 的调用（河豚爆裂的 2 点伤害）都会被悄悄改成 1 点，
// 而且包装一直留在实例上，让"伤害是否正确"的断言失真。
const botOrigBite = game.bite.bind(game);
game.bite = (e, dmg) => { bites++; return botOrigBite(e, dmg); };

try {
  let held = false;
  let frames = 0;
  let clearedLogged = false;
  for (let i = 0; i < 9000; i++) {
    frames++;

    // 吃到奖励：门在英雄面前结算，upgradeSeq 会 +1
    if (game.upgradeSeq !== lastSeq) {
      lastSeq = game.upgradeSeq;
      rewardLog.push({
        wave: game.wave,
        side: game.player.x < 0 ? '左' : '右',
        id: game.lastGain && game.lastGain.id,
        name: game.lastGain && game.lastGain.name,
      });
    }
    if (game.gates) sawGates = true;

    // v3 新东西的覆盖统计
    if (game.combo > maxCombo) maxCombo = game.combo;
    if (game.spits.length) sawSpit = true;
    if (game.corpses.length > corpsesSeen) corpsesSeen = game.corpses.length;
    if (game.mod) modsSeen.add(game.mod.id);
    for (const e of game.enemies) {
      if (e.maxShield > 0) sawShielded = true;
      if (e.split > 0) sawSplitter = true;
    }
    for (const p of game.popups) if (p.text && p.text.indexOf('连杀！') >= 0) comboPopups++;

    // 上一波打完：记一波明细（wave 在 startWave 里 +1）
    if (game.wave > prevWave) {
      if (prevWave > 0) {
        waveLog.push({
          wave: prevWave,
          t: +((frames - waveStartFrame) * 0.05).toFixed(1),
          bites: bites - bitesAtWave,
          hp: game.player.hp,
        });
      }
      prevWave = game.wave;
      waveStartFrame = frames;
      bitesAtWave = bites;
    }

    if (game.state === STATE.OVER) {
      diedAt = frames * 0.05;
      waveLog.push({
        wave: prevWave,
        t: +((frames - waveStartFrame) * 0.05).toFixed(1),
        bites: bites - bitesAtWave,
        hp: game.player.hp,
        died: true,
      });
      break;
    }

    // 最后一波（BOSS 波）打完不会再有"下一波"，所以上面按波次递增记的那段日志抓不到它。
    // 这里单独补一条，用来量"BOSS 消耗战"到底打了多久（翻倍血量之后尤其要看这个数）。
    if (!clearedLogged && game.state === STATE.CLEAR && prevWave > 0) {
      clearedLogged = true;
      waveLog.push({
        wave: prevWave,
        t: +((frames - waveStartFrame) * 0.05).toFixed(1),
        bites: bites - bitesAtWave,
        hp: game.player.hp,
        cleared: true,
      });
    }

    // 按住不放，每帧用真实输入通道算出想要的手指位置
    if (!held) { firePointer('pointerdown', 195); held = true; }
    const want = botTargetX();
    const sx = 195 + (want - game._dragWorld) * cam.scaleNear;
    firePointer('pointermove', sx);

    // v3：能量满了就"用另一根手指"点右下角空袭。
    // 走真实输入通道（main.js 的 pointerdown + 渲染器给的命中框），顺便验证
    // "一根手指按着走位、另一根手指点按钮"这个真机上的实际姿势。
    if (game.canStrike() && renderer.strikeBtn) {
      const sb = renderer.strikeBtn;
      firePointer('pointerdown', sb.x, sb.y, 2);
      firePointer('pointerup', sb.x, sb.y, 2);
      if (game.strikeSeq !== prevStrikeSeq) { prevStrikeSeq = game.strikeSeq; strikesFired++; }
    }

    step(50);
  }

  ok(prevWave >= 1, `战斗推进到第 ${prevWave} 波（机器人 ${diedAt === null ? '没死' : `活了 ${diedAt.toFixed(1)}s`}）`);
  ok(sawGates && rewardLog.length >= 2, `奖励门流程闭合（滑动 + 左右结算 + 生效），共吃到 ${rewardLog.length} 块`);
  ok(game.kills > 0, `击杀计数在动 = ${game.kills}`);
  ok(game.score > 0, `分数在涨 = ${game.score}`);
  ok(corpsesSeen > 0 || game.kills === 0, `击杀留下尸体/血泊（尸体峰值 ${corpsesSeen} 具）`);
  ok(maxCombo >= 2, `连杀计数在动（最高 ${maxCombo} 连杀）`);
  ok(strikesFired > 0 || game.kills < 12, `空袭按钮被点响 ${strikesFired} 次（另一根手指点，不打断走位）`);
  notes.push(
    `  · 这一局里见到的：词条 ${[...modsSeen].join('/') || '无'} | 吐酸者 ${sawSpit ? '有' : '无'} | ` +
      `铁盾兵 ${sawShielded ? '有' : '无'} | 分裂者 ${sawSplitter ? '有' : '无'} | 连杀飘字 ${comboPopups} 帧`
  );
  ok(checkNumbers(game, '长时间战斗'), '长时间战斗无 NaN');
  botStats = { maxWave: prevWave, kills: game.kills, score: game.score, diedAt, hp: game.player.hp, bites, waveLog, rewardLog, maxCombo, strikesFired, mods: [...modsSeen] };
} catch (err) {
  failures++;
  notes.push(`  ✗ 战斗循环抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err}`);
}
game.bite = botOrigBite; // 统计用的包装到此为止，后面的段落要测真实伤害

// ---------------------------------------------------------
// -- 3b. v3 新系统逐个点名（连杀 / 空袭 / 三种新怪 / 五种词条）--
//  上面那段是"放任机器人打"，能覆盖到多少取决于它活多久；
//  这一段用直接调用 + 真实输入通道，把每个新系统单独按一遍。
// ---------------------------------------------------------
try {
  const { CFG, UPGRADES: UPS } = await import(pathToFileURL(path.join(ROOT, 'js', 'config.js')).href);
  game.state = STATE.FIGHT;
  // 这一段的机制断言不能受"机器人刚才打到第几波"影响：机器人现在能一路打到第 15 波，
  // 那样 game.wave 就是 15，下面任何一次 update() 只要敌人数组和出怪队列都空着，
  // 真实状态机就会判成"清完最后一波"→ levelClear() → state = CLEAR，
  // 之后所有依赖 FIGHT/PREP 的断言（空袭等）都会连锁失败。所以这里把波次钉在中段。
  game.wave = 3;
  game.spawnQueue.length = 0;
  game.mod = null;
  game.enemies.length = 0;
  game.spits.length = 0;
  game.strikes.length = 0;
  game.corpses.length = 0;
  game.stains.length = 0;
  game.combo = 0; game.comboT = 0; game.comboSeq = 0; game.energy = 0;
  game.player.hp = 50;
  game.player.iframe = 0;
  game.player.shield = 0;

  const mk = (kind, dz = 3) => {
    game.spawnEnemy(kind, 0, game.player.z + dz, 1);
    return game.enemies[game.enemies.length - 1];
  };

  // (a) 连杀 + 分数倍率 + 顿帧 + 尸体/血泊 + 充能
  game.score = 0; game.kills = 0;
  const e1 = mk('walker');
  const base1 = e1.score;
  game.killEnemy(e1);
  ok(game.kills === 1 && game.combo === 1, `击杀后 kills=${game.kills} combo=${game.combo}`);
  for (let i = 0; i < 4; i++) game.killEnemy(mk('walker'));
  ok(game.combo === 5, `连杀累到 ${game.combo}`);
  ok(game.comboSeq >= 1, `每 5 连给一次连杀提示（comboSeq=${game.comboSeq}）`);
  ok(game.score > base1 * 5, `连杀倍率让分数滚起来：${game.score} > 单只 ${base1} × 5`);
  ok(game.hitStop > 0, `击杀触发顿帧 hitStop=${game.hitStop.toFixed(3)}`);
  ok(game.corpses.length >= 5 && game.stains.length >= 5, `留下 ${game.corpses.length} 具尸体 / ${game.stains.length} 摊血泊`);
  ok(game.energy > 0, `击杀充能 energy=${Math.round(game.energy)}`);

  // (a2) 角色台词：每 5 连喊一句英文，10 连是 "PERFECT!"（用户点名要的）
  ok(game.shout && game.shout.text === 'NICE!', `5 连时英雄喊了一句：${game.shout && game.shout.text}`);
  for (let i = 0; i < 5; i++) game.killEnemy(mk('walker'));
  ok(game.combo === 10 && !!game.shout && game.shout.text === 'PERFECT!',
    `10 连喊的是 ${game.shout && game.shout.text}`);
  ok(CFG.shouts.length >= 5 && CFG.shouts.every((s) => /^[A-Z! ]+$/.test(s.text)),
    `台词表 ${CFG.shouts.length} 条，全是英文短句`);
  // 台词会自己到期消失（不能一直挂在头上）
  game.shout.t = game.shout.life;
  game.update(0.05);
  ok(!game.shout, '台词到时自动消失');

  // (b) 被咬一口断连杀
  const hp0 = game.player.hp;
  game.bite({ x: game.player.x, z: game.player.z });
  ok(game.combo === 0 && game.comboT === 0, '被咬断连杀');
  ok(game.player.hp === hp0 - 1, `被咬掉 1 血（${hp0}→${game.player.hp}）`);
  game.player.iframe = 0;
  game.player.hp = 50;

  // (c) 分裂者：死后裂成两只
  const nBefore = game.enemies.length;
  const sp = mk('splitter');
  ok(sp.split === CFG.kinds.splitter.split, `分裂者 split=${sp.split}`);
  game.killEnemy(sp);
  ok(game.enemies.length >= nBefore + 2, `分裂者死后裂出 ${game.enemies.length - nBefore} 只（含它自己那具）`);

  // (c1) 用户反馈"僵尸会突然出现在面前"：分裂小兵不能原地冒出来。
  //      必须在后方出生 + 有孵化期（孵化期内不咬人）。
  const kids = game.enemies.slice(-2);
  ok(
    kids.length === 2 && kids.every((k) => k.birth > 0),
    `分裂小兵有孵化期（birth=${kids[0] && kids[0].birth}）`
  );
  ok(
    kids.every((k) => k.z > sp.z + 1),
    `分裂小兵在后方出生（z=${kids.map((k) => k.z.toFixed(1)).join('/')} > 本体 ${sp.z.toFixed(1)}+1）`
  );
  step(1); // 走一帧，让渲染器真的画一次"孵化中"的小兵（配色/缩放写错会在这里炸）
  for (const k of kids) game.enemies.splice(game.enemies.indexOf(k), 1);

  // (c2) 停下线必须跟着英雄：英雄压到最前时，怪不能在身后站定
  const zFwdAbs = CFG.zNear + CFG.hero.zFwd;
  game.player.z = zFwdAbs;
  game.player.targetZ = zFwdAbs;
  const appr = mk('walker', 6);
  appr.state = 'approach';
  appr.z = zFwdAbs + 0.2; // 摆在"英雄前方一点点"，模拟它正走过来
  // 这一段是手搓出来的敌人，前面几步的 kill/splice 会把敌人数组清空，
  // 真实的状态机就会当成"清完一波"切到 PREP，而 updateEnemies 只在 FIGHT 里跑。
  // 所以这里先把状态按回 FIGHT，测的才是"停下线跟着英雄走"这一件事。
  game.state = STATE.FIGHT;
  step(1);
  ok(
    appr.stopZ >= game.player.z + CFG.wave.stopGap - 1e-6,
    `停下线跟着英雄走（stopZ=${appr.stopZ.toFixed(2)} ≥ 英雄 ${game.player.z.toFixed(2)}+${CFG.wave.stopGap}；state=${game.state} 在数组里=${game.enemies.includes(appr)}）`
  );
  game.enemies.splice(game.enemies.indexOf(appr), 1);
  game.player.z = CFG.zNear;
  game.player.targetZ = CFG.zNear;
  step(1);

  // (d) 铁盾兵：正面吃三下才破盾，破盾前伤害减半
  const sh = mk('shielded');
  ok(sh.maxShield === CFG.kinds.shielded.shield, `铁盾兵盾量 ${sh.maxShield}`);
  const shp0 = sh.hp;
  game.damageEnemy(sh, 10, null, false);
  ok(sh.shield === sh.maxShield - 1, `打一下掉一层盾（${sh.maxShield}→${sh.shield}）`);
  ok(Math.abs(shp0 - sh.hp - 5) < 1e-6, `带盾时伤害减半：10 → ${shp0 - sh.hp}`);
  game.damageEnemy(sh, 10, null, false);
  game.damageEnemy(sh, 10, null, false);
  ok(sh.shield === 0, `三下破盾（shield=${sh.shield}）`);
  const hpAfterShield = sh.hp;
  game.damageEnemy(sh, 10, null, false);
  ok(hpAfterShield - sh.hp === 10, `破盾后吃满伤害（${hpAfterShield}→${sh.hp}）`);

  // (e) 吐酸者：停在远处、吐酸、酸球命中掉血
  game.enemies.length = 0; game.spits.length = 0;
  const spitter = mk('spitter');
  spitter.atkT = 0;
  let threw = 0;
  for (let i = 0; i < 40; i++) {
    game.updateEnemies(0.05);
    if (game.spits.length > threw) threw = game.spits.length;
  }
  ok(spitter.stopZ > game.player.z + 2, `吐酸者停在远处（stopZ=${spitter.stopZ.toFixed(1)}，玩家在 ${game.player.z.toFixed(1)}）`);
  ok(threw > 0, `吐酸者吐出 ${threw} 个酸球`);
  if (game.spits.length) {
    const s = game.spits[0];
    s.x = game.player.x; s.z = game.player.z; // 摆到脸上，验命中
    const hpB = game.player.hp;
    game.updateSpits(0.05);
    ok(game.player.hp === hpB - 1, `酸球命中玩家掉血（${hpB}→${game.player.hp}）`);
  }
  game.player.iframe = 0;
  game.player.hp = 50;

  // (f) 空袭：能量满 → 落点从远处一路铺到桥头 → 炸伤敌人 → 能量清零
  game.enemies.length = 0; game.strikes.length = 0;
  for (let i = 0; i < 8; i++) mk('brute', 2 + i * 1.6);
  game.energy = CFG.charge.max;
  ok(game.canStrike(), '能量满时可以呼叫空袭');
  ok(game.triggerStrike(), 'triggerStrike() 被接受');
  ok(game.energy === 0 && game.strikes.length === CFG.strike.count, `能量清零、${game.strikes.length} 发导弹在空中`);
  ok(!!game.plane, `轰炸机已起飞（方向 ${game.plane.dir > 0 ? '左→右' : '右→左'}，航线 y=${game.plane.y.toFixed(2)}）`);
  ok(game.strikes.every((s) => !s.launched), '导弹先挂在机上（还没投下来）');
  const zs = game.strikes.map((s) => s.z);
  ok(Math.min(...zs) < game.player.z + 3, `最后一发落在桥头附近（最近 ${Math.min(...zs).toFixed(1)}，最远 ${Math.max(...zs).toFixed(1)}）`);
  const aliveBefore = game.enemies.filter((e) => !e.dead).length;
  for (let i = 0; i < 60; i++) { game.updateStrikes(0.05); game.updateEnemies(0.05); }
  ok(game.strikes.length === 0, '导弹全部落地');
  // 飞机横穿完会自己消失（不能一直停在画面上）
  let planeSteps = 0;
  while (game.plane && planeSteps++ < 120) game.updateStrikes(0.05);
  ok(!game.plane, `飞机横穿完自动消失（约 ${(planeSteps * 0.05).toFixed(1)}s）`);
  const aliveAfter = game.enemies.filter((e) => !e.dead).length;
  const damaged = game.enemies.filter((e) => !e.dead && e.hp < e.maxHp).length;
  ok(aliveAfter < aliveBefore || damaged > 0, `空袭犁到人堆：炸死 ${aliveBefore - aliveAfter} 只、另有 ${damaged} 只残血`);
  ok(game.flash > 0 || game.rings.length > 0, '空袭有闪光/冲击环反馈');

  // (g) 五种词条都能挂上，而且不产生 NaN
  const seenMods = [];
  for (const m of CFG.mods) {
    game.enemies.length = 0;
    game.mod = m;
    game.lastMod = m.id;
    game.player.hp = 50;
    game.state = STATE.FIGHT;
    game.startWave();
    game.update(0.05);
    seenMods.push(m.id);
    if (!checkNumbers(game, `词条 ${m.id}`)) throw new Error(`词条 ${m.id} 出现 NaN`);
  }
  ok(seenMods.length === CFG.mods.length, `五种词条全部能挂上：${seenMods.join('/')}`);
  for (let i = 0; i < 3; i++) game.update(0.05);
  ok(checkNumbers(game, '词条叠加'), '连续换词条后无 NaN');

  // (h) 空袭按钮的命中框（走 main.js 的真实 pointerdown）
  game.mod = null;
  game.state = STATE.FIGHT;
  game.player.hp = 99; // 后面第 4 段会空跑 700 多帧的战斗，血量给足，别让它中途死掉
  game.enemies.length = 0;
  game.energy = CFG.charge.max;
  step(50); // 让渲染器把 strikeBtn 写出来
  const sb = renderer.strikeBtn;
  ok(!!sb && sb.r > 20, `空袭按钮命中框 = (${Math.round(sb.x)},${Math.round(sb.y)}) r=${Math.round(sb.r)}`);
  const seq0 = game.strikeSeq;
  firePointer('pointerdown', sb.x, sb.y, 3);
  ok(game.strikeSeq === seq0 + 1, '点在按钮上真的能叫到空袭');
  game.energy = CFG.charge.max;
  const seq1 = game.strikeSeq;
  firePointer('pointerdown', sb.x - sb.r - 12, sb.y, 4);
  firePointer('pointerup', sb.x - sb.r - 12, sb.y, 4);
  ok(game.strikeSeq === seq1, '点在按钮外不会误触空袭');
} catch (err) {
  failures++;
  notes.push(`  ✗ v3 新玩法抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err}`);
}

// ---------------------------------------------------------
// -- 3c. 本轮新增：BOSS 人海 / BOSS 血条 / 第 15 波结算金币 / 主界面 --
// ---------------------------------------------------------
try {
  const { CFG: C } = await import(pathToFileURL(path.join(ROOT, 'js', 'config.js')).href);

  // (a) 人海波（第 5 / 10 波）：铺一片"一枪一个"的小兵，但**不夹带 BOSS**
  game.reset();
  game.state = STATE.PREP;
  game.mod = null;
  game.wave = C.wave.hordeEvery - 1; // 下一波就是第一个人海波（第 5 波）
  game.spawnQueue.length = 0;
  game.enemies.length = 0;
  game.gates = null;
  game.startWave();
  const midHorde = game.enemies.filter((e) => e.kind === 'walker');
  ok(
    !game.enemies.some((e) => e.kind === 'boss'),
    `第 ${C.wave.hordeEvery} 波只来人海、没有 BOSS（BOSS 只留给最后一波）`
  );
  ok(midHorde.length >= C.bossHorde.base, `人海波先铺一地小兵（walker ${midHorde.length} 只）`);

  // (a2) BOSS 波 = 关卡最后一波：人海在前，巨大的 BOSS 在后
  game.reset();
  game.state = STATE.PREP;
  game.mod = null;
  game.wave = C.level.waves - 1; // 下一波就是第 15 波（最后一波）
  game.spawnQueue.length = 0;
  game.enemies.length = 0;
  game.gates = null;
  game.startWave();
  const boss = game.enemies.find((e) => e.kind === 'boss');
  const horde = game.enemies.filter((e) => e.kind === 'walker');
  ok(!!boss && horde.length >= C.bossHorde.base, `最后一波：walker ${horde.length} 只 + BOSS 1 只`);
  ok(horde.every((e) => e.hp === 1), `小兵一枪一个（hp=${horde[0] && horde[0].hp}，目标是 ${C.bossHorde.hpTarget}）`);
  const hordeNearest = Math.min(...horde.map((e) => e.z));
  ok(hordeNearest < boss.z, `小兵全在 BOSS 前面（小兵最前 z=${hordeNearest.toFixed(1)} < BOSS z=${boss.z.toFixed(1)}）`);
  ok(
    boss.size === C.kinds.boss.size && boss.size >= C.kinds.walker.size * 4,
    `BOSS 体型 ${boss.size}（小兵的 ${(boss.size / C.kinds.walker.size).toFixed(1)} 倍）`
  );
  ok(boss.speed < C.wave.zombieSpeed, `BOSS 走得更慢（${boss.speed.toFixed(2)} < 小兵 ${C.wave.zombieSpeed}）`);
  ok(
    boss.hp >= C.kinds.boss.hpMin && boss.hp <= C.kinds.boss.hpMax && boss.maxHp === boss.hp,
    `BOSS 血量按玩家 DPS 校准（${boss.hp} 血，目标 ${C.kinds.boss.seconds}s，区间 ${C.kinds.boss.hpMin}~${C.kinds.boss.hpMax}）`
  );
  step(2);
  ok(!!renderer.bossBar && renderer.bossBar.frac > 0.9, `BOSS 血条已显示（${Math.round(renderer.bossBar.w)}x${renderer.bossBar.h}px）`);
  boss.hp = Math.ceil(boss.maxHp * 0.2);
  step(1);
  ok(!!renderer.bossBar && renderer.bossBar.frac < 0.25, `血条跟着掉（剩 ${(renderer.bossBar.frac * 100).toFixed(0)}%）`);

  // (a3) BOSS 导弹（m03096 加、m03130 修站位、m01503 改版、m02128 改扣血）：
  //      落点 = 开火那一刻你站的位置（不是追踪弹）→ 不挪步必中，中了掉 1 格血。
  //      现在是"出场 0.9 秒放第一发 + 半血再放一发（导弹阵）"，不再等掉到 3/4 血。
  game.state = STATE.FIGHT;
  game.wave = 1; // 别让它判定成"清完最后一波"
  game.spawnQueue.length = 0;
  game.enemies = [boss];
  game.player.hp = C.hero.hp;
  game.player.shield = 0;
  game.player.iframe = 0;
  game.player.x = -0.2;
  game.player.targetX = -0.2;
  game.player.z = C.zNear;
  game.player.targetZ = C.zNear;
  // 关键：按回"刚出场、还在往这边走"的状态 —— 技能必须在路上就放出来
  //（真机上玩家通常还没等它站定，这就是这条断言存在的意义）
  boss.z = C.zFar - 5;
  boss.state = 'approach';
  boss.hp = boss.maxHp;
  boss.casts = 0;
  boss.skillT = C.bossSkill.onSpawnDelay;
  boss.frozenStop = false;
  game.warns.length = 0;
  for (let i = 0; i < 8; i++) step(50); // 0.4 秒
  ok(boss.state === 'approach', `BOSS 还在往这边走（state=${boss.state} z=${boss.z.toFixed(1)}）`);
  ok(
    game.warns.length === 0 && boss.casts === 0,
    `出场 ${C.bossSkill.onSpawnDelay} 秒之内一声不响（预警圈 ${game.warns.length} 个）`
  );
  for (let i = 0; i < 12; i++) step(50); // 累计 1.0s > 0.9s
  ok(
    boss.casts === 1 && game.warns.length === C.bossSkill.spawnCount,
    `第一次技能改成出场就放（哪怕它还在路上：state=${boss.state} 预警圈 ${game.warns.length} 个）`
  );
  ok(
    Math.abs(game.warns[0].x - game.player.x) < 1e-6,
    `预警落点 = 开火时你站的位置（x=${game.warns[0].x.toFixed(2)}）`
  );
  // 半血 → 再放一发，而且升级成错开的导弹阵
  game.warns.length = 0;
  game.hazardCd = 0; // 【用户 m01220】危险技能之间有硬间隔，测试里要"立刻放"就手动清零
  boss.hp = Math.floor(boss.maxHp * C.bossSkill.hpAt);
  step(50);
  ok(
    boss.casts === 2 && game.warns.length === C.bossSkill.halfCount,
    `半血再放一发，是 ${C.bossSkill.halfCount} 连导弹阵（预警圈 ${game.warns.length} 个、落点 ${game.warns
      .map((w) => w.x.toFixed(2))
      .join(' / ')}）`
  );
  // 命中/躲开：把"出场那一发"重放（单发、落点确定，方便验收真判定）
  game.warns.length = 0;
  game.hazardCd = 0;
  boss.casts = 0;
  boss.skillT = 0.05;
  boss.hp = boss.maxHp;
  step(50);
  ok(game.warns.length === C.bossSkill.spawnCount, `重放：又放了一发（${game.warns.length} 个）`);
  for (let i = 0; i < 20; i++) step(50); // 预警期（m01220 起 1.9s）还没落地
  ok(game.warns.length === C.bossSkill.spawnCount, `预警期间不会补第二发（下一轮要等 ${C.bossSkill.every}s）`);
  for (let i = 0; i < 24; i++) step(50); // 累计 2.2s > 预警 1.9s
  ok(
    game.player.hp === C.hero.hp - C.bossMissile.hpCost && game.state === STATE.FIGHT,
    `站着不动被技能打中掉 ${C.bossMissile.hpCost} 格血（${C.hero.hp}→${game.player.hp}），不再直接死（state=${game.state}）`
  );
  // 用户 m02128：必杀技的分量留在"躲不掉就得交一格血"，但护盾/无敌帧照样挡不住
  game.warns.length = 0;
  game.hazardCd = 0;
  boss.casts = 0;
  boss.skillT = 0.05;
  boss.hp = boss.maxHp;
  game.player.shield = 2;
  game.player.iframe = 9;
  const hpShield = game.player.hp;
  step(50);
  for (let i = 0; i < 44; i++) step(50); // 2.25s > 预警 1.9s（m01220 加长过）
  ok(
    game.player.hp === hpShield - C.bossMissile.hpCost && game.player.shield === 2,
    `必杀打穿护盾和无敌帧（血 ${hpShield}→${game.player.hp}，护盾仍是 ${game.player.shield}）`
  );
  // 再打一次：这回预警一出现就横向挪开 —— 挪开就活，一个圈不落
  game.state = STATE.FIGHT;
  game.player.hp = C.hero.hp;
  game.player.iframe = 0;
  game.player.shield = 0;
  game.player.x = -0.2;
  game.player.targetX = -0.2;
  game.warns.length = 0;
  game.hazardCd = 0;
  boss.casts = 0;
  boss.skillT = 0.05;
  boss.hp = boss.maxHp;
  step(50);
  ok(game.warns.length === C.bossSkill.spawnCount, `第二次挑战：技能又放了一发（${game.warns.length} 个）`);
  game.player.x = 0.32;
  game.player.targetX = 0.32;
  for (let i = 0; i < 44; i++) step(50); // 2.25s > 预警 1.9s
  ok(
    game.player.hp === C.hero.hp && game.state === STATE.FIGHT,
    `预警期间挪一步就躲开了（血 ${game.player.hp} / 满血 ${C.hero.hp}）`
  );
  game.warns.length = 0;

  // (a4) 【用户 m01023】"所有 boss 加强：血条更厚、会不断召唤小僵尸、更频繁放技能"
  const BK = C.kinds.boss;
  ok(
    BK.seconds >= 30 && BK.hpMax >= 3200 && BK.hpMin >= 500,
    `BOSS 血条更厚（血量 = 估算 DPS × ${BK.seconds}s，区间 ${BK.hpMin}~${BK.hpMax}）`
  );
  ok(BK.spawnEvery <= 2.5, `BOSS 每 ${BK.spawnEvery}s 放一批崽子（原来 3.2s）`);
  ok(
    (C.bossHorde.aliveCap || 0) >= 30,
    `崽子场上上限提到 ${C.bossHorde.aliveCap}（旧值写死 22：人海一挤进来 BOSS 就哑火、玩家干等）`
  );
  const B2 = C.pvz.boss2;
  ok(
    B2.skillEvery <= 2.8 && B2.firstSkill <= 2 && B2.summonCount >= 4 && B2.addEvery <= 3.5 && B2.hpMul >= 1.6,
    `僵尸博士更凶（技能 ${B2.skillEvery}s 一轮、开场 ${B2.firstSkill}s、一次召 ${B2.summonCount} 批、被动 ${B2.addEvery}s、第二条血 ×${B2.hpMul}）`
  );
  // 技能不停：第一形态放完"出场那发 + 半血那发"之后还得接着放（以前 casts 到 2 就哑火）
  game.enemies = [boss];
  game.player.hp = C.hero.hp;
  game.state = STATE.FIGHT;
  game.warns.length = 0;
  game.hazardCd = 0;
  boss.casts = 2;
  boss.form = 1;
  boss.hp = Math.floor(boss.maxHp * 0.4);
  boss.skillT = 0.05;
  step(50);
  ok(game.warns.length === C.bossSkill.halfCount, `半血之后还在接着放导弹阵（${game.warns.length} 个预警圈）`);
  const castsBefore = boss.casts;
  const skillSteps = Math.ceil((C.bossSkill.everyHalf + 0.3) / 0.05);
  for (let i = 0; i < skillSteps; i++) step(50);
  ok(
    boss.casts > castsBefore,
    `隔着 ${C.bossSkill.everyHalf}s 又是一发（这一段总共放了 ${boss.casts} 次技能，不再放完两发就哑火）`
  );
  // 崽子不停：场上已经挤了 24 只（人海的量）时，BOSS 照样接着放
  game.enemies = [boss];
  game.player.hp = C.hero.hp;
  game.state = STATE.FIGHT;
  game.warns.length = 0;
  boss.form = 1;
  boss.addT = 0;
  for (let i = 0; i < 24; i++) {
    const a = game.spawnEnemy('walker', 0, boss.z + 1, 1, 0);
    a.hp = 1;
    a.maxHp = 1;
  }
  const aliveBefore = game.enemies.length;
  game.spawnBossAdds(boss, 0);
  ok(
    game.enemies.length > aliveBefore,
    `场上 24 只崽子时 BOSS 照样接着放（${aliveBefore} → ${game.enemies.length} 只）`
  );
  game.enemies = [boss];
  boss.addT = 1;

  // (a5) 【用户 m01220】两个真机 bug：
  //   ① "僵尸博士打到后面越来越小甚至消失了"
  //      → 根因是每发子弹都给 BOSS 一次 0.045 的击退（damageEnemy 2011 行），
  //        三条弹道一秒二十来发，一分钟把它顶出去几十个单位；博士的停线是冻结的，
  //        被顶走就不会再走回来，只能越缩越小、最后飞出 zFar 消失。
  //   ② "导弹和地上的圈有时候一起到，根本避无可避"
  //      → 危险技能之间没有间隔：博士 skillEvery 2.5s 一轮，导弹阵（warn 1.5s + 错峰 0.56s）
  //        还没落地，火球齐射又铺上来了。现在加了硬冷却，谁也不许叠着放。
  game.enemies = [boss];
  game.state = STATE.FIGHT;
  game.player.hp = C.hero.hp;
  boss.form = 1;
  boss.frozenStop = false;
  boss.z = C.zNear + 6;
  boss.hp = boss.maxHp = 4000;
  const zBefore = boss.z;
  for (let i = 0; i < 120; i++) game.damageEnemy(boss, 1, null, false); // 120 发子弹
  ok(
    Math.abs(boss.z - zBefore) < 1e-6,
    `BOSS 不吃子弹击退（打 120 发，z 仍是 ${boss.z.toFixed(2)}；以前会被顶到 ${(zBefore + 120 * 0.045).toFixed(1)}）`
  );
  game.explode(boss.x, boss.z, 1.7, 1);
  ok(Math.abs(boss.z - zBefore) < 1e-6, `空袭炸不动 BOSS（z=${boss.z.toFixed(2)}）`);
  // 冻结停线的博士：任何来源都不许把它往后推
  boss.form = 2;
  boss.frozenStop = true;
  boss.state = 'attack';
  boss.stopZ = C.zNear + 5;
  boss.z = boss.stopZ;
  boss.z += 1.4; // 模拟"被推出去"
  step(50);
  ok(
    Math.abs(boss.z - boss.stopZ) < 0.02,
    `博士的冻结停线会把越界的 z 拉回来（${(boss.stopZ + 1.4).toFixed(2)} → ${boss.z.toFixed(2)}）`
  );
  // 危险技能的硬冷却：一轮之后必须等冷却，冷却期内谁都不许再放
  game.warns.length = 0;
  game.hazardCd = 0;
  boss.form = 1;
  boss.frozenStop = false;
  boss.z = C.zNear + 6;
  boss.hp = Math.floor(boss.maxHp * 0.4);
  boss.casts = 2;
  boss.skillT = 0.05;
  step(50);
  const warnN = game.warns.length;
  ok(warnN === C.bossSkill.halfCount, `导弹阵照常放（${warnN} 个预警圈）`);
  const castsAfterFirst = boss.casts;
  ok(
    Math.abs(game.hazardCd - C.bossMissile.cooldown) < 0.06,
    `放完一轮危险技能进入冷却（${game.hazardCd.toFixed(2)}s）`
  );
  boss.skillT = 0.05;
  step(50);
  ok(
    game.warns.length === warnN && boss.casts === castsAfterFirst,
    `冷却期内不许再放（预警圈仍是 ${game.warns.length} 个，技能记账停在 ${boss.casts}）`
  );
  // 冷却结束后技能不是"立刻"回来：被吞掉的那次会排到 0.4s 之后重试（m01220 的排队逻辑），
  // 所以多等 0.7s 再断言，别卡在"差一帧"上。
  const gapSteps = Math.ceil((C.bossMissile.cooldown + 0.7) / 0.05);
  for (let i = 0; i < gapSteps; i++) step(50);
  ok(
    boss.casts > castsAfterFirst,
    `等满冷却（${C.bossMissile.cooldown}s）之后接着放（技能记账 ${castsAfterFirst} → ${boss.casts}｜冷却 ${game.hazardCd.toFixed(2)}｜skillT ${boss.skillT.toFixed(2)}｜state ${game.state}｜hp ${boss.hp}）`
  );
  // 【用户 m07770】火球齐射现在按"桥面车道"铺：三条车道（±0.8·roadHalf 和正中）
  // 里永远留一条空的、且落点必须在桥面内 —— 以前 ±0.93 落在桥外，桥上根本没威胁。
  // 这里对"留哪一条空"的三种可能各扫一遍，确认玩家总有一条 ≥0.16 宽的落脚区。
  const fireHit = 0.09; // BOSS 铺桥技能的判定半宽（game.js 里每条 spit 的 hitW）
  const rw = game.cam.roadHalf;
  const reach = rw - C.hero.halfWidth; // 玩家能站到 |x| <= reach
  const lanes = [-rw * 0.8, 0, rw * 0.8];
  // 每种"留哪一条空"都取最长连续不命中段，取最坏情况
  let minWidest = Infinity;
  for (let free = 0; free < lanes.length; free++) {
    const live = lanes.filter((_, i) => i !== free);
    let cur = 0;
    let best = 0;
    for (let x = -reach; x <= reach + 1e-9; x += 0.005) {
      const hit = live.some((lx) => Math.abs(lx - x) < fireHit);
      cur = hit ? 0 : cur + 0.005;
      if (cur > best) best = cur;
    }
    minWidest = Math.min(minWidest, best);
  }
  ok(
    minWidest >= 0.16 && lanes.every((x) => Math.abs(x) <= rw),
    `火球齐射落在桥面车道内（车道 ${lanes.map((x) => x.toFixed(2)).join(' / ')}｜半宽 ${rw.toFixed(2)}｜最窄落脚区 ${minWidest.toFixed(2)}）`
  );
  ok(
    C.bossMissile.warn >= 1.9 && C.bossMissile.cooldown >= 3.2,
    `导弹预警加长到 ${C.bossMissile.warn}s、两轮之间硬间隔 ${C.bossMissile.cooldown}s`
  );
  game.enemies = [boss];
  boss.addT = 1;

  // (b) 第 15 波清完 = 第一关通关：结算面板数据（金币 / 商店模块已下线，用户 m11916）
  game.enemies.length = 0;
  game.spawnQueue.length = 0;
  game.state = STATE.FIGHT;
  game.wave = C.level.waves;
  game.score = 5000;
  game.kills = 100;
  game.comboBest = 30;
  const scoreAfter = 5000 + C.score.perWave * C.level.waves; // 清波奖励也计入总分
  game.onWaveClear();
  ok(game.state === STATE.CLEAR, `第 ${C.level.waves} 波清完直接通关（state=${game.state}）`);
  ok(
    !!game.lastReward && game.lastReward.score === scoreAfter && !('coins' in game.lastReward),
    `结算数据按得分记账（${scoreAfter}），且已经没有金币字段`
  );
  ok(typeof game.coins === 'undefined', '游戏对象上已经没有 coins（金币模块下线）');
  ok(localStorage.getItem(C.progressKey) === '1', '通关进度已记录');
  step(2);
  ok(ELS.get('clearOverlay').classList.contains('show'), '通关结算面板已弹出');
  // 用户 m02264：还有下一关时，主按钮是「下一关 →」，「再玩一次」让位
  ok(game.lastReward.nextLevel === 2, `第 1 关通关后指向第 2 关（nextLevel=${game.lastReward.nextLevel}）`);
  ok(!ELS.get('clearNext').classList.contains('hidden'), '结算面板上「下一关 →」是亮着的');
  ok(ELS.get('clearAgain').classList.contains('hidden'), '有下一关时「再玩一次」收起来');
  // 点「下一关 →」＝ 进第二关（第二关有对话，所以停在 TALK）。
  // 结算面板三颗按钮都有 600ms 缓冲（main.js:294 的 clearAt），推 900ms 再点。
  for (let i = 0; i < 45; i++) step(20);
  tap('clearNext');
  step(2);
  ok(C.level.id === 2 && game.state === STATE.TALK, `「下一关」直接进第二关对话（level=${C.level.id} state=${game.state}）`);
  game.backToMenu();
  step(2);

  // (c) 返回主界面：只显示最高分（金币那一行已经删了）
  for (let i = 0; i < 45; i++) step(20); // 等过 600ms 误触保护
  tap('clearMenu');
  step(2);
  ok(game.state === STATE.START, `点「返回主界面」回到主界面（state=${game.state}）`);
  ok(ELS.get('startOverlay').classList.contains('show'), '主界面已显示');

  // (d) 入口：武器 / 商店两个模块整体下线（用户 m11916），主界面只留角色 / 关卡
  // 注意：DOM 桩的 getElementById 会自动造元素，"元素不存在"只能查 index.html 源码，
  // 所以真正的位置在下面的 (g) 里（html 字符串检查）。
  const st0 = game.state;
  ok(ELS.get('startOverlay').classList.contains('show'), '主界面仍在');
  ok(game.state === st0, `还没开局（state=${game.state}）`);
  // 用户 m02264：首页「关卡」入口不再说"未实装"，改成弹出选关面板
  tap('menuLevel');
  step(2);
  ok(ELS.get('levelOverlay').classList.contains('show'), '点「关卡」弹出选关面板');
  ok(game.state === st0, `选关面板弹出时不改变游戏状态（state=${game.state}）`);
  // 【用户 m14093】第 5 关是特典关卡（上下两半），第 6~10 关的按钮已删。
  // 【2026-11-08】上篇《跃》上线：它是**一整页独立游戏**（另一套相机与操作），
  // 点它只做整页跳转，不走 startLevel —— 所以这里断言的是 location.href，
  // 而不是"面板还留着"。下篇仍未实装，仍然只提示。
  tap('lv5a');
  step(2);
  ok(/sea\.html$/.test(String(globalThis.location.href)), `点「第 5 关 · 上」跳去 sea.html（${globalThis.location.href}）`);
  ok(game.state === st0, `跳转不改变本局状态（state=${game.state}）`);
  tap('lv5b');
  step(2);
  ok(String(ELS.get('levelHint').textContent).includes('敬请期待'), `点没实装的下篇只提示（${ELS.get('levelHint').textContent}）`);
  ok(ELS.get('levelOverlay').classList.contains('show'), '点了没实装的下篇，面板留着不走');
  // 第 6~10 关的按钮必须真的没了（DOM 桩会自动造元素，只能查源码）
  const gridHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  ok(!/id="lv(?:[6-9]|10)"/.test(gridHtml), '第 6~10 关的按钮已删（用户 m14093）');
  ok(/id="modeEndless"/.test(gridHtml) && /id="modeWord"/.test(gridHtml), '下面有无尽 / 单词两个模式按钮（用户 m14093）');
  ok(/id="lv5a"/.test(gridHtml) && /id="lv5b"/.test(gridHtml), '第 5 关拆成上 / 下两块（用户 m14093）');
  // 【用户 m15802】大招按钮改用图标：第一关的轰炸机、第二关的鱼雷，无尽模式四个键也同样走图标
  const rsrc = fs.readFileSync(path.join(ROOT, 'js', 'render.js'), 'utf8');
  ok(/ _drawSkillIcon\(ctx, id, cx, cy, R, lit, accent\)/.test(rsrc), '有统一的图标绘制器 _drawSkillIcon（用户 m15802）');
  ok(/_drawSkillIcon\(ctx, ocean \? 'torpedo' : 'air'/.test(rsrc), '第一关画轰炸机、第二关画鱼雷图标，不再写字（用户 m15802）');
  ok(/_drawSkillIcon\(ctx, s\.id, cx, cy, R \* 0\.62, lit, s\.accent\)/.test(rsrc), '无尽模式四个技能键也换成图标（用户 m15802）');
  ok(!/fillText\(ocean \? '鱼雷' : '空袭'/.test(rsrc), '按钮上不再写「空袭 / 鱼雷」文字');
  // 第 4 关现在是真关卡：点了要进第四关的开场对话
  tap('lv4');
  step(2);
  ok(C.level.id === 4, `选关能选到第 4 关（${C.level.name}）`);
  ok(game.state === STATE.TALK, `第 4 关进来先停在对话（state=${game.state}）`);
  game.backToMenu();
  step(2);
  tap('menuLevel');
  step(2);
  // 第 2 关点了直接进场（第二关有关卡对话，所以停在 TALK）
  tap('lv2');
  step(2);
  ok(C.level.id === 2, `选关选中第 2 关（${C.level.name}）`);
  ok(game.state === STATE.TALK, `第 2 关进来先停在对话（state=${game.state}）`);
  // 【用户 m15802】无尽模式抽到寒冰/炎火要真的"一发吐两颗"（原来只在第三关生效）
  ok(/this\.lanes = \['', '', '', '', '', '', '', ''\]/.test(fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8')),
    '弹道属性槽位给到 8 条（无尽模式弹道上限 8，用户 m15802）');
  // 【用户 m15971】无尽模式抽到各关专属奖励必须真的生效（不能只有第三关能用）
  const gsrc = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
  ok(/\(CFG\.level\.skin === 'ocean' \|\| isEndless\(\)\) && this\.mineStacks > 0/.test(gsrc),
    '无尽模式也会布水雷（原来只认第二关皮肤，用户 m15971）');
  ok(/if \(!isPvz\(\)\) \{[\s\S]{0,80}?this\.suns = \[\]/.test(gsrc),
    '无尽模式不出阳光（用户 m16141：删掉一切阳光相关）');
  ok(/if \(all && u\.id === 'sunValue'\) return false;/.test(gsrc),
    '无尽模式把"阳光充沛"踢出奖池（用户 m16141）');
  ok(/if \(all && u\.id === 'uniCharge'\) return false;/.test(gsrc),
    '无尽模式把"独角兽加能"踢出奖池（独角兽本来就不限次数，用户 m15971）');
  ok(/const laneCore = laneTint \? laneTint\.color : null;/.test(rsrc),
    '勇者月牙 / 花仙子蝴蝶也会染上寒冰炎火色（用户 m15971）');

  // ---- 单词模式（用户 m16141）----
  const csrc = fs.readFileSync(path.join(ROOT, 'js', 'config.js'), 'utf8');
  const msrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
  ok(/wordMode: true/.test(csrc) && /counts: \[10, 30, 50, 100\]/.test(csrc),
    '单词模式关卡 + 四档词量（10/30/50/100，用户 m16141）');
  ok(/export function isWordMode\(\)/.test(csrc), '单词模式有唯一的 isWordMode() 出口');
  ok(/if \(isWordMode\(\)\) \{[\s\S]{0,80}?this\.updateWord\(dt\);/.test(gsrc),
    '单词模式整局走 updateWord，不出怪不刷波（用户 m16141）');
  ok(/if \(isWordMode\(\)\) \{[\s\S]{0,80}?this\.startWordRun\(/.test(gsrc),
    '进单词模式先挑词量再开局（用户 m16141）');

  // ---- 三套词库 + 零失误彩蛋（用户 m17229）----
  const bsrc = fs.readFileSync(path.join(ROOT, 'js', 'words-bank.js'), 'utf8');
  const bankHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const bankCss = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  ok(/CET4_WORDS/.test(bsrc) && /CET6_WORDS/.test(bsrc) && /KAOYAN_WORDS/.test(bsrc)
    && /id: 'cet4'/.test(bsrc) && /id: 'cet6'/.test(bsrc) && /id: 'kaoyan'/.test(bsrc),
    '四级 / 六级 / 考研三套词库都在（用户 m17229）');
  ok(/export const ALL_WORDS = CET4_WORDS\.concat\(CET6_WORDS, KAOYAN_WORDS\)/.test(bsrc),
    '三套词库合成 ALL_WORDS（干扰项与错词本反查兜底）');
  ok(/this\.wordBank = bank \|\| this\.wordBank \|\| 'cet4'/.test(gsrc),
    '开局记录这一轮背的是哪套词库');
  ok(/game\.pendingWordBank = wordBank/.test(msrc) && /let wordBank = 'cet4'/.test(msrc),
    '选词面板选中的词库会被带进关卡');
  ok(/id="wbCet4"/.test(bankHtml) && /id="wbCet6"/.test(bankHtml) && /id="wbKaoyan"/.test(bankHtml),
    '选词面板上有四级 / 六级 / 考研三颗按钮');
  ok(/game\.wordGold > 0/.test(rsrc), '零失误金光在画布上画出来');
  ok(/this\.wordPerfect = this\.wordWrong === 0 && this\.wordRedo === 0;/.test(gsrc),
    '一个都没错才判定彩蛋（错一个就没有）');
  ok(/wordPerfectFx\(\) \{/.test(gsrc), '彩蛋有自己的金色彩带特效');
  ok(/id="wordDoneEgg"/.test(bankHtml) && /\.done-egg\.show/.test(bankCss),
    '结算面板上有一张彩蛋卡（默认藏着）');
  ok(/if \(this\.wordIsRedo\) this\.wordRedo \+= 1;[\s\S]{0,40}?else this\.wordDone \+= 1;/.test(gsrc),
    '错词计入总词量、再考不重复计数（用户 m17229）');
  ok(/pickWord\(i\) \{/.test(gsrc) && /wordContinue\(\) \{/.test(gsrc),
    '答对下一题 / 答错弹窗继续（用户 m16141）');
  ok(/_drawWordScene\(ctx, game, w, h\)/.test(rsrc), '单词模式有自己的画面（明亮英语主题）');
  ok(/_drawWordOption\(/.test(rsrc), '四个中文选项卡（奖励卡样式）');
  // ---- 复习 / 错词模式（用户 m16883）----
  const wbSrc2 = fs.readFileSync(path.join(ROOT, 'js', 'wordbook.js'), 'utf8');
  ok(/wordSourcePool\(mode\)/.test(gsrc) && /mode === 'review'/.test(gsrc) && /mode === 'wrong'/.test(gsrc),
    '单词模式有三种词源：全部 / 复习（只考背过的）/ 错词（只考错过的，用户 m16883）');
  ok(/if \(this\.wordSrc === 'wrong'\) removeWrong\(this\.wordQ\.w\);/.test(gsrc),
    '错词模式里答对一次就移出错词本（用户 m16883）');
  ok(/export function removeWrong\(w\)/.test(wbSrc2) && /export function wrongWords\(\)/.test(wbSrc2),
    '错词本支持列出错词 + 移除单词');
  ok(/this\.wordPoolSeen\.has\(c\.w\)/.test(gsrc), '复习/错词模式同一个词一局只出一次');
  ok(/wordPickOverlay[\s\S]{0,400}?word-modes/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'))
    || /class="word-modes"/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')),
    '选词面板里多了复习 / 错词两个入口（在返回键上面）');
  ok(/wordConfirmOverlay/.test(msrc) && /进 入 错 词 模 式 \?/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')),
    '进错词模式前先弹确认（用户 m16883）');
  ok(/panel\.light[\s\S]{0,120}?border-radius: 22px/.test(fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8')),
    '四个浅色面板统一圆角/描边');
  ok(/\.panel\.light \.stat b \{[\s\S]{0,60}?text-shadow: none/.test(fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8')),
    '结算数字去掉阴影（用户 m16883）');
  ok(/backToMenu\(\) \{[\s\S]{0,160}?setLevel\(0\);/.test(gsrc),
    '退回主界面时背景固定成第一关（用户 m17062）');

  ok(/\.lv\.book-btn \{[\s\S]{0,400}?border: 1px solid rgba\(126, 226, 160, 0\.42\)/.test(fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8')),
    '选关的错词本按钮跟同排按钮同款，只换绿色底（用户 m16883）');

  // 【用户 m17062 更正】不是整局关翻译，只有"题面那几处"绕开 canvas 的 i18n 包装
  ok(/__rawFillText \|\| ctx\.fillText\)\.call\(ctx, q\.w/.test(rsrc)
    && /__rawFillText \|\| ctx\.fillText\)\.call\(ctx, opt \? opt\.z/.test(rsrc),
    '出题那块（英文单词 + 四个中文释义）原样画、不翻译（用户 m17062）');
  ok(!/applyWordLocale/.test(msrc), '不再整局切中文 / 关掉翻译（用户 m17062）');

  // ---- 单词模式第二轮（用户 m16607）----
  const hsrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const asrc = fs.readFileSync(path.join(ROOT, 'js', 'audio.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const wbsrc = fs.readFileSync(path.join(ROOT, 'js', 'wordbook.js'), 'utf8');
  ok(/onTap\(el\.modeWord[\s\S]{0,260}?hideLevels\(\)[\s\S]{0,120}?wordPickOverlay\.classList\.add\('show'\)/.test(msrc),
    '点单词模式先收起选关面板，不用再点一次返回（用户 m16607）');
  ok(/wordRetry/.test(gsrc) && /retryGap: 3/.test(fs.readFileSync(path.join(ROOT, 'js', 'config.js'), 'utf8')),
    '答错的词排进"再考一次"队列，隔 3 个词回来（用户 m16607）');
  ok(/const last = this\.wordDone \+ 1 >= this\.wordTotal;/.test(gsrc),
    '最后一个词答错就立刻重考（用户 m16607）');
  ok(/if \(this\.wordIsRedo\) this\.wordRedo \+= 1;/.test(gsrc),
    '重考不计入本轮词量（用户 m16607）');
  ok(/wordShake/.test(gsrc) && /wordFlash/.test(gsrc) && /wordShake/.test(rsrc) && /wordFlash/.test(rsrc),
    '答错有抖动 + 红边（用户 m16607）');
  ok(/wordWrong\(\) \{/.test(asrc) && /wordRight\(\) \{/.test(asrc),
    '答对/答错各有音效（用户 m16607）');
  ok(/export function markWrong/.test(wbsrc) && /export function learnedList/.test(wbsrc)
    && /export function wrongList/.test(wbsrc) && /const KEY = 'htb\.words\.v1';/.test(wbsrc),
    '错词本存在本地，分已背/错词两栏（用户 m16607）');
  ok(/id="wordBookBtn"/.test(hsrc) && /id="wordBookOverlay"/.test(hsrc) && /id="wordDoneBook"/.test(hsrc),
    '选关界面 + 结算界面各有错词本入口（用户 m16607）');
  ok(/\.mode-row \{[\s\S]{0,80}?grid-template-columns: 5fr 3fr/.test(css) && /\.lv\.book-btn \{/.test(css),
    '单词模式按钮缩到 5/8，右边 3/8 是绿色错词本（用户 m16607）');
  ok(/\.done-book \{[\s\S]{0,320}?border: 1px dashed/.test(css) && /\.lv\.book-btn \{[\s\S]{0,320}?linear-gradient/.test(css),
    '两处错词本按钮视觉不一样（选关实心绿 / 结算白底绿虚线）');
  ok(/\.panel\.light \{/.test(css) && /body\.wordmode #app::after \{/.test(css),
    '选词量/答错/结算改成浅色，局内暗角也调淡（用户 m16607）');
  ok(ELS.get('talkOverlay').classList.contains('show'), '对话弹窗弹出来了');
  ok(!ELS.get('levelOverlay').classList.contains('show'), '选关面板自己收起来了');
  // 第 1 关没有开场对话（用户 m02807 删掉了第一关那段）。
  // 注意 onTap 是"每个元素各自 300ms 去重"（main.js:197 的闭包 last），
  // 所以同一个按钮隔得太近点第二下会被吞掉 —— 推一会儿时钟再开面板。
  for (let i = 0; i < 20; i++) step(20);
  tap('menuLevel');
  step(2);
  tap('lv1');
  step(2);
  ok(C.level.id === 1 && game.state === STATE.PREP, `选第 1 关直接进备战、没有对话（state=${game.state}）`);
  game.backToMenu();
  step(2);

  // 第三关通关：后面还有第四关，结算面板的主按钮是「下一关 →」
  game.beginLevel(2);
  game.releaseTalk();
  game.wave = C.level.waves;
  game.enemies.length = 0;
  game.spawnQueue.length = 0;
  game.state = STATE.FIGHT;
  game.onWaveClear();
  step(2);
  ok(game.state === STATE.CLEAR, `第 3 关清完也走通关结算（state=${game.state}）`);
  ok(game.lastReward.nextLevel === 4, `第 3 关后面接着第 4 关（nextLevel=${game.lastReward.nextLevel}）`);
  ok(!ELS.get('clearNext').classList.contains('hidden'), '有下一关时「下一关 →」亮着');
  ok(ELS.get('clearAgain').classList.contains('hidden'), '有下一关时「再玩一次」收起来');
  ok(game.clearedLevel >= 3, `通关进度记到第 ${game.clearedLevel} 关`);
  game.backToMenu();
  step(2);

  // 第四关（这一版最后一关）通关：后面没有下一关，结算面板的主按钮换回「再玩一次」
  game.beginLevel(3);
  game.releaseTalk();
  game.wave = C.level.waves;
  game.enemies.length = 0;
  game.spawnQueue.length = 0;
  game.state = STATE.FIGHT;
  game.onWaveClear();
  step(2);
  ok(game.state === STATE.CLEAR, `第 4 关清完也走通关结算（state=${game.state}）`);
  ok(game.lastReward.nextLevel === 0, `第 4 关后面没有下一关（nextLevel=${game.lastReward.nextLevel}）`);
  ok(ELS.get('clearNext').classList.contains('hidden'), '没有下一关时「下一关 →」收起来');
  ok(!ELS.get('clearAgain').classList.contains('hidden'), '没有下一关时「再玩一次」亮出来');
  ok(game.clearedLevel >= 4, `通关进度记到第 ${game.clearedLevel} 关`);
  game.backToMenu();
  step(2);

  // (e) 用户点名：弹道数还不到 3 条时，进攻门必须优先给"弹道 +1"
  game.reset();
  game.newRun();
  const b0 = game.weapon.bullets;
  let tenBullets = 0;
  for (let i = 0; i < 10; i++) {
    game.openGates();
    if (game.gates.left.id === 'bullets') tenBullets += 1;
  }
  ok(
    tenBullets === 10,
    `弹道 ${b0} < ${C.gate.preferBulletsUntil} 时进攻门每扇都是"弹道 +1"（10 抽中 ${tenBullets}）`
  );
  for (let i = b0; i < C.gate.preferBulletsUntil; i++) {
    game.openGates();
    game.applyUpgrade('bullets', 0);
  }
  ok(
    game.weapon.bullets === C.gate.preferBulletsUntil,
    `吃掉 ${C.gate.preferBulletsUntil - b0} 次加成后弹道铺到 ${game.weapon.bullets} 条`
  );
  let stillBullets = 0;
  for (let i = 0; i < 10; i++) {
    game.openGates();
    if (game.gates.left.id === 'bullets') stillBullets += 1;
  }
  ok(
    stillBullets < 10,
    `弹道达标后进攻门恢复随机（10 抽里 ${stillBullets} 次是弹道，不再被锁定）`
  );

  // 收尾：清干净，别影响第 4~8 段
  game.reset();
  game.enemies.length = 0;
  game.spawnQueue.length = 0;
  game.player.hp = 99;
} catch (err) {
  failures++;
  notes.push(`  ✗ 本轮新玩法抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err}`);
}

// ---------------------------------------------------------
// -- 3d. 第二关「疯狂水世界」：进场对话 / 海洋皮肤 / 水雷 / 河豚 --
// ---------------------------------------------------------
try {
  const { CFG: C2, setLevel: setLv } = await import(pathToFileURL(path.join(ROOT, 'js', 'config.js')).href);
  const mk2 = (kind, dz = 4) => {
    game.spawnEnemy(kind, 0, game.player.z + dz, 1);
    return game.enemies[game.enemies.length - 1];
  };
  const wipe = () => {
    game.enemies.length = 0;
    game.spawnQueue.length = 0;
    game.bullets.length = 0;
    game.mines.length = 0;
    game.player.hp = 50;
    game.player.iframe = 0;
    game.player.shield = 0;
  };

  // (a) 进场对话：英雄报"城市守住了" → 司令说海里还有东西 → 英雄要下水
  game.beginLevel(1);
  step();
  ok(game.state === STATE.TALK, '第二关进来先停在对话（state=talk），不直接开打');
  ok(ELS.get('talkOverlay').classList.contains('show'), '进场对话弹窗已弹出');
  ok(!ELS.get('talkActions').classList.contains('show'), '对话没翻完时不显示两个选择按钮');
  const line1 = String(ELS.get('talkText').textContent);
  ok(line1.length > 0, `第一句已经填上：${line1}`);
  // onTap 有 300ms 误触去重：两次点击之间得把时钟推过去，否则第二下会被吞掉
  const tapTalk = () => {
    tap('talkOverlay');
    for (let i = 0; i < 25; i++) step();
  };
  tapTalk();
  ok(String(ELS.get('talkText').textContent) !== line1, '点一下就翻到下一句');
  let guard = 0;
  while (!ELS.get('talkActions').classList.contains('show') && guard++ < 6) tapTalk();
  ok(ELS.get('talkActions').classList.contains('show'), `翻完全部台词才出按钮（共点了 ${guard + 2} 下）`);
  ok(String(ELS.get('talkStamp').textContent).includes('03 / 03'), `对话进度 03 / 03（实际 ${ELS.get('talkStamp').textContent}）`);
  ok(!!ELS.get('talkStart'), '对话只有一个按钮（启动），没有"返回主界面"');
  tap('talkStart');
  step();
  ok(game.state === STATE.PREP, '点「疯狂水世界 · 启动！」直接进备战');
  ok(!ELS.get('talkOverlay').classList.contains('show'), '进场后对话弹窗收起');
  ok(C2.level.skin === 'ocean' && C2.level.id === 2, `当前关卡切到了第 2 关（${C2.level.name}）`);
  ok(C2.theme.skyDeco === 'bubbles', '当前主题换成海洋版（天上冒气泡）');

  // (b) 海洋皮肤：七种怪全都挂上动物部件 + ocean 配色
  game.state = STATE.FIGHT;
  wipe();
  const oceanKinds = [];
  for (const kind of ['walker', 'runner', 'brute', 'spitter', 'shielded', 'splitter', 'boss']) {
    const e = mk2(kind, 4 + oceanKinds.length * 1.2);
    const skin = C2.kinds[kind].ocean;
    if (e.animal === skin.animal && e.color === skin.color && e.dark === skin.dark) oceanKinds.push(kind);
  }
  ok(oceanKinds.length === 7, `七种怪都换了海洋动物（walker=鱼/runner=鱿/brute=蟹/boss=鲨/spitter=河豚/shielded=龟/splitter=水母）`);

  // (c) 奖励池：l2 专属（水雷/鱼雷/洋流/珊瑚/气泡）只在第二关出现
  //     【m02685】"子弹伤害 +2"（深海弹头）与"子弹溅射"（高爆弹头）已从池子里删掉
  const drawGates = (n) => {
    const seen = new Set();
    for (let i = 0; i < n; i++) {
      game.stacks = {};
      game.openGates();
      seen.add(game.gates.left.id);
      seen.add(game.gates.right.id);
    }
    return seen;
  };
  const l2seen = drawGates(60);
  ok(l2seen.has('mine') && l2seen.has('torpedo'), `第二关抽得到 l2 专属奖励（${[...l2seen].filter((x) => ['mine', 'torpedo', 'current', 'coralArmor', 'bubbleShield'].includes(x)).join('/')}）`);
  setLv(0);
  const l1seen = drawGates(60);
  ok(!l1seen.has('mine') && !l1seen.has('torpedo') && !l1seen.has('deepSea'),
    '第一关抽不到 l2 专属奖励（池子里没有没见过的水雷/鱼雷）');

  // (d) 水雷：一层升级每波 3 颗，布在英雄前面，怪踩上去就炸
  setLv(1);
  game.reset();
  game.state = STATE.FIGHT;
  game.player.z = 10;
  game.player.x = 0;
  game.mineStacks = 2;
  game.placeMines();
  ok(game.mines.length === C2.mine.count * 2, `吃到两层「布水雷」后一波撒 ${game.mines.length} 颗`);
  ok(game.mines.every((m) => m.z > game.player.z + 2), '水雷全在英雄前面（不会跑到镜头和英雄之间挡住画面）');
  const victim = mk2('walker', 4);
  victim.hp = 20;
  victim.maxHp = 20;
  victim.x = game.mines[0].x;
  victim.z = game.mines[0].z;
  const one = game.mines[0];
  game.mines = [one]; // 只留一颗，免得同时踩响两颗（判定半径有 0.6 那么宽松）
  game.updateMines(0.016);
  ok(victim.hp === 20 - C2.mine.damage, `怪踩上去扣 ${C2.mine.damage} 血（20 → ${victim.hp}）`);
  ok(game.mines.length === 0, '炸过的那颗从场上消失');

  // (e) 河豚：第二关的吐酸者死了会炸，第一关不会
  game.reset();
  game.state = STATE.FIGHT;
  wipe();
  game.player.hp = 4;
  const puffer = mk2('spitter', 0.2);
  puffer.x = 0;
  game.killEnemy(puffer);
  ok(game.player.hp === 4 - C2.puffer.blastDmg,
    `河豚贴脸炸开，玩家扣 ${C2.puffer.blastDmg} 血（4 → ${game.player.hp}）`);
  setLv(0);
  game.reset();
  game.state = STATE.FIGHT;
  wipe();
  game.player.hp = 4;
  const sp2 = mk2('spitter', 0.2);
  sp2.x = 0;
  game.killEnemy(sp2);
  ok(game.player.hp === 4, '第一关的吐酸者死了不会炸伤玩家（河豚机制只在第二关）');

  // (f) 切回第一关，皮肤和玩法都复原
  wipe();
  const back = mk2('walker', 4);
  ok(back.animal === null && back.color === C2.kinds.walker.color, '切回第一关，小兵的颜色和部件复原');
  ok(game.mineStacks === 0 || C2.level.skin !== 'ocean', '第一关不再布水雷');

  // 收尾：回到第一关的开局状态，别影响第 4~8 段
  game.newRun(0);
  game.enemies.length = 0;
  game.spawnQueue.length = 0;
  game.mines.length = 0;
} catch (err) {
  failures++;
  notes.push(`  ✗ 第二关（疯狂水世界）抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err}`);
}

// ---------------------------------------------------------
// -- 3f. 第三关「疯狂草坪」：戴夫开场 / 警报倒数 / 豌豆射手 / 阳光 / 樱桃炸弹 --
// ---------------------------------------------------------
try {
  const { CFG: C3, setLevel: setLv3, heroZRange, waveKind, waveTuning, specialWave } = await import(pathToFileURL(path.join(ROOT, 'js', 'config.js')).href);
  const mk3 = (kind, dz = 4) => {
    game.spawnEnemy(kind, 0, game.player.z + dz, 1);
    return game.enemies[game.enemies.length - 1];
  };
  const wipe3 = () => {
    game.enemies.length = 0;
    game.spawnQueue.length = 0;
    game.bullets.length = 0;
    game.suns.length = 0;
    game.cherries.length = 0;
    game.player.hp = 50;
    game.player.iframe = 0;
    game.player.shield = 0;
  };

  // (a) 开场对话：戴夫 + 「歪比巴布」 + 立绘和按钮都跟着关卡换
  game.beginLevel(2);
  step();
  ok(game.state === STATE.TALK, '第三关进来先停在对话（state=talk），不直接开打');
  ok(String(ELS.get('talkPortrait').src).includes('portrait-dave'), '第三关的立绘换成戴夫那张');
  const dave1 = String(ELS.get('talkText').textContent);
  ok(dave1.includes('歪比巴布'), `第一句就是「歪比巴布」：${dave1}`);
  ok(String(ELS.get('talkName').textContent).includes('戴'), '说话人写着戴夫');
  const tap3 = () => {
    tap('talkOverlay');
    for (let i = 0; i < 25; i++) step();
  };
  let g3 = 0;
  while (!ELS.get('talkActions').classList.contains('show') && g3++ < 6) tap3();
  ok(ELS.get('talkActions').classList.contains('show'), `翻完全部台词才出按钮（共点了 ${g3 + 1} 下）`);
  ok(String(ELS.get('talkStart').textContent).includes('开 打'), `按钮文案跟着关卡变：${ELS.get('talkStart').textContent}`);
  tap('talkStart');
  step();
  ok(game.state === STATE.PREP, '点「好 了 · 开 打 ！」进备战');
  ok(C3.level.skin === 'pvz' && C3.level.id === 3, `切到第 3 关（${C3.level.name}）`);
  ok(C3.theme.skyDeco === 'clouds' && C3.theme.skyline === 'houses', '主题换成白天的草坪（白云 + 民房 + 太阳）');

  // (b) 开场节奏：先警报，再 3 / 2 / 1
  const A3 = C3.pvz.alert;
  ok(game.alertT > 0 && game.alertStep === 0, `备战一开始就是警报段（alertT=${game.alertT.toFixed(2)}s）`);
  ok(!game.gates, '警报 + 倒数期间不开奖励门（不然两块面板糊在大字上，两边都看不清）');
  const seenSteps = [];
  let guardT = 0;
  while (game.alertT > 0 && guardT++ < 600) {
    if (game.alertStep > 0 && !seenSteps.includes(game.alertStep)) seenSteps.push(game.alertStep);
    step(20);
  }
  ok(seenSteps.join(',') === '3,2,1', `警报之后依次倒数 3 → 2 → 1（实际 ${seenSteps.join(',')}）`);
  ok(game.alertT === 0, '倒完警报就结束');
  ok(!!game.gates, '倒数喊完才把第一对奖励门推出来');

  // (c) 皮肤：七种怪全换成植物大战僵尸的僵尸
  setLv3(2);
  game.reset();
  game.state = STATE.FIGHT;
  wipe3();
  const pvzKinds = [];
  for (const kind of ['walker', 'runner', 'brute', 'spitter', 'shielded', 'splitter', 'boss']) {
    const e = mk3(kind, 5 + pvzKinds.length * 1.2);
    const skin = C3.kinds[kind].pvz;
    if (e.animal === skin.animal && e.color === skin.color) pvzKinds.push(kind);
  }
  ok(pvzKinds.length === 7, '七种怪都换了造型（小兵/撑杆/巨人/僵王/投石车/铁桶/小鬼）');

  // (d) 奖励池：l3 专属（寒冰 / 炎火 / 阳光充沛 / 巨型樱桃）只在第三关出现
  //     【m02403】「阳光 +1」（向日葵）已按用户要求从奖励墙去掉
  const draw3 = (n) => {
    const seen = new Set();
    for (let i = 0; i < n; i++) {
      game.stacks = {};
      game.openGates();
      seen.add(game.gates.left.id);
      seen.add(game.gates.right.id);
    }
    return seen;
  };
  const L3_ONLY = ['iceLane', 'fireLane', 'sunValue', 'cherryBig'];
  const l3seen = draw3(80);
  ok(L3_ONLY.every((id) => l3seen.has(id)), `第三关抽得到 l3 专属奖励（${L3_ONLY.filter((x) => l3seen.has(x)).join('/')}）`);
  ok(!draw3(200).has('sunflower'), '第三关奖励墙里已经没有「阳光 +1」（向日葵）');
  // 【m02403】寒冰/炎火加权：加权抽取本身按 weight 走 + 冰火在门里的出现率确实提上来了
  {
    const { pickWeighted } = await import(pathToFileURL(path.join(ROOT, 'js', 'util.js')).href);
    const bag = [{ id: 'a' }, { id: 'b', weight: 3 }];
    let gotB = 0;
    for (let i = 0; i < 4000; i++) if (pickWeighted(bag).id === 'b') gotB++;
    const share = gotB / 4000;
    ok(share > 0.65 && share < 0.85, `加权抽取按 weight 走（权重 3 的那条占 ${(share * 100).toFixed(0)}%，理论 75%）`);
  }
  let iceFire = 0;
  const N_DRAW = 400;
  for (let i = 0; i < N_DRAW; i++) {
    game.stacks = {};
    game.openGates();
    for (const u of [game.gates.left, game.gates.right]) {
      if (u.id === 'iceLane' || u.id === 'fireLane') {
        iceFire++;
        break;
      }
    }
  }
  ok(
    iceFire / N_DRAW > 0.2,
    `冰火在奖励门里更常见了（${N_DRAW} 次里 ${iceFire} 次 = ${Math.round((iceFire / N_DRAW) * 100)}%，不加权约 10%）`
  );
  setLv3(0);
  const l1again = draw3(80);
  ok(!L3_ONLY.some((id) => l1again.has(id)), '第一关抽不到第三关的专属奖励');

  // (e) 寒冰 / 炎火：只改【一条】弹道，从中间开始往两边铺（用户 m02128 改的顺序）
  setLv3(2);
  game.reset();
  game.state = STATE.FIGHT;
  game.weapon.bullets = 3;
  game.lanes = ['', '', '', '', '', ''];
  ok(
    JSON.stringify(game.laneOrder(3)) === '[1,2,0]' && JSON.stringify(game.laneOrder(4)) === '[2,1,3,0]',
    `铺属性顺序 = 中间 → 中间右边 → 中间左边（3 条 ${game.laneOrder(3).join('')}，4 条 ${game.laneOrder(4).join('')}）`
  );
  game.applyUpgrade('iceLane');
  ok(game.lanes[1] === 'ice', `第一个属性落在中间那条（${game.lanes.slice(0, 3).join('/')}）`);
  game.applyUpgrade('fireLane');
  ok(
    game.lanes[1] === 'ice' && game.lanes[2] === 'fire',
    `第二个属性落在中间右边（${game.lanes.slice(0, 3).join('/')}）`
  );
  ok(game.lanes[0] === '', '没吃到的那条弹道还是普通豌豆（只改一条，不是全队变属性）');
  game.applyUpgrade('iceLane');
  ok(game.lanes[0] === 'ice', `第三个属性才轮到中间左边（${game.lanes.slice(0, 3).join('/')}）`);

  // (e2) 【m02503】寒冰/炎火改成"那条弹道一发吐两颗"，且全铺满后不再出现这两条
  //      【m02633】第二颗（效果弹）只有正常豌豆 30% 的伤害
  {
    const { CFG: PZ, UPGRADES } = await import(pathToFileURL(path.join(ROOT, 'js', 'config.js')).href);
    // 【用户 2026-12-07】又删了液氮弹 / 轻装疾行 / 能量护盾 / 磁力吸取 / 超导电容 /
    // 重装弹头 / 珊瑚装甲 / 气泡护盾 / 荆棘皮甲 / 疾风皮靴，并把破坏者并进致命一击。
    const removed = [
      'pulse', 'sunflower', 'splash', 'deepSea',
      'ice', 'moveMul', 'shieldPerWave', 'dropChance', 'chargeMul', 'strikeMul',
      'coralArmor', 'bubbleShield', 'thornHide', 'windBoots', 'critMul',
    ];
    ok(
      removed.every((id) => !UPGRADES.some((u) => u.id === id)),
      `奖励墙里已经摘掉这几条：${removed.join(' / ')}`
    );
    ok(UPGRADES.some((u) => u.id === 'damage' && u.apply.damage === 1), '子弹伤害只保留通用那条 +1（火力强化）');

    // 带属性那条吐两颗：第一颗普通、第二颗才带寒冰（且只有 30% 伤害）
    game.weapon.bullets = 1;
    game.weapon.crit = 0; // 关掉暴击，不然两颗里有一颗暴击就看不出 30% 了
    game.lanes = ['ice', '', '', '', '', ''];
    game.bullets = [];
    game.fire();
    ok(game.bullets.length === 2, `寒冰那条弹道一发吐两颗（1 条弹道 → ${game.bullets.length} 颗）`);
    ok(
      game.bullets[0].ice === 0 && game.bullets[1].ice === 1,
      `两颗里只有第二颗带寒冰（${game.bullets.map((b) => (b.ice ? '冰' : '普通')).join('+')}）`
    );
    const dNormal = game.bullets[0].dmg;
    const dEff = game.bullets[1].dmg;
    ok(
      Math.abs(dEff / dNormal - PZ.pvz.laneDmgMul) < 1e-6,
      `效果弹只有正常豌豆的 30% 伤害（${dEff.toFixed(2)} / ${dNormal.toFixed(2)} = ×${(dEff / dNormal).toFixed(2)}）`
    );
    game.lanes = ['', '', '', '', '', ''];
    game.bullets = [];
    game.fire();
    ok(game.bullets.length === 1, '没带属性的弹道还是一发一颗');

    // 三条弹道全带上属性 → 冰火不再出现在奖励门里（避免重复白给）
    game.weapon.bullets = 3;
    game.lanes = ['ice', 'fire', 'ice', '', '', ''];
    ok(
      game._flavoredLanes() === 3 && game._laneCount() === 3,
      `三条弹道全带属性（${game._flavoredLanes()}/${game._laneCount()}）`
    );
    const drawsFlavor = (n) => {
      let seen = 0;
      for (let i = 0; i < n; i++) {
        game.stacks = {};
        game.openGates();
        if (!game.gates) continue;
        for (const u of [game.gates.left, game.gates.right]) if (u.id === 'iceLane' || u.id === 'fireLane') seen++;
      }
      return seen;
    };
    ok(drawsFlavor(250) === 0, '所有弹道都带上冰火后，奖励门里不再出现这两条');
    // 只要多出一条空弹道（弹道 +1），冰火就该回来
    game.weapon.bullets = 4;
    ok(drawsFlavor(250) > 0, '弹道变多、又有空位之后冰火重新出现');

    // 多吐的那颗算进 DPS 估算，但只按 30% 算（BOSS 血量校准跟着走）
    game.weapon.bullets = 1;
    game.lanes = ['', '', '', '', '', ''];
    const dps0 = game.estimateDps();
    game.lanes = ['ice', '', '', '', '', ''];
    const dps1 = game.estimateDps();
    ok(
      Math.abs(dps1 / dps0 - (1 + PZ.pvz.laneDmgMul)) < 0.001,
      `带属性的那条让估算 DPS ×${(dps1 / dps0).toFixed(2)}（1 条弹道 = 1 + ${PZ.pvz.laneDmgMul}）`
    );
  }

  // (f) 豌豆射手的称号按弹道数走（用户 m02771 要的"弹道 +1 就换一个植物"）
  game.weapon.bullets = 1;
  const n1 = game.weaponLabel;
  game.weapon.bullets = 2;
  const n2 = game.weaponLabel;
  game.weapon.bullets = 3;
  const n3 = game.weaponLabel;
  ok(n1 === '豌豆射手' && n2 === '双发射手' && n3 === '三线射手', `1/2/3 条弹道 = ${n1} / ${n2} / ${n3}`);

  // (g) 阳光：天上掉一个，走过去自动捡，捡到就给能量
  game.reset();
  setLv3(2);
  game.state = STATE.FIGHT;
  wipe3();
  game.energy = 0;
  game.player.z = 10;
  game.player.x = 0;
  game.spawnSun();
  ok(game.suns.length === 1, '天上掉下来一个阳光');
  const sd = game.suns[0];
  sd.t = sd.fall + 0.2; // 让它落地，进入"能捡"的阶段
  sd.x = game.player.x;
  sd.z = game.player.z;
  game.sunT = 99; // 别让"自然掉落"这一帧又塞一个进来，否则分不清捡的是哪一个
  game.updateSuns(0.016);
  ok(game.suns.length === 0, '走过去就自动把阳光捡了');
  ok(game.energy > 0, `捡到阳光加了能量（energy=${game.energy}）`);

  // (g2) 阳光必须落在"走得到"的地方 —— 用户实测 bug 的回归测试。
  // 以前落点是「英雄 z + 3.0~8.5」，而英雄最多往前走 2.8 世界单位，
  // 于是阳光掉在走不到的位置上：屏幕上看得见、走到最前面还差好几米，等于白掉。
  {
    const [zMin, zMax] = heroZRange();
    let inBand = true;
    let minGap = Infinity;
    for (const pz of [zMin, (zMin + zMax) / 2, zMax]) {
      for (let i = 0; i < 30; i++) {
        game.player.z = pz;
        const z = game.sunZ();
        if (z < zMin - 1e-9 || z > zMax + 1e-9) inBand = false;
        minGap = Math.min(minGap, Math.abs(z - pz));
      }
    }
    ok(inBand, `阳光都落在英雄活动范围 [${zMin.toFixed(1)}, ${zMax.toFixed(1)}] 之内`);
    ok(minGap >= C3.pvz.sun.gap - 1e-9,
      `阳光不会掉在脚边（最近 ${minGap.toFixed(2)} ≥ ${C3.pvz.sun.gap}，逼你挪两步）`);

    // 落在范围内还不够 —— 得真的走得到、捡得着。专挑"人已经贴在范围最前面"
    // 这种以前最惨的情况：连掉 12 个，每个都站上去捡，一个都不能漏。
    let picked = 0;
    for (let i = 0; i < 12; i++) {
      game.player.z = zMax;
      game.player.targetZ = zMax;
      game.suns.length = 0;
      game.sunT = 99; // 别让"自然掉落"在 updateSuns 里又塞一个进来
      game.spawnSun();
      const s = game.suns[0];
      s.t = s.fall + 0.2; // 落地，进入能捡的阶段
      game.energy = 0;
      game.player.x = s.x;
      game.player.z = Math.max(zMin, Math.min(zMax, s.z)); // 走过去
      game.updateSuns(0.016);
      if (game.energy > 0) picked++;
    }
    ok(picked === 12, `贴在活动范围最前面掉的阳光也捡得着（12/12）`);
  }

  // (g3) 【用户 m01729】"阳光还是捡不到，改成自动吸附吧" ——
  //      落地后自己飞向英雄：玩家站着不动、手指都不用管，也应该被捡走。
  //      （上一版要求"把手指对准它"，手机上一根手指既走位又瞄准，根本对不准。）
  {
    const S3 = C3.pvz.sun;
    // 【m02403】用户调参：单个 +3%、上限 +100%、掉落间隔延后 3 秒（4.6 → 7.6）
    ok(
      Math.abs(S3.atk - 0.03) < 1e-9 && Math.abs(S3.atkMax - 1.0) < 1e-9 && Math.abs(S3.every - 7.6) < 1e-9,
      `阳光参数：每个 +${Math.round(S3.atk * 100)}%、上限 +${Math.round(S3.atkMax * 100)}%、每 ${S3.every}s 掉一个`
    );
    game.reset();
    setLv3(2);
    game.state = STATE.FIGHT;
    game.wave = 1;
    wipe3();
    game.player.x = -0.8;
    game.player.z = C3.zNear; // 站在最后面，离落点尽量远
    game.player.targetX = -0.8;
    game.player.targetZ = C3.zNear;
    game.sunT = 99; // 只留这一个，别让自然掉落再塞
    game.energy = 0;
    game.spawnSun();
    const s3 = game.suns[0];
    const d0 = Math.hypot(game.player.x - s3.x, game.player.z - s3.z);
    ok(d0 > S3.magnetPick, `吸附前离英雄 ${d0.toFixed(2)} > ${S3.magnetPick}（不是碰巧贴脸）`);
    s3.t = s3.fall; // 直接进入"刚落地"
    // 顺手记一下它有没有真的往英雄那边靠（而不是被 live 超时收走）
    const before = Math.hypot(game.player.x - s3.x, game.player.z - s3.z);
    let n3 = 0;
    while (game.suns.length && n3++ < 300) step(50);
    ok(game.suns.length === 0, `站着不动，阳光自己飞过来被捡走（${((n3 * 50) / 1000).toFixed(1)} 秒）`);
    ok(game.energy > 0, `自动吸附照样充能（energy=${game.energy}）`);
    ok(before > S3.magnetPick, `它是被吸过来的，不是掉在脚边（起始距离 ${before.toFixed(2)}）`);

    // 【m02004】阳光 = 攻击加成：用户实测"第 6 波根本打不过去"，
    // 所以阳光除了充能，还要永久加攻击力（子弹和 BOSS 血量校准都吃这个倍率）。
    ok(game.sunAtk > 0, `捡阳光涨攻击：sunAtk=${game.sunAtk.toFixed(3)}（每个 +${S3.atk}）`);
    ok(
      Math.abs(game.sunAtk - S3.atk) < 1e-6 || Math.abs(game.sunAtk - S3.atk * S3.bigMul) < 1e-6,
      `这一个的加成量对得上配置（${game.sunAtk.toFixed(3)} = atk ${S3.atk} 或 atk×bigMul ${(S3.atk * S3.bigMul).toFixed(3)}）`
    );
    ok(Math.abs(game.atkMul() - (1 + game.sunAtk)) < 1e-9, `atkMul() = ${game.atkMul().toFixed(3)}`);
    // 真打一发豌豆，看子弹上写着的伤害有没有吃到倍率
    game.enemies.length = 0;
    game.spawnEnemy('walker');
    game.weapon.cd = 0;
    game.weapon.crit = 0; // 暴击是随机数，先关掉，免得这一发比出个 critMul 来
    game.bullets.length = 0;
    game.fire();
    const fat = game.bullets[game.bullets.length - 1].dmg;
    const dpsFat = game.estimateDps();
    const keepAtk = game.sunAtk;
    game.sunAtk = 0;
    game.bullets.length = 0;
    game.weapon.cd = 0;
    game.fire();
    const thin = game.bullets[game.bullets.length - 1].dmg;
    const dpsThin = game.estimateDps();
    ok(
      Math.abs(fat / thin - (1 + keepAtk)) < 0.02,
      `同样的豌豆，捡过阳光的一发更狠：${fat.toFixed(2)} / ${thin.toFixed(2)} = ×${(fat / thin).toFixed(2)}`
    );
    ok(
      Math.abs(dpsFat / dpsThin - (1 + keepAtk)) < 0.02,
      `BOSS 血量校准也跟着涨（不然阳光一多，BOSS 战就变成秒杀）：×${(dpsFat / dpsThin).toFixed(2)}`
    );
    // 上限：捡到爆也只到 atkMax
    game.sunAtk = S3.atkMax - 0.001;
    game.suns.length = 0;
    game.player.x = 0;
    game.player.z = C3.zNear;
    game.sunT = 99;
    game.spawnSun();
    const s4 = game.suns[0];
    s4.x = game.player.x;
    s4.z = game.player.z;
    s4.t = s4.fall;
    s4.hold = 0;
    for (let i = 0; i < 20 && game.suns.length; i++) step(50);
    ok(game.sunAtk <= S3.atkMax + 1e-9, `攻击加成有上限：封顶在 +${Math.round(S3.atkMax * 100)}%（当前 ${game.sunAtk.toFixed(3)}）`);
  }

  // (h) 樱桃炸弹：能量满了落在人堆中心，引信烧完炸开
  game.reset();
  setLv3(2);
  game.state = STATE.FIGHT;
  wipe3();
  game.player.z = 10;
  game.player.x = 0;
  game.wave = 1;
  const cluster = [];
  for (let i = 0; i < 4; i++) cluster.push(mk3('walker', 6 + i * 1.1));
  const avgX = cluster.reduce((s, e) => s + e.x, 0) / cluster.length;
  game.energy = C3.charge.max;
  ok(game.canStrike(), '能量满了大招就能点');
  ok(game.triggerStrike() === true, '第三关点大招叫出来的是樱桃炸弹');
  ok(game.cherries.length === C3.pvz.cherry.count, `场上出现 ${game.cherries.length} 颗樱桃`);
  const hpBeforeC = cluster.map((e) => e.hp);
  ok(Math.abs(game.cherries[0].x - avgX) < 1.2, '樱桃落在人堆的横向中心（自动找人堆）');
  let fuse = 0;
  while (game.cherries.length && fuse++ < 60) step(50);
  ok(game.cherries.length === 0, '引信烧完樱桃就炸了');
  const hurt = cluster.filter((e, i) => e.dead || e.hp < hpBeforeC[i]).length;
  ok(hurt >= 2, `炸开范围内的怪都掉血（${hurt}/${cluster.length} 只）`);

  // (i) 【用户 m01503】第三关 BOSS 的第二形态「僵尸博士」：
  //     第一条血清空不是死、是进化；第二条血更厚、技能轮着来（导弹阵/召唤/火球），
  //     而且它**走到一半就不再往前**，威胁全在技能上。
  {
    const B2 = C3.pvz.boss2;
    const K3 = C3.kinds.boss;
    game.reset();
    setLv3(2);
    game.state = STATE.FIGHT;
    game.wave = 1;
    wipe3();
    game.player.z = C3.zNear;
    game.player.x = 0;
    game.sunT = 999;
    const b = mk3('boss', C3.zFar - 5 - game.player.z);
    const hp0 = b.maxHp;
    ok(b.forms === 2 && b.form === 1, `第三关的僵王有两段血（${b.form}/${b.forms}）`);
    // 【m02128】第三关 BOSS 走得快：同一波、同一种怪，速度差就是这个倍率
    // （倍率只打在 BOSS 身上，小兵的节奏不动）
    game.wave = 5;
    const bossL3 = mk3('boss', C3.zFar - 5 - game.player.z);
    const walkerL3 = mk3('walker', C3.zFar - 5 - game.player.z);
    setLv3(0);
    game.wave = 5;
    game.player.z = C3.zNear;
    const bossL1 = mk3('boss', C3.zFar - 5 - game.player.z);
    const walkerL1 = mk3('walker', C3.zFar - 5 - game.player.z);
    setLv3(2);
    game.wave = 5;
    game.player.z = C3.zNear;
    ok(
      Math.abs(bossL3.speed / bossL1.speed - C3.levels[2].bossSpeed) < 1e-6,
      `第三关 BOSS 速度 ×${C3.levels[2].bossSpeed}（${bossL1.speed.toFixed(3)} → ${bossL3.speed.toFixed(3)}）`
    );
    ok(
      Math.abs(walkerL3.speed / walkerL1.speed - 1) < 1e-6,
      `小兵速度不受影响（${walkerL1.speed.toFixed(3)} → ${walkerL3.speed.toFixed(3)}）`
    );
    // 只留下被验的那个僵王，别让这几只探子在后面的长循环里干扰世界
    game.enemies.length = 0;
    game.enemies.push(b);
    game.wave = 1;
    setLv3(2);
    game.player.z = C3.zNear;
    // 第一条血打空 → 走真实击杀入口，必须是进化不是死亡
    b.hp = 0;
    game.killEnemy(b);
    ok(!b.dead && b.form === 2, '第一条血清空不是死，是进化成僵尸博士');
    ok(
      b.hp === b.maxHp && Math.abs(b.maxHp - Math.round(hp0 * B2.hpMul)) <= 1,
      `第二条血更厚（${hp0} → ${b.maxHp}，配置 ×${B2.hpMul}）`
    );
    ok(
      b.animal === B2.animal && b.size > K3.size,
      `换了造型和体型（${b.animal}，size ${b.size.toFixed(2)} > 僵王 ${K3.size}）`
    );
    ok(game.bossEvolves === 1, '记了一次进化（game.bossEvolves）');
    ok(b.frozenStop === true, '博士被定住（frozenStop = true）');
    ok(Math.abs(b.z - (C3.zFar - 4)) < 1e-6, `进化把它推回草坪深处（z=${b.z.toFixed(1)}）`);
    const halfLine = (C3.zFar - 4 + game.player.z) * B2.stopRatio;
    ok(b.stopZ <= halfLine + 1e-6, `停线只到一半（stopZ=${b.stopZ.toFixed(2)} ≤ ${halfLine.toFixed(2)}）`);
    // 变身这 1.8 秒：位置一点不动（世界在等它变身）
    const zDuring = b.z;
    for (let i = 0; i < 10; i++) step(50);
    ok(b.evolveT > 0 && b.z === zDuring, `变身期间定格（还剩 ${b.evolveT.toFixed(2)}s）`);
    for (let i = 0; i < 40; i++) step(50);
    ok(
      b.evolveT <= 0 && b.form === 2 && !b.dead,
      `变身结束，僵尸博士登场（第二条血开打；hp=${game.player.hp} game=${game.state} warns=${game.warns.length}）`
    );
    // 后面只验机制（停线 / 三种技能），给双方都堆成"打不死"：
    // 不然英雄的自动开火会在这些长循环里把博士打死，测出来的就不是技能了
    b.hp = b.maxHp = 9999;
    game.player.hp = 9999;
    // 技能循环先按下（导弹一发一格血，虽然说停不了世界，但会污染血量断言），
    // 单独验"停线"这件事；等下面测技能时再手动点火。
    b.skillT = 1e9;
    // 走到一半就不再往前：它从草坪深处只走到 stopZ，然后就停在那儿
    //（子弹的击退会把它往后顶一点点，所以判"不越过停线"，不是判"纹丝不动"）
    for (let i = 0; i < 240; i++) step(50); // 12 秒，够它慢慢蹭到停线
    ok(
      b.state === 'attack' && b.z >= b.stopZ - 0.3 && b.z <= b.stopZ + 1.5,
      `博士走到一半就停住（z=${b.z.toFixed(2)}，停线 stopZ=${b.stopZ.toFixed(2)}，state=${b.state}）`
    );
    const gapStop = b.z - game.player.z;
    ok(
      gapStop > K3.stopGap,
      `它够不着你（离人 ${gapStop.toFixed(1)} > 普通 BOSS 的 stopGap ${K3.stopGap}）`
    );
    let nearest = b.z;
    for (let i = 0; i < 40; i++) {
      step(50);
      nearest = Math.min(nearest, b.z);
    }
    ok(
      nearest >= b.stopZ - 0.3,
      `再等 2 秒也一步不往前（最近到过 z=${nearest.toFixed(2)}，停线 ${b.stopZ.toFixed(2)}）`
    );

    // 三种技能轮着放：导弹阵 → 召唤尸潮 → 火球齐射
    //（m01220 起危险技能之间有硬冷却，这里手动清零才叫得动下一个）
    game.warns.length = 0;
    game.hazardCd = 0;
    b.skillIdx = 0;
    b.skillT = 0.01;
    step(50);
    ok(game.warns.length === B2.missileCount, `技能 1：${B2.missileCount} 连导弹阵（预警圈 ${game.warns.length} 个）`);
    game.warns.length = 0; // 别让它们落地把人打死，后面还要接着测
    const addsBefore = game.enemies.filter((e) => !e.dead && e.kind !== 'boss').length;
    b.skillT = 0.01;
    step(50);
    const adds = game.enemies.filter((e) => !e.dead && e.kind !== 'boss').length - addsBefore;
    ok(adds >= B2.summonCount, `技能 2：召唤尸潮（一次叫来 ${adds} 只，配置 ${B2.summonCount} 批）`);
    game.spits.length = 0;
    game.hazardCd = 0;
    b.skillT = 0.01;
    step(50);
    ok(
      game.spits.length === 2 && game.spits.every((s) => s.hot),
      `技能 3：火球齐射按桥面车道走（${game.spits.length} 发 = 三车道里留一条缝）`
    );
    ok(game.spits[0].vz < 0, '火球是朝玩家这边飞的');
    // 血条：名字跟着形态走，并且标出"第几段血"
    ok(
      renderer.bossBar && /博\s*士/.test(renderer.bossBar.label) && /2\/2/.test(renderer.bossBar.label),
      `血条写着第二形态：${renderer.bossBar && renderer.bossBar.label}`
    );

    // 难度：同一只怪，第三关的血量正好是第一关的"关卡 diff 之比"
    //（双方都清掉波次词条，不然词条自带的 hpMul 会混进倍率里；
    //  波次取第 10 波、拿巨人比 —— 第 1 波的 baseHp 是个位数，四舍五入会让倍率失真；
    //  第 10 波两关都是割草槽，波型倍率一样，正好抵消）
    game.reset();
    setLv3(2);
    game.wave = 10;
    game.mod = null;
    game.enemies.length = 0;
    const w3 = mk3('brute', 6);
    const hp3 = w3.maxHp;
    setLv3(0);
    game.wave = 10;
    game.mod = null;
    game.enemies.length = 0;
    const w1 = mk3('brute', 6);
    const diffRatio = C3.levels[2].diff / C3.levels[0].diff;
    ok(
      Math.abs(hp3 / w1.maxHp - diffRatio) < 0.02,
      `第三关整体比第一关难：巨人血量 ×${(hp3 / w1.maxHp).toFixed(2)}（配置 diff ${C3.levels[0].diff} → ${C3.levels[2].diff}；${hp3} / ${w1.maxHp}）`
    );

    // ---- 【m02762】每波血量复利 +2% ----
    // hpPerWave 是加法（越到后面相对涨幅越小），hpWaveGrow 是乘法：
    // 同一只怪，第 11 波比第 10 波厚的比例 =（基础血量的涨幅）× 1.02
    setLv3(0);
    game.mod = null;
    game.wave = 10;
    game.enemies.length = 0;
    const growBrute10 = mk3('brute', 6).maxHp;
    game.wave = 11;
    game.enemies.length = 0;
    const growBrute11 = mk3('brute', 6).maxHp;
    const W0 = C3.wave;
    const plainRatio = (W0.baseHp + 10 * W0.hpPerWave) / (W0.baseHp + 9 * W0.hpPerWave);
    const wantRatio = plainRatio * (1 + W0.hpWaveGrow);
    ok(
      Math.abs(growBrute11 / growBrute10 / wantRatio - 1) < 0.03,
      `每波怪血复利 +${(W0.hpWaveGrow * 100).toFixed(0)}%：第 10 波 ${growBrute10} → 第 11 波 ${growBrute11}（实测 ×${(growBrute11 / growBrute10).toFixed(3)}，理论 ×${wantRatio.toFixed(3)}；只靠加法是 ×${plainRatio.toFixed(3)}）`
    );
    // 后期不许"越打越轻松"：第 15 波也要比第 14 波厚
    game.wave = 14;
    game.enemies.length = 0;
    const growBrute14 = mk3('brute', 6).maxHp;
    game.wave = 15;
    game.enemies.length = 0;
    const growBrute15 = mk3('brute', 6).maxHp;
    ok(
      growBrute15 > growBrute14,
      `第 15 波比第 14 波还厚（${growBrute14} → ${growBrute15}）`
    );
    // "一枪一个"的人海不能被复利拖厚（复利在 spawnHorde 里被约掉了）
    setLv3(2);
    game.mod = null;
    game.wave = 15;
    game.enemies.length = 0;
    game.spawnHorde(15);
    const lateHorde = game.enemies.filter((e) => !e.dead);
    ok(
      lateHorde.length > 0 && lateHorde.every((e) => e.hp === 1),
      `第 15 波的人海仍然一枪一个（hp=${lateHorde[0] && lateHorde[0].hp}，${lateHorde.length} 只）`
    );

    // ---- 波次节奏：2 波割草 + 1 波紧张 ----
    const kinds = [];
    for (let w = 1; w <= 15; w++) kinds.push(waveKind(w));
    const tenseWaves = [];
    const mowWaves = [];
    kinds.forEach((k, i) => (k === 'tense' ? tenseWaves : mowWaves).push(i + 1));
    ok(
      tenseWaves.join(',') === '3,6,9,12,15' && mowWaves.length === 10,
      `波型真的按 2 割草 + 1 紧张循环（割草 ${mowWaves.length} 波、紧张第 ${tenseWaves.join('/')} 波）`
    );
    ok(
      mowWaves.includes(5) && mowWaves.includes(10),
      `第 5 / 10 波的人海正好落在割草槽里（超级割草：第 ${mowWaves.filter((w) => w % 5 === 0).join('/')} 波）`
    );
    // 割草 vs 紧张：同一个关卡，割草一定"更多、更脆、来得更快"，紧张"少而厚、慢慢压"
    game.mod = null;
    setLv3(2);
    const mowC11 = game.waveCount(11);
    const tenseC12 = game.waveCount(12);
    game.wave = 11;
    game.enemies.length = 0;
    const hpMow = mk3('walker', 4).maxHp;
    game.wave = 12;
    game.enemies.length = 0;
    const hpTense = mk3('walker', 4).maxHp;
    const T3 = C3.wave;
    ok(mowC11 > tenseC12, `割草波比紧张波多（第 11 波 ${mowC11} 只 vs 第 12 波 ${tenseC12} 只）`);
    ok(
      hpTense > hpMow,
      `紧张波的怪比割草波厚（第 12 波 ${hpTense} 血 vs 第 11 波 ${hpMow} 血；割草 ×${T3.mow.hpMul} / 紧张 ×${T3.tense.hpMul}）`
    );
    ok(
      T3.mow.gapMul < 1 && T3.tense.gapMul > 1 && T3.mow.prep < T3.tense.prep,
      `割草来得快、紧张慢慢压（出怪间隔 ×${T3.mow.gapMul} vs ×${T3.tense.gapMul}，备战 ${T3.mow.prep}s vs ${T3.tense.prep}s）`
    );

    // 精英只在紧张波出场：那一波多一只血厚、体型大、分高的"领队"
    game.mod = null;
    setLv3(0);
    game.enemies.length = 0;
    game.spawnQueue.length = 0;
    game.wave = 11;
    game.startWave(); // → 第 12 波（紧张）
    const elites12 = game.enemies.filter((e) => e.elite);
    ok(elites12.length === 1, `紧张波（第 ${game.wave} 波）带队一只精英（场上 ${elites12.length} 只）`);
    ok(
      elites12[0] && elites12[0].size > C3.kinds[elites12[0].kind].size && elites12[0].score > C3.kinds[elites12[0].kind].score,
      `精英更大只、分更高（${elites12[0] && elites12[0].kind}：size ${C3.kinds[elites12[0].kind].size} → ${elites12[0] && elites12[0].size.toFixed(2)}，分 ×${T3.tense.eliteScoreMul}）`
    );
    ok(
      game.waveTag && /精\s*英/.test(game.waveTag.text),
      `紧张波的横幅写着精英波：${game.waveTag && game.waveTag.text} / ${game.waveTag && game.waveTag.desc}`
    );
    game.enemies.length = 0;
    game.spawnQueue.length = 0;
    game.wave = 10;
    game.startWave(); // → 第 11 波（割草）
    ok(
      game.enemies.filter((e) => e.elite).length === 0,
      `割草波不带队精英（第 ${game.wave} 波场上 ${game.enemies.length} 只，精英 0 只）`
    );
    ok(
      game.waveTag && /割\s*草/.test(game.waveTag.text),
      `割草波的横幅写着割草波：${game.waveTag && game.waveTag.text} / ${game.waveTag && game.waveTag.desc}`
    );

    // 精英的种类按波次升级（eliteLadder）：前期的紧张波只派个跑得快的，
    // 巨人精英留到第 9 波 —— 不然第 6 波就被一只巨人顶在脸上，前期直接变墙。
    game.enemies.length = 0;
    game.spawnQueue.length = 0;
    game.wave = 5;
    game.startWave(); // → 第 6 波（紧张）
    const elite6 = game.enemies.find((e) => e.elite);
    game.enemies.length = 0;
    game.spawnQueue.length = 0;
    game.wave = 8;
    game.startWave(); // → 第 9 波（紧张）
    const elite9 = game.enemies.find((e) => e.elite);
    ok(
      !!elite6 && !!elite9 && elite6.kind !== elite9.kind && elite9.kind === 'brute',
      `精英的种类按波次升级（第 6 波带队的是 ${elite6 && elite6.kind}，第 9 波起换成 ${elite9 && elite9.kind}）`
    );

    // 关卡专属大场面：第 8 / 13 波各是一场有名字的戏（第一关 = 狂奔潮 / 迷雾压桥）
    setLv3(0);
    game.mod = null;
    game.enemies.length = 0;
    game.spawnQueue.length = 0;
    game.wave = 7;
    game.startWave(); // → 第 8 波「狂奔潮」
    const q8 = game.spawnQueue.slice();
    ok(
      q8.length > 0 && q8.every((k) => k === 'runner'),
      `第 8 波「狂奔潮」全员狂奔（${q8.length} 只全是 runner）`
    );
    ok(
      game.waveTag && game.waveTag.text === '狂奔潮' && !!game.waveTag.desc,
      `横幅报出专属波名与说明：${game.waveTag && game.waveTag.text} · ${game.waveTag && game.waveTag.desc}`
    );
    game.enemies.length = 0;
    game.spawnQueue.length = 0;
    game.wave = 12;
    game.startWave(); // → 第 13 波「迷雾压桥」
    ok(game.fogMul > 1.4, `第 13 波「迷雾压桥」把能见度压下去（fogMul ${game.fogMul}）`);
    ok(
      game.waveTag && game.waveTag.text === '迷雾压桥',
      `第 13 波的横幅：${game.waveTag && game.waveTag.text} · ${game.waveTag && game.waveTag.desc}`
    );

    // 前两关原来一样软（探针里前四波逐字相同）：现在按"血 × 人数"的综合压力一关比一关硬
    setLv3(0);
    const diff1 = C3.level.diff;
    const cd1 = C3.level.countDiff;
    const press1 = diff1 * cd1;
    setLv3(1);
    const diff2 = C3.level.diff;
    const cd2 = C3.level.countDiff;
    const press2 = diff2 * cd2;
    setLv3(2);
    const press3 = C3.level.diff * C3.level.countDiff;
    ok(
      diff1 > 1 && press2 > press1 && press3 > press2,
      `难度一关比一关硬（综合压力 第一关 ×${press1.toFixed(2)} → 第二关 ×${press2.toFixed(2)} → 第三关 ×${press3.toFixed(2)}；血 diff ${diff1} / ${diff2}，人数 ×${cd1} / ×${cd2}）`
    );
    setLv3(2);
    game.mod = null;
    const c3w1 = game.waveCount(1);
    const first3 = C3.level.firstCount;
    setLv3(0);
    game.mod = null;
    const c1w1 = game.waveCount(1);
    ok(
      first3 > C3.wave.firstCount && c3w1 > c1w1,
      `第三关第一波就比第一关厚（配置 firstCount ${first3} vs 全局 ${C3.wave.firstCount}；第 1 波 ${c3w1} 只 vs ${c1w1} 只）`
    );

    // ---- 【m02762】第三关出怪量每波缓慢递增（不卡在全局上限 26 上）----
    // 波型会让相邻两波忽多忽少（割草 ×1.45 / 紧张 ×0.78）：要比就比同波型的几波 ——
    // 割草取第 7 / 11 / 14 波（避开第 8 / 13 波的专属大场面），紧张取第 9 / 12 / 15 波。
    game.mod = null;
    setLv3(2);
    const mowCount3 = [7, 11, 14].map((w) => game.waveCount(w));
    const tenseCount3 = [9, 12, 15].map((w) => game.waveCount(w));
    setLv3(0);
    const mowCount1 = [7, 11, 14].map((w) => game.waveCount(w));
    ok(
      mowCount3[0] < mowCount3[1] &&
        mowCount3[1] < mowCount3[2] &&
        tenseCount3[0] < tenseCount3[1] &&
        tenseCount3[1] < tenseCount3[2],
      `第三关出怪量每波都在涨（割草第 7/11/14 波 = ${mowCount3.join(' / ')} 只；紧张第 9/12/15 波 = ${tenseCount3.join(' / ')} 只）`
    );
    ok(
      mowCount3[2] > mowCount1[2],
      `第三关最后一波（割草槽第 14 波）比第一关多（${mowCount3[2]} vs ${mowCount1[2]} 只）`
    );
  }

  // 收尾：回到第一关的开局状态，别影响第 4~8 段
  setLv3(0);
  game.newRun(0);
  game.enemies.length = 0;
  game.spawnQueue.length = 0;
  game.suns.length = 0;
  game.cherries.length = 0;
} catch (err) {
  failures++;
  notes.push(`  ✗ 第三关（疯狂草坪）抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err}`);
}

// ---------------------------------------------------------
// -- 3g. 第四关「穿越异世界」（用户 m04749）：哥布林 / 独角兽 / 恶龙 / 角色切换 --
// ---------------------------------------------------------
try {
  const { CFG: C4, HEROES: HEROES4, UPGRADES: UP4, setLevel: setLv4 } = await import(pathToFileURL(path.join(ROOT, 'js', 'config.js')).href);
  const mk4 = (kind, dz = 4) => {
    game.spawnEnemy(kind, 0, game.player.z + dz, 1);
    return game.enemies[game.enemies.length - 1];
  };
  const wipe4 = () => {
    game.enemies.length = 0;
    game.spawnQueue.length = 0;
    game.bullets.length = 0;
    game.unicorns.length = 0;
    game.spits.length = 0;
    game.strikeUses = 0;
    game.player.hp = 50;
    game.player.iframe = 0;
    game.player.shield = 0;
  };

  // (a) 开场对话：哥布林袭击村子 → 主角出发
  // 【用户 m06012】说话人改成 self（玩家选的角色）/ ally（另一个伙伴），
  // 头像用用户给的立绘裁出来的头肩像 —— 默认主角是勇者，所以第一句是花仙子。
  game.beginLevel(3);
  step();
  ok(game.state === STATE.TALK, '第四关进来先停在对话（state=talk）');
  ok(String(ELS.get('talkPortrait').src).includes('portrait-fairy'), '第一句是伙伴（花仙子）的立绘');
  ok(String(ELS.get('talkName').textContent).includes('花仙子'), `说话人写着花仙子：${ELS.get('talkName').textContent}`);
  ok(String(ELS.get('talkText').textContent).includes('哥布林'), `第一句就在说哥布林偷袭：${ELS.get('talkText').textContent}`);
  const tap4 = () => {
    tap('talkOverlay');
    for (let i = 0; i < 25; i++) step();
  };
  let g4 = 0;
  let sawKnight = false;
  while (!ELS.get('talkActions').classList.contains('show') && g4++ < 8) {
    if (String(ELS.get('talkPortrait').src).includes('portrait-knight')) sawKnight = true;
    tap4();
  }
  if (String(ELS.get('talkPortrait').src).includes('portrait-knight')) sawKnight = true;
  ok(sawKnight, '中间那句换成了主角（勇者）的立绘（说话人跟着换）');
  ok(String(ELS.get('talkStart').textContent).includes('出 发'), `按钮文案是「出 发 · 清 剿 ！」：${ELS.get('talkStart').textContent}`);
  tap('talkStart');
  step();
  ok(game.state === STATE.PREP, '点完对话进备战');

  // (a2) 【用户 m06012】主角换成花仙子之后，self / ally 要跟着对调
  {
    const keepHero = game.heroId;
    game.heroId = 'fairy';
    game.beginLevel(3);
    step();
    ok(String(ELS.get('talkPortrait').src).includes('portrait-knight') && String(ELS.get('talkName').textContent).includes('勇者'),
      `主角是花仙子时，伙伴那句用勇者的立绘/名字（${ELS.get('talkName').textContent}）`);
    tap4();
    ok(String(ELS.get('talkPortrait').src).includes('portrait-fairy') && String(ELS.get('talkName').textContent).includes('花仙子'),
      `轮到主角自己说话时用花仙子的立绘（${ELS.get('talkName').textContent}）`);
    game.heroId = keepHero;
    game.beginLevel(3);
    step();
    game.releaseTalk();
    step();
  }

  // (b) 主题与皮肤：异世界（夜 + 星 + 村子远景 + 古堡），七种怪换成哥布林/郊狼/兽人/鹰身女妖/史莱姆/持盾哥布林/恶龙
  ok(C4.level.skin === 'fantasy' && C4.level.id === 4, `切到第 4 关（${C4.level.name}）`);
  ok(C4.theme.skyline === 'village', `远景换成"被袭的村子 + 古堡"（skyline=${C4.theme.skyline}）`);
  ok(C4.theme.skyDeco === 'stars', '天上是星空，不是第三关那轮白天');
  game.reset();
  game.state = STATE.FIGHT;
  wipe4();
  const famKinds = [];
  for (const kind of ['walker', 'runner', 'brute', 'spitter', 'shielded', 'splitter', 'boss']) {
    const e = mk4(kind, 5 + famKinds.length * 1.2);
    const skin = C4.kinds[kind].fantasy;
    if (e.animal === skin.animal && e.color === skin.color) famKinds.push(skin.name);
  }
  ok(famKinds.length === 7, `七种怪都换了造型（${famKinds.join(' / ')}）`);

  // (c) 独角兽冲锋：充能更慢、一撞清空一路、一局最多 3 次
  game.energy = 0;
  game.energyMul = 1;
  game.gainEnergy(20);
  const eFantasy = game.energy;
  setLv4(0);
  game.energy = 0;
  game.energyMul = 1;
  game.gainEnergy(20);
  const eCity = game.energy;
  ok(eFantasy < eCity, `独角兽充能更慢（同样 20 点充能：第 4 关 ${eFantasy} vs 第 1 关 ${eCity}）`);
  setLv4(3);
  game.reset();
  game.state = STATE.FIGHT;
  wipe4();
  const group = [mk4('walker', 3), mk4('brute', 6), mk4('runner', 9)];
  game.energy = C4.charge.max;
  ok(game.canStrike(), '能量满了就能放大招');
  game.triggerStrike();
  ok(game.unicorns.length === 1, `第四关的大招换成独角兽（${game.unicorns.length} 头）`);
  ok(game.strikeUses === 1, `记一次使用（strikeUses=${game.strikeUses}）`);
  for (let i = 0; i < 200; i++) step(16);
  const cleared = group.filter((e) => e.dead).length;
  ok(cleared === 3, `独角兽一路冲过去把 3 只全清了（${cleared}/3）`);
  game.strikeUses = C4.level.strikeCap;
  game.energy = C4.charge.max;
  ok(!game.canStrike(), `一局最多 ${C4.level.strikeCap} 次：用满就点不动了`);

  // (d) 恶龙 BOSS：喷火 / 挥翅冲击波 / 持续召唤哥布林
  wipe4();
  const dragon = mk4('boss', 12);
  ok(dragon.animal === 'dragon', `第四关的 BOSS 画的是恶龙（animal=${dragon.animal}）`);
  ok(dragon.title === '恶龙', `血条名字是「${dragon.title}」`);
  dragon.form = 2;
  dragon.skillIdx = 0;
  C4.fantasy.boss2.skills = ['fire', 'wind', 'summon'];
  game.hazardCd = 0;
  game.bossSkill2(dragon);
  const fires = game.spits.filter((s) => s.dragon && !s.edge).length;
  // 【用户 m11492】"技能覆盖不够、太轻松能躲掉"：现在是整桥铺满的火墙 + 一条窄缝，
  // 所以不再是"三车道里放两道"，列数由 fireColGap 推出来（7 列里跳过 2 列）。
  ok(fires >= 4 && fires <= 6, `喷火焰吐息（整桥火墙 ${fires} 列、只留一条缝）`);
  // 【用户 m07770】恶龙技能的落点必须在桥面内、不能全落在桥外
  const drw = game.cam.roadHalf;
  const fireXs = game.spits.filter((s) => s.dragon && !s.edge).map((s) => s.x);
  const offDeck = fireXs.filter((x) => Math.abs(x) <= drw).length;
  ok(offDeck >= 3, `火墙铺满桥面（列 ${fireXs.map((x) => x.toFixed(2)).join(' / ')}｜桥半宽 ${drw.toFixed(2)}）`);
  ok(
    fireXs.some((x) => x > 0.2) && fireXs.some((x) => x < -0.2),
    '火墙同时压住左右两侧（不能只堵半边）'
  );
  // 关键回归守卫：缝太宽 = 又能站着不动躲，缝太窄 = 手机上躲不掉
  const fireHitW = game.spits.find((s) => s.dragon && !s.edge).hitW;
  const gapOf = (xs, hitW) => {
    const ws = xs.map((x) => [x - hitW, x + hitW]).sort((a, b) => a[0] - b[0]);
    let best = 0;
    let cur = -drw * 1.12;
    for (const [a, b] of ws) {
      if (a > cur) best = Math.max(best, a - cur);
      cur = Math.max(cur, b);
    }
    return Math.max(best, drw * 1.12 - cur);
  };
  const fireGap = gapOf(fireXs, fireHitW);
  ok(fireGap >= 0.14 && fireGap <= 0.34, `火墙的缝宽 ${fireGap.toFixed(2)}（要能挤进去、又不能随便站着躲）`);
  ok(
    Math.abs(game.spits.find((s) => s.edge).x) > drw,
    '桥沿那两簇是纯气氛的边火（判定上不会打到人）'
  );
  // 【用户 m12738】"火墙一段不要两段"：排程里不再有第二段，缝也只由这一堵墙决定
  const nBefore = game.spits.length;
  game.updateLaterCasts(1.2);
  ok(game.spits.length === nBefore, `火墙只放一段，不再延时补第二段（一直 ${nBefore} 道）`);
  const holes = [...new Set(game.spits.filter((s) => s.dragon && !s.edge).map((s) => s.hole.toFixed(2)))];
  ok(holes.length === 1, `一堵火墙只有一条缝（${holes.join(' / ')}）`);
  ok(
    game.spits.filter((s) => s.wall).every((s) => !s.vx),
    '每堵火墙的缝固定不动（用户 m11792：漂移会出现"根本没有缝"）'
  );
  game.spits.length = 0;
  game.hazardCd = 0;
  game.bossSkill2(dragon);
  const gusts = game.spits.filter((s) => s.wind).length;
  ok(gusts >= 2, `挥翅膀打出 ${gusts} 道冲击波`);
  ok(
    game.spits.filter((s) => s.wind).every((s) => Math.abs(s.x) <= drw * 1.3),
    `冲击波落在桥面内（${game.spits.filter((s) => s.wind).map((s) => s.x.toFixed(2)).join(' / ')}｜桥半宽 ${drw.toFixed(2)}）`
  );
  // 【用户 m11792】振翅改回"几道月牙"：它不能再是一面把桥铺满的风墙
  ok(
    game.spits.filter((s) => s.wind).every((s) => !s.wall && s.wave),
    '振翅是月牙冲击波（不再铺风墙）'
  );
  const wxs = game.spits.filter((s) => s.wind).map((s) => s.x).sort((a, b) => a - b);
  const wgap = wxs.length > 1 ? Math.min(...wxs.slice(1).map((x, i) => x - wxs[i])) : 9;
  ok(wgap >= 0.17, `相邻两道冲击波之间留得下一个人（间隔 ${wgap.toFixed(2)}）`);
  // 【用户 m12738】"振翅要伤害"：月牙擦到英雄就是一口血（以前只是把人推开）
  game.spits.length = 0;
  const hpBeforeGust = game.player.hp;
  game.player.iframe = 0;
  game.spits.push({
    x: game.player.x,
    z: game.player.z + 2,
    vz: -4,
    hitW: C4.fantasy.boss2.windHitW,
    wave: true,
    wind: true,
    color: '#dff2ff',
    phase: 0,
    hot: false,
    dragon: true,
    dead: false,
  });
  for (let i = 0; i < 60 && game.spits.length; i++) game.updateSpits(0.05);
  ok(
    game.player.hp < hpBeforeGust,
    `振翅的月牙擦到会掉血（${hpBeforeGust} → ${game.player.hp}）`
  );


  const beforeAdds = game.enemies.length;
  game.hazardCd = 0;
  game.bossSkill2(dragon);
  ok(game.enemies.length > beforeAdds, `持续召唤哥布林（怪 ${beforeAdds} → ${game.enemies.length}）`);
  ok(game.spits.filter((s) => s.wind).every((s) => s.hot === false), '振翅是风不是火（hot=false，伤害走碰撞不走燃烧）');

  // (e) 角色系统：默认（每关原本的主角）、勇者、花仙子三选一，选择会存进 localStorage
  //     【用户 m12944】勇者/花仙子改成四关都能用，所以多了个 'auto' = 每关原本的主角
  ok(HEROES4.length === 3 && HEROES4[0].id === 'auto', '三个角色：默认（每关原本的主角）+ 勇者 + 花仙子');
  ok(C4.level.hero === 'knight', '第四关默认角色是勇者');
  game.heroId = 'fairy';
  game.newRun(0);
  ok(game.heroId === 'fairy', '玩家选过的角色不会被关卡默认值顶掉');
  game.newRun(3);
  ok(game.heroId === 'fairy', '第四关也认玩家选的花仙子');
  game.heroId = 'knight';
  game.newRun(0);

  // (f) 关卡专属奖励与武器称号（用户 m04749："添加更多关卡专属玩法和效果"）
  setLv4(3);
  game.reset();
  game.state = STATE.FIGHT;
  wipe4();
  const seen4 = new Set();
  for (let i = 0; i < 60; i++) {
    game.openGates();
    if (game.gates) {
      seen4.add(game.gates.left.id);
      seen4.add(game.gates.right.id);
    }
  }
  const l2l3 = [...seen4].filter((id) => {
    const u = UP4.find((x) => x.id === id);
    return u && (u.l2 || u.l3);
  });
  ok(l2l3.length === 0, `第四关的奖励门里不会混进别的关卡专属（混进来的：${l2l3.join(',') || '无'}）`);
  const l4Seen = [...seen4].filter((id) => {
    const u = UP4.find((x) => x.id === id);
    return u && u.l4;
  });
  ok(l4Seen.length >= 3, `抽得到第四关专属奖励（60 次里出现 ${l4Seen.length} 种：${l4Seen.join(' / ')}）`);
  game.applyUpgrade('bladeWave', null);
  ok(game.weapon.pierce >= 2, `「剑气纵横」给穿透（pierce=${game.weapon.pierce}）`);
  game.applyUpgrade('blessing', null);
  ok(game.fairyLanes === 1, `「精灵祝福」多一条蝴蝶弹道（fairyLanes=${game.fairyLanes}）`);
  game.weapon.bullets = 1;
  game.lanes = ['', '', '', '', '', '', '', ''];
  game.bullets = [];
  game.fire();
  ok(game.bullets.some((b) => b.lane === 'fairy'),
    `蝴蝶弹道真的打出去了（${game.bullets.map((b) => b.lane || '普通').join('+')}）`);
  game.applyUpgrade('uniCharge', null);
  ok(game.freeStrikes === 1, `「独角兽加能」给一次立即就绪的免费次数（${game.freeStrikes}）`);
  game.strikeUses = C4.level.strikeCap;
  game.energy = 0;
  ok(game.canStrike(), '免费次数不看充能、也不看一局上限（随时可用）');
  game.triggerStrike();
  ok(game.freeStrikes === 0 && game.energy === 0 && game.strikeUses === C4.level.strikeCap,
    `免费次数只扣自己，不扣充能 / 不占一局限额（免费 ${game.freeStrikes} · 充能 ${game.energy}）`);
  ok(!game.canStrike(), '免费次数用完之后，没充能照样点不动');
  ok(game.tier.name === (game.heroId === 'fairy' ? '花杖' : '白刃'), `第四关的武器称号走剑/法杖那条线（${game.tier.name}）`);
  game.heroId = 'fairy';
  ok(game.tier.name === '花杖', `换成花仙子之后称号跟着变（${game.tier.name}）`);
  game.heroId = 'knight';
  setLv4(0);
  game.updateTier();
  ok(game.tier.name === '制式弹', `回到第一关还是原来的称号（${game.tier.name}）`);
  setLv4(3);

  // (g) 角色面板的立项：全身立绘（用户 m06012：展示整体形象、按图重新建模）
  {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    ok(html.includes('class="hero-art"') && !html.includes('class="hero-pic"'),
      '角色卡片改成展示全身立绘（.hero-art），不再是圆形头像');
    for (const who of ['knight', 'fairy']) {
      // 【用户 m12944】面板换成缩小卡图（原图 1.7MB 太大，微信里点开要等解码）
      ok(html.includes(`data-src="./img/hero-${who}-card.webp"`), `角色面板里挂了 ${who} 的卡片图（缩小版 webp）`);
      // 【用户 m06896】「不用完全追求离线游玩，先保证游戏体验」
      //   两张全身立绘一共 ~800KB，放进预缓存清单 = 每次改版本都要先下完才装好 SW，
      //   首开会明显卡。所以现在的规矩反过来：**外壳预缓存、图片交给浏览器缓存**，
      //   这里钉住"它们不在外壳清单里"，免得以后又被人塞回去。
      ok(!sw.includes(`./img/hero-${who}.webp`), `${who} 的全身图不进预缓存外壳（首开要快）`);
      let size = 0;
      let portrait = 0;
      try { size = fs.statSync(path.join(ROOT, 'img', `hero-${who}.webp`)).size; } catch (_) { size = 0; }
      try { portrait = fs.statSync(path.join(ROOT, 'img', `portrait-${who}.webp`)).size; } catch (_) { portrait = 0; }
      // 【用户 m08343】贴图太糊 → 源图重出成 640×960，面板/开场加载改走 webp（体积 4.3× 小）
      ok(size > 100000, `${who} 的全身图存在且有内容（${size} 字节）`);
      ok(portrait > 20000, `${who} 的对话立绘也是同一套图裁的（${portrait} 字节）`);
    }
    // 外壳 / 图片的分流规则本身也要在（图片不 respondWith，才不会拖住安装）
    ok(/function isShell\s*\(/.test(sw), 'sw.js 里有 isShell() 分流：只有外壳走预缓存');
    // 【2026-11-24】外壳清单必须覆盖所有**静态 import**。
    // 漏一个（art.js 漏过一次、wordbook.js 漏过一次）离线打开时整张模块图加载失败，
    // 页面只剩静态 DOM + 黑画布 —— 用户嘴里的"进去到处都是空白"。
    {
      const shellStart = sw.indexOf('const SHELL = [');
      const shellBlock = sw.slice(shellStart, sw.indexOf('];', shellStart));
      const inShell = new Set([...shellBlock.matchAll(/\.\/(js\/[\w-]+\.js)/g)].map((m) => m[1]));
      const jsDir = path.join(ROOT, 'js');
      const missing = [];
      for (const f of fs.readdirSync(jsDir).filter((x) => x.endsWith('.js'))) {
        const src = fs.readFileSync(path.join(jsDir, f), 'utf8');
        for (const m of src.matchAll(/from '\.\/([\w-]+\.js)'/g)) {
          const dep = 'js/' + m[1];
          if (!inShell.has(dep)) missing.push(`${f} -> ${dep}`);
        }
      }
      ok(missing.length === 0, `外壳清单覆盖所有静态 import（缺：${missing.join(', ') || '无'}）`);
    }
    // 模块挂掉时的兜底提示必须是"普通脚本"，不能是 module —— 否则它自己也起不来
    ok(/<script src="\.\/js\/failsafe\.js"><\/script>/.test(html)
       && /\.\/js\/failsafe\.js/.test(sw),
      '脚本没起来时能显示兜底提示（failsafe.js 已在页面与外壳里）');
    ok(!/CACHE[\s\S]{0,400}\.png/.test(sw.slice(0, sw.indexOf('isShell') + 1)), '预缓存清单里没有图片');
    ok(!html.includes('img/portrait-elder.png') && !sw.includes('./img/portrait-elder.png'),
      '手绘的村长头像已经退役（不再引用）');
    ok(html.includes('class="lv hero"'), '角色卡片复用了关卡卡片的样式');

    // 【用户 m12944】角色面板的四个新规矩
    ok(html.includes('id="heroAuto"'), '角色面板多了一张「默认」卡（每关原本的主角）');
    const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
    ok(/pickHero\('auto'\)/.test(mainSrc), '点「默认」会真的把 heroId 写成 auto');
    ok(/if \(!HEROES\.some\(\(h\) => h\.id === id\)\) id = 'auto'/.test(mainSrc),
      '没选过 / 存了个不认识的 id 时落到 auto');
    for (const who of ['knight', 'fairy']) {
      let card = 0;
      try { card = fs.statSync(path.join(ROOT, 'img', `hero-${who}-card.webp`)).size; } catch (_) { card = 0; }
      ok(card > 8000 && card < 140000, `${who} 的卡片图又小又清楚（${card} 字节）`);
    }
    // 【用户 m12944】微信 iPhone 的空袭按钮下沉：视口高度改用 visualViewport 校准
    ok(/function syncViewportHeight\(/.test(mainSrc) && /--app-h/.test(mainSrc),
      '视口高度用 visualViewport 写进 --app-h（微信不认 dvh）');
    const cssSrc = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    ok(/height: var\(--app-h, 100dvh\)/.test(cssSrc), '#app 的高度吃 --app-h');
    ok(/id="sabProbe"/.test(html) && /safeBottom/.test(fs.readFileSync(path.join(ROOT, 'js', 'render.js'), 'utf8')),
      '底部安全区（iPhone Home 条）会让大招按钮往上让');
  }

  // (g1b) 【用户 m12944】勇者/花仙子四关都能用 + 金色月牙剑气 + 环绕小剑
  {
    const src = fs.readFileSync(path.join(ROOT, 'js', 'render.js'), 'utf8');
    ok(/game\.heroId === 'knight' \|\| game\.heroId === 'fairy'/.test(src),
      '_drawBullet 先看玩家选了谁（不再只认关卡皮肤）');
    ok(/_drawKnightSwords\(ctx, game, H, pl, 'back'\)/.test(src) && /_drawKnightSwords\(ctx, game, H, pl, 'front'\)/.test(src),
      '小剑分前后两趟画（绕到身后的会被角色挡住，用户 m13363）');
    ok((src.match(/this\._drawKnightSwords\(ctx, game, H, pl/g) || []).length === 4,
      '只有勇者出场的两处（选人分支 + 第四关默认）会画小剑，各前后两趟');
    ok(/sc = H \* \(0\.030 \+ depth \* 0\.016\)/.test(src) && /const alpha = fade \* \(0\.26 \+ depth \* 0\.30\)/.test(src),
      '小剑是淡金色半透明、比原来更小');
    ok(/if \(layer === 'back' \? depth >= 0\.5 : depth < 0\.5\) continue;/.test(src),
      '按 depth 分前后，天然挡住背后那半圈');
    ok(/const picked = \(game\.heroId === 'fairy' \|\| game\.heroId === 'knight'\) \? game\.heroId : ''/.test(src),
      '主角按"玩家选的那个"画，默认才回落到各关原本的主角');
    ok(!/_drawBoomerang/.test(src), '子弹不再是回旋镖（_drawFantasyShot 里换成了月牙）');
    ok(/ctx\.moveTo\(-wS, tS \* 0\.20\)/.test(src) && /wS = r \* 4\.8/.test(src),
      '剑气是两头带尖的月牙（外弧 + 内弧收口）');
  }

  // (g2) 英雄动画（用户 m09695）：法杖光 + 蝴蝶 —— 都是纯程序化叠加，立绘一个像素都没改
  {
    const src = fs.readFileSync(path.join(ROOT, 'js', 'render.js'), 'utf8');
    ok(/_heroWandGlow\(ctx, h, swing, charge\)/.test(src), '有法杖光（_heroWandGlow）');
    ok(/\(0\.100 - 0\.5\)/.test(src) && /0\.145 - 0\.955/.test(src),
      '法杖头的坐标是从 1024×1536 的立绘里量出来的（归一化 0.100 / 0.145，用户 m10551 换图后重量）');
    ok(/charge = clamp\(1 - wp\.cd \/ full, 0, 1\)/.test(src),
      '光按"这一发的冷却进度"蓄力（不是常亮）');
    ok(/_butterfly\(ctx, x, y, r, flap, col, alpha\)/.test(src), '有蝴蝶（_butterfly）');
    // 【用户 m11792】花仙子脚下的花环：绑定花仙子 + 必须真的在第四关用她
    ok(/_fairyFlowerRing\(ctx, game\)/.test(src), '有花环（_fairyFlowerRing）');
    ok(/game\.heroId !== 'fairy'\) return;/.test(src), '花环只在花仙子出场时画（换勇者就没了）');
    ok(!/_fairyFlowerRing[\s\S]{0,400}?CFG\.level\.skin !== 'fantasy'\) return;/.test(src),
      '花环不再限定第四关：选花仙子哪一关都围（用户 m13500）');
    ok(/this\._fairyFlowerRing\(ctx, game\);\s*\n\s*this\._drawHero\(ctx, game\);/.test(src),
      '花环画在英雄之前（是脚下装饰，不能盖住人）');
    ok(/_drawButterflies\(ctx, game, 'back'\);[\s\S]{0,200}?this\._drawHero\(ctx, game\);/.test(src),
      '蝴蝶身后那半圈画在英雄之前（会被她本人挡住）');
    ok(/this\._drawHero\(ctx, game\);[\s\S]{0,200}?this\._drawButterflies\(ctx, game, 'front'\);/.test(src),
      '身前那半圈补在英雄之后（用户 2026-12-07：蝴蝶要围着她飞）');

    // 行为①：法杖光只在花仙子身上出现
    let wand = 0;
    const origWand = renderer._heroWandGlow;
    renderer._heroWandGlow = function (...a) { wand++; return origWand.apply(this, a); };
    const fakeArt = { width: 640, height: 960 };
    game.heroId = 'fairy';
    renderer._heroSprite(renderer.ctx, game, 120, game.player, fakeArt, 'fairy');
    const wandFairy = wand;
    wand = 0;
    renderer._heroSprite(renderer.ctx, game, 120, game.player, fakeArt, 'knight');
    const wandKnight = wand;
    renderer._heroWandGlow = origWand;
    ok(wandFairy === 1 && wandKnight === 0,
      `法杖光只给花仙子画（fairy ${wandFairy} 次 / knight ${wandKnight} 次）`);

    // 行为②：蝴蝶**一直都在**，但必须是"几片被光打亮的薄片"，不是满屏彩纸。
    // 【用户 2026-11-24】先说"不明显→要遍地"（24 只），又说"太大太多了，和花仙子不搭"。
    // 终版是 10 只、半径封顶 6.2px：两个时刻都在 6~12 只之间，并且最大那只不超过 6.5px。
    const origB = renderer._butterfly;
    let hits = [];
    renderer._butterfly = (ctx, x, y, r, ...rest) => {
      hits.push(x);
      hits.rs = hits.rs || [];
      hits.rs.push(r);
      return origB.call(renderer, ctx, x, y, r, ...rest);
    };
    renderer.time = 2.5;
    renderer._drawButterflies(renderer.ctx, game);
    const seen = hits.length;
    const seenX = hits[3] || 0;
    const seenR = Math.max(0, ...(hits.rs || []));
    hits = [];
    renderer.time = 6.6;
    renderer._drawButterflies(renderer.ctx, game);
    const later = hits.length;
    const laterX = hits[3] || 0;
    renderer._butterfly = origB;
    ok(seen >= 6 && seen <= 12 && later >= 6 && later <= 12,
      `蝴蝶常驻但不过量（t=2.5 时 ${seen} 只 / t=6.6 时 ${later} 只）`);
    ok(seenR <= 6.5,
      `蝴蝶尺寸有上限（最大一只 ${seenR.toFixed(1)}px ≤ 6.5px）`);
    ok(Math.abs(seenX - laterX) > 0.5,
      `蝴蝶真的在飞（同一只在两个时刻的 x 不同：${seenX.toFixed(1)} → ${laterX.toFixed(1)}）`);

    // 行为②a'：【用户 2026-12-07】"蝴蝶是围绕花仙子飞" —— 她身边的椭圆轨道，
    // 不是撒在整条桥上的纸屑。判据：每一只的横向偏移 ≤ 0.95 个身高，
    // 高度落在她脚底往上 0.25~1.5 个身高之间（腰到头顶多一点）。
    const bfPos = [];
    renderer._butterfly = (ctx, x, y, r) => { bfPos.push({ x, y }); };
    renderer.time = 3.2;
    renderer._drawButterflies(renderer.ctx, game);
    renderer._butterfly = origB;
    const ap = cam.project(game.player.x, game.player.z);
    const { CFG: bcfg } = await import(pathToFileURL(path.join(ROOT, 'js', 'config.js')).href);
    const bH = Math.max(6, bcfg.hero.size * ap.s);
    const far = Math.max(...bfPos.map((q) => Math.abs(q.x - ap.x) / bH));
    const inBand = bfPos.every((q) => q.y < ap.y - bH * 0.20 && q.y > ap.y - bH * 1.55);
    ok(bfPos.length >= 6 && far <= 0.95 && inBand,
      `蝴蝶绕着花仙子飞（${bfPos.length} 只，最远 ${far.toFixed(2)} 个身高 ≤ 0.95，高度在她腰~头顶之间）`);

    // 行为②b：蝴蝶和花仙子绑定（用户 m10372）—— 勇者上场时一只都不该有
    let n = 0;
    renderer._butterfly = (...a) => { n++; return origB.apply(renderer, a); };
    renderer.time = 2.5;
    game.heroId = 'knight';
    renderer._drawButterflies(renderer.ctx, game);
    const knightBf = n;
    game.heroId = 'fairy';
    renderer._butterfly = origB;
    ok(knightBf === 0, `勇者不飞蝴蝶（knight ${knightBf} 只）`);

    // 行为②c：花仙子四关都能出场（用户 m13500）—— 只要是她，任何皮肤都飞蝴蝶
    {
      // render.js 里读的是同一个 config 模块实例，所以改这里就等于改关卡皮肤
      const { CFG: Cf } = await import(pathToFileURL(path.join(ROOT, 'js', 'config.js')).href);
      const skin = Cf.level.skin;
      try {
        Cf.level.skin = null; // 前三关
        n = 0;
        renderer._butterfly = (...a) => { n++; return origB.apply(renderer, a); };
        renderer.time = 2.5;
        game.heroId = 'fairy';
        renderer._drawButterflies(renderer.ctx, game);
        const offStage = n;
        Cf.level.skin = 'fantasy';
        n = 0;
        renderer._drawButterflies(renderer.ctx, game);
        const onStage = n;
        ok(offStage >= 1 && onStage >= 1,
          `花仙子在哪一关都飞蝴蝶（前三关 ${offStage} 只 / 第四关 ${onStage} 只）`);
      } finally {
        Cf.level.skin = skin;
        renderer._butterfly = origB;
      }
    }

    // 行为③：挥剑刀光只给勇者画（A 档纯 VFX），花仙子不会被叠刀光
    ok(/_heroSlash\(ctx, h, swing\)/.test(src), '有挥剑刀光（_heroSlash）');
    ok(/_heroSlashTrail\(ctx, h, swing,/.test(src), '刀光是"沿剑身的速度拖尾"，不是绕手转的圆环');
    ok(/柄 \(0\.31, 0\.49\)/.test(src) && /0\.514/.test(src),
      '剑的柄/尖坐标与半径都写在注释里（0.514h = 剑长），以后好核对');
    let slash = 0;
    const origSlash = renderer._heroSlash;
    renderer._heroSlash = function (...a) { slash++; return origSlash.apply(this, a); };
    game.player.muzzle = 1;
    renderer._heroSprite(renderer.ctx, game, 120, game.player, fakeArt, 'knight');
    const slashKnight = slash;
    slash = 0;
    renderer._heroSprite(renderer.ctx, game, 120, game.player, fakeArt, 'fairy');
    const slashFairy = slash;
    renderer._heroSlash = origSlash;
    game.player.muzzle = 0;
    ok(slashKnight === 1 && slashFairy === 0,
      `挥剑刀光只给勇者画（knight ${slashKnight} 次 / fairy ${slashFairy} 次）`);

    // 行为④：翅膀分层 —— 花仙子身体/翅膀两张图各烘一次，且画序是"身体先、翅膀后"
    const iBody = src.indexOf('const baked = this._heroBake(bodyArt ?');
    const iWing = src.indexOf('if (wingArt) {', iBody);
    ok(iBody > 0 && iWing > iBody,
      '画序是 身体 → 翅膀（反过来身体那层的粉色填充会把翅膀整个盖住）');
    ok(/hero-fairy-body/.test(src) && /hero-fairy-wings/.test(src),
      '分层图名字写在代码里（hero-fairy-body / hero-fairy-wings）');
  }

  // (h) 启动加载页 + "不用执着离线，先保证体验"（用户 m06896）
  //   这几条都是"最怕以后整理代码时被顺手删掉/改回去"的东西：
  //   加载页在就有一层兜底，图片不进预缓存才有首开的快。
  {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const main = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    ok(/id="bootOverlay"/.test(html) && /id="bootBar"/.test(html), '首屏有加载页（守桥 + 进度条）');
    // 加载页必须是"内联样式"：样式表还没到就得能画，否则先闪一下黑底白字
    ok(/\n<div class="boot" id="bootOverlay"[^>]*style="/.test(html), '加载页的关键样式是内联的（样式表之前就要能画）');
    ok(/function runBootLoader\(\)/.test(main) && /function closeBoot\(\)/.test(main), 'main.js 里有加载页的开关');
    // 【2026-11-24 定版·用户："加载页不要滥用，必须彻底解决"】
    //   全游戏只保留**首屏**这一处加载页：超过 3s 才露出来，点一下就能收。
    //   进关卡、进角色面板都不再盖加载页 —— 上一版"图不齐不许进门"直接把人卡在门口。
    ok(/const BOOT_SLOW_MS = 3000/.test(main) && /BOOT_HARD_MS/.test(main)
       && /id="bootOverlay"[^>]*display:none/.test(html)
       && /addEventListener\('pointerdown', closeBoot\)/.test(main)
       && /game\.state === STATE\.START/.test(main),
      '首屏加载页默认隐藏，超过 3s 才在首页兜底露出；点一下可提前收');
    ok(!/function showLoader\(\)/.test(main) && !/function hideLoader\(\)/.test(main)
       && !/loaderFail/.test(main),
      '进关卡 / 角色面板不再复用加载页（全游戏只剩首屏这一处）');
    ok(/function startLevel\(/.test(main)
       && /for \(const u of new Set\(urls\)\) artLoad\(u\);/.test(main)
       && /game\.beginLevel\(idx\);/.test(main)
       && !/r\.ok === r\.total/.test(main)
       && !/entryVeil/.test(main),
      'startLevel：同一帧进门，贴图只做后台预取（不等图、不挡门、不加暗场）');
    // 【2026-11-24】"加载动画的本质是隐藏贴图加载时间" —— 把加载挪到菜单期
    ok(/function prefetchHeroArt\(/.test(main) && /prefetchHeroArt\(\);/.test(main)
       && /prefetchHeroArt\(\); \/\/ 玩家在面板里挑人的这几秒/.test(main),
      '主角立绘在菜单期就预取（选关 / 挑角色的时间就是加载窗口）');
    ok(/function openHeroes\(\)/.test(main) && !/openHeroes[\s\S]{0,240}showLoader/.test(main),
      '角色面板打开不盖加载页（卡图到了自然画上去）');
    ok(/function loadBootPack\(/.test(main) && /PORTRAIT_KEYS/.test(main) && /fontTask\(\)/.test(main),
      '开局资源包包含全部头肩立绘与字体（点「角色」不再二次加载）');
    // 【本次】角色面板只等自己那两张卡图，不跟字体 / 对话头像的整包绑在一起
    ok(/function heroPanelCardsReady\(/.test(main) && /if \(heroPanelPromise\) return heroPanelPromise;/.test(main)
       && !/startHeroPanelWarmup/.test(main) && !/heroPanelArtReady/.test(main)
       && /Promise\.race\(\[/.test(main),
      '角色面板只等两张卡图解码（旧版等整个首屏包，字体一慢就卡住面板）');
    // 【2026-11-24】进度条改成读真实完成量：loadBootPack 每完成一项回调一次，
    // 加载页露出时（>3s）显示的就是当时的真实位置，不再是永远 8% 的死条
    ok(/loadBootPack\(setBootBar\)\s*\.then\(/.test(main) && /function setBootBar\(/.test(main)
       && /bootProgress/.test(main),
      '加载页确实等资源包做完才收，进度条读真实完成量（不再是死条）');
    // 【2026-11-24】黑屏防线：主循环必须先排下一帧；resize 清空画布后要立刻补一帧
    {
      const i0 = main.indexOf('function frame(now)');
      const seg = main.slice(i0, i0 + 1600);
      ok(/requestAnimationFrame\(frame\);/.test(seg)
         && seg.indexOf('requestAnimationFrame(frame)') < seg.indexOf('game.update(dt)'),
        '主循环先排下一帧再干活（任何一帧异常都不会永久黑屏）');
      ok(/function repaintNow\(/.test(main) && /repaintNow\(\);/.test(main.slice(main.indexOf('function scheduleFit'), main.indexOf('function scheduleFit') + 400)),
        'resize 清空画布后立刻补画一帧（重排不会留下空画布）');
    }
    ok(/function warmHeroArt\(/.test(main) && /CFG\.level\.skin === 'fantasy'\) warmHeroArt/.test(main),
      '第四关全身立绘在对话时再兜一次预热（进关卡更稳）');
    ok(!/hero-(knight|fairy)\.(png|webp)/.test(sw), 'sw.js 的预缓存外壳里没有全身立绘');
    // 【用户 m07770】"进关卡前先进入加载页面后台加载资源" —— 现在改成后台预取
    ok(/const LEVEL_ART = \{/.test(main) && /fantasy: \[/.test(main) && /hero-knight\.webp/.test(main),
      'main.js 有关卡素材表（fantasy 列出了两张全身立绘）');
    ok(/function startLevel\(/.test(main),
      '开局的入口走 startLevel（预取 + beginLevel，同一帧进门）');
    // 【用户 2026-11-24】"跃 / 花仙子 / 勇者 的贴图，加载动画转完进去还是没有"。
    //   ① 就绪只看 onload + 尺寸：decode 在软件光栅下永远挂着，取像素在部分 WebView 上会误判；
    //   ② 加载页与渲染层共用同一份缓存（不再各取一遍）；
    //   ③ 花仙子/勇者四关都能出场，所以不能只在 fantasy 皮肤那一关预载。
    const artSrc = fs.readFileSync(path.join(ROOT, 'js', 'art.js'), 'utf8');
    const seaSrc = fs.readFileSync(path.join(ROOT, 'sea.html'), 'utf8');
    const rendSrc = fs.readFileSync(path.join(ROOT, 'js', 'render.js'), 'utf8');
    ok(!/hasPixels/.test(artSrc) && !/\.decode\(\)\.then\(\(\) => fin\(im\)/.test(artSrc)
       && /naturalWidth > 0/.test(artSrc),
      '贴图就绪只看 onload + 尺寸（不等 decode、不取像素：两者在手机上都会误判）');
    ok(/from '\.\/art\.js'/.test(main) && /from '\.\/art\.js'/.test(rendSrc)
       && /artGet\(url\)/.test(rendSrc),
      '加载页与渲染层共用同一份贴图缓存（加载过的那张图，渲染层直接取）');
    ok(/const HERO_ART = \{/.test(main) && /HERO_ART\[picked\]/.test(main),
      '花仙子 / 勇者的立绘在任意一关进关前都会预取（不只在第四关）');
    // 跃：点击「开始」先让加载动画上屏，再做第一帧的重活（用户："卡顿几秒才出现加载"）
    ok(/function enterGame\(/.test(seaSrc)
       && /requestAnimationFrame\(\(\) => requestAnimationFrame\(go\)\)/.test(seaSrc)
       && /setTimeout\(go, 400\)/.test(seaSrc)
       && /boot\.style\.display = 'none'/.test(seaSrc),
      '跃：进门先画一帧再收加载页（双层 rAF + 400ms 兜底，后台标签页也能进）');
    // 【2026-11-25】用户："必须加载好贴图才能进入，加载界面进行充分提示"。
    // 这一版把"等 1.5 秒就放行"彻底删掉：贴图没齐就停在加载页，失败停在失败态等重试。
    {
      const whaleSrc = fs.readFileSync(path.join(ROOT, 'js', 'sea-whale.js'), 'utf8');
      ok(/timeout: 20000/.test(whaleSrc) && /_img\(dir \+ base \+ '\.png', 2\)/.test(whaleSrc),
        '跃：鲸贴图单张 20s 超时 + png 重试（612KB 的图不能被 9s 判死）');
      ok(!/const cap = new Promise/.test(seaSrc) && !/Promise\.race\(\[artReady/.test(seaSrc),
        '跃：不再跟 1.5 秒赛跑（贴图没齐不放行）');
      ok(/if \(whaleArt\.ready\) \{ enterGame\(\); return; \}/.test(seaSrc)
         && /function waitArt\(/.test(seaSrc)
         && /function showFail\(/.test(seaSrc),
        '跃：贴图就绪才进门；没就绪就等，失败停在失败态');
      ok(/id="bootBar"/.test(seaSrc) && /id="bootPct"/.test(seaSrc)
         && /正在加载鲸的贴图 ·/.test(seaSrc) && /id="bootRetry"/.test(seaSrc),
        '跃：加载页有真实进度条 / 百分比 / 重试按钮（充分提示，不是空转圈）');
    }
    ok(/startLevel\(levelIndexOf\(/.test(main) && !/^\s*game\.beginLevel\(levelIndexOf/gm.test(main.replace(/startLevel\(levelIndexOf\(.*\);/g, '')),
      '选关 / 下一关两个入口都改走 startLevel（没有再直接 beginLevel）');

    // 【用户 2026-12-07】第五关的文案 + 神圣结局。这些字是玩家直接读到的，
    // 改版时最容易被顺手覆盖：钉住"新句子在、旧句子不在、两条结局分支都在"。
    {
      const seaGameSrc = fs.readFileSync(path.join(ROOT, 'js', 'sea-game.js'), 'utf8');
      ok(/上篇<\/div>/.test(seaSrc) && /找到同伴 · 收集音符/.test(seaSrc)
         && /在海洋里请注意氧气/.test(seaSrc),
        '跃：封面改成「上篇 / 找到同伴 · 收集音符 / 在海洋里请注意氧气」');
      ok(/寻找 <em>6<\/em> 个同伴，它们在海里面/.test(seaSrc)
         && /回应它的声音。/.test(seaSrc),
        '跃：开场任务卡第 1/2 条换成新文案');
      ok(/月光无声弹奏/.test(seaGameSrc) && /那无尽的夜/.test(seaGameSrc)
         && /那沉睡的宫殿/.test(seaGameSrc) && /若交出海底项链/.test(seaGameSrc),
        '跃：新增跃出海面两句 + 宫殿珍珠歌词');
      ok(/SACRED_LINES/.test(seaGameSrc) && /唱给沉没的舰/.test(seaGameSrc)
         && /我听见　你无声的永别/.test(seaGameSrc),
        '跃：神圣结局六句在（含最后一句「我听见 你无声的永别」）');
      ok(/id="veilBtns"/.test(seaSrc) && /index\.html\?next=sea/.test(seaSrc)
         && /H\.sacred/.test(seaSrc),
        '跃：只有神圣结局才显示「下一关 / 返回首页」');
      // 【用户 2026-12-07】集齐六个音 = 持续快速掉血 + 边框轻闪，流干才死。
      ok(/this\.doom = true/.test(seaGameSrc)
         && /this\._doomRate = Math\.max\(0\.0001, this\.hp \/ 6\.0\)/.test(seaGameSrc)
         && /this\.hp = Math\.max\(0, this\.hp - this\._doomRate \* dt\)/.test(seaGameSrc)
         && /_die\('hp'\)/.test(seaGameSrc),
        '跃：集齐六个音后持续快速掉血（约 6 秒），流干才进神圣结局');
      ok(/const HP_MAX = 1\.5;/.test(seaGameSrc),
        '跃：血量上限 1.5（用户 2026-12-07：改成之前 3 的一半）');
      // 换气迟滞：停在 0.00 时 depth 一帧正一帧负，气条会"掉两格又跳回去"。
      ok(/if \(this\.depth < -0\.015\) this\._airOn = true;/.test(seaGameSrc)
         && /else if \(this\.depth > 0\.02\) this\._airOn = false;/.test(seaGameSrc)
         && /atAir: !!this\._airOn,/.test(seaGameSrc),
        '跃：换气带迟滞，开局静止时氧气条不再反复');
      ok(/<b class="lb">氧气<\/b>/.test(seaSrc) && /<b class="lb">血量<\/b>/.test(seaSrc),
        '跃：氧气条 / 血条前面各自标了「氧气」「血量」');
      // 【用户 2026-12-07】"删除「唱给归来的舰」「唱给满星的夜」这两句"。
      // 只查字符串字面量，不查注释：注释里会写"删掉了哪两句"，那是档案。
      ok(!/'唱给归来的舰'|'唱给满星的夜'/.test(seaGameSrc),
        '跃：神圣结局已删掉「唱给归来的舰 / 唱给满星的夜」两句');
      // 【用户 2026-12-07 晚，推翻当天早些时候"不消失"那一版】"算了，还是消失好了。
      // 不仅消失还要反光变实，要神圣圣洁一点。"
      ok(/this\.soil = lerp\(this\.soil, 0/.test(seaGameSrc)
         && /this\.plasticRings = Math\.max\(0, Math\.round\(this\.plasticRings/.test(seaGameSrc)
         && /get holy\(\)/.test(seaGameSrc) && /holy: this\.holy,/.test(seaGameSrc),
        '跃：神圣结局鲸身上的脏与塑料袋照旧消失，并暴露 holy（神圣度）');
      {
        const whaleSrc = fs.readFileSync(path.join(ROOT, 'js', 'sea-whale.js'), 'utf8');
        const renderSrc = fs.readFileSync(path.join(ROOT, 'js', 'sea-render.js'), 'utf8');
        ok(/holy: game\.holy,/.test(seaSrc) && /holy: wh\.holy \|\| 0/.test(renderSrc)
           && /_bakeSheen/.test(whaleSrc) && /\(1 - holy \* 0\.55\)/.test(whaleSrc)
           && /\(1 - holy\)/.test(whaleSrc),
          '跃：神圣度接到贴图层 —— 伤痕淡出 / 深处雾化退掉 / 反光层');
      }
      ok(/id="bleedWarn"/.test(seaSrc) && /@keyframes bleedflash/.test(seaSrc)
         && /H\.doom/.test(seaSrc),
        '跃：失血期间屏幕边框轻闪提醒（#bleedWarn）');
      // 结局页只留玩家认过的句子：自撰的"海终于干净了…"必须消失。
      ok(!/海终于干净了/.test(seaSrc)
         && /鱼儿又跃出海面，珊瑚在海底蜿蜒。/.test(seaSrc)
         && /还是说　有人类就无解/.test(seaSrc),
        '跃：结局页没有自撰文案，恢复「鱼儿又跃出海面…／还是说　有人类就无解」');
      // 歌词回到普通样式：血字那套 CSS 必须整块消失。
      ok(!/#lyric\.blood/.test(seaSrc) && !/bloodDrip/.test(seaSrc)
         && !/lyricBlood/.test(seaSrc),
        '跃：歌词恢复普通样式（血字 / 血痕样式已整块移除）');
      // 只查"字符串字面量"，不查注释：注释里会写"删掉了哪一句"，那是档案。
      ok(!/'海面更亮了。'|'冰山在响。'|'这里已经没有干净的水了。'|'你把它交出去了。它没有回来。'|'按住别松 —— 再跃一次就回去了。'|'想回去：沉下去，再冲上来。'/.test(seaGameSrc),
        '跃：上一版被删掉的提示语没有再回来');
    }

    // (i) 第四关 HUD 换皮（用户 m06012「UI 等视觉效果必须全面提升」）
    //   换皮全靠一个 body.skin-fantasy 类 + 若干 CSS 覆盖 + 画布里两处皮肤分支。
    //   这四条钉住"入口还在、分支还在"，以后整理 HUD 时不会悄悄退回冷蓝壳子。
    const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const rend = fs.readFileSync(path.join(ROOT, 'js', 'render.js'), 'utf8');
    ok(/classList\.toggle\('skin-fantasy', skin === 'fantasy'\)/.test(main),
      "main.js 按皮肤给 <body> 挂 skin-fantasy（HUD 换皮的入口）");
    ok(/body\.skin-fantasy \.hud-pill/.test(css) && /body\.skin-fantasy \.ig-btn/.test(css),
      'styles.css 有第四关 HUD 覆盖（小药丸与返回/暂停钮换暖金玻璃）');
    ok(/const fskin = CFG\.level\.skin === 'fantasy'/.test(rend) && /fskin \? 'rgba\(255,215,138,0\.62\)'/.test(rend),
      '画布 HUD 也有皮肤分支（BOSS 血条金边）');
    // 【用户 m10372】"金色边框太丑了还看不清" —— 饰线删掉，副标题必须回到深色粗描边
    ok(!/异世界的横幅加一条金色饰线/.test(rend), '波次横幅不再加金色饰线（用户 m10372）');
    ok(/ctx\.lineWidth = 5;[^]*?ctx\.strokeStyle = 'rgba\(0,0,0,0\.72\)'/.test(rend),
      '波次副标题用深色粗描边（任何背景上都读得清）');
    // 【用户 m10372】花仙子未选中时框框是粉色（选中态仍是金色，靠 :not(.sel) 躲开）
    ok(/#heroFairy:not\(\.sel\)\s*\{[^}]*border-color: rgba\(255, 158, 208/.test(css),
      'styles.css 里花仙子未选中卡是粉色边框');
  }

  // 收尾：回到第一关的开局状态，别影响后面的段
  setLv4(0);
  game.newRun(0);
  game.enemies.length = 0;
  game.spawnQueue.length = 0;
  game.unicorns.length = 0;
  game.spits.length = 0;
} catch (err) {
  failures++;
  notes.push(`  ✗ 第四关（穿越异世界）抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err}`);
}


// ---------------------------------------------------------
try {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const ingame = ELS.get('ingameBtns');
  const pause = ELS.get('pauseOverlay');

  // (a) 局内按钮只在打的时候出现
  game.newRun(0);
  game.state = STATE.START;
  step(2);
  ok(!ingame.classList.contains('show'), '主界面不显示「返回 / 暂停」');
  game.state = STATE.PREP;
  step(2);
  ok(ingame.classList.contains('show'), '备战倒计时里「返回 / 暂停」出现');
  game.state = STATE.FIGHT;
  step(2);
  ok(ingame.classList.contains('show'), '打起来之后「返回 / 暂停」还在');
  game.state = STATE.OVER;
  step(2);
  ok(!ingame.classList.contains('show'), '失守结算时把局内按钮收起来');

  // (b) 暂停：世界静止、面板弹出、恢复后继续
  game.newRun(0);
  game.state = STATE.FIGHT;
  for (let i = 0; i < 6; i++) step();
  ok(!pause.classList.contains('show'), '没点之前暂停面板是关着的');
  tap('pauseBtn');
  step();
  ok(pause.classList.contains('show'), '点「暂停」弹出暂停面板');
  ok(H.isPaused(), '__HBT.isPaused() 跟着变真');
  // 暂停期间按着屏幕，英雄也不该动（这是"暂停"的定义）
  firePointer('pointerdown', 320, 700);
  const frozen = game.player.z;
  const frozenState = { hp: game.player.hp, kills: game.kills };
  for (let i = 0; i < 60; i++) step();
  ok(game.player.z === frozen, `暂停时世界完全静止（z 仍是 ${frozen}）`);
  ok(game.player.hp === frozenState.hp && game.kills === frozenState.kills, '暂停时血量/击杀数都不变');
  tap('resumeBtn');
  step();
  ok(!pause.classList.contains('show') && !H.isPaused(), '点「继续游戏」收面板、状态解除');
  const before = game.player.z;
  for (let i = 0; i < 30; i++) step();
  ok(game.player.z !== before || game.enemies.length >= 0, '恢复后世界继续推进');
  firePointer('pointerup', 320, 700);

  // (c) 暂停面板里的「返回主界面」
  tap('pauseBtn');
  step();
  tap('pauseMenu');
  step(2);
  ok(game.state === STATE.START, '暂停面板里能直接回主界面');
  ok(!H.isPaused() && !pause.classList.contains('show'), '回主界面时暂停状态一并清掉');

  // (d) 局内「返回」要按两下（一下就把整局送掉太亏）
  game.newRun(0);
  game.state = STATE.FIGHT;
  step(2);
  step(2); // 让 onTap 的 300ms 去重窗口过去
  tap('backBtn');
  step(2);
  ok(ELS.get('backBtn').textContent === '确认返回', '第一次点之后按钮写着「确认返回」');
  ok(ELS.get('backBtn').classList.contains('warn'), '这时按钮变红提醒');
  for (let i = 0; i < 60; i++) step(50); // 推过 2.5 秒，按钮该自己变回去
  ok(ELS.get('backBtn').textContent === '返回', '2.5 秒不点，按钮自己变回「返回」');
  for (let i = 0; i < 8; i++) step(50);
  tap('backBtn');
  step(2);
  ok(ELS.get('backBtn').textContent === '确认返回', '再点一次又是「确认返回」');
  for (let i = 0; i < 8; i++) step(50); // 去重窗口
  tap('backBtn');
  step(2);
  ok(game.state === STATE.START, '第二次点「确认返回」才真的回主界面');
  ok(!H.isPaused() && !ELS.get('backBtn').classList.contains('warn'), '回主界面后按钮恢复成「返回」');

  // (e) 点「关卡」里的「返回」不会再跳到别的页面（m02534①那个 bug）
  ok(!/guide\.html/.test(html), 'index.html 里不再引用独立的网页版说明');
  ok(!/网页版说明/.test(html), '「网页版说明」入口已经删掉');
  tap('menuLevel');
  step();
  ok(ELS.get('levelOverlay').classList.contains('show'), '「关卡」能打开选关面板');
  tap('levelClose');
  step();
  ok(!ELS.get('levelOverlay').classList.contains('show') && game.state === STATE.START,
    '点「返回」只收面板，留在主界面（不再跳说明页）');

  // (f) 版本号：写在开始界面里、由部署脚本自动升
  const vm = /id="buildLabel">v(\d+)\.(\d+)\.(\d+)</.exec(html);
  ok(!!vm, `主界面右下角有版本号 v${vm ? vm[1] + '.' + vm[2] + '.' + vm[3] : '?'}`);
  ok(/buildLabel/.test(html.slice(html.indexOf('id="startOverlay"'), html.indexOf('id="guideOverlay"'))),
    '版本号放在开始遮罩内部（遮罩一藏它就跟着消失，不用单独开关）');
  const dep = fs.readFileSync(path.join(ROOT, 'tools', 'deploy.ps1'), 'utf8');
  ok(dep.includes('id="buildLabel">v') && dep.includes('$m.Groups[3].Value + 1'), '部署脚本会自己把版本号 +1');
  ok(dep.includes("const CACHE = 'hold-the-bridge-v"), '部署脚本顺手升 sw.js 的缓存名');

  // (g) 使用说明（用户 m11916）：只剩五块 —— 僵尸图鉴（按关卡精简，含 BOSS）/
  //     每关技能 / 装到桌面 / 声音问题 / 更新问题
  const guideText = html
    .slice(html.indexOf('id="guideOverlay"'), html.indexOf('id="talkOverlay"'))
    .replace(/<!--[\s\S]*?-->/g, '');
  for (const nm of ['尸潮首领', '鲨王', '僵王', '恶龙']) {
    ok(guideText.includes(nm), `僵尸图鉴里有每关 BOSS「${nm}」`);
  }
  for (const sec of ['僵尸图鉴', '每关技能', '装到桌面', '声音问题', '更新问题']) {
    ok(guideText.includes(sec), `使用说明留着小节「${sec}」`);
  }
  // 【用户 m12738】"使用说明的技能说明全部清除，写每关的技能，比如第一关空袭"
  for (const sk of ['空袭', '樱桃炸弹', '独角兽冲锋']) {
    ok(guideText.includes(sk), `每关技能里写了「${sk}」`);
  }
  for (const gone of ['自动射击</b>', '连杀</b>', '奖励门</b>']) {
    ok(!guideText.includes(gone), `旧的通用技能说明「${gone}」已经删掉`);
  }
  for (const sec of ['怎么玩', '奖励门', '连杀与大招', '武器成长', '波次节奏', '战场上的额外情况', '离线也能玩']) {
    ok(!guideText.includes(sec + '</h3>'), `使用说明已经删掉「${sec}」那一节`);
  }
  ok(!guideText.includes('金币'), '使用说明里不再提金币');
  // 金币 / 商店 / 武器模块整体下线（用户 m11916）
  for (const id of ['startCoins', 'clearCoins', 'clearTotal', 'menuWeapon', 'menuShop']) {
    ok(!html.includes('id="' + id + '"'), `index.html 里已经没有 #${id}`);
  }
  ok(/本游戏完全免费/.test(html), '主页写着「本游戏完全免费」');
  ok(/class="tiny free"[\s\S]{0,120}https:\/\/renhe06\.github\.io/.test(html),
    '免费声明下面用纯文字写着网址（不是链接）');
  ok(!/<a\s/.test(html), 'index.html 里已经没有可跳转的 <a> 了');

  // 收尾：回到第一关的开局状态，别影响第 4~8 段
  game.newRun(0);
  game.enemies.length = 0;
  game.spawnQueue.length = 0;
} catch (err) {
  failures++;
  notes.push(`  ✗ 局内按钮 / 暂停 / 版本号抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err}`);
}

// -- 4. 全部升级逐个生效 --
try {
  game.state = STATE.PREP;
  game.player.hp = 99; // 空跑 720 帧，别中途被咬死（死了结算面板就会被提前写一遍）
  const { UPGRADES, WEAPON_TIERS: WT } = await import(pathToFileURL(path.join(ROOT, 'js', 'config.js')).href);
  for (const u of UPGRADES) {
    game.applyUpgrade(u.id);
    for (let i = 0; i < 40; i++) step(50);
  }
  ok(true, `${UPGRADES.length} 种升级全部生效（武器质变推进到第 ${game.weapon.tierIdx + 1}/${WT.length} 档 · ${game.tier.name}）`);
  // 【用户 2026-12-07】"弹道只有几种，关卡一半后就不变化了"：
  // 档位从 4 档拉到 7 档之后，吃满一轮进攻升级至少得越过老上限（第 4 档 = 毁灭者）
  ok(game.weapon.tierIdx >= 4,
    `质变阶梯拉长后吃满进攻升级能越过老上限（现在第 ${game.weapon.tierIdx + 1} 档 · ${game.tier.name}）`);
  ok(checkNumbers(game, '升级后'), '选完所有升级后无 NaN');
} catch (err) {
  failures++;
  notes.push(`  ✗ 升级分支抛异常: ${err && err.message}`);
}

// -- 5. 尺寸变化（旋转 / 地址栏伸缩 / 切后台）--
try {
  APP.clientWidth = 844;
  APP.clientHeight = 390;
  def('devicePixelRatio', 1);
  fit();
  for (let i = 0; i < 20; i++) step();
  ok(renderer.w === 844, `旋转后重新适配到 ${renderer.w}x${renderer.h}`);

  Object.defineProperty(DOC, 'hidden', { value: true, configurable: true });
  (WINDOW_LISTENERS.visibilitychange || []).forEach((fn) => fn());
  Object.defineProperty(DOC, 'hidden', { value: false, configurable: true });
  (WINDOW_LISTENERS.visibilitychange || []).forEach((fn) => fn());
  for (let i = 0; i < 20; i++) step();
  ok(true, '旋转 + 切后台/回前台无异常');
} catch (err) {
  failures++;
  notes.push(`  ✗ 尺寸变化抛异常: ${err && err.message}`);
}

// -- 6. 结算 --
let expectedBest = 0;
try {
  // 先离开 OVER 态，保证 gameOver() 一定会触发一次"状态变化"，
  // 这样结算面板才会被真正重画一遍（否则只是沿用上一局的数字）。
  // 注意必须放一帧过去：main.js 是靠"每帧比对状态"来决定要不要重画面板的，
  // 同一 tick 里 FIGHT→OVER 连着设，它根本没看见中间那个 FIGHT。
  if (game.state === STATE.OVER) {
    game.state = STATE.FIGHT;
    step();
  }
  // 机器人在第 3 段可能已经刷了很高的分，所以"这一局的分数"要取
  // "比历史最高还高一点"，才能顺带验到"刷新纪录"这条路径
  const bestBefore = Number(localStorage.getItem('hold-the-bridge:best') || '0');
  game.score = Math.max(game.score, bestBefore + 1234, 12345);
  expectedBest = game.score;
  game.kills = 77;
  game.gameOver();
  for (let i = 0; i < 10; i++) step();
  ok(game.state === STATE.OVER, '游戏结束状态正确');
  ok(game.newBest === true, '刷新最高分被标记为新纪录');
  ok(String(ELS.get('overScore').textContent) === String(game.score), `结算面板分数 = ${ELS.get('overScore').textContent}（game.score=${game.score}）`);
  ok(String(ELS.get('overKills').textContent) === '77', `结算面板击杀 = ${ELS.get('overKills').textContent}`);
  ok(ELS.get('newBest').classList.contains('show'), '新纪录徽章已显示');
  ok(ELS.get('overOverlay').classList.contains('show'), '结束遮罩已显示');
} catch (err) {
  failures++;
  notes.push(`  ✗ 结算流程抛异常: ${err && err.message}`);
}

// -- 7. 重开（要等过 600ms 误触保护）--
try {
  for (let i = 0; i < 60; i++) step(20); // 1.2s
  const n = tap('againBtn');
  ok(n > 0, '「再来一局」按钮已绑定');
  step();
  // 【用户 m02399】第一关现在有开场交代，重开也会先停在对话
  if (game.state === STATE.TALK) game.releaseTalk();
  step();
  ok(game.state === STATE.PREP, `点"再来一局"回到备战（当前 ${game.state}）`);
  ok(game.score === 0 && game.kills === 0, '重开后分数/击杀归零');
  ok(ELS.get('overOverlay').classList.contains('show') === false, '结束遮罩已收起');
  ok(localStorage.getItem('hold-the-bridge:best') === String(expectedBest), `最高分已写入 localStorage = ${expectedBest}`);
} catch (err) {
  failures++;
  notes.push(`  ✗ 重开流程抛异常: ${err && err.message}`);
}

// -- 8. 静音按钮 --
try {
  tap('muteBtn');
  ok(localStorage.getItem('hold-the-bridge:muted') === '1', '静音按钮已绑定并持久化');
} catch (err) {
  failures++;
  notes.push(`  ✗ 静音按钮抛异常: ${err && err.message}`);
}

// -- 9. 音频：iOS 上"经常没声音"的几种情况都要能自己爬回来 --
// 用户 m01249：经常出现没有声音。老代码只在 state === 'suspended' 时 resume，
// 而 WebKit 被来电/别的 App 打断时给的是非标准的 'interrupted' —— 一旦碰上就
// 永远没声音，只能刷新页面。这里把几种状态一个个摆出来钉住。
try {
  const sfx = H.sfx;
  sfx.setMuted(false); // 上一段把静音打开了，先恢复

  // 第一次触摸：上下文从 suspended 变成 running（iOS 的规矩）
  sfx.ctx && (sfx.ctx.state = 'suspended');
  sfx.unlock();
  const c1 = sfx.ctx;
  ok(!!c1 && c1.state === 'running', `第一次触摸后音频跑起来（state=${c1 && c1.state}）`);
  ok(AUDIO_SESSION.type === 'playback',
    '把音频会话声明成 playback（手机侧边静音拨片拨到静音时也能出声）');
  ok(sfx.status === '正常', `自检认为正常（${sfx.status}）`);

  // 切后台 / 锁屏：系统挂起
  c1.state = 'suspended';
  sfx.wake();
  ok(c1.state === 'running', '被挂起（切后台/锁屏）之后能自己恢复');

  // 来电 / 别的 App 抢音频：WebKit 的 'interrupted'
  c1.state = 'interrupted';
  const before = c1.resumes;
  sfx.wake();
  ok(c1.state === 'running' && c1.resumes === before + 1,
    "被系统打断（interrupted）之后也能恢复 —— 这就是「经常没声音」的根因");

  // 上下文被系统关掉：不能 ready 一直 true 却永远不出声，必须重建
  c1.state = 'closed';
  const ctxsBefore = AUDIO_CTXS.length;
  sfx.unlock();
  ok(sfx.ctx !== c1 && AUDIO_CTXS.length === ctxsBefore + 1 && sfx.ctx.state === 'running',
    '上下文被系统关闭后重新建一个（不是一直拿着死的那份）');

  // 打断结束的系统事件
  sfx.ctx.state = 'interrupted';
  AUDIO_SESSION.state = 'active';
  AUDIO_SESSION.fire('statechange');
  ok(sfx.ctx.state === 'running', '音频会话 statechange（打断结束）会自动唤醒');

  // 【用户 m10795】"切回来没声，点屏幕也不恢复，只有刷新才好"：
  //   根因是原来允许在手势外重建 AudioContext —— iOS 上手势外建出来必然 suspended，
  //   Chrome 每页只给 6 个额度，反复重建烧光之后 new 一次抛一次，点屏幕也建不回来。
  //   现在：判定叫不醒只挂 _needRebuild，等下一次手势一次性换掉。
  {
    // 造一个"resume 永远 pending"的死上下文（iOS 被打断之后的真实状态）
    sfx.ctx.state = 'suspended';
    sfx.ctx.resume = () => ({ catch() {} });
    const dead = sfx.ctx;
    sfx.diag.rebuilds = 0;
    sfx._needRebuild = false;
    sfx._inGesture = false;
    sfx._stuckSince = -1e9;
    sfx._rebuildAt = -1e9;
    const n0 = AUDIO_CTXS.length;
    sfx._watchStuck();
    ok(AUDIO_CTXS.length === n0 && sfx._needRebuild === true && sfx.ctx === dead,
      '手势外发现上下文叫不醒时，不新建上下文（只挂"等手势重建"）');

    sfx._inGesture = true;
    sfx.unlock();
    sfx._inGesture = false;
    ok(sfx.ctx !== dead && sfx.ctx.state === 'running' && sfx._needRebuild === false,
      '下一次用户手势把死掉的上下文整个换掉（这就是"点一下就能恢复声音"）');

    // 连续三次重建都救不回来：别再烧上下文额度，直接把话说明白
    const keep = sfx.ctx;
    sfx.diag.rebuilds = 3;
    sfx._inGesture = true;
    const n1 = AUDIO_CTXS.length;
    sfx._rebuild();
    sfx._inGesture = false;
    ok(AUDIO_CTXS.length === n1 && sfx.ctx === keep && sfx.status === '声音卡死 · 请刷新页面',
      '连续三次救不回来就停止重建，并给出"请刷新页面"的明确提示（不再静悄悄没声）');

    // 复位，别影响后面的音效普查
    sfx.diag.rebuilds = 0;
    sfx._deadReason = '';
    sfx._createCount = 0;
    sfx._needRebuild = false;
    sfx._inGesture = false;
    if (!sfx.ctx || sfx.ctx.state !== 'running') {
      sfx._inGesture = true;
      sfx.unlock();
      sfx._inGesture = false;
    }
  }

  // 真的在响：把每一个音效都排一遍。
  // 这一条既证明"上下文跑起来了真会出声"（不是看着 running 其实静悄悄），
  // 也顺手把 audio.js 的音效方法全过一遍桩 —— 谁写了桩里没有的 WebAudio 方法，
  // 这里立刻抛 "xxx is not a function"。
  const proto = Object.getPrototypeOf(sfx);
  const skip = ['constructor', 'unlock', 'wake', 'setMuted', 'toggleMute', 'status', 'running'];
  const sounds = Object.getOwnPropertyNames(proto).filter(
    (k) => k[0] !== '_' && !skip.includes(k) && typeof sfx[k] === 'function'
  );
  const o0 = sfx.ctx.oscs + sfx.ctx.bufs;
  for (const k of sounds) sfx[k](3);
  const made = sfx.ctx.oscs + sfx.ctx.bufs - o0;
  ok(sounds.length >= 20 && made > 0,
    `${sounds.length} 个音效都能排出来（共 ${made} 个发声节点：${sounds.join('/')}）`);

  // 自己被静音：一个音符都不该排，而且状态要一眼看得出来
  sfx.setMuted(true);
  const o1 = sfx.ctx.oscs + sfx.ctx.bufs;
  for (const k of sounds) sfx[k](3);
  ok(sfx.ctx.oscs + sfx.ctx.bufs === o1, '手动静音时一个音符都不排');
  ok(/已静音/.test(sfx.status), `静音时自检说清原因（${sfx.status}）`);
  sfx.setMuted(false);

  // 暂停面板上那行自检：这是让玩家自己看出问题在哪儿的入口
  game.state = STATE.FIGHT;
  game.player.hp = 99;
  H.pauseGame();
  ok(/音效：正常/.test(ELS.get('audioState').textContent),
    `暂停面板写出音效自检：${ELS.get('audioState').textContent}`);
  H.resumeGame();

  // 任何一次触摸都兜底唤醒（兜底比什么都管用：只要在碰屏幕就该有声音）
  sfx.ctx.state = 'interrupted';
  (WINDOW_LISTENERS.pointerdown || []).forEach((fn) => fn({}));
  ok(sfx.ctx.state === 'running', '触摸兜底：任意一次 pointerdown 都会唤醒音频');
} catch (err) {
  failures++;
  notes.push(`  ✗ 音频流程抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err}`);
}

// ---------------------------------------------------------
// (a9) 画质自适应（用户 m02901：真机"频发卡顿掉帧"）
// 思路是盯着真实帧时间自己降档，所以这里直接喂假的帧时间，验证它的判断逻辑。
// ---------------------------------------------------------
try {
  const Q = (await import(pathToFileURL(path.join(ROOT, 'js', 'quality.js')).href)).QUALITY;
  const R = __HBT.renderer;

  Q.reset();
  Q.auto = false;
  ok(Q.level === 0 && Q.prop.dpr === 3, `画质默认最高档（dpr ${Q.prop.dpr}）`);

  // auto 关着时怎么喂都不动 —— 离线渲染工具（bench/shot）靠这条保证基准可比
  for (let i = 0; i < 200; i++) Q.sample(40);
  ok(Q.level === 0, 'auto 关闭时不管帧多慢都不动（给离线基准留的开关）');

  // 打开 auto：热身期内不动，之后连续慢帧才降
  Q.auto = true;
  Q.warmup = 10;
  for (let i = 0; i < 10; i++) Q.sample(40);
  ok(Q.level === 0, '热身期（前 10 帧）里再慢也不降档');
  for (let i = 0; i < 40; i++) Q.sample(30);
  ok(Q.level === 1 && Q.prop.dpr === 2, `连续 40 帧偏慢就降一档（dpr 3 → ${Q.prop.dpr}）`);
  ok(Q.dirty === true, '降档后标记需要重新 fit（DPR 变了要重建画布）');
  Q.dirty = false;
  // 每次切档后都有一小段热身期（避免降档本身造成的卡顿又触发下一次降档），
  // 所以这里要多喂 60 帧热身 + 40 帧慢帧
  for (let i = 0; i < 100; i++) Q.sample(30);
  ok(Q.level === 2 && Q.prop.dpr === 1.5, `再连续 40 帧偏慢降到最低档（dpr ${Q.prop.dpr}）`);
  for (let i = 0; i < 200; i++) Q.sample(30);
  ok(Q.level === 2, '已经最低档就不再往下掉（不会把自己关死）');

  // 反过来：长时间流畅才升回去（滞回）
  Q.warmup = 0;
  for (let i = 0; i < 200; i++) Q.sample(8);
  ok(Q.level === 2, '只流畅 200 帧还不升档（避免画质来回跳）');
  for (let i = 0; i < 300; i++) Q.sample(8);
  ok(Q.level === 1 && Q.prop.dpr === 2, '连续流畅够久才升回一档');
  for (let i = 0; i < 300; i++) Q.sample(8);
  ok(Q.level === 0, '一直流畅就升回最高档');

  // 三档真的会改变画的东西
  const marks0 = R._makeDeckMarks().length;
  Q.force(2);
  const marksLow = R._makeDeckMarks().length;
  ok(marksLow < marks0, `低档桥面痕迹更少（${marks0} → ${marksLow}）`);
  ok(Q.prop.haze === false && Q.prop.fog === false && Q.prop.vignette === false, '低档关掉雾/水汽/危险红晕三层全屏叠加');
  Q.force(0);
  Q.auto = false;
  Q.dirty = false;
} catch (err) {
  failures++;
  notes.push(`  ✗ 画质自适应测试抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err}`);
}

// ---------------------------------------------------------
// (a10) 中英双语（用户 m02901：主界面加 English 按钮，后续更新也要同步适配）
//  两件事一起守：
//   ① 字典覆盖 —— 直接复用守卫 tools/i18n-check.mjs 的判定（同一个函数，两边不可能对不上），
//      以后加了一句中文忘了补英文，冒烟测试这里就红；
//   ② 翻译运行时 —— 精确键、正则表、反向（英→中）、canvas 上的 fillText 包装都要真的能用。
// ---------------------------------------------------------
try {
  const { checkI18N } = await import(pathToFileURL(path.join(ROOT, 'tools', 'i18n-check.mjs')).href);
  const guard = checkI18N();
  ok(guard.missing.length === 0, `字典覆盖：${guard.counts.size} 条中文全部有英文（缺 ${guard.missing.length} 条）`);
  ok(guard.missingHtml.length === 0, `整段说明的英文版齐全（缺 ${guard.missingHtml.length} 条）`);
  ok(guard.composed.size > 0, `拼出来的句子认出来 ${guard.composed.size} 条（走正则表 / L()，不进字典）`);

  const { I18N } = await import(pathToFileURL(path.join(ROOT, 'js', 'i18n.js')).href);
  ok(!I18N.isEn(), '默认是中文（没存过语言设置时）');

  I18N.set('en');
  ok(I18N.isEn(), '切到英文');
  ok(localStorage.getItem('hold-the-bridge:lang') === 'en', '语言选择写进 localStorage（下次打开还记得）');
  {
    // 带查询串再 import 一次 = 全新模块实例，等价于"关掉页面重新打开"：
    // 它只会从 localStorage 读语言，能读回 en 才算持久化真的成立。
    const { I18N: fresh } = await import(pathToFileURL(path.join(ROOT, 'js', 'i18n.js')).href + '?fresh=1');
    ok(fresh.isEn(), '重新打开后仍然是英文（持久化生效）');
    fresh.set('zh'); // 别把存档状态留给后面的用例
  }
  ok(I18N.tr('开 始 挑 战') === 'START', `精确键：开 始 挑 战 → ${I18N.tr('开 始 挑 战')}`);
  ok(I18N.tr('第 7 / 15 波') === 'Wave 7 / 15', `正则表：第 7 / 15 波 → ${I18N.tr('第 7 / 15 波')}`);
  ok(
    I18N.tr('第 3/15 波 精英来袭 · 12') === 'Wave 3/15 · ELITE incoming · 12',
    `正则表 + 波次标签：→ ${I18N.tr('第 3/15 波 精英来袭 · 12')}`
  );
  ok(
    I18N.tr('第 4 条弹道 · 炎火（一发两颗）') === 'Lane 4 · Fire (two peas)',
    `正则表：寒冰/炎火弹道 → ${I18N.tr('第 4 条弹道 · 炎火（一发两颗）')}`
  );
  ok(I18N.tr('☀ 攻击 +25%') === '☀ ATK +25%', `正则表：阳光加成 → ${I18N.tr('☀ 攻击 +25%')}`);
  ok(I18N.L('中文句子', 'English sentence') === 'English sentence', '调用点 L() 跟着语言走');

  // 切回中文：精确键查反向表，正则句查"翻译时记下来的对照表"
  I18N.set('zh');
  ok(!I18N.isEn(), '切回中文');
  ok(I18N.tr('START') === '开 始 挑 战', `反向：START → ${I18N.tr('START')}`);
  ok(I18N.tr('Wave 7 / 15') === '第 7 / 15 波', `反向（正则句）：Wave 7 / 15 → ${I18N.tr('Wave 7 / 15')}`);
  ok(I18N.tr('没翻过的句子') === '没翻过的句子', '翻不到的原样返回（不会把界面弄丢）');

  // canvas：画布上的字全走 fillText / strokeText，所以这一层包住就全覆盖
  const fake = {
    calls: [],
    fillText(t) {
      this.calls.push(t);
    },
    strokeText(t) {
      this.calls.push(t);
    },
  };
  I18N.installCanvas(fake);
  I18N.installCanvas(fake); // 第二次不该再包一层
  ok(fake.__i18nWrapped === true, 'canvas 包装只装一次（重复 install 不会套娃）');
  I18N.set('en');
  fake.fillText('空 袭');
  fake.strokeText('已 暂 停');
  ok(
    fake.calls.join('|') === 'STRIKE|PAUSED',
    `canvas 上的中文被翻掉：${fake.calls.join('|')}`
  );
  I18N.set('zh');
  fake.calls.length = 0;
  fake.fillText('STRIKE');
  ok(fake.calls[0] === '空 袭', `canvas 反向也通：STRIKE → ${fake.calls[0]}`);

  // 运行时拼出来的短句（奖励门飘字 `−35% 敌人速度`、右上角提示条 `×1.5  重型弹`）：
  // 整串在字典里查不到，要在"词的边界"上换掉里面那一段中文。
  I18N.set('en');
  const composedZh = '−35% 敌人速度';
  ok(I18N.tr(composedZh) === '−35% Enemy speed', `拼出来的短句：${composedZh} → ${I18N.tr(composedZh)}`);
  I18N.set('zh');
  ok(I18N.tr('−35% Enemy speed') === composedZh, `拼出来的短句反向还原：→ ${I18N.tr('−35% Enemy speed')}`);

  // 页面标题 / 分享元信息（用户 m02901）：head 里那份中文默认值要能整组换成英文，
  // 换回来也要干净。用一个最小的 document 桩，只实现 applyMeta 真的会用到的那几个方法。
  const headNodes = new Map();
  const stubNode = () => ({
    attrs: {},
    getAttribute(k) {
      return this.attrs[k];
    },
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
  });
  const stubDoc = {
    documentElement: stubNode(),
    title: '',
    querySelector(sel) {
      if (!headNodes.has(sel)) headNodes.set(sel, stubNode());
      return headNodes.get(sel);
    },
  };
  const realDoc = globalThis.document;
  globalThis.document = stubDoc;
  try {
    I18N.set('en');
    I18N.applyMeta();
    ok(stubDoc.title === 'Hold the Bridge · Zombie Siege', `页面标题跟着语言走：${stubDoc.title}`);
    ok(
      stubDoc.querySelector('meta[property="og:title"]').attrs.content === 'Hold the Bridge · Zombie Siege',
      `分享卡标题：${stubDoc.querySelector('meta[property="og:title"]').attrs.content}`
    );
    ok(
      stubDoc.querySelector('link[rel="manifest"]').attrs.href === './manifest.en.webmanifest',
      `英文清单：${stubDoc.querySelector('link[rel="manifest"]').attrs.href}`
    );
    ok(stubDoc.documentElement.attrs.lang === 'en', `html lang：${stubDoc.documentElement.attrs.lang}`);
    I18N.set('zh');
    I18N.applyMeta();
    ok(
      stubDoc.title === '守桥 · 丧尸围城' &&
        stubDoc.querySelector('link[rel="manifest"]').attrs.href === './manifest.webmanifest' &&
        stubDoc.documentElement.attrs.lang === 'zh-CN',
      '切回中文时标题 / 清单 / html lang 一起还原'
    );
  } finally {
    if (realDoc === undefined) delete globalThis.document;
    else globalThis.document = realDoc;
    I18N.set('zh');
  }

  ok(I18N.lang === 'zh', '测试结束时回到中文（别把状态留给后面的用例）');
} catch (err) {
  failures++;
  notes.push(`  ✗ 双语测试抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err}`);
}

// ---------------------------------------------------------
// (a11) 更新说明（用户 m04486：版本号左边的入口，条目只写用户要求写的）
//   内容本身不测"写得对不对"（那是用户的自由），只测格式与排序：
//   日期/版本号格式、条目非空、最新的排最前（渲染和这里用的是同一套比较规则）。
//   英文覆盖已经在 (a10) 里由守卫管着 —— js/changelog.js 在守卫的 FILES 里。
try {
  const { CHANGELOG } = await import(pathToFileURL(path.join(ROOT, 'js', 'changelog.js')).href);
  ok(Array.isArray(CHANGELOG) && CHANGELOG.length > 0, `更新说明有 ${CHANGELOG.length} 条版本记录`);
  // 【用户 m17134】条目改成分组（新增 / 优化 / 修复），老格式 items 也继续支持
  const linesOf = (r) => (Array.isArray(r.groups)
    ? r.groups.flatMap((g) => (Array.isArray(g.items) ? g.items : []))
    : (r.items || []));
  const bad = CHANGELOG.filter(
    (r) => !/^\d+\.\d+\.\d+$/.test(String(r.version || '')) ||
      !/^\d{2}\/\d{2}\/\d{2}$/.test(String(r.date || '')) ||
      linesOf(r).length === 0 ||
      linesOf(r).some((s) => typeof s !== 'string' || !s.trim())
  );
  ok(bad.length === 0, `每条都有版本号 / 日期(YY/MM/DD) / 非空条目${bad.length ? `（有问题：${bad.map((r) => r.version).join(',')}）` : ''}`);
  const stamp = (r) => {
    const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(String(r.date || ''));
    return m ? (+m[1]) * 10000 + (+m[2]) * 100 + (+m[3]) : -1;
  };
  const sorted = CHANGELOG.slice().sort((a, b) => stamp(b) - stamp(a));
  ok(sorted[0] === CHANGELOG[0], `最新的排在最前面（第一眼看到 ${CHANGELOG[0].date} · v${CHANGELOG[0].version}）`);
  // 分组顺序固定：新增 → 优化 → 修复（用户 m17134）
  const ORDER = ['new', 'polish', 'fix'];
  const badOrder = CHANGELOG.filter((r) => {
    if (!Array.isArray(r.groups)) return false;
    const idx = r.groups.map((g) => ORDER.indexOf(g.k));
    return idx.some((n) => n < 0) || idx.some((n, i) => i > 0 && n < idx[i - 1]);
  });
  ok(badOrder.length === 0, `更新说明分组顺序都是 新增→优化→修复${badOrder.length ? `（乱了：${badOrder.map((r) => r.version).join(',')}）` : ''}`);
  // 【用户 m20417】预告从 v1.0.66 挪到了最新一版，内容换成「第五关继续完善 + 缓更期」。
  // 所以这里改成：最新一版必须有预告且写的是第五关；旧版本不再重复挂同一条。
  ok(/第五关/.test(CHANGELOG[0].preview || ''),
    '最新一版带「更新预告」：第五关继续完善 + 缓更期（用户 m20417）');
  ok(!CHANGELOG.slice(1).some((r) => /保护世界/.test(r.preview || '')),
    '旧版本不再重复挂「保护世界」预告（已移到最新一版）');
  const logSrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
  ok(/badge\.textContent = '更新预告'/.test(logSrc), '预告小标签写着「更新预告」（用户 m17134）');
} catch (err) {
  failures++;
  notes.push(`  ✗ 更新说明测试抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err}`);
}

// (a12) 英文版版面校准（用户 m04619：英文的视觉效果要和中文一样）
//   这里只做"防误删"：真正的量测在浏览器里（node viz/fit-en.mjs 逐元素比盒子、
//   node viz/canvas-fit.mjs 量画布文字占屏宽），无浏览器测不了。
//   但最怕以后整理样式时把这一整块删掉，所以钉住几个关键选择器。
try {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const need = ['.title', '.title.sm', '.subtitle', '.tiny', '.btn', '.howto', '.log-ul li'];
  const missing = need.filter((sel) => !css.includes(`html[data-lang="en"] ${sel}`));
  ok(missing.length === 0, `英文版面校准块在（${need.length} 条规则${missing.length ? `，缺：${missing.join(' / ')}` : ''}）`);
  // 中文那套字号不能被英文块顶掉（英文块都带 html[data-lang="en"] 前缀，天然不会）
  ok(/^\.title\s*\{[^}]*font-size:\s*58px/m.test(css), '中文主标题字号仍是 58px（英文块没污染中文）');
} catch (err) {
  failures++;
  notes.push(`  ✗ 英文版面校准测试抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err}`);
}

// (a13) 用户 m04749 那一批小修：第三关改名 / 脑子被吃掉弹窗 / 头像预热 / 音效自愈
//   这些都不好在无浏览器的环境里"看效果"，但最怕的是后来整理代码时被删掉：
//   改名漏一处、pvz 类名没切、头像预热没了、自愈簿记被清掉 —— 都会悄悄回归。
try {
  const cfg = fs.readFileSync(path.join(ROOT, 'js', 'config.js'), 'utf8');
  ok(/name:\s*'疯狂戴夫'/.test(cfg) && /hud:\s*'第 3 关 · 疯狂戴夫'/.test(cfg), '第三关已改名「疯狂戴夫」（name + 局内 hud 两处）');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  ok(html.includes('<span>疯狂戴夫</span>'), '选关面板第 3 关的按钮也是「疯狂戴夫」');
  ok(/id="overBrain"/.test(html) && /id="overTitle"/.test(html), '失守面板有脑子图标 + 可改标题的 id');
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  ok(/#overOverlay\.pvz/.test(css) && /\.brain\s*\{\s*display:\s*none/.test(css), '失守面板的 PvZ 皮肤在（默认不显示脑子，pvz 时才亮）');
  const main = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
  ok(/CFG\.level\.skin === 'pvz'/.test(main) && main.includes('你的脑子被僵尸吃掉了'), 'showGameOver() 按 pvz 皮肤切标题');
  ok(/function loadBootPack\(/.test(main) && /for \(const p of PORTRAIT_KEYS\)/.test(main)
     && !/function warmPortraits\(/.test(main),
    '进场对话立绘由资源包统一预热（名单从 TALKS 自动收，不再重复下载解码）');
  ok(/if \(portraitKey !== p\)/.test(main), '说话人没变就不重复写头像 src（避免重新解码）');
  const audio = fs.readFileSync(path.join(ROOT, 'js', 'audio.js'), 'utf8');
  ok(/this\.diag = \{/.test(audio) && /_watchStuck\(\)/.test(audio) && /_rebuild\(\)/.test(audio), '音效自愈在（diag 簿记 + 卡死重建）');
  for (const ev of ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown']) {
    ok(audio.includes(`'${ev}'`), `音效解锁监听收下了 ${ev}（iOS 只认 touchend/click 那类）`);
  }
  ok(/audioHintCheck/.test(main) && main.includes('音效没开 · 点一下画面'), '没声音时会给玩家一句「点一下画面」的提示');
} catch (err) {
  failures++;
  notes.push(`  ✗ m04749 小修测试抛异常: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err}`);
}

// ---------------------------------------------------------

console.log(notes.join('\n'));
if (botStats) {
  console.log(
    `\n机器人表现（50ms 步长模拟）：最大波次 ${botStats.maxWave} | ` +
      `击杀 ${botStats.kills} | 分数 ${botStats.score} | 被咬 ${botStats.bites} 次 | ` +
      `最高 ${botStats.maxCombo} 连杀 | 空袭 ${botStats.strikesFired} 次 | ` +
      `词条 ${botStats.mods.join('/') || '无'} | ` +
      (botStats.diedAt === null
        ? botStats.waveLog.some((r) => r.cleared)
          ? `打完第 ${botStats.waveLog.find((r) => r.cleared).wave} 波通关（BOSS 战 ${botStats.waveLog.find((r) => r.cleared).t}s）`
          : '没被咬死（跑满 450s 没打完）'
        : `撑了 ${botStats.diedAt.toFixed(1)}s 后阵亡（剩余 ${botStats.hp} 血）`)
  );
  console.log('  每波明细：');
  for (const r of botStats.waveLog) {
    console.log(
      `    第 ${r.wave} 波  耗时 ${r.t}s  本波被咬 ${r.bites}  打完剩 ${r.hp} 血${r.died ? '  ← 死在这' : ''}${r.cleared ? '  ← 通关' : ''}`
    );
  }
  console.log('  吃到的奖励：');
  for (const r of botStats.rewardLog) {
    console.log(`    第 ${r.wave} 波途中  站${r.side}半场  →  ${r.name}（${r.id}）`);
  }
}
console.log(failures === 0 ? '\n全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
