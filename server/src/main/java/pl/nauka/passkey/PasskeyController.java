package pl.nauka.passkey;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.security.Principal;
import java.util.List;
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

    public PasskeyController(PasskeyRepository klucze) {
        this.klucze = klucze;
    }

    @Operation(summary = "Klucze dostępu zalogowanego rodzica (bez materiału kryptograficznego)")
    @GetMapping
    public List<PasskeyRepository.KluczInfo> lista(Principal kto) {
        return klucze.lista(kto.getName());
    }
}
