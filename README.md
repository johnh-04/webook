# WeBook 📅
Prenotazione dell'auletta **WePhysics** (Dipartimento di Fisica, UniBa): calendario in tempo reale, blocchi da 30 minuti, avviso automatico a chi ha le chiavi.

HTML · CSS · JavaScript (niente librerie) · PHP · MySQL

## Com'è fatto
```
index.html            app (calendario, prenotazione, le mie prenotazioni)
admin.html            area chiavi: chi ha le chiavi, richieste di apertura, prova avvisi
config.js             indirizzo dell'API
assets/style.css      stile (chiaro/scuro automatico, mobile first)
assets/app.js         logica: aggiornamento ogni 5 s, prenota, cancella, "apro io"
manifest.webmanifest  + sw.js + icons/  → installabile come app sul telefono
api/index.php         tutta l'API in un file
api/schema.sql        tabelle MySQL (create da sole al primo avvio)
api/config.php        configurazione (legge le variabili di Railway)
Dockerfile            per Railway (PHP 8.3 + Apache)
qr/                   QR, cartello A5 da stampare, script per rigenerarli
```

## Regole già dentro
- Blocchi da 30 min, minimo 30 min, orari e giorni configurabili (default lun–ven 8:30–19:30).
- **Nessuna sovrapposizione possibile**: il controllo è sul server con un lock MySQL, quindi anche se due persone premono "Prenota" nello stesso istante passa solo la prima. Esempio: Mario 9–11, Luca prova 10–12 → "Occupata da Mario (9:00–11:00)".
- Nome e cognome obbligatori, niente orari passati, max 60 giorni avanti.
- Ogni telefono vede le novità degli altri entro 5 secondi (e subito quando si riapre l'app).
- Cancella solo chi ha prenotato (dallo stesso dispositivo) oppure chi ha il PIN.

## Chiavi
Chi prenota sceglie **"Ho le chiavi"** oppure **"Mi serve qualcuno che apra"**. Nel secondo caso:
1. parte un avviso a **tutti** quelli con le chiavi (Telegram, automatico);
2. chi prenota vede anche i bottoni "Scrivi a … su WhatsApp" e "Manda sul gruppo";
3. chi ha le chiavi apre la prenotazione e preme **"Ho le chiavi: apro io"** (con il PIN): tutti vedono "🔑 apre Mario".

## Messa online su Railway
Un solo servizio Railway serve sia l'app sia l'API (stesso indirizzo, niente problemi di CORS). Il codice sta su GitHub e Railway lo ripubblica a ogni push.

1. Carica la cartella in un repo GitHub (es. `johnh-04/webook`).
2. Su Railway: **New Project → Deploy from GitHub repo →** scegli `webook`. Usa il `Dockerfile` da solo.
3. Nello stesso progetto: **+ Create → Database → MySQL**.
4. Nel servizio `webook` → **Variables**, aggiungi:
   ```
   MYSQLHOST=${{MySQL.MYSQLHOST}}
   MYSQLPORT=${{MySQL.MYSQLPORT}}
   MYSQLDATABASE=${{MySQL.MYSQLDATABASE}}
   MYSQLUSER=${{MySQL.MYSQLUSER}}
   MYSQLPASSWORD=${{MySQL.MYSQLPASSWORD}}
   ADMIN_PIN=un-pin-a-tua-scelta
   APP_URL=https://<il-tuo-dominio>/
   TELEGRAM_BOT_TOKEN=...          (facoltativo, vedi sotto)
   TELEGRAM_CHAT_IDS=-100123...    (facoltativo, più id separati da virgola)
   ```
5. **Settings → Networking → Generate Domain** (o aggiungi un dominio tuo, es. `webook.gpmartello.com`). Rimetti quell'indirizzo in `APP_URL`.
6. Apri il sito: le tabelle si creano da sole alla prima visita. Poi vai su `/admin.html`, entra col PIN e aggiungi chi ha le chiavi.

`config.js` resta `'api/'`. Password e PIN stanno solo nelle Variables di Railway, mai su GitHub.
Orari e giorni dell'aula si cambiano in `api/config.php` (`open_min`, `close_min`, `open_days`).

## Avvisi Telegram (gratis)
1. Su Telegram scrivi a **@BotFather** → `/newbot` → copia il token.
2. Crea un gruppo "WePhysics chiavi" con chi ha le chiavi e aggiungi il bot.
3. Scrivi un messaggio nel gruppo, poi apri `https://api.telegram.org/bot<TOKEN>/getUpdates` e copia il `chat.id` (numero negativo).
4. Mettili in `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_IDS` su Railway.
5. Dall'area chiavi premi "Manda messaggio di prova".

Un solo messaggio arriva a tutti, con il link per dire "apro io". Su Railway l'email di PHP (`mail()`) non funziona: per questo Telegram, più i bottoni WhatsApp con il messaggio già scritto.

## QR
Quando hai l'indirizzo definitivo: `pip install qrcode pillow` poi `python3 qr/make_qr.py https://indirizzo-giusto/` (crea `webook-qr.png` e il cartello A5).

## Provarlo in locale
```
mysql -u root -p -e "CREATE DATABASE webook" && mysql -u root -p webook < api/schema.sql
MYSQLUSER=root MYSQLPASSWORD=... php -S localhost:8080
```
