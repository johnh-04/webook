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

## Provarlo in locale
```
mysql -u root -p -e "CREATE DATABASE webook" && mysql -u root -p webook < api/schema.sql
MYSQLUSER=root MYSQLPASSWORD=... php -S localhost:8080
```
