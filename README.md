# WeBook 📅
Prenotazione dell'auletta **WePhysics** (Dipartimento di Fisica, UniBa): calendario in tempo reale, blocchi da 30 minuti, utenti senza password, avviso su WhatsApp a chi ha le chiavi.

HTML · CSS · JavaScript (niente librerie) · PHP · MySQL

## Com'è fatto
```
index.html            app: password WeRoom, accesso, registrazione, calendario, utenti
admin.html            vecchio indirizzo, porta alla lista utenti
config.js             indirizzo dell'API
assets/style.css      stile (chiaro/scuro automatico, mobile first)
assets/app.js         logica: aggiornamento ogni 5 s, prenota, cancella, "apro io", gatto
manifest.webmanifest  + sw.js + img/  → installabile come app sul telefono
api/index.php         tutta l'API in un file
api/schema.sql        tabelle MySQL (create da sole al primo avvio)
api/config.php        configurazione (legge le variabili di Railway)
Dockerfile            per Railway (PHP 8.3 + Apache)
qr/                   QR, cartello A5 da stampare, script per rigenerarli
```

## Come funziona
- **WeRoom**: per vedere qualsiasi cosa serve la password del gruppo (controllata dal server, non solo dalla pagina).
- **Utenti senza password**: ci si registra una volta (nome e cognome sistemati in automatico, username unico) e si entra toccando il proprio nome.
- **Chiave**: chi la dichiara alla registrazione deve inserire il PIN e il numero WhatsApp, e il PIN serve anche per entrare in un account con la chiave (controllato dal server). Chi ha la chiave può dire "apro io", cancellare qualsiasi prenotazione e rimuovere utenti.
- **Storico**: chi ha la chiave vede dal profilo gli ultimi 7 giorni (chi ha prenotato, chi ha aperto, chi ha cancellato cosa). Le prenotazioni più vecchie di 7 giorni si cancellano da sole dal database.
- **Prenotazioni**: solo da collegati, niente sovrapposizioni (lock MySQL), niente modifica: si cancella e si rifà.

## Variabili su Railway
```
MYSQLHOST / MYSQLPORT / MYSQLDATABASE / MYSQLUSER / MYSQLPASSWORD   → dal servizio MySQL
SITE_PASSWORD        password della WeRoom (obbligatoria)
ADMIN_PIN            PIN per registrarsi come "ho la chiave"
APP_URL              https://webook.gpmartello.com/
```
Le password stanno solo su Railway, mai nella repo (che è pubblica).

## Provarlo in locale
```
mysql -u root -p -e "CREATE DATABASE webook" && mysql -u root -p webook < api/schema.sql
SITE_PASSWORD=prova MYSQLUSER=root MYSQLPASSWORD=... php -S localhost:8080
```
