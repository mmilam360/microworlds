"""Generate the fake camera/microphone a QA browser plays as its room (qa/feedback.mjs).

lights.y4m: 160x120 @ 30 fps, 4 s of a dark room then 4 s of a lit room (Chrome loops it, so the lights keep flipping).
clap.wav:   48 kHz mono, a quiet room with one sharp clap at 3.0 s, 6 s long (looped by Chrome).
"""
import math
import random
import struct
import sys
from pathlib import Path

out = Path(sys.argv[1] if len(sys.argv) > 1 else '.')
out.mkdir(parents=True, exist_ok=True)
random.seed(3)

W, H, FPS = 160, 120, 30
tex = [int(random.uniform(-6, 6)) for _ in range(W * H)]


def frame(level):
    y = bytes(max(0, min(255, level + tex[i])) for i in range(W * H))
    uv = bytes([128]) * ((W // 2) * (H // 2))
    return b'FRAME\n' + y + uv + uv


with open(out / 'lights.y4m', 'wb') as f:
    f.write(f'YUV4MPEG2 W{W} H{H} F{FPS}:1 Ip A1:1 C420jpeg\n'.encode())
    dark, lit = frame(22), frame(165)
    for _ in range(FPS * 4):
        f.write(dark)
    for _ in range(FPS * 4):
        f.write(lit)

# motion.y4m: steady room light, a bright body-sized block crossing the frame left->right every 2 s with a pause in between
bg = [max(0, min(255, 120 + tex[i])) for i in range(W * H)]


def moving(x0):
    y = bytearray(bytes(bg))
    for yy in range(25, 100):
        for xx in range(x0, min(W, x0 + 36)):
            y[yy * W + xx] = 235
    uv = bytes([128]) * ((W // 2) * (H // 2))
    return b'FRAME\n' + bytes(y) + uv + uv


with open(out / 'motion.y4m', 'wb') as f:
    f.write(f'YUV4MPEG2 W{W} H{H} F{FPS}:1 Ip A1:1 C420jpeg\n'.encode())
    for _ in range(2):                     # two sweeps, one in each direction, with still gaps
        for i in range(60):
            f.write(moving(int(i / 59 * (W - 36))))
        for _ in range(30):
            f.write(moving(W - 36))
        for i in range(60):
            f.write(moving(int((1 - i / 59) * (W - 36))))
        for _ in range(30):
            f.write(moving(0))

SR = 48000
n = SR * 6
samples = []
for i in range(n):
    t = i / SR
    v = random.gauss(0, 0.002)
    if 3.0 <= t < 3.09:
        v += random.uniform(-1, 1) * 0.75 * math.exp(-(t - 3.0) / 0.025)
    samples.append(int(max(-1, min(1, v)) * 32767))
data = struct.pack('<%dh' % n, *samples)
with open(out / 'clap.wav', 'wb') as f:
    f.write(b'RIFF' + struct.pack('<I', 36 + len(data)) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, SR, SR * 2, 2, 16)
            + b'data' + struct.pack('<I', len(data)) + data)
print('fake media written to', out)
