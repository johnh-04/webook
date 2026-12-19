# Rigenera il QR e il cartello stampabile: python3 make_qr.py https://tuo-indirizzo/
import sys, qrcode
from PIL import Image, ImageDraw, ImageFont
URL = sys.argv[1] if len(sys.argv) > 1 else 'https://johnh-04.github.io/webook/'
INK, ACC, BG = (21, 23, 28), (47, 84, 235), (255, 255, 255)
FB = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'; FR = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'

q = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=20, border=2)
q.add_data(URL); q.make(fit=True)
qr = q.make_image(fill_color=INK, back_color=BG).convert('RGB')
qr.save('webook-qr.png')

# cartello A5 verticale (1748x2480 px = A5 a 300 dpi)
W, H = 1748, 2480
MUTED, SOFT = (107, 111, 122), (232, 237, 255)
img = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(img)
f_big = ImageFont.truetype(FB, 200); f_mid = ImageFont.truetype(FB, 70); f_sm = ImageFont.truetype(FR, 50)
f_h = ImageFont.truetype(FB, 52); f_step = ImageFont.truetype(FR, 44); f_stepb = ImageFont.truetype(FB, 44)
def center(text, y, font, fill):
    w = d.textlength(text, font=font); d.text(((W - w) / 2, y), text, font=font, fill=fill)
we, book = 'We', 'Book'
tw = d.textlength(we, font=f_big) + d.textlength(book, font=f_big); x = (W - tw) / 2
d.text((x, 120), we, font=f_big, fill=ACC); d.text((x + d.textlength(we, font=f_big), 120), book, font=f_big, fill=INK)
center("Prenota l'auletta WePhysics", 380, f_mid, INK)
side = 900; img.paste(qr.resize((side, side), Image.NEAREST), ((W - side) // 2, 520))
center('Inquadra con la fotocamera', 1440, f_sm, MUTED)
center(URL.replace('https://', '').rstrip('/'), 1510, f_sm, ACC)

# riquadro istruzioni "mettila come app"
bx0, by0, bx1, by1 = 120, 1640, W - 120, 2380
d.rounded_rectangle([bx0, by0, bx1, by1], radius=48, fill=SOFT)
center('Mettila sul telefono come un\'app', by0 + 50, f_h, INK)
def steps(x, y, title, lines):
    d.text((x, y), title, font=f_stepb, fill=ACC); y += 72
    for i, (bold, rest) in enumerate(lines, 1):
        d.text((x, y), f'{i}. ', font=f_step, fill=INK); xx = x + d.textlength(f'{i}. ', font=f_step)
        d.text((xx, y), bold, font=f_stepb, fill=INK); xx += d.textlength(bold, font=f_stepb)
        d.text((xx, y), rest, font=f_step, fill=INK); y += 64
    return y
y = by0 + 150
y = steps(bx0 + 70, y, 'iPhone (Chrome o Safari)', [('Condividi ', '(quadrato con freccia ↑)'), ('Aggiungi alla schermata Home', ''), ('Aggiungi', ' in alto a destra')])
y += 30
steps(bx0 + 70, y, 'Android (Chrome)', [('Menu ⋮ ', 'in alto a destra'), ('Aggiungi a schermata Home', ''), ('Installa', '')])
img.save('webook-cartello-A5.png', dpi=(300, 300))
print('ok', URL)
