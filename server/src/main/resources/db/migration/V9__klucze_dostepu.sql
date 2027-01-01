-- R-116: logowanie rodzica kluczem dostępu (passkey, WebAuthn) — odcisk palca, twarz albo PIN urządzenia.
-- Serwer trzyma tylko klucz publiczny; klucz prywatny nigdy nie opuszcza telefonu ani laptopa.
CREATE TABLE IF NOT EXISTS passkey_user (
    id           TEXT PRIMARY KEY,          -- uchwyt użytkownika WebAuthn (base64url, losowy)
    name         TEXT NOT NULL UNIQUE,      -- login rodzica (ADMIN_USERNAME)
    display_name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS passkey (
    credential_id      TEXT PRIMARY KEY,    -- base64url
    user_id            TEXT NOT NULL REFERENCES passkey_user(id) ON DELETE CASCADE,
    type               TEXT NOT NULL,
    public_key         BLOB NOT NULL,       -- klucz publiczny w formacie COSE
    signature_count    INTEGER NOT NULL DEFAULT 0,
    uv_initialized     INTEGER NOT NULL DEFAULT 0,
    transports         TEXT NOT NULL DEFAULT '',
    backup_eligible    INTEGER NOT NULL DEFAULT 0,
    backup_state       INTEGER NOT NULL DEFAULT 0,
    attestation_object BLOB,
    client_data_json   BLOB,
    label              TEXT NOT NULL,
    created            TEXT NOT NULL,
    last_used          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS passkey_user_idx ON passkey(user_id);
