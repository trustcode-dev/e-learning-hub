package pl.nauka.material;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Parser formatu importu (R-01, R-02) — ten sam co w apps/angielski:
 * {@code pytanie = odp1 / odp2 | błędna1, błędna2 ; podpowiedź}.
 * R-118: wielokrotny wybór — dobre odpowiedzi rozdzielone „ & ” (trzeba zaznaczyć wszystkie):
 * {@code Które flagi są w authenticatorData? = UP & UV | XY, ZZ ; wyjaśnienie}.
 * Puste linie oraz zaczynające się od // lub # są pomijane.
 */
public final class SetParser {

    public record Item(String key, String question, List<String> answers, List<String> wrong, String hint, boolean reversed, boolean multi) {
        public Item(String key, String question, List<String> answers, List<String> wrong, String hint, boolean reversed) {
            this(key, question, answers, wrong, hint, reversed, false);
        }
    }

    private static final Pattern MULTI = Pattern.compile("(?:^|\\s)&(?:\\s|$)");

    public record LineError(int line, String text, String why) {}

    public record Result(List<Item> items, List<LineError> errors) {}

    private static final Pattern DASH = Pattern.compile("\\s[-–—]\\s");

    private SetParser() {}

    public static String key(String question, String firstAnswer) {
        return question + "→" + firstAnswer;
    }

    public static Result parse(String text, boolean reverse) {
        List<Item> items = new ArrayList<>();
        List<LineError> errors = new ArrayList<>();
        String[] lines = text == null ? new String[0] : text.split("\\r?\\n");
        for (int ln = 0; ln < lines.length; ln++) {
            String line = lines[ln].trim();
            if (line.isEmpty() || line.startsWith("//") || line.startsWith("#")) continue;
            int i = line.indexOf('=');
            int sepLen = 1;
            if (i < 0) {
                Matcher m = DASH.matcher(line);
                if (m.find()) { i = m.start(); sepLen = m.end() - m.start(); }
            }
            if (i < 0) { errors.add(new LineError(ln + 1, line, "brak znaku „=”")); continue; }
            String q = line.substring(0, i).trim();
            String rest = line.substring(i + sepLen).trim();
            String hint = "";
            int sc = rest.indexOf(';');
            if (sc >= 0) { hint = rest.substring(sc + 1).trim(); rest = rest.substring(0, sc).trim(); }
            String wrongPart = "";
            int bar = rest.indexOf('|');
            if (bar >= 0) { wrongPart = rest.substring(bar + 1).trim(); rest = rest.substring(0, bar).trim(); }
            boolean multi = MULTI.matcher(rest).find();
            List<String> answers = multi ? Arrays.stream(MULTI.split(rest)).map(String::trim).filter(x -> !x.isEmpty()).toList() : split(rest, "/");
            List<String> wrong = wrongPart.isEmpty() ? List.of() : split(wrongPart, ",");
            if (q.isEmpty() || answers.isEmpty()) { errors.add(new LineError(ln + 1, line, "puste pytanie albo odpowiedź")); continue; }
            if (multi && (answers.size() < 2 || wrong.isEmpty())) {
                errors.add(new LineError(ln + 1, line, "wielokrotny wybór: co najmniej 2 dobre (rozdzielone „ & ”) i 1 błędna po „|”"));
                continue;
            }
            items.add(new Item(key(q, answers.get(0)), q, answers, wrong, hint, false, multi));
            if (reverse && !multi && !q.contains("___")) {
                items.add(new Item(key(answers.get(0), q), answers.get(0), List.of(q), List.of(), "", true));
            }
        }
        return new Result(items, errors);
    }

    private static List<String> split(String s, String sep) {
        return Arrays.stream(s.split(Pattern.quote(sep))).map(String::trim).filter(x -> !x.isEmpty()).toList();
    }
}
