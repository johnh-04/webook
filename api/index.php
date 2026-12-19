<?php
/**
 * WeBook — API (un solo file, niente framework)
 *
 * GET  ?action=config                       → orari e regole
 * GET  ?action=bookings&from=Y-m-d&to=Y-m-d → prenotazioni nel periodo
 * POST ?action=create   {day,start,end,name,needs_key,note}
 * POST ?action=cancel   {id, token}  oppure {id, pin}
 * POST ?action=claim    {id, keyholder, pin}      → "apro io"
 * POST ?action=unclaim  {id, pin}
 * GET  ?action=keyholders_public            → nomi (+ telefono se show_phone) per i bottoni WhatsApp
 * POST ?action=admin_keyholders {pin}                     → lista completa
 * POST ?action=admin_save_keyholder {pin, id?, name, phone, email, telegram_chat_id, show_phone, active}
 * POST ?action=admin_delete_keyholder {pin, id}
 * POST ?action=admin_test_notify {pin}
 */

$CFG_FILE = __DIR__ . '/config.php';
$CFG = require $CFG_FILE;
date_default_timezone_set($CFG['timezone'] ?? 'Europe/Rome');

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: ' . ($CFG['allowed_origin'] ?? '*'));
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');
header('Cache-Control: no-store');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

function out($data, $code = 200) { http_response_code($code); echo json_encode($data, JSON_UNESCAPED_UNICODE); exit; }
function fail($msg, $code = 400) { out(['error' => $msg], $code); }

function db() {
  global $CFG; static $pdo = null;
  if ($pdo) return $pdo;
  try {
    $pdo = new PDO("mysql:host={$CFG['db_host']};port={$CFG['db_port']};dbname={$CFG['db_name']};charset=utf8mb4", $CFG['db_user'], $CFG['db_pass'], [
      PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
      PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    // Primo avvio: se le tabelle non ci sono, le crea da schema.sql
    if (!$pdo->query("SHOW TABLES LIKE 'bookings'")->fetch()) {
      foreach (array_filter(array_map('trim', explode(';', preg_replace('/^--.*$/m', '', file_get_contents(__DIR__ . '/schema.sql'))))) as $sql) $pdo->exec($sql);
    }
  } catch (Exception $e) { fail('Database non raggiungibile', 500); }
  return $pdo;
}

function input() {
  static $in = null;
  if ($in === null) { $in = json_decode(file_get_contents('php://input'), true); if (!is_array($in)) $in = $_POST; }
  return $in;
}
function clean($s, $max) { $s = trim(preg_replace('/\s+/u', ' ', (string)$s)); return mb_substr($s, 0, $max); }
function check_pin() { global $CFG; if ((string)(input()['pin'] ?? '') !== (string)$CFG['admin_pin']) fail('PIN errato', 403); }
function hm($m) { return intdiv($m, 60) . ':' . str_pad($m % 60, 2, '0', STR_PAD_LEFT); }
function day_it($day) {
  $g = ['domenica','lunedì','martedì','mercoledì','giovedì','venerdì','sabato'];
  $t = strtotime($day); return $g[(int)date('w', $t)] . ' ' . date('j/n', $t);
}
function public_booking($b) {
  return [
    'id' => (int)$b['id'], 'day' => $b['day'], 'start' => (int)$b['start_min'], 'end' => (int)$b['end_min'],
    'name' => $b['name'], 'needs_key' => (bool)$b['needs_key'], 'claimed_by' => $b['claimed_by'], 'note' => $b['note'],
  ];
}

/* ---------- avvisi a chi ha le chiavi ---------- */
function notify_keyholders($text) {
  global $CFG; $sent = [];
  // Telegram (gruppo o chat singole)
  $ids = $CFG['telegram_chat_ids'] ?? [];
  foreach (db()->query("SELECT telegram_chat_id FROM keyholders WHERE active=1 AND telegram_chat_id<>''") as $r) $ids[] = $r['telegram_chat_id'];
  $ids = array_unique(array_filter($ids));
  if (!empty($CFG['telegram_bot_token']) && $ids) {
    foreach ($ids as $chat) {
      $ch = curl_init("https://api.telegram.org/bot{$CFG['telegram_bot_token']}/sendMessage");
      curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 5,
        CURLOPT_POSTFIELDS => ['chat_id' => $chat, 'text' => $text, 'disable_web_page_preview' => 'true']]);
      $ok = curl_exec($ch); curl_close($ch);
      if ($ok) $sent[] = 'telegram';
    }
  }
  // Email
  if (!empty($CFG['mail_enabled'])) {
    $to = [];
    foreach (db()->query("SELECT email FROM keyholders WHERE active=1 AND email<>''") as $r) $to[] = $r['email'];
    if ($to) {
      $headers = "From: WeBook <{$CFG['mail_from']}>\r\nContent-Type: text/plain; charset=UTF-8";
      $subject = '=?UTF-8?B?' . base64_encode('WeBook · serve aprire l\'aula') . '?=';
      if (@mail(implode(',', $to), $subject, $text, $headers)) $sent[] = 'email';
    }
  }
  return array_values(array_unique($sent));
}

/* ---------- router ---------- */
$action = $_GET['action'] ?? '';
$now = new DateTime();
$today = $now->format('Y-m-d');
$nowMin = (int)$now->format('G') * 60 + (int)$now->format('i');

switch ($action) {

case 'config':
  out([
    'room_name' => $CFG['room_name'], 'open' => $CFG['open_min'], 'close' => $CFG['close_min'], 'slot' => $CFG['slot_min'],
    'open_days' => $CFG['open_days'], 'max_days_ahead' => $CFG['max_days_ahead'], 'max_minutes' => $CFG['max_minutes'],
    'today' => $today, 'now' => $nowMin,
  ]);

case 'bookings':
  $from = $_GET['from'] ?? $today; $to = $_GET['to'] ?? $from;
  if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $from) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) fail('Date non valide');
  $st = db()->prepare('SELECT * FROM bookings WHERE day BETWEEN ? AND ? ORDER BY day, start_min');
  $st->execute([$from, $to]);
  out(['today' => $today, 'now' => $nowMin, 'bookings' => array_map('public_booking', $st->fetchAll())]);

case 'create':
  $in = input();
  $day = $in['day'] ?? ''; $start = (int)($in['start'] ?? -1); $end = (int)($in['end'] ?? -1);
  $name = clean($in['name'] ?? '', 80); $note = clean($in['note'] ?? '', 200);
  $needsKey = !empty($in['needs_key']) ? 1 : 0;
  $slot = $CFG['slot_min'];

  if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $day) || !strtotime($day)) fail('Giorno non valido');
  if (mb_strlen($name) < 3 || !str_contains($name, ' ')) fail('Scrivi nome e cognome');
  if ($start % $slot || $end % $slot) fail("Gli orari vanno a blocchi di $slot minuti");
  if ($start < $CFG['open_min'] || $end > $CFG['close_min'] || $end <= $start) fail('Orario fuori dall\'apertura dell\'aula');
  if ($CFG['max_minutes'] && $end - $start > $CFG['max_minutes']) fail('Prenotazione troppo lunga');
  if (!in_array((int)date('N', strtotime($day)), $CFG['open_days'])) fail('Quel giorno l\'aula non è prenotabile');
  if ($day < $today || ($day === $today && $end <= $nowMin)) fail('Quell\'orario è già passato');
  if ((strtotime($day) - strtotime($today)) / 86400 > $CFG['max_days_ahead']) fail('Troppo avanti nel tempo');

  // Lock: due persone che prenotano nello stesso istante non possono sovrapporsi
  $pdo = db();
  $pdo->query("SELECT GET_LOCK('webook_booking', 5)");
  $st = $pdo->prepare('SELECT name, start_min, end_min FROM bookings WHERE day = ? AND start_min < ? AND end_min > ? LIMIT 1');
  $st->execute([$day, $end, $start]);
  $c = $st->fetch();
  if (!$c) {
    $token = bin2hex(random_bytes(16));
    $pdo->prepare('INSERT INTO bookings (day,start_min,end_min,name,needs_key,note,token) VALUES (?,?,?,?,?,?,?)')
        ->execute([$day, $start, $end, $name, $needsKey, $note ?: null, $token]);
    $id = (int)$pdo->lastInsertId();
  }
  $pdo->query("SELECT RELEASE_LOCK('webook_booking')");
  if ($c) fail("Occupata da {$c['name']} (" . hm($c['start_min']) . '–' . hm($c['end_min']) . ')', 409);

  $notified = [];
  if ($needsKey) {
    $msg = "🔑 WeBook — serve aprire l'aula\n\n$name ha prenotato " . day_it($day) . ', ' . hm($start) . '–' . hm($end)
         . " e non ha le chiavi.\n" . ($note ? "Nota: $note\n" : '')
         . "\nChi può aprire? Segnalo qui: {$CFG['app_url']}#b$id";
    $notified = notify_keyholders($msg);
  }
  out(['ok' => true, 'id' => $id, 'token' => $token, 'notified' => $notified]);

case 'cancel':
  $in = input(); $id = (int)($in['id'] ?? 0);
  $st = db()->prepare('SELECT * FROM bookings WHERE id = ?'); $st->execute([$id]);
  if (!$b = $st->fetch()) fail('Prenotazione non trovata', 404);
  $isAdmin = isset($in['pin']) && (string)$in['pin'] === (string)$CFG['admin_pin'];
  if (!$isAdmin && !hash_equals($b['token'], (string)($in['token'] ?? ''))) fail('Puoi cancellare solo le tue prenotazioni', 403);
  db()->prepare('DELETE FROM bookings WHERE id = ?')->execute([$id]);
  if ($b['needs_key'] && $b['day'] >= $today) {
    notify_keyholders("❎ WeBook — annullata\n\n{$b['name']} ha cancellato " . day_it($b['day']) . ', ' . hm($b['start_min']) . '–' . hm($b['end_min']) . ". Non serve più aprire.");
  }
  out(['ok' => true]);

case 'claim':
  check_pin(); $in = input();
  $who = clean($in['keyholder'] ?? '', 80); if (!$who) fail('Chi apre?');
  $st = db()->prepare('UPDATE bookings SET claimed_by = ? WHERE id = ? AND needs_key = 1');
  $st->execute([$who, (int)($in['id'] ?? 0)]);
  out(['ok' => true]);

case 'unclaim':
  check_pin();
  db()->prepare('UPDATE bookings SET claimed_by = NULL WHERE id = ?')->execute([(int)(input()['id'] ?? 0)]);
  out(['ok' => true]);

case 'keyholders_public':
  $rows = db()->query('SELECT name, phone, show_phone FROM keyholders WHERE active = 1 ORDER BY name')->fetchAll();
  out(['keyholders' => array_map(fn($r) => ['name' => $r['name'], 'phone' => $r['show_phone'] ? preg_replace('/\D/', '', (string)$r['phone']) : ''], $rows)]);

case 'admin_keyholders':
  check_pin();
  out(['keyholders' => db()->query('SELECT * FROM keyholders ORDER BY name')->fetchAll()]);

case 'admin_save_keyholder':
  check_pin(); $in = input();
  $f = [clean($in['name'] ?? '', 80), clean($in['phone'] ?? '', 30), clean($in['email'] ?? '', 120),
        clean($in['telegram_chat_id'] ?? '', 40), !empty($in['show_phone']) ? 1 : 0, !empty($in['active']) ? 1 : 0];
  if (!$f[0]) fail('Serve il nome');
  if (!empty($in['id'])) {
    $f[] = (int)$in['id'];
    db()->prepare('UPDATE keyholders SET name=?, phone=?, email=?, telegram_chat_id=?, show_phone=?, active=? WHERE id=?')->execute($f);
  } else {
    db()->prepare('INSERT INTO keyholders (name, phone, email, telegram_chat_id, show_phone, active) VALUES (?,?,?,?,?,?)')->execute($f);
  }
  out(['ok' => true]);

case 'admin_delete_keyholder':
  check_pin();
  db()->prepare('DELETE FROM keyholders WHERE id = ?')->execute([(int)(input()['id'] ?? 0)]);
  out(['ok' => true]);

case 'admin_test_notify':
  check_pin();
  out(['ok' => true, 'sent' => notify_keyholders("✅ WeBook — messaggio di prova.\nSe lo leggi, gli avvisi per l'apertura dell'aula funzionano.")]);

default:
  fail('Azione sconosciuta', 404);
}
