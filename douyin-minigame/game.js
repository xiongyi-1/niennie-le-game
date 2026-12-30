/* 咔嚓捏捏乐 · 抖音小游戏入口（已内置抖音「推荐流直玩」进信息流官方 API）
 * 游戏核心 js/core.js 由 build.py 从 h5/index.html 自动抽取，两端共用一份逻辑。
 */
const createSquishyGame = require('./js/core.js');

const sys = tt.getSystemInfoSync();
const W = sys.windowWidth, H = sys.windowHeight;
const dpr = Math.min(sys.pixelRatio || 2, 3);

// 首次调用 tt.createCanvas() 得到的是上屏画布
const canvas = tt.createCanvas();
canvas.width = Math.round(W * dpr);
canvas.height = Math.round(H * dpr);
const ctx = canvas.getContext('2d');

// 顶部避开右上角胶囊按钮
let safeTop = (sys.safeArea && sys.safeArea.top) || sys.statusBarHeight || 20;
try {
  const m = tt.getMenuButtonBoundingClientRect && tt.getMenuButtonBoundingClientRect();
  if (m && m.bottom) safeTop = m.bottom + 4;
} catch (e) {}
const safeBottom = sys.safeArea ? Math.max(0, H - sys.safeArea.bottom) : 0;

// ---- 抖音「推荐流直玩（小游戏进信息流）」启动场景识别与预加载保护 ----
let launchOpts = {};
try {
  launchOpts = (tt.getLaunchOptionsSync && tt.getLaunchOptionsSync()) || {};
} catch (e) {}
const isFeedLaunch = String(launchOpts.scene || '').slice(-4) === '3041';
// 预加载阶段（preboot）在用户真正滑入/点击前保持静音且不写盘，保护性能与生态
let feedActive = !isFeedLaunch;
let firstFeedEnter = true;
let scene7001Reported = false;
let isHidden = false;

// ---- 音效：优先 WebAudio 实时合成；不支持时回落到 audio/*.wav 采样 ----
const SAMPLE_NAMES = ['squish', 'knead', 'stretch', 'boing', 'pop', 'kissPop', 'plop', 'squelch', 'slimePop', 'muyu', 'bell', 'meow', 'chime', 'fanfare', 'click', 'wheee', 'deny', 'crack', 'shatter', 'glaze', 'chomp', 'giggle', 'crit'];
const pools = {};
function getPool(name) {
  if (!pools[name]) {
    pools[name] = { i: 0, list: [] };
    for (let k = 0; k < 4; k++) {
      const a = tt.createInnerAudioContext();
      a.src = 'audio/' + name + '.wav';
      a.obeyMuteSwitch = false;
      pools[name].list.push(a);
    }
  }
  return pools[name];
}
function stopAllSamples() {
  for (const k in pools) {
    const list = pools[k].list;
    for (let i = 0; i < list.length; i++) {
      try { list[i].stop(); } catch (e) {}
    }
  }
}

const platform = {
  safeTop,
  safeBottom,
  canShare: false, // 抖音右上角胶囊自带分享，这里不再画分享按钮
  load(k) {
    if (!feedActive) return null; // 推荐流预启动阶段不做无谓读盘/创角
    try { const v = tt.getStorageSync(k); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  },
  save(k, v) {
    if (!feedActive) return;
    try { tt.setStorageSync(k, JSON.stringify(v)); } catch (e) {}
  },
  vibrate(kind) {
    if (!feedActive || isHidden) return;
    try { if (kind === 'long') tt.vibrateLong({}); else tt.vibrateShort({}); } catch (e) {}
  },
  createAudio() {
    try {
      if (tt.getAudioContext) return tt.getAudioContext();
      if (tt.createWebAudioContext) return tt.createWebAudioContext();
    } catch (e) {}
    return null;
  },
  playSample(name, pitch, vol) {
    if (!feedActive || isHidden || SAMPLE_NAMES.indexOf(name) < 0) return;
    const p = getPool(name), a = p.list[p.i++ % p.list.length];
    try { a.volume = Math.min(1, 0.4 + 0.6 * (vol == null ? 1 : vol)); a.stop(); a.play(); } catch (e) {}
  },
  createCanvas(w, h) { const c = tt.createCanvas(); c.width = w; c.height = h; return c; },
  share() { tt.shareAppMessage({ title: '咔嚓捏捏乐：捏碎脆蜡+暴走敲头，超解压！' }); return null; }
};

try { tt.showShareMenu && tt.showShareMenu({}); } catch (e) {}
try { tt.onShareAppMessage && tt.onShareAppMessage(() => ({ title: '咔嚓捏捏乐：捏碎脆蜡+暴走敲头，超解压！' })); } catch (e) {}

// ---- 监听推荐流进入/退出小游戏事件（含低版本首次触摸兼容） ----
function activateFromFeed() {
  feedActive = true;
  if (firstFeedEnter) {
    firstFeedEnter = false;
    // 用户真正进入游戏后可在此补充业务活跃上报
  }
}
try {
  if (tt.onFeedStatusChange) {
    tt.onFeedStatusChange((res) => {
      const type = res && res.type;
      if (type === 'feedEnter') {
        isHidden = false;
        activateFromFeed();
      } else if (type === 'feedExit') {
        feedActive = false;
        stopAllSamples();
      }
    });
  }
} catch (e) {}

try {
  tt.onShow && tt.onShow((res) => {
    isHidden = false;
    if (!isFeedLaunch || (res && String(res.scene || '').slice(-4) !== '3041')) {
      feedActive = true;
    }
  });
  tt.onHide && tt.onHide(() => {
    isHidden = true;
    stopAllSamples();
  });
} catch (e) {}

const game = createSquishyGame({ canvas, ctx, width: W, height: H, dpr, platform });

function each(e, fn) {
  const list = e.changedTouches || [];
  for (let i = 0; i < list.length; i++) fn(list[i].identifier, list[i].clientX, list[i].clientY);
}
tt.onTouchStart(e => {
  // 低版本抖音若不支持 onFeedStatusChange，用户首次触摸即视为真实进入直玩
  if (!feedActive) activateFromFeed();
  each(e, (id, x, y) => game.touchStart(id, x, y));
});
tt.onTouchMove(e => each(e, (id, x, y) => game.touchMove(id, x, y)));
tt.onTouchEnd(e => each(e, id => game.touchEnd(id)));
tt.onTouchCancel(e => each(e, id => game.touchEnd(id)));

function loop(t) {
  if (!isHidden) {
    game.frame(t || Date.now());
    // 首帧渲染完成后立即上报 sceneId: 7001（抖音推荐流直玩必填，否则无法在信息流展示！）
    if (!scene7001Reported) {
      scene7001Reported = true;
      try {
        if (tt.reportScene) tt.reportScene({ sceneId: 7001 });
      } catch (e) {}
    }
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

