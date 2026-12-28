"""Maakt de bedankkaartjes (A6 staand, 3 mm afloop). Nodig: pillow numpy pypdf, node + playwright."""
import base64, io, pathlib, subprocess, sys
import numpy as np
from PIL import Image
from pypdf import PdfReader, PdfWriter
from pypdf.generic import RectangleObject

HERE = pathlib.Path(__file__).resolve().parent
OUT, ROOT = HERE.parent, HERE.parents[2]
WORK = pathlib.Path(sys.argv[1]).resolve()
WINE, CREAM = "#590000", "#F5F1E8"

TEXT = {
 "nl": dict(to="Beste", head="Bedankt voor je bestelling.",
   body="Dat je voor Doxa Essence kiest,<br>betekent veel voor me.<br>Ik heb je bestelling zelf ingepakt.<br><br>Ik ben benieuwd wat je van de geur vindt.<br>Laat het me gerust weten.", sign="Groet,"),
 "en": dict(to="Dear", head="Thank you for your order.",
   body="It means a lot to me<br>that you chose Doxa Essence.<br>I packed your order myself.<br><br>I’d like to hear what you think of the scent.<br>Feel free to let me know.", sign="Regards,"),
}

def logo(color):
    """Het originele logo, vergroot en licht verscherpt, met transparante achtergrond."""
    im = Image.open(ROOT/"public/brand/doxa-logo.png").convert("L").crop((240,200,812,426))
    im = im.resize((im.width*6, im.height*6), Image.BICUBIC)
    a = np.clip((np.asarray(im, float)-27)/(238-27), 0, 1)      # 0 = bordeaux, 1 = creme
    a = np.clip((a-.42)*2.2+.5, 0, 1)
    rgba = Image.new("RGBA", im.size, color)
    rgba.putalpha(Image.fromarray((a*255).astype("uint8")))
    buf = io.BytesIO(); rgba.save(buf, "PNG")
    return f'<img class="logo" src="data:image/png;base64,{base64.b64encode(buf.getvalue()).decode()}">'

# Druppelkruis, nagetekend van het aangeleverde beeld; oorsprong = midden van de drie bovenste druppels
DROP = "M0-96C24-159.6 84-209.9 84-281.2C84-311.7 66.6-363 0-363C-66.6-363-84-311.7-84-281.2C-84-209.9-24-159.6 0-96Z"
def symbol():
    parts = "".join(f'<path transform="{t}" d="{DROP}"/>' for t in ("", "rotate(90)", "rotate(-90)", "translate(0 160) rotate(180)"))
    return f'<svg class="symbol" viewBox="-363 -373 746 906" fill="{WINE}">{parts}</svg>'

f = lambda n: base64.b64encode((HERE/n).read_bytes()).decode()
CSS = f"""
@font-face{{font-family:B;src:url(data:font/woff2;base64,{f('baskervville-latin-400-normal.woff2')})}}
@page{{size:111mm 154mm;margin:0}}*{{box-sizing:border-box;margin:0}}
body{{font-family:B;-webkit-print-color-adjust:exact}}
.p{{width:111mm;height:154mm;position:relative;overflow:hidden;break-after:page;text-align:center}}.p:last-child{{break-after:auto}}
.p>*{{position:absolute}}
.front{{background:{WINE};color:{CREAM}}}.back{{background:{CREAM};color:{WINE};text-align:left}}
.front .logo{{width:64mm;left:23.5mm;top:64mm}}
.back>*{{left:15mm}}
.line{{display:flex;align-items:flex-end;gap:3mm;width:81mm;font:15pt/1 B}}
.line i{{flex:1;border-bottom:.25mm solid {WINE};margin-bottom:.8mm}}
.to{{top:24mm}}.back h2{{font:400 16.5pt/1.3 B;top:42mm;white-space:nowrap}}
.back p{{font:10.5pt/1.65 B;top:54mm;white-space:nowrap}}.sign{{top:111mm}}
.brand{{top:125mm;display:flex;align-items:center;gap:5mm;font:14pt/1 B;letter-spacing:.16em;white-space:nowrap}}
.symbol{{height:17.4mm;display:block;overflow:visible}}
"""
def html(t):
    return f"""<!doctype html><meta charset=utf-8><style>{CSS}</style>
<section class="p front">{logo(CREAM)}</section>
<section class="p back"><div class="line to">{t['to']}<i></i></div>
<h2>{t['head']}</h2><p>{t['body']}</p><div class="line sign">{t['sign']}<i></i></div><div class="brand">{symbol()}<span>DOXA ESSENCE</span></div></section>"""

for k, t in TEXT.items():
    (WORK/f"{k}.html").write_text(html(t))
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
