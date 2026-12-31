package pl.nauka.paczka;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import pl.nauka.images.MissingImages;

import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Paczki materiału (R-96) i raport braków (R-99). Tylko rodzic.
 * POST /api/material/paczka?proba=true  — podgląd zmian bez zapisu (domyślnie); proba=false — zastosowanie
 * GET  /api/material/paczka             — materiał z bazy jako paczka (format kanoniczny, R-95); zakres i filtr — R-113
 * GET  /api/material/braki              — czego brakuje: tematy poniżej celu, pytania bez wyjaśnienia i trudności, obrazki
 */
@RestController
@RequestMapping("/api/material")
public class PaczkaController {

    public record TematPonizej(String id, String nazwa, int pytania, int brakuje) {}

    public record PytanieBez(String zestaw, String pytanie) {}

    public record Braki(int cel, String obszar, List<TematPonizej> tematy, int bezWyjasnieniaRazem, List<PytanieBez> bezWyjasnienia,
                        int bezTrudnosciRazem, List<PytanieBez> bezTrudnosci, List<MissingImages.Missing> obrazki) {}

    static final int PROBKA = 200;

    private final PaczkaService paczki;
    private final JdbcTemplate jdbc;
    private final MissingImages brakujace;

    public PaczkaController(PaczkaService paczki, JdbcTemplate jdbc, MissingImages brakujace) {
        this.paczki = paczki;
        this.jdbc = jdbc;
        this.brakujace = brakujace;
    }

    @Operation(summary = "Import paczki materiału",
        description = "Zip: obszary.json, zestawy/<id>.json, obrazy/<sha256>.<ext>. Domyślnie tylko podgląd zmian (proba=true).")
    @PostMapping(value = "/paczka", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public PaczkaService.Raport importuj(@RequestParam("plik") MultipartFile plik,
                                         @Parameter(description = "true — tylko podgląd, false — zapis")
                                         @RequestParam(defaultValue = "true") boolean proba) throws IOException {
        if (plik.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Pusty plik");
        try (InputStream in = plik.getInputStream()) {
            return paczki.importuj(in, proba);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (java.util.zip.ZipException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "To nie jest poprawny plik zip: " + e.getMessage());
        }
    }

    @Operation(summary = "Eksport materiału jako paczka (R-95, R-113)",
        description = "Bez parametrów — cały materiał. Obszary, tematy i zestawy (po przecinku albo powtórzone) się sumują; "
            + "filtr zostawia zestawy z choć jednym pasującym pytaniem (zestaw zawsze w całości). Przy zawężeniu w paczce jest "
            + "raport.json: skuteczność, zgłoszenia i trudność pytań. Identyfikatory pytań = obecne klucze, więc postęp zostaje po imporcie.")
    @GetMapping("/paczka")
    public void eksport(@RequestParam(required = false) List<String> obszar,
                        @RequestParam(required = false) List<String> temat,
                        @RequestParam(required = false) List<String> zestaw,
                        @Parameter(description = "zgloszone | slabe | bez-wyjasnienia | bez-trudnosci")
                        @RequestParam(required = false) String filtr,
                        @Parameter(description = "false — bez plików obrazków (odnośniki zostają)")
                        @RequestParam(defaultValue = "true") boolean obrazki,
                        HttpServletResponse odp) throws IOException {
        PaczkaService.Zakres zakres;
        try {
            zakres = new PaczkaService.Zakres(zbior(obszar), zbior(temat), zbior(zestaw), filtr, obrazki);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        }
        List<String> ids = paczki.zestawyWZakresie(zakres);
        if (ids.isEmpty() && !(zakres.wszystko() && zakres.filtr() == null)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Żaden zestaw nie pasuje do wybranego zakresu");
        }
        odp.setContentType("application/zip");
        odp.setHeader(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(nazwaPliku(zakres)).build().toString());
        odp.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        paczki.eksport(zakres, ids, odp.getOutputStream());
        odp.flushBuffer();
    }

    private static Set<String> zbior(List<String> wartosci) {
        Set<String> s = new LinkedHashSet<>();
        if (wartosci != null) {
            for (String w : wartosci) {
                for (String x : w.split(",")) if (!x.isBlank()) s.add(x.trim());
            }
        }
        return s;
    }

    /** material-2026-12-30.zip, material-2026-12-30-it-tls-zgloszone.zip, material-2026-12-30-wybor.zip … */
    static String nazwaPliku(PaczkaService.Zakres z) {
        List<String> czesci = new ArrayList<>();
        czesci.add("material-" + LocalDate.now(ZoneId.of("Europe/Warsaw")));
        int ile = z.obszary().size() + z.tematy().size() + z.zestawy().size();
        if (ile == 1) {
            Set<String> jeden = new LinkedHashSet<>(z.obszary());
            jeden.addAll(z.tematy());
            jeden.addAll(z.zestawy());
            czesci.add(jeden.iterator().next());
        } else if (ile > 1) {
            czesci.add("wybor");
        }
        if (z.filtr() != null) czesci.add(z.filtr());
        if (!z.obrazki()) czesci.add("bez-obrazkow");
        return String.join("-", czesci).replaceAll("[^a-z0-9.-]", "") + ".zip";
    }

    @Operation(summary = "Raport braków materiału (R-99)")
    @GetMapping("/braki")
    public Braki braki(@RequestParam(defaultValue = "150") int cel, @RequestParam(defaultValue = "it") String obszar) {
        List<TematPonizej> tematy = jdbc.query(
            "SELECT t.id, t.name, COUNT(i.item_key) FROM topic t LEFT JOIN item_set s ON s.topic_id = t.id "
                + "LEFT JOIN item i ON i.set_id = s.id AND i.reversed = 0 WHERE t.area_id = ? GROUP BY t.id, t.name, t.sort ORDER BY t.sort, t.id",
            (rs, n) -> new TematPonizej(rs.getString(1), rs.getString(2), rs.getInt(3), Math.max(0, cel - rs.getInt(3))),
            obszar).stream().filter(t -> t.brakuje() > 0).toList();
        String wObszarze = "FROM item i JOIN item_set s ON s.id = i.set_id JOIN topic t ON t.id = s.topic_id WHERE t.area_id = ? AND i.reversed = 0 ";
        String bezWyj = wObszarze + "AND TRIM(COALESCE(i.hint, '')) = '' ";
        String bezTr = wObszarze + "AND NOT EXISTS (SELECT 1 FROM item_difficulty d WHERE d.set_id = i.set_id AND d.item_key = i.item_key) ";
        return new Braki(cel, obszar, tematy,
            licz(bezWyj, obszar), probka(bezWyj, obszar),
            licz(bezTr, obszar), probka(bezTr, obszar),
            brakujace.missing());
    }

    private int licz(String sql, String obszar) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) " + sql, Integer.class, obszar);
        return n == null ? 0 : n;
    }

    private List<PytanieBez> probka(String sql, String obszar) {
        return jdbc.query("SELECT i.set_id, i.item_key " + sql + "ORDER BY s.sort, i.set_id, i.ord LIMIT " + PROBKA,
            (rs, n) -> new PytanieBez(rs.getString(1), rs.getString(2)), obszar);
    }
}
