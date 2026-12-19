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
img = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(img)
f_big = ImageFont.truetype(FB, 230); f_mid = ImageFont.truetype(FB, 78); f_sm = ImageFont.truetype(FR, 56)
def center(text, y, font, fill):
    w = d.textlength(text, font=font); d.text(((W - w) / 2, y), text, font=font, fill=fill)
we, book = 'We', 'Book'
tw = d.textlength(we, font=f_big) + d.textlength(book, font=f_big); x = (W - tw) / 2
d.text((x, 190), we, font=f_big, fill=ACC); d.text((x + d.textlength(we, font=f_big), 190), book, font=f_big, fill=INK)
center('Prenota l\'auletta WePhysics', 480, f_mid, INK)
side = 1150; qrr = qr.resize((side, side), Image.NEAREST); img.paste(qrr, ((W - side) // 2, 680))
center('Inquadra con la fotocamera', 1900, f_sm, (107, 111, 122))
center('Vedi in tempo reale quando è libera,', 2040, f_sm, INK)
center('prenoti in 10 secondi.', 2120, f_sm, INK)
center(URL.replace('https://', '').rstrip('/'), 2290, f_sm, ACC)
img.save('webook-cartello-A5.png', dpi=(300, 300))
print('ok', URL)
