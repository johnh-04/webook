<?php
// WeBook — configurazione.
// Su Railway i valori arrivano dalle variabili d'ambiente (scheda "Variables" del servizio).
// In locale puoi lasciare i default o esportare le stesse variabili.
$env = fn($k, $d = '') => (getenv($k) !== false && getenv($k) !== '') ? getenv($k) : $d;

return [
  // --- Database (Railway: variabili del servizio MySQL) ---
  'db_host' => $env('MYSQLHOST', '127.0.0.1'),
  'db_port' => $env('MYSQLPORT', '3306'),
  'db_name' => $env('MYSQLDATABASE', 'webook'),
  'db_user' => $env('MYSQLUSER', 'webook'),
  'db_pass' => $env('MYSQLPASSWORD', ''),

  // --- PIN per area chiavi e "apro io" ---
  'admin_pin' => $env('ADMIN_PIN', '2468'),

  // --- Da dove può essere chiamata l'API ('*' va bene) ---
  'allowed_origin' => $env('ALLOWED_ORIGIN', '*'),

  // --- Indirizzo pubblico dell'app (finisce nei messaggi di avviso) ---
  'app_url' => $env('APP_URL', 'http://localhost:8080/'),

  // --- Orari e regole dell'aula ---
  'room_name'      => $env('ROOM_NAME', 'Auletta WePhysics'),
  'open_min'       => 8 * 60 + 30,      // apre alle 8:30
  'close_min'      => 19 * 60 + 30,     // chiude alle 19:30
  'slot_min'       => 30,               // blocchi da mezz'ora
  'open_days'      => [1, 2, 3, 4, 5],  // 1 = lunedì ... 7 = domenica
  'max_days_ahead' => 60,
  'max_minutes'    => 0,                // durata massima (0 = nessun limite)
  'timezone'       => 'Europe/Rome',

  // --- Avvisi Telegram a chi ha le chiavi ---
  'telegram_bot_token' => $env('TELEGRAM_BOT_TOKEN'),
  'telegram_chat_ids'  => array_filter(array_map('trim', explode(',', $env('TELEGRAM_CHAT_IDS')))),

  // --- Email (su Railway mail() non è disponibile: usa Telegram) ---
  'mail_enabled' => $env('MAIL_ENABLED', '0') === '1',
  'mail_from'    => $env('MAIL_FROM', 'webook@example.com'),
];
