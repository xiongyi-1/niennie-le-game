#!/usr/bin/env python3
"""捏捏乐 构建脚本
1. 从 h5/index.html 抽取游戏核心 → douyin-minigame/js/core.js（两端共用一份逻辑）
2. 离线物理建模合成 ASMR 解压音效 WAV → douyin-minigame/audio/*.wav（粉噪 + 空腔共鸣 + 柔润堂音）
用法：python3 build.py
"""
import math, os, random, struct, wave

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "index.html")
DY = os.path.join(ROOT, "douyin-minigame")
SR = 24000


def extract_core():
    html = open(SRC, encoding="utf-8").read()
    a = html.index("// ==CORE START==")
    b = html.index("// ==CORE END==") + len("// ==CORE END==")
    os.makedirs(os.path.join(DY, "js"), exist_ok=True)
    with open(os.path.join(DY, "js", "core.js"), "w", encoding="utf-8") as f:
        f.write(html[a:b] + "\n")
    print("core.js  ✓", b - a, "chars")


# ---------- ASMR 离线物理建模合成器 ----------
def env(i, n, attack=0.008, curve=2.2):
    t = i / SR
    a = min(1.0, t / attack) if attack > 0 else 1.0
    return a * max(0.0, 1 - i / n) ** curve


def sweep(f0, f1, dur, vol, wave_type="sine", vib=None, delay=0.0, atk=0.006, curve=2.0):
    n = int(dur * SR)
    out = [0.0] * int(delay * SR)
    ph = 0.0
    for i in range(n):
        k = i / max(1, n)
        f = f0 * (f1 / f0) ** k if f1 else f0
        if vib:
            f += math.sin(2 * math.pi * vib[0] * i / SR) * vib[1]
        ph += 2 * math.pi * max(20.0, f) / SR
        s = math.sin(ph)
        if wave_type == "triangle":
            s = 2 / math.pi * math.asin(s)
        out.append(s * vol * env(i, n, atk, curve))
    return out


def pink_noise(dur, vol, fc0, fc1, delay=0.0, band=False, atk=0.004, curve=2.0):
    n = int(dur * SR)
    out = [0.0] * int(delay * SR)
    b0 = b1 = b2 = b3 = b4 = b5 = b6 = 0.0
    y = y2 = 0.0
    for i in range(n):
        w = random.uniform(-1, 1)
        b0 = 0.99886 * b0 + w * 0.0555179
        b1 = 0.99332 * b1 + w * 0.0750759
        b2 = 0.96900 * b2 + w * 0.1538520
        b3 = 0.86650 * b3 + w * 0.3104856
        b4 = 0.55000 * b4 + w * 0.5329522
        b5 = -0.7616 * b5 - w * 0.0168980
        pk = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.16
        b6 = w * 0.115926
        k = i / max(1, n)
        fc = fc0 * (fc1 / fc0) ** k
        a = 1 - math.exp(-2 * math.pi * fc / SR)
        y += a * (pk - y)
        s = y
        if band:
            y2 += 0.08 * (y - y2)
            s = (y - y2) * 2.2
        out.append(s * vol * env(i, n, atk, curve))
    return out


def white_snap(dur, vol, fc0, fc1, delay=0.0, atk=0.001):
    n = int(dur * SR)
    out = [0.0] * int(delay * SR)
    y = y2 = 0.0
    for i in range(n):
        k = i / max(1, n)
        fc = fc0 * (fc1 / fc0) ** k
        a = 1 - math.exp(-2 * math.pi * fc / SR)
        x = random.uniform(-1, 1)
        y += a * (x - y)
        y2 += 0.14 * (y - y2)
        out.append((y - y2) * 2.4 * vol * env(i, n, atk, 2.5))
    return out


def soft_reverb(data, wet=0.22):
    """轻量多抽头丝绒堂音，让木鱼/风铃/啵啵更有 ASMR 贴耳空间感"""
    taps = [(int(0.023 * SR), 0.38), (int(0.053 * SR), 0.28), (int(0.097 * SR), 0.18), (int(0.151 * SR), 0.11)]
    pad = int(0.18 * SR)
    buf = list(data) + [0.0] * pad
    out = list(buf)
    lp = 0.0
    for i in range(len(buf)):
        acc = 0.0
        for d, g in taps:
            if i >= d:
                acc += buf[i - d] * g
        lp += 0.28 * (acc - lp)
        out[i] += lp * wet
    return out


def mix(*tracks, reverb=0.16):
    n = max(len(t) for t in tracks)
    out = [0.0] * n
    for t in tracks:
        for i, v in enumerate(t):
            out[i] += v
    if reverb > 0:
        out = soft_reverb(out, reverb)
    # 柔润软限幅 tanh
    peak = max(1e-6, max(abs(v) for v in out))
    g = min(1.0, 0.92 / peak)
    return [math.tanh(v * g * 1.05) * 0.92 for v in out]


def write(name, data):
    os.makedirs(os.path.join(DY, "audio"), exist_ok=True)
    with wave.open(os.path.join(DY, "audio", name + ".wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, v)) * 32000)) for v in data))
    print(f"audio/{name}.wav ✓ ({len(data)/SR:.2f}s)")


def gen_audio():
    random.seed(2026)
    write("squish", mix(
        pink_noise(0.18, 0.72, 980, 220, atk=0.012),
        sweep(225, 95, 0.16, 0.45, atk=0.014),
        sweep(520, 700, 0.045, 0.12, delay=0.03),
        reverb=0.14
    ))
    write("knead", mix(
        pink_noise(0.14, 0.62, 720, 260, band=True, atk=0.018),
        sweep(175, 110, 0.12, 0.25, atk=0.016),
        reverb=0.14
    ))
    write("stretch", mix(
        sweep(240, 430, 0.12, 0.22, vib=(14, 10), atk=0.015),
        pink_noise(0.1, 0.35, 1100, 1650, band=True, atk=0.01),
        reverb=0.14
    ))
    write("boing", mix(
        sweep(165, 420, 0.24, 0.58, vib=(15, 26), atk=0.008),
        sweep(330, 720, 0.14, 0.18, "triangle", delay=0.018),
        pink_noise(0.03, 0.3, 1800, 900, band=True),
        reverb=0.22
    ))
    write("pop", mix(
        white_snap(0.018, 0.95, 4200, 2400, atk=0.001),
        sweep(820, 185, 0.042, 0.55, atk=0.0015),
        sweep(1500, 620, 0.018, 0.24, atk=0.001),
        reverb=0.12
    ))
    write("kissPop", mix(
        sweep(330, 960, 0.07, 0.52, atk=0.003),
        sweep(980, 1320, 0.055, 0.2, delay=0.045),
        reverb=0.28
    ))
    write("plop", mix(
        sweep(300, 78, 0.16, 0.62, atk=0.005),
        pink_noise(0.07, 0.4, 580, 170),
        sweep(180, 115, 0.08, 0.18, delay=0.075),
        reverb=0.16
    ))
    write("squelch", mix(
        pink_noise(0.13, 0.72, 780, 250, band=True, atk=0.008),
        pink_noise(0.09, 0.45, 1900, 620, band=True, delay=0.02),
        sweep(175, 78, 0.1, 0.24),
        reverb=0.14
    ))
    write("slimePop", mix(
        sweep(1250, 520, 0.022, 0.38, atk=0.001),
        white_snap(0.015, 0.65, 2900, 1400, atk=0.001),
        sweep(1680, 680, 0.022, 0.34, delay=0.032, atk=0.001),
        white_snap(0.015, 0.55, 3600, 1700, delay=0.032, atk=0.001),
        sweep(1120, 480, 0.022, 0.28, delay=0.068, atk=0.001),
        reverb=0.16
    ))
    write("muyu", mix(
        white_snap(0.016, 0.7, 2150, 1200, atk=0.001),
        sweep(425, 375, 0.2, 0.72, atk=0.002, curve=2.4),
        sweep(1010, 930, 0.095, 0.3, atk=0.002, curve=2.6),
        sweep(1560, 1380, 0.032, 0.12, "triangle", atk=0.001),
        reverb=0.32
    ))
    write("bell", mix(
        pink_noise(0.014, 0.22, 2800, 1400, band=True, atk=0.001),
        sweep(523.25, 0, 0.58, 0.45, atk=0.003, curve=2.0),
        sweep(525.1, 0, 0.55, 0.32, delay=0.004, atk=0.004, curve=2.0),
        sweep(1564.5, 0, 0.18, 0.12, atk=0.002, curve=2.6),
        reverb=0.45
    ))
    write("meow", mix(
        sweep(540, 880, 0.085, 0.42, "triangle", atk=0.01),
        sweep(880, 580, 0.15, 0.4, vib=(12, 10), delay=0.075, atk=0.008),
        reverb=0.25
    ))
    write("chime", mix(
        *[sweep(f, 0, 0.42, 0.24, delay=i * 0.055, atk=0.004) for i, f in enumerate([523, 659, 784, 1047, 1319])],
        reverb=0.42
    ))
    write("fanfare", mix(
        *[sweep(f, 0, 0.48, 0.24, delay=i * 0.072, atk=0.004) for i, f in enumerate([523, 659, 784, 988, 1047, 1319, 1568])],
        reverb=0.45
    ))
    write("click", mix(sweep(780, 560, 0.045, 0.42, atk=0.002), white_snap(0.01, 0.25, 2400, 1400), reverb=0.14))
    write("wheee", mix(sweep(290, 840, 0.24, 0.32, vib=(14, 16), atk=0.01), reverb=0.25))
    write("deny", mix(sweep(240, 180, 0.09, 0.32), sweep(190, 150, 0.1, 0.26, delay=0.09), reverb=0.12))
    write("crack", mix(
        white_snap(0.022, 0.9, 2800, 1900, delay=0.0, atk=0.001),
        sweep(1050, 340, 0.024, 0.42, "triangle", delay=0.0, atk=0.001),
        white_snap(0.022, 0.78, 3480, 2320, delay=0.015, atk=0.001),
        sweep(1310, 410, 0.024, 0.34, "triangle", delay=0.015, atk=0.001),
        white_snap(0.022, 0.62, 4160, 2740, delay=0.036, atk=0.001),
        white_snap(0.02, 0.48, 4840, 3160, delay=0.062, atk=0.001),
        pink_noise(0.05, 0.45, 1450, 820, delay=0.01, band=True, atk=0.002),
        reverb=0.16
    ))
    write("shatter", mix(
        *[t for i, d in enumerate([0.0, 0.012, 0.028, 0.048, 0.072, 0.102, 0.135]) for t in (
            white_snap(0.026, max(0.3, 0.85 - i * 0.08), 3200 + i * 420, 1800, delay=d, atk=0.001),
            sweep(1400 + i * 280, 620 + i * 90, 0.035, 0.24, delay=d, atk=0.001)
        )],
        pink_noise(0.095, 0.48, 1600, 720, delay=0.008, band=True, atk=0.002),
        sweep(1760, 2240, 0.14, 0.18, delay=0.05, atk=0.005),
        reverb=0.24
    ))
    write("glaze", mix(
        pink_noise(0.36, 0.38, 420, 1380, band=True, atk=0.06),
        sweep(290, 520, 0.26, 0.24, vib=(10, 14), delay=0.04, atk=0.04),
        sweep(1319, 1397, 0.28, 0.32, delay=0.34, atk=0.004),
        sweep(1976, 0, 0.22, 0.15, delay=0.37, atk=0.004),
        reverb=0.32
    ))
    write("chomp", mix(
        pink_noise(0.035, 0.55, 2100, 1100, band=True, atk=0.002),
        sweep(330, 590, 0.08, 0.52, atk=0.004),
        sweep(540, 860, 0.09, 0.42, delay=0.075, atk=0.004),
        reverb=0.18
    ))
    write("giggle", mix(
        *[sweep(f, f * 1.18, 0.075, 0.36, vib=(14, 14), delay=i * 0.065, atk=0.006) for i, f in enumerate([560, 740, 930])],
        reverb=0.24
    ))
    write("crit", mix(
        sweep(180, 58, 0.15, 0.72, atk=0.002),
        white_snap(0.024, 0.85, 2600, 1400, atk=0.001),
        *[sweep(f, f * 1.04, 0.22, 0.28 - i * 0.03, delay=i * 0.022, atk=0.002) for i, f in enumerate([880, 1175, 1568, 2093])],
        reverb=0.34
    ))


if __name__ == "__main__":
    extract_core()
    gen_audio()
