#!/usr/bin/env python3
"""Generate the bundled sample Reels.

Each sample is a real 9:16 MP4 with spoken narration (macOS `say`), scene cuts
timed to the narration, and a transcript JSON with exact segment timings plus
translations. The in-browser engine analyses these files the same way it
analyses an upload.

Usage: python3 scripts/make_samples.py
Requires: macOS `say`, ffmpeg/ffprobe, Pillow.
"""
import json
import os
import shutil
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_MEDIA = os.path.join(ROOT, "public", "samples")
OUT_DATA = os.path.join(ROOT, "src", "data", "sample-transcripts.json")
FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
FONT_REG = "/System/Library/Fonts/Supplemental/Arial.ttf"
FPS = 30

# Each line: (voice, lang, text, scene_index, translations{lang: text})
SAMPLES = [
    {
        "id": "sample-morning-habits",
        "title": "3 morning habits that doubled my focus",
        "size": (1080, 1920),
        "lead_in": 0.12,
        "gap": 0.22,
        "volume_db": 0,
        "scenes": [
            ("#1F2A44", "#3B5BDB", "3 habits", "= 2x focus", True),
            ("#0B3D2E", "#12B886", "#1", "No phone, 30 min", True),
            ("#0B3D2E", "#20C997", "Calm", "not reactive", True),
            ("#3A1F04", "#F08C00", "#2", "Water before coffee", True),
            ("#3A1F04", "#FAB005", "Hydrate", "you start dry", True),
            ("#2B1A4A", "#7950F2", "#3", "One task that matters", True),
            ("#2B1A4A", "#9775FA", "Just one", "not a to-do list", True),
            ("#1F2A44", "#4C6EF5", "7 days", "try it", True),
            ("#111111", "#E64980", "Save this", "for tomorrow", True),
        ],
        "lines": [
            ("Samantha", "en", "I doubled my focus in two weeks with three tiny morning habits.", 0,
             {"es": "Dupliqué mi concentración en dos semanas con tres pequeños hábitos matutinos.",
              "hi": "मैंने तीन छोटी सुबह की आदतों से दो हफ़्तों में अपना फ़ोकस दोगुना कर लिया।"}),
            ("Samantha", "en", "Habit one: no phone for the first thirty minutes.", 1,
             {"es": "Hábito uno: nada de teléfono durante los primeros treinta minutos.",
              "hi": "पहली आदत: पहले तीस मिनट तक फ़ोन नहीं।"}),
            ("Samantha", "en", "Your brain wakes up calm instead of reactive.", 2,
             {"es": "Tu cerebro despierta tranquilo en lugar de reactivo.",
              "hi": "आपका दिमाग़ घबराहट की बजाय शांति से जागता है।"}),
            ("Samantha", "en", "Habit two: drink a full glass of water before coffee.", 3,
             {"es": "Hábito dos: bebe un vaso entero de agua antes del café.",
              "hi": "दूसरी आदत: कॉफ़ी से पहले एक पूरा गिलास पानी पिएँ।"}),
            ("Samantha", "en", "Most of us wake up mildly dehydrated, and it shows.", 4,
             {"es": "La mayoría despertamos un poco deshidratados, y se nota.",
              "hi": "हम में से ज़्यादातर लोग हल्की पानी की कमी के साथ जागते हैं, और यह दिखता है।"}),
            ("Samantha", "en", "Habit three: write down the one task that matters today.", 5,
             {"es": "Hábito tres: escribe la única tarea que importa hoy.",
              "hi": "तीसरी आदत: आज का सबसे ज़रूरी एक काम लिख लें।"}),
            ("Samantha", "en", "Not a to-do list. Just one thing.", 6,
             {"es": "No una lista de pendientes. Solo una cosa.",
              "hi": "कोई लंबी सूची नहीं। बस एक काम।"}),
            ("Samantha", "en", "Try it for seven days and tell me what changed.", 7,
             {"es": "Pruébalo siete días y cuéntame qué cambió.",
              "hi": "इसे सात दिन आज़माएँ और मुझे बताएँ क्या बदला।"}),
            ("Samantha", "en", "Save this so you remember tomorrow morning.", 8,
             {"es": "Guarda esto para recordarlo mañana por la mañana.",
              "hi": "इसे सेव कर लें ताकि कल सुबह याद रहे।"}),
        ],
    },
    {
        "id": "sample-street-food",
        "title": "Hyderabad street food under ₹200",
        "size": (720, 1280),
        "lead_in": 0.9,
        "gap": 0.45,
        "volume_db": 0,
        "scenes": [
            ("#2B2B2B", "#495057", "Street food", "vlog", False),
            ("#4A1D0F", "#E8590C", "Irani chai", "+ Osmania biscuits", True),
            ("#4A1D0F", "#F76707", "₹20", "per cup", True),
            ("#3D0C11", "#E03131", "Mirchi bajji", "near Charminar", True),
            ("#3D0C11", "#F03E3E", "Spicy", "but tasty", True),
            ("#1E2B1E", "#2F9E44", "₹180", "total spent", True),
        ],
        "lines": [
            ("Rishi", "en", "Hi guys, welcome back to my channel.", 0,
             {"en": "Hi guys, welcome back to my channel.", "hi": "हाय दोस्तों, मेरे चैनल पर फिर से स्वागत है।"}),
            ("Rishi", "en", "So today, I am in Hyderabad, and it is really hot.", 0,
             {"en": "So today, I am in Hyderabad, and it is really hot.", "hi": "तो आज मैं हैदराबाद में हूँ, और यहाँ बहुत गर्मी है।"}),
            ("Lekha", "hi", "आज हम दो सौ रुपये में पूरा स्ट्रीट फ़ूड टूर करेंगे।", 0,
             {"en": "Today we will do a full street food tour in two hundred rupees.", "hi": "आज हम दो सौ रुपये में पूरा स्ट्रीट फ़ूड टूर करेंगे।"}),
            ("Rishi", "en", "First stop, the famous Irani chai and Osmania biscuits.", 1,
             {"en": "First stop, the famous Irani chai and Osmania biscuits.", "hi": "पहला स्टॉप, मशहूर ईरानी चाय और उस्मानिया बिस्कुट।"}),
            ("Lekha", "hi", "यह चाय सिर्फ़ बीस रुपये की है, और कमाल की है।", 2,
             {"en": "This tea costs only twenty rupees, and it is amazing.", "hi": "यह चाय सिर्फ़ बीस रुपये की है, और कमाल की है।"}),
            ("Rishi", "en", "Next, we tried mirchi bajji near Charminar.", 3,
             {"en": "Next, we tried mirchi bajji near Charminar.", "hi": "इसके बाद हमने चारमीनार के पास मिर्ची बज्जी खाई।"}),
            ("Lekha", "hi", "थोड़ा तीखा है, लेकिन बहुत टेस्टी।", 4,
             {"en": "It is a little spicy, but very tasty.", "hi": "थोड़ा तीखा है, लेकिन बहुत टेस्टी।"}),
            ("Rishi", "en", "Total spent, one hundred and eighty rupees.", 5,
             {"en": "Total spent, one hundred and eighty rupees.", "hi": "कुल ख़र्च, एक सौ अस्सी रुपये।"}),
            ("Lekha", "hi", "बस इतना ही, बाय।", 5,
             {"en": "That is all, bye.", "hi": "बस इतना ही, बाय।"}),
        ],
    },
    {
        "id": "sample-pasta",
        "title": "Pasta cremosa en 10 minutos",
        "size": (720, 1280),
        "lead_in": 0.3,
        "gap": 0.3,
        "volume_db": -13,
        "dim": True,
        "scenes": [
            ("#2A2118", "#5C4A36", "10 min", "cena lista", True),
            ("#22252A", "#3C434D", "Paso 1", "agua con sal", True),
            ("#2A2118", "#57452F", "Paso 2", "ajo + mantequilla", True),
            ("#22252A", "#454B52", "Paso 3", "agua de pasta + queso", True),
            ("#2A2118", "#5E4B33", "Cremosa", "sin grumos", True),
            ("#22252A", "#4A4F56", "Final", "pimienta + limón", True),
            ("#2A2118", "#5A4730", "Listo", "", True),
        ],
        "lines": [
            ("Paulina", "es", "¿Tienes diez minutos? Entonces tienes cena.", 0,
             {"en": "Do you have ten minutes? Then you have dinner."}),
            ("Paulina", "es", "Pon a hervir la pasta con mucha sal.", 1,
             {"en": "Boil the pasta with plenty of salt."}),
            ("Paulina", "es", "Mientras tanto, dora el ajo en mantequilla.", 2,
             {"en": "Meanwhile, brown the garlic in butter."}),
            ("Paulina", "es", "Añade un poco del agua de la pasta y el queso.", 3,
             {"en": "Add a little of the pasta water and the cheese."}),
            ("Paulina", "es", "Mezcla hasta que quede cremosa, sin grumos.", 4,
             {"en": "Stir until it is creamy, with no lumps."}),
            ("Paulina", "es", "Termina con pimienta negra y limón.", 5,
             {"en": "Finish with black pepper and lemon."}),
            ("Paulina", "es", "Y listo, una cena rápida y deliciosa.", 6,
             {"en": "And done, a quick and delicious dinner."}),
        ],
    },
]


def run(cmd):
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def duration(path):
    out = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=nw=1:nk=1", path,
    ])
    return float(out.strip())


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def render_scene(path, size, top, bottom, title, subtitle, dim):
    w, h = size
    # Render larger than output so the zoom has room.
    W, H = int(w * 1.12), int(h * 1.12)
    img = Image.new("RGB", (W, H))
    a, b = hex_rgb(top), hex_rgb(bottom)
    px = img.load()
    for y in range(H):
        t = y / (H - 1)
        row = tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))
        for x in range(W):
            px[x, y] = row
    draw = ImageDraw.Draw(img, "RGBA")
    # Soft shapes so frames carry texture (helps sharpness/motion measures).
    for i, (cx, cy, r) in enumerate([(0.2, 0.25, 0.22), (0.85, 0.7, 0.3), (0.55, 0.92, 0.18)]):
        alpha = 30 if dim else 55
        draw.ellipse([(cx - r) * W, (cy - r * 0.56) * H, (cx + r) * W, (cy + r * 0.56) * H],
                     fill=(255, 255, 255, alpha))
    img = img.filter(ImageFilter.GaussianBlur(radius=W * 0.01))
    draw = ImageDraw.Draw(img, "RGBA")
    big = ImageFont.truetype(FONT_BOLD, int(W * 0.13))
    small = ImageFont.truetype(FONT_REG, int(W * 0.058))
    fg = (235, 235, 235) if dim else (255, 255, 255)
    tb = draw.textbbox((0, 0), title, font=big)
    draw.text(((W - (tb[2] - tb[0])) / 2, H * 0.40), title, font=big, fill=fg)
    if subtitle:
        sb = draw.textbbox((0, 0), subtitle, font=small)
        draw.text(((W - (sb[2] - sb[0])) / 2, H * 0.40 + (tb[3] - tb[1]) + H * 0.03), subtitle,
                  font=small, fill=fg + (210,))
    img.save(path)


def build(sample, tmp):
    sid = sample["id"]
    w, h = sample["size"]
    lead, gap = sample["lead_in"], sample["gap"]

    # 1. Narration per line
    segs = []
    t = lead
    audio_parts = []
    for i, (voice, lang, text, scene, tr) in enumerate(sample["lines"]):
        aiff = os.path.join(tmp, f"{sid}-{i}.aiff")
        run(["say", "-v", voice, "-r", "185", "-o", aiff, text])
        d = duration(aiff)
        segs.append({"start": round(t, 3), "end": round(t + d, 3), "text": text, "lang": lang,
                     "scene": scene, "translations": tr})
        audio_parts.append((aiff, d))
        t += d + gap
    total = t - gap + 0.7

    # 2. Audio track: silence lead-in, lines separated by gaps
    inputs, filters, labels = [], [], []
    for i, (aiff, _d) in enumerate(audio_parts):
        inputs += ["-i", aiff]
        delay = int(segs[i]["start"] * 1000)
        filters.append(f"[{i}:a]aresample=44100,aformat=channel_layouts=mono,adelay={delay}[a{i}]")
        labels.append(f"[a{i}]")
    vol = sample.get("volume_db", 0)
    filters.append("".join(labels) + f"amix=inputs={len(labels)}:normalize=0,volume={vol}dB,"
                   f"apad=whole_dur={total:.3f}[out]")
    wav = os.path.join(tmp, f"{sid}.wav")
    run(["ffmpeg", "-y", *inputs, "-filter_complex", ";".join(filters), "-map", "[out]",
         "-t", f"{total:.3f}", wav])

    # 3. Scene timing: a scene starts when its first line starts (first scene at 0)
    scene_starts = {}
    for s in segs:
        scene_starts.setdefault(s["scene"], s["start"])
    scene_starts[0] = 0.0
    order = sorted(scene_starts.items(), key=lambda kv: kv[1])
    clips = []
    for idx, (scene, start) in enumerate(order):
        end = order[idx + 1][1] if idx + 1 < len(order) else total
        top, bottom, title, sub, moving = sample["scenes"][scene]
        png = os.path.join(tmp, f"{sid}-scene{scene}.png")
        render_scene(png, (w, h), top, bottom, title, sub, sample.get("dim", False))
        frames = max(1, round((end - start) * FPS))
        clip = os.path.join(tmp, f"{sid}-clip{idx}.mp4")
        zoom = "min(zoom+0.0011,1.12)" if moving else "1.0"
        vf = (f"zoompan=z='{zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:"
              f"s={w}x{h}:fps={FPS},format=yuv420p")
        run(["ffmpeg", "-y", "-i", png, "-vf", vf, "-frames:v", str(frames), "-c:v", "libx264",
             "-preset", "veryfast", "-crf", "26", clip])
        clips.append(clip)

    listfile = os.path.join(tmp, f"{sid}-list.txt")
    with open(listfile, "w") as f:
        for c in clips:
            f.write(f"file '{c}'\n")
    video = os.path.join(tmp, f"{sid}-video.mp4")
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", listfile, "-c", "copy", video])

    out = os.path.join(OUT_MEDIA, f"{sid}.mp4")
    run(["ffmpeg", "-y", "-i", video, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy",
         "-c:a", "aac", "-b:a", "96k", "-shortest", "-movflags", "+faststart", out])
    poster = os.path.join(OUT_MEDIA, f"{sid}.jpg")
    run(["ffmpeg", "-y", "-ss", "1.0", "-i", out, "-frames:v", "1", "-vf", "scale=360:-2",
         "-q:v", "5", poster])

    langs = sorted({s["lang"] for s in segs})
    tr_langs = sorted({k for s in segs for k in s["translations"].keys()})
    return {
        "id": sid,
        "title": sample["title"],
        "video": f"samples/{sid}.mp4",
        "poster": f"samples/{sid}.jpg",
        "duration": round(duration(out), 3),
        "width": w,
        "height": h,
        "spokenLanguages": langs,
        "translationLanguages": [l for l in tr_langs],
        "segments": [{k: v for k, v in s.items() if k != "scene"} for s in segs],
    }


def main():
    os.makedirs(OUT_MEDIA, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="reelscope-")
    try:
        manifest = [build(s, tmp) for s in SAMPLES]
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    with open(OUT_DATA, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    for m in manifest:
        print(f"{m['id']}: {m['duration']}s, {len(m['segments'])} segments")


if __name__ == "__main__":
    main()
