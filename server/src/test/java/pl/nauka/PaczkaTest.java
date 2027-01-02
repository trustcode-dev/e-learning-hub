package pl.nauka;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import pl.nauka.paczka.MagazynObrazow;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.forwardedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** R-95–R-99: paczki materiału w formacie kanonicznym, magazyn obrazków po skrócie, raport braków. */
@SpringBootTest(properties = {
    "nauka.admin.password=test-haslo-123",
    "spring.datasource.url=jdbc:sqlite:target/test-${random.uuid}.db",
    "server.servlet.session.cookie.secure=false"
})
@AutoConfigureMockMvc
class PaczkaTest {

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    ObjectMapper mapper;

    static String obrazyDir;

    @DynamicPropertySource
    static void imagesDir(DynamicPropertyRegistry r) {
        obrazyDir = "target/test-paczka-obrazy-" + UUID.randomUUID();
        r.add("nauka.images.dir", () -> obrazyDir);
    }

    static final byte[] SVG = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><rect width=\"10\" height=\"10\"/></svg>"
        .getBytes(StandardCharsets.UTF_8);
    static final String HEX = MagazynObrazow.sha256(SVG);

    static final String OBSZARY = """
        {"format": 1, "obszary": [{"id": "it", "nazwa": "Inżynieria oprogramowania"}],
         "tematy": [{"id": "it-test-paczka", "obszar": "it", "nazwa": "Test · Paczki", "app": "cwicz"}]}
        """;

    static String zestaw(String id, String tresc1, boolean zDrugim) {
        String drugie = zDrugim ? """
            , {"id": "%s-02", "tresc": "Drugie pytanie", "odpowiedzi": ["B"], "bledne": ["C", "D"], "trudnosc": 30}
            """.formatted(id) : "";
        return """
            {"format": 1, "id": "%s", "temat": "it-test-paczka", "nazwa": "Zestaw %s",
             "pytania": [
               {"id": "%s-01", "tresc": "%s [obraz sha256:%s.svg]", "odpowiedzi": ["A"], "bledne": ["X", "Y"],
                "wyjasnienie": "Bo A", "kod": {"jezyk": "java", "tekst": "int a = 1;"}, "trudnosc": 40}
               %s
             ]}
            """.formatted(id, id, id, tresc1, HEX, drugie);
    }

    static byte[] zip(Map<String, byte[]> pliki) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream z = new ZipOutputStream(out)) {
            for (Map.Entry<String, byte[]> e : pliki.entrySet()) {
                z.putNextEntry(new ZipEntry(e.getKey()));
                z.write(e.getValue());
                z.closeEntry();
            }
        }
        return out.toByteArray();
    }

    static Map<String, byte[]> paczka(String id, String tresc1, boolean zDrugim) {
        Map<String, byte[]> m = new LinkedHashMap<>();
        m.put("obszary.json", OBSZARY.getBytes(StandardCharsets.UTF_8));
        m.put("zestawy/" + id + ".json", zestaw(id, tresc1, zDrugim).getBytes(StandardCharsets.UTF_8));
        m.put("obrazy/" + HEX + ".svg", SVG);
        return m;
    }

    JsonNode importuj(byte[] zip, boolean proba) throws Exception {
        String body = mvc.perform(multipart("/api/material/paczka").file(new MockMultipartFile("plik", "paczka.zip", "application/zip", zip))
                .param("proba", String.valueOf(proba)).with(csrf()).with(user("rodzic").roles("ADMIN")))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return mapper.readTree(body);
    }

    @Test
    @DisplayName("[R-120] opis formatu jest publiczny pod /format i /format/")
    void opisFormatuPubliczny() throws Exception {
        for (String adres : List.of("/format", "/format/")) {
            mvc.perform(get(adres)).andExpect(status().isOk()).andExpect(forwardedUrl("/format/index.html"));
        }
        mvc.perform(get("/format/index.html")).andExpect(status().isOk());
    }

    @Test
    @DisplayName("[R-96] podgląd nie zapisuje; zastosowanie zapisuje zestaw z identyfikatorami z pliku, kodem, trudnością i obrazkiem po skrócie [R-97]")
    void probaPotemZastosowanie() throws Exception {
        byte[] p = zip(paczka("pk-a", "Pierwsze pytanie", true));
        boolean obrazekByl = Files.exists(Path.of(obrazyDir, MagazynObrazow.sciezka(HEX, "svg")));   // inne testy tej klasy mogły go już zapisać
        JsonNode proba = importuj(p, true);
        assertThat(proba.path("zastosowano").asBoolean()).isFalse();
        assertThat(proba.path("bledy").size()).isZero();
        assertThat(proba.path("zestawy").get(0).path("stan").asText()).isEqualTo("nowy");
        assertThat(proba.path("zestawy").get(0).path("nowe").size()).isEqualTo(2);
        assertThat(proba.path("obrazkiNowe").asInt()).isEqualTo(obrazekByl ? 0 : 1);
        assertThat(proba.path("obrazkiNowe").asInt() + proba.path("obrazkiIstniejace").asInt()).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM item_set WHERE id = 'pk-a'", Integer.class)).isZero();
        assertThat(Files.exists(Path.of(obrazyDir, MagazynObrazow.sciezka(HEX, "svg")))).isEqualTo(obrazekByl);

        JsonNode zapis = importuj(p, false);
        assertThat(zapis.path("zastosowano").asBoolean()).isTrue();
        List<String> klucze = jdbc.queryForList("SELECT item_key FROM item WHERE set_id = 'pk-a' ORDER BY ord", String.class);
        assertThat(klucze).containsExactly("pk-a-01", "pk-a-02");
        String sciezka = MagazynObrazow.sciezka(HEX, "svg");
        assertThat(jdbc.queryForObject("SELECT question FROM item WHERE item_key = 'pk-a-01'", String.class))
            .isEqualTo("Pierwsze pytanie [obraz " + sciezka + "]");
        assertThat(jdbc.queryForObject("SELECT kod FROM item WHERE item_key = 'pk-a-01'", String.class)).contains("int a = 1;");
        assertThat(jdbc.queryForObject("SELECT difficulty FROM item_difficulty WHERE set_id = 'pk-a' AND item_key = 'pk-a-02'", Integer.class))
            .isEqualTo(30);
        assertThat(jdbc.queryForObject("SELECT name FROM topic WHERE id = 'it-test-paczka'", String.class)).isEqualTo("Test · Paczki");
        assertThat(Files.readAllBytes(Path.of(obrazyDir, sciezka))).isEqualTo(SVG);
        mvc.perform(get("/obrazy/" + sciezka))
            .andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", containsString("immutable")));

        // ta sama paczka drugi raz: nic do zrobienia
        JsonNode znowu = importuj(p, true);
        assertThat(znowu.path("zestawy").get(0).path("stan").asText()).isEqualTo("bez zmian");
        assertThat(znowu.path("obrazkiIstniejace").asInt()).isEqualTo(1);
    }

    @Test
    @DisplayName("[R-96] poprawka treści zachowuje identyfikator i postęp ucznia; usunięte pytanie znika z zestawu")
    void poprawkaZachowujePostep() throws Exception {
        importuj(zip(paczka("pk-b", "Stara treść", true)), false);
        jdbc.update("INSERT INTO progress(student_id, set_id, item_key, level, ok, bad) VALUES (1, 'pk-b', 'pk-b-01', 4, 8, 1)");

        JsonNode raport = importuj(zip(paczka("pk-b", "Całkiem nowa, poprawiona treść z kodem", false)), false);
        JsonNode z = raport.path("zestawy").get(0);
        assertThat(z.path("stan").asText()).isEqualTo("zmieniony");
        assertThat(z.path("zmienione").get(0).asText()).isEqualTo("pk-b-01");
        assertThat(z.path("usuniete").get(0).asText()).isEqualTo("pk-b-02");
        assertThat(jdbc.queryForList("SELECT item_key FROM item WHERE set_id = 'pk-b'", String.class)).containsExactly("pk-b-01");
        assertThat(jdbc.queryForObject("SELECT level FROM progress WHERE set_id = 'pk-b' AND item_key = 'pk-b-01'", Integer.class)).isEqualTo(4);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM item_difficulty WHERE set_id = 'pk-b' AND item_key = 'pk-b-02'", Integer.class)).isZero();
    }

    @Test
    @DisplayName("[R-96][R-98] błędy blokują import: brak odpowiedzi, błędna = poprawnej, nieznany temat, zły skrót, SVG ze skryptem, ścieżka z ..")
    void bledyBlokujaImport() throws Exception {
        byte[] zly = "<svg><script>alert(1)</script></svg>".getBytes(StandardCharsets.UTF_8);
        Map<String, byte[]> m = new LinkedHashMap<>();
        m.put("zestawy/pk-zly.json", """
            {"format": 1, "id": "pk-zly", "temat": "nie-ma-takiego", "nazwa": "Zły",
             "pytania": [{"id": "pk-zly-01", "tresc": "Q", "odpowiedzi": []},
                         {"id": "pk-zly-02", "tresc": "Q2", "odpowiedzi": ["A"], "bledne": ["A", "B"]}]}
            """.getBytes(StandardCharsets.UTF_8));
        m.put("obrazy/" + "0".repeat(64) + ".svg", SVG);
        m.put("obrazy/" + MagazynObrazow.sha256(zly) + ".svg", zly);
        m.put("../poza.json", "{}".getBytes(StandardCharsets.UTF_8));
        JsonNode raport = importuj(zip(m), false);
        assertThat(raport.path("zastosowano").asBoolean()).isFalse();
        List<String> opisy = new ArrayList<>();
        raport.path("bledy").forEach(b -> opisy.add(b.path("opis").asText()));
        assertThat(opisy).anyMatch(o -> o.startsWith("nieznany temat"));
        assertThat(opisy).anyMatch(o -> o.startsWith("brak odpowiedzi"));
        assertThat(opisy).anyMatch(o -> o.startsWith("błędna odpowiedź równa poprawnej"));
        assertThat(opisy).anyMatch(o -> o.startsWith("skrót nie zgadza się"));
        assertThat(opisy).anyMatch(o -> o.contains("niedozwolony element"));
        assertThat(opisy).anyMatch(o -> o.startsWith("niedozwolona ścieżka"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM item_set WHERE id = 'pk-zly'", Integer.class)).isZero();
    }

    @Test
    @DisplayName("[R-96] tylko rodzic importuje i eksportuje")
    void tylkoRodzic() throws Exception {
        mvc.perform(multipart("/api/material/paczka").file(new MockMultipartFile("plik", "p.zip", "application/zip", zip(paczka("pk-c", "Q", false))))
            .with(csrf())).andExpect(status().is3xxRedirection());
        mvc.perform(get("/api/material/paczka")).andExpect(status().is3xxRedirection());
        mvc.perform(get("/api/material/braki")).andExpect(status().is3xxRedirection());
    }

    @Test
    @DisplayName("[R-95] eksport całego materiału i ponowny import: żadnych zmian w pytaniach (identyfikatory = obecne klucze)")
    void eksportIPonownyImport() throws Exception {
        importuj(zip(paczka("pk-d", "Pytanie z obrazkiem", true)), false);
        byte[] eksport = mvc.perform(get("/api/material/paczka").with(user("rodzic").roles("ADMIN")))
            .andExpect(status().isOk())
            .andExpect(header().string("Content-Disposition", containsString("material-")))
            .andReturn().getResponse().getContentAsByteArray();
        Map<String, byte[]> pliki = new LinkedHashMap<>();
        try (ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(eksport))) {
            ZipEntry e;
            while ((e = z.getNextEntry()) != null) pliki.put(e.getName(), z.readAllBytes());
        }
        assertThat(pliki).containsKeys("obszary.json", "zestawy/pk-d.json", "obrazy/" + HEX + ".svg");
        assertThat(new String(pliki.get("zestawy/pk-d.json"), StandardCharsets.UTF_8)).contains("[obraz sha256:" + HEX + ".svg]");
        Integer zestawow = jdbc.queryForObject("SELECT COUNT(*) FROM item_set", Integer.class);
        assertThat(pliki.keySet().stream().filter(k -> k.startsWith("zestawy/")).count()).isEqualTo(zestawow.longValue());

        JsonNode raport = importuj(eksport, true);
        List<String> zmiany = new ArrayList<>();
        raport.path("zestawy").forEach(z -> {
            int n = z.path("nowe").size() + z.path("zmienione").size() + z.path("usuniete").size();
            if (n > 0) zmiany.add(z.path("id").asText() + ": " + n);
        });
        assertThat(zmiany).as("eksport i ponowny import nie zmieniają pytań").isEmpty();
    }

    @Test
    @DisplayName("[R-99] raport braków: temat poniżej celu, pytanie bez wyjaśnienia")
    void raportBrakow() throws Exception {
        importuj(zip(paczka("pk-e", "Q", true)), false);
        JsonNode b = mapper.readTree(mvc.perform(get("/api/material/braki").param("cel", "150").with(user("rodzic").roles("ADMIN")))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        List<String> tematy = new ArrayList<>();
        b.path("tematy").forEach(t -> tematy.add(t.path("id").asText()));
        assertThat(tematy).contains("it-test-paczka");
        List<String> bezWyj = new ArrayList<>();
        b.path("bezWyjasnienia").forEach(p -> bezWyj.add(p.path("pytanie").asText()));
        assertThat(bezWyj).contains("pk-e-02");
    }

    Map<String, byte[]> rozpakuj(byte[] zip) throws Exception {
        Map<String, byte[]> pliki = new LinkedHashMap<>();
        try (ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(zip))) {
            ZipEntry e;
            while ((e = z.getNextEntry()) != null) pliki.put(e.getName(), z.readAllBytes());
        }
        return pliki;
    }

    byte[] eksport(String... param) throws Exception {
        var req = get("/api/material/paczka").with(user("rodzic").roles("ADMIN"));
        for (int i = 0; i < param.length; i += 2) req = req.param(param[i], param[i + 1]);
        return mvc.perform(req).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
    }

    @Test
    @DisplayName("[R-113] eksport wybranego zestawu: tylko on, jego temat i obrazki, raport.json; ponowny import niczego nie rusza")
    void eksportZakresu() throws Exception {
        importuj(zip(paczka("pk-f", "Pytanie F", true)), false);
        Integer zestawowPrzed = jdbc.queryForObject("SELECT COUNT(*) FROM item_set", Integer.class);
        mvc.perform(get("/api/material/paczka").param("zestaw", "pk-f").with(user("rodzic").roles("ADMIN")))
            .andExpect(status().isOk())
            .andExpect(header().string("Content-Disposition", containsString("-pk-f.zip")));
        Map<String, byte[]> pliki = rozpakuj(eksport("zestaw", "pk-f"));
        assertThat(pliki.keySet()).containsExactlyInAnyOrder("obszary.json", "zestawy/pk-f.json", "raport.json", "obrazy/" + HEX + ".svg");
        JsonNode obszary = mapper.readTree(pliki.get("obszary.json"));
        assertThat(obszary.path("tematy")).hasSize(1);
        assertThat(obszary.path("tematy").get(0).path("id").asText()).isEqualTo("it-test-paczka");
        assertThat(obszary.path("obszary")).hasSize(1);
        JsonNode raport = mapper.readTree(pliki.get("raport.json"));
        assertThat(raport.path("pytan").asInt()).isEqualTo(2);
        assertThat(raport.path("pytania")).hasSize(2);

        assertThat(rozpakuj(eksport("zestaw", "pk-f", "obrazki", "false")).keySet()).noneMatch(k -> k.startsWith("obrazy/"));

        JsonNode r = importuj(eksport("zestaw", "pk-f", "obrazki", "false"), false);
        assertThat(r.path("bledy")).isEmpty();
        assertThat(r.path("zestawy")).hasSize(1);
        assertThat(r.path("zestawy").get(0).path("stan").asText()).isEqualTo("bez zmian");
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM item_set", Integer.class)).isEqualTo(zestawowPrzed);
    }

    @Test
    @DisplayName("[R-113] filtr „słabe” i „zgłoszone”: zestawy z pasującymi pytaniami w całości, w raport.json skuteczność i zgłoszenia")
    void eksportFiltrow() throws Exception {
        importuj(zip(paczka("pk-g", "Pytanie G", true)), false);
        for (int i = 0; i < 5; i++) {
            jdbc.update("INSERT INTO answer_event(id, student_id, set_id, item_key, correct, at) VALUES (?, 1, 'pk-g', 'pk-g-02', ?, '2026-12-30T10:00:00Z')",
                "pk-g-" + i, i == 0 ? 1 : 0);
        }
        Map<String, byte[]> pliki = rozpakuj(eksport("filtr", "slabe"));
        assertThat(pliki.keySet().stream().filter(k -> k.startsWith("zestawy/"))).containsExactly("zestawy/pk-g.json");
        assertThat(mapper.readTree(pliki.get("zestawy/pk-g.json")).path("pytania")).as("zestaw w całości").hasSize(2);
        JsonNode raport = mapper.readTree(pliki.get("raport.json"));
        assertThat(raport.path("pasujacych").asInt()).isEqualTo(1);
        JsonNode slabe = null;
        for (JsonNode p : raport.path("pytania")) if (p.path("id").asText().equals("pk-g-02")) slabe = p;
        assertThat(slabe.path("odpowiedzi").asInt()).isEqualTo(5);
        assertThat(slabe.path("skutecznosc").asInt()).isEqualTo(20);
        assertThat(slabe.path("pasuje").asBoolean()).isTrue();

        mvc.perform(get("/api/material/paczka").param("filtr", "zgloszone").param("zestaw", "pk-g").with(user("rodzic").roles("ADMIN")))
            .andExpect(status().isNotFound());
        jdbc.update("INSERT INTO question_report(student_id, set_id, item_key, question, answers, reason, comment, created_at) "
            + "VALUES (1, 'pk-g', 'pk-g-01', 'q', '[]', 'niejasne', 'nie rozumiem', '2026-12-30T10:00:00Z')");
        JsonNode zgl = mapper.readTree(rozpakuj(eksport("filtr", "zgloszone", "zestaw", "pk-g")).get("raport.json"));
        JsonNode p1 = null;
        for (JsonNode p : zgl.path("pytania")) if (p.path("id").asText().equals("pk-g-01")) p1 = p;
        assertThat(p1.path("zgloszenia").get(0).path("komentarz").asText()).isEqualTo("nie rozumiem");
        assertThat(p1.toString()).as("bez danych ucznia").doesNotContain("student", "uczen");

        mvc.perform(get("/api/material/paczka").param("filtr", "byle").with(user("rodzic").roles("ADMIN")))
            .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("[R-115] podgląd pokazuje treść zmian: było i jest, nowe bez „było”, usunięte bez „jest”; po ponownym imporcie nic")
    void podgladPokazujeTresc() throws Exception {
        JsonNode nowy = importuj(zip(paczka("pk-r", "Stara treść", true)), false).path("zestawy").get(0).path("tresci");
        assertThat(nowy.size()).isEqualTo(2);
        assertThat(nowy.get(0).path("bylo").isNull()).isTrue();
        assertThat(nowy.get(0).path("jest").path("kod").asText()).isEqualTo("int a = 1;");

        byte[] p = zip(paczka("pk-r", "Nowa treść", false));
        JsonNode tresci = importuj(p, true).path("zestawy").get(0).path("tresci");
        assertThat(tresci.size()).isEqualTo(2);
        String obraz = " [obraz " + MagazynObrazow.sciezka(HEX, "svg") + "]";
        JsonNode zmienione = tresci.get(0), usuniete = tresci.get(1);
        assertThat(zmienione.path("id").asText()).isEqualTo("pk-r-01");
        assertThat(zmienione.path("bylo").path("pytanie").asText()).isEqualTo("Stara treść" + obraz);
        assertThat(zmienione.path("jest").path("pytanie").asText()).isEqualTo("Nowa treść" + obraz);
        assertThat(zmienione.path("jest").path("odpowiedzi").get(0).asText()).isEqualTo("A");
        assertThat(usuniete.path("id").asText()).isEqualTo("pk-r-02");
        assertThat(usuniete.path("bylo").path("pytanie").asText()).isEqualTo("Drugie pytanie");
        assertThat(usuniete.path("jest").isNull()).isTrue();

        importuj(p, false);
        assertThat(importuj(p, true).path("zestawy").get(0).path("tresci").size()).isZero();
    }

    @Test
    @DisplayName("[R-115] duża paczka: treści ograniczone, a lista identyfikatorów pełna")
    void duzaPaczkaMaOgraniczoneTresci() throws Exception {
        StringBuilder pytania = new StringBuilder();
        for (int i = 1; i <= 205; i++) {
            pytania.append(i == 1 ? "" : ",").append("{\"id\": \"pk-duzy-%d\", \"tresc\": \"Pytanie %d\", \"odpowiedzi\": [\"A\"]}".formatted(i, i));
        }
        Map<String, byte[]> m = paczka("pk-duzy", "x", false);
        m.put("zestawy/pk-duzy.json", ("{\"format\": 1, \"id\": \"pk-duzy\", \"temat\": \"it-test-paczka\", \"nazwa\": \"Duży\", \"pytania\": ["
            + pytania + "]}").getBytes(StandardCharsets.UTF_8));
        JsonNode z = importuj(zip(m), true).path("zestawy").get(0);
        assertThat(z.path("nowe").size()).isEqualTo(205);
        assertThat(z.path("tresci").size()).isEqualTo(200);
    }
}
