// ==CORE START==
/* 捏捏乐 v3.0 · 4 模式独立收集解锁 + 专属彩蛋互动 + 高触感 ASMR 核心 */
function createSquishyGame(opts) {
  'use strict';
  var P = opts.platform || {};
  var ctx = opts.ctx;
  var W = opts.width, H = opts.height, DPR = opts.dpr || 1;
  var TAU = Math.PI * 2;
  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  var FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
  function font(px, w) { return (w || 'bold') + ' ' + Math.round(px) + 'px ' + FONT; }
  var time = 0, lastDt = 1 / 60;
  function vib(kind) { try { if (P.vibrate) P.vibrate(kind); } catch (e) {} }

  // ---------------- 存档（4 大模式各自独立解锁、进度与选择） ----------------
  var SAVE_KEY = 'nnl_save_v3';
  var save = { unlocked: [1, 1, 1, 1], sel: [0, 0, 0, 0], meters: [0, 0, 0, 0], total: 0, luck: 0, fevers: 0, soundMode: 0 };
  try {
    var ld = P.load && P.load(SAVE_KEY);
    if (ld && Array.isArray(ld.unlocked) && ld.unlocked.length === 4) {
      for (var k in ld) save[k] = ld[k];
    }
  } catch (e) {}
  var dirty = false, saveTimer = 0;
  function persist() { dirty = false; try { if (P.save) P.save(SAVE_KEY, save); } catch (e) {} }

  // ---------------- ASMR 立体解压音效引擎（丝绒混响 + 压限 + 物理建模） ----------------
  var SFX = (function () {
    var ac = null, dry = null, wet = null, nbuf = null, pbuf = null, tried = false;
    var rainNode = null, rainGain = null, dropTimer = 1.6;
    function makePink(len) {
      var b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0);
      var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (var i = 0; i < len; i++) {
        var w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
      return b;
    }
    function makeIR() {
      var sr = ac.sampleRate, len = (sr * 0.55) | 0;
      var ir = ac.createBuffer(2, len, sr);
      for (var ch = 0; ch < 2; ch++) {
        var d = ir.getChannelData(ch), lp = 0;
        for (var i = 0; i < len; i++) {
          var ev = Math.pow(1 - i / len, 2.8) * (i < 80 ? i / 80 : 1);
          lp += 0.22 * ((Math.random() * 2 - 1) - lp);
          d[i] = lp * ev * 0.85;
        }
      }
      return ir;
    }
    function init() {
      if (ac) { if (ac.state === 'suspended' && ac.resume) ac.resume(); syncRain(); return; }
      if (tried) return; tried = true;
      try {
        ac = P.createAudio ? P.createAudio() : null;
        if (!ac) return;
        var out = ac.destination;
        try {
          if (ac.createDynamicsCompressor) {
            var comp = ac.createDynamicsCompressor();
            comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 6;
            comp.attack.value = 0.004; comp.release.value = 0.15;
            comp.connect(out); out = comp;
          }
        } catch (e) {}
        dry = ac.createGain(); dry.gain.value = 0.74; dry.connect(out);
        wet = dry;
        try {
          if (ac.createConvolver) {
            var conv = ac.createConvolver(); conv.buffer = makeIR();
            var wg = ac.createGain(); wg.gain.value = 0.27;
            conv.connect(wg); wg.connect(out); wet = conv;
          }
        } catch (e) { wet = dry; }
        var len = (ac.sampleRate * 2.0) | 0;
        nbuf = ac.createBuffer(1, len, ac.sampleRate);
        var wd = nbuf.getChannelData(0);
        for (var i = 0; i < len; i++) wd[i] = Math.random() * 2 - 1;
        pbuf = makePink(len);
        if (ac.state === 'suspended' && ac.resume) ac.resume();
        syncRain();
      } catch (e) { ac = null; }
    }
    function envG(t, a, peak, dur, sendWet) {
      var g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
      g.connect(dry);
      if (sendWet && wet !== dry) {
        var sg = ac.createGain(); sg.gain.value = sendWet;
        g.connect(sg); sg.connect(wet);
      }
      return g;
    }
    function tone(type, f0, f1, dur, vol, delay, vibr, lp, sendWet, atk) {
      var t = ac.currentTime + (delay || 0);
      var o = ac.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(Math.max(20, f0), t);
      if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      if (vibr) {
        var l = ac.createOscillator(), lg = ac.createGain();
        l.frequency.value = vibr[0]; lg.gain.value = vibr[1];
        l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + dur + 0.12);
      }
      var g = envG(t, atk || 0.006, vol, dur, sendWet || 0.12);
      if (lp) {
        var fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(lp, t);
        o.connect(fl); fl.connect(g);
      } else { o.connect(g); }
      o.start(t); o.stop(t + dur + 0.12);
    }
    function noise(dur, vol, ft, f0, f1, q, delay, pink, sendWet, atk) {
      var t = ac.currentTime + (delay || 0);
      var s = ac.createBufferSource(); s.buffer = pink ? pbuf : nbuf;
      var f = ac.createBiquadFilter(); f.type = ft; f.Q.value = q || 1;
      f.frequency.setValueAtTime(Math.max(40, f0), t);
      if (f1) f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
      s.connect(f); f.connect(envG(t, atk || 0.004, vol, dur, sendWet || 0.08));
      s.start(t, Math.random() * 1.1); s.stop(t + dur + 0.12);
    }
    function syncRain() {
      if (!ac) return;
      var want = save.soundMode === 1;
      try {
        if (want && !rainNode) {
          var src = ac.createBufferSource(); src.buffer = pbuf; src.loop = true;
          var lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.7;
          var hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
          var g = ac.createGain(); g.gain.setValueAtTime(0.0001, ac.currentTime);
          var lfo = ac.createOscillator(), lg = ac.createGain();
          lfo.frequency.value = 0.14; lg.gain.value = 260;
          lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
          src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(dry);
          if (wet !== dry) g.connect(wet);
          src.start();
          rainNode = src; rainGain = g;
        }
        if (rainGain) {
          var now = ac.currentTime;
          rainGain.gain.cancelScheduledValues(now);
          rainGain.gain.setValueAtTime(Math.max(0.0001, rainGain.gain.value), now);
          rainGain.gain.linearRampToValueAtTime(want ? 0.16 : 0.0001, now + 0.35);
        }
      } catch (e) {}
    }
    function tick(dt) {
      if (!ac || save.soundMode !== 1) return;
      dropTimer -= dt;
      if (dropTimer <= 0) {
        dropTimer = rand(1.1, 2.6);
        var f = rand(680, 1280);
        tone('sine', f, f * 1.65, 0.055, rand(0.025, 0.045), 0, 0, 0, 0.65, 0.003);
      }
    }
    function play(name, p, v) {
      if (save.soundMode === 2) return;
      p = p || 1; v = v == null ? 1 : v;
      if (!ac) { if (P.playSample) { try { P.playSample(name, p, v); } catch (e) {} } return; }
      try {
        switch (name) {
          case 'squish':
            noise(0.18, 0.44 * v, 'lowpass', 960 * p, 210, 2.3, 0, true, 0.14, 0.012);
            tone('sine', 220 * p, 92 * p, 0.16, 0.27 * v, 0, 0, 0, 0.14, 0.014);
            tone('sine', 520 * p, 710 * p, 0.045, 0.065 * v, 0.028, 0, 0, 0.2, 0.005);
            break;
          case 'knead':
            noise(0.14, 0.28 * v, 'bandpass', rand(520, 820) * p, rand(240, 380), 2.8, 0, true, 0.14, 0.018);
            tone('sine', rand(150, 210) * p, 110 * p, 0.12, 0.12 * v, 0, 0, 0, 0.12, 0.016);
            break;
          case 'stretch':
            tone('sine', 240 * p, 430 * p, 0.12, 0.095 * v, 0, [14, 10], 1400, 0.16, 0.015);
            noise(0.1, 0.15 * v, 'bandpass', 1100 * p, 1680 * p, 4, 0, true, 0.1, 0.01);
            break;
          case 'boing':
            tone('sine', 162 * p, 425 * p, 0.25, 0.29 * v, 0, [15, 25], 0, 0.24, 0.008);
            tone('triangle', 324 * p, 720 * p, 0.15, 0.09 * v, 0.018, 0, 1700, 0.26, 0.008);
            noise(0.03, 0.17 * v, 'bandpass', 1800 * p, 900 * p, 2, 0, true, 0.1, 0.003);
            break;
          case 'pop': {
            var jit = rand(0.95, 1.06);
            noise(0.016, 0.74 * v, 'bandpass', 3950 * p * jit, 2400 * p, 1.5, 0, false, 0.14, 0.001);
            tone('sine', 820 * p * jit, 185 * p, 0.042, 0.35 * v, 0, 0, 0, 0.16, 0.0015);
            tone('sine', 1500 * p * jit, 620 * p, 0.018, 0.16 * v, 0, 0, 0, 0.12, 0.001);
            break;
          }
          case 'kissPop':
            tone('sine', 330 * p, 960 * p, 0.07, 0.26 * v, 0, 0, 0, 0.36, 0.003);
            tone('sine', 980 * p, 1340 * p, 0.055, 0.1 * v, 0.045, 0, 0, 0.45, 0.004);
            break;
          case 'plop':
            tone('sine', 295 * p, 76 * p, 0.16, 0.32 * v, 0, 0, 0, 0.18, 0.005);
            noise(0.07, 0.22 * v, 'lowpass', 580, 170, 1.4, 0, true, 0.1, 0.006);
            tone('sine', 180 * p, 115 * p, 0.08, 0.1 * v, 0.075, 0, 0, 0.15, 0.006);
            break;
          case 'squelch':
            noise(0.13, (0.2 + 0.34 * v), 'bandpass', rand(580, 920) * p, rand(210, 320), 4.5, 0, true, 0.14, 0.008);
            noise(0.09, (0.12 + 0.24 * v), 'bandpass', rand(1500, 2300) * p, rand(520, 820), 5.5, 0.02, true, 0.12, 0.006);
            tone('sine', rand(145, 205) * p, 78, 0.1, 0.12 * v, 0, 0, 0, 0.1, 0.008);
            break;
          case 'slimePop': {
            var cnt = Math.random() < 0.55 ? 2 : 3;
            for (var k = 0; k < cnt; k++) {
              var dl = k * rand(0.024, 0.044), fq = rand(950, 1850) * p;
              tone('sine', fq, fq * 0.42, 0.022, 0.19 * v, dl, 0, 0, 0.2, 0.001);
              noise(0.015, 0.38 * v, 'bandpass', fq * 2.1, fq * 1.1, 3.2, dl, false, 0.16, 0.001);
            }
            break;
          }
          case 'muyu':
            noise(0.016, 0.46 * v, 'bandpass', 2150 * p, 1200 * p, 4.2, 0, false, 0.18, 0.001);
            tone('sine', 425 * p, 375 * p, 0.2, 0.38 * v, 0, 0, 0, 0.38, 0.002);
            tone('sine', 1010 * p, 930 * p, 0.095, 0.16 * v, 0, 0, 0, 0.3, 0.002);
            tone('triangle', 1560 * p, 1380 * p, 0.032, 0.07 * v, 0, 0, 2600, 0.2, 0.001);
            break;
          case 'bell': {
            var f0 = 523.25 * p;
            noise(0.014, 0.14 * v, 'bandpass', 2800, 1400, 2, 0, true, 0.2, 0.001);
            tone('sine', f0, 0, 0.62, 0.22 * v, 0, 0, 0, 0.58, 0.003);
            tone('sine', f0 * 1.0035, 0, 0.58, 0.15 * v, 0.004, 0, 0, 0.62, 0.004);
            tone('sine', f0 * 2.99, 0, 0.18, 0.06 * v, 0, 0, 0, 0.5, 0.002);
            break;
          }
          case 'meow':
            tone('triangle', 540 * p, 880 * p, 0.085, 0.22 * v, 0, 0, 1950, 0.25, 0.01);
            tone('sine', 880 * p, 580 * p, 0.15, 0.2 * v, 0.075, [12, 10], 1800, 0.3, 0.008);
            break;
          case 'chime':
            [523, 659, 784, 1047, 1319].forEach(function (f, i) {
              tone('sine', f * p, 0, 0.45, 0.13 * v, i * 0.055, 0, 0, 0.55, 0.004);
              tone('sine', f * p * 2, 0, 0.16, 0.04 * v, i * 0.055, 0, 0, 0.45, 0.003);
            });
            break;
          case 'fanfare':
            [523, 659, 784, 988, 1047, 1319, 1568].forEach(function (f, i) {
              tone('sine', f, 0, 0.5, 0.14, i * 0.072, 0, 0, 0.6, 0.004);
              tone('triangle', f * 2, 0, 0.18, 0.04, i * 0.072, 0, 3200, 0.5, 0.003);
            });
            noise(0.55, 0.07, 'highpass', 5500, 9000, 0.6, 0.22, true, 0.4, 0.05);
            break;
          case 'click':
            tone('sine', 780 * p, 560 * p, 0.045, 0.14 * v, 0, 0, 0, 0.2, 0.002);
            noise(0.01, 0.1 * v, 'bandpass', 2400, 1400, 2, 0, true, 0.1, 0.001);
            break;
          case 'wheee':
            tone('sine', 290 * p, 840 * p, 0.24, 0.11 * v, 0, [14, 16], 0, 0.3, 0.01);
            break;
          case 'deny':
            tone('sine', 240, 180, 0.09, 0.12, 0, 0, 0, 0.1, 0.005);
            tone('sine', 190, 150, 0.1, 0.1, 0.09, 0, 0, 0.1, 0.005);
            break;
        }
      } catch (e) {}
    }
    return { init: init, play: play, syncRain: syncRain, tick: tick };
  })();

  // ---------------- 画图小工具 ----------------
  function ell(c, x, y, rx, ry, rot) {
    if (rx < 0.01 || ry < 0.01) return;
    c.save(); c.translate(x, y); if (rot) c.rotate(rot); c.scale(rx, ry);
    c.moveTo(1, 0); c.arc(0, 0, 1, 0, TAU); c.restore();
  }
  function rr(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath(); c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function heartPath(c, s) {
    c.moveTo(0, s * 0.9);
    c.bezierCurveTo(-s * 1.6, -s * 0.1, -s * 0.7, -s * 1.3, 0, -s * 0.45);
    c.bezierCurveTo(s * 0.7, -s * 1.3, s * 1.6, -s * 0.1, 0, s * 0.9);
    c.closePath();
  }
  function starPath(c, ro, ri) {
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? ri : ro;
      if (i === 0) c.moveTo(Math.cos(a) * r, Math.sin(a) * r); else c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
  }
  function sparklePath(c, s) {
    c.moveTo(0, -s); c.quadraticCurveTo(0, 0, s, 0); c.quadraticCurveTo(0, 0, 0, s);
    c.quadraticCurveTo(0, 0, -s, 0); c.quadraticCurveTo(0, 0, 0, -s); c.closePath();
  }
  function pawDraw(c, s, col) {
    c.fillStyle = col || '#FF7FA8';
    c.beginPath(); ell(c, 0, s * 0.22, s * 0.42, s * 0.32, 0); c.fill();
    [[-0.42, -0.25], [0, -0.44], [0.42, -0.25]].forEach(function (q) {
      c.beginPath(); c.arc(q[0] * s, q[1] * s, s * 0.2, 0, TAU); c.fill();
    });
  }
  function smoothPath(c, pts) {
    var n = pts.length, p0 = pts[n - 1], p1 = pts[0];
    c.beginPath(); c.moveTo((p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
    for (var i = 0; i < n; i++) {
      var a = pts[i], b = pts[(i + 1) % n];
      c.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
    }
    c.closePath();
  }
  function ptAt(pts, ang) {
    var n = pts.length;
    var i = Math.round((((ang % TAU) + TAU) % TAU) / TAU * n) % n;
    var a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], p = pts[i];
    return { x: p.x, y: p.y, rot: Math.atan2(b.y - a.y, b.x - a.x) };
  }
  function outlinedText(txt, x, y, fill, lw) {
    ctx.lineJoin = 'round'; ctx.lineWidth = lw || 5; ctx.strokeStyle = '#fff';
    ctx.strokeText(txt, x, y); ctx.fillStyle = fill; ctx.fillText(txt, x, y);
  }
  function drawCloud(x, y, s, alpha) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = '#fff'; ctx.translate(x, y);
    ctx.beginPath();
    ctx.arc(-s * 0.65, s * 0.1, s * 0.48, 0, TAU);
    ctx.arc(0, -s * 0.14, s * 0.64, 0, TAU);
    ctx.arc(s * 0.68, s * 0.08, s * 0.46, 0, TAU);
    ctx.rect(-s * 0.65, s * 0.05, s * 1.33, s * 0.5);
    ctx.fill(); ctx.restore();
  }

  // ---------------- 粒子 & 轻提示 ----------------
  var parts = [], toast = { text: '', color: '#FF6FA0', t: 0 };
  var PASTEL = ['#FF8FB1', '#FFC75F', '#7FD8BE', '#A0C4FF', '#CDB4FF', '#FFADAD', '#8EE3F5', '#FFE066'];
  function showToast(text, color) { toast.text = text; toast.color = color || '#FF6FA0'; toast.t = 1.45; }
  function addPart(o) {
    if (parts.length > 500) parts.shift();
    var p = { x: 0, y: 0, vx: 0, vy: 0, g: 0, life: 1, size: 10, rot: 0, vr: 0, color: '#fff', type: 'dot', drag: 0.98, seed: Math.random() * 10 };
    for (var k in o) p[k] = o[k];
    p.max = p.life; parts.push(p);
  }
  function burst(x, y, n, spd, types, colors) {
    for (var i = 0; i < n; i++) {
      var a = rand(0, TAU), s = rand(spd * 0.35, spd);
      addPart({ type: pick(types), x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - spd * 0.35, g: 380,
        life: rand(0.55, 1.05), size: rand(8, 15), color: pick(colors || PASTEL), rot: rand(-0.4, 0.4), vr: rand(-3, 3) });
    }
  }
  function floatText(x, y, text, color, size) {
    addPart({ type: 'text', x: x, y: y, vy: -72, life: 1.1, text: text, color: color, size: size || 22, drag: 0.95 });
  }
  function confetti(n) {
    for (var i = 0; i < n; i++) addPart({ type: 'confetti', x: rand(0, W), y: rand(-80, -10), vx: rand(-40, 40), vy: rand(90, 240),
      g: 50, drag: 0.995, life: rand(2.2, 3.3), size: rand(8, 13), color: pick(PASTEL), rot: rand(0, TAU), vr: rand(-4, 4) });
  }
  function updateParts(dt) {
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i]; p.life -= dt;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      var d = Math.pow(p.drag, dt * 60); p.vx *= d; p.vy *= d; p.vy += p.g * dt;
      if (p.type === 'confetti') p.vx += Math.sin(time * 3 + p.seed) * 30 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    }
  }
  function drawParts() {
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], a = clamp(p.life / p.max * 1.6, 0, 1);
      ctx.save(); ctx.globalAlpha = a; ctx.translate(p.x, p.y);
      if (p.type !== 'text') ctx.rotate(p.rot);
      ctx.fillStyle = p.color; ctx.beginPath();
      switch (p.type) {
        case 'heart': heartPath(ctx, p.size * 0.55); ctx.fill(); break;
        case 'star': starPath(ctx, p.size * 0.7, p.size * 0.32); ctx.fill(); break;
        case 'sparkle': sparklePath(ctx, p.size * 0.7); ctx.fill(); break;
        case 'paw': pawDraw(ctx, p.size * 0.65, p.color); break;
        case 'coin':
          ctx.scale(Math.cos(time * 9 + p.seed), 1);
          ctx.arc(0, 0, p.size * 0.55, 0, TAU); ctx.fillStyle = '#FFD84D'; ctx.fill();
          ctx.lineWidth = 2; ctx.strokeStyle = '#E39A16'; ctx.stroke();
          ctx.fillStyle = '#FFF6C7'; ctx.fillRect(-p.size * 0.16, -p.size * 0.16, p.size * 0.32, p.size * 0.32);
          break;
        case 'boba':
          ctx.arc(0, 0, p.size * 0.45, 0, TAU); ctx.fillStyle = '#5E3D31'; ctx.fill();
          ctx.beginPath(); ctx.arc(-p.size * 0.15, -p.size * 0.15, p.size * 0.13, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fill();
          break;
        case 'dot': ctx.arc(0, 0, p.size * 0.35, 0, TAU); ctx.fill(); break;
        case 'ring': {
          var k = 1 - p.life / p.max; ctx.strokeStyle = p.color; ctx.lineWidth = 3.5 * (1 - k) + 0.5;
          ctx.arc(0, 0, p.size * (0.45 + k * 1.15), 0, TAU); ctx.stroke(); break;
        }
        case 'confetti': ctx.scale(1, Math.cos(time * 7 + p.seed)); ctx.fillRect(-p.size * 0.5, -p.size * 0.3, p.size, p.size * 0.6); break;
        case 'text': {
          var t = 1 - p.life / p.max, sc = t < 0.12 ? 0.5 + t / 0.12 * 0.6 : 1.1 - Math.min(0.1, t - 0.12);
          ctx.scale(sc, sc); ctx.font = font(p.size, '900'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          outlinedText(p.text, 0, 0, p.color, 6); break;
        }
      }
      ctx.restore();
    }
  }

  // ---------------- 4 模式各自独立解压进度 & 盲盒解锁 ----------------
  var mode = 0;
  var meterShow = 0, fever = 0, combo = 0, lastHit = -9, comboPop = 0, modal = null;
  var firstHint = save.total > 0 ? 0 : 1;
  function maxCount(m) { return m === 0 ? CHARS.length : m === 1 ? SHEETS.length : m === 2 ? SLIMES.length : MUYU_SKINS.length; }
  function hit() {
    combo = time - lastHit < 0.85 ? combo + 1 : 1; lastHit = time;
    save.total++; dirty = true; firstHint = 0;
    if (combo >= 4) comboPop = 1;
    if (combo % 20 === 0) { SFX.play('chime'); floatText(W / 2, L.play.y + 46, combo + ' 连击！太解压啦', '#FF5C93', 24); }
  }
  function addMeter(v) {
    if (fever > 0) return;
    save.meters[mode] = (save.meters[mode] || 0) + v;
    dirty = true;
    if (save.meters[mode] >= 100) {
      save.meters[mode] = 0; meterShow = 0;
      feverGo(mode);
    }
  }
  function feverGo(m) {
    fever = 2.8; save.fevers++;
    SFX.play('fanfare'); vib('long'); confetti(110);
    floatText(W / 2, L.play.y + L.play.h * 0.24, '✨ 超级解压 ✨', '#FF5C93', 34);
    var cap = maxCount(m);
    if (save.unlocked[m] < cap) {
      save.unlocked[m]++;
      openModal(m, save.unlocked[m] - 1);
    }
    persist();
  }

  // ---------------- 极简布局 ----------------
  var L = { top: 0, hudH: 46, tabY: 0, tabH: 58, play: { x: 0, y: 0, w: 0, h: 0 } };
  function layout() {
    L.top = (P.safeTop || 0) + 10;
    L.tabY = H - (P.safeBottom || 0) - L.tabH - 12;
    L.play = { x: 0, y: L.top + L.hudH, w: W, h: L.tabY - (L.top + L.hudH) };
    layoutSquish(); wrap.needBuild = true; S.needBuild = true;
  }

  // =====================================================================
  //  模式一：软体捏捏（8 款萌物 · 指压凹陷 + 慢回弹揉捏 + 果冻波纹）
  // =====================================================================
  var MATS = {
    mochi: { k: 138, c: 5.4, dk: 2.3, hop: 0.32 },
    jelly: { k: 195, c: 2.7, dk: 4.5, hop: 0.36 },
    gummy: { k: 215, c: 3.5, dk: 3.6, hop: 0.44 }
  };
  var CHARS = [
    { name: '草莓大福', body: '#FFD6E5', body2: '#FF9EBF', line: '#DF6E95', cheek: '#FF76A0', deco: 'strawberry', pitch: 1, mat: 'mochi' },
    { name: '小黄鸡', body: '#FFF1AA', body2: '#FFCF4A', line: '#D99E26', cheek: '#FF9573', deco: 'chick', pitch: 1.28, mat: 'gummy' },
    { name: '猫猫团', body: '#FFFFFF', body2: '#F2E5F8', line: '#AE93BF', cheek: '#FFA8C2', deco: 'cat', pitch: 1.15, mat: 'mochi' },
    { name: '青蛙果冻', body: '#D1FAC8', body2: '#86DC8A', line: '#52A862', cheek: '#FF97AA', deco: 'frog', pitch: 0.9, mat: 'jelly' },
    { name: '小熊软糖', body: '#FCD8B2', body2: '#E7A068', line: '#B97848', cheek: '#FF9887', deco: 'bear', pitch: 0.85, mat: 'gummy' },
    { name: '棉花云朵', body: '#F5FBFF', body2: '#C5E3FF', line: '#7EB0E3', cheek: '#FFB2CC', deco: 'cloud', pitch: 1.2, mat: 'mochi', shape: function (t) { return 1 + 0.048 * Math.cos(7 * t); } },
    { name: '焦糖布丁', body: '#FFF2BC', body2: '#FFD264', line: '#CC9436', cheek: '#FF987F', deco: 'pudding', pitch: 0.95, mat: 'jelly' },
    { name: '星星史莱姆', body: '#E9DAFF', body2: '#B690FF', line: '#8462D1', cheek: '#FF99D6', deco: 'star', pitch: 1.1, mat: 'jelly', shape: function (t) { return 1 + 0.1 * Math.cos(5 * (t + Math.PI / 2)); } }
  ];
  var WORDS = ['啵~', '噗叽', 'QQ弹', '好软!', '舒服~', '咕叽', '软乎乎', '弹弹弹', 'duang~'];
  var WORDS_BIG = ['拉长啦!', 'biu~回弹!', '好有弹性!', '扯不坏哒!'];
  var WORDS_KNEAD = ['好舒服~', '揉揉~', '软糯糯', '呼噜噜~'];
  var KAOMOJI = ['(｡･ω･｡)', '(=^･ω･^=)', '(≧▽≦)', '(*/ω＼*)', '(๑•̀ㅂ•́)و✧', 'ヾ(•ω•`)o'];
  var STAR_GL = [[-0.42, -0.18], [0.36, -0.36], [0.12, 0.45], [-0.55, 0.3], [0.62, 0.12], [-0.08, -0.58]];

  var N = 60;
  var B = { pts: [], rp: [], s: 0, sv: 0, hop: 0, hopV: 0, grabs: [], dents: [], press: 0, pull: 0, knead: 0,
    kneadT: 0, exprT: 0, blinkT: 2, blink: 0, lx: 0, ly: 0, fpx: 0, fpy: 0, R: 110, cx: 0, floorY: 0,
    floorU: 0.75, idx: save.sel[0] || 0, shake: 0, fcx: 0, fcy: 0, sx: 1, sy: 1, swipe: null };
  function makePts() { var a = []; for (var i = 0; i < N; i++) a.push({ th: i / N * TAU, ux: 0, uy: 0, dx: 0, dy: 0, vx: 0, vy: 0 }); return a; }
  B.pts = makePts(); for (var i0 = 0; i0 < N; i0++) B.rp.push({ x: 0, y: 0 });
  function restShape(ch, pts) {
    var fu = 0;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i], s = ch.shape ? ch.shape(p.th) : 1;
      var x = Math.cos(p.th) * 1.07 * s, y = Math.sin(p.th) * 0.94 * s;
      if (y > 0) y *= 0.8;
      p.ux = x; p.uy = y; if (y > fu) fu = y;
    }
    return fu;
  }
  function jiggleRipple(ang, amp) {
    for (var i = 0; i < N; i++) {
      var p = B.pts[i], w = Math.cos(2 * (p.th - ang)) * 0.65 + Math.cos(3 * (p.th - ang)) * 0.35;
      p.vx += Math.cos(p.th) * w * amp;
      p.vy += Math.sin(p.th) * w * amp;
    }
  }
  function setChar(i, silent) {
    B.idx = (i + CHARS.length) % CHARS.length;
    B.floorU = restShape(CHARS[B.idx], B.pts);
    for (var k = 0; k < N; k++) { var p = B.pts[k]; p.dx = p.dy = p.vx = p.vy = 0; }
    B.grabs.length = 0; B.dents.length = 0; B.s = silent ? 0 : -0.42; B.sv = 0; B.exprT = silent ? 0 : 0.8;
    if (!silent) jiggleRipple(-Math.PI / 2, B.R * 2.2);
    if (B.idx < save.unlocked[0]) { save.sel[0] = B.idx; persist(); }
    if (!silent) SFX.play('boing', 1.15 * CHARS[B.idx].pitch, 0.65);
  }
  function layoutSquish() {
    var p = L.play;
    B.R = Math.min(p.w * 0.34, p.h * 0.255);
    B.cx = W / 2; B.floorY = p.y + p.h * 0.66;
  }
  function computeBody() {
    var R = B.R, sx = 1 + 0.35 * B.s, sy = 1 - 0.32 * B.s, fy = B.floorY - B.hop;
    var shx = Math.sin(time * 45) * B.shake * 7, ax = 0, ay = 0;
    for (var i = 0; i < N; i++) {
      var p = B.pts[i], r = B.rp[i];
      r.x = B.cx + shx + p.ux * R * sx + p.dx;
      r.y = fy + (p.uy - B.floorU) * R * sy + p.dy;
      if (r.y > B.floorY + 3) r.y = B.floorY + 3;
      ax += r.x; ay += r.y;
    }
    B.sx = sx; B.sy = sy; B.fcx = ax / N; B.fcy = ay / N;
  }
  function squishStart(id, x, y) {
    firstHint = 0; computeBody();
    var dist = Math.hypot(x - B.fcx, y - B.fcy);
    if (dist > B.R * 1.32) { B.swipe = { id: id, x0: x, y0: y, done: false }; burst(x, y, 4, 100, ['sparkle']); return; }
    if (B.idx >= save.unlocked[0]) {
      B.shake = 1; SFX.play('deny'); vib('light');
      showToast('填满左上爱心解锁「' + CHARS[B.idx].name + '」~', '#9B7BB8'); return;
    }
    if (B.grabs.length >= 2) return;
    var w = new Float32Array(N), sig = B.R * 0.58;
    for (var i = 0; i < N; i++) {
      var r = B.rp[i], dd = (r.x - x) * (r.x - x) + (r.y - y) * (r.y - y);
      w[i] = Math.exp(-dd / (2 * sig * sig));
    }
    var dent = { id: id, x: x, y: y, depth: 0.22, hold: true, rx: (x - B.fcx) / B.R, ry: (y - B.fcy) / B.R };
    B.dents.push(dent);
    B.grabs.push({ id: id, x0: x, y0: y, x: x, y: y, lx: x, ly: y, w: w, dx: 0, dy: 0,
      pull: 0, maxPull: 0, kneadDist: 0, wheee: false, sStep: 0, dent: dent, inside: dist < B.R * 0.85 });
    jiggleRipple(Math.atan2(y - B.fcy, x - B.fcx), B.R * 2.6);
    SFX.play('squish', rand(0.9, 1.12) * CHARS[B.idx].pitch);
    addPart({ type: 'ring', x: x, y: y, life: 0.34, size: B.R * 0.24, color: '#fff', drag: 1 });
    vib('light'); burst(x, y, 4, 85, ['dot', 'sparkle'], ['#fff', CHARS[B.idx].body2]);
  }
  function squishMove(id, x, y) {
    if (B.swipe && B.swipe.id === id && !B.swipe.done) {
      var sdx = x - B.swipe.x0;
      if (Math.abs(sdx) > 55) { B.swipe.done = true; setChar(B.idx + (sdx < 0 ? 1 : -1)); }
      return;
    }
    for (var i = 0; i < B.grabs.length; i++) {
      var g = B.grabs[i]; if (g.id !== id) continue;
      var step = Math.hypot(x - g.lx, y - g.ly);
      g.lx = x; g.ly = y; g.x = x; g.y = y;
      g.inside = Math.hypot(x - B.fcx, y - B.fcy) < B.R * 0.92;
      if (g.inside && step > 1) {
        g.kneadDist += step; B.knead = Math.min(1, B.knead + step * 0.008);
        addMeter(step * 0.017);
        if (time - B.kneadT > 0.14 && step > 2.5) {
          B.kneadT = time;
          SFX.play('knead', rand(0.9, 1.15) * CHARS[B.idx].pitch, clamp(step / 14, 0.45, 1));
          if (Math.random() < 0.35) addPart({ type: 'heart', x: x + rand(-18, 18), y: y - 10, vx: rand(-20, 20), vy: rand(-55, -25), g: -15, life: 0.75, size: rand(9, 13), color: CHARS[B.idx].cheek });
          if (g.kneadDist > 130 && Math.random() < 0.25) {
            hit(); vib('light');
            floatText(B.fcx + rand(-40, 40), B.fcy - B.R * 1.15, pick(WORDS_KNEAD), CHARS[B.idx].line, 21);
          }
        }
      }
    }
  }
  function squishEnd(id) {
    if (B.swipe && B.swipe.id === id) { B.swipe = null; return; }
    var gi = -1; for (var i = 0; i < B.grabs.length; i++) if (B.grabs[i].id === id) gi = i;
    if (gi < 0) return;
    var g = B.grabs[gi]; B.grabs.splice(gi, 1);
    if (g.dent) g.dent.hold = false;
    var ch = CHARS[B.idx], mat = MATS[ch.mat], pull = g.maxPull, pr = B.press;
    SFX.play('boing', (0.9 + pull * 0.45) * ch.pitch * rand(0.95, 1.05), 0.72 + pull * 0.45);
    if (pull > 0.55) SFX.play('kissPop', ch.pitch * 1.05, 0.55);
    jiggleRipple(Math.atan2(g.y - B.fcy, g.x - B.fcx), B.R * (3.2 + pull * 4.5));
    if (B.grabs.length === 0) {
      if (pull < 0.25 && pr > 0.3 && g.kneadDist < 120) B.hopV = Math.sqrt(2 * B.R * 30 * B.R * mat.hop * pr);
      B.exprT = 1.05;
    }
    computeBody();
    burst(g.x, g.y, (7 + pull * 14) | 0, 200 + pull * 260, ['heart', 'star', 'sparkle', 'dot']);
    var word = pull > 0.55 ? pick(WORDS_BIG) : g.kneadDist > 110 ? pick(WORDS_KNEAD) : pick(WORDS);
    floatText(B.fcx + rand(-45, 45), B.fcy - B.R * 1.15, word, ch.line, pull > 0.55 ? 29 : 23);
    vib(pull > 0.5 ? 'medium' : 'light');
    hit();
    addMeter(5 + pull * 9.5 + Math.min(combo, 10) * 0.4);
  }
  function landed(imp) {
    if (imp < B.R * 2) return;
    SFX.play('plop', CHARS[B.idx].pitch, 0.65); vib('light');
    jiggleRipple(Math.PI / 2, B.R * 3.0);
    for (var i = 0; i < 6; i++) {
      var s = i < 3 ? -1 : 1;
      addPart({ type: 'dot', x: B.cx + s * B.R * 0.9, y: B.floorY, vx: s * rand(40, 120), vy: rand(-60, -20), g: 120, life: 0.5, size: rand(8, 12), color: 'rgba(255,255,255,0.9)' });
    }
  }
  function updateSquish(dt) {
    var ch = CHARS[B.idx], mat = MATS[ch.mat], has = B.grabs.length > 0, i, g;
    B.press = has ? Math.min(1, B.press + dt * 4.5) : Math.max(0, B.press - dt * 5);
    B.knead = Math.max(0, B.knead - dt * 1.6);
    var mp = 0, M = B.R * 1.38;
    for (i = 0; i < B.grabs.length; i++) {
      g = B.grabs[i];
      var dx = g.x - g.x0, dy = g.y - g.y0, Ld = Math.hypot(dx, dy), L2 = M * Math.tanh(Ld / M);
      if (Ld > 0.001) { dx *= L2 / Ld; dy *= L2 / Ld; }
      var dragScale = g.inside ? 0.58 : 1.05;
      g.dx = dx * dragScale; g.dy = dy * dragScale;
      g.pull = g.inside ? (L2 / M) * 0.45 : L2 / M;
      if (g.pull > g.maxPull) g.maxPull = g.pull;
      if (g.pull > 0.32 && g.sStep < 1) { g.sStep = 1; SFX.play('stretch', 0.95 * ch.pitch, 0.75); vib('light'); }
      if (g.pull > 0.62 && !g.wheee) { g.wheee = true; g.sStep = 2; SFX.play('stretch', 1.28 * ch.pitch, 0.9); SFX.play('wheee', ch.pitch, 0.8); vib('light'); }
      if (g.pull > mp) mp = g.pull;
      if (g.dent) {
        g.dent.x = lerp(g.dent.x, g.x, Math.min(1, dt * 18));
        g.dent.y = lerp(g.dent.y, g.y, Math.min(1, dt * 18));
        g.dent.rx = clamp((g.dent.x - B.fcx) / B.R, -0.82, 0.82);
        g.dent.ry = clamp((g.dent.y - B.fcy) / B.R, -0.72, 0.72);
        g.dent.depth = Math.min(1, g.dent.depth + dt * 6);
      }
    }
    for (i = B.dents.length - 1; i >= 0; i--) {
      if (!B.dents[i].hold) { B.dents[i].depth -= dt * mat.dk; if (B.dents[i].depth <= 0) B.dents.splice(i, 1); }
    }
    B.pull = mp;
    var sT = has ? 0.88 * B.press * (1 - 0.7 * mp) : Math.sin(time * 2.3) * 0.028;
    var G = B.R * 30, steps = Math.max(2, Math.ceil(dt / 0.005)), h = dt / steps, pts = B.pts;
    for (var s = 0; s < steps; s++) {
      var ks = has ? 240 : mat.k, cs = has ? 12 : mat.c;
      B.sv += (ks * (sT - B.s) - cs * B.sv) * h; B.s = clamp(B.s + B.sv * h, -0.6, 1.12);
      if (B.hop > 0 || B.hopV > 0) {
        B.hopV -= G * h; B.hop += B.hopV * h;
        if (B.hop <= 0) { B.hop = 0; var imp = -B.hopV; B.hopV = 0; B.sv += imp / B.R * 1.15; landed(imp); }
      }
      for (i = 0; i < N; i++) {
        var p = pts[i], tx = 0, ty = 0, ws = 0;
        for (var j = 0; j < B.grabs.length; j++) {
          g = B.grabs[j]; tx += g.w[i] * g.dx; ty += g.w[i] * g.dy; ws += g.w[i];
          if (g.inside) {
            var rx = B.rp[i].x - g.x, ry = B.rp[i].y - g.y, rd = Math.hypot(rx, ry);
            if (rd > 1 && rd < B.R * 0.65) {
              var indent = (1 - rd / (B.R * 0.65)) * B.R * 0.22 * B.press;
              tx -= p.ux * indent * 0.45; ty -= p.uy * indent * 0.45;
            }
          }
        }
        if (ws > 1) ws = 1;
        var kk = has ? 125 + 680 * ws : mat.k, cc = has ? 8.5 + 14 * ws : mat.c;
        var a = pts[(i + N - 1) % N], b = pts[(i + 1) % N];
        var lx = (a.dx + b.dx) * 0.5 - p.dx, ly = (a.dy + b.dy) * 0.5 - p.dy;
        p.vx += (-kk * (p.dx - tx) - cc * p.vx + 1150 * lx) * h;
        p.vy += (-kk * (p.dy - ty) - cc * p.vy + 1150 * ly) * h;
      }
      for (i = 0; i < N; i++) { pts[i].dx += pts[i].vx * h; pts[i].dy += pts[i].vy * h; }
    }
    B.exprT -= dt; B.shake = Math.max(0, B.shake - dt * 3);
    B.blinkT -= dt; if (B.blinkT < 0) { B.blink = 0.14; B.blinkT = rand(2, 5); }
    B.blink = Math.max(0, B.blink - dt);
    var tx2 = Math.sin(time * 0.7) * 0.4, ty2 = Math.cos(time * 0.9) * 0.3, fpxT = 0, fpyT = 0;
    if (has) {
      g = B.grabs[0];
      tx2 = clamp((g.x - B.fcx) / B.R, -1, 1); ty2 = clamp((g.y - B.fcy) / B.R, -1, 1);
      if (g.inside) { fpxT = -tx2 * B.R * 0.12 * B.press; fpyT = -ty2 * B.R * 0.1 * B.press; }
    }
    B.lx = lerp(B.lx, tx2, Math.min(1, dt * 8)); B.ly = lerp(B.ly, ty2, Math.min(1, dt * 8));
    B.fpx = lerp(B.fpx, fpxT, Math.min(1, dt * 12)); B.fpy = lerp(B.fpy, fpyT, Math.min(1, dt * 12));
  }

  // ---- 角色绘制 ----
  var LOCKED_COL = { body: '#ECE6F0', body2: '#D3CADC', line: '#B5AAC2', cheek: 'rgba(0,0,0,0)' };
  function faceGeom(F) {
    var R = F.R, fx = F.cx + (F.px || 0) + F.lookX * R * 0.065, fy = F.cy + (F.py || 0) + R * 0.06 * F.sy + F.lookY * R * 0.045;
    return { fx: fx, fy: fy, ex: R * 0.32 * F.sx, ey: fy - R * 0.02, es: R * 0.105, my: fy + R * 0.175 * F.sy };
  }
  function decoBack(c, ch, pts, F, col, Lk) {
    var R = F.R, s, a;
    if (ch.deco === 'cat') {
      for (s = -1; s <= 1; s += 2) {
        a = ptAt(pts, -Math.PI / 2 + s * 0.62);
        c.save(); c.translate(a.x, a.y); c.rotate(a.rot + s * 0.14);
        c.beginPath(); c.moveTo(-R * 0.25, R * 0.15); c.lineTo(-R * 0.04, -R * 0.35);
        c.quadraticCurveTo(0, -R * 0.42, R * 0.04, -R * 0.35); c.lineTo(R * 0.25, R * 0.15); c.closePath();
        c.fillStyle = col.body; c.fill(); c.lineWidth = Math.max(2, R * 0.044); c.strokeStyle = col.line; c.lineJoin = 'round'; c.stroke();
        c.beginPath(); c.moveTo(-R * 0.13, R * 0.08); c.lineTo(0, -R * 0.24); c.lineTo(R * 0.13, R * 0.08); c.closePath();
        c.fillStyle = Lk ? col.body2 : '#FFC0D6'; c.fill(); c.restore();
      }
    } else if (ch.deco === 'frog' || ch.deco === 'bear') {
      var frog = ch.deco === 'frog';
      for (s = -1; s <= 1; s += 2) {
        a = ptAt(pts, -Math.PI / 2 + s * (frog ? 0.54 : 0.68));
        c.save(); c.translate(a.x, a.y); c.rotate(a.rot);
        c.beginPath(); ell(c, 0, -R * 0.02, R * (frog ? 0.26 : 0.22), R * (frog ? 0.26 : 0.22), 0);
        c.fillStyle = col.body; c.fill(); c.lineWidth = Math.max(2, R * 0.044); c.strokeStyle = col.line; c.stroke();
        c.beginPath();
        if (frog) { ell(c, -R * 0.07, -R * 0.1, R * 0.07, R * 0.045, -0.5); c.fillStyle = 'rgba(255,255,255,0.85)'; }
        else { ell(c, 0, -R * 0.03, R * 0.115, R * 0.115, 0); c.fillStyle = Lk ? col.body2 : '#FFE5CA'; }
        c.fill(); c.restore();
      }
    }
  }
  function decoClip(c, ch, pts, F, col, Lk, dents) {
    var R = F.R, i;
    if (ch.deco === 'pudding') {
      var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (i = 0; i < pts.length; i++) { var p = pts[i]; if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y; }
      var yc = minY + (maxY - minY) * 0.3;
      c.beginPath(); c.moveTo(minX - 6, minY - 6); c.lineTo(maxX + 6, minY - 6); c.lineTo(maxX + 6, yc);
      for (var x = maxX; x >= minX - 6; x -= 4) {
        var u = (x - minX) / Math.max(1, maxX - minX);
        c.lineTo(x, yc + R * 0.04 * Math.sin(u * TAU * 3) + R * 0.13 * Math.pow(Math.max(0, Math.sin(u * TAU * 2 + 1)), 6));
      }
      c.closePath(); c.fillStyle = Lk ? col.body2 : '#C98236'; c.fill();
      c.beginPath(); ell(c, minX + (maxX - minX) * 0.3, minY + (maxY - minY) * 0.1, R * 0.17, R * 0.055, -0.2);
      c.fillStyle = 'rgba(255,255,255,0.4)'; c.fill();
    } else if (ch.deco === 'star' && !Lk) {
      c.fillStyle = '#fff';
      for (i = 0; i < STAR_GL.length; i++) {
        c.save(); c.translate(F.cx + STAR_GL[i][0] * R * F.sx, F.cy + STAR_GL[i][1] * R * F.sy);
        c.beginPath(); sparklePath(c, R * 0.06 * (0.6 + 0.4 * Math.sin(time * 3 + i * 1.7))); c.fill(); c.restore();
      }
    } else if (ch.deco === 'chick' && !Lk) {
      c.fillStyle = col.body2;
      var flap = Math.sin(time * 12) * (B.hop > 2 ? 0.35 : 0.03);
      for (var s = -1; s <= 1; s += 2) { c.beginPath(); ell(c, F.cx + s * R * 0.94 * F.sx, F.cy + R * 0.24 * F.sy, R * 0.22, R * 0.13, s * (0.7 + flap)); c.fill(); }
    }
    var gr = c.createLinearGradient(0, F.cy, 0, F.cy + R * 1.15);
    gr.addColorStop(0, 'rgba(155,75,115,0)'); gr.addColorStop(1, 'rgba(155,75,115,0.12)');
    c.fillStyle = gr; c.fillRect(F.cx - R * 2, F.cy, R * 4, R * 1.5);
    if (!Lk) { smoothPath(c, pts); c.strokeStyle = 'rgba(255,255,255,0.52)'; c.lineWidth = R * 0.14; c.stroke(); }
    if (dents && dents.length && !Lk) {
      for (i = 0; i < dents.length; i++) {
        var dn = dents[i], d = dn.depth; if (d <= 0.02) continue;
        var dx = F.cx + dn.rx * R * F.sx, dy = F.cy + dn.ry * R * F.sy, dr = R * (0.36 + 0.12 * d);
        var dg = c.createRadialGradient(dx - dr * 0.18, dy - dr * 0.2, dr * 0.06, dx, dy, dr);
        dg.addColorStop(0, 'rgba(175,75,115,' + (0.28 * d) + ')');
        dg.addColorStop(0.58, 'rgba(195,95,135,' + (0.12 * d) + ')');
        dg.addColorStop(0.84, 'rgba(255,255,255,' + (0.32 * d) + ')');
        dg.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = dg; c.beginPath(); c.arc(dx, dy, dr, 0, TAU); c.fill();
      }
    }
  }
  function decoFront(c, ch, pts, F, col, Lk) {
    var R = F.R, a, s, Gm = faceGeom(F);
    if (ch.deco === 'strawberry') {
      a = ptAt(pts, -Math.PI / 2); var sz = R * 0.18;
      c.save(); c.translate(a.x, a.y); c.rotate(a.rot); c.translate(0, -sz * 0.52);
      c.beginPath(); c.moveTo(0, sz); c.bezierCurveTo(-sz * 1.15, sz * 0.4, -sz * 1.0, -sz * 0.8, 0, -sz * 0.72);
      c.bezierCurveTo(sz * 1.0, -sz * 0.8, sz * 1.15, sz * 0.4, 0, sz); c.closePath();
      c.fillStyle = Lk ? col.body2 : '#FF5A7C'; c.fill(); c.lineWidth = Math.max(1.5, R * 0.028); c.strokeStyle = Lk ? col.line : '#D63B5B'; c.stroke();
      if (!Lk) {
        c.fillStyle = '#FFE494';
        [[-0.4, -0.2], [0.35, -0.25], [0, 0.1], [-0.25, 0.4], [0.3, 0.35]].forEach(function (q) { c.beginPath(); ell(c, q[0] * sz, q[1] * sz, sz * 0.08, sz * 0.12, 0); c.fill(); });
        c.fillStyle = '#6BCB77';
        for (var k = 0; k < 5; k++) { c.beginPath(); ell(c, Math.cos(-Math.PI / 2 + k * TAU / 5) * sz * 0.3, -sz * 0.75 + Math.sin(-Math.PI / 2 + k * TAU / 5) * sz * 0.2, sz * 0.28, sz * 0.12, -Math.PI / 2 + k * TAU / 5); c.fill(); }
      }
      c.restore();
    } else if (ch.deco === 'chick') {
      a = ptAt(pts, -Math.PI / 2);
      c.save(); c.translate(a.x, a.y); c.rotate(a.rot);
      for (s = -1; s <= 1; s++) { c.beginPath(); ell(c, s * R * 0.075, -R * 0.11, R * 0.048, R * 0.14, s * 0.45); c.fillStyle = col.body2; c.fill(); c.lineWidth = Math.max(1.5, R * 0.028); c.strokeStyle = col.line; c.stroke(); }
      c.restore();
    } else if (ch.deco === 'cat' && !Lk) {
      c.save(); c.strokeStyle = col.line; c.lineWidth = Math.max(1.3, R * 0.022); c.lineCap = 'round'; c.globalAlpha = 0.7;
      for (s = -1; s <= 1; s += 2) for (var w = -1; w <= 1; w += 2) {
        c.beginPath(); c.moveTo(Gm.fx + s * R * 0.64 * F.sx, Gm.fy + R * 0.08 + w * R * 0.045);
        c.lineTo(Gm.fx + s * R * 0.88 * F.sx, Gm.fy + R * 0.06 + w * R * 0.1); c.stroke();
      }
      c.restore();
    } else if (ch.deco === 'bear' && !Lk) {
      c.beginPath(); ell(c, Gm.fx, Gm.my + R * 0.02, R * 0.21 * F.sx, R * 0.145 * F.sy, 0); c.fillStyle = '#FFF3E6'; c.fill();
    } else if (ch.deco === 'cloud' && !Lk) {
      c.fillStyle = '#FFD84D';
      [[1.02, -0.82, 0], [1.22, -0.45, 2], [-1.08, -0.68, 4]].forEach(function (q) {
        c.save(); c.translate(F.cx + q[0] * R, F.cy + q[1] * R); c.beginPath(); sparklePath(c, R * 0.095 * (0.55 + 0.45 * Math.sin(time * 4 + q[2]))); c.fill(); c.restore();
      });
    } else if (ch.deco === 'pudding') {
      a = ptAt(pts, -Math.PI / 2);
      c.save(); c.translate(a.x, a.y); c.rotate(a.rot);
      c.beginPath(); c.moveTo(0, -R * 0.16); c.quadraticCurveTo(R * 0.02, -R * 0.34, R * 0.13, -R * 0.38);
      c.strokeStyle = Lk ? col.line : '#6BBF59'; c.lineWidth = Math.max(2, R * 0.034); c.lineCap = 'round'; c.stroke();
      c.beginPath(); ell(c, 0, -R * 0.1, R * 0.105, R * 0.105, 0); c.fillStyle = Lk ? col.body2 : '#FF4D6D'; c.fill();
      c.beginPath(); ell(c, -R * 0.03, -R * 0.13, R * 0.032, R * 0.024, -0.5); c.fillStyle = 'rgba(255,255,255,0.85)'; c.fill();
      c.restore();
    }
  }
  function drawFace(c, F, col, deco, Lk) {
    var R = F.R, Gm = faceGeom(F), ink = '#4E3140', e = F.expr, es = Gm.es, s;
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = Math.max(2, R * 0.044);
    if (Lk) {
      c.font = font(R * 0.58, '900'); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = col.line;
      c.fillText('?', Gm.fx, Gm.fy); c.restore(); return;
    }
    var bl = 0.52 + (F.press || 0) * 0.35;
    c.globalAlpha = bl; c.fillStyle = col.cheek; c.beginPath();
    var bxL = Gm.fx - R * 0.54 * F.sx, bxR = Gm.fx + R * 0.54 * F.sx, byC = Gm.fy + R * 0.13 * F.sy;
    ell(c, bxL, byC, R * 0.145, R * 0.082, 0); ell(c, bxR, byC, R * 0.145, R * 0.082, 0); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.65)'; c.lineWidth = Math.max(1.2, R * 0.018);
    [bxL, bxR].forEach(function (bx) {
      c.beginPath(); c.moveTo(bx - R * 0.04, byC + R * 0.025); c.lineTo(bx - R * 0.01, byC - R * 0.025);
      c.moveTo(bx + R * 0.015, byC + R * 0.025); c.lineTo(bx + R * 0.045, byC - R * 0.025); c.stroke();
    });
    c.globalAlpha = 1; c.lineWidth = Math.max(2, R * 0.044); c.fillStyle = ink; c.strokeStyle = ink;
    for (s = -1; s <= 1; s += 2) {
      var x = Gm.fx + s * Gm.ex, y = Gm.ey;
      if (e === 'press') { c.beginPath(); c.moveTo(x + s * es, y - es * 0.78); c.lineTo(x - s * es * 0.68, y); c.lineTo(x + s * es, y + es * 0.78); c.stroke(); }
      else if (e === 'happy' || e === 'knead') { c.beginPath(); c.arc(x, y + es * 0.45, es * 0.88, Math.PI * 1.14, Math.PI * 1.86); c.stroke(); }
      else if (e === 'blink') { c.beginPath(); c.arc(x, y - es * 0.3, es * 0.82, Math.PI * 0.15, Math.PI * 0.85); c.stroke(); }
      else {
        var big = e === 'pull' ? 1.24 : 1, rx = es * 0.82 * big, ry = es * 1.02 * big * clamp(F.sy, 0.76, 1.24);
        c.beginPath(); ell(c, x, y, rx, ry, 0); c.fillStyle = ink; c.fill();
        c.fillStyle = '#fff'; c.beginPath(); ell(c, x - rx * 0.28, y - ry * 0.32, rx * 0.42, ry * 0.36, 0); c.fill();
        c.beginPath(); ell(c, x + rx * 0.32, y + ry * 0.34, rx * 0.19, ry * 0.17, 0); c.fill(); c.fillStyle = ink;
      }
    }
    if (e === 'pull') {
      var dx = Gm.fx + Gm.ex + es * 1.9, dy = Gm.ey - es * 1.2;
      c.beginPath(); c.moveTo(dx, dy - es * 0.9); c.quadraticCurveTo(dx + es * 0.7, dy + es * 0.1, dx, dy + es * 0.45);
      c.quadraticCurveTo(dx - es * 0.7, dy + es * 0.1, dx, dy - es * 0.9); c.fillStyle = '#9ED8FF'; c.fill(); c.fillStyle = ink;
    }
    var mx = Gm.fx, my = Gm.my, m = R * 0.05;
    if (deco === 'chick') {
      var b = R * 0.092, open = (e === 'happy' || e === 'pull' || e === 'knead') ? R * 0.06 : e === 'press' ? R * 0.025 : 0;
      c.lineWidth = Math.max(1.5, R * 0.025); c.strokeStyle = '#E07B1A'; c.fillStyle = '#FF9F43';
      c.beginPath(); c.moveTo(mx - b * 0.6, my + open * 0.3); c.lineTo(mx + b * 0.6, my + open * 0.3); c.lineTo(mx, my + open * 0.3 + b * 0.6); c.closePath(); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(mx - b, my - b * 0.3 - open * 0.5); c.lineTo(mx + b, my - b * 0.3 - open * 0.5); c.lineTo(mx, my + b * 0.45 - open * 0.5); c.closePath(); c.fill(); c.stroke();
    } else if (e === 'press') {
      c.beginPath(); c.moveTo(mx - m * 1.6, my);
      for (var k = 1; k <= 4; k++) c.lineTo(mx - m * 1.6 + k * m * 0.8, my + (k % 2 ? -m * 0.55 : 0));
      c.stroke();
    } else if (e === 'pull') {
      c.beginPath(); ell(c, mx, my + m * 0.6, m * 1.3, m * 1.8 * clamp(F.sy, 0.8, 1.4), 0); c.fill();
      c.fillStyle = '#FF8FA8'; c.beginPath(); ell(c, mx, my + m * 1.6, m * 0.8, m * 0.6, 0); c.fill();
    } else if (e === 'happy' || e === 'knead') {
      c.beginPath(); c.moveTo(mx - m * 1.8, my - m * 0.2); c.quadraticCurveTo(mx, my + m * 3.1, mx + m * 1.8, my - m * 0.2); c.closePath(); c.fill();
      c.fillStyle = '#FF8FA8'; c.beginPath(); ell(c, mx, my + m * 1.05, m * 0.82, m * 0.44, 0); c.fill();
    } else if (deco === 'frog') {
      c.beginPath(); c.arc(mx, my - R * 0.12, R * 0.2, Math.PI * 0.28, Math.PI * 0.72); c.stroke();
    } else {
      var mm = m * 0.88;
      c.beginPath(); c.arc(mx - mm, my, mm, 0, Math.PI); c.moveTo(mx + 2 * mm, my); c.arc(mx + mm, my, mm, 0, Math.PI); c.stroke();
    }
    c.restore();
  }
  function drawCharacter(c, ch, pts, F, Lk, dents) {
    var R = F.R, col = Lk ? LOCKED_COL : ch;
    decoBack(c, ch, pts, F, col, Lk);
    smoothPath(c, pts);
    var g = c.createRadialGradient(F.cx - R * 0.34, F.cy - R * 0.46, R * 0.08, F.cx, F.cy, R * 1.38);
    g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.28, col.body); g.addColorStop(1, col.body2);
    c.fillStyle = g; c.fill();
    c.save(); smoothPath(c, pts); c.clip(); decoClip(c, ch, pts, F, col, Lk, dents); c.restore();
    smoothPath(c, pts); c.lineWidth = Math.max(2, R * 0.044); c.strokeStyle = col.line; c.lineJoin = 'round'; c.stroke();
    c.save(); c.fillStyle = '#fff'; c.globalAlpha = 0.82;
    c.beginPath(); ell(c, F.cx - R * 0.44 * F.sx, F.cy - R * 0.46 * F.sy, R * 0.21 * F.sx, R * 0.105 * F.sy, -0.58); c.fill();
    c.beginPath(); ell(c, F.cx - R * 0.18 * F.sx, F.cy - R * 0.62 * F.sy, R * 0.052, R * 0.038, 0); c.fill();
    c.restore();
    decoFront(c, ch, pts, F, col, Lk);
    drawFace(c, F, col, ch.deco, Lk);
  }
  function staticChar(idx, cx, floorY, R, s) {
    var ch = CHARS[idx], pts = makePts(), fu = restShape(ch, pts), out = [], ax = 0, ay = 0;
    var sx = 1 + 0.32 * s, sy = 1 - 0.3 * s;
    for (var i = 0; i < N; i++) { var p = { x: cx + pts[i].ux * R * sx, y: floorY + (pts[i].uy - fu) * R * sy }; out.push(p); ax += p.x; ay += p.y; }
    return { pts: out, F: { cx: ax / N, cy: ay / N, R: R, sx: sx, sy: sy, expr: 'happy', lookX: 0, lookY: 0, press: 0 } };
  }
  function drawDessertPlate(cx, y, R) {
    ctx.save();
    ctx.globalAlpha = 0.11; ctx.fillStyle = '#9E587A';
    ctx.beginPath(); ell(ctx, cx, y + R * 0.19, R * 1.48, R * 0.29, 0); ctx.fill();
    ctx.globalAlpha = 1;
    var n = 16;
    ctx.fillStyle = '#FFFDF9'; ctx.strokeStyle = '#F7C6D9'; ctx.lineWidth = 2.2;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * TAU;
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * R * 1.32, y + R * 0.07 + Math.sin(a) * R * 0.25, R * 0.13, 0, TAU);
      ctx.fill(); ctx.stroke();
    }
    var pg = ctx.createLinearGradient(cx, y - R * 0.18, cx, y + R * 0.3);
    pg.addColorStop(0, '#FFFFFF'); pg.addColorStop(0.65, '#FFF5F8'); pg.addColorStop(1, '#FFE1EC');
    ctx.beginPath(); ell(ctx, cx, y + R * 0.06, R * 1.36, R * 0.27, 0);
    ctx.fillStyle = pg; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#F8C8DA'; ctx.stroke();
    ctx.beginPath(); ell(ctx, cx, y + R * 0.05, R * 1.08, R * 0.19, 0);
    ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255,175,205,0.55)'; ctx.stroke();
    ctx.restore();
  }
  function drawPawHint(x, y) {
    var bob = Math.pow(Math.max(0, Math.sin(time * 3.5)), 2);
    var px = x + B.R * 0.68, py = y + B.R * 0.02 + bob * 15;
    ctx.save(); ctx.globalAlpha = 0.9 * firstHint;
    if (bob > 0.65) {
      ctx.strokeStyle = '#FF7FAA'; ctx.lineWidth = 2.5; ctx.beginPath();
      ctx.arc(px - 14, py + 8, 9 + (bob - 0.65) * 42, 0, TAU); ctx.stroke();
    }
    ctx.translate(px, py); ctx.rotate(-0.45);
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = '#E58FA9'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ell(ctx, 0, 12, 16, 20, 0); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFB0C8';
    ctx.beginPath(); ell(ctx, 0, 12, 7.5, 6, 0); ctx.fill();
    [[-8, 2], [0, -1], [8, 2]].forEach(function (q) { ctx.beginPath(); ctx.arc(q[0], q[1], 3.4, 0, TAU); ctx.fill(); });
    ctx.restore();
    ctx.save(); ctx.globalAlpha = 0.92 * firstHint;
    ctx.font = font(14, '900'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    outlinedText('按住捏捏我~', x, y - B.R * 1.28 - bob * 4, '#FF6FA0', 5);
    ctx.restore();
  }
  function renderSquish() {
    computeBody();
    var ch = CHARS[B.idx], Lk = B.idx >= save.unlocked[0], has = B.grabs.length > 0;
    drawDessertPlate(B.cx, B.floorY, B.R);
    var hk = 1 / (1 + B.hop / B.R);
    ctx.save(); ctx.globalAlpha = (0.14 + 0.08 * B.press) * hk; ctx.fillStyle = '#9E5476';
    ctx.beginPath(); ell(ctx, B.cx, B.floorY + 3, B.R * 1.02 * B.sx * hk, B.R * 0.14 * hk, 0); ctx.fill(); ctx.restore();
    var expr = has ? (B.pull > 0.52 ? 'pull' : B.knead > 0.4 ? 'knead' : 'press') : B.exprT > 0 ? 'happy' : B.blink > 0 ? 'blink' : 'idle';
    drawCharacter(ctx, ch, B.rp, { cx: B.fcx, cy: B.fcy, R: B.R, sx: B.sx, sy: B.sy, expr: expr, lookX: B.lx, lookY: B.ly, px: B.fpx, py: B.fpy, press: B.press }, Lk, B.dents);
    for (var gi = 0; gi < B.grabs.length; gi++) {
      var gr = B.grabs[gi];
      ctx.save(); ctx.globalAlpha = 0.32; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(gr.x, gr.y, 18 + Math.sin(time * 10) * 2, 0, TAU); ctx.fill(); ctx.restore();
    }
    if (firstHint > 0.02) drawPawHint(B.fcx, B.fcy);

    var py = Math.min(L.tabY - 30, B.floorY + B.R * 0.52 + 28);
    var label = (Lk ? '🔒 ' + ch.name : ch.name) + '  ↻';
    ctx.font = font(14, '900');
    var pw = ctx.measureText(label).width + 34, ph = 34;
    rr(ctx, W / 2 - pw / 2, py - ph / 2, pw, ph, 17);
    ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = Lk ? '#DDD2E6' : ch.body2; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = Lk ? '#9F91B0' : ch.line; ctx.fillText(label, W / 2, py + 0.5);
    btn(W / 2 - pw / 2 - 12, py - ph / 2 - 10, pw + 24, ph + 20, function () {
      var lim = Math.min(CHARS.length, save.unlocked[0] + 1);
      setChar((B.idx + 1) % lim);
      SFX.play('click', 1.05);
    });
  }

  // =====================================================================
  //  模式二：无限泡泡纸（6 款可解锁主题泡泡纸 + 连锁爆破 + 猫爪/波波彩蛋）
  // =====================================================================
  var RAINBOW_ROWS = [
    ['#FFD0E1', '#F698B8'], ['#FFD9BF', '#F2A46B'], ['#FFEDA8', '#E8C252'],
    ['#C2F2E2', '#75D2B5'], ['#C8E8FF', '#7EB7EE'], ['#DFD2FF', '#A894F2']
  ];
  var SHEETS = [
    { name: '薄荷苏打', theme: 'mint', bg: '#E3FAF2', bub: '#C2F2E2', edge: '#75D2B5', flat: 'rgba(117,210,181,0.24)' },
    { name: '草莓奶冻', theme: 'berry', bg: '#FFEBF2', bub: '#FFD0E1', edge: '#F698B8', flat: 'rgba(246,152,184,0.24)' },
    { name: '猫爪肉垫', theme: 'paw', bg: '#FFF0F6', bub: '#FFE2EE', edge: '#F29BB8', flat: 'rgba(242,155,184,0.25)' },
    { name: '宇宙星空', theme: 'space', bg: '#EEE7FF', bub: '#D8C8FF', edge: '#9A82EB', flat: 'rgba(154,130,235,0.26)' },
    { name: '蜜桃啵啵茶', theme: 'boba', bg: '#FFF2E5', bub: '#FFDCB8', edge: '#EB9F65', flat: 'rgba(235,159,101,0.25)' },
    { name: '彩虹暴击纸', theme: 'rainbow', bg: '#F2FAFF', bub: '#C8E8FF', edge: '#7EB7EE', flat: 'rgba(126,183,238,0.24)' }
  ];
  var wrap = { list: [], si: save.sel[1] || 0, left: 0, r: 22, anim: 0, next: 0, needBuild: true, area: null, lastVib: 0 };
  function selectSheet(idx) {
    wrap.si = (idx + SHEETS.length) % SHEETS.length;
    if (wrap.si < save.unlocked[1]) { save.sel[1] = wrap.si; persist(); }
    buildWrap();
  }
  function buildWrap() {
    wrap.needBuild = false;
    var p = L.play, m = 12, sh = SHEETS[wrap.si % SHEETS.length];
    var a = { x: p.x + m, y: p.y + 4, w: p.w - m * 2, h: p.h - 52 };
    wrap.area = a;
    var cols = W > 440 ? 7 : 6, cw = (a.w - 14) / cols, rh = cw * 0.87;
    var rows = Math.max(3, Math.floor((a.h - 14 - cw) / rh) + 1);
    var totalH = (rows - 1) * rh + cw, oy = a.y + (a.h - totalH) / 2 + cw / 2;
    wrap.list = []; wrap.r = cw * 0.43;
    for (var row = 0; row < rows; row++) {
      var odd = row % 2 === 1, n = odd ? cols - 1 : cols;
      for (var col = 0; col < n; col++) {
        var rn = Math.random(), type = 'n';
        if (sh.theme === 'rainbow') type = rn < 0.14 ? 'gold' : rn < 0.24 ? 'heart' : 'n';
        else if (sh.theme === 'berry') type = rn < 0.06 ? 'gold' : rn < 0.22 ? 'heart' : rn < 0.28 ? 'face' : 'n';
        else if (sh.theme === 'boba') type = rn < 0.07 ? 'gold' : rn < 0.34 ? 'boba' : rn < 0.4 ? 'heart' : 'n';
        else type = rn < 0.07 ? 'gold' : rn < 0.14 ? 'heart' : rn < 0.2 ? 'face' : 'n';
        wrap.list.push({ x: a.x + 7 + cw * (col + 0.5) + (odd ? cw * 0.5 : 0), y: oy + row * rh, row: row, type: type, popped: false, pt: 0, ph: rand(0, TAU) });
      }
    }
    wrap.left = wrap.list.length; wrap.anim = 1;
  }
  function wrapHitAt(x, y) {
    if (wrap.anim > 0.35) return;
    if (wrap.si >= save.unlocked[1]) {
      SFX.play('deny'); vib('light');
      showToast('填满左上爱心解锁「' + SHEETS[wrap.si].name + '」~', '#4FB89A'); return;
    }
    var r2 = wrap.r * wrap.r * 1.08;
    for (var i = 0; i < wrap.list.length; i++) {
      var b = wrap.list[i];
      if (!b.popped && (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y) < r2) popBubble(b, false);
    }
  }
  function wrapStart(id, x, y) { if (wrap.needBuild) buildWrap(); wrapHitAt(x, y); }
  function wrapMove(id, x0, y0, x1, y1) {
    if (wrap.si >= save.unlocked[1]) return;
    var d = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(d / (wrap.r * 0.5)));
    for (var i = 1; i <= n; i++) wrapHitAt(lerp(x0, x1, i / n), lerp(y0, y1, i / n));
  }
  function popBubble(b, isChain) {
    if (b.popped) return;
    b.popped = true; b.pt = 0; wrap.left--;
    var sh = SHEETS[wrap.si % SHEETS.length];
    var bp = [0.88, 0.96, 1.05, 1.16, 1.28, 1.42][combo % 6] * rand(0.95, 1.05);
    if (sh.theme === 'boba' && b.type === 'boba') SFX.play('kissPop', bp * 0.95, 0.95);
    else SFX.play('pop', bp, isChain ? 0.72 : 1);
    if (sh.theme === 'paw' && !isChain && Math.random() < 0.22) SFX.play('meow', rand(0.95, 1.2), 0.55);
    if (sh.theme === 'space' && !isChain && Math.random() < 0.35) SFX.play('bell', bp * 1.1, 0.55);
    if (time - wrap.lastVib > 0.05) { vib('light'); wrap.lastVib = time; }
    addPart({ type: 'ring', x: b.x, y: b.y, life: 0.34, size: wrap.r, color: sh.edge, drag: 1 });
    var pTypes = sh.theme === 'paw' ? ['paw', 'heart'] : sh.theme === 'space' ? ['star', 'sparkle'] :
                 sh.theme === 'boba' ? ['boba', 'dot'] : ['dot', 'sparkle'];
    burst(b.x, b.y, isChain ? 3 : 5, 130, pTypes, [sh.edge, '#fff', '#FFB3CC']);
    hit();
    if (b.type === 'gold') {
      SFX.play('chime', 1.15, 0.75);
      floatText(b.x, b.y - 12, sh.theme === 'rainbow' ? '⚡ 连锁暴击!' : '⭐ 连锁 +5', '#F2A900', 22);
      burst(b.x, b.y, 10, 230, ['star', 'sparkle'], ['#FFD84D', '#FFB703', '#fff']);
      addMeter(6.5);
      // 连锁炸爆周围泡泡！
      if (!isChain) {
        var lim = sh.theme === 'rainbow' ? 6 : 3, hitN = 0, cr2 = (wrap.r * 2.55) * (wrap.r * 2.55);
        for (var j = 0; j < wrap.list.length && hitN < lim; j++) {
          var nb = wrap.list[j];
          if (!nb.popped && (nb.x - b.x) * (nb.x - b.x) + (nb.y - b.y) * (nb.y - b.y) < cr2) { hitN++; popBubble(nb, true); }
        }
      }
    } else if (b.type === 'heart') {
      SFX.play('kissPop', rand(0.95, 1.12), 0.9);
      burst(b.x, b.y, 8, 190, ['heart'], ['#FF6F9C', '#FF9EBB', '#FFC2D6']);
      floatText(b.x, b.y - 12, pick(['爱你~', '啵啵', '贴贴']), '#FF6FA0', 20);
      addMeter(3.4);
    } else if (b.type === 'boba') {
      floatText(b.x, b.y - 12, pick(['Q弹啵!', '珍珠+1', '好甜~']), '#8B5A3C', 19);
      addMeter(2.6);
    } else if (b.type === 'face') {
      SFX.play('kissPop', 1.25, 0.55);
      floatText(b.x, b.y - 12, pick(KAOMOJI), '#7A5C9E', 18);
      addMeter(2.8);
    } else {
      addMeter(1.65);
    }
    if (wrap.left === 0) {
      wrap.next = 1.2; SFX.play('chime');
      floatText(W / 2, L.play.y + L.play.h * 0.45, '整张秒清！太爽啦', '#FF5C93', 30);
      burst(W / 2, L.play.y + L.play.h * 0.45, 26, 320, ['confetti', 'heart', 'star']);
      addMeter(18);
    }
  }
  function updateWrap(dt) {
    if (wrap.needBuild) buildWrap();
    if (wrap.anim > 0) wrap.anim = Math.max(0, wrap.anim - dt * 2.5);
    for (var i = 0; i < wrap.list.length; i++) if (wrap.list[i].popped) wrap.list[i].pt += dt;
    if (wrap.next > 0) { wrap.next -= dt; if (wrap.next <= 0) { buildWrap(); SFX.play('wheee', 1, 0.6); } }
  }
  function drawBubble(c, b, sh, r, locked) {
    var gold = b.type === 'gold', heart = b.type === 'heart', boba = b.type === 'boba';
    var baseBub = sh.theme === 'rainbow' ? RAINBOW_ROWS[(b.row || 0) % RAINBOW_ROWS.length][0] : sh.bub;
    var baseEdge = sh.theme === 'rainbow' ? RAINBOW_ROWS[(b.row || 0) % RAINBOW_ROWS.length][1] : sh.edge;
    if (locked) { baseBub = '#EAE3EE'; baseEdge = '#C6B9D1'; }
    c.fillStyle = 'rgba(100,50,90,0.08)'; c.beginPath(); c.arc(b.x + 1.5, b.y + 3.2, r, 0, TAU); c.fill();
    var g = c.createRadialGradient(b.x - r * 0.35, b.y - r * 0.4, r * 0.08, b.x, b.y, r);
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(0.48, locked ? baseBub : gold ? '#FFE885' : heart ? '#FFD0E0' : boba ? '#F2D7BD' : baseBub);
    g.addColorStop(1, locked ? baseEdge : gold ? '#F5B82E' : heart ? '#FF98B9' : boba ? '#D6A47C' : baseEdge);
    c.fillStyle = g; c.beginPath(); c.arc(b.x, b.y, r, 0, TAU); c.fill();
    c.lineWidth = 1.6; c.strokeStyle = 'rgba(255,255,255,0.92)'; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.92)'; c.beginPath(); ell(c, b.x - r * 0.35, b.y - r * 0.4, r * 0.23, r * 0.12, -0.6); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.55)'; c.beginPath(); ell(c, b.x + r * 0.3, b.y + r * 0.38, r * 0.1, r * 0.06, -0.5); c.fill();
    if (locked) return;
    c.save(); c.translate(b.x, b.y + r * 0.06);
    if (gold) { c.beginPath(); starPath(c, r * 0.42, r * 0.19); c.fillStyle = '#FFF6C7'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#E39B00'; c.stroke(); }
    else if (heart) { c.beginPath(); heartPath(c, r * 0.32); c.fillStyle = '#FF5C8E'; c.fill(); }
    else if (boba) {
      c.beginPath(); c.arc(0, 0, r * 0.4, 0, TAU); c.fillStyle = '#5D3C30'; c.fill();
      c.beginPath(); ell(c, -r * 0.14, -r * 0.14, r * 0.13, r * 0.08, -0.5); c.fillStyle = 'rgba(255,255,255,0.75)'; c.fill();
    } else if (sh.theme === 'paw') {
      pawDraw(c, r * 0.62, '#FF80AB');
    } else if (sh.theme === 'space') {
      c.beginPath(); sparklePath(c, r * 0.36); c.fillStyle = '#FFF6B8'; c.fill();
    } else if (b.type === 'face') {
      c.fillStyle = '#6B5A7A'; c.globalAlpha = 0.78;
      c.beginPath(); c.arc(-r * 0.22, -r * 0.05, r * 0.072, 0, TAU); c.arc(r * 0.22, -r * 0.05, r * 0.072, 0, TAU); c.fill();
      c.beginPath(); c.arc(0, r * 0.06, r * 0.12, 0.15 * Math.PI, 0.85 * Math.PI); c.lineWidth = 1.6; c.strokeStyle = '#6B5A7A'; c.stroke();
    }
    c.restore();
  }
  function renderWrap() {
    if (!wrap.area) return;
    var a = wrap.area, sh = SHEETS[wrap.si % SHEETS.length], Lk = wrap.si >= save.unlocked[1];
    var off = wrap.anim > 0 ? (1 - easeOut(1 - wrap.anim)) * L.play.h : 0;
    if (wrap.next > 0 && wrap.next < 0.45) off = -(1 - wrap.next / 0.45) * L.play.h * 0.15;
    ctx.save(); ctx.translate(0, off);
    rr(ctx, a.x, a.y, a.w, a.h, 28); ctx.fillStyle = Lk ? '#F2ECF5' : sh.bg; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.88)'; ctx.stroke();
    for (var i = 0; i < wrap.list.length; i++) {
      var b = wrap.list[i];
      if (!b.popped) { drawBubble(ctx, b, sh, wrap.r * (1 + 0.024 * Math.sin(time * 2 + b.ph)), Lk); continue; }
      var t = b.pt;
      if (t < 0.1) { ctx.save(); ctx.globalAlpha = 1 - t / 0.1; drawBubble(ctx, b, sh, wrap.r * (1 + 0.26 * t / 0.1), Lk); ctx.restore(); }
      ctx.save(); ctx.globalAlpha = Math.min(1, t / 0.1);
      ctx.fillStyle = sh.flat; ctx.beginPath(); ctx.arc(b.x, b.y, wrap.r * 0.8, 0, TAU); ctx.fill();
      var ca = Math.cos(b.ph), sa = Math.sin(b.ph), r = wrap.r;
      ctx.beginPath();
      for (var k = 0; k <= 6; k++) {
        var u = -0.55 + k * (1.1 / 6), v = (k % 2 ? 0.13 : -0.13);
        var px = b.x + ca * u * r - sa * v * r, py = b.y + sa * u * r + ca * v * r;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.restore();
    }
    if (Lk) {
      rr(ctx, W / 2 - 96, a.y + a.h / 2 - 22, 192, 44, 22); ctx.fillStyle = 'rgba(255,255,255,0.94)'; ctx.fill();
      ctx.font = font(14, '900'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#9A7FB0';
      ctx.fillText('🔒 填满左上爱心解锁', W / 2, a.y + a.h / 2);
    }
    ctx.restore();
    // 底部极简主题切换胶囊（同捏捏模式一致！）
    var py = L.tabY - 24;
    var label = (Lk ? '🔒 ' + sh.name : sh.name) + '  ↻';
    ctx.font = font(13.5, '900');
    var pw = ctx.measureText(label).width + 32, ph = 32;
    rr(ctx, W / 2 - pw / 2, py - ph / 2, pw, ph, 16);
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = Lk ? '#DDD2E6' : sh.edge; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = Lk ? '#9F91B0' : sh.edge; ctx.fillText(label, W / 2, py + 0.5);
    btn(W / 2 - pw / 2 - 12, py - ph / 2 - 8, pw + 24, ph + 16, function () {
      var lim = Math.min(SHEETS.length, save.unlocked[1] + 1);
      selectSheet((wrap.si + 1) % lim);
      SFX.play('click', 1.05);
    });
  }

  // =====================================================================
  //  模式三：拉丝史莱姆（6 款可解锁配料果冻泥 + 可戳爆史莱姆大水泡！）
  // =====================================================================
  var SLIMES = [
    { name: '草莓牛奶泥', a: [255, 118, 168], b: [255, 210, 228], dot: '#FF8FB5', mixin: 'berry' },
    { name: '薄荷苏打泥', a: [58, 202, 166], b: [195, 248, 232], dot: '#5FD6B6', mixin: 'soda' },
    { name: '香芋星河泥', a: [148, 114, 242], b: [228, 216, 255], dot: '#AA90F4', mixin: 'star' },
    { name: '海洋珍珠水', a: [76, 158, 245], b: [206, 234, 255], dot: '#6EB2F7', mixin: 'pearl' },
    { name: '芒果布丁泥', a: [246, 180, 48], b: [255, 242, 182], dot: '#F8C652', mixin: 'citrus' },
    { name: '独角兽彩泥', a: [255, 130, 200], b: [255, 220, 245], dot: '#FF9CE3', mixin: 'rainbow', rainbow: true }
  ];
  var S = { ps: [], bonds: [], adj: null, bc: null, grabs: {}, pops: [], bubAcc: 0, ng: 0, r0: 18, needBuild: true,
    ci: save.sel[2] || 0, off: null, octx: null, img: null, field: null, gw: 0, gh: 0, cell: 3, sqT: 0, popT: 0,
    moveAcc: 0, exprT: 0, blinkT: 2, blink: 0, fx: 0, fy: 0, box: null, stretch: 0 };
  function selectSlime(k) {
    S.ci = (k + SLIMES.length) % SLIMES.length;
    if (S.ci < save.unlocked[2]) { save.sel[2] = S.ci; persist(); }
    SFX.play('pop', 1.1);
    burst(S.fx || W / 2, S.fy || H * 0.7, 10, 200, ['sparkle', 'heart'], [SLIMES[S.ci].dot, '#fff']);
  }
  function buildSlime() {
    S.needBuild = false;
    var p = L.play;
    S.box = { x: p.x + 12, y: p.y + 46, w: p.w - 24, h: p.h - 56 };
    S.r0 = clamp(Math.min(p.w, p.h) * 0.058, 15, 26);
    var n = 92, r0 = S.r0, cx = W / 2, rad = Math.sqrt(n) * r0 * 0.56, cy = S.box.y + S.box.h - rad - 4;
    S.ps = []; S.bonds = []; S.grabs = {}; S.pops = []; S.ng = 0; S.bubAcc = 0;
    for (var j = -14; j <= 14; j++) for (var i = -14; i <= 14; i++) {
      var x = (i + (j & 1) * 0.5) * r0, y = j * r0 * 0.866;
      if (x * x + y * y <= rad * rad && S.ps.length < n)
        S.ps.push({ x: cx + x, y: cy + y, vx: 0, vy: 0, g: null, ox: 0, oy: 0, gl: Math.random() < 0.36, mix: Math.random() < 0.16, gp: rand(0, TAU) });
    }
    var m = S.ps.length;
    S.adj = new Uint8Array(m * m); S.bc = new Uint8Array(m);
    S.fx = cx; S.fy = cy;
    S.gw = Math.ceil(p.w / S.cell); S.gh = Math.ceil(p.h / S.cell);
    try {
      S.off = P.createCanvas(S.gw, S.gh); S.octx = S.off.getContext('2d');
      S.img = S.octx.createImageData(S.gw, S.gh); S.field = new Float32Array(S.gw * S.gh);
    } catch (e) { S.off = null; }
  }
  function spawnSlimeBubble() {
    if (S.pops.length >= 2 || S.ps.length === 0) return;
    // 挑一颗靠近上表面的粒子长出大水泡
    var best = 0, bestY = 1e9;
    for (var k = 0; k < 12; k++) {
      var idx = (Math.random() * S.ps.length) | 0;
      if (S.ps[idx].y < bestY) { bestY = S.ps[idx].y; best = idx; }
    }
    S.pops.push({ pi: best, r: 6, maxR: rand(20, 29), ph: rand(0, TAU) });
    SFX.play('kissPop', rand(0.75, 0.95), 0.38);
  }
  function slimeStart(id, x, y) {
    if (S.needBuild) buildSlime();
    // 优先检测是否戳中了「史莱姆大水泡」！
    for (var b = S.pops.length - 1; b >= 0; b--) {
      var sb = S.pops[b], ap = S.ps[sb.pi];
      if (ap && Math.hypot(ap.x - x, (ap.y - sb.r * 0.6) - y) < sb.r * 1.45) {
        S.pops.splice(b, 1);
        SFX.play('pop', rand(0.9, 1.15), 1); SFX.play('slimePop', rand(0.95, 1.2), 0.9);
        vib('medium'); hit(); addMeter(11);
        addPart({ type: 'ring', x: ap.x, y: ap.y - sb.r * 0.6, life: 0.4, size: sb.r * 1.3, color: '#fff', drag: 1 });
        burst(ap.x, ap.y - sb.r * 0.6, 12, 240, ['sparkle', 'heart', 'dot'], [SLIMES[S.ci].dot, '#fff', '#FFD84D']);
        floatText(ap.x, ap.y - sb.r - 18, pick(['啵啪!!', '大泡泡爆啦!', '超脆!']), SLIMES[S.ci].dot, 25);
        S.exprT = 1.2;
        return;
      }
    }
    var near = null, nd = 1e9, i, a, d;
    for (i = 0; i < S.ps.length; i++) { a = S.ps[i]; d = Math.hypot(a.x - x, a.y - y); if (d < nd) { nd = d; near = a; } }
    if (!near || nd > S.r0 * 2.6) { burst(x, y, 4, 90, ['sparkle']); return; }
    var gr = { x: x, y: y, lx: x, ly: y, dist: 0 }, got = 0, R = S.r0 * 1.65;
    S.grabs[id] = gr; S.ng++;
    for (i = 0; i < S.ps.length; i++) {
      a = S.ps[i]; d = Math.hypot(a.x - x, a.y - y);
      if (d < R && a.g === null) { a.g = id; a.ox = (a.x - x) * 0.65; a.oy = (a.y - y) * 0.65; got++; }
    }
    if (!got && near.g === null) { near.g = id; near.ox = 0; near.oy = 0; }
    SFX.play('squelch', 1, 0.9); SFX.play('slimePop', rand(0.9, 1.15), 0.78);
    vib('light'); S.exprT = 0;
  }
  function slimeMove(id, x, y) {
    var gr = S.grabs[id]; if (!gr) return;
    var d = Math.hypot(x - gr.lx, y - gr.ly);
    gr.x = x; gr.y = y; gr.lx = x; gr.ly = y; gr.dist += d; S.moveAcc += d; S.bubAcc += d;
    addMeter(d * 0.015);
    if (S.bubAcc > 160) { S.bubAcc = 0; spawnSlimeBubble(); }
  }
  function slimeEnd(id) {
    var gr = S.grabs[id]; if (!gr) return;
    delete S.grabs[id]; S.ng--;
    for (var i = 0; i < S.ps.length; i++) if (S.ps[i].g === id) S.ps[i].g = null;
    SFX.play('plop', rand(0.9, 1.15), 0.8);
    if (gr.dist > 36) {
      hit(); vib('light');
      if (S.pops.length < 1 && Math.random() < 0.65) spawnSlimeBubble();
      floatText(gr.x, gr.y - 30, pick(['QQ弹~', '咕叽咕叽', '好黏!', 'duang~', '拉丝啦!', '软糯糯']), SLIMES[S.ci].dot, 24);
      burst(gr.x, gr.y, 6, 180, ['heart', 'sparkle', 'dot'], [SLIMES[S.ci].dot, '#fff', '#FFD84D']);
    }
    S.exprT = 1;
  }
  function updateSlime(dt) {
    if (S.needBuild) buildSlime();
    var ps = S.ps, n = ps.length, r0 = S.r0, rc = r0 * 1.65, rc2 = rc * rc, box = S.box;
    var adj = S.adj, bc = S.bc, bonds = S.bonds, i, j, a, b, dx, dy, d2, d, nx, ny, f, fx, fy;
    var formR2 = (r0 * 1.28) * (r0 * 1.28);
    for (i = 0; i < n; i++) {
      if (bc[i] >= 5) continue;
      a = ps[i];
      for (j = i + 1; j < n; j++) {
        if (bc[j] >= 5 || adj[i * n + j]) continue;
        b = ps[j]; dx = b.x - a.x; dy = b.y - a.y;
        if (dx * dx + dy * dy < formR2) {
          adj[i * n + j] = 1; bc[i]++; bc[j]++;
          bonds.push({ i: i, j: j, L: r0 * 1.05 });
          if (bc[i] >= 5) break;
        }
      }
    }
    var steps = Math.max(2, Math.ceil(dt / 0.004)), h = dt / steps, snapD = r0 * 3.8, snapped = false;
    var isWater = SLIMES[S.ci].mixin === 'pearl';
    var bondK = isWater ? 410 : 560;
    for (var s = 0; s < steps; s++) {
      for (i = 0; i < n; i++) {
        a = ps[i];
        for (j = i + 1; j < n; j++) {
          b = ps[j]; dx = b.x - a.x; dy = b.y - a.y; d2 = dx * dx + dy * dy;
          if (d2 > rc2 || d2 < 1e-6) continue;
          d = Math.sqrt(d2); nx = dx / d; ny = dy / d;
          f = d < r0 ? (d - r0) * 3000 : (d - r0) * 240 * (1 - (d - r0) / (rc - r0));
          f += ((b.vx - a.vx) * nx + (b.vy - a.vy) * ny) * 12;
          fx = nx * f * h; fy = ny * f * h;
          a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
        }
      }
      for (i = bonds.length - 1; i >= 0; i--) {
        var bn = bonds[i]; a = ps[bn.i]; b = ps[bn.j];
        dx = b.x - a.x; dy = b.y - a.y; d = Math.hypot(dx, dy);
        if (d > snapD) {
          adj[bn.i * n + bn.j] = 0; bc[bn.i]--; bc[bn.j]--;
          bonds[i] = bonds[bonds.length - 1]; bonds.pop();
          snapped = true; continue;
        }
        if (d > bn.L && d > 1e-4) {
          nx = dx / d; ny = dy / d;
          f = (d - bn.L) * bondK + ((b.vx - a.vx) * nx + (b.vy - a.vy) * ny) * 10;
          fx = nx * f * h; fy = ny * f * h;
          a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
          bn.L = Math.min(r0 * 2.0, bn.L + (d - bn.L) * 0.45 * h);
        }
      }
      var rr2 = r0 * 0.5, floorY = box.y + box.h - rr2;
      for (i = 0; i < n; i++) {
        a = ps[i];
        var gr = a.g !== null ? S.grabs[a.g] : null;
        if (gr) {
          a.vx += ((gr.x + a.ox - a.x) * 200 - a.vx * 13) * h;
          a.vy += ((gr.y + a.oy - a.y) * 200 - a.vy * 13) * h;
        } else {
          a.g = null; a.vy += 1150 * h;
          if (a.y > floorY - 4) { a.vy += 280 * h; a.vx *= 1 - 6 * h; }
        }
        a.vx *= 1 - 0.5 * h; a.vy *= 1 - 0.5 * h;
        a.x += a.vx * h; a.y += a.vy * h;
        if (a.x < box.x + rr2) { a.x = box.x + rr2; a.vx *= -0.25; }
        if (a.x > box.x + box.w - rr2) { a.x = box.x + box.w - rr2; a.vx *= -0.25; }
        if (a.y < box.y + rr2) { a.y = box.y + rr2; a.vy *= -0.25; }
        if (a.y > floorY) { a.y = floorY; a.vy *= -0.1; a.vx *= 0.92; }
      }
    }
    for (i = 0; i < S.pops.length; i++) S.pops[i].r = lerp(S.pops[i].r, S.pops[i].maxR, Math.min(1, dt * 4));
    var speed = S.moveAcc / dt; S.moveAcc = 0;
    if (snapped && time - S.popT > 0.09) { S.popT = time; SFX.play('slimePop', rand(0.9, 1.2), 0.72); }
    var popProb = SLIMES[S.ci].mixin === 'soda' ? 0.72 : 0.45;
    if (S.ng > 0 && speed > 110 && time - S.sqT > 0.095) {
      S.sqT = time; SFX.play('squelch', rand(0.9, 1.12), Math.min(1, speed / 1400));
      if (Math.random() < popProb && time - S.popT > 0.14) { S.popT = time; SFX.play('slimePop', rand(0.85, 1.25), 0.65); }
    }
    var sx = 0, sy = 0, c = 0;
    for (i = 0; i < n; i++) if (ps[i].g === null) { sx += ps[i].x; sy += ps[i].y; c++; }
    if (c < 5) { sx = 0; sy = 0; c = n; for (i = 0; i < n; i++) { sx += ps[i].x; sy += ps[i].y; } }
    S.fx = lerp(S.fx, sx / c, Math.min(1, dt * 12)); S.fy = lerp(S.fy, sy / c, Math.min(1, dt * 12));
    var st = 0; for (var id in S.grabs) { var g = S.grabs[id]; st = Math.max(st, Math.hypot(g.x - S.fx, g.y - S.fy)); }
    S.stretch = st;
    S.exprT -= dt; S.blinkT -= dt; if (S.blinkT < 0) { S.blink = 0.14; S.blinkT = rand(2, 5); } S.blink = Math.max(0, S.blink - dt);
  }
  function depositBlob(F, gw, gh, cell, px, py, cx, cy, Rk, Rk2, wt) {
    var lx = (cx - px) / cell, ly = (cy - py) / cell, rc = Rk / cell;
    var x0 = Math.max(0, Math.floor(lx - rc)), x1 = Math.min(gw - 1, Math.ceil(lx + rc));
    var y0 = Math.max(0, Math.floor(ly - rc)), y1 = Math.min(gh - 1, Math.ceil(ly + rc));
    for (var y = y0; y <= y1; y++) {
      var dy = (y + 0.5 - ly) * cell, dy2 = dy * dy; if (dy2 > Rk2) continue;
      var k = y * gw + x0;
      for (var x = x0; x <= x1; x++, k++) {
        var dx = (x + 0.5 - lx) * cell, d2 = dx * dx + dy2;
        if (d2 < Rk2) { var t = 1 - d2 / Rk2; F[k] += t * t * wt; }
      }
    }
  }
  function drawMixin(c, kind, x, y, r, ph) {
    c.save(); c.translate(x, y); c.rotate(Math.sin(time * 2 + ph) * 0.4);
    if (kind === 'berry') { c.beginPath(); heartPath(c, r * 0.42); c.fillStyle = 'rgba(255,80,125,0.75)'; c.fill(); }
    else if (kind === 'soda') { c.beginPath(); c.arc(0, 0, r * 0.34, 0, TAU); c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 1.6; c.stroke(); }
    else if (kind === 'star' || kind === 'rainbow') { c.beginPath(); starPath(c, r * 0.42, r * 0.19); c.fillStyle = kind === 'rainbow' ? PASTEL[(ph * 10 | 0) % PASTEL.length] : '#FFE875'; c.fill(); }
    else if (kind === 'pearl') { c.beginPath(); c.arc(0, 0, r * 0.34, 0, TAU); c.fillStyle = '#FFFDF8'; c.fill(); c.beginPath(); c.arc(-r * 0.1, -r * 0.1, r * 0.11, 0, TAU); c.fillStyle = '#fff'; c.fill(); }
    else if (kind === 'citrus') { c.beginPath(); c.arc(0, 0, r * 0.36, 0, Math.PI); c.closePath(); c.fillStyle = '#FF962E'; c.fill(); c.strokeStyle = '#FFF2C6'; c.lineWidth = 1.4; c.stroke(); }
    c.restore();
  }
  function renderSlime() {
    if (S.needBuild) buildSlime();
    var p = L.play, i, col = SLIMES[S.ci];
    // 顶部极简 6 颗马卡龙解锁豆 + 1 颗小复位豆
    var by = p.y + 18, gap = 36, bx0 = W / 2 - (SLIMES.length) * gap / 2;
    for (i = 0; i < SLIMES.length; i++) {
      var bx = bx0 + i * gap, sel = i === S.ci, lk = i >= save.unlocked[2];
      ctx.beginPath(); ctx.arc(bx, by, sel ? 14.5 : 11.5, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
      if (lk) {
        ctx.beginPath(); ctx.arc(bx, by, 9.5, 0, TAU); ctx.fillStyle = '#E4DBE9'; ctx.fill();
        ctx.font = font(10, '900'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#A695B5'; ctx.fillText('?', bx, by + 0.5);
      } else {
        ctx.beginPath(); ctx.arc(bx, by, sel ? 11 : 9, 0, TAU);
        if (SLIMES[i].rainbow) {
          var rg = ctx.createLinearGradient(bx - 10, by - 10, bx + 10, by + 10);
          rg.addColorStop(0, '#FF9CC2'); rg.addColorStop(0.5, '#FFE07D'); rg.addColorStop(1, '#8DD5FF');
          ctx.fillStyle = rg;
        } else { ctx.fillStyle = SLIMES[i].dot; }
        ctx.fill();
        ctx.beginPath(); ell(ctx, bx - 3, by - 3, 2.8, 1.8, -0.6); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill();
      }
      (function (k, x, isLk) {
        btn(x - 17, by - 17, 34, 34, function () {
          if (isLk) { SFX.play('deny'); showToast('填满左上爱心解锁「' + SLIMES[k].name + '」~', '#9B7BB8'); return; }
          selectSlime(k);
        });
      })(i, bx, lk);
    }
    var rx = bx0 + SLIMES.length * gap + 2;
    ctx.beginPath(); ctx.arc(rx, by, 13.5, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill(); ctx.lineWidth = 1.8; ctx.strokeStyle = '#FFC2D6'; ctx.stroke();
    ctx.beginPath(); ctx.arc(rx, by, 5.5, -0.3, Math.PI * 1.5); ctx.strokeStyle = '#FF7FAA'; ctx.lineWidth = 2.1; ctx.lineCap = 'round'; ctx.stroke();
    btn(rx - 17, by - 17, 34, 34, function () { S.needBuild = true; buildSlime(); SFX.play('boing', 1, 0.6); });

    // 影子
    var minx = 1e9, maxx = -1e9;
    for (i = 0; i < S.ps.length; i++) { minx = Math.min(minx, S.ps[i].x); maxx = Math.max(maxx, S.ps[i].x); }
    ctx.save(); ctx.globalAlpha = 0.12; ctx.fillStyle = '#8A4A6E'; ctx.beginPath();
    ell(ctx, (minx + maxx) / 2, S.box.y + S.box.h + 2, (maxx - minx) / 2 + S.r0, S.r0 * 0.48, 0); ctx.fill(); ctx.restore();
    if (!S.off) {
      ctx.save();
      ctx.fillStyle = col.dot;
      for (i = 0; i < S.ps.length; i++) { ctx.beginPath(); ctx.arc(S.ps[i].x, S.ps[i].y, S.r0 * 1.1, 0, TAU); ctx.fill(); }
      ctx.restore();
    } else {
      var cell = S.cell, gw = S.gw, gh = S.gh, F = S.field, Rk = S.r0 * 1.6, Rk2 = Rk * Rk;
      for (i = 0; i < F.length; i++) F[i] = 0;
      for (i = 0; i < S.ps.length; i++) depositBlob(F, gw, gh, cell, p.x, p.y, S.ps[i].x, S.ps[i].y, Rk, Rk2, 1);
      var Rb = S.r0 * 1.25, Rb2 = Rb * Rb;
      for (i = 0; i < S.bonds.length; i++) {
        var bn = S.bonds[i], pa = S.ps[bn.i], pb = S.ps[bn.j], dd = Math.hypot(pb.x - pa.x, pb.y - pa.y);
        if (dd > S.r0 * 2.15) {
          depositBlob(F, gw, gh, cell, p.x, p.y, lerp(pa.x, pb.x, 0.33), lerp(pa.y, pb.y, 0.33), Rb, Rb2, 0.72);
          depositBlob(F, gw, gh, cell, p.x, p.y, lerp(pa.x, pb.x, 0.67), lerp(pa.y, pb.y, 0.67), Rb, Rb2, 0.72);
        } else if (dd > S.r0 * 1.3) {
          depositBlob(F, gw, gh, cell, p.x, p.y, (pa.x + pb.x) * 0.5, (pa.y + pb.y) * 0.5, Rb, Rb2, 0.76);
        }
      }
      var A = col.a, Bc = col.b, D = S.img.data, T = 0.42, tot = gw * gh, isRb = !!col.rainbow;
      for (var k = 0, pi = 0; k < tot; k++, pi += 4) {
        var f = F[k];
        if (f < T - 0.06) { D[pi + 3] = 0; continue; }
        var al = clamp((f - (T - 0.06)) / 0.12, 0, 1), sh = clamp((f - T) / 1.8, 0, 1);
        var up = k >= gw + 1 ? F[k - gw - 1] : 0, edge = clamp(1 - (f - T) / 0.9, 0, 1);
        var hl = clamp((f - up) * 1.6, 0, 0.75) * edge, dk = clamp((up - f) * 0.9, 0, 0.22) * edge;
        if (isRb) {
          var gx = k % gw, gy = (k / gw) | 0, hue = (gx * 0.032 + gy * 0.025 + time * 0.8);
          var r0c = 200 + 55 * Math.sin(hue), g0c = 195 + 55 * Math.sin(hue + 2.1), b0c = 210 + 45 * Math.sin(hue + 4.2);
          D[pi] = (r0c + (255 - r0c) * hl) * (1 - dk);
          D[pi + 1] = (g0c + (255 - g0c) * hl) * (1 - dk);
          D[pi + 2] = (b0c + (255 - b0c) * hl) * (1 - dk);
        } else {
          for (var cc = 0; cc < 3; cc++) {
            var v = Bc[cc] + (A[cc] - Bc[cc]) * (0.28 + 0.52 * sh);
            v += (255 - v) * hl; v *= 1 - dk; D[pi + cc] = v;
          }
        }
        D[pi + 3] = al * 245;
      }
      S.octx.putImageData(S.img, 0, 0);
      ctx.save(); ctx.imageSmoothingEnabled = true; ctx.drawImage(S.off, p.x, p.y, gw * cell, gh * cell); ctx.restore();
    }
    // 悬浮专属小配料 + 闪粉
    for (i = 0; i < S.ps.length; i++) {
      var q = S.ps[i];
      if (q.mix) drawMixin(ctx, col.mixin, q.x, q.y, S.r0, q.gp);
      if (q.gl) {
        var tw = 0.5 + 0.5 * Math.sin(time * 4 + q.gp); if (tw < 0.25) continue;
        ctx.save(); ctx.globalAlpha = 0.9 * tw; ctx.fillStyle = '#fff';
        ctx.translate(q.x + Math.cos(q.gp) * S.r0 * 0.3, q.y + Math.sin(q.gp) * S.r0 * 0.3);
        ctx.beginPath(); sparklePath(ctx, S.r0 * 0.2 * tw); ctx.fill(); ctx.restore();
      }
    }
    // 史莱姆的小脸
    var expr = S.ng > 0 ? (S.stretch > S.r0 * 4.5 ? 'pull' : 'press') : S.exprT > 0 ? 'happy' : S.blink > 0 ? 'blink' : 'idle';
    var lk = 0, lky = 0;
    for (var id in S.grabs) { lk = clamp((S.grabs[id].x - S.fx) / 100, -1, 1); lky = clamp((S.grabs[id].y - S.fy) / 100, -1, 1); }
    drawFace(ctx, { cx: S.fx, cy: S.fy - S.r0 * 0.15, R: S.r0 * 2.55, sx: 1, sy: 1, expr: expr, lookX: lk, lookY: lky, press: S.ng > 0 ? 1 : 0 },
      { cheek: '#FF6F9C', line: '#fff' }, 'none', false);
    // 可戳爆的「史莱姆大水泡」（晶莹剔透，点击直接爆开！）
    for (i = 0; i < S.pops.length; i++) {
      var sb = S.pops[i], ap = S.ps[sb.pi]; if (!ap) continue;
      var sx2 = ap.x, sy2 = ap.y - sb.r * 0.6, sr = sb.r * (1 + 0.06 * Math.sin(time * 5 + sb.ph));
      ctx.save();
      var sg = ctx.createRadialGradient(sx2 - sr * 0.3, sy2 - sr * 0.35, 2, sx2, sy2, sr);
      sg.addColorStop(0, 'rgba(255,255,255,0.92)'); sg.addColorStop(0.55, 'rgba(255,255,255,0.35)'); sg.addColorStop(1, 'rgba(255,255,255,0.75)');
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx2, sy2, sr, 0, TAU); ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ell(ctx, sx2 - sr * 0.35, sy2 - sr * 0.35, sr * 0.28, sr * 0.14, -0.6); ctx.fill();
      ctx.restore();
    }
  }

  // =====================================================================
  //  模式四：好运敲敲乐（6 款可解锁萌宠 + 各自独特搞怪互动机关！）
  // =====================================================================
  var MUYU_SKINS = [
    { name: '卡皮巴拉', sfx: 'muyu', body: '#E5BD93', body2: '#C59262', line: '#8C6038', cheek: '#FF9A8B', cushion: '#FFD2DF', cushion2: '#F59BB8', words: ['烦恼 -1', '情绪稳定', '佛系 +1', '好运 +1'] },
    { name: '招财猫', sfx: 'meow', body: '#FFFDF8', body2: '#F4E4D8', line: '#C69783', cheek: '#FF9EB6', cushion: '#FFE4A3', cushion2: '#F0B648', words: ['暴富 +1', '发财 +1', '招财进宝', '进账 +99'] },
    { name: '布丁木鱼', sfx: 'bell', body: '#FFE9B8', body2: '#F3B76B', line: '#C27D35', cheek: '#FF9E8A', cushion: '#CFF4E6', cushion2: '#75C9AD', words: ['功德 +1', '水逆退散', '平安 +1', '心想事成'] },
    { name: '奶茶波波熊', sfx: 'kissPop', body: '#F9E1C4', body2: '#E3B686', line: '#A67248', cheek: '#FF9A9A', cushion: '#FFD9E8', cushion2: '#F29BB8', words: ['快乐 +1', '奶茶续命', '甜度满格', '喝不胖 +1'] },
    { name: '咸鱼翻身', sfx: 'muyu', body: '#D4EEFF', body2: '#89C4F4', line: '#4E86BA', cheek: '#FF9EB6', cushion: '#E5F8F2', cushion2: '#7ED4BC', words: ['躺平 +1', '拒绝内耗', '摸鱼成功', '准点下班'] },
    { name: '锦鲤财神', sfx: 'chime', body: '#FFD9C8', body2: '#FF8669', line: '#D4573D', cheek: '#FF7090', cushion: '#FFF1B8', cushion2: '#F2B830', words: ['欧皇降临', '锦鲤附体', '暴富 +99', '好运爆棚'] }
  ];
  var PENTA = [1, 1.122, 1.26, 1.498, 1.682, 2.0, 1.682, 1.498, 1.26, 1.122];
  var BLESS_COL = ['#FF6FA0', '#EB9A16', '#46B392', '#8F6EE0', '#FF7B54'];
  var M = { skin: save.sel[3] || 0, auto: false, autoT: 0, s: 0, sv: 0, tilt: 0, tiltV: 0,
    mallet: 0, orangeY: 0, orangeV: 0, flip: 0, taps: 0, bloom: 0, paw: 0, noteIdx: 0, happyT: 0, blinkT: 2.2, blink: 0 };

  function selectMuyu(idx) {
    M.skin = (idx + MUYU_SKINS.length) % MUYU_SKINS.length;
    M.sv = -7; M.taps = 0; M.flip = 0; M.bloom = 0;
    if (M.skin < save.unlocked[3]) { save.sel[3] = M.skin; persist(); }
    SFX.play(MUYU_SKINS[M.skin].sfx, 1, 0.85);
  }
  function knockMuyu(x, y, isAuto) {
    if (M.skin >= save.unlocked[3]) {
      SFX.play('deny'); vib('light');
      showToast('填满左上爱心解锁「' + MUYU_SKINS[M.skin].name + '」~', '#E58A28'); return;
    }
    var p = L.play, cx = W / 2, cy = p.y + p.h * 0.52, R = Math.min(p.w * 0.33, p.h * 0.23);
    var sk = MUYU_SKINS[M.skin];
    M.sv = 12; M.s = Math.min(0.62, M.s + 0.34);
    if (x) M.tiltV += clamp((cx - x) / R, -1, 1) * 4.5;
    M.mallet = 1.0; M.orangeV = Math.max(M.orangeV, 320 + rand(0, 80));
    M.paw = 1; M.happyT = 0.55; M.taps++;
    if (M.skin === 2) M.bloom = Math.min(1, M.bloom + 0.18);
    var flipped = false;
    if (M.skin === 4 && M.taps % 5 === 0) { M.flip = 1; flipped = true; SFX.play('boing', 1.25, 0.9); }
    var sfxId = sk.sfx;
    var pitch = sfxId === 'bell' ? PENTA[M.noteIdx++ % PENTA.length] * 0.92 :
                sfxId === 'chime' ? PENTA[M.noteIdx++ % PENTA.length] * 0.88 :
                sfxId === 'muyu' ? (M.skin === 4 ? 1.15 : 0.92) + (M.noteIdx++ % 5) * 0.05 : rand(0.92, 1.16);
    if (sfxId === 'chime') SFX.play('bell', pitch, isAuto ? 0.72 : 1);
    else SFX.play(sfxId, pitch, isAuto ? 0.72 : 1);
    if (!isAuto) vib(flipped ? 'medium' : 'light');
    save.luck = (save.luck || 0) + 1; dirty = true;
    hit();
    addMeter(isAuto ? 1.6 : 4.0);
    var bx = cx + rand(-R * 0.65, R * 0.65), by = cy - R * 1.1 + rand(-16, 12);
    var word = flipped ? '🐟 咸鱼翻身!!' : pick(sk.words);
    floatText(bx, by, word, flipped ? '#3D88D6' : pick(BLESS_COL), flipped ? 28 : (isAuto ? 21 : 25));
    addPart({ type: 'ring', x: cx, y: cy - R * 0.1, life: 0.45, size: R * 1.05, color: sk.cushion2, drag: 1 });
    var pTypes = M.skin === 1 ? ['coin', 'sparkle'] : M.skin === 3 ? ['boba', 'heart'] :
                 M.skin === 5 ? ['coin', 'star', 'sparkle'] : ['sparkle', 'heart', 'star'];
    burst(x || cx, y || (cy - R * 0.55), isAuto ? 4 : 8, 210, pTypes, ['#FFD84D', '#FF8FB1', '#7FD8BE', '#fff']);
  }
  function updateMuyu(dt) {
    var steps = Math.max(2, Math.ceil(dt / 0.005)), h = dt / steps;
    for (var i = 0; i < steps; i++) {
      M.sv += (-220 * M.s - 12 * M.sv) * h; M.s = clamp(M.s + M.sv * h, -0.45, 0.85);
      M.tiltV += (-180 * M.tilt - 10 * M.tiltV) * h; M.tilt = clamp(M.tilt + M.tiltV * h, -0.35, 0.35);
      if (M.orangeY > 0 || M.orangeV > 0) {
        M.orangeV -= 1500 * h; M.orangeY += M.orangeV * h;
        if (M.orangeY <= 0) { M.orangeY = 0; M.orangeV = M.orangeV < -120 ? -M.orangeV * 0.28 : 0; }
      }
    }
    M.mallet = Math.max(0, M.mallet - dt * 5.2);
    M.paw = Math.max(0, M.paw - dt * 3.5);
    M.flip = Math.max(0, M.flip - dt * 2.2);
    M.bloom = Math.max(0, M.bloom - dt * 0.22);
    M.happyT = Math.max(0, M.happyT - dt);
    M.blinkT -= dt; if (M.blinkT < 0) { M.blink = 0.14; M.blinkT = rand(2.2, 5); }
    M.blink = Math.max(0, M.blink - dt);
    if (M.auto && !modal && M.skin < save.unlocked[3]) {
      M.autoT += dt;
      if (M.autoT >= 0.44) { M.autoT -= 0.44; knockMuyu(0, 0, true); }
    }
  }
  function drawMuyuPet(c, skinIdx, R, state, locked) {
    var sk = locked ? LOCKED_COL : MUYU_SKINS[skinIdx], s;
    var happy = state.happy, blink = state.blink, oy = state.oy || 0, paw = state.paw || 0, bloom = state.bloom || 0;
    if (skinIdx === 0) { // 卡皮巴拉（连敲叠双橘子！）
      for (s = -1; s <= 1; s += 2) {
        c.beginPath(); ell(c, s * R * 0.72, -R * 1.32, R * 0.19, R * 0.22, s * 0.35);
        c.fillStyle = sk.body2; c.fill(); c.lineWidth = 3.5; c.strokeStyle = sk.line; c.stroke();
        if (!locked) { c.beginPath(); ell(c, s * R * 0.72, -R * 1.3, R * 0.09, R * 0.11, s * 0.35); c.fillStyle = '#F5C4B8'; c.fill(); }
      }
      var g0 = c.createRadialGradient(-R * 0.3, -R * 1.15, R * 0.1, 0, -R * 0.75, R * 1.35);
      g0.addColorStop(0, locked ? '#F4EFF7' : '#F7E2C8'); g0.addColorStop(0.4, sk.body); g0.addColorStop(1, sk.body2);
      c.beginPath(); ell(c, 0, -R * 0.78, R * 1.04, R * 0.86, 0);
      c.fillStyle = g0; c.fill(); c.lineWidth = 4; c.strokeStyle = sk.line; c.stroke();
      if (!locked) {
        c.beginPath(); ell(c, 0, -R * 0.58, R * 0.44, R * 0.3, 0); c.fillStyle = '#F8E3CA'; c.fill();
        c.fillStyle = 'rgba(255,255,255,0.48)'; c.beginPath(); ell(c, -R * 0.42, -R * 1.25, R * 0.22, R * 0.1, -0.5); c.fill();
        c.fillStyle = sk.cheek; c.globalAlpha = 0.58;
        c.beginPath(); ell(c, -R * 0.58, -R * 0.65, R * 0.15, R * 0.085, 0); ell(c, R * 0.58, -R * 0.65, R * 0.15, R * 0.085, 0); c.fill(); c.globalAlpha = 1;
        c.strokeStyle = '#5B3A24'; c.fillStyle = '#5B3A24'; c.lineWidth = 3.5; c.lineCap = 'round';
        for (s = -1; s <= 1; s += 2) {
          var ex = s * R * 0.42, ey = -R * 0.86;
          if (happy) { c.beginPath(); c.moveTo(ex + s * R * 0.11, ey - R * 0.07); c.lineTo(ex - s * R * 0.07, ey); c.lineTo(ex + s * R * 0.11, ey + R * 0.07); c.stroke(); }
          else { c.beginPath(); c.moveTo(ex - R * 0.12, ey); c.lineTo(ex + R * 0.12, ey); c.stroke(); if (!blink) { c.beginPath(); c.arc(ex, ey + R * 0.035, R * 0.04, 0, Math.PI); c.fill(); } }
        }
        c.beginPath(); ell(c, 0, -R * 0.66, R * 0.09, R * 0.06, 0); c.fill();
        c.beginPath(); c.moveTo(0, -R * 0.6); c.lineTo(0, -R * 0.5);
        c.moveTo(0, -R * 0.5); c.quadraticCurveTo(-R * 0.08, -R * 0.44, -R * 0.14, -R * 0.5);
        c.moveTo(0, -R * 0.5); c.quadraticCurveTo(R * 0.08, -R * 0.44, R * 0.14, -R * 0.5); c.stroke();
        // 头顶小橘子（连击 >= 8 时叠加第二颗迷你橘子！）
        var drawOr = function (yy, sc) {
          c.save(); c.translate(0, yy); c.scale(sc, sc);
          c.beginPath(); ell(c, 0, 0, R * 0.25, R * 0.21, 0);
          var og = c.createRadialGradient(-R * 0.07, -R * 0.07, 2, 0, 0, R * 0.26);
          og.addColorStop(0, '#FFD46E'); og.addColorStop(0.55, '#FF962E'); og.addColorStop(1, '#E66F17');
          c.fillStyle = og; c.fill(); c.lineWidth = 2.5; c.strokeStyle = '#C95A12'; c.stroke();
          c.beginPath(); ell(c, -R * 0.08, -R * 0.07, R * 0.06, R * 0.035, -0.5); c.fillStyle = 'rgba(255,255,255,0.8)'; c.fill();
          c.beginPath(); ell(c, R * 0.08, -R * 0.22, R * 0.11, R * 0.05, -0.45); c.fillStyle = '#6BCB77'; c.fill(); c.lineWidth = 1.8; c.strokeStyle = '#3F9A4E'; c.stroke();
          c.restore();
        };
        drawOr(-R * 1.72 - oy, 1);
        if (combo >= 8) drawOr(-R * 2.04 - oy * 1.35, 0.7);
      } else { drawFace(c, { cx: 0, cy: -R * 0.8, R: R * 0.9, sx: 1, sy: 1, expr: 'idle', lookX: 0, lookY: 0 }, sk, 'none', true); }
    } else if (skinIdx === 1) { // 招财猫
      for (s = -1; s <= 1; s += 2) {
        c.beginPath(); c.moveTo(s * R * 0.24, -R * 1.45); c.lineTo(s * R * 0.72, -R * 1.85); c.lineTo(s * R * 0.84, -R * 1.15); c.closePath();
        c.fillStyle = locked ? sk.body : (s > 0 ? '#FFB870' : sk.body); c.fill(); c.lineWidth = 3.5; c.strokeStyle = sk.line; c.lineJoin = 'round'; c.stroke();
        if (!locked) { c.beginPath(); c.moveTo(s * R * 0.38, -R * 1.4); c.lineTo(s * R * 0.66, -R * 1.66); c.lineTo(s * R * 0.72, -R * 1.24); c.closePath(); c.fillStyle = '#FFC2D6'; c.fill(); }
      }
      var g1 = c.createRadialGradient(-R * 0.3, -R * 1.2, R * 0.1, 0, -R * 0.8, R * 1.35);
      g1.addColorStop(0, '#FFFFFF'); g1.addColorStop(0.6, sk.body); g1.addColorStop(1, sk.body2);
      c.beginPath(); ell(c, 0, -R * 0.8, R * 1.0, R * 0.88, 0); c.fillStyle = g1; c.fill(); c.lineWidth = 4; c.strokeStyle = sk.line; c.stroke();
      if (!locked) {
        c.save(); c.beginPath(); ell(c, 0, -R * 0.8, R * 0.98, R * 0.86, 0); c.clip();
        c.beginPath(); ell(c, -R * 0.55, -R * 1.45, R * 0.42, R * 0.3, -0.3); c.fillStyle = '#FFB870'; c.fill();
        c.beginPath(); ell(c, R * 0.6, -R * 1.4, R * 0.32, R * 0.24, 0.3); c.fillStyle = '#7A5649'; c.fill(); c.restore();
        c.beginPath(); c.arc(0, -R * 0.75, R * 0.8, 0.28 * Math.PI, 0.72 * Math.PI); c.strokeStyle = '#FF5C7A'; c.lineWidth = R * 0.13; c.lineCap = 'round'; c.stroke();
        c.beginPath(); c.arc(Math.sin(paw * 10) * 3, -R * 0.05, R * 0.15, 0, TAU); c.fillStyle = '#FFD84D'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = '#D99418'; c.stroke();
        c.save(); c.translate(R * 0.96, -R * 0.52); c.rotate(0.28 - Math.sin(paw * Math.PI) * 0.55);
        c.beginPath(); ell(c, 0, -R * 0.28, R * 0.18, R * 0.28, 0); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 3.5; c.strokeStyle = sk.line; c.stroke();
        c.beginPath(); ell(c, 0, -R * 0.34, R * 0.09, R * 0.07, 0); c.fillStyle = '#FFB0C6'; c.fill(); c.restore();
      }
      drawFace(c, { cx: 0, cy: -R * 0.82, R: R * 0.92, sx: 1, sy: 1, expr: happy ? 'happy' : blink ? 'blink' : 'idle', lookX: 0, lookY: 0, press: happy ? 0.8 : 0 }, sk, 'cat', locked);
    } else if (skinIdx === 2) { // 布丁木鱼（连敲开花！）
      var g2 = c.createRadialGradient(-R * 0.32, -R * 1.25, R * 0.1, 0, -R * 0.78, R * 1.35);
      g2.addColorStop(0, '#FFFDF2'); g2.addColorStop(0.35, sk.body); g2.addColorStop(1, sk.body2);
      c.beginPath(); ell(c, 0, -R * 0.78, R * 1.06, R * 0.85, 0); c.fillStyle = g2; c.fill(); c.lineWidth = 4; c.strokeStyle = sk.line; c.stroke();
      c.strokeStyle = sk.line; c.lineWidth = 3.5; c.lineCap = 'round';
      for (s = -1; s <= 1; s += 2) {
        c.beginPath(); c.moveTo(s * R * 0.98, -R * 0.62); c.quadraticCurveTo(s * R * 0.76, -R * 0.66, s * R * 0.72, -R * 0.56); c.stroke();
        c.beginPath(); c.arc(s * R * 0.69, -R * 0.55, R * 0.06, 0, TAU); c.fillStyle = sk.line; c.fill();
      }
      if (!locked) {
        c.fillStyle = 'rgba(255,255,255,0.75)'; c.beginPath(); ell(c, -R * 0.42, -R * 1.22, R * 0.24, R * 0.1, -0.5); c.fill();
        c.save(); c.translate(0, -R * 1.62); c.rotate(Math.sin(time * 3 + paw * 5) * 0.16);
        c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -R * (0.2 + bloom * 0.14)); c.strokeStyle = '#5BB365'; c.lineWidth = 3.5; c.stroke();
        c.beginPath(); ell(c, -R * 0.12, -R * 0.2, R * 0.13, R * 0.07, -0.5); ell(c, R * 0.12, -R * 0.2, R * 0.13, R * 0.07, 0.5);
        c.fillStyle = '#7FD884'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#4B9B54'; c.stroke();
        if (bloom > 0.35) { // 盛开的小粉花 🌸
          var fs = (bloom - 0.35) / 0.65 * R * 0.14;
          c.translate(0, -R * (0.24 + bloom * 0.14));
          for (var p = 0; p < 5; p++) { c.beginPath(); c.arc(Math.cos(p * TAU / 5) * fs, Math.sin(p * TAU / 5) * fs, fs * 0.72, 0, TAU); c.fillStyle = '#FFB3CC'; c.fill(); }
          c.beginPath(); c.arc(0, 0, fs * 0.55, 0, TAU); c.fillStyle = '#FFE066'; c.fill();
        }
        c.restore();
      }
      drawFace(c, { cx: 0, cy: -R * 0.8, R: R * 0.92, sx: 1, sy: 1, expr: happy ? 'press' : blink ? 'blink' : 'idle', lookX: 0, lookY: 0, press: happy ? 0.9 : 0 }, sk, 'none', locked);
    } else if (skinIdx === 3) { // 奶茶波波熊（吸管弹跳 + 珍珠杯！）
      // 吸管（敲击上下跳！）
      if (!locked) {
        c.save(); c.translate(R * 0.38, -R * 1.4 - oy * 0.45); c.rotate(0.22);
        rr(c, -R * 0.1, -R * 0.58, R * 0.2, R * 0.72, R * 0.08); c.fillStyle = '#FF9EB8'; c.fill(); c.lineWidth = 3; c.strokeStyle = '#D96B8C'; c.stroke();
        c.restore();
      }
      // 小熊圆耳
      for (s = -1; s <= 1; s += 2) {
        c.beginPath(); c.arc(s * R * 0.56, -R * 1.48, R * 0.2, 0, TAU); c.fillStyle = sk.body2; c.fill(); c.lineWidth = 3.5; c.strokeStyle = sk.line; c.stroke();
        if (!locked) { c.beginPath(); c.arc(s * R * 0.56, -R * 1.48, R * 0.1, 0, TAU); c.fillStyle = '#FFF0DC'; c.fill(); }
      }
      // 小熊脑袋 + 奶茶杯身
      c.beginPath(); ell(c, 0, -R * 1.05, R * 0.72, R * 0.62, 0); c.fillStyle = sk.body; c.fill(); c.lineWidth = 3.8; c.strokeStyle = sk.line; c.stroke();
      // 透明奶茶杯
      c.beginPath(); c.moveTo(-R * 0.88, -R * 0.82); c.lineTo(-R * 0.66, -R * 0.02);
      c.quadraticCurveTo(0, R * 0.1, R * 0.66, -R * 0.02); c.lineTo(R * 0.88, -R * 0.82); c.closePath();
      var g3 = c.createLinearGradient(0, -R * 0.82, 0, 0);
      g3.addColorStop(0, locked ? '#F0EAF4' : '#FFF7EA'); g3.addColorStop(0.45, sk.body); g3.addColorStop(1, sk.body2);
      c.fillStyle = g3; c.fill(); c.lineWidth = 3.8; c.strokeStyle = sk.line; c.lineJoin = 'round'; c.stroke();
      if (!locked) {
        // 杯底黑糖珍珠
        [[-0.36, -0.16], [-0.12, -0.12], [0.14, -0.14], [0.36, -0.18], [0, -0.28]].forEach(function (q) {
          c.beginPath(); c.arc(q[0] * R, q[1] * R, R * 0.1, 0, TAU); c.fillStyle = '#5E3D31'; c.fill();
          c.beginPath(); c.arc(q[0] * R - R * 0.03, q[1] * R - R * 0.03, R * 0.03, 0, TAU); c.fillStyle = 'rgba(255,255,255,0.75)'; c.fill();
        });
        // 奶油奶盖波浪口
        c.beginPath(); rr(c, -R * 0.94, -R * 0.92, R * 1.88, R * 0.18, R * 0.09); c.fillStyle = '#FFFFFF'; c.fill(); c.lineWidth = 3; c.strokeStyle = sk.line; c.stroke();
      }
      drawFace(c, { cx: 0, cy: -R * 1.16, R: R * 0.68, sx: 1, sy: 1, expr: happy ? 'happy' : blink ? 'blink' : 'idle', lookX: 0, lookY: 0, press: happy ? 0.8 : 0 }, sk, 'bear', locked);
    } else if (skinIdx === 4) { // 咸鱼翻身（每 5 敲 360° 空中翻转！）
      c.save();
      if (state.flip > 0) {
        var fk = 1 - state.flip;
        c.translate(0, -Math.sin(fk * Math.PI) * R * 0.9 - R * 0.78);
        c.rotate(fk * TAU);
        c.translate(0, R * 0.78);
      }
      // 胖鱼尾巴
      c.beginPath(); c.moveTo(R * 0.88, -R * 0.76); c.quadraticCurveTo(R * 1.25, -R * 1.15, R * 1.32, -R * 0.98);
      c.quadraticCurveTo(R * 1.16, -R * 0.76, R * 1.32, -R * 0.52); c.quadraticCurveTo(R * 1.25, -R * 0.36, R * 0.88, -R * 0.76);
      c.fillStyle = sk.body2; c.fill(); c.lineWidth = 3.5; c.strokeStyle = sk.line; c.lineJoin = 'round'; c.stroke();
      // 背鳍
      c.beginPath(); c.moveTo(-R * 0.25, -R * 1.44); c.quadraticCurveTo(R * 0.08, -R * 1.82, R * 0.36, -R * 1.4); c.closePath();
      c.fillStyle = sk.body2; c.fill(); c.stroke();
      // 胖咸鱼身体
      var g4 = c.createRadialGradient(-R * 0.3, -R * 1.05, R * 0.1, 0, -R * 0.76, R * 1.35);
      g4.addColorStop(0, '#FFFFFF'); g4.addColorStop(0.45, sk.body); g4.addColorStop(1, sk.body2);
      c.beginPath(); ell(c, 0, -R * 0.76, R * 1.08, R * 0.72, 0); c.fillStyle = g4; c.fill(); c.lineWidth = 4; c.strokeStyle = sk.line; c.stroke();
      if (!locked) {
        c.beginPath(); ell(c, -R * 0.05, -R * 0.42, R * 0.72, R * 0.26, 0); c.fillStyle = 'rgba(255,255,255,0.75)'; c.fill();
        c.fillStyle = sk.cheek; c.globalAlpha = 0.55; c.beginPath(); ell(c, -R * 0.65, -R * 0.68, R * 0.13, R * 0.08, 0); c.fill(); c.globalAlpha = 1;
        // 死鱼眼 / 翻身星星眼！
        c.strokeStyle = '#3B4E66'; c.fillStyle = '#3B4E66'; c.lineWidth = 3.5; c.lineCap = 'round';
        var ex4 = -R * 0.55, ey4 = -R * 0.86;
        if (happy || state.flip > 0) {
          c.beginPath(); c.arc(ex4, ey4 + 4, R * 0.1, Math.PI * 1.15, Math.PI * 1.85); c.stroke();
        } else {
          c.beginPath(); c.arc(ex4, ey4, R * 0.13, 0, TAU); c.fillStyle = '#fff'; c.fill(); c.stroke();
          c.beginPath(); c.arc(ex4 - R * 0.02, ey4, R * 0.05, 0, TAU); c.fillStyle = '#3B4E66'; c.fill();
        }
        // 呆萌小鱼嘴
        c.beginPath(); ell(c, -R * 0.94, -R * 0.7, R * 0.08, R * 0.09, 0); c.fillStyle = '#FF9EB6'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = sk.line; c.stroke();
        // 小侧鳍
        c.beginPath(); ell(c, -R * 0.05, -R * 0.64, R * 0.18, R * 0.1, 0.35 - Math.sin(paw * Math.PI) * 0.5); c.fillStyle = sk.body2; c.fill(); c.stroke();
      } else { drawFace(c, { cx: 0, cy: -R * 0.76, R: R * 0.85, sx: 1, sy: 1, expr: 'idle', lookX: 0, lookY: 0 }, sk, 'none', true); }
      c.restore();
    } else { // 锦鲤财神鱼（仙气尾鳍 + 金光环！）
      if (!locked) {
        c.save(); c.translate(0, -R * 0.92); c.rotate(time * 0.5);
        c.strokeStyle = 'rgba(255,205,70,0.55)'; c.lineWidth = 3; c.setLineDash([8, 8]);
        c.beginPath(); c.arc(0, 0, R * 1.15, 0, TAU); c.stroke(); c.restore();
      }
      // 飘逸大尾鳍
      var wag = Math.sin(time * 5 + paw * 6) * 0.18;
      c.save(); c.translate(R * 0.75, -R * 0.78); c.rotate(wag);
      c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(R * 0.55, -R * 0.65, R * 0.75, -R * 0.2, R * 0.45, 0);
      c.bezierCurveTo(R * 0.75, R * 0.2, R * 0.55, R * 0.65, 0, 0); c.closePath();
      c.fillStyle = locked ? sk.body2 : '#FFB89A'; c.fill(); c.lineWidth = 3; c.strokeStyle = sk.line; c.stroke(); c.restore();
      // 胖锦鲤主体
      var g5 = c.createRadialGradient(-R * 0.35, -R * 1.15, R * 0.1, 0, -R * 0.8, R * 1.35);
      g5.addColorStop(0, '#FFFDF8'); g5.addColorStop(0.45, sk.body); g5.addColorStop(1, sk.body2);
      c.beginPath(); ell(c, 0, -R * 0.8, R * 1.0, R * 0.86, 0); c.fillStyle = g5; c.fill(); c.lineWidth = 4; c.strokeStyle = sk.line; c.stroke();
      if (!locked) {
        // 锦鲤红斑 + 头顶小金冠
        c.save(); c.beginPath(); ell(c, 0, -R * 0.8, R * 0.98, R * 0.84, 0); c.clip();
        c.beginPath(); ell(c, -R * 0.45, -R * 1.35, R * 0.42, R * 0.26, -0.3); c.fillStyle = '#FF6F59'; c.fill();
        c.beginPath(); ell(c, R * 0.5, -R * 0.45, R * 0.35, R * 0.25, 0.2); c.fillStyle = '#FF6F59'; c.fill(); c.restore();
        c.beginPath(); c.moveTo(-R * 0.22, -R * 1.6); c.lineTo(-R * 0.16, -R * 1.88); c.lineTo(0, -R * 1.72);
        c.lineTo(R * 0.16, -R * 1.88); c.lineTo(R * 0.22, -R * 1.6); c.closePath();
        c.fillStyle = '#FFD84D'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = '#D99418'; c.lineJoin = 'round'; c.stroke();
      }
      drawFace(c, { cx: -R * 0.05, cy: -R * 0.8, R: R * 0.88, sx: 1, sy: 1, expr: happy ? 'happy' : blink ? 'blink' : 'idle', lookX: 0, lookY: 0, press: happy ? 0.9 : 0 }, sk, 'none', locked);
    }
  }
  function renderMuyu() {
    var p = L.play, cx = W / 2, cy = p.y + p.h * 0.52, R = Math.min(p.w * 0.33, p.h * 0.23);
    var sk = MUYU_SKINS[M.skin], Lk = M.skin >= save.unlocked[3];
    var glow = ctx.createRadialGradient(cx, cy - R * 0.1, R * 0.2, cx, cy, R * 1.85);
    glow.addColorStop(0, 'rgba(255,255,255,0.82)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, R * 1.85, 0, TAU); ctx.fill();
    var cushY = cy + R * 0.72;
    ctx.save(); ctx.globalAlpha = 0.12; ctx.fillStyle = '#8A4A6E';
    ctx.beginPath(); ell(ctx, cx, cushY + R * 0.24, R * 1.32, R * 0.22, 0); ctx.fill(); ctx.restore();
    var cg = ctx.createLinearGradient(cx, cushY - R * 0.22, cx, cushY + R * 0.26);
    cg.addColorStop(0, '#FFFFFF'); cg.addColorStop(0.25, Lk ? '#EFE9F4' : sk.cushion); cg.addColorStop(1, Lk ? '#D6CBE0' : sk.cushion2);
    ctx.beginPath(); ell(ctx, cx, cushY, R * 1.24, R * 0.28, 0);
    ctx.fillStyle = cg; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = Lk ? '#C6B9D1' : sk.cushion2; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    for (var d = -2; d <= 2; d++) { ctx.beginPath(); ctx.arc(cx + d * R * 0.36, cushY + R * 0.05, 3.5, 0, TAU); ctx.fill(); }

    var sx = 1 + 0.27 * M.s, sy = 1 - 0.24 * M.s, baseY = cushY - R * 0.06;
    ctx.save(); ctx.translate(cx, baseY); ctx.rotate(M.tilt); ctx.scale(sx, sy);
    drawMuyuPet(ctx, M.skin, R, { happy: M.happyT > 0.15, blink: M.blink > 0, oy: M.orangeY / Math.max(0.6, sy), paw: M.paw, bloom: M.bloom, flip: M.flip }, Lk);
    ctx.restore();

    // 可爱小木槌
    var hitAngle = Math.sin(M.mallet * Math.PI);
    var mx = cx + R * 1.22, my = cy - R * 0.95;
    ctx.save(); ctx.translate(mx, my); ctx.rotate(0.45 - hitAngle * 0.92);
    rr(ctx, -R * 0.72, -5, R * 0.88, 10, 5); ctx.fillStyle = '#EBB982'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#B57B42'; ctx.stroke();
    ctx.beginPath(); ctx.arc(-R * 0.78, 0, R * 0.22, 0, TAU); ctx.fillStyle = '#FFD3E1'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#E57A9C'; ctx.stroke();
    ctx.beginPath(); ell(ctx, -R * 0.85, -R * 0.07, R * 0.07, R * 0.04, -0.5); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill();
    ctx.restore();

    // 底部 2 颗极简胶囊
    var ly = Math.min(L.tabY - 30, cushY + R * 0.62 + 12);
    var pillH = 34, labelL = (Lk ? '🔒 ' : '') + sk.name + ' ↻';
    ctx.font = font(13, '900');
    var leftW = Math.max(102, ctx.measureText(labelL).width + 26), rightW = 84, gap = 10;
    var xL = W / 2 - (leftW + rightW + gap) / 2, xR = xL + leftW + gap;
    rr(ctx, xL, ly - pillH / 2, leftW, pillH, 17);
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = Lk ? '#DDD2E6' : '#FFD3E2'; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = Lk ? '#9F91B0' : '#B84A74';
    ctx.fillText(labelL, xL + leftW / 2, ly + 0.5);
    btn(xL - 6, ly - pillH / 2 - 8, leftW + 12, pillH + 16, function () {
      var lim = Math.min(MUYU_SKINS.length, save.unlocked[3] + 1);
      selectMuyu((M.skin + 1) % lim);
    });
    rr(ctx, xR, ly - pillH / 2, rightW, pillH, 17);
    ctx.fillStyle = M.auto ? '#FF7FAA' : 'rgba(255,255,255,0.9)'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = M.auto ? '#FF5C93' : '#FFD3E2'; ctx.stroke();
    ctx.fillStyle = M.auto ? '#FFFFFF' : '#B84A74';
    ctx.fillText(M.auto ? '● 自动中' : '自动敲', xR + rightW / 2, ly + 0.5);
    btn(xR - 6, ly - pillH / 2 - 8, rightW + 12, pillH + 16, function () {
      M.auto = !M.auto; M.autoT = 0.25; SFX.play('click');
      showToast(M.auto ? '自动敲敲已开启～' : '已暂停自动敲', '#FF6FA0');
    });
    if ((save.luck || 0) > 0) {
      ctx.font = font(13, 'bold'); ctx.fillStyle = '#C88962';
      ctx.fillText('✨ 好运 +' + save.luck, W / 2, p.y + 18);
    }
  }

  // =====================================================================
  //  极简悬浮 HUD / 云朵背景 / 轻巧 Dock / 4 模式专属盲盒弹窗
  // =====================================================================
  var ui = [];
  function btn(x, y, w, h, fn) { ui.push({ x: x, y: y, w: w, h: h, fn: fn }); }
  var MODES = [{ label: '捏捏' }, { label: '泡泡' }, { label: '史莱姆' }, { label: '敲敲' }];
  var TAB_COL = ['#FFDCE8', '#D3F6EB', '#EAE0FF', '#FFF1C9'];
  var BG = [['#FFF7FA', '#FFE0EC'], ['#F2FFFA', '#DBF2FF'], ['#FAF4FF', '#FFE6F3'], ['#FFFDF3', '#FFEBD8']];
  var bgClouds = [
    { x: 0.16, y: 0.18, s: 26, sp: 4 }, { x: 0.84, y: 0.24, s: 22, sp: 3 },
    { x: 0.22, y: 0.72, s: 20, sp: 3.5 }, { x: 0.82, y: 0.76, s: 28, sp: 4.5 }
  ];
  var bgDots = []; for (var bi = 0; bi < 12; bi++) bgDots.push({ x: Math.random(), y: Math.random(), r: rand(5, 16), sp: rand(5, 14), ph: rand(0, TAU) });
  function setMode(m) {
    if (m === mode) return;
    mode = m; parts.length = 0; meterShow = save.meters[m] || 0;
    SFX.play('click'); vib('light');
    if (m === 1 && wrap.needBuild) buildWrap();
    if (m === 2 && S.needBuild) buildSlime();
  }
  function renderBG() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, BG[mode][0]); g.addColorStop(1, BG[mode][1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.52)'; ctx.beginPath();
    for (var y = 24; y < H; y += 42) for (var x = ((y / 42) % 2 ? 21 : 0) + 12; x < W; x += 42) { ctx.moveTo(x + 2, y); ctx.arc(x, y, 2, 0, TAU); }
    ctx.fill();
    if (mode !== 1) {
      for (var c = 0; c < bgClouds.length; c++) {
        var cl = bgClouds[c], cx = ((cl.x * (W + 120) + time * cl.sp) % (W + 120)) - 60;
        drawCloud(cx, cl.y * H, cl.s, 0.55);
      }
    }
    for (var i = 0; i < bgDots.length; i++) {
      var d = bgDots[i], yy = ((d.y * (H + 60) - time * d.sp) % (H + 60) + H + 60) % (H + 60) - 30;
      var xx = d.x * W + Math.sin(time * 0.6 + d.ph) * 10;
      ctx.beginPath(); ctx.arc(xx, yy, d.r, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.38)'; ctx.fill();
    }
  }
  function drawSoundModeIcon(cx, cy, sm) {
    ctx.save(); ctx.translate(cx, cy);
    if (sm === 1) {
      ctx.fillStyle = '#D9F0FF'; ctx.strokeStyle = '#5BA8E8'; ctx.lineWidth = 1.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.arc(-3.5, -1.5, 3.6, Math.PI * 0.5, Math.PI * 1.6);
      ctx.arc(1, -3, 4.2, Math.PI * 1.1, Math.PI * 1.95);
      ctx.arc(4.8, -1.2, 2.8, Math.PI * 1.5, Math.PI * 0.5);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-3, 4); ctx.lineTo(-4, 6.5); ctx.moveTo(1, 4.2); ctx.lineTo(0, 6.8); ctx.moveTo(5, 4); ctx.lineTo(4, 6.5); ctx.stroke();
    } else {
      var muted = sm === 2;
      ctx.fillStyle = muted ? '#C0AEBC' : '#FF6FA0'; ctx.strokeStyle = muted ? '#C0AEBC' : '#FF6FA0';
      ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-6, -3); ctx.lineTo(-2.5, -3); ctx.lineTo(1.5, -6.5); ctx.lineTo(1.5, 6.5); ctx.lineTo(-2.5, 3); ctx.lineTo(-6, 3); ctx.closePath(); ctx.fill();
      if (muted) { ctx.beginPath(); ctx.moveTo(4, -3.5); ctx.lineTo(9, 3.5); ctx.moveTo(9, -3.5); ctx.lineTo(4, 3.5); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(2.5, 0, 4, -0.7, 0.7); ctx.stroke(); ctx.beginPath(); ctx.arc(2.5, 0, 7, -0.7, 0.7); ctx.stroke(); }
    }
    ctx.restore();
  }
  function renderHUD() {
    var t = L.top;
    // 左上角：当前模式专属爱心进度胶囊（捏捏 x/8，泡泡 x/6，史莱姆 x/6，敲敲 x/6）
    var px = 16, py = t + 2, pw = 148, ph = 32;
    rr(ctx, px, py, pw, ph, 16);
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill(); ctx.lineWidth = 1.8; ctx.strokeStyle = '#FFD3E2'; ctx.stroke();
    ctx.save(); ctx.translate(px + 16, py + ph / 2 + 1);
    var hs = 1 + 0.12 * Math.sin(time * 5.5); ctx.scale(hs, hs);
    ctx.beginPath(); heartPath(ctx, 6.8); ctx.fillStyle = '#FF558E'; ctx.fill(); ctx.restore();
    var bx = px + 30, by = py + ph / 2 - 5, bw = 74, bh = 10;
    rr(ctx, bx, by, bw, bh, 5); ctx.fillStyle = '#FFE8F0'; ctx.fill();
    var fr = fever > 0 ? 1 : meterShow / 100;
    if (fr > 0.01) {
      ctx.save(); rr(ctx, bx, by, bw, bh, 5); ctx.clip();
      var g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      if (fever > 0) { for (var i = 0; i < 6; i++) g.addColorStop(i / 5, PASTEL[(i + ((time * 8) | 0)) % PASTEL.length]); }
      else { g.addColorStop(0, '#FFB5CE'); g.addColorStop(1, '#FF5C93'); }
      ctx.fillStyle = g; ctx.fillRect(bx, by, bw * fr, bh); ctx.restore();
    }
    ctx.font = font(11.5, '900'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#B86A8C'; ctx.fillText(save.unlocked[mode] + '/' + maxCount(mode), bx + bw + 22, py + ph / 2 + 0.5);

    // 右上角：单颗音效三合一圆钮
    var sx = W - 16 - 17, sy = t + 18;
    ctx.beginPath(); ctx.arc(sx, sy, 17, 0, TAU);
    ctx.fillStyle = save.soundMode === 1 ? '#EAF7FF' : 'rgba(255,255,255,0.88)'; ctx.fill();
    ctx.lineWidth = 1.8; ctx.strokeStyle = save.soundMode === 1 ? '#86C9F8' : save.soundMode === 2 ? '#DFD4E2' : '#FFD3E2'; ctx.stroke();
    drawSoundModeIcon(sx - (save.soundMode === 1 ? 0 : 1), sy, save.soundMode);
    btn(sx - 22, sy - 22, 44, 44, function () {
      save.soundMode = (save.soundMode + 1) % 3; persist(); SFX.syncRain();
      if (save.soundMode !== 2) SFX.play('click', 1.1);
      showToast(save.soundMode === 0 ? '🔊 ASMR 音效' : save.soundMode === 1 ? '🌧️ ASMR + 轻雨白噪音' : '🔇 已静音',
        save.soundMode === 1 ? '#5BA8E8' : '#FF6FA0');
    });

    if (combo >= 4 && time - lastHit < 1.1) {
      ctx.save(); ctx.translate(W / 2, L.play.y + 18); var cs = 1 + comboPop * 0.32; ctx.scale(cs, cs);
      ctx.font = font(21, '900'); ctx.textAlign = 'center'; outlinedText(combo + ' 连击!', 0, 0, '#FF5C93', 6); ctx.restore();
    }
    if (toast.t > 0) {
      var ta = clamp(toast.t * 2.5, 0, 1);
      ctx.save(); ctx.globalAlpha = ta; ctx.font = font(13, '900');
      var tw = ctx.measureText(toast.text).width + 28, ty = L.play.y + 22;
      rr(ctx, W / 2 - tw / 2, ty - 14, tw, 28, 14);
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#FFD3E2'; ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = toast.color; ctx.fillText(toast.text, W / 2, ty + 0.5);
      ctx.restore();
    }
  }
  function drawTabIcon(i, x, y, sel) {
    var k = sel ? 1 + 0.08 * Math.sin(time * 6) : 1;
    ctx.save(); ctx.translate(x, y); ctx.scale(k, k); ctx.lineWidth = 1.9;
    if (i === 0) {
      ctx.beginPath(); ell(ctx, 0, 0, 11.5, 9, 0); ctx.fillStyle = '#FFC4D6'; ctx.fill(); ctx.strokeStyle = '#E87A9A'; ctx.stroke();
      ctx.fillStyle = '#4B3340'; ctx.beginPath(); ctx.arc(-4, -0.5, 1.6, 0, TAU); ctx.arc(4, -0.5, 1.6, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(0, 1.8, 2, 0.1 * Math.PI, 0.9 * Math.PI); ctx.lineWidth = 1.4; ctx.strokeStyle = '#4B3340'; ctx.stroke();
    } else if (i === 1) {
      [[-5, 2.5, 5.5], [5, 2.5, 5.5], [0, -5, 5.5]].forEach(function (b) {
        ctx.beginPath(); ctx.arc(b[0], b[1], b[2], 0, TAU); ctx.fillStyle = '#C2F0E0'; ctx.fill(); ctx.strokeStyle = '#5FC6A6'; ctx.stroke();
        ctx.beginPath(); ell(ctx, b[0] - 2, b[1] - 2, 1.6, 1.1, -0.6); ctx.fillStyle = '#fff'; ctx.fill();
      });
    } else if (i === 2) {
      ctx.beginPath(); ctx.moveTo(0, -11.5); ctx.bezierCurveTo(7, -3, 10.5, 2, 9, 6); ctx.quadraticCurveTo(0, 11.5, -9, 6); ctx.bezierCurveTo(-10.5, 2, -7, -3, 0, -11.5); ctx.closePath();
      ctx.fillStyle = '#C7B0FF'; ctx.fill(); ctx.strokeStyle = '#8A68D6'; ctx.stroke();
      ctx.fillStyle = '#4B3340'; ctx.beginPath(); ctx.arc(-3.2, 2.2, 1.5, 0, TAU); ctx.arc(3.2, 2.2, 1.5, 0, TAU); ctx.fill();
    } else {
      ctx.beginPath(); ell(ctx, 0, 2, 11, 8.5, 0); ctx.fillStyle = '#FFE3A8'; ctx.fill(); ctx.strokeStyle = '#D48B3B'; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -8, 3.6, 0, TAU); ctx.fillStyle = '#FF962E'; ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = '#D46214'; ctx.stroke();
      ctx.strokeStyle = '#5B3A24'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-5.2, 1.5); ctx.lineTo(-2.2, 1.5); ctx.moveTo(2.2, 1.5); ctx.lineTo(5.2, 1.5); ctx.stroke();
    }
    ctx.restore();
  }
  function renderTabs() {
    var y = L.tabY, h = L.tabH, w = Math.min(W - 32, 340), x = (W - w) / 2, tw = w / MODES.length;
    ctx.save(); ctx.shadowColor = 'rgba(210,120,160,0.16)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 5;
    rr(ctx, x, y, w, h, h / 2); ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill(); ctx.restore();
    rr(ctx, x, y, w, h, h / 2); ctx.lineWidth = 1.8; ctx.strokeStyle = 'rgba(255,212,226,0.9)'; ctx.stroke();
    for (var i = 0; i < MODES.length; i++) {
      var tx = x + tw * i, sel = i === mode;
      if (sel) { rr(ctx, tx + 5, y + 5, tw - 10, h - 10, (h - 10) / 2); ctx.fillStyle = TAB_COL[i]; ctx.fill(); }
      drawTabIcon(i, tx + tw / 2, y + h * 0.38, sel);
      ctx.font = font(11.5, sel ? '900' : 'bold'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = sel ? '#7A3D5C' : '#B58BA3'; ctx.fillText(MODES[i].label, tx + tw / 2, y + h * 0.78);
      (function (k) { btn(tx, y - 4, tw, h + 8, function () { setMode(k); }); })(i);
    }
  }
  function openModal(m, idx) { modal = { mode: m, idx: idx, t: 0 }; }
  function closeModal() {
    var m = modal.mode, idx = modal.idx; modal = null;
    if (m === 0) setChar(idx);
    else if (m === 1) selectSheet(idx);
    else if (m === 2) selectSlime(idx);
    else selectMuyu(idx);
  }
  function renderModal(dt) {
    modal.t += dt; var k = easeOut(Math.min(1, modal.t / 0.45)), m = modal.mode, idx = modal.idx;
    ctx.fillStyle = 'rgba(90,40,70,' + (0.36 * k) + ')'; ctx.fillRect(0, 0, W, H);
    var cw = Math.min(W - 56, 304), chh = 326;
    ctx.save(); ctx.globalAlpha = k; ctx.translate(W / 2, H / 2 + (1 - k) * 50); var sc = 0.8 + 0.2 * k; ctx.scale(sc, sc);
    var rays = ctx.createRadialGradient(0, 0, 10, 0, 0, cw * 0.85);
    rays.addColorStop(0, 'rgba(255,240,180,0.9)'); rays.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.save(); ctx.rotate(time * 0.5); ctx.fillStyle = rays;
    for (var r = 0; r < 12; r++) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, cw * 0.88, r * TAU / 12, r * TAU / 12 + 0.22); ctx.closePath(); ctx.fill(); }
    ctx.restore();
    rr(ctx, -cw / 2, -chh / 2, cw, chh, 30); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#FFC2D6'; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = font(21, '900');
    var titles = ['🎁 解锁新捏捏！', '🎁 解锁新泡泡纸！', '🎁 解锁新史莱姆！', '🎁 解锁新敲敲萌宠！'];
    outlinedText(titles[m], 0, -chh / 2 + 40, '#FF5C93', 4);
    var sc2 = Math.sin(modal.t * 5) * 0.12, itemName = '', itemCol = '#FF6FA0';
    if (m === 0) {
      var ch = CHARS[idx], st = staticChar(idx, 0, 56, 62, sc2);
      drawCharacter(ctx, ch, st.pts, st.F, false);
      itemName = ch.name; itemCol = ch.line;
    } else if (m === 1) {
      var sh = SHEETS[idx]; itemName = sh.name; itemCol = sh.edge;
      ctx.save(); ctx.scale(1 + sc2 * 0.4, 1 - sc2 * 0.3);
      rr(ctx, -68, -62, 136, 114, 22); ctx.fillStyle = sh.bg; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = sh.edge; ctx.stroke();
      for (var r2 = 0; r2 < 2; r2++) for (var c2 = 0; c2 < 3; c2++) {
        var bt = (r2 === 0 && c2 === 1) ? 'gold' : (sh.theme === 'boba' ? 'boba' : (r2 === 1 && c2 === 2 ? 'heart' : 'n'));
        drawBubble(ctx, { x: -38 + c2 * 38, y: -26 + r2 * 42, row: r2 * 2 + c2, type: bt }, sh, 17, false);
      }
      ctx.restore();
    } else if (m === 2) {
      var sl = SLIMES[idx]; itemName = sl.name; itemCol = sl.dot;
      ctx.save(); ctx.translate(0, 6); ctx.scale(1 + sc2 * 0.5, 1 - sc2 * 0.4);
      var sg = ctx.createRadialGradient(-20, -25, 8, 0, 0, 74);
      if (sl.rainbow) { sg.addColorStop(0, '#FFF5FB'); sg.addColorStop(0.4, '#FFB0D8'); sg.addColorStop(0.75, '#B6E2FF'); sg.addColorStop(1, '#CDB4FF'); }
      else { sg.addColorStop(0, '#FFFFFF'); sg.addColorStop(0.4, 'rgb(' + sl.b.join(',') + ')'); sg.addColorStop(1, sl.dot); }
      ctx.beginPath(); ell(ctx, 0, 0, 68, 52, 0); ctx.fillStyle = sg; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.stroke();
      [[-34, -14], [32, -18], [-22, 22], [28, 18]].forEach(function (q, qi) { drawMixin(ctx, sl.mixin, q[0], q[1], 18, qi); });
      drawFace(ctx, { cx: 0, cy: -2, R: 54, sx: 1, sy: 1, expr: 'happy', lookX: 0, lookY: 0, press: 0.4 }, { cheek: '#FF6F9C', line: '#fff' }, 'none', false);
      ctx.restore();
    } else {
      var ms = MUYU_SKINS[idx]; itemName = ms.name; itemCol = ms.line;
      ctx.save(); ctx.translate(0, 62); ctx.scale(1 + sc2 * 0.4, 1 - sc2 * 0.35);
      drawMuyuPet(ctx, idx, 54, { happy: true, blink: false, oy: Math.abs(Math.sin(modal.t * 5)) * 12, paw: Math.abs(Math.sin(modal.t * 5)), bloom: 0.9, flip: 0 }, false);
      ctx.restore();
    }
    ctx.font = font(23, '900'); ctx.fillStyle = itemCol; ctx.fillText(itemName, 0, 98);
    ctx.font = font(13.5); ctx.fillStyle = '#B48AA3'; ctx.fillText(modal.t > 0.5 ? '点一下立刻体验 →' : ' ', 0, chh / 2 - 24);
    ctx.restore();
  }

  // =====================================================================
  //  输入分发 & 主循环
  // =====================================================================
  var touches = {};
  function touchStart(id, x, y) {
    SFX.init();
    if (modal) { if (modal.t > 0.5) { SFX.play('click'); closeModal(); } touches[id] = { ui: true }; return; }
    for (var i = ui.length - 1; i >= 0; i--) {
      var b = ui[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) { touches[id] = { ui: true }; b.fn(); return; }
    }
    touches[id] = { ui: false, x: x, y: y, mode: mode };
    if (mode === 0) squishStart(id, x, y);
    else if (mode === 1) wrapStart(id, x, y);
    else if (mode === 2) slimeStart(id, x, y);
    else knockMuyu(x, y, false);
  }
  function touchMove(id, x, y) {
    var t = touches[id]; if (!t || t.ui) return;
    var lx = t.x, ly = t.y; t.x = x; t.y = y;
    if (t.mode !== mode) return;
    if (mode === 0) squishMove(id, x, y);
    else if (mode === 1) wrapMove(id, lx, ly, x, y);
    else if (mode === 2) slimeMove(id, x, y);
  }
  function touchEnd(id) {
    var t = touches[id]; delete touches[id];
    if (!t || t.ui) return;
    if (t.mode === 0) squishEnd(id); else if (t.mode === 2) slimeEnd(id);
  }
  function update(dt) {
    time += dt;
    meterShow += ((save.meters[mode] || 0) - meterShow) * Math.min(1, dt * 6);
    if (fever > 0) fever -= dt;
    if (comboPop > 0) comboPop = Math.max(0, comboPop - dt * 3);
    if (toast.t > 0) toast.t = Math.max(0, toast.t - dt);
    updateSquish(dt);
    if (mode === 1) updateWrap(dt);
    if (mode === 2) updateSlime(dt);
    if (mode === 3) updateMuyu(dt);
    updateParts(dt);
    SFX.tick(dt);
    saveTimer += dt; if (dirty && saveTimer > 2) { saveTimer = 0; persist(); }
  }
  function render() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ui = [];
    renderBG();
    if (mode === 0) renderSquish();
    else if (mode === 1) renderWrap();
    else if (mode === 2) renderSlime();
    else renderMuyu();
    drawParts();
    renderHUD();
    renderTabs();
    if (modal) renderModal(lastDt);
  }
  var lastT = null;
  function frame(tms) {
    var now = tms / 1000, dt = lastT == null ? 1 / 60 : now - lastT; lastT = now;
    if (!(dt > 0)) dt = 1 / 60; if (dt > 0.05) dt = 0.05;
    lastDt = dt; update(dt); render();
  }
  function resize(w, h, dpr) { W = w; H = h; DPR = dpr || DPR; layout(); }

  layout();
  setChar(B.idx, true);
  return { frame: frame, touchStart: touchStart, touchMove: touchMove, touchEnd: touchEnd, resize: resize,
    _debug: { setMode: setMode, setChar: setChar, selectSheet: selectSheet, selectSlime: selectSlime, selectMuyu: selectMuyu,
      spawnSlimeBubble: spawnSlimeBubble, save: save, addMeter: addMeter, S: S, M: M, B: B } };
}
if (typeof module !== 'undefined' && module.exports) module.exports = createSquishyGame;
// ==CORE END==
