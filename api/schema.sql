-- WeBook — schema MySQL / MariaDB
-- Importalo una volta sola (phpMyAdmin → Importa, oppure: mysql -u utente -p nome_db < schema.sql)

CREATE TABLE IF NOT EXISTS bookings (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  day         DATE          NOT NULL,             -- giorno della prenotazione
  start_min   SMALLINT      NOT NULL,             -- minuti dalla mezzanotte (es. 9:30 = 570)
  end_min     SMALLINT      NOT NULL,             -- minuti dalla mezzanotte, esclusivo
  name        VARCHAR(80)   NOT NULL,
  needs_key   TINYINT(1)    NOT NULL DEFAULT 0,   -- 1 = serve qualcuno che apra
  claimed_by  VARCHAR(80)   NULL,                 -- chi ha le chiavi e ha detto "apro io"
  note        VARCHAR(200)  NULL,
  token       CHAR(32)      NOT NULL,             -- permette a chi ha prenotato di cancellare
  created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_day (day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS keyholders (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name              VARCHAR(80)  NOT NULL,
  phone             VARCHAR(30)  NULL,              -- formato internazionale, es. 393331234567
  email             VARCHAR(120) NULL,
  telegram_chat_id  VARCHAR(40)  NULL,
  show_phone        TINYINT(1)   NOT NULL DEFAULT 1, -- mostra il bottone WhatsApp a chi prenota
  active            TINYINT(1)   NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
