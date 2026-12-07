// ---------------------------------------------------------------------------
//  第五关 · 上篇「跃」—— 玩法层
//
//  这不是"第四关换个皮"，是另一套游戏的语法。前四关的所有规矩在这里全部作废：
//
//    没有桥     → 只有一根竖直的水柱
//    没有枪     → 唯一能做的动作是"唱"，而唱只会暴露自己
//    没有血条   → 伤害不扣血，只是"泄漏"；泄漏会招来海鸥
//    没有杀敌   → 网、钩、塑料、船，一个都杀不掉，只能穿过去或者躲开
//    没有关卡   → 不分波次，一局到底，深度由玩家自己掌握
//
//  ---------------------------------------------------------------------------
//  为什么不是"七波"（这一版推翻的东西）
//
//  七波 = 七次独立下潜，每波氧气重置、同类固定、动作相同。它读起来是
//  "换个壁纸再做一遍同一件事"，而且节奏是系统派给你的，不是你自己呼吸出来的。
//  所以这里改成**一根连续的水柱，一局到底**：
//
//    · 世界只有一个，深度 0 → 1.2，所有东西按世界深度钉死，游到哪就看见哪
//    · 氧气只有一条，从满到空 55 秒，中途**不重置**
//    · 同类 = 你的氧气。找到它、回应它 → 它回唱，给你 42% 的气，然后沉下去
//    · 上浮到海面能回满气，但整个海面都在看着你
//
//  于是节奏不再由系统给，而是玩家自己下的赌注：
//      再往下找一只（可能白跑），还是现在就上去（可能白跑一趟上浮）。
//  每两层要做一次这个决定 —— 这就是「跃」的意义：换气不是动作，是代价。
//
//  三处故意不给同类的地方，是这一局的三个重音：
//      0.60 附近  白跑一层：这里只有鱼钩和血，没有回应
//      0.86       油污封住水面：上不去了，只能往下
//      1.18       最后一个在极限之外：算得出来的回不去
// ---------------------------------------------------------------------------

import { clamp, lerp, mulberry32 } from './util.js';

const TAU = Math.PI * 2;

/** 横向坐标 lat → 屏幕 x 的映射比例。1 个 lat = 0.42 屏宽。 */
const SX = 0.42;

/**
 * 世界的横向半宽（lat）。原来是 1 —— 一屏就是一个世界。
 *
 * 现在 3：左右各扩一屏，一共三屏宽，镜头横向跟。
 * 为什么要扩：一屏里塞了整首《跃》的场景（丝绸、蜉蝣、沉舰、灯塔、
 * 血、海鸥、网、钩、船、冰山、沥青、实验、宫殿、项链、图鉴、珊瑚），
 * 结果每一样都只分到几十像素，"海"读起来像一张贴满东西的桌布。
 * 扩成三屏之后按歌词的推进分三段：左边静海、中间猎场、右边废墟。
 */
export const WORLD_HALF = 3;

/** 镜头横向中心能走到的极限。留 0.5 个 lat 的余量，鲸撞到世界边缘时还在画面里。 */
const CAM_MAX = WORLD_HALF - 0.5;

/** 镜头死区（lat）：鲸在屏幕中央这一圈里时镜头不动，超出去才跟。 */
const CAM_DEAD = 0.34;

/**
 * 海岸线的起点（lat）。城市只从这一段往右铺，不再铺满整个地平线。
 *
 * 用户定版："冰山显然不可能在城市里，要和城市分离。"
 * 上一版城市 3.1 屏宽、钉在世界中央，等于说"你在哪儿，城市就在哪儿"——
 * 那是一条无限长的海岸线，于是"海"和"城"从来没有真正分开过。
 * 现在城是**一段**：左边是海，右边是岸，中间那条线是这条命的分界。
 */
export const CITY_LAT0 = 1.02;

/** 城市贴图宽度（屏）。只要盖住"世界右边界 + 半屏"就够了，多出来的部分是白烘。 */
const CITY_W_SCREEN = 1.45;

/** 四种垃圾的长宽比。瓶子是竖长的，泡沫块是横宽的 —— 形状不同才像"杂"。 */
const LITTER_SHAPE = {
  bag:    { w: 1.00, h: 1.00 },
  bottle: { w: 0.52, h: 1.10 },
  can:    { w: 0.62, h: 0.86 },
  foam:   { w: 0.94, h: 0.76 },
};

/** 两条界线的深度。海面界以上能呼吸，深渊界以下船看不见你。 */
/** 出水之后的重力（深度/秒²）。太小会飘，太大就跃不起来。 */
const GRAV = 3.4;
/** 空气阻力：只作用在出水的那一段。 */
const AIR = 0.55;
/** 水的托举（深度/秒）。不参与受力，只让"松手之后"目标自己慢慢上漂。 */
const BUOY_DRIFT = 0.02;

/**
 * 跃出水面的一次冲量（深度/秒）。
 *
 * 【用户 2026-11-24】"跃出海面太灵敏了……而且跃这个动作太生硬，玩得很鬼畜"。
 * 上一版 1.25 配上升 2.0 的重力，理论最高点 0.39 —— 可 MIN_DEPTH 只到 0.22，
 * 于是它每次都会**撞上无形的天花板**：弹到最高处被硬停，然后直直掉下来。
 * 这就是"鬼畜"的来源：不是画得不好，是物理上撞墙。
 *
 * 0.93 让最高点正好落在 0.216（0.93² / (2×2.0)），刚好在海面线之上、不进天花板。
 * 上升 0.46 秒 + 顶点悬停（见 move 里的 hang）+ 下落 0.32 秒 ≈ 0.9 秒滞空。
 */
const JUMP_VMAX = 0.93;

const SURFACE_D = 0.14;
const ABYSS_D = 0.62;

/** 玩家能达到的最大深度。最后一个同类在 1.18 —— 永远差一截。 */
const MAX_DEPTH = 1.0;
/**
 * 最小深度是负数：水面之上。
 * 「我时而跃出海面」不是修辞 —— 玩家真的能把头探出去，看见月亮、海平线、
 * 远处的船和灯。这是这一关唯一"抬头"的时刻，也是氧气唯一能回满的地方。
 */
// 跃出水面的最高点。
// 0.13 那版为了治"悬空"收得太狠，结果连"离开"的判定（depth < -0.20）都到不了，
// 海面等于被封死 —— 玩家按到手指发酸也只能把头顶出来。
// 0.22 是量出来的：水面线在 0.28h，0.22 深度抬升 0.44h，整条鲸都在水面之上、
// 天空还剩一半，既读得出"跃出去了"，又不会像在楼顶飞。
const MIN_DEPTH = -0.22;
/**
 * 「跃」本身不设门槛 —— 鲸想上去就上去。
 *
 * 鱼缸不是物理的。水面没有盖子，玩家随时能把头探出去看月亮。
 * 真正把他按在水下的是代价：每一次破水都会被看见，而海面上全是船。
 * 所以这里只留一个极浅的皮（0.018），用来判断"身体出水了没有"，
 * 不做任何阻挡 —— 难的是猎杀，不是动作。
 */
const SURFACE_SKIN = 0.018;

/**
 * 一口气的长度（秒）。
 *
 * 用户定版：固定 30 秒，而且**只有把头探出水面才算换气** ——
 * 停在 0.10 那种"贴着水面"的位置不再回气。海面因此从"背景"变成
 * 一个必须真的抵达的地点：你得把整个头送出去。
 *
 * 这个数字是全关的节拍器，改它等于改整局的长度。
 */
const OXY_SEC = 30;

/**
 * 同伴回应要多久。
 *
 * 【用户 2026-11-24】"同伴互动不限先后……靠近自动回应，6s 完成"。
 * 上一版 0.7 秒就接上了 —— 那读作"碰到就自动捡起"，不是"有谁回应了我"。
 * 6 秒是一次**合唱**的长度：它先开口，你接上去，两个声音叠在一起，
 * 然后才多出一个音。玩家要做的事只有一件：别走开。
 *
 * 走开不清零，只按 0.6/s 回落 —— 折返能接上，但来回蹭不会更快。
 */
const MATE_RESP = 6.0;

/**
 * 血条。环境本身在杀它 —— 这是这一版新加的第二条命。
 *
 *   钩子   持续扣（挂住期间每秒 ~0.045），慢，但会一直拽着你
 *   塑料   一次一截（0.075），并且尾巴多缠一圈
 *   核废水 一次一截（0.13），并且从头部开始变异
 *
 * 为什么要有血条：上一版只有氧气一条命，玩家分不清"我快死了"和
 * "我快没气了"—— 两种完全不同的危险被压成同一个数字。现在分开了：
 * 氧气管"回不回得去"，血管"还撑不撑得住"。氧气还可以靠上浮解决，
 * 血不会自己回来。
 */
// 用户定版：血量再厚三倍（v1.0.74 上线后实拍反馈"死得太快"）。
// 改的是**上限**而不是伤害 —— 伤害数值是按"机器人硬闯 10 秒掉 74%"标定的，
// 把它当成"这套环境有多毒"的刻度保留，那么玩家能扛多久就只剩血条长度一个旋钮。
// 3 倍之后同样的硬闯 10 秒掉 25%，一趟完整下潜能挨住，硬闯仍然会死。
// 【用户 2026-12-07】"血量改为之前的一半" —— 3 → 1.5，硬闯 10 秒回到约 50%。
const HP_MAX = 1.5;
const DMG_HOOK = 0.030;   // 每秒（挂钩状态）
const DMG_PLASTIC = 0.055;
const DMG_OUTFALL = 0.10;

/**
 * 歌词的七段。**现在不是"七段深度"，是七个时刻。**
 *
 * 【用户 2026-12-07】把歌词从"潜到某个深度就换一段"改成"发生了什么就唱什么"：
 * 进游戏、第一次下潜、游到沉船、第一次带血跃出水面、被鱼钩划伤、在冰山附近跃出。
 * 深度只是触发条件之一，不再是叙事本身 —— 玩家不该为了听下一句歌去凑深度。
 *
 *   d      旧版深度（保留给 F2 / F7 这两条"下潜到某处"的时刻）
 *   mate   这一段有没有同类（null = 白跑）
 *   name   段名（HUD 顶部 / 歌词副标题）
 *   line   歌词原句
 */
export const SEA_STRATA = [
  {
    // F1 刚进入游戏时。第一只不再放在正中央：它在左边的静海里。
    d: 0.00, mate: [0.16, -1.35],
    name: '海洋静谧依旧',
    line: '我用背鳍裁开起伏的褶皱',
  },
  {
    // F2 第一次下潜到 0.20（用户没有改这一条）。
    d: 0.20, mate: [0.34, -2.55],
    name: '乳白色蜉蝣',
    line: '它竟不会腐朽　总是陪我徜徉渐暖的洋流',
  },
  {
    // F3 游到沉船附近时。
    d: 0.38, mate: [0.52, -0.30],
    name: '是那沉没的舰',
    line: '唱贪婪的盛宴　唱宝藏的航线',
  },
  {
    // F4 首次流血且跃出海面时。
    d: 0.54, mate: [0.68, 0.60],
    name: '血引来了海鸥',
    line: '我在漏网之后　留下了伤口',
  },
  {
    // F5 被鱼钩划伤时。
    d: 0.70, mate: [0.84, 1.60],
    name: '当泛滥的鱼钩',
    line: '让所有变稀有　海上谁领唱满载而去的歌',
  },
  {
    // F6 在冰山附近跃出时。
    d: 0.84, mate: [0.96, 2.50],
    name: '看疯狂的实验',
    line: '看冰山在崩裂　看沥青在蔓延',
  },
  {
    // F7 下潜到 0.92（用户没有改这一条）。最后一段没有同类。
    d: 0.94, mate: null,
    name: '珊瑚在海底蜿蜒',
    line: '我看见　最美丽的花园',
  },
];

/**
 * 跃出海面时的两句（用户 2026-12-07 新增）。
 * 触发条件一样，交替着用 —— 所以它不在 SEA_STRATA 里：
 * 它没有同伴、没有深度，只是"你把头探出去"这件事的两句回声。
 */
const SURFACE_VERSES = [
  { name: '月光无声弹奏', line: '我深情地唱着听不见的歌' },
  { name: '那无尽的夜', line: '那盏灯塔在忽明忽灭' },
];

/** 海底废墟宫殿旁那颗珍珠。游到附近时唱这一句。 */
const PALACE_VERSE = { name: '那沉睡的宫殿', line: '若交出海底项链，我们能不能幸免。' };

/**
 * 神圣结局的六句（用户 2026-12-07）。
 *
 * 只有集齐六个音再死才会出现：海一点点变清、塑料/钩/网/沉船一件件消失，
 * 这六句按顺序浮出来，血字样式。它是"死"的另一种写法 ——
 * 不是被这片海弄死，是把自己还给它。
 */
const SACRED_LINES = [
  // 【用户 2026-12-07】"删除「唱给归来的舰」「唱给满星的夜」这两句"。
  // 这两句是上一版按"排到最前"加进来的，现在整段删掉，八句 → 六句。
  '唱给沉没的舰',
  '唱给无尽的夜',
  '唱给这世界在慢慢下潜',
  '唱给成真的寓言',
  '唱给书里的图鉴',
  '我听见　你无声的永别',
];

/** 兼容旧引用：外部只拿它当"一共有几段"。 */
export const SEA_WAVES = SEA_STRATA;

export class SeaGame {
  constructor(renderer, audio, whaleArt) {
    this.R = renderer;
    this.sea = audio;
    this.art = whaleArt;
    this.reset();
  }

  reset() {
    this.mode = 'play';      // play | vision | endA | endB
    this.t = 0;
    // waveT 是历史名字，渲染层和旧的实体绘制都还在读它。它就是"世界时间"。
    this.waveT = 0;
    this.depth = 0.02;
    this.aimDepth = 0.02;
    this.lat = 0;
    this.aimLat = 0;
    // 镜头横向中心。和 lat 分开：lat 是鲸，camLat 是镜头 ——
    // 两者之间隔一个死区，所以"游出去"才会有距离感。
    this.camLat = 0;
    this.vD = 0;
    this.vL = 0;
    this.oxy = 1;
    // 换气的迟滞开关：见 _breath 的注释（停在 0.00 时气条会反复）
    this._airOn = false;
    // 献祭换来的那一口气是"灌"进来的，不是啪一下满格（见 _breath 顶部）
    this._oxyFill = 0;
    this.exposure = 0;
    this.held = false;
    this.heldT = 0;
    this.singing = false;
    this.singT = 0;
    this.echo = 0;
    this.mate = null;        // 最近的那一只：方向提示用
    this._mateNear = null;   // 贴着的那一只：只有它能让 HUD 显示"一起唱"
    this.mates = [];
    // 六只从第一帧起就在海里（用户定版："同伴固定位置，一直显示"）。
    // 这个字段留作"还有几只没被回应"的闸门，现在恒等于总数 —— 谁都不挡。
    this._activeMate = 6;
    this.kit = [];
    this.endT = 0;
    this.dark = 0;
    this.surfaceT = 0;
    this.breathFlash = 0;
    this.wallHit = 0;
    this.wallX = 0;
    this.bump = 0;
    this.splash = 0;
    // 跃出水面：breach 是"刚破水"的那一下（0→1，1.2 秒退完），
    // drops 是随身体腾空的水珠。用户 2026-11-24："跃这个动作要加动画"。
    this.breach = 0;
    this.drops = [];
    // 起手 0.8 秒不接跳跃：这一条是给"一进入游戏它自己一直跳"擦屁股的。
    // 真正的病根在 pullOut（见 move），但开局留一拍也顺手挡掉所有残留状态。
    this._landCd = 0.8;
    // 想出水：**只有玩家把手指推到水面以上**才为 true。
    // 上一版拿 aimDepth 的绝对值当条件（<=0.04），而它开局就是 0.02 ——
    // 于是第一帧就满足、落水 0.6 秒后又满足，鲸自己贴着海面无限跳。
    // 意图必须来自输入，不能来自状态的巧合。
    this.pullOut = false;
    this._upFrom = null;   // 这一趟上浮是从多深开始的（决定能不能跃出水面）
    this.hint = '';
    // ---- 歌词时刻（用户 2026-12-07）----
    // 不再是"深度段"，是"这一下发生了什么"。verse 是当前这一句，
    // verseSeq 每次换词自增（前端靠它判断该不该改字），verseT 是它还剩几秒。
    this.verse = null;
    this.verseSeq = 0;
    this.verseT = 0;
    this.verseBlood = false;
    this._cueDone = {};        // 每个事件只唱一次
    this._surfaceFlip = 0;     // 跃出海面两句交替
    this._verseCd = 0;
    this._breached = false;    // 这一帧刚破水
    this._hookCut = false;     // 刚被鱼钩划伤
    this._lastNearCue = null;
    // ---- 神圣结局（集齐六个音之后死）----
    this.sacred = false;
    this.sacredT = 0;
    this.clearK = 0;           // 世界被洗干净的程度 0→1
    this._sacredIdx = -1;
    // 【用户 2026-12-07】集齐六个音之后**不是立刻死**：它开始快速失血，
    // 边框轻轻闪，给 6 秒缓冲。血只出不进，流干才沉下去。
    this.doom = false;
    this._doomRate = 0;
    // 献祭：整局只有一件东西可以丢
    this.necklace = true;
    this.sacrificeT = 0;
    this.sacrificing = false;
    this.codex = [];          // 图鉴：每回应一只记一页
    this.lost = 0;            // 交给海的那一些（项链、来不及的）
    this.dives = 0;           // 换过几次气。上浮不是失败，但也不是免费的
    // 歌本来就缺音：开局只有一个音，找回一只多一个。
    // 六只同类 + 自己那个音 = 七个音。整局唯一"变大"的数字。
    this.voices = 1;
    this._motifIn = 0;
    this.lastT = 0;
    this.endedAt = 0;
    // 幻象花园：结局不是黑屏，是"我看见 最美丽的花园"
    this.visionT = 0;
    this.visionK = 0;
    this.blood = [];           // 血雾：受伤的证据，海鸥看的方向
    this.hasBled = false;      // 这一局流过血没有（歌词 F4 的条件，和 scars 无关）
    // ---- 伤：环境留在它身上的东西，一条都消不掉 ----
    // 这三样不是特效，是"你被这片海改造过"的账本。它们跟着鲸体走，
    // 玩家每次下潜都能看见自己上一次贪心留下的代价。
    this.hp = HP_MAX;          // 血条：钩子持续、塑料/核废水一次
    this.hpMax = HP_MAX;       // 上限（调试参数按比例换算要用它）
    // ---- 污染：0~1 的连续量，不再是"换一次气跳一档" ----
    // 用户实拍："鲸鱼的污染程度太快了，过渡也不明显"。
    // 上一版 stage = dives + (深不深)，murk = stage/4 —— 换两次气海水就黑一半，
    // 而且两次换气之间**一点变化都没有**，读作"卡住了"。
    // 现在只有一个连续的水位线：进了什么脏东西就涨一点，涨多少写在每个来源里。
    // 身上的脏、水色的暗、伤痕的数量全部从它长出来，所以永远是渐变的。
    this.soil = 0;             // 0 = 干净，1 = 它已经是这片海的一部分
    this._soilStage = 0;       // 上一帧的档位，用来播"又暗了一档"的提示
    this.scars = 0;            // 血痕：只有鱼钩会在皮上开口子（最多 9）
    this.mut = 0;              // 核污染变异：0~3，从头部往后长
    this.plasticRings = 0;     // 尾巴上的塑料袋：0~4 圈
    this.wraps = [];           // 塑料袋被带走那一下翻起来的水花
    this.hooked = 0;           // 挂钩中：0~1，用来画被拽住的姿态
    this.dmgFlash = 0;         // 受伤闪红（HUD 用）
    this.deadReason = '';      // 'hp' | 'oxy'
    this.sinkT = 0;            // 沉底演出计时
    this.sinkDrop = 0;         // 沉底时鲸在屏幕上下坠的量（屏）
    // 翻肚皮：0 = 活着，1 = 完全翻过来（180°）。它只演一次，所以直接读进度。
    this.deadRoll = 0;
    this.hurtCd = 0;           // 一次伤害的共用冷却，防止贴着钩子每帧结算
    this.maxDepth = 0;
    this.rnd = mulberry32(4021);
    this.gulls = [];
    this.fish = [];
    this._litter = null;
    this._coral = {};
    this._buildWorld();
    this._seedFish();
  }

  /**
   * 一根水柱，一次性生成到底。
   *
   * 没有"进入下一层"这种切换：所有东西都按世界深度钉死，游到哪就看见哪。
   * 玩家看见的是一条连续变坏的路 —— 上面是丝绸一样的蓝，下面是塑料、钩子、
   * 沉船、拖网、油污，最后什么都没有。
   */
  _buildWorld() {
    const rnd = this.rnd;

    // ---- 同类：歌词的七段里，有六段有回应。0.58 那一段故意是空的 ----
    this.mates = [];
    SEA_STRATA.forEach((S, i) => {
      if (!S.mate) return;
      this.mates.push({
        idx: i,
        // order = 第几只被听见。六只按深度顺序依次出场：
        // 回应完一只，下一只才存在（不是同时摆在海里让你挑）。
        order: this.mates.length,
        depth: S.mate[0],
        lat: S.mate[1],
        lat0: S.mate[1],
        drift: 0,
        found: false,
        foundT: 0,          // 刚找到的那 1.2 秒说"停下回应"，之后说"正在回应"
        resp: 0,
        nextCall: 1.2 + rnd() * 2.6,
        glow: 0,
      });
    });

    const out = [];

    // =====================================================================
    //  世界横向分三段（lat -3 ~ 3，三屏宽）。分法不是"三个副本"，
    //  是歌词自己的走向：先是静的，再是被人碰过的，最后是被拿空的。
    //
    //    左区 -3 ~ -1   静海     藏蓝丝绸 / 月光 / 鱼群 / 乳白色蜉蝣 / 渐暖的洋流
    //    中区 -1 ~  1   猎场     沉没的舰 / 灯塔 / 血 / 海鸥 / 网 / 钩 / 船
    //    右区  1 ~  3   废墟     冰山 / 沥青 / 实验 / 宫殿 / 盛宴 / 枪械 / 图鉴 / 花园
    //
    //  一屏装不下的不是"东西"，是这三段之间的差别。以前它们叠在一起，
    //  玩家看到的是一锅杂烩；现在游过去，才能看见海是怎么一段段坏掉的。
    // =====================================================================

    // 「总是陪我徜徉渐暖的洋流」—— 唯一会替你走路的东西。不伤人，只是不问。
    // 三条都在左区：那是"暖"的地方。洋流现在带横向范围（wLat），
    // 不再是一整屏的亮带 —— 一屏的亮带在三屏的世界里就是三条横线。
    out.push({ type: 'current', d: 0.09, h: 0.15, dir: 1, sp: 0.10, ph: rnd() * TAU, lat: -2.35, wLat: 1.40 });
    out.push({ type: 'current', d: 0.37, h: 0.18, dir: -1, sp: 0.13, ph: rnd() * TAU, lat: -1.75, wLat: 1.55 });
    out.push({ type: 'current', d: 0.67, h: 0.13, dir: 1, sp: 0.07, ph: rnd() * TAU, lat: -2.55, wLat: 1.10 });

    // 「像乳白色蜉蝣　它竟不会腐朽」—— 左区最多，越往右越少。
    // 它们不是"收集物"，是浮游生物的形状：白、轻、成群、永不腐烂。
    const kinds = ['bag', 'bottle', 'foam', 'can', 'bag', 'bottle', 'foam', 'can'];
    for (let i = 0; i < kinds.length; i++) {
      const k = i / (kinds.length - 1);
      // 5 块在静海，2 块在猎场，1 块被冲到废墟 —— 垃圾也是会走的
      const lat = i < 5
        ? -2.75 + rnd() * 1.55
        : (i < 7 ? -0.85 + rnd() * 1.6 : 1.55 + rnd() * 1.1);
      out.push({
        type: 'plastic',
        kind: kinds[i],
        depth: 0.26 + k * 0.64 + (rnd() - 0.5) * 0.04,
        lat,
        r: 0.075 + rnd() * 0.05,
        ph: rnd() * TAU,
        hit: 0,
      });
    }

    // 「是那沉没的舰」—— 中区，海床上最完整的一件人类的东西。
    out.push({ type: 'wreck', depth: 0.62, lat: 0.05 });
    // 「是那盏灯塔在忽明忽灭」—— 在岸上，中区偏右，是全图唯一的坐标。
    out.push({ type: 'lighthouse', lat: 0.78, d: 0.52, ph: 1.2, on: true, k: 1 });

    // 「当泛滥的鱼钩」—— 从 0.14 开始，中区最密，右区也有几枚。
    // 左区一枚都没有：静海里不该有钩子。
    for (let i = 0; i < 15; i++) {
      const k = i / 14;
      out.push({
        type: 'hook',
        lat: i < 11 ? -0.95 + rnd() * 1.9 : 1.15 + rnd() * 1.7,
        depth: 0.14 + k * 0.44 + (rnd() - 0.5) * 0.03,
        ph: rnd() * TAU,
        sp: 0.5 + rnd() * 0.5,
        hit: 0,
      });
    }

    // 「血引来了海鸥」：它们只在有血的地方出现，见 _gull
    out.push({ type: 'gull' });

    // 「海上谁领唱满载而去的歌」—— 船队只在海面上，从不下来。
    // 现在它们铺满三屏：越往右越密（越"满载"）。
    for (let i = 0; i < 7; i++) {
      out.push({
        type: 'fleet',
        lat: -2.75 + (i + 0.5) * (5.5 / 7) + (rnd() - 0.5) * 0.14,
        scale: 0.5 + rnd() * 0.75,
        ph: rnd() * TAU,
      });
    }

    // =====================================================================
    // 「网」：墙。用户第二次定版："渔网再多一点，广一点。"
    //
    // 上一版两张（0.72 / 0.34 宽），在三屏世界里等于"游一屏撞一次网"。
    // 现在七张，分两类 —— 这个分类不是为了数量，是因为它们在物理上本来就不一样：
    //
    //   a) 浮网（top 缺省）：上缘挂在海面，从水面垂下来只挡到 bottom。
    //      它是**换气路上的墙** —— 想探头，先找网洞。5 张，中间留着换气的口子。
    //      口子是刻意的：气只能从没网的地方换，网才读作"回家路上的墙"。
    //
    //   b) 沉网 / 幽灵网（带 top）：被人丢在海里、自己往下沉的那一张。
    //      它不挡换气（你从它上面就能探头），挡的是**横着游**。
    //      这是这首歌里最该有的一件垃圾：渔网是海里最多的塑料，
    //      而且它不会烂，会一直飘着，一直抓。
    // =====================================================================
    // 【用户 2026-11-24】"渔网不要有漏洞" —— torn 字段已删，网不再挖洞。
    out.push({ type: 'net', lat: -1.95, w: 0.62, bottom: 0.058, ph: 2.4, hit: 0 });
    out.push({ type: 'net', lat: -0.62, w: 0.94, bottom: 0.108, ph: 1.9, hit: 0 });
    out.push({ type: 'net', lat: 0.56, w: 0.50, bottom: 0.150, ph: 4.4, hit: 0 });
    out.push({ type: 'net', lat: 1.52, w: 0.76, bottom: 0.074, ph: 5.6, hit: 0 });
    // 沉网：三张，都在中水层，横着挡住整条游路
    out.push({ type: 'net', lat: -2.55, w: 0.72, top: 0.240, bottom: 0.440, ph: 0.7, hit: 0 });
    out.push({ type: 'net', lat: 0.06, w: 0.82, top: 0.285, bottom: 0.500, ph: 3.1, hit: 0 });
    out.push({ type: 'net', lat: 2.15, w: 0.66, top: 0.500, bottom: 0.700, ph: 5.0, hit: 0 });

    // 「看沥青在蔓延」—— 右区的水面那一层已经不能换气了。
    out.push({ type: 'slick', top: -0.04, bottom: 0.05, ph: rnd() * TAU, lat: 2.05, wLat: 1.75 });

    // =====================================================================
    // 「看冰山在崩裂」—— 用户定版："冰山显然不可能在城市里，要和城市分离，
    // 而且要有空间距离感。"
    //
    // 上一版把它塞在城市天际线的一个缺口里（缺口是专门为它留的）——
    // 那等于说"城边上有座冰山"，现实里不可能，画面上也读作"楼后面放了块石头"。
    // 现在它被搬到**最左边那片没有人的海上**：离最近的岸 2.6 个 lat，
    // 中间隔着整片猎场。玩家要看它，得先游过沉船、网、钩，
    // 然后海突然安静下来，远处有个白色的东西在响。
    //
    // 距离感靠三件事，缺一件都会变成"贴在海平线上的贴纸"：
    //   ① 小（0.26 屏宽，比城市任何一栋楼都小）
    //   ② 淡（颜色向天色收敛，对比度压到最低）
    //   ③ 慢（视差 0.82 —— 镜头横移时它移动得比近处慢，这就是"远"）
    // =====================================================================
    out.push({ type: 'berg', lat: -1.98, w: 0.30, ph: rnd() * TAU, far: 1 });
    // 「高楼大厦车水马龙」—— 城市是**右区的一段海岸线**，不是整条地平线。
    // 它从 CITY_LAT0 开始，到世界右边界之外结束（见 drawEntities 里的锚点）。
    out.push({ type: 'city', ph: rnd() * TAU });

    // 「看疯狂的实验」—— 核工厂。用户："现在空间足够，把核工厂做出来。"
    // 它立在城市最右端：双曲线冷却塔 + 反应堆穹顶 + 三根排水管。
    // 排污口(outfall)就在它的排水管正下方 —— 以前排污口是孤零零的一股水，
    // 现在它有来源了：上面是那座厂，下面是它的水。
    out.push({ type: 'nplant', lat: 2.62 });
    out.push({ type: 'outfall', lat: 2.30 });

    // 声呐：船在找鲸。不伤人，但让你被找到。中区。
    out.push({ type: 'sonar', t: 6, gap: 8 });

    // ---- 深渊：让人害怕，但它很美（用户定版）----
    // 发光水母：深渊里唯一会**动**的光。中区偏右到右区，7 只。
    for (let i = 0; i < 7; i++) {
      out.push({
        type: 'jelly',
        depth: 0.55 + (i / 6) * 0.50 + (rnd() - 0.5) * 0.03,
        lat: i < 2 ? -0.35 + rnd() * 1.0 : 1.15 + rnd() * 1.75,
        r: 0.050 + rnd() * 0.042,
        ph: rnd() * TAU,
        sp: 0.32 + rnd() * 0.46,
        cold: i % 2,          // 冷白 / 淡紫，交替换，别让七只是一只复制七遍
      });
    }

    // =====================================================================
    //  补：歌词里有、之前一屏装不下所以没做的场景
    //
    //  都是**意象**，不是插画：
    //    「又在鱼缸里面」   → 世界两端的玻璃（tank，画在最外侧，撞上去才看清）
    //    「那沉睡的宫殿」   → 被珊瑚吞掉一半的石柱，不是童话城堡
    //    「唱贪婪的盛宴」   → 吃剩的骨与壳堆成的小丘，旁边是人的餐具
    //    「唱宝藏的航线」   → 沙上一条被光走过的航迹，不是宝箱
    //    「这肆虐的枪械」   → 插在沙里的一排鱼叉，锈了，像墓碑
    //    「看疯狂的实验」   → 一排标本罐，泡着这片海以后的形状
    //    「唱给书里的图鉴」 → 一本泡开的书，页上是鲸的线描图，墨正在散
    // =====================================================================
    out.push({ type: 'tank' });
    out.push({ type: 'palace', lat: 2.10 });
    // 【用户 2026-12-07】"在海底深渊的废墟宫殿附近新增一个极其漂亮的珍珠沉在海底"。
    // 它不参与玩法，是这一关最后一处"还值得看一眼"的东西 ——
    // 深度 1.06 正好落在海床上沿（BED_D = 1.17），玩家在 1.00 的极限处能贴着它。
    out.push({ type: 'pearl', lat: 2.34, depth: 1.06, ph: rnd() * TAU });
    out.push({ type: 'feast', lat: 1.42 });
    out.push({ type: 'route', lat: 1.02, lat2: 2.62 });
    out.push({ type: 'harpoon', lat: 2.72 });
    out.push({ type: 'lab', lat: 1.92, depth: 0.68 });
    out.push({ type: 'book', lat: 1.62, depth: 1.135 });

    this.kit = out;
    // 歌词时刻要反复问"沉船 / 珍珠 / 冰山在哪"。一次找好，别每帧扫 64 件。
    this._wreckEnt = out.find((t) => t.type === 'wreck') || null;
    this._pearlEnt = out.find((t) => t.type === 'pearl') || null;
    this._bergEnt = out.find((t) => t.type === 'berg') || null;
  }

  /** 「鱼群翩翩舞动」——它们不参与玩法，但水里有没有活物是两回事。 */
  _seedFish() {
    this.fish = [];
    for (let i = 0; i < 26; i++) {
      // 16 条在静海（左边），7 条在中区，3 条被冲到废墟。
      // 这个分布就是"越往右越空"：不是靠一句旁白，是靠数得出来的鱼。
      const lat = i < 16
        ? -3.0 + this.rnd() * 2.05
        : (i < 23 ? -0.85 + this.rnd() * 1.85 : 1.05 + this.rnd() * 1.6);
      this.fish.push({
        lat,
        depth: 0.04 + this.rnd() * 0.60,
        vlat: 0,
        vdepth: 0,
        ph: this.rnd() * TAU,
        sp: 0.5 + this.rnd() * 0.9,
        size: 0.5 + this.rnd() * 0.8,
      });
    }
  }

  /**
   * 生命密度：随**玩家所在深度**变，不是随关卡。
   * 浅处满海是活的，深处一条鱼都没有 —— 玩家每往下 0.1，
   * 周围就少一点东西。这不是提示，是"万物正在被消灭"的体感。
   */
  get life() {
    // 神圣结局：海被洗干净，生命密度跟着回来 ——
    // 海雪、浮游生物、光柱都是读这一条，所以"海活了"不是一句旁白。
    if (this.sacred) return clamp(0.08 + this.clearK * 0.92, 0.08, 1);
    return clamp(1 - this.depth * 0.92, 0.08, 1);
  }

  /**
   * 世界阶段（0~4）。**这是这一关真正的进度条。**
   *
   * 上一版是 `dives + (有没有潜过 0.6)`：换一次气跳一档，换两次气海就黑了一半，
   * 而两次换气之间完全不动。用户实拍两句："污染程度太快了""过渡也不明显" ——
   * 说的是同一件事：这个数字是**阶梯**，不是水位。
   *
   * 现在档位从连续的 `soil` 换算：涨的是污染，档只是把它切成四段方便叙述
   * （船更多、灯更亮、冰山开始崩、车灯出现）。同一档之内水色/身上的脏
   * 也在变，所以画面上永远有东西在动，而不是"卡在某一档等着跳"。
   */
  get stage() {
    // 神圣结局里海被洗干净：档位跟着 clearK 退回 0。
    return Math.min(4, Math.floor(this.soil * (1 - this.clearK) * 4.4));
  }

  /**
   * 浑浊度（0~1）：水从藏蓝丝绸变成褐绿的汤。
   * 神圣结局里它跟着 clearK 一起退干净 —— 不是换一张水色贴图，
   * 是这一局攒下来的脏真的被洗掉了。
   */
  get murk() {
    return clamp(this.soil * (1 - this.clearK), 0, 1);
  }

  /**
   * 神圣度 0~1（用户 2026-12-07 晚："不仅消失还要反光变实，要神圣圣洁一点"）。
   *
   * 它和海是两条线：clearK 是"海被洗干净"，holy 是"它自己变了"。
   * 让 holy 比 clearK 晚一点起（0.12 的延迟）：先看见水在清，
   * 再看见它跟着变实、背上起反光 —— 顺序反了就成了"它一变，海才变"。
   *
   * 渲染层只读这一个数：伤痕淡出、深处雾化退掉、高光与轮廓光叠上去
   * （见 sea-whale.js 的 draw）。普通局里它恒为 0，不参与任何计算。
   */
  get holy() {
    return clamp((this.clearK - 0.12) / 0.88, 0, 1);
  }

  /** 珊瑚的健康度：1 = 彩色家园，0 = 白骨。幻象时强制回到 1。 */
  get coralHealth() {
    return this.visionK > 0 ? Math.max(1 - this.murk, this.visionK) : 1 - this.murk;
  }

  /** 当前深度落在哪一段（旧接口，只给调试/兼容用；歌词已经改成事件驱动）。 */
  get cur() {
    let out = SEA_STRATA[0];
    for (const S of SEA_STRATA) if (this.depth >= S.d - 0.03) out = S;
    return out;
  }

  /**
   * 换一句词。verseSeq 自增是给 DOM 用的：前端只认序号，
   * 不猜"段名有没有变"（同名歌词也会重播）。
   */
  _say(v, t = 3.4, blood = false) {
    if (!v) return;
    this.verse = v;
    this.verseSeq += 1;
    this.verseT = t;
    this.verseBlood = blood;
    this.strataFlash = 1;
  }

  /**
   * 歌词时刻（用户 2026-12-07 定版）。
   *
   * 七段歌词 + 跃出海面的两句 + 宫殿珍珠，全部由"发生了什么"触发：
   *   F1 刚进入游戏　　F2 第一次下潜到 0.20　　F3 游到沉船附近
   *   F4 首次带血跃出　F5 被鱼钩划伤　　　　F6 在冰山附近跃出
   *   F7 下潜到 0.92　　+ 每次跃出海面（两句交替）
   *
   * 每个事件只唱一次（_cueDone）；只有跃出海面的两句可以反复出现，
   * 因为它本来就是"每一次呼吸"的回声。带 2.4 秒冷却，防止贴着水面连跳刷屏。
   */
  _verseCues(dt) {
    this._verseCd = Math.max(0, this._verseCd - dt);
    if (this.mode !== 'play') return;

    // F1 刚进入游戏时。13 秒是给开场任务卡留的：卡片收起来之后它还得在。
    if (!this._cueDone.start) {
      this._cueDone.start = 1;
      this._say(SEA_STRATA[0], 13.0);
    }
    // F2 第一次下潜到 0.20
    if (!this._cueDone.deep && this.depth >= 0.20) {
      this._cueDone.deep = 1;
      this._say(SEA_STRATA[1]);
    }
    // F3 游到沉船附近时
    const wreck = this._wreckEnt;
    if (!this._cueDone.wreck && wreck
        && Math.abs(this.lat - wreck.lat) < 0.95
        && Math.abs(this.depth - wreck.depth) < 0.24) {
      this._cueDone.wreck = 1;
      this._say(SEA_STRATA[2], 4.0);
    }
    // F7 下潜到 0.92
    if (!this._cueDone.abyss && this.depth >= 0.92) {
      this._cueDone.abyss = 1;
      this._say(SEA_STRATA[6], 4.0);
    }
    // 宫殿珍珠：游到废墟宫殿旁那颗珍珠附近
    const pearl = this._pearlEnt;
    if (!this._cueDone.palace && pearl
        && Math.abs(this.lat - pearl.lat) < 0.62
        && this.depth > 0.84) {
      this._cueDone.palace = 1;
      this._say(PALACE_VERSE, 4.6);
    }
    // F5 被鱼钩划伤时（_kit 里打上标记，这里统一播）
    if (this._hookCut) {
      this._hookCut = false;
      if (!this._cueDone.hook) {
        this._cueDone.hook = 1;
        this._say(SEA_STRATA[4], 4.0);
      }
    }
    // 跃出海面：F4 / F6 优先，其余交给交替的两句
    if (this._breached) {
      this._breached = false;
      const berg = this._bergEnt;
      if (!this._cueDone.bleedSurface && this.hasBled) {
        this._cueDone.bleedSurface = 1;
        this._say(SEA_STRATA[3], 4.0);
      } else if (!this._cueDone.bergSurface && berg
          && Math.abs(this.lat - berg.lat) < 0.95) {
        this._cueDone.bergSurface = 1;
        this._say(SEA_STRATA[5], 4.0);
      } else if (this._verseCd <= 0) {
        this._verseCd = 2.4;
        this._say(SURFACE_VERSES[this._surfaceFlip++ % SURFACE_VERSES.length], 3.0);
      }
    }
  }

  // ---------------------------------------------------------
  //  输入
  // ---------------------------------------------------------

  down(x, y) {
    this.held = true;
    this.heldT = 0;
    this._pt = { x, y };
    // 这一次按下之后手指走了多远。献祭要求"停在珍珠前"，
    // 普通下潜的长按不该把项链交出去（用户 2026-12-07 报的"氧气突然补满"就是它）。
    this._pressMove = 0;
  }

  move(x, y) {
    if (!this.held || !this._pt) return;
    const w = this.R.w;
    const h = this.R.h;
    const dx = x - this._pt.x;
    const dy = y - this._pt.y;
    this._pressMove = (this._pressMove || 0) + Math.hypot(dx, dy);
    this._pt.x = x;
    this._pt.y = y;
    // 用户定版：**手指往下滑 = 往下潜**（上一版是反的，手指向下反而上浮）。
    // 这不是口味问题 —— 手往下走、身体往下走，是唯一不用想的映射。
    // 手只能指到水面为止：跃出水面是**冲上去的**，不是被手指拖上去的。
    const raw = this.aimDepth + (dy / h) * 1.25;
    // 「我要出水」是一个**动作**，不是一个位置：
    // 手指把目标推过水面（raw < 0 被钳到 0）的那一下才算数。
    // 上一版用 aimDepth <= 0.04 当条件，而它开局就是 0.02 —— 鲸会在海面自己跳，
    // 而且因为落水冷却只有 0.6 秒，它会一直跳。这一行是那件事的唯一正解。
    // 【用户 2026-11-24】"很多时候只是想在海平面附近逛一下，直接就跳出去了"。
    // 上一版 raw <= 0.004 就等于"我要出去"—— 手指刚碰到水面就判跃，
    // 于是"贴着海面游"变成了"一直在跳"。
    // 现在必须把目标**明确推到水面之上 0.05**（约 17 CSS px 的一段上划）才算意图；
    // 只是指到水面（raw≈0）不再触发。
    // 还有一条同样重要：**只在身体已经贴着水面时才上膛**。
    // 从 0.5 深一路拖上来，手指一定会划过水面之上（raw < -0.05）——
    // 但那是"我要换气"，不是"我要飞出去"。所以上膛要求
    //  ① 身体在 0.18 以内　② 不再处于高速上升（vD > -0.35）。
    // 于是它变成两个动作：先浮上来停住，再往上一推 —— 这才是"跃"。
    if (dy < 0 && raw <= -0.05 && this.depth < 0.18 && this.vD > -0.35) this.pullOut = true;
    if (dy > 0) this.pullOut = false;
    this.aimDepth = clamp(raw, 0, MAX_DEPTH);
    const nl = this.aimLat + (dx / w) * 2.1;
    // 隐形边界：撞上去会被水推回来，不是硬停。硬停读作"bug"，推回读作"墙"。
    // 世界现在有三屏宽，这堵"墙"在最外侧 —— 玩家要游很久才会撞到，
    // 撞到之后看见的是鱼缸玻璃（见 drawEntities 的 tank）。
    if (Math.abs(nl) > WORLD_HALF) {
      this.wallHit = 1;
      this.wallX = Math.sign(nl);
      this.aimLat = Math.sign(nl) * WORLD_HALF;
    } else {
      this.aimLat = nl;
    }
  }

  up() {
    this.held = false;
    this.heldT = 0;
    this.pullOut = false;
    this.singing = false;
    this.singT = 0;
    this.sacrificing = false;
    this.sacrificeT = 0;
  }

  // ---------------------------------------------------------
  //  每帧
  // ---------------------------------------------------------

  update(dt) {
    this.t += dt;
    this.waveT = this.t;
    // 歌词计时：所有模式共用（神圣结局的六句也走这一条）
    this.verseT = Math.max(0, this.verseT - dt);

    // ---- 六个音齐了：它在失血，流干就沉下去 ----
    // 【用户 2026-12-07】"不要直接死亡，持续快速掉血，边框轻微闪烁提醒，
    // 给 5s 以上缓冲失血而死"。所以这里不是倒计时到点即死，是**真的在掉血**：
    // 玩家还能游、还能躲钩子，但血只出不进。速率按"当前血量 / 6 秒"算，
    // 满血和残血都是同一段告别，不会出现刚集齐就秒死。
    if (this.mode === 'play' && this.doom) {
      this.hp = Math.max(0, this.hp - this._doomRate * dt);
      if (this.hp <= 0) {
        this._die('hp');
        return;
      }
    }

    // ---- 神圣结局：集齐六个音之后死 ----
    // 【用户 2026-12-07】"同样进入死亡结局，但更加神圣"。
    // 和普通沉底的区别不是文案，是**世界在它沉下去的过程中被洗干净**：
    // 塑料、鱼钩、渔网、沉船一件件消失，海水从褐绿回到藏蓝，
    // 六句血字按顺序浮出来。它比普通结局长，因为这一段是"还"不是"死"。
    if (this.mode === 'sacred') {
      this.sacredT += dt;
      this.sinkT = this.sacredT;
      const k = clamp((this.sacredT - 0.4) / 1.4, 0, 1);
      // 缓慢沉底：比普通死亡慢一倍多，身体是"落"下去的，不是被拽下去的
      this.depth += (0.985 - this.depth) * Math.min(0.9, dt * 0.42 * k);
      this.aimDepth = this.depth;
      this.vD = lerp(this.vD, 0.10, Math.min(1, dt * 1.6));
      this.sinkDrop = Math.min(0.09, this.sinkDrop + dt * 0.012 * k);
      // 翻转也慢：4.2 秒翻完一圈（普通死亡 1.4 秒）
      this.deadRoll = clamp((this.sacredT - 0.6) / 4.2, 0, 1);
      // 世界被洗干净：12 秒推到 1 —— 六句词唱完时海刚好清到底，
      // 清洗和歌词是两条同步的线，不是"先洗完再唱"。
      this.clearK = clamp((this.sacredT - 0.8) / 12.0, 0, 1);
      this.visionK = Math.max(this.visionK, this.clearK * 0.96);
      // 【用户 2026-12-07 晚，推翻当天早些时候那一版】
      // "算了，还是消失好了。不仅消失还要反光变实，要神圣圣洁一点。"
      // 所以身上的脏、病灶、尾上的塑料袋照旧退掉；血痕不是计数能渐变的，
      // 交给渲染层按 holy 把整层伤痕淡出（见 sea-whale.js 的 draw）。
      // 水色（murk）、档位（stage）、排污羽流本来就各自乘了 (1-clearK)，
      // 两条线（海 / 它自己）现在是同步清的。
      this.soil = lerp(this.soil, 0, Math.min(1, dt * 0.9));
      this._derivedMarks();
      // 尾巴上的塑料袋一圈圈松开
      this.plasticRings = Math.max(0, Math.round(this.plasticRings * (1 - this.clearK)));
      // 鱼群回来：这片海最后是活的
      if (this.sacredT > 1.4 && this.fish.length < 30) {
        this.fish.push({
          lat: this.lat + (this.rnd() - 0.5) * 1.1,
          depth: clamp(this.depth + (this.rnd() - 0.5) * 0.30, 0.55, 1.02),
          vlat: 0, vdepth: 0, ph: this.rnd() * TAU,
          sp: 0.5 + this.rnd() * 0.7, size: 0.5 + this.rnd() * 0.7,
        });
      }
      this._fish(dt);
      for (const b of this.blood) {
        b.x += b.vx * dt * 0.4;
        b.y += b.vy * dt * 0.4;
        b.life -= dt * 0.12;
      }
      this.blood = this.blood.filter((b) => b.life > 0);
      // 六句血字：1.0 秒后开始，每 1.9 秒一句
      const lead = 1.0;
      const step = 1.9;
      const idx = Math.floor((this.sacredT - lead) / step);
      if (idx >= 0 && idx < SACRED_LINES.length && idx !== this._sacredIdx) {
        this._sacredIdx = idx;
        this._say({ name: '', line: SACRED_LINES[idx] }, step + 0.3, true);
      }
      if (this.sacredT > lead + SACRED_LINES.length * step + 0.6) {
        this.mode = 'endB';
        this.endT = 0;
        this.verseT = 0;
        this.dark = 0;
        // 伤痕在画面上早就淡到 0 了（holy=1），这里把计数也归零：
        // 结局页那一帧起，它身上不该再有任何"这片海留下的账"。
        this.scars = 0;
        this.plasticRings = 0;
        this._endFade();
      }
      return;
    }

    // ---- 沉底：死法变了，收尾也变了 ----
    // 上一版死了是直接切到"幻象"，画面一跳 —— 玩家看到的是"游戏结束了"，
    // 不是"它沉下去了"。用户要的是**缓缓沉入海底**：身体还在往下飘，
    // 光一点点回来，珊瑚从黑里亮起来，最后才是那座花园。
    // 这段时间不判任何玩法，只演这一件事。
    if (this.mode === 'sinking') {
      this.sinkT += dt;
      // 先停一拍再往下：刚死的那半秒它还在抽动，不该立刻匀速下坠
      const k = clamp((this.sinkT - 0.35) / 0.9, 0, 1);
      // 指数靠近海床，不用匀速 —— 水越深越慢，这是水阻的样子
      // 停在地面线之上一点：沉到底不是“埋进去”，是“落在礁盘上”
      const target = 0.985;
      // 0.62 → 0.90 → 1.35：从最浅处死掉也能在 3 秒内落到礁盘上。
      // 上一版最坏要 6 秒多才见底，加上后面的花园，玩家要干等十几秒。
      // 沉底之后还有 3 秒的海底停留（见下面的 vision），所以这一段必须短。
      this.depth += (target - this.depth) * Math.min(0.9, dt * 1.35 * k);
      this.aimDepth = this.depth;
      this.vD = lerp(this.vD, 0.12, Math.min(1, dt * 2.2));
      // 身体沉下去：屏幕上往下掉 0.30 屏，人看着它落到礁盘上
      // 0.16 → 0.09：用户要的是"沉到珊瑚**底下**"。
      // 珊瑚带在 0.45~0.62h，鲸的基准位置是 0.53h，落 0.09 屏 → 中心 0.62h，
      // 身体中段正好被珊瑚枝穿过（鲸画在珊瑚之后，见 whaleBehind）。
      // 0.16 的时候它跑到礁盘下面去了，只能看见"鲸在珊瑚下方"，不是"埋在珊瑚里"。
      this.sinkDrop = Math.min(0.09, this.sinkDrop + dt * 0.020 * k);
      // 翻肚皮：沉了半拍之后开始翻，1.4 秒翻完一圈（0.55 → 1.95 秒）。
      // 上一版 0.9 起、2.2 秒，而落底大约在 3.0 秒 —— 还没翻完就到海底了，
      // 玩家看到的是"侧着砸在珊瑚上"。现在它在触底之前就翻好，肚皮朝上漂着落下去。
      this.deadRoll = clamp((this.sinkT - 0.55) / 1.4, 0, 1);
      // 花园渐入：跟下沉同步，不是沉到底才开灯
      this.visionK = Math.max(this.visionK, clamp((this.sinkT - 0.6) / 3.0, 0, 1) * 0.98);
      // 幻象里的鱼群提前回来（真实鱼群在深处几乎没有，这里正好用"回来"表达）
      if (this.fish.length < 22 && this.sinkT > 1.4) {
        this.fish.push({
          lat: this.lat + (this.rnd() - 0.5) * 0.9,
          // 围绕鲸现在的位置，不是"0.55~1.0 的带"：
          // 相机在 0.98 时，0.55 深度投影到屏幕是 -0.6h —— 全在画面外，
          // 于是"鱼群绕着你转"这句词配上的是空画面。
          depth: clamp(this.depth + (this.rnd() - 0.5) * 0.26, 0.55, 1.02),
          vlat: 0, vdepth: 0, ph: this.rnd() * TAU,
          sp: 0.5 + this.rnd() * 0.7, size: 0.5 + this.rnd() * 0.7,
        });
      }
      this._fish(dt);
      // 血还在往外散：它已经不动了，只有血在动
      for (const b of this.blood) {
        b.x += b.vx * dt * 0.4;
        b.y += b.vy * dt * 0.4;
        b.life -= dt * 0.12;
      }
      this.blood = this.blood.filter((b) => b.life > 0);
      // 沉到底（或演够了）→ **在海底停 3 秒**，然后才出文字。
      // 用户定版："沉底后三秒出来"。上一版是 8.4 秒的幻象，加上下沉，
      // 玩家要等十几秒才看见那句话 —— 那不是余韵，是卡住了。
      if (this.depth > 0.955 || this.sinkT > 5.5) {
        this.mode = 'vision';
        this.visionT = 0;
        this.visionK = 1;
        this.sea.motif({ vol: 0.07 });
      }
      return;
    }

    // ---- 幻象花园：氧气归零不是黑屏，是死前看见的那一版海 ----
    // 「珊瑚在海底蜿蜒　我看见 最美丽的花园」：它只出现在结束的路上。
    // 下沉段就已经点亮，这里**只停 3 秒**，然后交给出字（endB）。
    // 用户 2026-11-24："沉底后三秒出来"。
    if (this.mode === 'vision') {
      this.visionT += dt;
      // 花园已经亮着（下沉段就点亮了），这里只保持，不再二次渐入。
      this.visionK = Math.max(this.visionK, 0.98);
      // 幻象里鱼群回来了，绕着你转 —— 和第一层一模一样
      if (this.visionT < 1.6 && this.fish.length < 28) {
        this.fish.push({
          lat: this.lat + (this.rnd() - 0.5) * 0.9,
          depth: clamp(this.depth + (this.rnd() - 0.5) * 0.34, 0.55, 1.02),
          vlat: 0, vdepth: 0, ph: this.rnd() * TAU,
          sp: 0.6 + this.rnd() * 0.8, size: 0.5 + this.rnd() * 0.8,
        });
      }
      this._fish(dt);
      // 3 秒：够看清珊瑚和鱼群，不够到"怎么还没结束"。
      if (this.visionT > 3.0) {
        this.mode = 'endB';
        // 不把花园关灯。用户定版："文字出现的时候，背景正好是在海底，
        // 然后珊瑚发光，水母游动"。上一版这里 visionK 归零 ——
        // 字一出来画面就掉回一片黑水，等于把花园收走了。
        this.visionK = 0.82;
        this._endFade();
      }
      return;
    }

    if (this.mode === 'endA' || this.mode === 'endB') {
      this.endT += dt;
      if (this.mode === 'endB') {
        // 文字出现在**海底**：鲸不再往上游。
        // 上一版把 aimDepth 拉到 0.72，花园退到画面上半，字压在黑水里 ——
        // 那时候"珊瑚在海底蜿蜒"只是句歌词，画面上没有。
        // 神圣结局不该压那么黑：海已经洗干净了，珊瑚要亮着。
        // 普通结局 0.28，神圣 0.14 —— 这不是数值微调，是"死"和"还"的区别。
        this.dark = Math.min(this.sacred ? 0.14 : 0.28, this.dark + dt * 0.10);
        this.depth = lerp(this.depth, 0.985, Math.min(1, dt * 1.6));
        this.aimDepth = this.depth;
        // 珊瑚亮着、水母还在游：花园不是布景，是它最后看见的地方
        this.visionK = 0.80 + Math.sin(this.t * 0.55) * 0.06;
        this._fish(dt);
      }
      this.echo = Math.max(0, this.echo - dt / 1.3);
      return;
    }

    this.echo = Math.max(0, this.echo - dt / 1.3);
    this.breathFlash = Math.max(0, this.breathFlash - dt * 1.4);
    this.hurtCd = Math.max(0, this.hurtCd - dt);
    this.dmgFlash = Math.max(0, this.dmgFlash - dt * 1.6);
    // 挂钩是"当前状态"，不是事件：离开钩子它就松开，不需要单独收尾
    this.hooked = Math.max(0, this.hooked - dt * 3.2);
    // 血雾：散开、变淡、往上飘。它不伤害任何人，只是标记你
    for (const b of this.blood) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vx *= 0.985;
      b.life -= dt * 0.34;
    }
    this.blood = this.blood.filter((b) => b.life > 0);
    // 绕上来的塑料碎片：被水卷着往鲸身上收，一秒多一点就没了
    for (const p of this.wraps) {
      if (p.ring) { p.life -= dt * 1.5; continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= dt * 0.85;
    }
    this.wraps = this.wraps.filter((p) => p.life > 0);
    // 污染：身上的脏按帧结算一次（伤痕与病灶都从它换算，见 _derivedMarks）
    this._derivedMarks();
    // 档位变了就说一句。不说的话，玩家只觉得"好像暗了一点"，
    // 说不清是哪一步变的 —— 这句话是给那次变化一个名字。
    if (this.stage !== this._soilStage) {
      if (this.stage > this._soilStage && this.stage > 0) {
        this.hint = ['', '水比刚才浑了。', '海水里全是垃圾。', '冰山在融化。', '这似废墟的海面。'][this.stage] || this.hint;
      }
      this._soilStage = this.stage;
    }
    this.wallHit = Math.max(0, this.wallHit - dt * 1.8);
    this.bump = Math.max(0, this.bump - dt * 1.5);
    this.splash = Math.max(0, this.splash - dt * 1.9);
    this.breach = Math.max(0, this.breach - dt * 0.85);
    for (const d of this.drops) {
      d.vd += 2.4 * dt;
      d.lat += d.vlat * dt;
      d.depth += d.vd * dt;
      d.life -= dt * 0.62;
    }
    this.drops = this.drops.filter((d) => d.life > 0 && d.depth < 0.16);
    this.strataFlash = Math.max(0, (this.strataFlash || 0) - dt * 0.8);
    if (this.held) this.heldT += dt;
    this.singing = this.held && this.heldT > 0.3;

    this._move(dt);
    this._breath(dt);
    this._sing(dt);
    this._sacrifice(dt);
    this._mate(dt);
    this._fish(dt);
    this._gull(dt);
    this._kit(dt);

    if (this.depth > this.maxDepth) this.maxDepth = this.depth;

    // 回应之后，把整首歌放一遍。用计时器而不是 setTimeout：
    // 页面一停，它也跟着停，不会在后台响一声。
    if (this._motifIn > 0) {
      this._motifIn -= dt;
      if (this._motifIn <= 0) this.sea.motif({ vol: 0.055 });
    }

    // 歌词时刻：进游戏 / 下潜 / 沉船 / 带血跃出 / 鱼钩 / 冰山 / 宫殿珍珠。
    // 旧版是"跨过某一段深度就换词"，现在是"发生了什么就唱什么"。
    this._verseCues(dt);

    // 收手：**跃出水面**并停住。
    // 现在"跃"是一次真正的抛物线（按到底 → 冲出去 → 落回来），一次滞空只有
    // 半秒左右，所以判定不能要求"连续 2.4 秒都在水面之上"——那永远攒不满。
    // 改成"在水面之上的时间累加，落水后缓慢回落"：按住不放，跳三四次就能走。
    // 六只都能回应了（用户定版：不再有一只故意藏在 1.18），
    // 所以"能走"的门槛就是全部找完 —— codex.length 现在会到 6。
    const canLeave = this.codex.length >= this.mates.length;
    if (canLeave && this.depth < -0.10) {
      this.surfaceT += dt;
      if (this.surfaceT > 1.2) this._end('A');
    } else {
      this.surfaceT = Math.max(0, this.surfaceT - dt * 0.8);
    }

    // 终局：能找的都找到了，你也下到了自己的极限 1.00 ——
    // 最后一个在 1.18，永远差那一点。这不是"失败"，是"你到了"。
    // 没有这个判定，玩家会在底部无限循环换气，游戏没有终点。
    if (this.codex.length >= this.mates.length && this.depth > 0.97) {
      this.lastT += dt;
      if (this.lastT > 3.2) this._end('B');
    } else {
      this.lastT = 0;
    }

    // 两条命，两种死法，同一个结尾：气断了 / 血尽了。
    // 分开报，是因为玩家得知道自己死在哪一条上 —— 下一局才知道该躲什么。
    if (this.oxy <= 0) {
      this.oxy = 0;
      this._die('oxy');
    } else if (this.hp <= 0) {
      this.hp = 0;
      this._die('hp');
    }
  }

  /**
   * 受伤。所有伤害都必须走这里。
   *
   * 作用有三个，缺一个都会让"环境在伤害它"变成一句空话：
   *   1) 扣血（血条是玩家唯一能读到的"还有没有下一趟"）
   *   2) 留下一道血痕（永久，跟着身体走）—— **只有鱼钩走这一条**，
   *      塑料和核废水进来时显式 `scar: false`（见下方调用处）
   *   3) 放血（海鸥就是靠这个找到它的）
   */
  _hit(amount, opt = {}) {
    if (this.mode !== 'play' || this.hp <= 0) return;
    if (this.god) return;                              // 调试用：?god=1 关掉伤害
    // 全局冷却：一次触碰会被"钩子 / 塑料 / 羽流"三个判定同时看见，
    // 不拦的话同一秒钟能叠三次，读起来像"莫名其妙掉一大截"。
    if (this.hurtCd > 0) return;
    this.hurtCd = 0.55;
    this.hp = Math.max(0, this.hp - amount);
    // 污染涨得比血慢：默认是伤害的 1.1 倍（塑料 0.05、核废水 0.10 单独写死）。
    // 换算一下：血条掉 1/3（1.0 点）→ 污染 0.9；掉 1/10 → 污染 0.11，刚够裂第一道口子。
    // 用户要的是"慢但不看不见"：一条 0~1 的曲线，任何一个动作都推它一点。
    this.soil = clamp(this.soil + (opt.soil ?? amount * 1.1), 0, 1);
    // 【用户 2026-11-24】"鲸鱼现在的血痕也没有了"。
    // 上一版把血痕**只**挂在 soil 上：第一道口子要污染涨到 0.13，
    // 而一次钩子只推 0.033 —— 玩家被划了三四下，身上还是干净的。
    // 伤是**这一下**留下的，不是"污染攒够了才裂"。所以这里直接记一道。
    // 【用户 2026-11-24】"塑料和废水都是扣血但不出伤痕，只有鱼钩造成伤痕"。
    // 于是 soil 不再参与换算血痕（见 _derivedMarks）：脏是脏，伤是伤，
    // 两个系统从这一版起彻底分开。
    if (opt.scar !== false) this.scars = Math.min(9, this.scars + 1);
    this.dmgFlash = 1;
    if (opt.blood !== false) {
      this.hasBled = true;
      this._bleed();
    }
    this.sea.hull();
    if (this.hp <= 0) this._die('hp');
  }

  /**
   * 把连续的污染量换算成身上**看得见**的东西。
   *
   * 【用户 2026-11-24】"塑料和废水都是扣血但不出伤痕，只有鱼钩造成伤痕"。
   * 所以这里**只管病灶（mut）**，不再从 soil 里长出撕裂口：
   * 血痕的唯一来源是 _hit 里那一下（目前只有鱼钩会传 scar:true）。
   * 脏 ≠ 伤：被废水泡久了会起斑、会变形，但皮不会自己裂开。
   */
  _derivedMarks() {
    const s = this.soil;
    // 3 级病灶：第一级来得早，第三级基本要到"已经不像鲸"的时候
    this.mut = s > 0.74 ? 3 : s > 0.46 ? 2 : s > 0.22 ? 1 : 0;
  }

  /** 放血：28 团 + 原地伤口。原来写在 _leak 里，现在伤害和出血分开了。 */
  _bleed() {
    // 血在水里是**散**的，不是往上冒的一根。
    // 上一版 28 团全挤在 ±0.06 lat 里、vy 又统一朝上，画出来是一根红色光柱 ——
    // 在深渊里看着像激光。现在横向铺开、速度各异、颗粒更小：
    // 它应该像一团慢慢化开的水，不是一束烟。
    for (let i = 0; i < 22; i++) {
      this.blood.push({
        x: this.lat + (this.rnd() - 0.5) * 0.18,
        y: this.depth + (this.rnd() - 0.5) * 0.07,
        vx: (this.rnd() - 0.5) * 0.34 - this.vL * 0.30,
        vy: (this.rnd() - 0.5) * 0.05 + 0.004,
        life: 1,
        r: 1.9 + this.rnd() * 3.2,
      });
    }
    this.blood.push({
      x: this.lat, y: this.depth,
      vx: 0, vy: 0.003, life: 1.6,
      r: 6 + this.rnd() * 3,
    });
  }

  /**
   * 跃出 / 落水时甩出去的水珠。
   *
   * 只存世界坐标（lat / depth），画的时候投影 —— 镜头横移时它们跟着海走，
   * 不会像"贴在屏幕上的一层白点"。生命的最后一段自然变淡、被水面吞掉。
   */
  _drops(n) {
    for (let i = 0; i < n; i++) {
      this.drops.push({
        lat: this.lat + (this.rnd() - 0.5) * 0.12,
        depth: (this.rnd() - 0.5) * 0.02,
        vlat: (this.rnd() - 0.5) * 0.85 + this.vL * 0.5,
        vd: -0.45 - this.rnd() * 0.95,
        life: 1,
        r: 1.1 + this.rnd() * 2.8,
      });
    }
    // 上限：连跳十次不该攒出 200 颗水珠
    if (this.drops.length > 90) this.drops.splice(0, this.drops.length - 90);
  }

  /**
   * 塑料袋被"带走"的那一下。
   *
   * 它不能就这么凭空消失 —— 那读作道具被吞了。要有一瞬间的**位移**：
   * 十几片极薄的碎片被水卷着往鲸身上收，一圈收窄的水环，
   * 然后海里那件东西没有了。玩家看到的是"被拿走了"，不是"被删了"。
   */
  _wrapBurst(lat, depth) {
    // 碎片往鲸的方向收：起点在垃圾原位，终点靠近尾柄，所以速度指向鲸
    const dx = this.lat - lat;
    const dy = this.depth - depth;
    const len = Math.hypot(dx * 1.4, dy) || 1;
    for (let i = 0; i < 12; i++) {
      this.wraps.push({
        x: lat + (this.rnd() - 0.5) * 0.07,
        y: depth + (this.rnd() - 0.5) * 0.035,
        vx: (dx / len) * 0.55 + (this.rnd() - 0.5) * 0.30,
        vy: (dy / len) * 0.42 + (this.rnd() - 0.5) * 0.16,
        life: 1,
        r: 1.1 + this.rnd() * 2.3,
        ph: this.rnd() * TAU,
      });
    }
    this.wraps.push({ ring: 1, x: lat, y: depth, life: 1, r: 0.06 });
  }

  /**
   * 六个音齐了：它开始失血。
   *
   * 【用户 2026-12-07】"不要直接死亡，持续快速掉血，同时边框轻微闪烁提醒，
   * 给 5s 以上缓冲失血而死"。所以这里只点一个开关，不碰 mode ——
   * 玩家还有 6 秒可以游、可以躲，血一直往下掉，掉到 0 才走 _die('hp') → 神圣结局。
   *
   * 速率 = 当前血量 / 6 秒：残血时不会"刚集齐就秒死"，满血时也不会拖过 6 秒。
   */
  _startDoom() {
    if (this.doom || this.mode !== 'play') return;
    this.doom = true;
    this._doomRate = Math.max(0.0001, this.hp / 6.0);
    this.sea.call({ pan: 0, base: 58, dur: 2.6, vol: 0.10, reach: 0.2 });
  }

  /**
   * 进入神圣结局。
   *
   * 【用户 2026-12-07】集齐六个音之后失血而死 → 神圣结局。三条路收敛到这里：
   *   ① 失血流干（主路，见 update 的 doom）
   *   ② 集齐之后又撞死（钩子、塑料、缺氧，见 _die）
   *   ③ 集齐之后自己沉到极限（见 _end('B')）
   * 三条路的画面完全一致：它翻过去、慢慢沉底、海被洗干净、六句歌词。
   */
  _beginSacred() {
    if (this.mode !== 'play') return;
    this.sacred = true;
    this.sacredT = 0;
    this.sinkT = 0;
    this.sinkDrop = 0;
    this.deadRoll = 0;
    this.clearK = 0;
    this._sacredIdx = -1;
    this.doom = false;
    this._doomRate = 0;
    this.hint = '';
    this.held = false;
    this.singing = false;
    this.mode = 'sacred';
  }

  /** 死。不再区分 A/B 入口：两条命断掉都先沉下去，再开花园。 */
  _die(reason) {
    if (this.mode !== 'play') return;
    this.deadReason = reason;
    this.hint = '';
    this.held = false;
    this.singing = false;
    this.doom = false;
    this._doomRate = 0;
    this.sea.call({ pan: 0, base: reason === 'hp' ? 62 : 70, dur: 4.6, vol: 0.12, reach: 0.15 });
    // 集齐六个音之后，任何死法都是神圣结局：同样的"沉底"，
    // 但海会在它沉下去的过程中被洗干净，六句血字依次浮出。
    // 没集齐就是普通沉底，没有这些变化，也没有下一关。
    if (this.codex.length >= this.mates.length) {
      this._beginSacred();
      return;
    }
    this.mode = 'sinking';
    this.sinkT = 0;
    this.sinkDrop = 0;
    this.deadRoll = 0;
  }

  _move(dt) {
    // w 是临界阻尼的刚度。7.2 的时候鲸在水里像块石头：手一划就到头，
    // 根本没有"下潜"这件事。2.6 才有水阻 —— 想停会滑一段，想转向要顶一下，
    // 一层 0.14 的深度要游将近一秒。节奏的一半来自这里。
    // 「我时而跃出海面，我时而脸抚深渊」—— 这两个动作的时间感不一样。
    // 下去是慢的（水压、重量、要看清下面有什么），上来是一跃。
    // 所以刚度不是常数：向上 4.4，向下 2.2。这是节奏里最便宜也最有效的一刀。
    if (this._landCd > 0) this._landCd = Math.max(0, this._landCd - dt);
    const wv = this.aimDepth < this.depth - 0.004 ? 4.4 : 2.2;
    const w = 2.6;
    // 洋流：不直接改位置（那样像指针失灵），改"你想去的那个点"。
    for (const t of this.kit) {
      if (t.type === 'current' && Math.abs(this.depth - t.d) < t.h * 0.5) {
        this.aimLat = clamp(this.aimLat + t.dir * t.sp * dt * 0.55, -WORLD_HALF, WORLD_HALF);
      }
    }
    if (this.depth < 0) {
      // --- 出水之后：弹簧失效，只有空气和重力 ---
      // 上一版没有这一段：鲸可以停在半空里不动（玩家往上拖就停在那儿），
      // 这在物理上说不通，在画面上也直接破功 —— 它看起来像贴纸飘着。
      //
      // 重力分两档：**上去慢、下来快**。这是"跃"和"被扔出去"的区别 ——
      // 上升 2.0 让它有滞空（能看到天空、月亮、城市），下落 4.2 让它砸回水里，
      // 而不是像气球一样飘下来。一个 GRAV 常数做不出这两种感觉。
      // 顶点悬停：速度接近 0 的那一小段把重力打折。
      // 这不是"反物理"，是**读得清**：真正的抛物线顶点一帧就过去了，
      // 玩家只看到"上去、下来"两段直线，读作被弹了一下。
      // 0.55 的折扣让最高点停留约 0.15 秒 —— 够看清月亮，又不至于飘。
      const g = this.vD < 0 ? 2.0 : 4.2;
      const hang = Math.abs(this.vD) < 0.30 ? 0.55 : 1;
      this.vD += g * hang * dt;
      this.vD -= this.vD * AIR * dt;
      this.depth += this.vD * dt;
      if (this.depth <= MIN_DEPTH) {
        // 顶点：不是"悬停"，是这一帧刚好到最高处
        this.depth = MIN_DEPTH;
        if (this.vD < 0) this.vD = 0;
      }
    } else {
      // --- 水里：临界阻尼的弹簧 + 一点点托举 ---
      // 阻尼取 0.94×临界：留一点点过冲，身体会自己"荡"一下 —— 这就是浮力感。
      // 完全临界阻尼（2w）会让鲸像被钉在目标点上，像拖着一个图标。
      //
      // 托举**不能做成常力**。上一版是 `vD -= BUOY*dt`，它和弹簧的
      // `(aim-depth)*w²` 在稳态抵消 → 鲸永远停在比目标浅 0.06 的地方
      // （BUOY/w² = 0.30/4.84）。浅的这一层看不出来，可同伴是钉死深度的，
      // 于是玩家会"贴着它但永远碰不到"—— 上一版不是玩家菜，是物理错了。
      // 现在托举改成"没按住时目标自己慢慢往上漂"：没有稳态误差，
      // 松手还是会浮，但指到哪就到哪。
      this.vD += ((this.aimDepth - this.depth) * wv * wv - this.vD * 2 * wv * 0.94) * dt;
      if (!this.held) this.aimDepth = Math.max(0, this.aimDepth - dt * BUOY_DRIFT);

      // 跃：**玩家把手指推过水面**才给这一下冲量。
      // 为什么不能持续推：水里的阻尼是 2w×0.94 ≈ 8.3/s，3.2 的推力稳定下来
      // 只有 0.39 的速度 —— 连水面都顶不穿（实测最高只到 -0.09）。
      // 冲量绕过了这个死结：一次给到 JUMP_VMAX（0.93），抛物线交给重力。
      // pullOut 用完即清：一次拖动 = 一次跃。按住不放不会变成连跳。
      // 起跳条件收紧三处：手指明确推到水面之上（pullOut）、
      // 身体**就在水面**（0.16 以内，不是从半水下直接弹射）、
      // 而且不是正在下落。上一版 depth<0.60 意味着在 0.6 深的半水里
      // 一划就能窜出水面 —— 那才是"太灵敏"的真正原因。
      if (this.pullOut && this.held && this._landCd <= 0
          && this.aimDepth <= 0.01 && this.depth < 0.16 && this.vD > -0.30) {
        this.vD = -JUMP_VMAX;
        this._landCd = 0.45;
        this.pullOut = false;
        this.breach = 1;
        this._drops(14);
      }
      const before = this.depth;
      this.depth += this.vD * dt;
      if (this.depth < 0) {
        // 破水：这一帧开始交给重力。
        // **跃是一次助跑**：从 0.22 以下冲上来的才给这一下加速，
        // 在浅处点头换气就只是把头顶出去 —— 不然每次呼吸都像被弹射。
        const from = this._upFrom == null ? 0 : this._upFrom;
        if (before >= 0 && from > 0.22 && this.vD < -0.9) this.vD *= 1.06;
        // 出水速度上限：和起跳同一个值 —— 否则"助跑"会把身体重新送上天花板。
        if (this.vD < -JUMP_VMAX) this.vD = -JUMP_VMAX;
        this._upFrom = null;
        this.bump = 1;
        this.breach = 1;
        this._drops(20);
        this.sea.surface();
      }
      if (before >= 0 && this.depth < 0) {
        // 破水：歌词时刻要用它（F4 / F6 / 跃出海面的两句交替）。
        // 放在物理这一层打标记，不直接播 —— 播词统一在 _verseCues 里排队。
        this._breached = true;
      }
      if (before < 0 && this.depth >= 0) {
        // 落回水里：阻力把速度吃掉一半，水花和一声闷响
        this.vD *= 0.55;
        this.splash = 1;
        this._landCd = 0.9;
        this._drops(10);
        this.sea.hull();
      }
    }
    this.depth = clamp(this.depth, MIN_DEPTH, MAX_DEPTH);
    // 记下这一趟上浮的起点：它决定破水时能不能"跃"出去
    if (this.vD < -0.05 && this._upFrom == null && this.depth >= 0) this._upFrom = this.depth;
    if (this.vD > 0.05) this._upFrom = null;

    this.vL += ((this.aimLat - this.lat) * w * w - this.vL * 2 * w) * dt;
    this.lat += this.vL * dt;
    this.lat = clamp(this.lat, -WORLD_HALF, WORLD_HALF);

    // ---- 镜头横向跟随 ----
    // 死区：鲸在屏幕中间 CAM_DEAD 这个范围内时，镜头完全不动 ——
    // 玩家小幅摆动不会让整片海跟着晃（那是最廉价的"晕"）。
    // 只有身体真的游出死区，镜头才开始追，而且追得比身体慢一点：
    // 于是"游出去"这件事在画面上是有重量的，不是瞬移。
    let want = this.camLat;
    const dCam = this.lat - this.camLat;
    if (dCam > CAM_DEAD) want = this.lat - CAM_DEAD;
    else if (dCam < -CAM_DEAD) want = this.lat + CAM_DEAD;
    want = clamp(want, -CAM_MAX, CAM_MAX);
    this.camLat += (want - this.camLat) * Math.min(1, dt * 3.4);
  }

  /** 鱼群：绕着浅处慢慢转，玩家一靠近就散开。深处看不见它们。 */
  _fish(dt) {
    for (const f of this.fish) {
      const dx = this.lat - f.lat;
      const dy = this.depth - f.depth;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.24) {
        f.vlat -= dx * dt * 3.4;
        f.vdepth -= dy * dt * 3.4;
      } else {
        f.vlat += Math.cos(this.waveT * f.sp * 2 + f.ph) * dt * 0.06;
        f.vdepth += Math.sin(this.waveT * f.sp * 1.6 + f.ph) * dt * 0.05;
        f.vdepth += (0.3 - f.depth) * dt * 0.006;
      }
      f.vlat *= 0.98;
      f.vdepth *= 0.98;
      f.lat = clamp(f.lat + f.vlat, -WORLD_HALF - 0.25, WORLD_HALF + 0.25);
      f.depth = clamp(f.depth + f.vdepth, 0.02, 0.72);
    }
  }

  /** 海鸥的数量 = 你的暴露度。它们不咬人，只是证明你被看见了。 */
  _gull(dt) {
    const want = Math.round(clamp(this.exposure - 0.22, 0, 1) * 8);
    while (this.gulls.length < want) {
      this.gulls.push({
        // 海鸥围着**你**：它们是被血引来的，你在哪，它们就在哪片天上
        lat: this.lat + (this.rnd() - 0.5) * 1.7,
        ph: this.rnd() * TAU,
        r: 0.14 + this.rnd() * 0.12,
        sp: 0.5 + this.rnd() * 0.5,
      });
    }
    while (this.gulls.length > want) this.gulls.pop();
    for (const g of this.gulls) g.ph += dt * 0.7 * g.sp;
  }

  /**
   * 双界。这是整关的心脏。
   *
   * 浮出水面（depth < 0）：气在涨，但你在月光下最亮 —— 暴露度跟着涨，
   * 海鸥和船都看得见你。下潜到 ABYSS_D 以下：没人看得见你，
   * 但水压在吃气，而且四周全黑，连同类在哪都只能靠听。
   *
   * 氧气**不重置**。整局只有这一条曲线，所以每一次上浮都是玩家自己做的决定，
   * 而不是"这一关结束，系统给你满上"。
   */
  _breath(dt) {
    // 献祭换来的那口气：1.2 秒灌满，看得见它是怎么回来的。
    // 上一版是 `oxy = 1`，玩家只看到"气条啪一下满了" —— 读作 bug，不是读作交易。
    if (this._oxyFill > 0) {
      const add = Math.min(this._oxyFill, dt * 1.2);
      this.oxy = Math.min(1, this.oxy + add);
      this._oxyFill -= add;
    }
    // 油污**不封住换气**。这一点很关键：海面是整局唯一的补给点，
    // 把它锁死等于让所有人必死。油污的代价是"你在油里最显眼" ——
    // 能呼吸，但每一次呼吸都在被看着。见 _kit 里的 slick 分支。
    const above = this.depth < SURFACE_D;
    // 用户 2026-11-25："在海平面附近但还在海里时氧气不会减少，应该必须跳出海平面才能补充氧气"。
    // 上一版 air 门槛是 0.025，等于贴在水平面下一点点就能回气 —— 玩家学会赖在 0.02 不动，
    // 气不涨也不掉，海面成了免费的呼吸区。现在**只有 depth < 0（头真的出水）才算换气**；
    // 其余深度一律按下面的曲线费气，贴着水面也一样。
    //
    // 【用户 2026-12-07】"开局一直静止不动，氧气条反复" —— 鲸停在 0.00 时，
    // depth 在 0 附近一帧正一帧负，`depth < 0` 于是来回翻：掉两格又跳回去。
    // 改成迟滞：真的跃出去（< -0.015）才进气，浮回 0.02 以上才断气；
    // 中间这段保持上一次的状态，边界上不再抖。
    if (this.depth < -0.015) this._airOn = true;
    else if (this.depth > 0.02) this._airOn = false;
    const air = this._airOn;

    if (above) this.exposure = Math.min(1, this.exposure + dt * 0.34);

    if (air) {
      const wasDeep = this._wasDeep;
      // 回气很快：30 秒的气 0.55 秒回满。探一次头就该走，不该泡在水面
      this.oxy = Math.min(1, this.oxy + dt * 1.85);
      // 从深处第一次冒出水面 = 一次"跃"。给一次呼吸音和一道月光闪。
      if (wasDeep) {
        this.dives += 1;
        // 每潜一趟，身上多一点 —— 0.008 很小，但十趟就不再是干净的鲸。
        // 污染不能只来自"受伤"：那样不受伤的玩家整局都干干净净，
        // 而这首歌说的是"这片海在它身上留证据"，不是"它挨了几下打"。
        this.soil = clamp(this.soil + 0.008, 0, 1);
        this.breathFlash = 1;
        this.sea.breath();
        this.sea.surface();
        if (this.depth < 0) {
          this.bump = 1;
          this.exposure = Math.min(1, this.exposure + 0.30);
        }
      }
      this._wasDeep = false;
    } else {
      // 锁存：只要这一趟真的深过，就记住。不能每帧重算 ——
      // 上浮经过 0.15 的时候它会被算成 false，"跃"于是永远不会被记一次。
      if (this.depth > SURFACE_D + 0.08) this._wasDeep = true;
      let drain = 1 / OXY_SEC;
      if (this.singing) drain *= 1.7;
      // 水压：越深越费气。这是"回不去"唯一诚实的算法 ——
      // 不是有人拦你，是你算一下就知道气不够。
      if (this.depth > ABYSS_D) drain *= 1 + (this.depth - ABYSS_D) * 3.2;
      // 在同类身边耗得慢：它替你分担了一点。这是「为寻一次相拥」的机制写法。
      if (this._nearMate > 0) drain *= 0.66;
      // 浅处不急：第一层是教学，不该被氧气追着跑（但仍然在掉，不会冻住）。
      if (this.depth < 0.26) drain *= 0.55;
      this.oxy -= dt * drain;
      if (this.depth > ABYSS_D) this.exposure = Math.max(0, this.exposure - dt * 0.16);
    }

    if (this.singing) this.exposure = Math.min(1, this.exposure + dt * 0.5);
    else if (!above) this.exposure = Math.max(0, this.exposure - dt * 0.08);
  }

  _sing(dt) {
    if (!this.singing) {
      this.singT = 0;
      return;
    }
    this.singT += dt;
    if (this.singT > 1.15) {
      this.singT = 0;
      this.echo = 1;
      this.sea.echo({ pan: this.lat * 0.5 });
      for (const m of this.mates) if (m.found && !m.answered) m.glow = 1;
    }
    // 回应是**自动**的：停够 6 秒就接上（见 _mate / MATE_RESP）。
    // 唱歌不再加速它 —— 用户要的是"靠近自动回应，6s 完成"，
    // 按得再狠也不该把这个时钟拨快。长按在这游戏里只做两件事：
    // 唱给海听（回声、海鸥）、以及献祭项链。
  }

  /**
   * 它回应了你。
   *
   * 它**不给氧气** —— 气只从海面来，同类不是氧气罐，那样写既不通生理也不通感情。
   * 它给的是一个音：这首歌本来只有三个音，还缺最后那个。
   * 每回应一只，就补上一个。整局唯一的"得到"，是听见的歌越来越完整。
   *
   * 「有谁回应了我被遗忘的歌」——回应这件事本身，就是奖励。
   */
  _answer(m) {
    m.answered = true;
    m.resp = 0;
    this.voices = this.sea.addVoice ? this.sea.addVoice() : Math.min(7, this.voices + 1);
    this.codex.push({ name: SEA_STRATA[m.idx].name, depth: m.depth, voice: this.voices });
    // 【用户 2026-12-07】六个音齐了，它开始失血 —— 不是"再去死一次"。
    // 掉血放在 update 里走，不在这里 setTimeout：暂停、后台、无头都跟着同一套时钟。
    if (this.codex.length >= this.mates.length) this._startDoom();
    // 用户定版："靠近要自动回应" —— 所以这句话不是"你按对了"，
    // 是它自己开口。措辞必须换成它做主语，不然读起来像操作成功的提示。
    this.hint = `它接上了你的第 ${this.voices} 个音。`;
    this.sea.call({
      pan: clamp((m.lat - this.lat) * 0.9, -1, 1),
      base: 96, dur: 3.2, vol: 0.16, reach: 1,
    });
    // 等这一声"回应"响完，再把整首歌从头放一遍 ——
    // 玩家会立刻听出来：它比刚才长了，而且刚才那个缺口补上了。
    this._motifIn = 2.0;
    // 沉下去 = 它不会再唱第二遍。图鉴多一页，海里少一只。
    this.mate = null;

    // 六只**全部**本来就在海里（用户定版："同伴固定位置，一直显示"）。
    // 上一版是"回应完一只，下一只才存在"，所以海图上永远只有一个点 ——
    // 那套在单屏时代是对的，三屏时代它让整片海看起来是空的。
    // 现在都在：玩家游过去看见的不是"下一只"，是"它们本来就在那里"。
    // 回应顺序仍然按 depth 排（见 _mate），但不再阻塞任何一只的可见性。
    this._activeMate = this.mates.length;
  }

  // 同伴的位置是**钉死的**（用户定版）。
  // 上一版每次上浮换气都会把没回应的同类随机挪一段，本意是"你记的方向会作废"，
  // 实际效果是玩家永远背不下来海图 —— 找同伴变成了碰运气，而不是"我记得
  // 0.50 那一层偏左有一只"。现在不挪了：位置固定，听见的方向就是真的。
  // 用户第二次定版：连那点摆动也去掉 —— "出现了位置就不变"。
  // 用户第三次定版：**六只一直显示**，靠近**自动回应**（不再长按）。

  /**
   * 献祭：整局只有一件东西可以交出去 —— 海底项链。
   * 交出去换一次完整的呼吸，代价是图鉴永远少一页。
   */
  _sacrifice(dt) {
    // 【用户 2026-12-07】"在海里快没氧气的时候有时会突然瞬间补满" ——
    // 根因就是这里：原来只要「气少 + 够深 + 按住 1.4 秒」就成立，
    // 而按住下潜是这游戏最常做的动作，于是项链被悄悄交出去、气被瞬间灌满。
    // 现在必须**停在珍珠前面**（宫殿柱脚那颗）并且**手指基本没动**：
    // 它变回一个地点上的仪式，而不是一次普通的下潜。
    const pearl = this.kit.find((t) => t.type === 'pearl');
    const atPearl = !!pearl && Math.abs(this.lat - pearl.lat) < 0.55 && this.depth > 0.72;
    const still = (this._pressMove || 0) < this.R.w * 0.05;
    const can = this.necklace && atPearl && still && this.oxy < 0.22 && this.heldT > 0.3;
    if (!can) {
      this.sacrificeT = Math.max(0, this.sacrificeT - dt * 2);
      return;
    }
    this.sacrificing = this.heldT > 1.4;
    this.sacrificeT = clamp(this.heldT / 1.4, 0, 1);
    if (this.sacrificing) {
      this.necklace = false;
      this.sacrificing = false;
      // 不是啪一下满格：交给 _breath 用 1.2 秒灌进去
      this._oxyFill = 1;
      this.exposure = 0;
      this.lost += 1;
      // 【用户 2026-12-07】删掉"你把它交出去了。它没有回来。"——
      // 交出去这件事不再用一句话解释，交给珍珠旁边那句歌词。
      this.hint = '';
      this.sea.call({ pan: 0, base: 74, dur: 3.4, vol: 0.13, reach: 0.1 });
      this.sea.hull();
    }
  }

  /**
   * 同类：六只**都在海里，从第一帧就在**（用户定版）。
   *
   * 上一版是"回应完一只，下一只才出现"—— 单屏时代这是对的（一屏本来装不下六只），
   * 三屏时代它把整片海变成了空的：玩家游过一整屏，只有一只同类，其余五只在
   * 程序里都还不存在。用户说的"一直显示"就是拆掉这道闸。
   *
   * 回应也从"长按"改成"靠近"（用户定版）：
   * 这首歌里没有一句话是"你必须做对一个手势"，它是"有谁回应了我"。
   * 靠近 = 听见了 = 它自己接上来。玩家的动作变成"游过去"，而不是"按对键"。
   */
  _mate(dt) {
    let best = null;
    let bestD = 9;
    // 正在回应（可以回应）的那一只 —— HUD 和目标行只认它。
    // 和 best 分开：best 是“离你最近的同类”（用来指方向），
    // near 是“你正贴着、正在合唱的那一只”。两件事不是一回事。
    let near = null;
    let nearD = 9;
    this._nearMate = 0;
    for (const m of this.mates) {
      m.glow = Math.max(0, m.glow - dt * 0.8);
      // 位置**钉死**：出现之后它就不动了。
      m.lat = m.lat0;
      if (m.answered) continue;

      const dd = Math.abs(m.depth - this.depth);
      const dl = Math.abs(m.lat - this.lat);
      const dist = Math.hypot(dd * 1.6, dl);
      if (dist < bestD) { bestD = dist; best = m; }

      // 判定框**统一**，而且必须按**屏幕**量，不能按 lat 量。
      // 【用户 2026-11-24】"同伴交互不太灵敏，明明在它旁边也不回应"。
      // SX=0.42：1 lat 只有 0.42 屏宽，上一版 touchL=0.175 ≈ **29px**（390 屏）——
      // 两头各 300px 宽的鲸，中心要几乎重合才算"在它旁边"。这就是不灵敏的全部原因。
      // 现在：横向 0.62 lat ≈ 0.26 屏宽（≈100px），纵向 0.13 ≈ 0.26 屏高，
      // 画面上就是"两条鲸挨在一起"的距离。
      const touch = 0.13;
      const touchL = 0.62;
      if (!m.found && dd < touch && dl < touchL) {
        m.found = true;
        m.foundT = 0;
        m.resp = 0;
        // G3：刚贴上去的那一下说"停下"，1.2 秒后交给 G4"正在回应"。
        // 上一版这两句挤在同一个优先级上，G3 永远被 G4 顶掉 —— 等于没有。
        this.hint = '停下回应同伴的歌声。';
        this.sea.call({ pan: clamp((m.lat - this.lat) * 0.9, -1, 1), base: 132, dur: 1.4, vol: 0.14, reach: 1 });
      }
      if (m.found) {
        m.foundT += dt;
        // 停在它旁边就自己开始合唱，不需要按住 ——
        // 按住在这游戏里是“唱歌”，那是玩家想不想唱的事，不该是条件。
        // 停留判定再放宽 1.6 倍：找到了就一定能接着唱，
        // 不该出现"碰到了、但一动就断"。
        if (dd < touch * 1.6 && dl < touchL * 1.6) {
          this._nearMate = 1;
          // 松手时的"停靠"：不按住的话身体会自己往上漂（BUOY_DRIFT），
          // 6 秒里能漂出判定框 —— 于是"我在它旁边站着"变成"我一直在追它"。
          // 贴着同类时不漂，只轻轻地把它当成浮标。玩家按住时仍然自己控制。
          if (!this.held) this.aimDepth += (m.depth - this.aimDepth) * Math.min(1, dt * 1.2);
          m.resp += dt;
          if (dist < nearD) { nearD = dist; near = m; }
          if (m.resp >= MATE_RESP) this._answer(m);
        } else {
          // 走开了：进度回落，但不清零 —— 折返一次还能接上
          m.resp = Math.max(0, m.resp - dt * 0.6);
        }
      }

      m.nextCall -= dt;
      if (m.nextCall <= 0) {
        m.nextCall = 3.6 + this.rnd() * 2.4;
        // 六只同时在海里 = 六个声源。太远的听不见，也没必要听 ——
        // 全都叫的话，一秒钟能响两声，玩家分不出“哪一声在指路”。
        if (dist > 1.0) { m.nextCall = 1.2; continue; }
        const vol = clamp(0.085 - dist * 0.05, 0.014, 0.085);
        this.sea.call({
          pan: clamp((m.lat - this.lat) * 0.9, -1, 1),
          base: 116 + (1 - clamp(m.depth, 0, 1)) * 48,
          dur: 1.8 + this.rnd() * 0.5,
          vol,
          reach: clamp(1 - dist * 0.45, 0.12, 1),
        });
        m.glow = 0.5;
      }
    }
    // 刚唱完的那一只不算"正在回应"：near 可能在循环里被 _answer 掉了。
    this._mateNear = (near && !near.answered) ? near : null;
    this.mate = this._mateNear || best;
    // G1：同伴就在附近、但还没贴上时，底部说一句"找到它"。
    // 只在刚进入这个距离时播一次；游远了再回来会重新播（不是刷屏）。
    // 1.0 是"一屏之内"的量级：触摸框是 0.62 lat，G1 必须比它大，
    // 否则"找到了"永远先发生，这句话一辈子播不出来。
    if (best && !best.found && bestD < 1.00) {
      if (this._lastNearCue !== best) {
        this._lastNearCue = best;
        this.hint = '同伴在附近，找到它。';
      }
    } else if (bestD > 1.25) {
      this._lastNearCue = null;
    }
  }

  _kit(dt) {
    const px = this.lat;
    const py = this.depth;

    for (const t of this.kit) {
      t.hit = Math.max(0, (t.hit || 0) - dt * 1.6);
      if (t.hurtT > 0) t.hurtT -= dt;

      if (t.type === 'net') {
        // 网是墙：浮网从海面垂到 t.bottom；沉网只在中水层（t.top ~ t.bottom）。
        // 可以从下面绕（浮网），也可以从上面绕（沉网）—— 它只会慢慢收，不会追。
        const open = 0.5 + Math.sin(this.waveT * 0.42 + t.ph) * 0.5;
        const half = t.w * 0.5 * (0.86 + open * 0.14);
        const inX = Math.abs(px - t.lat) < half + 0.08;
        const inY = py < t.bottom && py > (t.top ?? -0.05);
        if (inX && inY) this._leak(t, dt, 0.5);
      } else if (t.type === 'hook') {
        const hx = t.lat + Math.sin(this.waveT * t.sp + t.ph) * 0.055;
        if (Math.abs(px - hx) < 0.07 && Math.abs(py - t.depth) < 0.05) {
          // 钩子不是"刮一下就过"：挂住是**持续**的。
          // 血一直在掉，身体一直被往钩尖拽（aimDepth 被推向上），
          // 而且每隔一秒多真的划破一次 —— 那一下才放血、才留血痕。
          this.hooked = 1;
          if (!this.god) this.hp = Math.max(0, this.hp - dt * DMG_HOOK);
          this.exposure = Math.min(1, this.exposure + dt * 0.42);
          this.aimDepth = clamp(this.aimDepth - dt * 0.12, 0, MAX_DEPTH);
          t.hurtT = (t.hurtT || 0) - dt;
          if (t.hurtT <= 0) {
            t.hurtT = 1.4;
            // 只有"真的划破"那一下才算被鱼钩划伤 —— 挂住不掉血的帧不算。
            // 歌词 F5 读这个标记（见 _verseCues）。
            this._hookCut = true;
            this._hit(0.012);
          }
        }
      } else if (t.type === 'plastic') {
        // 塑料：一次一截血，尾巴多缠一圈，**然后它就不在海里了**。
        // 用户定版："塑料类垃圾被鲸鱼碰到后要消失，因为已经缠绕到鲸鱼身上了。"
        // 这一条比"扣血"重要得多：它不是被撞碎的，是被带走的 ——
        // 海里的垃圾少一件，鲸身上多一圈。整局就是这句话重复八次。
        if (t.dead) continue;
        if (Math.abs(px - t.lat) < t.r + 0.05 && Math.abs(py - t.depth) < t.r + 0.035) {
          this.aimDepth = clamp(this.aimDepth + dt * 0.05, 0, MAX_DEPTH);
          // 只有伤害**真的结算**了，垃圾才消失。否则全局冷却（0.55s）里
          // 撞到的袋子会凭空不见、还不掉血 —— 玩家会觉得"道具被吞了"。
          if ((t.hurtT || 0) <= 0 && this.hurtCd <= 0) {
            t.hurtT = 2.8;
            // 缠绕的一瞬间：它被水带过去，画面上留一小团翻起来的水花
            this._wrapBurst(t.lat, t.depth);
            t.dead = true;
            // 一件垃圾的"脏"是固定的 0.05：八件全撞上也就 0.4，
            // 不到满格的一半 —— 想把自己弄脏，得靠钩子和核废水。
            // 【用户 2026-11-24】"被塑料划一下，鲸身上不应该多一道红痕"。
            // 塑料袋是**缠**上来的，不是刀：它带走一圈尾巴、留一身脏，
            // 但不该在皮上开一道口子。所以这次伤害只记污染，不记血痕。
            this._hit(DMG_PLASTIC, { soil: 0.05, scar: false });
            this.plasticRings = Math.min(5, this.plasticRings + 1);
            this.hint = '塑料缠住了尾巴。';
          }
        }
      } else if (t.type === 'outfall') {
        // 核废水：一股热的、浑的水柱。碰到不是"划伤"，是身体开始不对劲。
        // 判定区比画出来的羽流窄 —— 让玩家"看着像碰到了"才掉血，别冤枉人。
        const inPlume = Math.abs(px - t.lat) < 0.26 && py > 0.06 && py < 0.66;
        if (inPlume && (t.hurtT || 0) <= 0) {
          t.hurtT = 3.0;
          // 核废水是全场最脏的东西：一次 0.10，是塑料袋的两倍。
          // 【用户 2026-11-24】只掉血、只变脏，不在皮上开口子（scar:false）。
          this._hit(DMG_OUTFALL, { soil: 0.10, scar: false });
          this.hint = '这里的水好臭。';
        }
      } else if (t.type === 'slick') {
        if (py < t.bottom && Math.abs(px - t.lat) < t.wLat * 0.5) {
          this.exposure = Math.min(1, this.exposure + dt * 0.16);
          // 油里泡着不扣血 —— 它只是**粘上来**。这是沥青最对的一笔：
          // 它不咬你，它留在你身上。
          this.soil = clamp(this.soil + dt * 0.011, 0, 1);
          if ((t.hintT || 0) <= 0) {
            t.hintT = 9;
            this.hint = '身上沾满了脏污。';
          }
          t.hintT = Math.max(0, (t.hintT || 0) - dt);
        }
      } else if (t.type === 'sonar') {
        t.t -= dt;
        if (t.t <= 0) {
          t.t = t.gap;
          this.sea.sonar({ pan: (this.rnd() * 2 - 1) * 0.55 });
          // 被扫到就是被知道了。没有伤害，只有暴露。
          if (this.depth < 0.55) this.exposure = Math.min(1, this.exposure + 0.2);
        }
      } else if (t.type === 'lighthouse') {
        // 「忽明忽灭」：亮的那一下，光柱扫过你，就是被点名
        const k = Math.sin(this.waveT * 1.55 + t.ph);
        t.on = k > 0.12;
        t.k = clamp(k * 1.35, 0, 1);
        if (t.on && Math.abs(px - t.lat) < 0.35 && Math.abs(py - t.d) < 0.3) {
          this.exposure = Math.min(1, this.exposure + dt * 0.46);
        }
      }
    }
  }

  /**
   * 网：只缠、不割。
   *
   * 上一版它和钩子共用这一条，于是"被网兜住"也会掉血、也会留血痕 ——
   * 可网是绳子，它的问题是**出不去**，不是流血。分开之后规则才说得清：
   *   网     扣气 + 暴露（你被困在浅处，光正照着你）
   *   钩子   扣血（持续）+ 血痕（**唯一**会留伤的东西）
   *   塑料   扣血（一次）+ 尾巴缠一圈，不留伤
   *   核废水 扣血（一次）+ 头部变异，不留伤
   */
  _leak(t, dt, amount) {
    if (t.hit > 0.2) return;
    t.hit = 1.6;
    this.exposure = Math.min(1, this.exposure + amount * 0.5);
    this.oxy = Math.max(0, this.oxy - amount * 0.055);
    this.sea.hull();
  }

  _end(kind) {
    if (this.mode !== 'play') return;
    this.endedAt = this.depth;
    this.endT = 0;
    this.hint = '';
    if (kind === 'A') {
      this.mode = 'endA';
      this.sea.call({ pan: 0, base: 92, dur: 3.4, vol: 0.1, reach: 0.2 });
    } else {
      // 下潜到极限：只有集齐六个音才走得到这里，所以它一定是神圣结局。
      // （没集齐的死亡走 _die → sinking → vision → endB，没有这一段。）
      this._beginSacred();
      this.sea.motif({ vol: 0.07 });
    }
  }

  /** 幻象走完、世界真正暗下去的那一下。 */
  _endFade() {
    this.endT = 0;
    this.sea.call({ pan: 0, base: 92, dur: 3.4, vol: 0.1, reach: 0.2 });
  }

  /** 世界横向坐标 → 屏幕 x。镜头（camLat）在这里唯一生效的地方。 */
  screenX(lat) {
    return this.R.w * (0.5 + (lat - this.camLat) * SX);
  }

  /** 屏幕宽度对应的世界横向宽度：用来把"铺满一屏"的东西换算成世界尺寸。 */
  get viewLat() {
    return 1 / SX;
  }

  /**
   * 海底那颗珍珠（用户 2026-12-07）。
   *
   * 它必须是这一关**最漂亮的一件东西**：不是因为画得大，是因为它是唯一
   * 没有被人碰过的东西 —— 光晕、虹彩、两层高光，全部烘进 256×256 的贴图，
   * 主循环里只 drawImage 一次。主循环不新建渐变对象这条规矩在这里同样成立。
   */
  _pearlTex() {
    if (this._pearl) return this._pearl;
    const S = 256;
    const c = S * 0.5;
    const R = S * 0.26;                 // 珠体半径（贴图里占 0.26 幅）
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    if (!g) return (this._pearl = cv);

    // 1) 外层光晕：从珠缘往外散，最后完全透明
    const halo = g.createRadialGradient(c, c, R * 0.82, c, c, S * 0.5);
    halo.addColorStop(0, 'rgba(255,234,240,0.40)');
    halo.addColorStop(0.34, 'rgba(238,214,255,0.16)');
    halo.addColorStop(0.70, 'rgba(190,220,255,0.06)');
    halo.addColorStop(1, 'rgba(190,220,255,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, S, S);

    // 2) 珠体：光从左上打过来，右下压暗 —— 这一条决定它是"球"还是"圆"
    const body = g.createRadialGradient(c - R * 0.34, c - R * 0.38, R * 0.05, c, c, R);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.22, '#fff8f4');
    body.addColorStop(0.46, '#f7dfe8');
    body.addColorStop(0.68, '#dfbccf');
    body.addColorStop(0.86, '#b291ac');
    body.addColorStop(0.97, '#8e7394');
    body.addColorStop(1, '#7d6585');
    g.fillStyle = body;
    g.beginPath();
    g.arc(c, c, R, 0, TAU);
    g.fill();

    // 3) 右下内阴影：让边缘沉下去（clip 在珠体内，不会糊到光晕上）
    const shade = g.createRadialGradient(c + R * 0.28, c + R * 0.32, R * 0.12, c, c, R);
    shade.addColorStop(0, 'rgba(70,44,82,0)');
    shade.addColorStop(0.58, 'rgba(70,44,82,0)');
    shade.addColorStop(1, 'rgba(52,30,64,0.44)');
    g.save();
    g.beginPath();
    g.arc(c, c, R, 0, TAU);
    g.clip();
    g.fillStyle = shade;
    g.fillRect(0, 0, S, S);
    g.restore();

    // 4) 虹彩：斜向一层粉/金/青，只叠在珠面上（不是整颗换色）
    const iri = g.createLinearGradient(c - R, c - R, c + R, c + R);
    iri.addColorStop(0, 'rgba(255,214,236,0)');
    iri.addColorStop(0.26, 'rgba(255,236,206,0.30)');
    iri.addColorStop(0.48, 'rgba(206,238,255,0.26)');
    iri.addColorStop(0.70, 'rgba(236,212,255,0.26)');
    iri.addColorStop(1, 'rgba(255,255,255,0)');
    g.save();
    g.beginPath();
    g.arc(c, c, R * 0.985, 0, TAU);
    g.clip();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.72;
    g.fillStyle = iri;
    g.fillRect(0, 0, S, S);
    g.restore();

    // 5) 高光：一点硬、一点软。只有这两笔能让它从"粉色圆"变成"珠子"
    g.fillStyle = 'rgba(255,255,255,0.96)';
    g.beginPath();
    g.ellipse(c - R * 0.38, c - R * 0.44, R * 0.20, R * 0.115, -0.62, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.30)';
    g.beginPath();
    g.ellipse(c - R * 0.20, c - R * 0.28, R * 0.36, R * 0.22, -0.55, 0, TAU);
    g.fill();

    // 6) 底部反光：一条很细的冷弧 —— 珍珠的"润"全在这道边上
    g.strokeStyle = 'rgba(212,240,255,0.46)';
    g.lineWidth = R * 0.055;
    g.beginPath();
    g.arc(c, c, R * 0.84, Math.PI * 0.30, Math.PI * 0.72);
    g.stroke();

    this._pearl = cv;
    return cv;
  }

  /**
   * 海洋垃圾贴图（128×128，每种只烘一次）。
   *
   * 为什么是四种而不是一种：一片水里漂着八个一模一样的白袋子，读起来是
   * "游戏里的一种收集物"，不是"垃圾"。垃圾的本质是杂 —— 袋子、瓶子、
   * 易拉罐、泡沫块，被同一股洋流推着走，谁也不会腐朽。
   *
   * 为什么是贴图：一帧十块，每块一个 createLinearGradient 就是十个新对象，
   * 而路径画法只能画圆润闭合形 —— 那就是"鹅卵石"的由来。
   */
  _litterTex(kind) {
    if (!this._litter) this._litter = {};
    if (this._litter[kind]) return this._litter[kind];
    const S = 128;
    const c = S * 0.5;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const noCtx = !g;
    if (noCtx) return (this._litter[kind] = cv);

    if (kind === 'bottle') {
      // 塑料瓶：肩、颈、盖。竖着漂，被水泡得发灰
      g.fillStyle = 'rgba(226, 238, 232, 0.52)';
      g.beginPath();
      g.roundRect ? g.roundRect(c - 17, c - 6, 34, 56, 7) : g.rect(c - 17, c - 6, 34, 56);
      g.fill();
      // 肩部收窄
      g.beginPath();
      g.moveTo(c - 17, c - 6);
      g.quadraticCurveTo(c - 14, c - 26, c - 7, c - 34);
      g.lineTo(c + 7, c - 34);
      g.quadraticCurveTo(c + 14, c - 26, c + 17, c - 6);
      g.closePath();
      g.fill();
      // 瓶盖
      g.fillStyle = 'rgba(180, 200, 196, 0.62)';
      g.fillRect(c - 8, c - 46, 16, 13);
      // 标签：一条褪色的色带。有标签才看得出是"商品"，也才看得出被丢掉了
      g.fillStyle = 'rgba(120, 168, 186, 0.34)';
      g.fillRect(c - 17, c + 8, 34, 18);
      // 高光
      g.strokeStyle = 'rgba(255, 255, 250, 0.42)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(c - 11, c + 2);
      g.lineTo(c - 11, c + 48);
      g.stroke();
    } else if (kind === 'can') {
      // 易拉罐：一个圆柱，凹进去的腰。它比塑料更"人造"
      g.fillStyle = 'rgba(198, 212, 208, 0.50)';
      g.beginPath();
      g.ellipse(c, c - 30, 16, 5, 0, 0, TAU);
      g.fill();
      g.fillRect(c - 16, c - 30, 32, 60);
      g.beginPath();
      g.ellipse(c, c + 30, 16, 5, 0, 0, TAU);
      g.fill();
      // 腰
      g.fillStyle = 'rgba(150, 172, 174, 0.34)';
      g.fillRect(c - 16, c - 2, 32, 16);
      // 拉环口
      g.fillStyle = 'rgba(96, 116, 122, 0.5)';
      g.beginPath();
      g.ellipse(c, c - 30, 7, 2.6, 0, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(255, 255, 252, 0.34)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(c - 10, c - 24);
      g.lineTo(c - 10, c + 24);
      g.stroke();
    } else if (kind === 'foam') {
      // 泡沫块：不规则、有孔。渔具和包装的碎块，海上最多的一种
      g.fillStyle = 'rgba(240, 242, 232, 0.44)';
      g.beginPath();
      g.moveTo(c - 38, c - 16);
      g.lineTo(c - 20, c - 32);
      g.lineTo(c + 14, c - 28);
      g.lineTo(c + 36, c - 6);
      g.lineTo(c + 26, c + 26);
      g.lineTo(c - 8, c + 32);
      g.lineTo(c - 34, c + 14);
      g.closePath();
      g.fill();
      // 孔洞：这块"看起来能捏碎"，但捏不碎
      g.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 7; i++) {
        const a = i * 2.399;
        const rr = 4 + (i % 3) * 2.6;
        g.beginPath();
        g.arc(c + Math.cos(a) * (8 + i * 3), c + Math.sin(a) * (6 + i * 2.4), rr, 0, TAU);
        g.fill();
      }
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = 'rgba(255, 255, 250, 0.26)';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(c - 34, c + 14);
      g.lineTo(c - 20, c - 32);
      g.stroke();
    } else {
      // 塑料袋（bag）：一块被揉过的、四角不齐的薄片
      g.beginPath();
      g.moveTo(c - 40, c - 20);
      g.quadraticCurveTo(c - 26, c - 44, c + 4, c - 40);
      g.quadraticCurveTo(c + 38, c - 36, c + 42, c - 2);
      g.quadraticCurveTo(c + 46, c + 30, c + 12, c + 40);
      g.quadraticCurveTo(c - 24, c + 50, c - 38, c + 20);
      g.quadraticCurveTo(c - 48, c - 2, c - 40, c - 20);
      g.closePath();
      const gr = g.createLinearGradient(c - 44, c - 44, c + 44, c + 44);
      gr.addColorStop(0, 'rgba(246, 250, 244, 0.62)');
      gr.addColorStop(0.42, 'rgba(206, 220, 216, 0.28)');
      gr.addColorStop(1, 'rgba(250, 253, 247, 0.52)');
      g.fillStyle = gr;
      g.fill();

      g.strokeStyle = 'rgba(255, 255, 252, 0.34)';
      g.lineWidth = 1.6;
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(c - 32, c - 12);
      g.quadraticCurveTo(c - 6, c + 2, c + 22, c - 18);
      g.moveTo(c - 26, c + 18);
      g.quadraticCurveTo(c + 4, c + 6, c + 34, c + 16);
      g.moveTo(c - 4, c - 34);
      g.quadraticCurveTo(c + 2, c - 4, c - 12, c + 26);
      g.stroke();

      g.strokeStyle = 'rgba(244, 250, 244, 0.46)';
      g.lineWidth = 2.4;
      g.beginPath();
      g.ellipse(c - 13, c - 38, 7, 4.4, -0.25, Math.PI * 0.05, Math.PI * 1.55);
      g.stroke();
      g.beginPath();
      g.ellipse(c + 13, c - 36, 7, 4.4, 0.22, Math.PI * 1.45, Math.PI * 2.95);
      g.stroke();

      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.moveTo(c + 20, c + 30);
      g.quadraticCurveTo(c + 36, c + 22, c + 44, c + 38);
      g.lineTo(c + 30, c + 46);
      g.closePath();
      g.fill();
    }

    this._litter[kind] = cv;
    return cv;
  }

  /**
   * 城市天际线（整屏宽，只烘一次）。
   *
   * 为什么烘：一栋楼光窗灯就有几十个矩形，14 栋楼每帧画五百多个 fillRect，
   * 在手机上就是白给的开销。而且楼群本身不动，烟才动 —— 动的留下，不动的烘掉。
   *
   * 形状上是"写字楼 + 工厂"：几栋高的（整列亮着灯的办公楼）、几栋矮的、
   * 中间夹两根烟囱。等宽矮方块是围栏，不是城市。
   */
  _cityTex() {
    // 1.45 屏宽：一段海岸线，不是一个无限长的地平线（见 CITY_LAT0 的注释）。
    // 楼的大小仍按**一屏**做基准，宽度只增加楼的栋数，不把每栋楼拉成一排厂房。
    const w0 = Math.round(this.R.w);
    const W = Math.round(w0 * CITY_W_SCREEN);
    if (this._city && this._cityW === W) return this._city;
    const H = Math.round(this.R.h * 0.125);
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d');
    if (!g) return null;
    const rnd = mulberry32(5309);

    // 楼宽/位置：不等宽、不等距；两栋最高的放在 1/4 与 2/3 处做天际线的骨
    const towers = [];
    let x = -w0 * 0.03;
    while (x < W * 1.02) {
      const bw = w0 * (0.030 + rnd() * 0.045);
      const tall = (towers.length === 4 || towers.length === 10);
      const bh = H * (tall ? 0.86 + rnd() * 0.14 : 0.28 + rnd() * 0.46);
      towers.push({ x, bw, bh, tall });
      x += bw + w0 * (0.004 + rnd() * 0.012);
    }

    for (const t of towers) {
      // 左上角要"散开"：海岸线不该是一刀切开的墙。前 0.06W 只允许矮楼，
      // 再往左就什么都没有 —— 于是城市有一个真正的起点。
      const u = t.x / W;
      if (u < 0.055 && t.bh > H * 0.34) continue;
      // 楼体：接近纯黑，但不是纯黑 —— 城市的夜不是一块剪纸
      g.fillStyle = 'rgba(6,11,16,0.98)';
      g.fillRect(t.x, H - t.bh, t.bw, t.bh);
      // 楼顶的一点边光
      g.fillStyle = 'rgba(90,120,140,0.16)';
      g.fillRect(t.x, H - t.bh, t.bw, 1);

      // 窗灯：成排成列。这是"写字楼"三个字的全部含义 —— 一整片整齐的窗格。
      const cols = Math.max(2, Math.floor(t.bw / (w0 * 0.011)));
      const rows = Math.max(3, Math.floor(t.bh / (H * 0.045)));
      const cw = (t.bw * 0.72) / cols;
      const rh = (t.bh * 0.80) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          // 整列亮 / 整列灭：真实的写字楼是一层一层、一列一列地亮
          const colLit = ((c * 7 + r * 3) % 11) < 5;
          if (!colLit && rnd() > 0.18) continue;
          const a = 0.18 + rnd() * 0.42;
          g.fillStyle = rnd() < 0.12
            ? `rgba(198,224,236,${a * 0.8})`     // 少量冷白（会议室）
            : `rgba(255,206,138,${a})`;          // 多数暖黄
          g.fillRect(
            t.x + t.bw * 0.14 + c * (t.bw * 0.72 / cols),
            H - t.bh + t.bh * 0.10 + r * rh,
            Math.max(1, cw * 0.55), Math.max(1, rh * 0.42)
          );
        }
      }
      // 顶上的航空障碍灯：高的那几栋才有，一闪一闪的东西不适合烘，
      // 这里只画一颗常亮的红点
      if (t.tall) {
        g.fillStyle = 'rgba(255,86,72,0.7)';
        g.beginPath();
        g.arc(t.x + t.bw * 0.5, H - t.bh + 2, 1.4, 0, TAU);
        g.fill();
      }
    }

    // 最下面一条极薄的地面光雾：把楼群和海面接起来，不然楼像浮着
    const fog = g.createLinearGradient(0, H * 0.72, 0, H);
    fog.addColorStop(0, 'rgba(30,54,68,0)');
    fog.addColorStop(1, 'rgba(40,66,82,0.28)');
    g.fillStyle = fog;
    g.fillRect(0, H * 0.72, W, H * 0.28);

    this._city = cv;
    this._cityW = W;
    return cv;
  }

  /**
   * 血雾贴图（64×64，只烘一次）。
   *
   * 上一版直接画实心圆：一帧三十个圆，看起来是一把红石头撒在水里。
   * 水里的血是**散的** —— 中心和边缘都在化开。烘一张径向渐变，
   * 之后每帧只 drawImage，既便宜又对。
   */
  _bloodTex() {
    if (this._blood) return this._blood;
    const S = 64;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    if (!g) return null;
    const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    gr.addColorStop(0, 'rgba(168,30,28,0.92)');
    gr.addColorStop(0.42, 'rgba(140,24,26,0.52)');
    gr.addColorStop(0.76, 'rgba(104,18,24,0.18)');
    gr.addColorStop(1, 'rgba(90,16,22,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
    this._blood = cv;
    return cv;
  }

  /**
   * 核废水羽流（256×512，只烘一次）。
   *
   * 一根管口往海里倒东西，倒出来的不是"一团绿色"，是一条**很长的羽流**：
   * 出管时窄而浓，往下越散越淡，最后混进海水里。
   * 用 26 个由小到大的径向渐变叠出来 —— 烘一次，之后每帧只 drawImage。
   */
  /**
   * 核废水羽流（320×640）。
   *
   * 上一版是 26 团"脏绿"，alpha 0.22、半径 0.06~0.50W —— 画到屏幕上
   * 就是一层若有若无的绿雾，玩家读不出这是"排污"，只觉得水有点脏。
   * 核废水必须有**工业感**：荧光黄绿的核 + 褐绿的浑浊边 + 往下沉的沉积。
   * 颜色是个符号，不是写实：真实核废水是透明的，但透明的东西没人怕。
   */
  _plumeTex() {
    if (this._plume) return this._plume;
    const W = 320;
    const H = 640;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d');
    if (!g) return null;

    // 1) 浑浊的底：越往下越宽、越淡。
    //    摆动从 0.10W 收到 0.05W —— 上一版摆得太厉害，两层一旋转
    //    整根柱子就散成"一片绿水"，读不出"从管口倒下来"这个动作。
    for (let i = 0; i < 30; i++) {
      const k = i / 30;
      const y = H * k * 0.98;
      const x = W * 0.5 - Math.sin(k * 1.6) * W * 0.05 - k * W * 0.03;
      const r = W * (0.09 + k * 0.55);
      const a = 0.30 * (1 - k * 0.55);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(96,112,48,${a})`);
      gr.addColorStop(0.5, `rgba(78,94,42,${a * 0.62})`);
      gr.addColorStop(1, 'rgba(62,76,34,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }

    // 2) 荧光核心：只在前 62% 有，越往下越弱。
    //    这一层是"一眼认出来"的全部依仗 —— 用 additivie 的思路烘死，
    //    画的时候不再开 lighter（少一次大图混合）。
    for (let i = 0; i < 22; i++) {
      const k = i / 22;
      const y = H * k * 0.62;
      const x = W * 0.5 - Math.sin(k * 2.4) * W * 0.07 - k * W * 0.03;
      const r = W * (0.05 + k * 0.26);
      const a = 0.40 * (1 - k * 0.78);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(214,240,96,${a})`);
      gr.addColorStop(0.42, `rgba(170,206,72,${a * 0.55})`);
      gr.addColorStop(1, 'rgba(140,180,60,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }

    // 3) 垂直的丝状流：几道更亮的细条，从管口一直垂下去。
    //    这是"液体"和"雾"的区别 —— 雾是均匀的，液体有流线。
    for (let i = 0; i < 7; i++) {
      const x0 = W * (0.36 + i * 0.045);
      const wob = (i - 3) * W * 0.012;
      g.strokeStyle = `rgba(196,226,82,${0.10 + (i % 3) * 0.05})`;
      g.lineWidth = W * (0.006 + (i % 3) * 0.004);
      g.beginPath();
      g.moveTo(x0, H * 0.02);
      g.quadraticCurveTo(x0 + wob, H * 0.44, x0 + wob * 2.2, H * 0.86);
      g.stroke();
    }

    // 4) 悬浮的颗粒：核废水里有东西在往下掉
    const rnd = mulberry32(31811);
    for (let i = 0; i < 90; i++) {
      const k = rnd();
      const x = W * (0.30 + rnd() * 0.42);
      const y = H * k * 0.92;
      const r = 0.8 + rnd() * 2.2;
      g.fillStyle = `rgba(226,248,140,${0.10 + rnd() * 0.28})`;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }

    this._plume = cv;
    return cv;
  }

  /**
   * 排污口周围的**浑浊云**（512×512，径向）。
   *
   * 「起码靠近海面的水要是浑浊的」—— 一根管子 + 一条羽流不够：
   * 玩家要的是"这一片海被染了"。所以再叠一张大范围的脏水云，
   * 以管口为中心铺到半屏，越远越透明。
   */
  _murkTex() {
    if (this._murkCv) return this._murkCv;
    const S = 512;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    if (!g) return null;
    const cx = S * 0.5;
    const cy = S * 0.44;
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, S * 0.5);
    gr.addColorStop(0, 'rgba(150,176,58,0.50)');
    gr.addColorStop(0.30, 'rgba(124,146,54,0.36)');
    gr.addColorStop(0.62, 'rgba(92,110,46,0.19)');
    gr.addColorStop(1, 'rgba(70,86,40,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
    this._murkCv = cv;
    return cv;
  }

  /**
   * 发光水母（256×256，两种颜色各烘一次）。
   *
   * 深渊里能看见的东西必须自己发光 —— 没有太阳，反射这条路是不存在的。
   * 所以这里不用"半透明的白色伞盖"（那在深蓝背景上会变成一块灰），
   * 而是烘一张**从内向外衰减的光**：中心几乎白，边缘落到 alpha 0。
   * 画的时候用 lighter 叠上去，它才像"亮着"，而不是"被照亮"。
   *
   * 伞盖的形用一个扁椭圆 + 四道内收的弧（水母收伞时的褶）。
   */
  _jellyTex(cold) {
    const key = cold ? 'c' : 'v';
    if (!this._jelly) this._jelly = {};
    if (this._jelly[key]) return this._jelly[key];
    const S = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    if (!g) return null;

    // 伞：一个**扁半球**（不是圆、也不是蘑菇盖）。
    // 上一版把光铺满整张画布，画到屏幕上就是一团发光的蘑菇 ——
    // 水母的形状几乎全在伞缘那条线上，所以这里把精力全放在伞缘。
    const cx = S * 0.5;
    const top = S * 0.20;
    const rx = S * 0.30;
    const ry = S * 0.245;

    // 伞内：越靠顶越亮（光是从伞里透出来的）
    const bell = g.createLinearGradient(0, top, 0, top + ry);
    bell.addColorStop(0, cold ? 'rgba(240,253,255,0.90)' : 'rgba(246,238,255,0.86)');
    bell.addColorStop(0.42, cold ? 'rgba(176,232,250,0.44)' : 'rgba(203,176,246,0.40)');
    bell.addColorStop(0.86, cold ? 'rgba(120,196,226,0.20)' : 'rgba(158,128,212,0.18)');
    bell.addColorStop(1, cold ? 'rgba(110,190,222,0.05)' : 'rgba(150,120,206,0.04)');
    g.fillStyle = bell;
    g.beginPath();
    g.ellipse(cx, top + ry, rx, ry, 0, Math.PI, TAU);
    g.closePath();
    g.fill();

    // 伞缘：整只水母最亮的一笔。没有它，伞和背景糊在一起
    g.strokeStyle = cold ? 'rgba(232,252,255,0.70)' : 'rgba(246,234,255,0.64)';
    g.lineWidth = S * 0.011;
    g.beginPath();
    g.ellipse(cx, top + ry, rx, ry, 0, Math.PI, TAU);
    g.stroke();

    // 放射管：四条，从伞顶往伞缘走
    g.strokeStyle = cold ? 'rgba(214,246,255,0.30)' : 'rgba(230,214,255,0.28)';
    g.lineWidth = S * 0.008;
    for (let i = 1; i <= 4; i++) {
      const k = i / 5;
      const x = cx + (k - 0.5) * 2 * rx * 0.78;
      const yy = top + ry * (0.25 + Math.abs(k - 0.5) * 0.9);
      g.beginPath();
      g.moveTo(cx + (k - 0.5) * 2 * rx * 0.15, top + ry * 0.12);
      g.quadraticCurveTo(x * 0.9 + cx * 0.1, yy, x, top + ry * 0.96);
      g.stroke();
    }

    // 伞心那一点核：很小，但它是活着的证据
    const core = g.createRadialGradient(cx, top + ry * 0.5, 0, cx, top + ry * 0.5, S * 0.10);
    core.addColorStop(0, cold ? 'rgba(255,255,255,0.85)' : 'rgba(255,250,255,0.80)');
    core.addColorStop(1, cold ? 'rgba(180,240,255,0)' : 'rgba(210,180,255,0)');
    g.fillStyle = core;
    g.fillRect(0, 0, S, S);

    this._jelly[key] = cv;
    return cv;
  }

  /**
   * 鲸落骨架（900×360，烘焙一次，按屏宽缩放）。
   *
   * 为什么是"鲸落"而不是随便一堆骨头：这一关讲的是同类。
   * 玩家在 0.90 看见一具很大的、和自己一个形状的骨架，
   * 肋骨之间还长着珊瑚 —— 不需要一句台词，它已经说完了
   * 「它们都在这儿，你也会」。
   *
   * 画法：一条微弯的脊椎 + 一排往下兜的肋骨 + 右侧一个长吻的头骨。
   * 不画细节纹理：深水里只有轮廓，任何"写实"的骨头都会变成雾里的白石头。
   */
  /**
   * 珊瑚礁盘（1024×520，活/白化两版只烘一次）。
   *
   * 上一版是 1024×420，礁盘只在底部压了 18~80px 的一层起伏 ——
   * 画到屏幕上，珊瑚就是"一排插在黑水里的树枝"，底下没有地。
   * 用户说"珊瑚是长在土里的"，这一版把礁盘做成**实体**：
   *   远层小珊瑚剪影（压出纵深）→ 礁体（上缘受光、下部入黑）→ 珊瑚本身。
   * 高度也加了一档，礁盘在屏幕上有厚度，枝干才有地方长。
   */
  _coralTex(alive, seed = 0) {
    if (!this._coral) this._coral = {};
    const key = `${alive ? 1 : 0}:${seed}`;
    if (this._coral[key]) return this._coral[key];
    const W = 1024;
    const H = 520;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d');
    if (!g) return (this._coral[key] = cv);
    // 同一颗种子：白化版和活版的形状完全一样，变的只有颜色
    // seed 让三份礁盘各长各的 —— 同一张图并排三次，玩家一眼就看出来是复制。
    const rnd = mulberry32(4242 + seed * 977);
    const PAL = alive
      ? ['rgba(226,110,132,0.72)', 'rgba(232,150,86,0.66)', 'rgba(96,204,186,0.68)',
         'rgba(176,138,214,0.64)', 'rgba(228,196,110,0.64)']
      : ['rgba(210,214,212,0.46)', 'rgba(200,206,202,0.44)', 'rgba(214,220,216,0.44)',
         'rgba(192,200,198,0.40)', 'rgba(206,212,208,0.42)'];

    const BED = H * 0.26;        // 礁体厚度：底部 26% 是"地"
    const FOOT = H - BED;        // 礁体上缘的基准线

    // ---- 0) 远层：一排更小、更暗的珊瑚剪影 ----
    // 纵深不是靠模糊，是靠"后面那一排更暗更小"。这一层几乎是黑的，
    // 只有轮廓 —— 它负责让礁盘不是一张剪纸。
    for (let i = 0; i < 46; i++) {
      const x = rnd() * W;
      const y = FOOT + 14 + rnd() * 40;
      const hh = 26 + rnd() * 54;
      g.strokeStyle = alive ? 'rgba(26,62,72,0.62)' : 'rgba(34,46,50,0.58)';
      g.lineWidth = 2 + rnd() * 3;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + (rnd() - 0.5) * 18, y - hh * 0.6, x + (rnd() - 0.5) * 30, y - hh);
      g.stroke();
    }

    // ---- 1) 礁体：起伏的岩盘，上缘受光、下部沉进黑里 ----
    // 三段不同频率的正弦叠出轮廓（随机控制点会留折角，放大就是低多边形）。
    const ridge = (base, amp, f1, f2, p1, p2) => {
      g.beginPath();
      let ly = base;                 // 必须在循环外：return 要拿到最后一个点
      for (let x = 0; x <= W; x += 6) {
        const u = x / W;
        ly = base - amp * (0.62 * Math.sin(u * f1 * TAU + p1) + 0.38 * Math.sin(u * f2 * TAU + p2));
        if (x === 0) g.moveTo(x, ly); else g.lineTo(x, ly);
      }
      return ly;
    };
    const rp1 = rnd() * TAU, rp2 = rnd() * TAU, rp3 = rnd() * TAU, rp4 = rnd() * TAU;
    // 后侧的岩脊：低、暗，给礁盘一点厚度
    ridge(FOOT + 10, 22, 1.3, 3.1, rp1, rp2);
    g.lineTo(W, H); g.lineTo(0, H); g.closePath();
    g.fillStyle = alive ? 'rgba(12,30,38,0.96)' : 'rgba(18,26,30,0.96)';
    g.fill();
    // 前侧主体：更高，上缘描一道冷光
    ridge(FOOT + 44, 30, 0.9, 2.6, rp3, rp4);
    g.lineTo(W, H); g.lineTo(0, H); g.closePath();
    const body = g.createLinearGradient(0, FOOT, 0, H);
    if (alive) {
      body.addColorStop(0, 'rgba(40,86,100,0.98)');
      body.addColorStop(0.35, 'rgba(20,48,60,0.99)');
      body.addColorStop(1, 'rgba(4,12,18,1)');
    } else {
      body.addColorStop(0, 'rgba(48,56,58,0.98)');
      body.addColorStop(0.35, 'rgba(28,34,38,0.99)');
      body.addColorStop(1, 'rgba(8,12,16,1)');
    }
    g.fillStyle = body;
    g.fill();
    // 上缘光：只描那条曲线，不闭合到底边（否则海底镶一圈边）
    g.strokeStyle = alive ? 'rgba(126,206,222,0.20)' : 'rgba(150,160,160,0.14)';
    g.lineWidth = 2.2;
    ridge(FOOT + 44, 30, 0.9, 2.6, rp3, rp4);
    g.stroke();

    // ---- 2) 枝状珊瑚：短、密、往外摊开 ----
    const branch = (x, y, ang, len, w0, dep, color) => {
      if (dep <= 0 || len < 3) return;
      const x2 = x + Math.cos(ang) * len;
      const y2 = y + Math.sin(ang) * len;
      g.strokeStyle = color;
      g.lineWidth = w0;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(ang) * len * 0.5, y + Math.sin(ang) * len * 0.5 - 2, x2, y2);
      g.stroke();
      branch(x2, y2, ang - 0.55 - rnd() * 0.4, len * 0.70, w0 * 0.66, dep - 1, color);
      branch(x2, y2, ang + 0.55 + rnd() * 0.4, len * 0.70, w0 * 0.66, dep - 1, color);
    };
    for (let i = 0; i < 38; i++) {
      const x = rnd() * W;
      const y = FOOT + 30 + rnd() * 40;
      const lean = (x / W - 0.5) * 0.9 + (rnd() - 0.5) * 0.5;
      branch(x, y, -Math.PI / 2 + lean, 24 + rnd() * 58, 4 + rnd() * 5, 4, PAL[i % 5]);
    }

    // ---- 3) 扇珊瑚：半圆扇 + 放射肋 ----
    for (let i = 0; i < 12; i++) {
      const x = 40 + rnd() * (W - 80);
      const y = FOOT + 34 + rnd() * 30;
      const R = 34 + rnd() * 44;
      const col = PAL[(i + 2) % 5];
      g.strokeStyle = col;
      g.lineWidth = 1.7;
      const ribs = 11;
      for (let k = 0; k <= ribs; k++) {
        const a = -Math.PI + (k / ribs) * Math.PI;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + Math.cos(a) * R * 0.6, y + Math.sin(a) * R * 0.8, x + Math.cos(a) * R, y + Math.sin(a) * R * 0.72);
        g.stroke();
      }
      g.fillStyle = col.replace(/0\.\d+\)/, '0.14)');
      g.beginPath();
      g.ellipse(x, y, R, R * 0.78, 0, Math.PI, TAU);
      g.fill();
    }

    // ---- 4) 团块珊瑚：贴着礁盘的半圆疙瘩 ----
    for (let i = 0; i < 34; i++) {
      const x = rnd() * W;
      const y = FOOT + 22 + rnd() * 44;
      const R = 10 + rnd() * 24;
      g.fillStyle = PAL[(i + 1) % 5];
      g.beginPath();
      g.ellipse(x, y, R, R * 0.68, (rnd() - 0.5) * 0.4, Math.PI, TAU);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.16)';
      g.lineWidth = 1;
      g.stroke();
    }

    // ---- 5) 管海绵 ----
    for (let i = 0; i < 18; i++) {
      const x = rnd() * W;
      const y = FOOT + 26 + rnd() * 30;
      const hh = 26 + rnd() * 46;
      const ww = 7 + rnd() * 7;
      g.fillStyle = PAL[(i + 3) % 5];
      g.beginPath();
      if (g.roundRect) g.roundRect(x - ww / 2, y - hh, ww, hh, ww / 2);
      else g.fillRect(x - ww / 2, y - hh, ww, hh);
      g.fill();
      g.fillStyle = 'rgba(8,14,16,0.34)';
      g.beginPath();
      g.ellipse(x, y - hh, ww * 0.32, 2.4, 0, 0, TAU);
      g.fill();
    }

    // ---- 6) 发光的虫黄藻点：珊瑚"自己发光"的来源 ----
    if (alive) {
      g.fillStyle = 'rgba(226,255,246,0.55)';
      for (let i = 0; i < 240; i++) {
        const x = rnd() * W;
        const y = FOOT - 10 + rnd() * (BED + 60);
        g.beginPath();
        g.arc(x, y, 0.8 + rnd() * 1.5, 0, TAU);
        g.fill();
      }
    }

    // ---- 6.5) 两端渐隐 ----
    // 礁盘现在是三份拼起来铺满三屏的。硬边的贴图拼在一起，
    // 交界处就是一条笔直的竖切线 —— 水里的东西不该有直线。
    // 左右各 5% 把 alpha 压到 0，靠重叠把缝藏起来。
    g.globalCompositeOperation = 'destination-in';
    const edge = g.createLinearGradient(0, 0, W, 0);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(0.05, 'rgba(0,0,0,1)');
    edge.addColorStop(0.95, 'rgba(0,0,0,1)');
    edge.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = edge;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';

    this._coral[key] = cv;
    return cv;
  }

  /**
   * 洋流流痕（512×128，横向可平铺）。
   *
   * 用户定版："洋流可以不明显，但玩家要能感受到是有，不是画几根线糊弄人。"
   *
   * 所以这里**不画流线**。画流线等于告诉玩家"你看，这里有一条线"——
   * 真正让人感到水在走的东西是三样：
   *   ① 被水流抻长的**短痕**（10~70px，两端收尖，朝向一致）—— 运动模糊；
   *   ② 被带着走的**颗粒**（远处那些蜉蝣、碎屑，只有它们在动才说明水在动）；
   *   ③ **气泡**（唯一会逆着水流往上跑的东西，是"这是水"最硬的证据）。
   * 这三样都烘进一张可平铺的图，画的时候只做平移 —— 零额外计算。
   */
  _streakTex() {
    if (this._streak) return this._streak;
    const W = 512;
    const H = 128;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d');
    if (!g) return null;
    const rnd = mulberry32(90211);
    g.lineCap = 'round';

    // ① 流痕：长度差 7 倍、粗细差 3 倍。等长的痕会读成"虚线"。
    for (let i = 0; i < 54; i++) {
      const x = rnd() * W;
      const y = H * (0.06 + rnd() * 0.88);
      const len = 10 + rnd() * rnd() * 62;
      const lw = 0.7 + rnd() * 1.7;
      const a = 0.07 + rnd() * 0.20;
      // 两端收尖：三段递减宽度的线叠起来，中间粗两头细
      for (let k = 0; k < 3; k++) {
        const seg = len * (1 - k * 0.30);
        g.strokeStyle = `rgba(168,226,242,${a * (0.55 + k * 0.25)})`;
        g.lineWidth = lw * (1 - k * 0.30);
        g.beginPath();
        g.moveTo(x - seg * 0.5, y);
        g.lineTo(x + seg * 0.5, y);
        g.stroke();
      }
      // 头部一个更亮的点：给出方向（水往哪边流）
      g.fillStyle = `rgba(214,246,255,${a * 0.9})`;
      g.beginPath();
      g.arc(x + len * 0.5, y, lw * 0.62, 0, TAU);
      g.fill();
    }

    // ② 被带着走的碎屑：小方点，比流痕慢、比气泡暗
    for (let i = 0; i < 46; i++) {
      const x = rnd() * W;
      const y = H * (0.06 + rnd() * 0.88);
      const r = 0.5 + rnd() * 1.2;
      g.fillStyle = `rgba(206,238,250,${0.10 + rnd() * 0.22})`;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }

    // ③ 气泡：一圈亮边 + 一点高光。空心圆是"气泡"，实心点是"沙"。
    for (let i = 0; i < 14; i++) {
      const x = rnd() * W;
      const y = H * (0.10 + rnd() * 0.80);
      const r = 1.3 + rnd() * 2.2;
      g.strokeStyle = `rgba(226,248,255,${0.16 + rnd() * 0.26})`;
      g.lineWidth = 0.8;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.34)';
      g.beginPath();
      g.arc(x - r * 0.32, y - r * 0.34, r * 0.28, 0, TAU);
      g.fill();
    }

    this._streak = cv;
    return cv;
  }

  _slickTex() {
    if (this._slick) return this._slick;
    const cv = document.createElement('canvas');
    cv.width = 8;
    cv.height = 256;
    const g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256);
    // 顶部必须渐入：从 0 直接到 0.66 会在屏幕上方切出一条硬直线，
    // 那条线读起来是"渲染错误"，不是"油污边界"。
    gr.addColorStop(0, 'rgba(24,14,12,0)');
    gr.addColorStop(0.16, 'rgba(24,14,12,0.62)');
    gr.addColorStop(0.52, 'rgba(34,18,14,0.40)');
    gr.addColorStop(1, 'rgba(34,18,14,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 8, 256);
    this._slick = cv;
    return cv;
  }

  _iridTex() {
    if (this._irid) return this._irid;
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 4;
    const g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 256, 0);
    gr.addColorStop(0, '#7a3f4a');
    gr.addColorStop(0.5, '#3f6a74');
    gr.addColorStop(1, '#6a4a3a');
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 4);
    this._irid = cv;
    return cv;
  }

  /**
   * 海床上的一切：鲸落骨架 → 珊瑚礁。
   *
   * **必须在鲸之前画**。上一版这一段在 drawEntities 里、排在鲸之后，
   * 于是珊瑚把鲸整个盖住；为了"别让它太抢"，只能把骨架压到 0.30、
   * 珊瑚压到 0.6 的 globalAlpha —— 两样东西都变成半透明贴纸浮在水里。
   * 用户的原话："你一直降透明度什么意思？"
   *
   * 前后关系该由**顺序**表达，明暗该由**深度雾**表达。
   * alpha 只留给两种真实的过渡：刚进画面（fade）和白化（murk）。
   */
  drawBedLayer(ctx, R) {
    const w = R.w;
    const h = R.h;
    const sy = (d) => R.screenYof(d, this.depth);
    // 整片海只有这一条地面（见 sea-render 的 BED_D）
    const bedY = sy(R.BED_D);
    // 地面还在画面外时整层直接跳过：这是"浅处海床上什么都没有"的保证，
    // 也是性能上的第一道闸（10 次下潜里有 7 次不需要画这一层）
    if (bedY < -h * 0.55) return;

    // 鲸落骨架：用户定版不要（"太丑了"）。一具巨大的白骨架压在礁盘上，
    // 无论怎么压暗都是"摆件"，而且和"深渊很美"对着干。
    // 留下的空位交给珊瑚自己 —— 礁盘够厚就不需要别的遗骸来撑故事。

    // ---- 珊瑚：长在海床上的礁盘 ----
    // 深水里没有阳光，所以它必须**自己发光**：加色叠的是枝梢，
    // 正片叠的是实心枝干。两层分工明确 —— 整块加色会让礁盘变成一朵发光的云，
    // 那是"雾"，不是"珊瑚"。
    //
    // 现在礁盘铺满三屏：三份，钉在世界锚点 -2.8 / 0 / +2.8。
    // 间隔（2.8 lat）比一份礁盘（3.19 lat）窄，所以交界处总是**重叠**的 ——
    // 后一份盖住前一份的直边，不需要镜像或者额外修接缝。
    // 可视范围只有 2.38 lat，一屏里最多同时看见一份半，重复看不出来。
    const tex = this._coralTex(true, 0);
    if (!tex) return;
    const cw = w * 1.34;
    const ch = cw * (tex.height / tex.width);
    const y0 = bedY - ch;
    // 刚进画面时几乎看不见，越靠近越实 —— 这是"接近海底"的过程
    const fade = clamp((h * 1.16 - bedY) / (h * 0.36), 0, 1);
    if (fade <= 0.01) return;
    // 世界坏下去时珊瑚只是"暗了一点"，不是白成骨头 —— 白化留给幻象那一版
    const health = clamp(1 - this.murk * 0.5, 0.5, 1);
    const pulse = 0.88 + Math.sin(this.waveT * 0.7) * 0.12;

    for (let ci = 0; ci < 3; ci++) {
      // 锚点间隔 3.0 lat，比一份礁盘（3.19）窄一点 —— 交界永远是重叠的。
      const x0 = this.screenX(-3.0 + ci * 3.0) - cw * 0.5;
      if (x0 > w + cw * 0.2 || x0 + cw < -cw * 0.2) continue;
      // 每份用不同的随机种子：复制同一张图并排三次，一眼就看出是贴图。
      const ctex = this._coralTex(true, ci + 1) || tex;
      // 「我看见 最美丽的花园」在右边、在深处。左边是同一个海底还没被照亮的样子：
      // 不是没有珊瑚，是光不够。同一件事，两种亮法。
      const regionK = [0.50, 0.76, 1.0][ci];

      // 1) 发光：clip 到枝梢那 58% 高度。整块加色 = 一块发光的云
      ctx.save();
      ctx.beginPath();
      // clip 到枝干区（贴图 0~0.82H，礁体本身不发光 —— 石头不该自己亮）
      ctx.rect(x0 - w * 0.07, y0 - ch * 0.04, cw * 1.16, ch * 0.82);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (0.44 + this.visionK * 0.42) * pulse * fade * regionK;
      ctx.drawImage(ctex, x0 - w * 0.01, y0, cw * 1.03, ch);
      ctx.restore();

      // 2) 本体：**实色**。alpha 只承担"刚进画面"这一段
      ctx.globalAlpha = fade * regionK;
      ctx.drawImage(ctex, x0, y0, cw, ch);

      // 3) 白化：世界坏下去时叠一层骨白（这是真实的颜色变化，不是遮丑）
      if (health < 0.99) {
        ctx.globalAlpha = (1 - health) * 0.55 * fade * regionK;
        ctx.drawImage(this._coralTex(false, ci + 1), x0, y0, cw, ch);
      }

      // 4) 根部：珊瑚贴图下沿是一条直线，直接压在地面线上会留一道"贴纸边"。
      //    用一条从上透明到下压黑的窄带把它埋进海底。
      if (!this._baseGrad || this._baseGrad.h !== Math.round(h * 0.07)) {
        const bg = ctx.createLinearGradient(0, bedY - h * 0.07, 0, bedY + h * 0.01);
        bg.addColorStop(0, 'rgba(2,8,12,0)');
        bg.addColorStop(0.75, 'rgba(2,8,12,0.55)');
        bg.addColorStop(1, 'rgba(2,8,12,0.85)');
        this._baseGrad = { g: bg, h: Math.round(h * 0.07) };
      }
      ctx.globalAlpha = fade * regionK;
      ctx.fillStyle = this._baseGrad.g;
      ctx.fillRect(x0, bedY - h * 0.07, cw, h * 0.08);
    }
    ctx.globalAlpha = 1;

    // =====================================================================
    //  海床上"人留下过什么"
    //
    //  这一组不是关卡道具，是歌词里那些没被画出来的句子：
    //    「唱谁又发现 那沉睡的宫殿」 —— 柱子还在，只是珊瑚先住进去了
    //    「唱贪婪的盛宴」             —— 吃剩的骨与壳堆成小丘，旁边是餐具
    //    「请停歇 这肆虐的枪械」       —— 插在沙里的鱼叉，一排，像墓碑
    //    「唱给书里的图鉴」           —— 一本泡开的书，页上是鲸的线描
    //    「唱宝藏的航线」             —— 沙上一条被光走过的路，不是宝箱
    //
    //  全部画在珊瑚之后、同一层海床上，并且只用很低的对比度：
    //  它们在深渊里不该"跳出来"，只该"被认出来"。
    // =====================================================================
    this._drawBedStories(ctx, R, bedY, fade);
  }

  /** 海床上的五件叙事物。拆出来只为让 drawBedLayer 还能读。 */
  _drawBedStories(ctx, R, bedY, fade) {
    const w = R.w;
    const h = R.h;
    const a0 = fade;

    // ---- 沉睡的宫殿 ----
    // 不是童话城堡：五根石柱，两根断了，一根塌成横梁。
    // 柱子的下半截被珊瑚和沙埋掉，所以只在柱脚补几枝珊瑚 —— 那是"吞没"的证据。
    for (const t of this.kit) {
      if (t.type !== 'palace') continue;
      const px = this.screenX(t.lat);
      if (px < -w * 0.7 || px > w * 1.7) continue;
      const colX = [-0.30, -0.12, 0.06, 0.23, 0.36];
      // 柱高从 0.28 屏降到 0.13：0.28 屏的柱子在海床上升起来像工厂烟囱，
      // 不像宫殿 —— 宫殿是"半埋着的"，露出来的只是残段。
      const colH = [0.130, 0.180, 0.100, 0.160, 0.070];
      const colLean = [0, 0, -0.006, 0.004, 0.012];
      ctx.save();
      ctx.globalAlpha = 0.90 * a0;
      for (let i = 0; i < colX.length; i++) {
        const cx = px + colX[i] * w;
        const hh = h * colH[i];
        const top = bedY - hh;
        const cwid = w * (0.050 - (i % 3) * 0.005);
        ctx.fillStyle = 'rgba(34,52,58,0.97)';
        ctx.fillRect(cx - cwid * 0.5, top, cwid, hh);
        // 受光的一侧：石柱是圆的，圆的东西只有一条边亮
        ctx.fillStyle = 'rgba(118,164,172,0.30)';
        ctx.fillRect(cx - cwid * 0.5, top, cwid * 0.22, hh);
        // 柱头与柱础
        ctx.fillStyle = 'rgba(42,62,68,0.98)';
        ctx.fillRect(cx - cwid * 0.72, top - h * 0.010, cwid * 1.44, h * 0.013);
        ctx.fillRect(cx - cwid * 0.64, bedY - h * 0.013, cwid * 1.28, h * 0.013);
        // 断口：顶上不是平的，是一道斜的缺口
        ctx.fillStyle = 'rgba(4,10,14,0.55)';
        ctx.beginPath();
        ctx.moveTo(cx - cwid * 0.72, top - h * 0.010);
        ctx.lineTo(cx - cwid * 0.20, top - h * 0.020);
        ctx.lineTo(cx + cwid * 0.10, top - h * 0.010);
        ctx.closePath();
        ctx.fill();
        // 柱身裂纹：一条极暗的斜线，柱子才不是一根方管
        ctx.strokeStyle = 'rgba(8,16,20,0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx - cwid * 0.10, top + hh * 0.30 + colLean[i] * h);
        ctx.lineTo(cx + cwid * 0.22, top + hh * 0.58);
        ctx.stroke();
        // 凹槽：古典柱是带竖槽的。三条暗线，成本几乎为零，
        // 但"水泥墩"和"石柱"的差别全在这里。
        ctx.strokeStyle = 'rgba(10,18,22,0.30)';
        for (let f = 0; f < 3; f++) {
          const fx = cx - cwid * 0.18 + f * cwid * 0.19;
          ctx.beginPath();
          ctx.moveTo(fx, top + h * 0.010);
          ctx.lineTo(fx, bedY - h * 0.014);
          ctx.stroke();
        }
      }
      // 残拱：两根柱子之间架半个圆。
      // 没有拱的柱子永远是电线杆 —— 一有拱，它立刻就是"门"。
      // 只画左半（右侧早塌了），缺口朝上，珊瑚从缺口里长出来。
      ctx.strokeStyle = 'rgba(40,60,66,0.95)';
      ctx.lineWidth = w * 0.014;
      ctx.beginPath();
      ctx.arc(px - w * 0.21, bedY - h * 0.090, w * 0.090, Math.PI * 1.02, Math.PI * 1.62);
      ctx.stroke();
      // 拱石的分缝：三道短线，让它读成一块块石头，不是一根弯管
      ctx.strokeStyle = 'rgba(10,20,24,0.55)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i++) {
        const aa = Math.PI * (1.02 + i * 0.15);
        const ax = px - w * 0.21 + Math.cos(aa) * w * 0.090;
        const ay = bedY - h * 0.090 + Math.sin(aa) * w * 0.090;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(px - w * 0.21 + Math.cos(aa) * w * 0.110, bedY - h * 0.090 + Math.sin(aa) * w * 0.110);
        ctx.stroke();
      }

      // 塌下来的那根横梁：压在两根断柱之间
      ctx.fillStyle = 'rgba(22,38,44,0.96)';
      const bx = px - w * 0.21;
      ctx.save();
      ctx.translate(bx, bedY - h * 0.052);
      ctx.rotate(0.06);
      ctx.fillRect(-w * 0.12, -h * 0.008, w * 0.24, h * 0.017);
      ctx.restore();
      // 柱脚的珊瑚：几笔弧线，颜色取自珊瑚调色板
      const PALC = ['rgba(226,110,132,0.55)', 'rgba(96,204,186,0.5)', 'rgba(232,150,86,0.5)'];
      for (let i = 0; i < colX.length; i++) {
        const cx = px + colX[i] * w;
        ctx.strokeStyle = PALC[i % 3];
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        for (let k = 0; k < 3; k++) {
          const dir = k === 1 ? -1 : 1;
          ctx.beginPath();
          ctx.moveTo(cx + dir * w * (0.012 + k * 0.006), bedY - h * 0.012);
          ctx.quadraticCurveTo(
            cx + dir * w * (0.026 + k * 0.010), bedY - h * (0.030 + k * 0.010),
            cx + dir * w * (0.034 + k * 0.012), bedY - h * (0.050 + k * 0.014)
          );
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // ---- 贪婪的盛宴 ----
    // 不是一桌菜：是吃剩的东西。鱼骨、贝壳、几只盘子斜插在沙里。
    for (const t of this.kit) {
      if (t.type !== 'feast') continue;
      const fx = this.screenX(t.lat);
      if (fx < -w * 0.4 || fx > w * 1.4) continue;
      ctx.save();
      ctx.globalAlpha = 0.80 * a0;
      // 骨丘：三层鱼脊椎，越上面越小
      for (let k = 0; k < 3; k++) {
        const y = bedY - h * (0.010 + k * 0.014);
        const len = w * (0.105 - k * 0.020);
        const cx = fx + (k - 1) * w * 0.020;
        ctx.strokeStyle = `rgba(212,214,200,${0.62 - k * 0.10})`;
        ctx.lineWidth = 2.4 - k * 0.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - len, y);
        ctx.quadraticCurveTo(cx, y - h * 0.010, cx + len, y);
        ctx.stroke();
        // 肋骨
        for (let i = 1; i <= 7; i++) {
          const u = -1 + (i / 4);
          const bx0 = cx + u * len * 0.82;
          const bh0 = h * (0.026 + (1 - Math.abs(u)) * 0.020) * (1 - k * 0.2);
          ctx.beginPath();
          ctx.moveTo(bx0, y);
          ctx.quadraticCurveTo(bx0 + w * 0.005, y - bh0 * 0.7, bx0 + w * 0.012, y - bh0);
          ctx.stroke();
        }
        // 头骨：一个三角
        ctx.fillStyle = `rgba(216,218,204,${0.48 - k * 0.08})`;
        ctx.beginPath();
        ctx.moveTo(cx + len, y + 2);
        ctx.lineTo(cx + len + w * 0.030, y - h * 0.015);
        ctx.lineTo(cx + len + w * 0.012, y + h * 0.007);
        ctx.closePath();
        ctx.fill();
      }
      // 盘子：三只，斜插在沙里（人类的餐具，比骨头更刺眼）
      for (let i = 0; i < 3; i++) {
        const dx = fx + (i - 1) * w * 0.062 + w * 0.012;
        const dy = bedY - h * 0.008;
        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate(-0.42 + i * 0.10);
        ctx.strokeStyle = 'rgba(226,226,214,0.55)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(0, -h * 0.026, w * 0.032, h * 0.012, 0, 0, TAU);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(0, -h * 0.026, w * 0.020, h * 0.0075, 0, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
      // 一只碎掉的高脚杯
      ctx.strokeStyle = 'rgba(204,218,210,0.46)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(fx - w * 0.095, bedY - h * 0.006);
      ctx.lineTo(fx - w * 0.090, bedY - h * 0.044);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(fx - w * 0.090, bedY - h * 0.050, w * 0.014, 0.15, Math.PI - 0.15);
      ctx.stroke();
      ctx.restore();
    }

    // ---- 肆虐的枪械 ----
    // 一排鱼叉插在沙里，锈红色，杆子歪向一边。没有血，只有铁在烂。
    for (const t of this.kit) {
      if (t.type !== 'harpoon') continue;
      const hx = this.screenX(t.lat);
      if (hx < -w * 0.5 || hx > w * 1.5) continue;
      const Hh = [0.155, 0.105, 0.185, 0.130, 0.165, 0.085];
      ctx.save();
      ctx.globalAlpha = 0.88 * a0;
      for (let i = 0; i < Hh.length; i++) {
        const off = (i - (Hh.length - 1) / 2) * w * 0.045 + ((i * 37) % 11 - 5) * w * 0.004;
        const hh = h * Hh[i];
        const lean = ((i * 53) % 9 - 4) * 0.016;
        const x0 = hx + off;
        ctx.strokeStyle = 'rgba(66,38,30,0.95)';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x0, bedY);
        ctx.lineTo(x0 + lean * h, bedY - hh);
        ctx.stroke();
        // 尖端 + 倒钩：一根细线，两个小三角
        const tx = x0 + lean * h;
        const ty = bedY - hh;
        ctx.fillStyle = 'rgba(120,74,58,0.92)';
        ctx.beginPath();
        ctx.moveTo(tx, ty - h * 0.020);
        ctx.lineTo(tx - w * 0.006, ty + h * 0.002);
        ctx.lineTo(tx + w * 0.006, ty + h * 0.002);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(tx - w * 0.002, ty + h * 0.002);
        ctx.lineTo(tx - w * 0.012, ty + h * 0.009);
        ctx.lineTo(tx - w * 0.003, ty + h * 0.008);
        ctx.closePath();
        ctx.fill();
        // 锈斑：杆子上一两点橙
        ctx.fillStyle = 'rgba(150,86,50,0.5)';
        ctx.fillRect(x0 + lean * h * 0.35, bedY - hh * 0.42, 2, 3);
      }
      ctx.restore();
    }

    // ---- 宝藏的航线 ----
    // 不是宝箱：是沙上一条被光照过的路。虚线 + 几个航海图上的十字。
    for (const t of this.kit) {
      if (t.type !== 'route') continue;
      const x0 = this.screenX(t.lat);
      const x1 = this.screenX(t.lat2);
      if (Math.min(x0, x1) > w * 1.2 || Math.max(x0, x1) < -w * 0.2) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      // 虚线：沿沙面微微起伏，点的亮度随呼吸变
      const N = 24;
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1);
        const x = x0 + (x1 - x0) * u;
        const y = bedY - h * 0.010 + Math.sin(u * 13 + this.waveT * 0.3) * h * 0.006;
        const a = (0.08 + 0.12 * Math.sin(this.waveT * 0.9 + i * 0.7)) * a0;
        ctx.globalAlpha = clamp(a, 0, 1);
        ctx.fillStyle = 'rgba(226,206,150,1)';
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, TAU);
        ctx.fill();
      }
      // 航图上的十字标记：两个，一大一小
      for (let k = 0; k < 2; k++) {
        const u = k ? 0.78 : 0.34;
        const x = x0 + (x1 - x0) * u;
        const y = bedY - h * 0.012;
        ctx.globalAlpha = 0.20 * a0;
        ctx.strokeStyle = 'rgba(232,214,164,1)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x - w * 0.014, y);
        ctx.lineTo(x + w * 0.014, y);
        ctx.moveTo(x, y - h * 0.014);
        ctx.lineTo(x, y + h * 0.010);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, w * 0.020, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }

    // ---- 书里的图鉴 ----
    // 「唱给书里的图鉴」：一本摊开的书，纸泡胀了，页边卷起。
    // 左页一条鲸的线描，右页几行被水晕开的墨。
    for (const t of this.kit) {
      if (t.type !== 'book') continue;
      const bx = this.screenX(t.lat);
      if (bx < -w * 0.4 || bx > w * 1.4) continue;
      const by = R.screenYof(t.depth, this.depth);
      // 0.20 屏宽：书在海底只该是"一件小东西"。
      // 上一版 0.30 屏，从下往上看就是一块白色的盘子，读不出书。
      const bw = w * 0.20;
      const bh = bw * 0.30;
      ctx.save();
      ctx.globalAlpha = 0.88 * a0;
      // 整本书微微斜着沉在沙上：完全平放的时候，从上面看就是一块白纸片。
      ctx.translate(bx, by);
      ctx.rotate(-0.13);
      ctx.translate(-bx, -by);
      // 散落的两页：图鉴泡散了，比"一本完整的书"更像"只剩记录"
      for (let i = 0; i < 2; i++) {
        ctx.save();
        ctx.translate(bx + bw * (0.46 + i * 0.13), by + bh * (0.16 + i * 0.12));
        ctx.rotate(-0.5 + i * 0.35);
        ctx.globalAlpha = 0.52 * a0;
        ctx.fillStyle = 'rgba(198,190,166,1)';
        ctx.fillRect(-bw * 0.10, -bh * 0.16, bw * 0.20, bh * 0.32);
        ctx.fillStyle = 'rgba(120,112,94,0.6)';
        for (let k = 0; k < 3; k++) {
          ctx.fillRect(-bw * 0.075, -bh * 0.10 + k * bh * 0.075, bw * (0.14 - k * 0.02), 1);
        }
        ctx.restore();
      }
      ctx.globalAlpha = 0.88 * a0;
      // 纸的厚度：先垫两层错开的暗边，最后才是页面
      ctx.fillStyle = 'rgba(126,118,98,0.55)';
      ctx.beginPath();
      ctx.moveTo(bx - bw * 0.50, by - bh * 0.06);
      ctx.quadraticCurveTo(bx - bw * 0.26, by - bh * 0.36, bx, by - bh * 0.28);
      ctx.lineTo(bx, by + bh * 0.26);
      ctx.quadraticCurveTo(bx - bw * 0.26, by + bh * 0.16, bx - bw * 0.50, by - bh * 0.06);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(bx + bw * 0.50, by - bh * 0.06);
      ctx.quadraticCurveTo(bx + bw * 0.26, by - bh * 0.36, bx, by - bh * 0.28);
      ctx.lineTo(bx, by + bh * 0.26);
      ctx.quadraticCurveTo(bx + bw * 0.26, by + bh * 0.16, bx + bw * 0.50, by - bh * 0.06);
      ctx.closePath();
      ctx.fill();
      // 书页：两个微微上翘的梯形
      ctx.fillStyle = 'rgba(210,202,178,0.86)';
      ctx.beginPath();
      ctx.moveTo(bx - bw * 0.47, by - bh * 0.10);
      ctx.quadraticCurveTo(bx - bw * 0.25, by - bh * 0.40, bx, by - bh * 0.32);
      ctx.lineTo(bx, by + bh * 0.18);
      ctx.quadraticCurveTo(bx - bw * 0.25, by + bh * 0.08, bx - bw * 0.47, by - bh * 0.10);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(bx + bw * 0.47, by - bh * 0.10);
      ctx.quadraticCurveTo(bx + bw * 0.25, by - bh * 0.40, bx, by - bh * 0.32);
      ctx.lineTo(bx, by + bh * 0.18);
      ctx.quadraticCurveTo(bx + bw * 0.25, by + bh * 0.08, bx + bw * 0.47, by - bh * 0.10);
      ctx.closePath();
      ctx.fill();
      // 书脊：中间一道更暗的线
      ctx.strokeStyle = 'rgba(88,80,64,0.75)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(bx, by - bh * 0.32);
      ctx.lineTo(bx, by + bh * 0.18);
      ctx.stroke();
      // 书页上的排线：几行"字"。不写字 —— 这个尺寸上写字只会变成噪点，
      // 但排线的密度能读出"这是一页有内容的纸"。
      ctx.fillStyle = 'rgba(96,92,76,0.30)';
      for (let i = 0; i < 5; i++) {
        const yy = by - bh * (0.20 - i * 0.075);
        const lw = bw * (i < 2 ? 0.26 : 0.22);
        ctx.fillRect(bx + bw * 0.06, yy, lw, Math.max(1, bh * 0.018));
      }
      // 左页：鲸的线描（一笔背 + 一笔尾巴 + 一颗眼）
      ctx.strokeStyle = 'rgba(40,52,58,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(bx - bw * 0.38, by - bh * 0.04);
      ctx.quadraticCurveTo(bx - bw * 0.23, by - bh * 0.18, bx - bw * 0.09, by - bh * 0.07);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(bx - bw * 0.38, by - bh * 0.04);
      ctx.lineTo(bx - bw * 0.43, by + bh * 0.03);
      ctx.lineTo(bx - bw * 0.36, by + bh * 0.04);
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = 'rgba(40,52,58,0.6)';
      ctx.beginPath();
      ctx.arc(bx - bw * 0.17, by - bh * 0.06, 1.0, 0, TAU);
      ctx.fill();
      // 墨在周围水里散开：三团极淡的暗雾
      ctx.globalAlpha = 0.10 * a0;
      ctx.fillStyle = 'rgba(26,32,40,1)';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(
          bx + bw * (0.02 + i * 0.07), by + bh * (0.06 + i * 0.05),
          bw * (0.10 + i * 0.03), bh * (0.16 + i * 0.04), 0, 0, TAU
        );
        ctx.fill();
      }
      ctx.restore();
    }

    // ---- 沉睡宫殿旁的那颗珍珠（用户 2026-12-07）----
    // 画在**最后**：它是这一关唯一"没有被弄脏"的东西，不该被航迹、鱼叉
    // 或书页压在下面。位置在宫殿右侧柱脚边（lat 2.34），下到 0.84 以下才看得见。
    for (const t of this.kit) {
      if (t.type !== 'pearl') continue;
      const px = this.screenX(t.lat);
      if (px < -w * 0.6 || px > w * 1.6) continue;
      const pr = w * 0.042;                 // 珠体半径（屏宽比例）
      const py = bedY - pr * 0.55;
      const pulse = 0.82 + Math.sin(this.waveT * 0.9 + t.ph) * 0.18;
      const tex = this._pearlTex();
      const size = pr / 0.26;               // 贴图里珠体半径占 0.26 幅

      // 沙上的影子：没有它，珠子会像贴在屏幕上的贴纸
      ctx.save();
      ctx.globalAlpha = 0.46 * a0;
      ctx.fillStyle = 'rgba(2,8,12,0.9)';
      ctx.beginPath();
      ctx.ellipse(px, bedY - h * 0.003, pr * 1.35, pr * 0.26, 0, 0, TAU);
      ctx.fill();
      ctx.restore();

      // 珠体（光晕烘在同一张贴图里，一次 drawImage 就够）
      ctx.save();
      ctx.globalAlpha = a0 * (0.90 + pulse * 0.10);
      ctx.drawImage(tex, px - size * 0.5, py - size * 0.5, size, size);
      ctx.restore();

      // 绕着它转的星点：五颗，很慢。珠子是静的，光要是活的。
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 5; i++) {
        const a = this.waveT * 0.42 + i * (TAU / 5) + t.ph;
        const rx = pr * (1.22 + Math.sin(a * 0.7 + i) * 0.14);
        const ry = pr * 0.40;
        const sx2 = px + Math.cos(a) * rx;
        const sy2 = py + Math.sin(a) * ry;
        const tw = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(a * 2.1 + i * 1.7), 2);
        ctx.globalAlpha = tw * 0.62 * a0;
        ctx.fillStyle = 'rgba(255,246,236,1)';
        ctx.beginPath();
        ctx.arc(sx2, sy2, Math.max(0.5, pr * 0.045), 0, TAU);
        ctx.fill();
        // 一点点星芒：长度只有珠径的 0.11，别做成四角星
        ctx.globalAlpha = tw * 0.20 * a0;
        ctx.fillRect(sx2 - pr * 0.11, sy2 - 0.5, pr * 0.22, 1);
        ctx.fillRect(sx2 - 0.5, sy2 - pr * 0.11, 1, pr * 0.22);
      }
      ctx.restore();
    }

    ctx.globalAlpha = 1;
  }

  /** 水里的一切：排污口、血雾、油污、城船网钩、鱼群、同类、海鸥…… */
  drawEntities(ctx, R) {
    const w = R.w;
    const h = R.h;
    const cam = this.depth;
    const sy = (d) => R.screenYof(d, cam);
    // 神圣结局：人留下的东西一件件消失。0 = 原样，1 = 全没了。
    const fadeK = 1 - clamp(this.clearK, 0, 1);

    // ---- 发光水母：深渊里唯一会动、还会让开你的光 ----
    // 这一段的绘制块在上一轮改珊瑚时被整段覆盖掉了，只剩实体在跑 ——
    // 用户看到的"海底不够漂亮""要让水母游动出现"就是这个 bug 的直接后果。
    // 位置：鲸之后（它们是"从身边飘过去"的东西，属于前景），
    // 画法：伞盖 lighter（自己发光）+ 四根极细的曲线触手（被水托着）。
    for (const t of this.kit) {
      if (t.type !== 'jelly') continue;
      // 缓慢上下漂 + 左右摆：水母不会"游"，它只是被水推着走
      const jy = sy(t.depth + Math.sin(this.waveT * 0.28 * t.sp + t.ph) * 0.022);
      if (jy < -h * 0.25 || jy > h * 1.12) continue;
      const jx = this.screenX(t.lat + Math.sin(this.waveT * 0.16 * t.sp + t.ph * 1.7) * 0.05);
      const R0 = t.r * w * 1.30;
      // 伞的收放：整只都要跟着缩，只缩伞盖会变成"伞在动、触手钉住"
      const puls = 0.86 + Math.sin(this.waveT * 1.5 * t.sp + t.ph) * 0.14;
      // 深度雾：越远越淡。但花园里（visionK）允许远处也亮着 ——
      // 用户要的是"水母游动出现"，一片黑里只看见三只是不成立的。
      const near = clamp(1 - Math.abs(this.depth - t.depth) * 0.8, 0.16, 1);
      const lit = clamp(near + this.visionK * 0.55, 0.16, 1);
      const tex = this._jellyTex(t.cold);
      if (!tex) continue;
      const dw = R0 * 2.6 * puls;
      const dh = R0 * 2.6;
      // 贴图里伞缘在 0.445 高度，把伞缘对到 jy：水母是"挂"在这个点上的
      const dy = jy - dh * 0.445;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      // 一层很淡的扩散光：让伞在纯黑里有"周围被照亮一点"的感觉
      ctx.globalAlpha = 0.13 * lit;
      ctx.drawImage(tex, jx - dw * 0.78, dy - dh * 0.10, dw * 1.56, dh * 1.5);
      // 伞本体
      ctx.globalAlpha = clamp(0.62 * lit + this.visionK * 0.18, 0, 1);
      ctx.drawImage(tex, jx - dw * 0.5, dy, dw, dh);
      // 触手：八根**膜带**，不是八根线。
      // 用户："水母的须太抽象了，就几根线条，更精致一点。"
      // 等宽的线在手机上就是"面条"；真实的水母触手是有宽度的膜，
      // 从伞缘出来时细、中段被水撑开、末端收成一丝。所以这里用
      // 采样点铺一条**有宽窄变化**的带子，再在两侧长出细须。
      const nT = 8;
      const tentA = clamp(0.30 * lit, 0, 1);
      for (let i = 0; i < nT; i++) {
        const u = i / (nT - 1) - 0.5;                        // -0.5 ~ 0.5
        const ox = jx + u * R0 * 0.86;
        const len = R0 * (1.15 + Math.abs(u) * 0.72 + (i % 4) * 0.15);
        const base = Math.max(1.0, R0 * 0.086 * (1 - Math.abs(u) * 0.34));
        const sw = Math.sin(this.waveT * 0.9 + t.ph + i * 0.62) * R0 * 0.17;

        const N = 9;
        const pts = [];
        for (let k = 0; k <= N; k++) {
          const s0 = k / N;
          // 弯曲量随 s² 增长：上段被伞坠着几乎直，下段才飘
          const bend = sw * s0 * s0 * 1.3
            + Math.sin(this.waveT * 1.1 + i * 1.3 + s0 * 2.6) * R0 * 0.042 * s0;
          pts.push({
            x: ox + bend,
            y: jy + len * s0,
            // 宽度：起点 0.55、中段最宽、末端收到 0.09
            w: base * (0.55 + Math.sin(s0 * Math.PI * 0.85) * 0.75) * (1 - s0 * 0.90),
            s: s0,
          });
        }
        ctx.beginPath();
        for (let k = 0; k <= N; k++) {
          const q = pts[k];
          const px = q.x - q.w * 0.5;
          if (k === 0) ctx.moveTo(px, q.y); else ctx.lineTo(px, q.y);
        }
        for (let k = N; k >= 0; k--) {
          const q = pts[k];
          ctx.lineTo(q.x + q.w * 0.5, q.y);
        }
        ctx.closePath();
        ctx.globalAlpha = tentA;
        ctx.fillStyle = t.cold ? 'rgba(198,242,254,1)' : 'rgba(224,202,250,1)';
        ctx.fill();

        // 侧须：每根三簇，斜向外的短毛。这是"精致"和"几根线"的分水岭 ——
        // 一根光带仍然抽象，带上有毛才像活的组织。
        ctx.strokeStyle = t.cold ? 'rgba(214,248,255,1)' : 'rgba(234,216,255,1)';
        ctx.lineWidth = Math.max(0.45, base * 0.19);
        for (let f = 0; f < 3; f++) {
          const q = pts[3 + f * 2];
          const side = (i + f) % 2 ? 1 : -1;
          ctx.globalAlpha = tentA * 0.62;
          ctx.beginPath();
          ctx.moveTo(q.x, q.y);
          ctx.quadraticCurveTo(
            q.x + side * base * 1.9, q.y + base * 1.4,
            q.x + side * base * 2.2, q.y + base * 3.1
          );
          ctx.stroke();
        }
        // 末端收尾的一点微光：让触手"结束"而不是被截断
        const tp = pts[N];
        ctx.globalAlpha = tentA * 0.75;
        ctx.fillStyle = t.cold ? 'rgba(222,250,255,1)' : 'rgba(240,224,255,1)';
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, Math.max(0.6, base * 0.13), 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    // ---- 核废水排污口 ----
    // 「看沥青在蔓延」：一根从岸上伸出来的粗管，把一整片浑浊推下海。
    // 三个部分缺一不可：水面上的**管道**（不然不知道水是从哪来的）、
    // 管口的**暗水**（排出来的东西明显比海水脏）、水下的**羽流**
    // （很长、越远越淡，是玩家抬头时唯一看得见的那条线）。
    for (const t of this.kit) {
      if (t.type !== 'outfall') continue;
      const ox = this.screenX(t.lat);
      // 自己算水面线：这一段现在画在"海面之上"那个块之前（羽流要在水下也看得见），
      // 那时候 seaY 还没定义。
      const oy = sy(0);
      // 用户实拍："核废水要让人一眼就知道是核废水，晕染扩散加深加大，
      // 起码靠近海面的水要是浑浊的。"
      // 这一版整体收了一圈（1.35w→0.98w、1.05h→0.82h）：核工厂本体现在立在上面，
      // 它已经把"这股水是哪来的"说清楚了 —— 羽流不必再占满整屏来证明自己。
      const pw = w * 0.98;
      const ph = h * 0.82;
      // 水越深，羽流越淡（这是雾化，不是随手调的透明度）
      const fog = clamp(1 - this.depth * 0.45, 0.42, 1);
      // 神圣结局：排污的羽流跟着污染一起退掉（管口本身留着 —— 那是"人来过"的证据）
      const outFade = 1 - clamp(this.clearK, 0, 1);

      // 1) 浑浊云：以管口为中心铺到半屏。它画在羽流**之前** ——
      //    羽流的亮绿要压在这层脏水上面，才有"从里面涌出来"的感觉。
      const murkCv = this._murkTex();
      if (murkCv) {
        ctx.save();
        ctx.globalAlpha = (0.72 + this.murk * 0.20) * fog * outFade;
        ctx.drawImage(murkCv, ox - w * 0.85, oy - h * 0.12, w * 1.70, h * 1.18);
        ctx.restore();
      }

      // 2) 羽流：两层 —— 浓的核 + 散的边。
      //    三层就是三次半屏混合，画面看不出差别，帧率先掉。
      const plume = this._plumeTex();
      if (plume) {
        ctx.save();
        const layers = [
          // 核心层不旋转：它必须是"一根柱"，一转就散
          { a: (0.82 + this.murk * 0.18) * fog * outFade, sx: 0.52, rot: 0.0, dx: -0.01 },
          { a: (0.34 + this.murk * 0.14) * fog * outFade, sx: 1.04, rot: 0.16, dx: -0.10 },
        ];
        for (const L of layers) {
          ctx.globalAlpha = L.a;
          ctx.save();
          ctx.translate(ox, oy + h * 0.015);
          ctx.rotate(L.rot);
          ctx.drawImage(plume, pw * L.dx, 0, pw * L.sx, ph);
          ctx.restore();
        }
        ctx.restore();
      }

      // 3) 水面上的管口：水面被染出一块荧光绿，外面一圈浑
      ctx.save();
      ctx.globalAlpha = 0.62 * outFade;
      ctx.fillStyle = 'rgba(92,116,44,1)';
      ctx.beginPath();
      ctx.ellipse(ox + w * 0.01, oy + 2, w * 0.14, h * 0.016, 0, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.55 * outFade;
      ctx.fillStyle = 'rgba(198,226,88,1)';
      ctx.beginPath();
      ctx.ellipse(ox + w * 0.005, oy + 2, w * 0.055, h * 0.007, 0, 0, TAU);
      ctx.fill();
      ctx.restore();

      // 3) 管道：两根桩 + 一节粗管（顶面有月光，管口是黑的）
      ctx.save();
      ctx.fillStyle = 'rgba(9,14,17,0.96)';
      // 桩
      ctx.fillRect(ox - w * 0.115, oy - h * 0.022, w * 0.007, h * 0.030);
      ctx.fillRect(ox - w * 0.050, oy - h * 0.022, w * 0.007, h * 0.026);
      // 管身
      const py0 = oy - h * 0.034;
      const ph0 = h * 0.016;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(ox - w * 0.150, py0, w * 0.160, ph0, ph0 * 0.45);
      else ctx.rect(ox - w * 0.150, py0, w * 0.160, ph0);
      ctx.fill();
      // 工业警示条纹：黄黑斜条，clip 在管身上。
      // 核废水必须"一眼看出来是人干的"—— 一根纯黑管子在深蓝水里
      // 只会被当成又一截沉船，读不出"排污"这两个字。
      ctx.save();
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(ox - w * 0.150, py0, w * 0.160, ph0, ph0 * 0.45);
      else ctx.rect(ox - w * 0.150, py0, w * 0.160, ph0);
      ctx.clip();
      ctx.fillStyle = 'rgba(216,180,54,0.66)';
      for (let i = -2; i < 10; i++) {
        ctx.save();
        ctx.translate(ox - w * 0.150 + i * w * 0.024, py0);
        ctx.rotate(0.62);
        ctx.fillRect(0, -ph0 * 2, w * 0.011, ph0 * 4);
        ctx.restore();
      }
      ctx.restore();

      // 管顶的月光：一条很细的亮线
      ctx.strokeStyle = 'rgba(146,176,190,0.30)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox - w * 0.145, py0 + 1.2);
      ctx.lineTo(ox + w * 0.004, py0 + 1.2);
      ctx.stroke();
      // 管口：一圈更暗的口子，里面是被排出来的水
      ctx.fillStyle = 'rgba(46,54,28,0.95)';
      ctx.beginPath();
      ctx.ellipse(ox + w * 0.008, py0 + ph0 * 0.5, w * 0.010, ph0 * 0.46, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // ---- 缠上来的塑料：碎片往鲸身上收，然后海里那件东西就没了 ----
    if (this.wraps.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const p of this.wraps) {
        const x = this.screenX(p.x);
        const y = sy(p.y);
        if (y < -40 || y > h + 40) continue;
        if (p.ring) {
          // 收窄的水环：从垃圾原位朝鲸的方向缩
          const k = 1 - p.life;
          ctx.globalAlpha = p.life * 0.34;
          ctx.strokeStyle = 'rgba(226,236,226,1)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(x, y, w * (0.02 + k * 0.05), h * (0.006 + k * 0.014), 0, 0, TAU);
          ctx.stroke();
        } else {
          ctx.globalAlpha = p.life * 0.52;
          ctx.fillStyle = 'rgba(232,240,226,1)';
          ctx.beginPath();
          ctx.arc(x, y, p.r * (w / 390), 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // ---- 血雾：受伤的证据。它往上飘，海鸥看得见 ----
    if (this.blood.length) {
      const bt = this._bloodTex();
      ctx.save();
      for (const b of this.blood) {
        const x = this.screenX(b.x);
        const y = sy(b.y);
        if (y < -40 || y > h + 40) continue;
        const r = b.r * (w / 390) * (2.1 - b.life) * 1.40;
        ctx.globalAlpha = clamp(b.life, 0, 1) * 0.52;
        if (bt) ctx.drawImage(bt, x - r, y - r, r * 2, r * 2);
      }
      ctx.restore();
    }

    // =====================================================================
    //  海面之上：城市、冰山、灯塔、船队
    //
    //  这一整块只有"跃出海面"时才会进入画面 —— 它是另一个世界。
    //  玩家在水下待得越久，越容易忘记上面还有东西；而上面那些东西，
    //  正是让他没法安心待在水下的原因。
    // =====================================================================
    const seaY = sy(0);
    if (seaY > -h * 0.12) {
    // ---- 油污：水面被盖住。这不是障碍，是把"呼吸"这条路堵死 ----
    const slick = this.kit.find((t) => t.type === 'slick');
    if (slick) {
      const y0 = sy(slick.top);
      const y1 = sy(slick.bottom);
      // 沥青只铺在右区那一截水面上 —— 它不是整个海面的盖子，
      // 是"那一片"海面已经不能呼吸了。
      const sx0 = this.screenX(slick.lat - slick.wLat * 0.5);
      const sw0 = slick.wLat * SX * w;
      if (y1 > -40 && y0 < h + 40 && sw0 > 1) {
        ctx.drawImage(this._slickTex(), sx0, y0, sw0, Math.max(1, y1 - y0));
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.05 + Math.sin(this.waveT * 0.8 + slick.ph) * 0.02;
        ctx.drawImage(this._iridTex(), sx0, y0, sw0, 26);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }

      // ---- 冰山：远处正在消失的东西 ----
      // 用户定版："要和城市分离，而且要有空间距离感。"
      // 三件事让它"远"而不是"小"：
      //   ① 视差 0.82 —— 镜头横移时它走得比近处慢；
      //   ② 颜色向天色收敛（蓝灰、低对比），轮廓不描边；
      //   ③ 水线抬到海平线上方 2px —— 它在地平线**后面**，不是插在水里。
      // 少任何一条，它就是"海平线上贴了一块白纸"。
      for (const t of this.kit) {
        if (t.type !== 'berg') continue;
        const par = t.far ? 0.82 : 1;
        const x = w * (0.5 + (t.lat - this.camLat * par) * SX);
        const bw = t.w * w;
        if (x < -bw * 1.4 || x > w + bw * 1.4) continue;
        const by = seaY - h * 0.004;          // 抬一点 = 更远（水线往海平线收）
        ctx.save();
        // 水上部分：一座有主峰、有肩、有碎角的冰
        ctx.fillStyle = 'rgba(168,196,212,0.50)';
        ctx.beginPath();
        ctx.moveTo(x - bw * 0.50, by);
        ctx.lineTo(x - bw * 0.36, by - bw * 0.16);
        ctx.lineTo(x - bw * 0.22, by - bw * 0.13);
        ctx.lineTo(x - bw * 0.11, by - bw * 0.31);
        ctx.lineTo(x + bw * 0.02, by - bw * 0.42);   // 主峰
        ctx.lineTo(x + bw * 0.14, by - bw * 0.24);
        ctx.lineTo(x + bw * 0.25, by - bw * 0.26);
        ctx.lineTo(x + bw * 0.36, by - bw * 0.10);
        ctx.lineTo(x + bw * 0.48, by);
        ctx.closePath();
        ctx.fill();
        // 背光面：右侧压暗一档。没有这一笔，整块冰是一张灰色剪影。
        ctx.fillStyle = 'rgba(96,132,156,0.30)';
        ctx.beginPath();
        ctx.moveTo(x + bw * 0.02, by - bw * 0.42);
        ctx.lineTo(x + bw * 0.14, by - bw * 0.24);
        ctx.lineTo(x + bw * 0.25, by - bw * 0.26);
        ctx.lineTo(x + bw * 0.36, by - bw * 0.10);
        ctx.lineTo(x + bw * 0.48, by);
        ctx.lineTo(x + bw * 0.02, by);
        ctx.closePath();
        ctx.fill();
        // 裂缝：一道，从主峰往下。裂了才是"在崩裂"，不是"一座冰山"。
        ctx.strokeStyle = 'rgba(88,124,148,0.50)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + bw * 0.02, by - bw * 0.41);
        ctx.lineTo(x - bw * 0.02, by - bw * 0.24);
        ctx.lineTo(x + bw * 0.05, by - bw * 0.12);
        ctx.stroke();
        // 冰脚：贴近水线的一层亮，是它自己在水里的倒影
        ctx.globalAlpha = 0.30;
        ctx.fillStyle = 'rgba(206,228,238,1)';
        ctx.beginPath();
        ctx.ellipse(x, by + 1.5, bw * 0.42, Math.max(2, bw * 0.020), 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
        // 远处的雾：整块冰上再盖一层天色，压掉对比度（大气透视）
        const hz = ctx.createLinearGradient(0, by - bw * 0.44, 0, by);
        hz.addColorStop(0, 'rgba(46,74,98,0.30)');
        hz.addColorStop(1, 'rgba(36,62,84,0.06)');
        ctx.fillStyle = hz;
        ctx.beginPath();
        ctx.moveTo(x - bw * 0.50, by);
        ctx.lineTo(x - bw * 0.11, by - bw * 0.31);
        ctx.lineTo(x + bw * 0.02, by - bw * 0.42);
        ctx.lineTo(x + bw * 0.25, by - bw * 0.26);
        ctx.lineTo(x + bw * 0.48, by);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // ---- 城市：写字楼 + 工厂。海和城只隔一条线 ----
      // 上一版是 16 个等宽矮方块，读起来像"围栏"。真正常见的夜景天际线是：
      // 几栋高的写字楼（成排的窗灯）、几栋矮的、以及会冒烟的工厂。
      // 楼群本身烘焙成一张图（每帧几百个窗格太贵），烟是活的、逐帧画。
      //
      // 城现在从 CITY_LAT0 起、往右铺 1.45 屏 —— 它是一段海岸线，
      // 左端有真正的起点（见 _cityTex 前 0.055W 只许矮楼），
      // 所以镜头往左拉时，城市会**真的走完**，剩下的只有海。
      // 烟囱/车灯必须用同一个 tx —— 否则楼走了、烟留在原地。
      const cityW = w * CITY_W_SCREEN;
      for (const t of this.kit) {
        if (t.type !== 'city') continue;
        const base = Math.max(seaY, -h * 0.05);
        const tex = this._cityTex();
        const tx = this.screenX(CITY_LAT0);
        if (tex) {
          ctx.drawImage(tex, tx, base - tex.height, cityW, tex.height);
        }

        // 工厂的烟：两股，往左上飘。月亮在右上方，烟绝不能从月亮前面过。
        const chim = [0.30, 0.62];
        for (let ci = 0; ci < chim.length; ci++) {
          const cx = tx + cityW * chim[ci];
          const cy = base - h * (0.052 + ci * 0.006);
          if (cx < -w * 0.4 || cx > w * 1.4) continue;
          ctx.save();
          for (let i = 0; i < 14; i++) {
            const k = i / 14;
            const t2 = (this.waveT * 0.055 + ci * 0.5 + k) % 1;
            const px = cx - t2 * w * 0.20 + Math.sin(t2 * 5 + ci) * w * 0.018;
            const py = cy - t2 * h * 0.092;
            const r = w * (0.014 + t2 * 0.040);
            ctx.globalAlpha = (1 - t2) * 0.19;
            ctx.fillStyle = 'rgba(138,152,164,1)';
            ctx.beginPath();
            ctx.arc(px, py, r, 0, TAU);
            ctx.fill();
          }
          ctx.restore();
        }

        // 烟囱本身（在楼群图上没画，得跟烟对齐）
        for (let ci = 0; ci < chim.length; ci++) {
          const cx = tx + cityW * chim[ci];
          if (cx < -w * 0.4 || cx > w * 1.4) continue;
          const cy = base - h * (0.052 + ci * 0.006);
          ctx.fillStyle = 'rgba(4,9,13,0.96)';
          ctx.fillRect(cx - w * 0.005, cy, w * 0.010, h * 0.052);
          ctx.fillStyle = 'rgba(6,12,16,1)';
          ctx.fillRect(cx - w * 0.008, cy - 2, w * 0.016, 3);
        }
      }

      // ---- 核工厂：「看疯狂的实验」的**来源** ----
      // 上一版只有一支排污口（水里的羽流），厂本身不存在 ——
      // 玩家看见一股黄绿色的水从沙子里冒出来，读作"地热"，不是"有人干的"。
      // 用户："现在空间足够，把核工厂做出来。"
      //
      // 它必须一眼可辨，且不靠文字：双曲线冷却塔是全世界唯一认不错的三样东西
      // 之一（另外两样是埃菲尔铁塔和风车）。所以塔是主体，其余都是配角：
      //   双曲线塔 ×2（腰细、底宽、顶冒白汽）→ 反应堆穹顶 → 汽轮机房 → 三根排水管
      // 排水管往左伸进海里，正好接上 outfall 那股羽流 —— 上下两半终于对上了。
      for (const t of this.kit) {
        if (t.type !== 'nplant') continue;
        const x = this.screenX(t.lat);
        const span = w * 0.34;
        if (x + span < -w * 0.2 || x - span > w * 1.2) continue;
        const base = Math.max(seaY, -h * 0.05);
        // 比例按真塔量：底径 ≈ 高度的 0.66（一半 = 0.33）。
        // 上一版是 0.046w / 0.158h（0.27），在屏幕上读作"两根烟囱"——
        // 冷却塔的辨识度全靠这个"矮胖 + 大腰"，细高就变成了烟囱。
        const tw = w * 0.072;          // 塔底半宽
        const th = h * 0.208;          // 塔高
        ctx.save();

        // 1) 汽轮机房：一条低矮的长盒子，把两座塔和穹顶连起来
        ctx.fillStyle = 'rgba(7,13,18,0.97)';
        ctx.fillRect(x - w * 0.02, base - h * 0.058, w * 0.21, h * 0.058);
        // 顶沿只留一丝冷光：0.14 的亮线会把整个厂房描成一个"盒子"，
        // 而真实的夜里的厂房是没有边的，只有一条被月光扫到的边。
        ctx.fillStyle = 'rgba(96,128,142,0.07)';
        ctx.fillRect(x - w * 0.02, base - h * 0.058, w * 0.21, 1);
        // 厂房上的三扇窗：还亮着。这里有人在上班。
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = `rgba(255,206,138,${0.30 + (i % 2) * 0.12})`;
          ctx.fillRect(x + w * (0.005 + i * 0.055), base - h * 0.040, w * 0.026, h * 0.008);
        }

        // 2) 反应堆穹顶：半个球，压在最右端
        const dx = x + w * 0.145;
        ctx.fillStyle = 'rgba(9,16,22,0.98)';
        ctx.beginPath();
        ctx.arc(dx, base - h * 0.058, w * 0.042, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        // 穹顶的受光边（月光在右上）
        ctx.strokeStyle = 'rgba(126,164,180,0.26)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(dx, base - h * 0.058, w * 0.042, -Math.PI * 0.84, -Math.PI * 0.18);
        ctx.stroke();

        // 3) 双曲线冷却塔 ×2。shape() 只负责轮廓，两座塔共用一套曲线。
        const tower = (cx, k) => {
          const bw = tw * k;
          const hh = th * k;
          const top = base - hh;
          ctx.beginPath();
          ctx.moveTo(cx - bw, base);
          // 左腰：底部 1.0 → 腰部 0.42（最细）→ 顶口 0.60。
          // 这个 0.42 是**夸张过的**：真实的塔腰是 0.46~0.50 底宽，
          // 但在手机上（塔只有 40px 宽）那个差别完全看不出来，
          // 剪影读作"锥形烟囱"。牺牲 8% 的物理准确，换一眼认出这是冷却塔。
          ctx.bezierCurveTo(cx - bw * 0.46, base - hh * 0.40, cx - bw * 0.42, base - hh * 0.72, cx - bw * 0.60, top);
          ctx.lineTo(cx + bw * 0.60, top);
          ctx.bezierCurveTo(cx + bw * 0.42, base - hh * 0.72, cx + bw * 0.46, base - hh * 0.40, cx + bw, base);
          ctx.closePath();
          ctx.fillStyle = 'rgba(8,14,19,0.98)';
          ctx.fill();
          // 塔口：从下往上看，看不到口里面，只有"远沿一道亮线 + 近沿一道暗弧"。
          // 上一版画了一个椭圆环 —— 在屏幕上读作"杯子口"，不像塔。
          ctx.strokeStyle = 'rgba(160,192,206,0.26)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(cx - bw * 0.60, top);
          ctx.lineTo(cx + bw * 0.60, top);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(2,6,10,0.72)';
          ctx.beginPath();
          ctx.ellipse(cx, top + hh * 0.005, bw * 0.60, hh * 0.005, 0, 0, Math.PI);
          ctx.stroke();
          // 塔身的横向箍：三道极淡的弧。混凝土塔是一圈一圈浇出来的。
          ctx.strokeStyle = 'rgba(86,116,132,0.13)';
          ctx.lineWidth = 1;
          for (let i = 1; i <= 3; i++) {
            const u = i / 4;
            const yy = base - hh * u;
            // 箍的宽度跟塔身同一条曲线：腰部最窄
            const ww2 = bw * (1 - 0.55 * Math.sin(Math.PI * u * 0.82));
            ctx.beginPath();
            ctx.moveTo(cx - ww2, yy);
            ctx.quadraticCurveTo(cx, yy + hh * 0.02, cx + ww2, yy);
            ctx.stroke();
          }
          // 塔顶的白汽：冷却塔冒的永远是**白汽**，不是黑烟。
          // 这一点区分生死攸关：黑烟 = 工厂，白汽 = 冷却。
          // 颗粒数要多、单颗要淡：9 颗 0.115 是一串珠子，18 颗 0.055 才是一片汽。
          ctx.globalCompositeOperation = 'lighter';
          for (let i = 0; i < 18; i++) {
            const t2 = (this.waveT * 0.075 * k + i / 18) % 1;
            const px = cx - t2 * w * 0.095 + Math.sin(t2 * 4.2 + cx) * w * 0.016;
            const py = top - t2 * h * 0.085;
            const r = w * (0.016 + t2 * 0.048) * k;
            ctx.globalAlpha = (1 - t2) * 0.055;
            ctx.fillStyle = 'rgba(206,222,230,1)';
            ctx.beginPath();
            ctx.arc(px, py, r, 0, TAU);
            ctx.fill();
          }
          ctx.globalCompositeOperation = 'source-over';
          // 塔顶的红色航空灯：一闪一闪。这是整座厂唯一"活着"的信号。
          const blink = Math.sin(this.waveT * 1.6 + cx * 0.01) > 0.5;
          if (blink) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.75;
            ctx.fillStyle = 'rgba(255,72,58,1)';
            ctx.beginPath();
            ctx.arc(cx, top - 1.5, Math.max(1.3, w * 0.0042), 0, TAU);
            ctx.fill();
            ctx.globalAlpha = 0.16;
            ctx.beginPath();
            ctx.arc(cx, top - 1.5, Math.max(4, w * 0.016), 0, TAU);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
          }
        };
        // 两座塔必须**分开**：上一版塔底半宽 0.062w、中心只隔 0.077w，
        // 两座塔是叠在一起的，整座厂于是变成一块黑方块 —— 双曲线轮廓全被吃掉。
        tower(x - w * 0.240, 1.0);
        tower(x + w * 0.020, 0.90);
        ctx.restore();

        // 4) 排水管：三根，从厂房左侧伸进海里。
        //    它们压低到水面附近，管口有一圈病态的暖光 —— 水是热的。
        ctx.save();
        const py = base + h * 0.004;
        for (let i = 0; i < 3; i++) {
          const y0 = py + i * h * 0.007;
          const len = w * (0.115 + i * 0.018);
          const thick = Math.max(2, h * 0.0055);
          ctx.fillStyle = 'rgba(10,18,22,0.94)';
          ctx.fillRect(x - len, y0, len, thick);
          // 管口的暖光：和黄绿色的羽流同色，但更暗 —— 它是源头，不是它本身
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.22 + i * 0.05;
          ctx.fillStyle = 'rgba(214,236,96,1)';
          ctx.beginPath();
          ctx.ellipse(x - len, y0 + thick * 0.5, w * 0.010, thick * 0.9, 0, 0, TAU);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        // 水线以下被排污染出来的一条脏带：从管口往左淡出
        const pgrad = ctx.createLinearGradient(x - w * 0.20, base, x, base);
        pgrad.addColorStop(0, 'rgba(150,176,60,0)');
        pgrad.addColorStop(1, 'rgba(150,176,60,0.16)');
        ctx.fillStyle = pgrad;
        ctx.fillRect(x - w * 0.20, base, w * 0.20, h * 0.026);
        ctx.restore();
      }

      // ---- 灯塔：岸上的那一盏。忽明忽灭，是这条海岸线唯一的坐标 ----
      for (const t of this.kit) {
        if (t.type !== 'lighthouse') continue;
        const x = this.screenX(t.lat);
        const y = seaY;
        ctx.save();
        // 礁石
        ctx.fillStyle = 'rgba(3,8,12,0.96)';
        ctx.beginPath();
        ctx.moveTo(x - 38, y + 10);
        ctx.quadraticCurveTo(x - 20, y - 12, x + 4, y - 5);
        ctx.quadraticCurveTo(x + 26, y + 1, x + 42, y + 10);
        ctx.closePath();
        ctx.fill();
        // 塔身
        ctx.beginPath();
        ctx.moveTo(x - 7, y - 4);
        ctx.lineTo(x - 4, y - h * 0.125);
        ctx.lineTo(x + 4, y - h * 0.125);
        ctx.lineTo(x + 7, y - 4);
        ctx.closePath();
        ctx.fill();
        const ly = y - h * 0.135;
        if (t.on) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = 'rgba(255,238,190,1)';
          for (let i = 3; i >= 1; i--) {
            ctx.globalAlpha = 0.05 * t.k;
            ctx.beginPath();
            ctx.arc(x, ly, 5 + i * 10, 0, TAU);
            ctx.fill();
          }
          // 扫过海面的光柱：它照的是水上，照不到你
          ctx.globalAlpha = 0.05 * t.k;
          ctx.beginPath();
          ctx.moveTo(x, ly);
          ctx.lineTo(x - w * 0.36, y + h * 0.02);
          ctx.lineTo(x - w * 0.30, y + h * 0.06);
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = 0.88 * t.k;
          ctx.beginPath();
          ctx.arc(x, ly, 3.2, 0, TAU);
          ctx.fill();
        } else {
          ctx.globalAlpha = 0.34;
          ctx.fillStyle = 'rgba(130,120,96,1)';
          ctx.beginPath();
          ctx.arc(x, ly, 2.1, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }

      // ---- 船队：满载而去 ----
      // 渔船在夜里是灯火通明的：一排渔灯把海面照成橙色，灯火倒在水里。
      // 越到后期船越多、灯越亮 —— 「海上谁领唱满载而去的歌」。
      //
      // **不能等距同高**：第一版是 8 艘同 y、同间隔、每艘 6 盏灯排成一行，
      // 在手机屏上读起来是"一排亮着窗的楼房"，不是船队。真实夜海里的船队是
      // 错落的 —— 近的船大、压得低、亮；远的船只剩几点灯，几乎贴着海平线。
      // 所以每艘船的三件事都带抖动：纵向位置、大小、灯的个数。
      const stage = this.stage;
      const boatN = Math.min(9, 3 + Math.round(stage * 1.5));
      const lampA = 0.5 + stage * 0.14;
      const fleet = this.kit.filter((k) => k.type === 'fleet');
      // 稳定哈希：同一个 bi 每帧得到同一个值，船不会抖成癫痫
      const H = (n) => {
        const v = Math.sin((n + 1) * 12.9898 + 4.1414) * 43758.5453;
        return v - Math.floor(v);
      };
      for (let bi = 0; bi < boatN; bi++) {
        const t = fleet[bi % Math.max(1, fleet.length)];
        if (!t) break;
        const dk = H(bi * 3.7);              // 0 = 最远，1 = 最近
        const far = dk < 0.34;               // 远处的船：只给灯，不给船体
        // 横向：均匀铺开后加抖动，别排成栅栏
        const baseLat = -0.94 + (bi + 0.5) * (1.88 / boatN);
        const lat = baseLat + (H(bi * 7.1) - 0.5) * (0.9 / boatN) + Math.sin(this.waveT * 0.10 + t.ph) * 0.012;
        const x = this.screenX(lat);
        // 远的靠上（贴海平线），近的压下来；这是唯一能读出纵深的线索
        const y = seaY + h * (0.004 + dk * 0.020);
        const s = t.scale * (w / 390) * (0.40 + stage * 0.035) * (0.70 + dk * 0.52);
        if (y > h + 90 || y < -h * 0.32) continue;

        ctx.save();
        ctx.globalAlpha = 0.55 + dk * 0.42;
        // 每艘船微微歪一点：一排完全水平的船也是"楼房"感的来源
        ctx.translate(x, y);
        ctx.rotate((H(bi * 5.3) - 0.5) * 0.035);
        ctx.translate(-x, -y);

        if (!far) {
          // 船体：深蓝而不是纯黑 —— 纯黑剪影像纸板，被灯照着的船一定带一点颜色。
          // 船首要抬起来（一艘平顶平底的方盒子，怎么画都是驳船/楼房）。
          ctx.fillStyle = 'rgba(10,20,30,0.96)';
          ctx.beginPath();
          ctx.moveTo(x - 34 * s, y - 4 * s);
          ctx.quadraticCurveTo(x - 8 * s, y + 9 * s, x + 18 * s, y + 5 * s);
          ctx.lineTo(x + 36 * s, y - 2 * s);      // 船首：更高、更尖
          ctx.lineTo(x + 30 * s, y - 13 * s);
          ctx.lineTo(x - 20 * s, y - 16 * s);      // 甲板线往船首翘
          ctx.closePath();
          ctx.fill();
          // 驾驶楼
          ctx.fillRect(x - 12 * s, y - 27 * s, 18 * s, 13 * s);
          // 上缘月光
          ctx.strokeStyle = 'rgba(158,198,218,0.28)';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(x + 36 * s, y - 4 * s);
          ctx.lineTo(x + 26 * s, y - 14 * s);
          ctx.lineTo(x - 24 * s, y - 14 * s);
          ctx.stroke();
          // 桅杆 + 吊臂
          ctx.strokeStyle = 'rgba(10,20,30,0.96)';
          ctx.lineWidth = 1.1 * s;
          ctx.beginPath();
          ctx.moveTo(x - 3 * s, y - 27 * s);
          ctx.lineTo(x - 7 * s, y - 54 * s);
          ctx.moveTo(x + 4 * s, y - 14 * s);
          ctx.lineTo(x + 30 * s, y - 34 * s);
          ctx.stroke();
        }

        // ---- 灯。渔船夜里不是一盏灯，是一串 ----
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,224,170,1)';
        if (!far) {
          // 桅顶灯
          ctx.globalAlpha = 0.9 * lampA;
          ctx.beginPath();
          ctx.arc(x - 6 * s, y - 53 * s, 1.6 * s, 0, TAU);
          ctx.fill();
          ctx.globalAlpha = 0.18 * lampA;
          ctx.beginPath();
          ctx.arc(x - 6 * s, y - 53 * s, 7 * s, 0, TAU);
          ctx.fill();
          // 驾驶楼窗灯
          ctx.globalAlpha = 0.75 * lampA;
          ctx.fillStyle = 'rgba(255,214,150,1)';
          ctx.fillRect(x - 9 * s, y - 24 * s, 3 * s, 2.4 * s);
          ctx.fillRect(x - 4 * s, y - 24 * s, 3 * s, 2.4 * s);
          ctx.fillStyle = 'rgba(255,224,170,1)';
        }
        // 船舷渔灯：**不是一排等距亮点**。
        // 上一版每艘船 6 盏灯等距排开 + 每盏下面 4 段等长倒影，在 390pt 的屏上
        // 就是"楼房的窗格"。真实夜里的渔船是 2~3 点灯 + 水面一团晕开的光。
        const lampN = far ? 1 : 2 + Math.round(H(bi * 9.1) * 2);
        for (let li = 0; li < lampN; li++) {
          const spread = far ? 5 * s : 34 * s;
          const lx = x - spread * 0.5 + (li * spread) / Math.max(1, lampN - 1) + (H(bi * 13 + li) - 0.5) * 4 * s;
          const ly = y - (far ? 2 : 10) * s + (H(bi * 11 + li) - 0.5) * 3 * s;
          ctx.globalAlpha = 0.95 * lampA * (far ? 0.7 : 1);
          ctx.beginPath();
          ctx.arc(lx, ly, (far ? 1.8 : 2.4) * s, 0, TAU);
          ctx.fill();
          ctx.globalAlpha = 0.14 * lampA;
          ctx.beginPath();
          ctx.arc(lx, ly, (far ? 4 : 6.5) * s, 0, TAU);
          ctx.fill();
        }
        // 水面倒影：整艘船一条晕开的暖光，长度不齐 —— 比一排等长的小方块真。
        // 有倒影，灯才"在水上"，而不是贴在船舷上。
        const rw = (far ? 6 : 22) * s;
        ctx.globalAlpha = 0.085 * lampA;
        ctx.fillStyle = 'rgba(255,206,140,1)';
        ctx.beginPath();
        ctx.ellipse(x, y + 9 * s, rw, 5 * s, 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.20 * lampA;
        for (let ri = 0; ri < 3; ri++) {
          const rwid = rw * (0.8 - ri * 0.2) * (0.7 + H(bi * 17 + ri) * 0.6);
          ctx.fillRect(x - rwid * 0.5, y + (5 + ri * 5) * s, rwid, (1.8 - ri * 0.35) * s);
        }
        ctx.restore();
      }

      // ---- 冰山消融：第三阶段起，它裂了。碎冰漂走，回不来了 ----
      if (stage >= 3) {
        for (const t of this.kit) {
          if (t.type !== 'berg') continue;
          // 视差要和本体一致，否则碎冰会从冰山身上"滑开"
          const par = t.far ? 0.82 : 1;
          const bx = w * (0.5 + (t.lat - this.camLat * par) * SX);
          const bw = t.w * w;
          if (bx < -bw * 1.6 || bx > w + bw * 1.6) continue;
          ctx.save();
          // 碎冰：从冰山右肩崩下来的两块，随时间漂远。
          // 上一版在冰山本体上开了个 destination-out 的洞 ——
          // 那是在**主画布**上挖洞，挖穿的是天空，不是冰山（露出页面底色）。
          // 现在整个效果只做加法：碎冰漂走 + 本体那道裂缝变深，不挖任何东西。
          for (let ci = 0; ci < 2; ci++) {
            const off = (ci + 1) * bw * 0.10 + this.waveT * 2.2 * (ci + 1);
            const cx = bx + bw * (0.30 + ci * 0.10) + off * 0.20;
            const cy = seaY + Math.sin(this.waveT * 0.4 + ci) * 2;
            const sc = bw * (0.026 - ci * 0.006);
            ctx.fillStyle = `rgba(176,204,220,${0.52 - ci * 0.16})`;
            ctx.beginPath();
            ctx.moveTo(cx - sc, cy);
            ctx.lineTo(cx - sc * 0.3, cy - sc * 1.6 - ci * 2);
            ctx.lineTo(cx + sc * 0.7, cy - sc * 0.5);
            ctx.lineTo(cx + sc * 1.1, cy);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // ---- 城市：车水马龙。第二阶段起，楼群里有了移动的光 ----
      if (stage >= 2) {
        const base = Math.max(seaY, -h * 0.05);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let ci = 0; ci < 3; ci++) {
          // 车灯：一对（白前灯 + 红尾灯），沿海平线上方一条路往返
          const period = 9 + ci * 5;
          const ph = (this.waveT / period + ci * 0.37) % 1;
          // 车灯跑在**城市那张图**上：城从 CITY_LAT0 起、宽 1.45 屏，
          // 所以位置 = 图起点 + 图内行程。不这样算的话，镜头一动车灯就飘到楼外。
          const cityX0 = this.screenX(CITY_LAT0);
          const cw2 = w * CITY_W_SCREEN;
          const run = ph < 0.5 ? ph * 1.6 : (1 - ph) * 1.6;
          const cx = cityX0 + cw2 * (0.14 + run * 0.30 + 0.02 * ci);
          const cy = base - h * 0.012;
          const dir = ph < 0.5 ? 1 : -1;
          ctx.globalAlpha = 0.6;
          ctx.fillStyle = 'rgba(255,240,200,1)';
          ctx.fillRect(cx, cy - 1.2, 2.6, 1.6);
          ctx.fillStyle = 'rgba(255,120,90,1)';
          ctx.fillRect(cx - 3.4 * dir, cy - 1.2, 2.2, 1.6);
          ctx.globalAlpha = 0.12;
          ctx.beginPath();
          ctx.arc(cx, cy, 5, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // ---- 洋流：**看不出一条线，但能感到水在走** ----
    // 用户定版："洋流可以不明显，但玩家要能感受到是有，不是画几根线糊弄人。"
    // 上一版是十几条贯穿全屏的流线，读作"屏幕上划了几道白痕"。
    // 现在只有三层信号，全部靠**位移**而不是靠**形状**说话：
    //   a) 一层几乎看不见的亮带（水的密度不同）
    //   b) 两层速度不同的流痕（视差 → 有厚度）
    //   c) 沿流向被推着走的颗粒和上升的气泡（它们动，才证明水在动）
    const streakCv = this._streakTex();
    for (const t of this.kit) {
      if (t.type !== 'current') continue;
      const yc = sy(t.d);
      const hh = t.h * h * 2;
      const y0 = yc - hh * 0.5;
      if (y0 > h || y0 + hh < 0) continue;
      // 洋流现在只在自己那一段横向水域里（wLat）：
      // 三条都在左区，那是"渐暖"的地方。三屏全铺就成了三条横贯画面的亮线。
      const x0 = this.screenX(t.lat - t.wLat * 0.5);
      const bw = t.wLat * SX * w;
      if (bw < 4 || x0 > w || x0 + bw < 0) continue;
      const dir = t.dir;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, 0, bw, h);
      ctx.clip();
      ctx.translate(x0, 0);
      ctx.globalCompositeOperation = 'lighter';

      // a) 亮带：一条极淡的横向微光，中间亮两头淡。它会慢慢呼吸 ——
      //    不呼吸的话，玩家只会觉得"这里的背景图亮一点"。
      const pulse = 0.5 + 0.5 * Math.sin(this.waveT * 0.42 + t.ph);
      ctx.globalAlpha = (0.042 + pulse * 0.030) * (0.6 + this.depth * 0.5);
      // 渐变按"取整后的带高"缓存：主循环里不新建渐变对象。
      // 带高只在窗口尺寸变化时才变，所以这里实际上只建 1~2 次。
      const gk = Math.round(hh);
      if (!this._curGrad || this._curGrad.k !== gk) {
        const gr = ctx.createLinearGradient(0, 0, 0, gk);
        gr.addColorStop(0, 'rgba(120,200,222,0)');
        gr.addColorStop(0.42, 'rgba(150,222,240,1)');
        gr.addColorStop(1, 'rgba(120,200,222,0)');
        this._curGrad = { k: gk, g: gr };
      }
      ctx.translate(0, y0);
      ctx.fillStyle = this._curGrad.g;
      ctx.fillRect(0, 0, bw, hh);
      ctx.translate(0, -y0);

      // b) 流痕：一层。
      //    上一版两 layers 做视差，每层两次平铺 —— 实测单薄一层的数据量下
      //    frame() 从 0.98ms 涨到 1.6ms，而"厚度感"其实主要来自颗粒的位移差，
      //    不来自这两张贴图。所以合成一层，速度取中间值。
      if (streakCv) {
        const th = hh * 0.92;
        const tw = bw * 1.04;
        const spd = 22 * t.sp * 6;
        const off = (((this.waveT * spd * dir) % tw) + tw) % tw;
        ctx.globalAlpha = 0.38;
        const yy = y0 + hh * 0.06;
        for (let k = 0; k < 2; k++) {
          ctx.drawImage(streakCv, -off + k * tw, yy, tw, th);
        }
      }

      // c) 颗粒与气泡：这是"水在动"最直接的证据。
      //    颗粒贴着流向跑，气泡反着往上浮 —— 一对矛盾的方向，才是流体。
      for (let i = 0; i < 7; i++) {
        const u = ((this.waveT * (0.10 + (i % 3) * 0.035) * dir + i * 0.137) % 1 + 1) % 1;
        const px = u * bw;
        const py = y0 + hh * (0.16 + ((i * 53) % 71) / 71 * 0.68);
        const fade = Math.sin(u * Math.PI);
        ctx.globalAlpha = 0.36 * fade;
        ctx.fillStyle = 'rgba(198,236,248,1)';
        // 拖尾两点：一个点在动，一串点才是"被水带走的"
        ctx.beginPath(); ctx.arc(px, py, 1.35, 0, TAU); ctx.fill();
        ctx.globalAlpha = 0.16 * fade;
        ctx.beginPath(); ctx.arc(px - dir * 4, py, 1.0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(px - dir * 8, py, 0.8, 0, TAU); ctx.fill();
      }
      for (let i = 0; i < 4; i++) {
        const u = ((this.waveT * 0.055 + i * 0.27) % 1 + 1) % 1;
        const py = y0 + hh * 0.94 - u * hh * 0.86;   // 上浮
        const px = ((i * 0.29 + u * 0.34 * dir) * bw + bw) % bw;
        const r = 1.6 + (i % 2) * 1.1;
        const fade = Math.sin(u * Math.PI);
        ctx.globalAlpha = 0.24 * fade;
        ctx.strokeStyle = 'rgba(224,248,255,1)';
        ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 0.36 * fade;
        ctx.fillStyle = 'rgba(255,255,255,1)';
        ctx.beginPath(); ctx.arc(px - r * 0.34, py - r * 0.36, r * 0.30, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }

    // ---- 船：它从来不下来。它只在上面 ----
    for (const t of this.kit) {
      if (t.type !== 'boat') continue;
      const x = this.screenX(t.lat + Math.sin(this.waveT * 0.15 + t.ph) * 0.05);
      // 水面跑到画面外时，船影仍然贴着画面顶部露一点。
      // 从水下抬头，船是头顶的一块暗影 —— 看不见反而像"船凭空消失了"。
      const y = Math.max(sy(0), -h * 0.055);
      if (y > h + 90) continue;
      ctx.save();
      ctx.fillStyle = 'rgba(3,8,12,0.96)';
      ctx.beginPath();
      ctx.moveTo(x - w * 0.19, y - h * 0.010);
      ctx.quadraticCurveTo(x, y + h * 0.026, x + w * 0.19, y - h * 0.010);
      ctx.lineTo(x + w * 0.152, y - h * 0.046);
      ctx.lineTo(x - w * 0.152, y - h * 0.046);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(x - w * 0.048, y - h * 0.084, w * 0.096, h * 0.038);
      ctx.strokeStyle = 'rgba(3,8,12,0.96)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x - w * 0.02, y - h * 0.084);
      ctx.lineTo(x - w * 0.055, y - h * 0.19);
      ctx.stroke();
      // 吊臂：网和钩就是从这根东西上放下来的
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.03, y - h * 0.07);
      ctx.lineTo(x + w * 0.13, y - h * 0.028);
      ctx.stroke();
      ctx.restore();
    }

    // ---- 网：墙。只画到它真正挡住的那个深度 ----
    // 上一版是"一个大矩形 + 横竖正交网格"，在手机屏上就是一张方格纸：
    // 玩家读到的是辅助线，不是网。真实流网是三件事：菱形网目、下缘兜成一条弧、
    // 越往上越淡（水越深的地方才有光）。三样都补上，它才像块布挂在水里。
    for (const t of this.kit) {
      if (t.type !== 'net') continue;
      if (fadeK <= 0.01) continue;
      const open = 0.5 + Math.sin(this.waveT * 0.42 + t.ph) * 0.5;
      const half = t.w * 0.5 * (0.86 + open * 0.14);
      const x0 = this.screenX(t.lat - half);
      const x1 = this.screenX(t.lat + half);
      const ww = x1 - x0;
      if (ww < 8) continue;
      // 顶沿：浮网压在水面线以下（相机跃出水面时，网会在海平线上方露出一截，
      // 那看起来就是"渔网飘在天上"。网是从船上放进水里的，它永远不高于水面）；
      // 沉网有自己的 top，它本来就挂在中水层。
      const seaY = sy(0);
      const yTop = t.top != null ? sy(t.top) : Math.max(sy(-0.02), seaY);
      const yBot = sy(t.bottom);
      if (yBot < 0 || yTop > h) continue;
      const sag = 8 + open * 10;          // 下缘兜下去的那一点
      const cx = (x0 + x1) * 0.5;

      ctx.save();
      // 神圣结局里整张网一起淡出：globalAlpha 会乘进下面所有 rgba，
      // 所以只要在这里设一次，网目、浮子、鱼、血全跟着走。
      ctx.globalAlpha = fadeK;
      // 网的形状：上宽下收、底下兜一条弧。clip 之后所有线条都不会铺出网外。
      ctx.beginPath();
      ctx.moveTo(x0, yTop);
      ctx.lineTo(x1, yTop);
      ctx.lineTo(x1, yBot);
      ctx.quadraticCurveTo(cx, yBot + sag * 2, x0, yBot);
      ctx.closePath();
      // 【用户 2026-11-24】"渔网不要有漏洞"。
      // 上一版给每张网用 evenodd 挖了一个椭圆洞（"我在漏网之后"那个意象）。
      // 但在游戏里它读作**贴图破了**：玩家看见的是一张漏的网，不是一条逃出来的鲸；
      // 而且网是碰撞墙，墙上有个洞却不让人过，手感和画面直接打架。
      // 现在网是一整张：没有洞，挡就是挡。
      ctx.clip();

      // 网面只留一层极薄的暗：实心一铺就变成黑布帘。
      // 沉网更淡：它是被丢下的，早该烂得差不多了。
      ctx.fillStyle = t.top != null ? 'rgba(8,20,26,0.075)' : 'rgba(8,20,26,0.12)';
      ctx.fill();

      // 上缘的浮纲 + 浮子：一条亮绳。没有它，网就是"从天上垂下来的纱"；
      // 有了它，玩家立刻明白"这是船上放下来的"。这是整块网最便宜的一笔。
      // 沉网没有浮子 —— 它已经被丢下很久了，浮子早漂走了。
      if (t.top == null) {
        const fy = yTop + 5;
        ctx.strokeStyle = 'rgba(210,206,180,0.34)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x0, fy);
        ctx.quadraticCurveTo(cx, fy + 4, x1, fy);
        ctx.stroke();
        ctx.fillStyle = 'rgba(232,196,120,0.55)';
        for (let i = 1; i < 4; i++) {
          const k = i / 4;
          const bx = (1 - k) * (1 - k) * x0 + 2 * (1 - k) * k * cx + k * k * x1;
          const by = (1 - k) * (1 - k) * fy + 2 * (1 - k) * k * (fy + 4) + k * k * fy;
          ctx.beginPath();
          ctx.arc(bx, by, 2.6, 0, TAU);
          ctx.fill();
        }
      } else {
        // 沉网的上缘：一根被水压弯的旧绳，两头断着
        ctx.strokeStyle = 'rgba(146,150,132,0.22)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x0 - ww * 0.04, yTop);
        ctx.quadraticCurveTo(cx, yTop + 7, x1 + ww * 0.05, yTop + 2);
        ctx.stroke();
      }

      const cell = 13 * (w / 390);
      const slope = 0.62;                  // 约 58°，接近真实网目的夹角
      const yA = Math.max(yTop, -60);
      const yB = Math.min(yBot + sag * 2, h + 60);
      const span = yB - yA;
      if (span > 0) {
        // 菱形网目：两组斜线，一左一右。斜线读成"网"，正交读成"格"。
        // 一条 path 一次 stroke —— 两张网一帧也就六次绘制。
        // 分三段画是为了上缘淡出（主循环里不新建渐变对象）。
        for (let band = 0; band < 3; band++) {
          const ya = yA + (span * band) / 3;
          const yb = yA + (span * (band + 1)) / 3;
          const sh = yb - ya;
          ctx.strokeStyle = `rgba(158,196,210,${0.09 + band * 0.075})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let x = x0 - span * slope; x < x1 + span * slope; x += cell) {
            ctx.moveTo(x, ya);
            ctx.lineTo(x + sh * slope, yb);
            ctx.moveTo(x, ya);
            ctx.lineTo(x - sh * slope, yb);
          }
          ctx.stroke();
        }

        // ---- 网里的鱼 ----
        // 一张大网不可能空着。一半还在挣扎（身体拧成弧、尾巴抽动），
        // 一半已经不动了。血是重点 —— 「血引来了海鸥」不是比喻，网里就是一片红。
        //
        // 七张网之后这一块必须减量：原来的 10 条鱼 + 14 团血是按"两张网"配的，
        // 铺到七张就是满屏红斑，读作"贴图错误"。现在：
        //   浮网 7 条鱼 + 9 团血；沉网（幽灵网）4 条鱼、**没有血** ——
        //   一张被丢下很久的网，抓到的早烂掉了，只剩骨头和塑料。
        const nr = mulberry32(Math.round(t.ph * 1000) + 17);
        const netH = yBot - yTop;
        const ghost = t.top != null;
        // 先铺一层血雾：整张网的下半部分泛红（用血贴图，不用一堆硬椭圆）
        const bt = this._bloodTex();
        if (bt && !ghost) {
          ctx.save();
          for (let i = 0; i < 9; i++) {
            const bx = x0 + ww * (0.04 + nr() * 0.92);
            const by = yTop + netH * (0.30 + nr() * 0.66);
            const br = ww * (0.09 + nr() * 0.16);
            ctx.globalAlpha = (0.16 + nr() * 0.16) * fadeK;
            ctx.drawImage(bt, bx - br, by - br * 0.8, br * 2, br * 1.6);
          }
          ctx.restore();
        }

        ctx.save();
        const nFish = ghost ? 4 : 7;
        for (let i = 0; i < nFish; i++) {
          const fx = x0 + ww * (0.06 + nr() * 0.88);
          const fy = yTop + netH * (0.18 + nr() * 0.74);
          const fs = ww * (0.030 + nr() * 0.026);
          const alive = i % 2 === 0;               // 一半在挣扎
          const wig = alive ? Math.sin(this.waveT * 4.2 + i * 1.9) : 0;
          const ang = alive ? wig * 0.55 : (nr() - 0.5) * 1.4;
          ctx.save();
          ctx.translate(fx, fy);
          ctx.rotate(ang);
          // 鱼身：死鱼是灰白的，活的是青的；幽灵网里的只剩骨白
          ctx.fillStyle = ghost
            ? 'rgba(186,190,176,0.34)'
            : (alive ? 'rgba(132,166,168,0.72)' : 'rgba(158,172,168,0.55)');
          ctx.beginPath();
          ctx.ellipse(0, 0, fs * 1.9, fs * (alive ? 0.62 : 0.52), 0, 0, TAU);
          ctx.fill();
          // 尾巴：挣扎时甩
          ctx.beginPath();
          ctx.moveTo(-fs * 1.7, 0);
          ctx.lineTo(-fs * 3.0, -fs * (0.8 + wig * 0.3));
          ctx.lineTo(-fs * 3.0, fs * (0.8 - wig * 0.3));
          ctx.closePath();
          ctx.fill();
          // 鳃下一道血：每条网里的鱼都在流血
          ctx.fillStyle = 'rgba(150,34,32,0.55)';
          ctx.beginPath();
          ctx.ellipse(fs * 0.4, fs * 0.5, fs * 0.9, fs * 0.34, 0.2, 0, TAU);
          ctx.fill();
          ctx.restore();
        }
        // 挣扎的鱼甩出来的血丝：细、短、随机角度
        ctx.strokeStyle = 'rgba(150,36,34,0.34)';
        ctx.lineWidth = 1;
        for (let i = 0; i < 5; i++) {
          const sx = x0 + ww * (0.1 + nr() * 0.8);
          const sy2 = yTop + netH * (0.3 + nr() * 0.6);
          ctx.beginPath();
          ctx.moveTo(sx, sy2);
          ctx.lineTo(sx + (nr() - 0.5) * ww * 0.16, sy2 + (nr() - 0.5) * netH * 0.2);
          ctx.stroke();
        }
        ctx.restore();

        // 下缘的纲绳：网得有重量，不然像浮着的纱
        ctx.strokeStyle = 'rgba(12,26,32,0.88)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x0, yBot);
        ctx.quadraticCurveTo(cx, yBot + sag * 2, x1, yBot);
        ctx.stroke();
        // 坠子：沿纲绳挂一串
        ctx.fillStyle = 'rgba(10,24,30,0.92)';
        for (let i = 1; i < 6; i++) {
          const k = i / 6;
          // 二次贝塞尔在 k 处的点
          const px = (1 - k) * (1 - k) * x0 + 2 * (1 - k) * k * cx + k * k * x1;
          const py = (1 - k) * (1 - k) * yBot + 2 * (1 - k) * k * (yBot + sag * 2) + k * k * yBot;
          ctx.beginPath();
          ctx.arc(px, py, 2.2, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // ---- 鱼钩：线细到几乎看不见，只留一点反光 ----
    // 上一版把整根线从水面画到钩子：15 根贯穿全屏的直线，在竖屏上就是一张
    // 方格纸的经线（截图里最刺眼的那层网格就是它）。真实的长线在水里只有
    // 紧挨钩子的那一小截被光照到，往上一米就沉进黑里。
    // 所以只画 1.5 屏内的一小段，并且越往上越淡 —— 剩下的是黑，不是线。
    for (const t of this.kit) {
      if (t.type !== 'hook') continue;
      if (fadeK <= 0.01) continue;
      const x = this.screenX(t.lat + Math.sin(this.waveT * t.sp + t.ph) * 0.055);
      const y = sy(t.depth);
      if (y < -40 || y > h + 60) continue;
      const seg = Math.min(132, h * 0.16);
      ctx.save();
      ctx.globalAlpha = fadeK;
      for (let i = 0; i < 3; i++) {
        const y1 = y - 12 - (seg * i) / 3;
        const y2 = y - 12 - (seg * (i + 1)) / 3;
        ctx.strokeStyle = `rgba(170,206,216,${0.19 - i * 0.055})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y1);
        // 一点微弯：直线太硬，会像标尺
        ctx.quadraticCurveTo(
          x + Math.sin(this.waveT * 0.6 + t.ph + i) * 1.6,
          (y1 + y2) * 0.5,
          x, y2
        );
        ctx.stroke();
      }
      // 钩子本体
      ctx.strokeStyle = 'rgba(196,224,232,0.44)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y - 12);
      ctx.lineTo(x, y - 4);
      ctx.arc(x - 5, y - 4, 5, 0, Math.PI, false);
      ctx.stroke();
      ctx.restore();
    }

    // ---- 垃圾：乳白色蜉蝣。它不会腐朽，也不会走开 ----
    // 四种混着漂：袋子、瓶子、罐子、泡沫块。全是人类丢的，全都不烂。
    // 例外是"被缠上的那一件"—— 它不在海里了，它在鲸身上（见 _kit 的 plastic 分支）。
    for (const t of this.kit) {
      if (t.type !== 'plastic' || t.dead) continue;
      if (fadeK <= 0.01) continue;
      const x = this.screenX(t.lat + Math.sin(this.waveT * 0.5 + t.ph) * 0.02);
      const y = sy(t.depth);
      const pr = t.r * w * SX * 1.75;
      const L = LITTER_SHAPE[t.kind] || LITTER_SHAPE.bag;
      const hw = pr * L.w;
      const hh = pr * L.h;
      if (y < -hh * 2 || y > h + hh * 2) continue;
      const fog = clamp(1 - (t.depth - 0.3) * 0.62, 0.26, 1);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(this.waveT * 0.4 + t.ph) * 0.35 + t.ph);
      // 瓶子罐子会慢慢翻身：它们不甘心一直朝着一个方向
      ctx.globalAlpha = 0.58 * fog * fadeK;
      ctx.drawImage(this._litterTex(t.kind), -hw, -hh, hw * 2, hh * 2);
      ctx.restore();
    }

    // ---- 鱼群：不参与玩法，但水里有没有活物是两回事 ----
    if (this.fish.length) {
      ctx.save();
      // 幻象里鱼要亮：0.55 的 alpha 在深海是"隐约有东西"，
      // 而这句话说的是"鱼群绕着你转"——得真的看见。
      ctx.fillStyle = `rgba(178,226,240,${0.55 + this.visionK * 0.34})`;
      ctx.beginPath();
      for (const f of this.fish) {
        const x = this.screenX(f.lat);
        const y = sy(f.depth);
        if (y < -24 || y > h + 24 || x < -30 || x > w + 30) continue;
        // 3.4 → 5.0：3.4 在 390 宽屏上是 1.7~3.4px 的一个点，
        // 配上"鱼群绕着你转"这句词，玩家只会以为屏幕脏了。
        const s = f.size * (w / 390) * 5.0;
        // 身 + 尾合成一条路径，一次 fill；22 条鱼也只算一次绘制
        ctx.moveTo(x + s * 1.6, y);
        ctx.ellipse(x, y, s * 1.6, s * 0.66, 0, 0, TAU);
        ctx.moveTo(x - s * 1.4, y);
        ctx.lineTo(x - s * 2.3, y - s * 0.68);
        ctx.lineTo(x - s * 2.3, y + s * 0.68);
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }

    // ---- 海鸥：在天空里，但要**看得见** ----
    // 「血引来了海鸥」——它们从远处被血引过来，所以在天上慢慢地盘旋。
    // 上一版为了"别贴着水面"把它们放到月亮那一层（skyH 的 0.16），
    // 结果是平时根本进不了画面 —— 玩家只在跃到最高点那半秒才瞥见一眼。
    // 现在压到天空下缘（0.055），月亮还高悬在上面，鸟飞在月亮和水面之间。
    // 数量仍然等于暴露度：你越亮，天上盯你的眼睛越多。
    if (this.gulls.length) {
      const seaY = sy(0);
      if (seaY > -h * 0.2) {
        // 高度按"可见天空的比例"算，不按天空图的高度算。
        // 天空图有 1.08 屏，但平时只露出水面以上那一小条（0.28 屏）：
        // 按图算，跃出时鸟会贴着水皮；按条算，它永远在天空的中段。
        const gY = seaY * 0.60;
        if (gY > -60 && gY < h + 60) {
          ctx.save();
          for (let i = 0; i < this.gulls.length; i++) {
            const g = this.gulls[i];
            // 海鸥钉在世界的某个横向位置：它们在天上盘旋，但不会跟着镜头走
            const x = this.screenX(g.lat) + Math.sin(g.ph * 0.7 + i) * w * 0.02;
            if (x < -w * 0.15 || x > w * 1.15) continue;
            const y = gY + Math.sin(g.ph * 0.9 + i * 1.7) * h * 0.014;
            const s = (0.062 + g.r * 0.115) * w;
            const flap = Math.sin(g.ph * 3.4 + i) * 0.5 + 0.5;
            // 月光从右下打过来：翅尖亮、身体暗
            ctx.fillStyle = 'rgba(9,16,22,0.92)';
            ctx.beginPath();
            ctx.moveTo(x - s, y);
            ctx.quadraticCurveTo(x - s * 0.5, y - s * 0.62 * flap, x, y + s * 0.06);
            ctx.quadraticCurveTo(x + s * 0.5, y - s * 0.62 * flap, x + s, y);
            ctx.quadraticCurveTo(x + s * 0.5, y - s * 0.20 * flap, x, y + s * 0.20);
            ctx.quadraticCurveTo(x - s * 0.5, y - s * 0.20 * flap, x - s, y);
            ctx.fill();
            // 背光边缘：一两笔就够，鸟才有厚度
            ctx.strokeStyle = 'rgba(196,222,238,0.34)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, y + s * 0.06);
            ctx.quadraticCurveTo(x + s * 0.5, y - s * 0.62 * flap, x + s, y);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    }

    // ---- 疯狂的实验 ----
    // 「看疯狂的实验 将万物消灭」。
    // 不画实验室、不画仪器 —— 只画一排标本罐。
    // 罐里的东西看不清：看清了就是怪物设计，看不清才是"以后的形状"。
    for (const t of this.kit) {
      if (t.type !== 'lab') continue;
      const lx = this.screenX(t.lat);
      const ly = sy(t.depth);
      if (ly < -h * 0.5 || ly > h * 1.2) continue;
      const N = 5;
      ctx.save();
      for (let i = 0; i < N; i++) {
        const x = lx + (i - (N - 1) / 2) * w * 0.128 + ((i * 17) % 7 - 3) * w * 0.010;
        if (x < -w * 0.2 || x > w * 1.2) continue;
        const hh = h * (0.070 + ((i * 37) % 7) * 0.008);
        const ww = w * (0.046 + (i % 2) * 0.006);
        const top = ly - hh * 0.5 + ((i * 13) % 5 - 2) * h * 0.012;
        const tilt = ((i * 29) % 5 - 2) * 0.045;
        ctx.save();
        ctx.translate(x, top + hh * 0.5);
        ctx.rotate(tilt);
        ctx.translate(-x, -(top + hh * 0.5));
        // 罐体：深色玻璃，只有边上一圈冷光
        ctx.globalAlpha = 0.72;
        ctx.fillStyle = 'rgba(14,34,38,0.92)';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x - ww * 0.5, top, ww, hh, ww * 0.22);
        else ctx.rect(x - ww * 0.5, top, ww, hh);
        ctx.fill();
        ctx.strokeStyle = 'rgba(132,214,206,0.46)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        // 罐口：一圈金属盖
        ctx.globalAlpha = 0.7;
        ctx.fillStyle = 'rgba(46,62,64,0.95)';
        ctx.fillRect(x - ww * 0.56, top - h * 0.004, ww * 1.12, h * 0.007);
        // 标本：一团暗影 + 两根须。不是怪物，是"认不出来"。
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = 'rgba(4,14,16,0.96)';
        ctx.beginPath();
        ctx.ellipse(x, top + hh * 0.60, ww * 0.26, hh * 0.20, ((i % 3) - 1) * 0.3, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(10,26,28,0.9)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x - ww * 0.10, top + hh * 0.58);
        ctx.quadraticCurveTo(x - ww * 0.24, top + hh * 0.44, x - ww * 0.30, top + hh * 0.30);
        ctx.moveTo(x + ww * 0.10, top + hh * 0.58);
        ctx.quadraticCurveTo(x + ww * 0.24, top + hh * 0.46, x + ww * 0.28, top + hh * 0.34);
        ctx.stroke();
        // 罐底的冷光：不是每一只都亮 —— 一排全亮就成了货架上的药瓶。
        // 亮的那两只像还在通电，其余的是暗的，读起来才是"废弃的实验"。
        if (i % 2 === 0) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.13 + Math.sin(this.waveT * 0.8 + i * 1.3) * 0.035;
          ctx.fillStyle = 'rgba(86,214,186,1)';
          ctx.beginPath();
          ctx.ellipse(x, top + hh * 0.62, ww * 0.62, hh * 0.34, 0, 0, TAU);
          ctx.fill();
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.restore();
      }
      ctx.restore();
    }

    // ---- 同类：另外那些鲸。**六只都在**（用户定版："一直显示"）----
    // 上一版只在 dist < 0.30 时画，远处的同类一笔都不给。规则是"听见才有方向"，
    // 但三屏的世界里那条规则变成了"整片海是空的" —— 玩家游过一屏，看不见任何同类。
    // 现在：只要在画面里就画，只是越远越淡。远处是"一团比水更暗的轮廓"，
    // 那正是你在浑水里真的会看见的东西 —— 不是地图上的点，是别的东西也在。
    for (const m of this.mates) {
      const y = sy(m.depth);
      if (y < -h * 0.35 || y > h * 1.35) continue;
      const dist = Math.hypot((m.depth - this.depth) * 1.6, m.lat - this.lat);
      const x = this.screenX(m.lat);
      // 屏幕外的水平位置跳过（世界比屏幕宽）
      if (x < -w * 0.55 || x > w * 1.55) continue;
      // 已回应的：留在原地当背景（它确实还在那儿），但不再有存在感
      // 【用户 2026-11-24】"同伴过于透明了"。
      // 两个原因叠在一起：① alpha 上限写死 0.72；② depth 直接吃满雾化 ——
      // 深处那只被 85% 的"深水版"盖住，看着就是半透明的。
      // 同类是玩家要找的东西，不是背景：上限提到 0.98，雾化打折（见 depth）。
      const base = m.answered ? 0.34 : 0.92;
      const vis = base * clamp(1.25 - dist * 0.50, 0.22, 1)
        // 0.50 的基础项：靠近时要把"它"画清楚，白色提示环只是"可以靠近"，
        // 同类的形体才是"这是谁" —— 后者必须更实。
        * (0.98 + this.echo * 0.06 + m.glow * 0.05);
      ctx.save();
      if (this.art && this.art.ready) {
        this.art.draw(ctx, x, y, R.w * 0.42, {
          time: R.time,
          phase: R.time * 2.4 + 1.1,
          echo: this.echo * 0.6,
          tilt: 0.02,
          flip: true,
          // 雾化打三折：同类在深渊里也要认得出来是"一条鲸"。
          // 玩家的鲸按真实深度吃满雾（那是"沉下去"的代价），
          // 同类的雾只负责"它在深处"，不负责把它藏起来。
          depth: clamp(m.depth * 0.35, 0, 0.60),
          screenH: h,
          mouth: 0.22,
          alpha: clamp(vis, 0, 0.98),
        });
      } else {
        R.drawWhale(x, y, R.w * 0.42, {
          tilt: 0.02,
          phase: R.time * 2.4 + 1.1,
          depth: clamp(m.depth, 0, 1),
          echo: this.echo * 0.6,
          silhouette: true,
        });
      }
      ctx.restore();

      // 靠近了：三圈白环从它身上扩出去 —— 这不是"长按"的手势提示，
      // 是"它注意到你了"。停够 6 秒它会自己接上来（见 _mate / MATE_RESP）。
      // 不写字，因为那一刻玩家的眼睛在它身上，不在 HUD 上。
      // 用椭圆不用正圆：水里的环是"躺"在空间里的，正圆会读成 UI。
      // 环的触发距离和"能回应"同一个量级：不然玩家已经在它旁边了，
      // 却什么提示都看不到（用户 2026-11-24："明明在它旁边也不回应"）。
      if (!m.answered && dist < 0.62) {
        const tt = R.time;
        const near = clamp(1 - (dist - 0.10) / 0.20, 0.25, 1);
        const prog = clamp(m.resp / MATE_RESP, 0, 1);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let k = 0; k < 3; k++) {
          const u = (tt * 0.5 + k / 3) % 1;
          const rr = R.w * (0.04 + u * 0.15) * (1 - prog * 0.45);
          ctx.globalAlpha = (1 - u) * 0.44 * near * (1 + prog);
          ctx.strokeStyle = 'rgba(234,251,255,1)';
          ctx.lineWidth = Math.max(1.2, R.w * 0.006) * (1 - u * 0.5);
          ctx.beginPath();
          ctx.ellipse(x, y, rr, rr * 0.6, 0, 0, TAU);
          ctx.stroke();
        }
        // 6 秒的**合唱进度**：一条固定轨 + 一条正在填满的暖弧。
        // 它是这一版唯一新增的"读数"，因为 6 秒太久 —— 没有进度，
        // 玩家会以为"我贴着它怎么什么都没发生"，然后游走。
        const rx = R.w * 0.135;
        const ry = rx * 0.62;
        ctx.globalAlpha = 0.16 * near;
        ctx.strokeStyle = 'rgba(206,236,248,1)';
        ctx.lineWidth = Math.max(1.4, R.w * 0.006);
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
        ctx.stroke();
        if (prog > 0.002) {
          ctx.globalAlpha = 0.90 * near;
          ctx.strokeStyle = 'rgba(255,222,150,1)';
          ctx.lineWidth = Math.max(2.4, R.w * 0.011);
          ctx.beginPath();
          ctx.ellipse(x, y, rx, ry, 0, -Math.PI / 2, -Math.PI / 2 + TAU * prog);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 方位：只给最近那一只，只给方向不给距离。
    // 它就在屏幕里的时候不画 —— 看得见的东西不需要箭头。
    const gm = this.mate;
    // 世界有三屏宽，"在不在屏幕里"不能再按"离身体多近"判 —— 要按镜头判。
    const gmOffX = gm ? Math.abs(gm.lat - this.camLat) * SX : 0;
    const gmOffY = gm ? Math.abs(gm.depth - this.depth) * 2 : 0;
    if (gm && !gm.answered && (gmOffY > 0.40 || gmOffX > 0.42)) {
      const y = sy(gm.depth);
      const cx = w * 0.5;
      const cy = h * 0.52;
      const dx = (gm.lat - this.lat) * w * SX;
      const dy = y - cy;
      const ang = Math.atan2(dy, dx);
      const rad = Math.min(w, h) * 0.34;
      const pulse = 0.5 + Math.sin(R.time * 2.4) * 0.5;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(150,226,246,${0.16 + pulse * 0.22})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, rad + pulse * 8, ang - 0.24, ang + 0.24);
      ctx.stroke();
      ctx.fillStyle = `rgba(170,236,252,${0.3 + pulse * 0.26})`;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, 2.8, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // ---- 跃起来的那一瞬：身体下方拖着一条被带出水面的水幕 ----
    // 三层很淡的梯形叠在一起（不用渐变：主循环里不新建渐变对象）。
    // 它是"跃"和"漂"的分界线 —— 有水幕，身体才像是从水里被拔出来的。
    if (this.mode === 'play' && this.depth < -0.012) {
      const wy = h * (0.53 + Math.min(0, this.depth) * 0.60);
      const wxs = this.screenX(this.lat);
      const y0 = sy(0);
      const up = clamp(-this.depth / 0.22, 0, 1);
      if (y0 > wy + 8) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(178,220,236,1)';
        for (let i = 0; i < 3; i++) {
          const k = 1 - i * 0.26;
          ctx.globalAlpha = 0.095 * up * k;
          const halfW = w * (0.12 + i * 0.05) * (0.70 + up * 0.60);
          ctx.beginPath();
          ctx.moveTo(wxs - halfW, wy + h * 0.02);
          ctx.quadraticCurveTo(wxs - halfW * 0.55, (wy + y0) * 0.5, wxs - halfW * 0.20, y0);
          ctx.lineTo(wxs + halfW * 0.20, y0);
          ctx.quadraticCurveTo(wxs + halfW * 0.55, (wy + y0) * 0.5, wxs + halfW, wy + h * 0.02);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        // 出水口那一圈白：身体离开水面时，水先被"拔"起来，再落回去。
        // 只画在水线上，不跟着鲸走 —— 它标记的是"它从哪儿出来的"。
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.22 * up;
        ctx.strokeStyle = 'rgba(206,240,252,1)';
        ctx.lineWidth = Math.max(1.6, w * 0.004);
        ctx.beginPath();
        ctx.ellipse(wxs, y0, w * 0.20 * (0.6 + up * 0.7), h * 0.012, 0, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
    }

    // ---- 跃出海面甩出去的水珠 ----
    // 它是"跃"这个动作的第二次呼吸：身体先出去，水才跟着离开水面。
    // 没有它，鲸只是坐标变了 —— 有它，玩家看见的是"从水里拔出来"。
    if (this.drops.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sc = w / 390;
      for (const d of this.drops) {
        const x = this.screenX(d.lat);
        const y = sy(d.depth);
        if (x < -30 || x > w + 30 || y < -80 || y > h + 20) continue;
        ctx.globalAlpha = clamp(d.life, 0, 1) * 0.78;
        ctx.fillStyle = 'rgba(216,244,255,1)';
        ctx.beginPath();
        ctx.arc(x, y, d.r * sc, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    // ---- 落水的水花：从水面炸开的一圈白 ----
    // 和上面那圈不同：这个是身体砸进水里，横向铺得更宽、消退更快。
    if (this.splash > 0.02) {
      const y = sy(0);
      if (y > -60 && y < h + 60) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          const k = this.splash - i * 0.26;
          if (k <= 0) continue;
          ctx.strokeStyle = `rgba(214,240,250,${k * 0.5})`;
          ctx.lineWidth = 2.2 - i * 0.5;
          ctx.beginPath();
          ctx.ellipse(this.screenX(this.lat), y, w * (0.10 + (1 - k) * 0.30) + i * 14, 5 + i * 6, 0, 0, TAU);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // ---- 水面撞回来：一道横向的白痕，就是"鱼缸的盖子" ----
    if (this.bump > 0.02) {
      const y = sy(SURFACE_SKIN);
      if (y > -40 && y < h + 40) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          const k = this.bump - i * 0.22;
          if (k <= 0) continue;
          ctx.strokeStyle = `rgba(196,236,250,${k * 0.48})`;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.ellipse(this.screenX(this.lat), y, w * (0.13 + i * 0.17) * (1 + this.breach * 0.5), 5 + i * 5, 0, 0, TAU);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // ---- 隐形边界：撞上去的那一下，水会皱起来 ----
    if (this.wallHit > 0.01) {
      const x = this.screenX(this.wallX * WORLD_HALF);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const k = (this.wallHit - i * 0.18) / 1;
        if (k <= 0) continue;
        ctx.strokeStyle = `rgba(150,210,230,${k * 0.28})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(x, h * 0.52, 8 + i * 9, h * 0.4, 0, -Math.PI * 0.32, Math.PI * 0.32);
        ctx.stroke();
      }
      ctx.restore();
    }

    // ---- 鱼缸 ----
    // 「总感觉 一切无际无边　又在鱼缸里面」。
    //
    // 这是整首歌最狠的一句，也是最容易被做成"空气墙"的一句。
    // 所以世界的左右两端不是墙，是**玻璃**：
    //   · 平时几乎看不见（只有一层极淡的弧光），玩家以为海是无限的；
    //   · 游到边上才显出来：玻璃的厚度、水渍、外面按上来的指印，
    //     以及玻璃外那个房间的灯 —— 一直有人在看着。
    // 撞上去（wallHit）时玻璃会亮一下：那不是撞到边界，是撞到"被养着"这件事。
    for (const t of this.kit) {
      if (t.type !== 'tank') continue;
      for (const side of [-1, 1]) {
        const edge = WORLD_HALF + 0.08;
        const x = this.screenX(side * edge);
        if (x < -w * 0.9 || x > w * 1.9) continue;
        // 可见度只跟"镜头离这边有多远"有关：远了是海，近了才是缸。
        // 0.72 的过渡带：玩家贴着边界（gap≈0）才满强度，隔半屏就几乎看不见 ——
        // 否则整片左区都会被"缸外"的黑压掉，静海就没了。
        const gap = edge - Math.abs(this.camLat);
        const near = clamp(1 - (gap - 0.12) / 0.72, 0, 1);
        if (near <= 0.015) continue;
        const outerX = side > 0 ? x : 0;
        const outerW = side > 0 ? w - x : x;
        if (outerW <= 0.5) continue;

        ctx.save();
        // 1) 玻璃外：不是一块硬黑，是越往外越黑的过渡。
        //    四段 fillRect 代替渐变 —— 主循环里不新建渐变对象，这是这一关的规矩。
        const steps = [0.84, 0.74, 0.62, 0.48];
        for (let si = 0; si < steps.length; si++) {
          const u0 = si / steps.length;
          const u1 = (si + 1) / steps.length;
          ctx.globalAlpha = near * steps[si];
          ctx.fillStyle = 'rgba(11,9,7,1)';
          if (side > 0) ctx.fillRect(x + outerW * u0, 0, outerW * (u1 - u0) + 1, h);
          else ctx.fillRect(x - outerW * u1, 0, outerW * (u1 - u0) + 1, h);
        }

        // 2) 房间的灯：几团糊掉的暖光。看不清是什么，只知道有人在那儿开着灯。
        //    不能做成"棕色月亮"—— 光斑小、层数多、边缘互相叠，才是失焦的散景。
        ctx.globalCompositeOperation = 'lighter';
        const lamps = [
          [0.30, 0.20, 0.045], [0.335, 0.215, 0.085],
          [0.64, 0.45, 0.038], [0.665, 0.468, 0.070],
          [0.22, 0.68, 0.030], [0.245, 0.695, 0.058],
        ];
        for (let i = 0; i < lamps.length; i++) {
          const L = lamps[i];
          const u = side > 0 ? L[0] : 1 - L[0];
          const lx = outerX + outerW * u;
          const ly = h * L[1] + Math.sin(this.waveT * 0.20 + i * 2.1) * h * 0.004;
          ctx.globalAlpha = near * (i % 2 ? 0.030 : 0.062);
          ctx.fillStyle = 'rgba(255,198,132,1)';
          ctx.beginPath();
          ctx.ellipse(lx, ly, w * L[2], h * L[2] * 0.72, 0, 0, TAU);
          ctx.fill();
        }

        // 3) 玻璃本身：一条厚度带 + 一道内侧反光。
        //    反光只在中段最亮：从顶上一直亮到脚踝的竖线是 UI，不是玻璃。
        ctx.globalCompositeOperation = 'source-over';
        const gx = side > 0 ? x : x;
        ctx.globalAlpha = near * 0.10;
        ctx.fillStyle = 'rgba(150,196,206,1)';
        ctx.fillRect(gx - (side > 0 ? 0 : 5), 0, 5, h);
        const bands = [[0.00, 0.16, 0.06], [0.16, 0.58, 0.24], [0.58, 0.84, 0.15], [0.84, 1.0, 0.05]];
        for (const B of bands) {
          ctx.globalAlpha = near * B[2];
          ctx.fillStyle = 'rgba(196,232,240,1)';
          ctx.fillRect(gx - (side > 0 ? 1 : 0), h * B[0], 1.2, h * (B[1] - B[0]));
        }
        // 竖向的水渍：长度不一，从顶上淌下来
        ctx.globalAlpha = near * 0.10;
        ctx.fillStyle = 'rgba(210,238,244,1)';
        for (let i = 0; i < 7; i++) {
          const u = ((i * 0.37 + 0.11) % 1);
          const yy = u * h * 0.7;
          const len = h * (0.06 + ((i * 29) % 13) / 100);
          ctx.fillRect(gx - (side > 0 ? 10 : 2), yy, 8, len);
        }

        // 4) 指印：玻璃外侧按上来的一个模糊椭圆。
        //    不画手指，只画那块被擦干净的印子 —— 越具体越像贴图，越模糊越像人。
        const fx = gx + side * w * 0.030;
        const fy = h * 0.56 + Math.sin(this.waveT * 0.16) * h * 0.002;
        ctx.globalAlpha = near * 0.13;
        ctx.fillStyle = 'rgba(226,236,232,1)';
        ctx.beginPath();
        ctx.ellipse(fx, fy, w * 0.020, h * 0.034, 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = near * 0.07;
        ctx.beginPath();
        ctx.ellipse(fx, fy - h * 0.032, w * 0.010, h * 0.012, 0, 0, TAU);
        ctx.fill();

        // 5) 撞上去：玻璃震一下（只在挨着的那一侧亮）
        if (this.wallHit > 0.01 && this.wallX === side) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = this.wallHit * 0.34;
          ctx.fillStyle = 'rgba(190,232,244,1)';
          ctx.fillRect(gx - (side > 0 ? 2 : 0), 0, 2.4, h);
        }
        ctx.restore();
      }
    }
  }

  hud() {
    const S = this.cur;
    // 气不够的时候，叙事文案必须让位给"现在该干什么"。
    // 【用户 2026-12-07】删掉三句（你被看见了 / 按住别松 / 想回去）：
    // 底部的优先级现在只剩"正在回应 > 快没血 > 快没气 > 附近没歌声"。
    let hint = this.hint;
    // 六个音齐了之后（失血那 6 秒）不抢话：这一局最后一句是
    // "它接上了你的第 6 个音"，不能被"附近没有歌声"顶掉（那时确实一只都不剩了）。
    if (this.mode === 'play' && !this.doom) {
      const m = this.mate;
      if (m && m.found && !m.answered) {
        hint = (m.foundT || 0) < 1.2 ? '停下回应同伴的歌声。' : '正在回应歌声。';
      } else if (this.hp < 0.34) hint = '血止不住。离那些东西远点。';
      else if (this.oxy < 0.30) hint = '气不够了。浮上去。';
      // 不能写 !m —— mate 是"最近的那一只"，没更新前是 null，
      // 会对着有同类的层也喊"附近没有歌声"。要判的是"附近到底有没有还没回应的"。
      else if (!this.mates.some((x) => !x.answered && Math.abs(x.depth - this.depth) < 0.30)) {
        hint = '附近没有歌声，去别的地方看看。';
      }
    }
    const V = this.verse;
    return {
      mode: this.mode,
      // 深度就是进度条：没有"第几波"，只有"你现在多深"
      depth: this.depth,
      depthMax: MAX_DEPTH,
      // 顶部段名 = 最近唱过的那一句的名字（不再是"当前深度段"）
      strata: V ? V.name : S.name,
      strataIdx: SEA_STRATA.indexOf(S) + 1,
      strataAll: SEA_STRATA.length,
      // ---- 歌词时刻（事件驱动）----
      lyricName: V ? V.name : '',
      lyricLine: V ? V.line : '',
      lyricSeq: this.verseSeq,
      lyricOn: !!V && this.verseT > 0 && (this.mode === 'play' || this.mode === 'sacred'),
      lyricBlood: this.verseBlood,
      // ---- 神圣结局 ----
      sacred: this.sacred,
      // 集齐六个音之后的失血状态：HUD 拿它点亮屏幕边框（没有新文案）
      doom: this.doom,
      clear: this.clearK,
      oxygen: clamp(this.oxy, 0, 1),
      oxySec: Math.ceil(clamp(this.oxy, 0, 1) * OXY_SEC),
      exposure: this.exposure,
      band: this.depth < SURFACE_D ? 'surface' : this.depth > ABYSS_D ? 'abyss' : 'mid',
      // 头真的出水面了没有。换气只认这一条（见 _breath）：
      // depth < 0 才是真的把头探出去，HUD 靠它把"到了水面附近"和"喝到空气"分开。
      // （2026-11-25 起门槛从 0.025 收到 0：贴着水面也不能回气。）
      atAir: !!this._airOn,
      singing: this.singing,
      voices: this.voices,
      voicesAll: 7,
      // 只有"贴着的那一只"才算 found —— 远处的同类即使之前被标记过 found，
      // 也不该让 HUD 显示"和它一起唱"。上一版用 this.mate（最近的一只，
      // 可能在两屏外）判断，结果玩家站在空水里也能看见 6 秒进度条。
      mateFound: !!(this._mateNear && this._mateNear.found && !this._mateNear.answered),
      mateFoundT: this._mateNear ? (this._mateNear.foundT || 0) : 0,
      // 地图有三屏宽：同伴可能在左边一整屏之外。HUD 只说"往下找"，
      // 玩家会垂直下潜一辈子也碰不到它 —— 方向必须说出来。
      mateSide: this.mate && !this.mate.answered
        ? (this.mate.lat - this.lat < -0.30 ? -1 : (this.mate.lat - this.lat > 0.30 ? 1 : 0))
        : 0,
      mateResp: this._mateNear ? clamp(this._mateNear.resp / MATE_RESP, 0, 1) : 0,
      sacrifice: this.sacrificeT,
      canSacrifice: this.necklace && this.oxy < 0.22 && this.depth > 0.45,
      necklace: this.necklace,
      codex: this.codex.length,
      // "流程清不清晰"最直接的答案：屏幕右上永远有一个分母。
      // 六只是上限（第七只永远够不到），所以写死 6 而不是 mates.length ——
      // mates.length 哪天改了，这个分母不该跟着变。
      codexAll: 6,
      dives: this.dives,
      endedAt: this.endedAt,
      reached: this.depth > 0.97,
      hint,
      dark: this.dark,
      life: this.life,
      // 世界阶段：海面有多坏、水有多浑、珊瑚白了没，全由它一个数决定
      stage: this.stage,
      murk: this.murk,
      // 污染量本身（0~1）。murk 是给渲染层的水色，这个是"它身上脏到什么程度"。
      soil: this.soil,
      vision: this.visionK,
      visionMode: this.mode === 'vision' || this.mode === 'sinking' || this.mode === 'sacred',
      blood: this.blood.length,
      // ---- 伤 ----
      hp: clamp(this.hp / HP_MAX, 0, 1),
      scars: this.scars,
      mut: this.mut,
      rings: this.plasticRings,
      // 神圣度：伤痕淡出 + 反光变实都读它（见 sea-whale.js 的 draw）
      holy: this.holy,
      hooked: this.hooked,
      damage: this.dmgFlash,
      deadReason: this.deadReason,
      sinking: this.mode === 'sinking' || this.mode === 'sacred',
      roll: this.deadRoll,
    };
  }
}
