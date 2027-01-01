package pl.nauka.passkey;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.web.webauthn.api.AuthenticatorTransport;
import org.springframework.security.web.webauthn.api.Bytes;
import org.springframework.security.web.webauthn.api.CredentialRecord;
import org.springframework.security.web.webauthn.api.ImmutableCredentialRecord;
import org.springframework.security.web.webauthn.api.ImmutablePublicKeyCose;
import org.springframework.security.web.webauthn.api.ImmutablePublicKeyCredentialUserEntity;
import org.springframework.security.web.webauthn.api.PublicKeyCredentialType;
import org.springframework.security.web.webauthn.api.PublicKeyCredentialUserEntity;
import org.springframework.security.web.webauthn.management.PublicKeyCredentialUserEntityRepository;
import org.springframework.security.web.webauthn.management.UserCredentialRepository;
import org.springframework.stereotype.Repository;

/**
 * R-116: klucze dostępu (passkeys) rodzica w SQLite. Spring Security 6.4 ma tylko repozytoria w pamięci — po restarcie
 * kontenera klucze by znikały — więc tu obie role: użytkownicy WebAuthn i ich poświadczenia. {@code http.webAuthn()}
 * bierze te repozytoria z kontekstu jako beany.
 */
@Repository
public class PasskeyRepository implements PublicKeyCredentialUserEntityRepository, UserCredentialRepository {

    private final JdbcTemplate jdbc;

    public PasskeyRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /* ---------- użytkownicy WebAuthn ---------- */

    @Override
    public PublicKeyCredentialUserEntity findById(Bytes id) {
        return jdbc.query("SELECT id, name, display_name FROM passkey_user WHERE id = ?", this::uzytkownik, id.toBase64UrlString())
            .stream().findFirst().orElse(null);
    }

    @Override
    public PublicKeyCredentialUserEntity findByUsername(String username) {
        return jdbc.query("SELECT id, name, display_name FROM passkey_user WHERE name = ?", this::uzytkownik, username)
            .stream().findFirst().orElse(null);
    }

    @Override
    public void save(PublicKeyCredentialUserEntity u) {
        jdbc.update("INSERT INTO passkey_user(id, name, display_name) VALUES (?, ?, ?) "
                + "ON CONFLICT(id) DO UPDATE SET name = excluded.name, display_name = excluded.display_name",
            u.getId().toBase64UrlString(), u.getName(), u.getDisplayName() == null ? u.getName() : u.getDisplayName());
    }

    @Override
    public void delete(Bytes id) {
        // jedna nazwa „delete” w obu interfejsach: identyfikator poświadczenia albo użytkownika — usuwamy to, co pasuje
        String b64 = id.toBase64UrlString();
        jdbc.update("DELETE FROM passkey WHERE credential_id = ? OR user_id = ?", b64, b64);
        jdbc.update("DELETE FROM passkey_user WHERE id = ?", b64);
    }

    private PublicKeyCredentialUserEntity uzytkownik(ResultSet rs, int n) throws SQLException {
        return ImmutablePublicKeyCredentialUserEntity.builder()
            .id(Bytes.fromBase64(rs.getString("id")))
            .name(rs.getString("name"))
            .displayName(rs.getString("display_name"))
            .build();
    }

    /* ---------- poświadczenia (klucze) ---------- */

    @Override
    public void save(CredentialRecord c) {
        String transporty = c.getTransports() == null ? ""
            : c.getTransports().stream().map(AuthenticatorTransport::getValue).sorted().collect(Collectors.joining(","));
        Instant created = c.getCreated() == null ? Instant.now() : c.getCreated();
        Instant lastUsed = c.getLastUsed() == null ? created : c.getLastUsed();
        String label = c.getLabel() == null || c.getLabel().isBlank() ? "klucz" : c.getLabel().trim();
        if (label.length() > 60) label = label.substring(0, 60);
        jdbc.update("INSERT INTO passkey(credential_id, user_id, type, public_key, signature_count, uv_initialized, transports, "
                + "backup_eligible, backup_state, attestation_object, client_data_json, label, created, last_used) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(credential_id) DO UPDATE SET "
                + "signature_count = excluded.signature_count, uv_initialized = excluded.uv_initialized, "
                + "backup_eligible = excluded.backup_eligible, backup_state = excluded.backup_state, "
                + "label = excluded.label, last_used = excluded.last_used",
            c.getCredentialId().toBase64UrlString(), c.getUserEntityUserId().toBase64UrlString(),
            c.getCredentialType() == null ? PublicKeyCredentialType.PUBLIC_KEY.getValue() : c.getCredentialType().getValue(),
            c.getPublicKey().getBytes(), c.getSignatureCount(), c.isUvInitialized() ? 1 : 0, transporty,
            c.isBackupEligible() ? 1 : 0, c.isBackupState() ? 1 : 0,
            c.getAttestationObject() == null ? null : c.getAttestationObject().getBytes(),
            c.getAttestationClientDataJSON() == null ? null : c.getAttestationClientDataJSON().getBytes(),
            label, created.toString(), lastUsed.toString());
    }

    @Override
    public CredentialRecord findByCredentialId(Bytes credentialId) {
        return jdbc.query("SELECT * FROM passkey WHERE credential_id = ?", this::klucz, credentialId.toBase64UrlString())
            .stream().findFirst().orElse(null);
    }

    @Override
    public List<CredentialRecord> findByUserId(Bytes userId) {
        return jdbc.query("SELECT * FROM passkey WHERE user_id = ? ORDER BY created", this::klucz, userId.toBase64UrlString());
    }

    private CredentialRecord klucz(ResultSet rs, int n) throws SQLException {
        Set<AuthenticatorTransport> transporty = new LinkedHashSet<>();
        String t = rs.getString("transports");
        if (t != null && !t.isBlank()) Arrays.stream(t.split(",")).map(AuthenticatorTransport::valueOf).forEach(transporty::add);
        byte[] att = rs.getBytes("attestation_object"), cdj = rs.getBytes("client_data_json");
        return ImmutableCredentialRecord.builder()
            .credentialId(Bytes.fromBase64(rs.getString("credential_id")))
            .userEntityUserId(Bytes.fromBase64(rs.getString("user_id")))
            .credentialType(PublicKeyCredentialType.valueOf(rs.getString("type")))
            .publicKey(new ImmutablePublicKeyCose(rs.getBytes("public_key")))
            .signatureCount(rs.getLong("signature_count"))
            .uvInitialized(rs.getInt("uv_initialized") == 1)
            .transports(transporty)
            .backupEligible(rs.getInt("backup_eligible") == 1)
            .backupState(rs.getInt("backup_state") == 1)
            .attestationObject(att == null ? null : new Bytes(att))
            .attestationClientDataJSON(cdj == null ? null : new Bytes(cdj))
            .label(rs.getString("label"))
            .created(Instant.parse(rs.getString("created")))
            .lastUsed(Instant.parse(rs.getString("last_used")))
            .build();
    }

    /** Lista kluczy do panelu: bez klucza publicznego i atestacji, tylko to, co rodzic rozpozna. */
    public record KluczInfo(String id, String nazwa, String utworzony, String ostatnio, boolean synchronizowany) {}

    public List<KluczInfo> lista(String username) {
        return jdbc.query("SELECT p.credential_id, p.label, p.created, p.last_used, p.backup_state FROM passkey p "
                + "JOIN passkey_user u ON u.id = p.user_id WHERE u.name = ? ORDER BY p.created",
            (rs, n) -> new KluczInfo(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getInt(5) == 1),
            username);
    }

    /**
     * R-117: wszystko, co serwer wie o kluczu — do laboratorium kluczy („silnik pod szybką”). Same dane publiczne:
     * klucz publiczny COSE, atestacja i clientDataJSON z dodania klucza, licznik. Sekretów tu nie ma, bo serwer ich nie zna.
     */
    public record Szczegoly(String id, String nazwa, String kluczPubliczny, String atestacja, String clientDataJSON, long licznik,
                            String transporty, boolean kopiaMozliwa, boolean kopia, boolean weryfikacja, String utworzony, String ostatnio) {}

    public Szczegoly szczegoly(String username, String credentialId) {
        Base64.Encoder b64 = Base64.getUrlEncoder().withoutPadding();
        return jdbc.query("SELECT p.* FROM passkey p JOIN passkey_user u ON u.id = p.user_id WHERE u.name = ? AND p.credential_id = ?",
            (rs, n) -> {
                byte[] att = rs.getBytes("attestation_object"), cdj = rs.getBytes("client_data_json");
                return new Szczegoly(rs.getString("credential_id"), rs.getString("label"), b64.encodeToString(rs.getBytes("public_key")),
                    att == null ? null : b64.encodeToString(att), cdj == null ? null : b64.encodeToString(cdj),
                    rs.getLong("signature_count"), rs.getString("transports"), rs.getInt("backup_eligible") == 1,
                    rs.getInt("backup_state") == 1, rs.getInt("uv_initialized") == 1, rs.getString("created"), rs.getString("last_used"));
            }, username, credentialId).stream().findFirst().orElse(null);
    }
}
