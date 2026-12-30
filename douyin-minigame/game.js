/* 捏捏乐 · 抖音小游戏入口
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

const platform = {
  safeTop,
  safeBottom,
  canShare: false, // 抖音右上角胶囊自带分享，这里不再画分享按钮
  load(k) { try { const v = tt.getStorageSync(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
  save(k, v) { try { tt.setStorageSync(k, JSON.stringify(v)); } catch (e) {} },
  vibrate(kind) {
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
    if (SAMPLE_NAMES.indexOf(name) < 0) return;
    const p = getPool(name), a = p.list[p.i++ % p.list.length];
    try { a.volume = Math.min(1, 0.4 + 0.6 * (vol == null ? 1 : vol)); a.stop(); a.play(); } catch (e) {}
  },
  createCanvas(w, h) { const c = tt.createCanvas(); c.width = w; c.height = h; return c; },
  share() { tt.shareAppMessage({ title: '超解压的捏捏乐，快来捏一捏！' }); return null; }
};

try { tt.showShareMenu && tt.showShareMenu({}); } catch (e) {}
try { tt.onShareAppMessage && tt.onShareAppMessage(() => ({ title: '超解压的捏捏乐，快来捏一捏！' })); } catch (e) {}

const game = createSquishyGame({ canvas, ctx, width: W, height: H, dpr, platform });

function each(e, fn) {
  const list = e.changedTouches || [];
  for (let i = 0; i < list.length; i++) fn(list[i].identifier, list[i].clientX, list[i].clientY);
}
tt.onTouchStart(e => each(e, (id, x, y) => game.touchStart(id, x, y)));
tt.onTouchMove(e => each(e, (id, x, y) => game.touchMove(id, x, y)));
tt.onTouchEnd(e => each(e, id => game.touchEnd(id)));
tt.onTouchCancel(e => each(e, id => game.touchEnd(id)));

function loop(t) {
  game.frame(t || Date.now());
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
