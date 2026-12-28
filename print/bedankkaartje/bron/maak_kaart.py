"""Maakt de bedankkaartjes (A6 staand, 3 mm afloop). Nodig: pillow numpy potracer pypdf, node + playwright."""
import base64, pathlib, subprocess, sys
import numpy as np, potrace
from PIL import Image, ImageFilter, ImageOps
from pypdf import PdfReader, PdfWriter
from pypdf.generic import RectangleObject

HERE = pathlib.Path(__file__).resolve().parent
OUT, ROOT = HERE.parent, HERE.parents[2]
WORK = pathlib.Path(sys.argv[1]).resolve()
WINE, CREAM = "#590000", "#F5F1E8"

TEXT = {
 "nl": dict(front="Dank je wel", to="Voor", head="Wat fijn dat je<br>voor Doxa hebt gekozen.",
   body="Ik heb je bestelling met zorg ingepakt<br>en hoop dat deze geur een mooi deel<br>van jouw verhaal wordt.", sign="Liefs,"),
 "en": dict(front="Thank you", to="For", head="I’m so glad<br>you chose Doxa.",
   body="I packed your order with care,<br>and I hope this scent becomes<br>a beautiful part of your story.", sign="With love,"),
}

def logo():
    im = Image.open(ROOT/"public/brand/doxa-logo.png").convert("L").crop((240,200,812,426))
    k = 4
    im = im.resize((im.width*k, im.height*k), Image.LANCZOS)
    d = ""
    for c in potrace.Bitmap(np.array(im) < 130).trace(turdsize=20):
        p = lambda q: f"{q.x/k:.2f} {q.y/k:.2f}"
        d += "M"+p(c.start_point)
        for s in c.segments:
            d += f"L{p(s.c)}L{p(s.end_point)}" if s.is_corner else f"C{p(s.c1)} {p(s.c2)} {p(s.end_point)}"
        d += "Z"
    return f'<svg class="logo" viewBox="0 0 572 226"><path fill="currentColor" fill-rule="evenodd" d="{d}"/></svg>'

def engraving(w=77, h=79, pitch=.5, step=.25):
    """Zet het landschap van de Genesis-doos om in lijnen van wisselende dikte."""
    im = Image.open(ROOT/"public/images/genesis-packshot-v2.png").convert("L")
    nx, ny = int(w/step)+1, int(h/pitch)
    im = im.transform((nx*2, ny*4), Image.QUAD, (685,486, 685,840, 1038,857, 1038,499), Image.BICUBIC)
    im = ImageOps.autocontrast(im.filter(ImageFilter.UnsharpMask(5, 90, 0)), cutoff=1).resize((nx, ny), Image.LANCZOS)
    t = (np.asarray(im)/255)**1.15
    th = np.where(t < .1, 0, .05 + t*.40)
    d = ""
    for r in range(ny):
        y, x = (r+.5)*pitch, 0
        while x < nx:
            if th[r,x] == 0: x += 1; continue
            e = x
            while e < nx and th[r,e] > 0: e += 1
            if e-x > 2:
                up = [f"{i*step:.2f} {y-th[r,i]/2:.3f}" for i in range(x,e)]
                dn = [f"{i*step:.2f} {y+th[r,i]/2:.3f}" for i in range(e-1,x-1,-1)]
                d += "M"+"L".join(up+dn)+"Z"
            x = e
    arch = f"M0 {h}V{w/2}A{w/2} {w/2} 0 0 1 {w} {w/2}V{h}Z"
    return (f'<svg class="art" viewBox="-2 -2 {w+4} {h+4}"><clipPath id="a"><path d="{arch}"/></clipPath>'
            f'<path clip-path="url(#a)" fill="{CREAM}" d="{d}"/>'
            f'<path d="M-1.4 {h+1.4}V{w/2}A{w/2+1.4} {w/2+1.4} 0 0 1 {w+1.4} {w/2}V{h+1.4}Z" fill="none" stroke="{CREAM}" stroke-width=".25"/></svg>')

f = lambda n: base64.b64encode((HERE/n).read_bytes()).decode()
CSS = f"""
@font-face{{font-family:B;src:url(data:font/woff2;base64,{f('baskervville-latin-400-normal.woff2')})}}
@font-face{{font-family:B;font-style:italic;src:url(data:font/woff2;base64,{f('baskervville-latin-400-italic.woff2')})}}
@page{{size:111mm 154mm;margin:0}}*{{box-sizing:border-box;margin:0}}
body{{font-family:B;-webkit-print-color-adjust:exact}}
.p{{width:111mm;height:154mm;position:relative;overflow:hidden;break-after:page;text-align:center}}.p:last-child{{break-after:auto}}
.p>*{{position:absolute;left:0;right:0;margin:auto}}
.front{{background:{WINE};color:{CREAM}}}.back{{background:{CREAM};color:{WINE}}}
.front .logo{{width:31mm;top:13mm}}
.art{{width:81mm;top:31mm}}
.front h1{{font:italic 400 35pt/1 B;top:125mm}}
.frame{{inset:9mm;border:.3mm solid {WINE}}}
.line{{display:flex;align-items:flex-end;gap:3mm;width:73mm;font:italic 15pt/1 B}}
.line i{{flex:1;border-bottom:.25mm solid {WINE};margin-bottom:.8mm}}
.to{{top:31mm}}.back h2{{font:400 17.5pt/1.3 B;top:49mm}}
.back p{{font:11pt/1.65 B;top:71mm}}.sign{{top:109mm}}
.back .logo{{width:27mm;top:126mm}}
"""
def html(t, L, A):
    return f"""<!doctype html><meta charset=utf-8><style>{CSS}</style>
<section class="p front">{L}{A}<h1>{t['front']}</h1></section>
<section class="p back"><div class="frame"></div><div class="line to">{t['to']}<i></i></div>
<h2>{t['head']}</h2><p>{t['body']}</p><div class="line sign">{t['sign']}<i></i></div>{L}</section>"""

L, A = logo(), engraving()
for k, t in TEXT.items():
    (WORK/f"{k}.html").write_text(html(t, L, A))
    subprocess.run(["node","-e","""const{chromium}=require('playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage();
await p.goto('file://'+process.argv[1]);await p.evaluate(()=>document.fonts.ready);await p.pdf({path:process.argv[2],preferCSSPageSize:true,printBackground:true});await b.close()})()""",
      str(WORK/f"{k}.html"), str(WORK/f"{k}.pdf")], check=True)
    w = PdfWriter(clone_from=PdfReader(WORK/f"{k}.pdf")); assert len(w.pages) == 2
    mm = 72/25.4
    for p in w.pages:
        top = float(p.mediabox.top)  # Chromium rondt de pagina naar boven af; exact bijsnijden
        box = lambda m: RectangleObject((m*mm, top-(154-m)*mm, (111-m)*mm, top-m*mm))
        p.mediabox = p.cropbox = p.bleedbox = box(0); p.trimbox = box(3)
    w.write(OUT/f"doxa-bedankkaartje-{k}.pdf")
