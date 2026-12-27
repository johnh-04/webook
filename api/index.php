<?php
/**
 * WeBook — API (un solo file, niente framework)
 *
 * Ogni richiesta (tranne "enter") deve avere l'intestazione X-WeRoom con il codice
 * ottenuto inserendo la password della WeRoom.
 *
 * POST enter      {password}                         → {key} da mandare in X-WeRoom
 * GET  config                                        → orari e regole
 * GET  data       &from=Y-m-d&to=Y-m-d               → prenotazioni + utenti
 * POST login      {user_id, pin}                     → solo per chi ha la chiave: {key_token}
 * POST register   {full_name, username, has_key, pin, phone}
 *
 * Chi ha la chiave manda in ogni richiesta anche key_token (ottenuto col PIN):
 * senza, il server non lo fa agire con il suo account.
 * POST update_me  {user_id, has_key, pin, phone}
 * POST delete_user{user_id, id}                      → se stesso, o chi ha la chiave
 * POST create     {user_id, day, start, end, needs_key, note}
 * POST cancel     {user_id, id}                      → propria, o chi ha la chiave
 * POST claim      {user_id, id}                      → "apro io" (solo chi ha la chiave)
 * POST unclaim    {user_id, id}
 * POST history    {user_id}                          → ultimi 7 giorni, cancellate comprese (solo chi ha la chiave)
 */

$CFG = require __DIR__ . '/config.php';
date_default_timezone_set($CFG['timezone'] ?? 'Europe/Rome');

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: ' . ($CFG['allowed_origin'] ?? '*'));
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-WeRoom');
header('Cache-Control: no-store');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

function out($data, $code = 200) { http_response_code($code); echo json_encode($data, JSON_UNESCAPED_UNICODE); exit; }
function fail($msg, $code = 400, $extra = []) { out(['error' => $msg] + $extra, $code); }

/* ---------- database ---------- */
function db() {
  global $CFG; static $pdo = null;
  if ($pdo) return $pdo;
  try {
    $pdo = new PDO("mysql:host={$CFG['db_host']};port={$CFG['db_port']};dbname={$CFG['db_name']};charset=utf8mb4", $CFG['db_user'], $CFG['db_pass'], [
      PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec("SET time_zone = '" . date('P') . "'");   // NOW() e date di creazione in ora italiana
    // Primo avvio o versione vecchia (senza utenti): crea le tabelle da schema.sql
    if (!$pdo->query("SHOW TABLES LIKE 'users'")->fetch()) {
      $pdo->exec('DROP TABLE IF EXISTS bookings, keyholders');
      $sql = preg_replace('/^--.*$/m', '', file_get_contents(__DIR__ . '/schema.sql'));
      foreach (array_filter(array_map('trim', explode(';', $sql))) as $q) $pdo->exec($q);
    }
    // Aggiornamento: storico (le cancellate restano segnate invece di sparire)
    if (!$pdo->query("SHOW COLUMNS FROM bookings LIKE 'cancelled_at'")->fetch()) {
      $pdo->exec('ALTER TABLE bookings ADD cancelled_at DATETIME NULL AFTER note, ADD cancelled_by VARCHAR(80) NULL AFTER cancelled_at');
    }
  } catch (Exception $e) { fail('Database non raggiungibile', 500); }
  return $pdo;
}

function input() {
  static $in = null;
  if ($in === null) { $in = json_decode(file_get_contents('php://input'), true); if (!is_array($in)) $in = $_POST; }
  return $in;
}
function clean($s, $max) { return mb_substr(trim(preg_replace('/\s+/u', ' ', (string)$s)), 0, $max); }
function hm($m) { return intdiv($m, 60) . ':' . str_pad($m % 60, 2, '0', STR_PAD_LEFT); }
function day_it($day) {
  $g = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  $t = strtotime($day); return $g[(int)date('w', $t)] . ' ' . date('j/n', $t);
}
// "mario de SANTIS" → "Mario De Santis", "d'amico" → "D'Amico"
function norm_name($s) {
  $s = mb_strtolower(clean($s, 80));
  return preg_replace_callback("/(^|[\s'’\-])(\p{L})/u", fn($m) => $m[1] . mb_strtoupper($m[2]), $s);
}
function norm_phone($s) { $p = preg_replace('/\D/', '', (string)$s); if (strlen($p) === 10 && $p[0] === '3') $p = '39' . $p; return $p; }

/* ---------- password della WeRoom ---------- */
function room_key() { global $CFG; return hash_hmac('sha256', 'weroom-v1', $CFG['site_password']); }
function check_room() {
  global $CFG;
  if ($CFG['site_password'] === '') fail('Manca la variabile SITE_PASSWORD su Railway', 503, ['gate' => true]);
  if (!hash_equals(room_key(), (string)($_SERVER['HTTP_X_WEROOM'] ?? ''))) fail('Serve la password della WeRoom', 401, ['gate' => true]);
}

/* ---------- utenti ---------- */
function user_by_id($id) {
  $st = db()->prepare('SELECT * FROM users WHERE id = ?'); $st->execute([(int)$id]); return $st->fetch() ?: null;
}
// codice che dimostra di aver messo il PIN per questo account (cambia se cambia ADMIN_PIN)
function key_token($id) { global $CFG; return hash_hmac('sha256', 'key:' . (int)$id, (string)$CFG['admin_pin']); }
function me() {
  $u = user_by_id(input()['user_id'] ?? 0);
  if (!$u) fail('Accedi prima di continuare', 401, ['login' => true]);
  if ($u['has_key'] && !hash_equals(key_token($u['id']), (string)(input()['key_token'] ?? ''))) fail('Per questo account serve il PIN della chiave', 401, ['login' => true]);
  return $u;
}
function me_with_key() { $u = me(); if (!$u['has_key']) fail('Solo chi ha la chiave può farlo', 403); return $u; }
function public_user($u) {
  return ['id' => (int)$u['id'], 'username' => $u['username'], 'name' => $u['full_name'], 'has_key' => (bool)$u['has_key'],
          'phone' => $u['has_key'] ? (string)$u['phone'] : ''];
}
function public_booking($b) {
  return ['id' => (int)$b['id'], 'day' => $b['day'], 'start' => (int)$b['start_min'], 'end' => (int)$b['end_min'],
          'user_id' => (int)$b['user_id'], 'name' => $b['name'], 'needs_key' => (bool)$b['needs_key'],
          'claimed_by' => $b['claimed_by'], 'claimed_by_id' => $b['claimed_by_id'] ? (int)$b['claimed_by_id'] : null, 'note' => $b['note']];
}

/* ---------- storico: si tengono solo gli ultimi 7 giorni ---------- */
const HISTORY_DAYS = 7;
function purge_old() {
  global $today;
  db()->prepare('DELETE FROM bookings WHERE day < ?')->execute([date('Y-m-d', strtotime("$today -" . HISTORY_DAYS . ' days'))]);
}

/* ---------- router ---------- */
$action = $_GET['action'] ?? '';
$now = new DateTime(); $today = $now->format('Y-m-d');
$nowMin = (int)$now->format('G') * 60 + (int)$now->format('i');

if ($action === 'enter') {
  if ($CFG['site_password'] === '') fail('Manca la variabile SITE_PASSWORD su Railway', 503);
  if (!hash_equals($CFG['site_password'], (string)(input()['password'] ?? ''))) { sleep(1); fail('Password sbagliata', 401); }
  out(['ok' => true, 'key' => room_key()]);
}
check_room();

switch ($action) {

case 'config':
  out(['room_name' => $CFG['room_name'], 'open' => $CFG['open_min'], 'close' => $CFG['close_min'], 'slot' => $CFG['slot_min'],
       'open_days' => $CFG['open_days'], 'max_days_ahead' => $CFG['max_days_ahead'], 'max_minutes' => $CFG['max_minutes'],
       'today' => $today, 'now' => $nowMin]);

case 'data':
  purge_old();
  $from = $_GET['from'] ?? $today; $to = $_GET['to'] ?? $from;
  if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $from) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) fail('Date non valide');
  $st = db()->prepare('SELECT * FROM bookings WHERE day BETWEEN ? AND ? AND cancelled_at IS NULL ORDER BY day, start_min'); $st->execute([$from, $to]);
  $users = db()->query('SELECT * FROM users ORDER BY full_name')->fetchAll();
  out(['today' => $today, 'now' => $nowMin, 'bookings' => array_map('public_booking', $st->fetchAll()), 'users' => array_map('public_user', $users)]);

case 'login':
  $in = input(); $u = user_by_id($in['user_id'] ?? 0);
  if (!$u) fail('Utente non trovato', 404);
  if (!$u['has_key']) out(['ok' => true, 'key_token' => '']);
  if ((string)($in['pin'] ?? '') !== (string)$CFG['admin_pin']) { sleep(1); fail('PIN sbagliato', 403); }
  out(['ok' => true, 'key_token' => key_token($u['id'])]);

case 'register':
  $in = input();
  $name = norm_name($in['full_name'] ?? '');
  $user = strtolower(clean($in['username'] ?? '', 20));
  $hasKey = !empty($in['has_key']);
  $phone = norm_phone($in['phone'] ?? '');
  if (count(preg_split('/\s+/u', $name)) < 2 || mb_strlen($name) < 4) fail('Scrivi nome e cognome');
  if (!preg_match('/^[a-z0-9][a-z0-9._]{1,18}[a-z0-9]$/', $user)) fail('Username: 3-20 caratteri tra lettere minuscole, numeri, punto e _');
  if ($hasKey && (string)($in['pin'] ?? '') !== (string)$CFG['admin_pin']) fail('PIN della chiave sbagliato', 403);
  if ($hasKey && strlen($phone) < 8) fail('Chi ha la chiave mette il numero WhatsApp, così chi prenota può scrivergli');
  try {
    db()->prepare('INSERT INTO users (username, full_name, has_key, phone) VALUES (?,?,?,?)')->execute([$user, $name, $hasKey ? 1 : 0, $hasKey ? $phone : null]);
  } catch (PDOException $e) { fail("Lo username \"$user\" è già preso", 409); }
  $nu = user_by_id(db()->lastInsertId());
  out(['ok' => true, 'user' => public_user($nu), 'key_token' => $nu['has_key'] ? key_token($nu['id']) : '']);

case 'update_me':
  $u = me(); $in = input();
  $hasKey = !empty($in['has_key']); $phone = norm_phone($in['phone'] ?? '');
  if ($hasKey && !$u['has_key'] && (string)($in['pin'] ?? '') !== (string)$CFG['admin_pin']) fail('PIN della chiave sbagliato', 403);
  if ($hasKey && strlen($phone) < 8) fail('Metti il numero WhatsApp');
  db()->prepare('UPDATE users SET has_key = ?, phone = ? WHERE id = ?')->execute([$hasKey ? 1 : 0, $hasKey ? $phone : null, $u['id']]);
  out(['ok' => true, 'user' => public_user(user_by_id($u['id'])), 'key_token' => $hasKey ? key_token($u['id']) : '']);

case 'delete_user':
  $u = me(); $id = (int)(input()['id'] ?? 0);
  if ($id !== (int)$u['id'] && !$u['has_key']) fail('Puoi eliminare solo il tuo account', 403);
  db()->prepare('UPDATE bookings SET cancelled_at = NOW(), cancelled_by = ? WHERE user_id = ? AND day >= ? AND cancelled_at IS NULL')
      ->execute([$u['full_name'] . ' (account eliminato)', $id, $today]);
  db()->prepare('DELETE FROM users WHERE id = ?')->execute([$id]);
  out(['ok' => true]);

case 'create':
  $u = me(); $in = input();
  $day = $in['day'] ?? ''; $start = (int)($in['start'] ?? -1); $end = (int)($in['end'] ?? -1);
  $note = clean($in['note'] ?? '', 200);
  $needsKey = (!$u['has_key'] && !empty($in['needs_key'])) ? 1 : 0;
  $slot = $CFG['slot_min'];
  if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $day) || !strtotime($day)) fail('Giorno non valido');
  if ($start % $slot || $end % $slot) fail("Gli orari vanno a blocchi di $slot minuti");
  if ($start < $CFG['open_min'] || $end > $CFG['close_min'] || $end <= $start) fail('Orario fuori dall\'apertura dell\'aula');
  if ($CFG['max_minutes'] && $end - $start > $CFG['max_minutes']) fail('Prenotazione troppo lunga');
  if (!in_array((int)date('N', strtotime($day)), $CFG['open_days'])) fail('Quel giorno l\'aula non è prenotabile');
  if ($day < $today || ($day === $today && $end <= $nowMin)) fail('Quell\'orario è già passato');
  if ((strtotime($day) - strtotime($today)) / 86400 > $CFG['max_days_ahead']) fail('Troppo avanti nel tempo');

  // Lock: due persone che prenotano nello stesso istante non possono sovrapporsi
  $pdo = db(); $pdo->query("SELECT GET_LOCK('webook_booking', 5)");
  $st = $pdo->prepare('SELECT name, start_min, end_min FROM bookings WHERE day = ? AND start_min < ? AND end_min > ? AND cancelled_at IS NULL LIMIT 1');
  $st->execute([$day, $end, $start]); $c = $st->fetch();
  if (!$c) {
    $pdo->prepare('INSERT INTO bookings (day,start_min,end_min,user_id,name,needs_key,note) VALUES (?,?,?,?,?,?,?)')
        ->execute([$day, $start, $end, $u['id'], $u['full_name'], $needsKey, $note ?: null]);
    $id = (int)$pdo->lastInsertId();
  }
  $pdo->query("SELECT RELEASE_LOCK('webook_booking')");
  if ($c) fail("Occupata da {$c['name']} (" . hm($c['start_min']) . '–' . hm($c['end_min']) . ')', 409);

  out(['ok' => true, 'id' => $id]);

case 'cancel':
  $u = me(); $id = (int)(input()['id'] ?? 0);
  $st = db()->prepare('SELECT * FROM bookings WHERE id = ? AND cancelled_at IS NULL'); $st->execute([$id]);
  if (!$b = $st->fetch()) fail('Prenotazione non trovata', 404);
  if ((int)$b['user_id'] !== (int)$u['id'] && !$u['has_key']) fail('Puoi cancellare solo le tue prenotazioni', 403);
  db()->prepare('UPDATE bookings SET cancelled_at = NOW(), cancelled_by = ? WHERE id = ?')->execute([$u['full_name'], $id]);
  out(['ok' => true]);

case 'claim':
  $u = me_with_key();
  db()->prepare('UPDATE bookings SET claimed_by = ?, claimed_by_id = ? WHERE id = ? AND needs_key = 1')->execute([$u['full_name'], $u['id'], (int)(input()['id'] ?? 0)]);
  out(['ok' => true]);

case 'unclaim':
  me_with_key();
  db()->prepare('UPDATE bookings SET claimed_by = NULL, claimed_by_id = NULL WHERE id = ?')->execute([(int)(input()['id'] ?? 0)]);
  out(['ok' => true]);

case 'history':
  me_with_key(); purge_old();
  // giorni dell'ultima settimana + cancellazioni fatte nell'ultima settimana (anche di giorni futuri)
  $from = date('Y-m-d', strtotime("$today -" . HISTORY_DAYS . ' days'));
  $st = db()->prepare('SELECT * FROM bookings WHERE day BETWEEN ? AND ? OR (cancelled_at IS NOT NULL AND cancelled_at >= ?) ORDER BY day DESC, start_min DESC');
  $st->execute([$from, $today, $from]);
  out(['from' => date('Y-m-d', strtotime("$today -" . HISTORY_DAYS . ' days')), 'today' => $today, 'now' => $nowMin,
       'bookings' => array_map(fn($b) => public_booking($b) + ['cancelled_at' => $b['cancelled_at'], 'cancelled_by' => $b['cancelled_by'], 'created_at' => $b['created_at']], $st->fetchAll())]);

default:
  fail('Azione sconosciuta', 404);
}
