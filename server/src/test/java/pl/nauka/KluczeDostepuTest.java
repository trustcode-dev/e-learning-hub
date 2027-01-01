package pl.nauka;

import java.time.Instant;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.web.webauthn.api.AuthenticatorTransport;
import org.springframework.security.web.webauthn.api.Bytes;
import org.springframework.security.web.webauthn.api.CredentialRecord;
import org.springframework.security.web.webauthn.api.ImmutableCredentialRecord;
import org.springframework.security.web.webauthn.api.ImmutablePublicKeyCose;
import org.springframework.security.web.webauthn.api.ImmutablePublicKeyCredentialUserEntity;
import org.springframework.security.web.webauthn.api.PublicKeyCredentialType;
import org.springframework.test.web.servlet.MockMvc;
import pl.nauka.passkey.PasskeyRepository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.forwardedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** R-116: logowanie rodzica kluczem dostępu (passkey, WebAuthn). Pełny przebieg z wirtualnym czytnikiem: e2e klucze.spec.js. */
@SpringBootTest(properties = {
    "nauka.admin.password=test-haslo-123",
    "spring.datasource.url=jdbc:sqlite:target/test-klucze-${random.uuid}.db",
    "server.servlet.session.cookie.secure=false",
    "nauka.webauthn.rp-id=nauka.example.org",
    "nauka.test.context=klucze"
})
@AutoConfigureMockMvc
class KluczeDostepuTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    PasskeyRepository repo;

    @Test
    @DisplayName("[R-116] własna strona logowania i dostęp: rejestracja kluczy i lista tylko dla rodzica")
    void dostep() throws Exception {
        mvc.perform(get("/login")).andExpect(status().isOk()).andExpect(forwardedUrl("/login.html"));
        mvc.perform(get("/admin")).andExpect(status().is3xxRedirection());
        mvc.perform(get("/api/klucze")).andExpect(status().is3xxRedirection());
        // opcje rejestracji dla niezalogowanego: filtr Spring Security odmawia (400), nic nie zapisuje
        mvc.perform(post("/webauthn/register/options").with(csrf())).andExpect(status().isBadRequest());
        mvc.perform(post("/webauthn/register").with(csrf()).contentType("application/json").content("{}"))
            .andExpect(status().is3xxRedirection());
        mvc.perform(delete("/webauthn/register/abc").with(csrf())).andExpect(status().is3xxRedirection());
        assertThat(repo.findByUsername("rodzic")).isNull();
    }

    @Test
    @DisplayName("[R-116] opcje WebAuthn: domena z konfiguracji, wyzwanie, użytkownik = login rodzica zapisany w bazie")
    void opcje() throws Exception {
        mvc.perform(post("/webauthn/register/options").with(csrf()).with(user("rodzic").roles("ADMIN")))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.rp.id").value("nauka.example.org"))
            .andExpect(jsonPath("$.user.name").value("rodzic"))
            .andExpect(jsonPath("$.challenge").isNotEmpty())
            .andExpect(jsonPath("$.pubKeyCredParams[0].alg").value(-7));   // R-117: ES256 najpierw
        assertThat(repo.findByUsername("rodzic")).isNotNull();

        mvc.perform(post("/webauthn/authenticate/options").with(csrf()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.rpId").value("nauka.example.org"))
            .andExpect(jsonPath("$.challenge").isNotEmpty());
    }

    @Test
    @DisplayName("[R-116] klucze w SQLite: zapis, odczyt, lista w panelu bez klucza publicznego, usunięcie")
    void repozytorium() throws Exception {
        Bytes uid = Bytes.random();
        repo.save(ImmutablePublicKeyCredentialUserEntity.builder().id(uid).name("tata").displayName("tata").build());
        assertThat(repo.findById(uid).getName()).isEqualTo("tata");

        Bytes cid = Bytes.random();
        Instant teraz = Instant.parse("2027-01-01T10:00:00Z");
        repo.save(ImmutableCredentialRecord.builder()
            .credentialType(PublicKeyCredentialType.PUBLIC_KEY).credentialId(cid).userEntityUserId(uid)
            .publicKey(new ImmutablePublicKeyCose(new byte[] {1, 2, 3})).signatureCount(7).uvInitialized(true)
            .transports(Set.of(AuthenticatorTransport.INTERNAL, AuthenticatorTransport.HYBRID))
            .backupEligible(true).backupState(true).attestationObject(new Bytes(new byte[] {9}))
            .attestationClientDataJSON(new Bytes(new byte[] {8})).created(teraz).lastUsed(teraz).label("Telefon taty").build());

        CredentialRecord c = repo.findByCredentialId(cid);
        assertThat(c.getUserEntityUserId()).isEqualTo(uid);
        assertThat(c.getPublicKey().getBytes()).containsExactly(1, 2, 3);
        assertThat(c.getSignatureCount()).isEqualTo(7);
        assertThat(c.getTransports()).containsExactlyInAnyOrder(AuthenticatorTransport.INTERNAL, AuthenticatorTransport.HYBRID);
        assertThat(c.isBackupState()).isTrue();
        assertThat(c.getLabel()).isEqualTo("Telefon taty");
        assertThat(repo.findByUserId(uid)).hasSize(1);

        // logowanie podbija licznik i „ostatnio użyty”
        repo.save(ImmutableCredentialRecord.fromCredentialRecord(c).signatureCount(8).lastUsed(teraz.plusSeconds(60)).build());
        assertThat(repo.findByCredentialId(cid).getSignatureCount()).isEqualTo(8);

        assertThat(repo.lista("tata")).singleElement()
            .satisfies(k -> {
                assertThat(k.nazwa()).isEqualTo("Telefon taty");
                assertThat(k.id()).isEqualTo(cid.toBase64UrlString());
                assertThat(k.synchronizowany()).isTrue();
            });
        mvc.perform(get("/api/klucze").with(user("tata").roles("ADMIN")))
            .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)))
            .andExpect(jsonPath("$[0].nazwa").value("Telefon taty"));

        // R-117: laboratorium — wszystko, co serwer wie o kluczu; cudzego klucza nie pokaże
        mvc.perform(get("/api/klucze/" + cid.toBase64UrlString()).with(user("tata").roles("ADMIN")))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.rpId").value("nauka.example.org"))
            .andExpect(jsonPath("$.dozwolonePochodzenia[0]").value("https://nauka.example.org"))
            .andExpect(jsonPath("$.klucz.kluczPubliczny").value("AQID"))
            .andExpect(jsonPath("$.klucz.licznik").value(8))
            .andExpect(jsonPath("$.klucz.atestacja").value("CQ"));
        mvc.perform(get("/api/klucze/" + cid.toBase64UrlString()).with(user("rodzic").roles("ADMIN")))
            .andExpect(status().isNotFound());

        mvc.perform(delete("/webauthn/register/" + cid.toBase64UrlString()).with(csrf()).with(user("tata").roles("ADMIN")))
            .andExpect(status().isNoContent());
        assertThat(repo.findByCredentialId(cid)).isNull();
        assertThat(repo.findById(uid)).as("użytkownik zostaje").isNotNull();
    }

    @Test
    @DisplayName("[R-116] dozwolone adresy: z WEBAUTHN_ORIGINS albo https://domena (localhost także po http)")
    void pochodzenia() {
        assertThat(SecurityConfig.dozwolonePochodzenia("nauka-seb.duckdns.org", "")).containsExactly("https://nauka-seb.duckdns.org");
        assertThat(SecurityConfig.dozwolonePochodzenia("localhost", null))
            .containsExactly("https://localhost", "http://localhost:8080", "http://localhost:8090");
        assertThat(SecurityConfig.dozwolonePochodzenia("x.org", " https://x.org/ , https://x.org:8443"))
            .containsExactly("https://x.org", "https://x.org:8443");
    }
}
