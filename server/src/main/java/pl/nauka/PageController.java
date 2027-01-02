package pl.nauka;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;

/** Krótkie adresy: panel administratora i katalogi aplikacji (apps/nazwa/ → index.html). */
@Controller
public class PageController {

    @GetMapping({"/admin", "/admin/"})
    public String admin() {
        return "redirect:/admin/index.html";
    }

    /** R-116: własna strona logowania (hasło albo klucz dostępu); POST /login obsługuje Spring Security. */
    @GetMapping("/login")
    public String login() {
        return "forward:/login.html";
    }

    /** R-120: publiczny opis formatu materiału — link do wysłania każdemu, kto ma przygotować paczkę. */
    @GetMapping({"/format", "/format/"})
    public String format() {
        return "forward:/format/index.html";
    }

    @GetMapping("/apps/{name:[a-z0-9-]+}/")
    public String app(@PathVariable String name) {
        return "forward:/apps/" + name + "/index.html";
    }

    @GetMapping("/apps/{name:[a-z0-9-]+}")
    public String appNoSlash(@PathVariable String name) {
        return "redirect:/apps/" + name + "/";
    }
}
