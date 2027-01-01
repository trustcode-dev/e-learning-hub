// R-116: logowanie rodzica kluczem dostępu (passkey) — wirtualny czytnik Chromium udaje odcisk palca.
const { test, expect } = require("./fixtury");
const h = require("./pomocnicze");

/** Wirtualny czytnik „w telefonie”: klucz zapisany w urządzeniu, palec zawsze potwierdzony. */
async function wirtualnyCzytnik(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: {
    protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true } });
}

test("[R-116] klucz dostępu: dodanie w panelu, logowanie odciskiem palca bez hasła, usunięcie", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "wirtualny czytnik WebAuthn jest tylko w Chromium");
  await wirtualnyCzytnik(page);
  await h.zalogujRodzica(page, "uczniowie");

  const karta = page.locator("#kluczeKarta");
  await expect(karta).toBeVisible();
  const nazwa = "Czytnik e2e " + Date.now();
  page.on("console", m => console.log("[konsola]", m.type(), m.text()));
  page.on("pageerror", e => console.log("[błąd strony]", e.message));
  await karta.locator("#kluczNazwa").fill(nazwa);
  // diagnostyka: co zasłania albo chowa przycisk
  console.log("[diag]", JSON.stringify(await page.evaluate(() => {
    const b = document.getElementById("kluczDodaj");
    const chain = [];
    for (let e = b; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      chain.push(`${e.tagName}#${e.id}.${e.className} d=${cs.display} v=${cs.visibility} w=${e.getBoundingClientRect().width}`);
    }
    return { hash: location.hash, url: location.href, chain };
  })));
  await karta.locator("#kluczDodaj").click();
  await expect(karta.locator("#kluczMsg")).toContainText("Gotowe");
  const wpis = karta.locator("[data-klucz]", { hasText: nazwa });
  await expect(wpis).toHaveCount(1);

  // wylogowanie i powrót: strona logowania po polsku, przycisk klucza, bez wpisywania hasła
  await page.click("#logout");
  await page.waitForURL(/\/$/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.locator("#klucz")).toBeVisible();
  await page.click("#klucz");
  await expect(page).toHaveURL(/\/admin/);
  await expect(page.locator("#gArea option").first()).toBeAttached();

  // klucz pokazuje ostatnie użycie; usunięcie (np. zgubiony telefon)
  await page.click('nav [data-tab="uczniowie"]');
  page.once("dialog", d => d.accept());
  await karta.locator("[data-klucz]", { hasText: nazwa }).getByRole("button", { name: "Usuń" }).click();
  await expect(karta.locator("#kluczMsg")).toContainText("Usunięto");
  await expect(karta.locator("[data-klucz]", { hasText: nazwa })).toHaveCount(0);
});

test("[R-116] strona logowania: zły login albo hasło po polsku, logowanie hasłem dalej działa", async ({ page }) => {
  await page.goto("/admin");
  await page.fill("#username", "rodzic");
  await page.fill("#password", "zle-haslo-123");
  await page.locator("button[type=submit]").click();
  await expect(page).toHaveURL(/\/login\?error/);
  await expect(page.locator("#msg")).toContainText("Zły login albo hasło");
  await h.zalogujRodzica(page);
});
