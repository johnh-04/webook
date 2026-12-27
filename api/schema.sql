-- WeBook — schema MySQL / MariaDB (le tabelle si creano da sole al primo avvio)

CREATE TABLE IF NOT EXISTS users (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username    VARCHAR(20)  NOT NULL UNIQUE,         -- unico, minuscolo
  full_name   VARCHAR(80)  NOT NULL,                -- "Mario Rossi"
  has_key     TINYINT(1)   NOT NULL DEFAULT 0,      -- ha la copia della chiave
  phone       VARCHAR(20)  NULL,                    -- WhatsApp, solo per chi ha la chiave
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bookings (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  day            DATE          NOT NULL,
  start_min      SMALLINT      NOT NULL,            -- minuti dalla mezzanotte (9:30 = 570)
  end_min        SMALLINT      NOT NULL,            -- esclusivo
  user_id        INT UNSIGNED  NOT NULL,
  name           VARCHAR(80)   NOT NULL,            -- copia del nome, resta anche se l'utente viene eliminato
  needs_key      TINYINT(1)    NOT NULL DEFAULT 0,  -- serve qualcuno che apra
  claimed_by     VARCHAR(80)   NULL,                -- chi ha detto "apro io"
  claimed_by_id  INT UNSIGNED  NULL,
  note           VARCHAR(200)  NULL,
  cancelled_at   DATETIME      NULL,               -- se cancellata: quando (resta nello storico)
  cancelled_by   VARCHAR(80)   NULL,               -- e da chi
  created_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_day (day),
  INDEX idx_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
