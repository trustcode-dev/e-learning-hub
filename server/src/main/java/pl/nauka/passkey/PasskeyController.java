package pl.nauka.passkey;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.security.Principal;
import java.util.List;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.server.ResponseStatusException;
import pl.nauka.SecurityConfig;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * R-116: lista kluczy dostępu rodzica. Rejestracja i usuwanie to endpointy Spring Security:
 * POST /webauthn/register/options, POST /webauthn/register, DELETE /webauthn/register/{id};
 * logowanie: POST /webauthn/authenticate/options, POST /login/webauthn.
 */
@RestController
@RequestMapping("/api/klucze")
@Tag(name = "Klucze dostępu", description = "Logowanie rodzica odciskiem palca / twarzą (passkeys, WebAuthn)")
public class PasskeyController {

    private final PasskeyRepository klucze;
    private final String rpId;
    private final String origins;

    public PasskeyController(PasskeyRepository klucze,
                             @Value("${nauka.webauthn.rp-id}") String rpId,
                             @Value("${nauka.webauthn.origins}") String origins) {
        this.klucze = klucze;
        this.rpId = rpId;
        this.origins = origins;
    }

    public record Laboratorium(String rpId, Set<String> dozwolonePochodzenia, PasskeyRepository.Szczegoly klucz) {}

    @Operation(summary = "R-117: wszystko, co serwer wie o kluczu (dane publiczne) — do laboratorium kluczy")
    @GetMapping("/{id}")
    public Laboratorium szczegoly(@PathVariable String id, Principal kto) {
        PasskeyRepository.Szczegoly s = klucze.szczegoly(kto.getName(), id);
        if (s == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Nie ma takiego klucza");
        return new Laboratorium(rpId, SecurityConfig.dozwolonePochodzenia(rpId, origins), s);
    }

    @Operation(summary = "Klucze dostępu zalogowanego rodzica (bez materiału kryptograficznego)")
    @GetMapping
    public List<PasskeyRepository.KluczInfo> lista(Principal kto) {
        return klucze.lista(kto.getName());
    }
}
