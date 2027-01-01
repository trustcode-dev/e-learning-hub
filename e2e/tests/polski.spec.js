// Obszar Polski: dyktando z polskim lektorem (R-11) i ścisłe ocenianie pisowni (R-116).
const { test, expect } = require("./fixtury");
const h = require("./pomocnicze");

test.describe.configure({ mode: "serial" });

const PACZKA = h.zip({
  "obszary.json": JSON.stringify({ format: 1, obszary: [{ id: "polski", nazwa: "Polski" }],
    tematy: [{ id: "e2e-polski", obszar: "polski", nazwa: "E2E Polski", app: "cwicz" }] }),
  "zestawy/e2e-dyktando.json": JSON.stringify({ format: 1, id: "e2e-dyktando", temat: "e2e-polski", nazwa: "E2E Dyktando",
    pytania: [["żółw", "01"], ["góra", "02"]].map(([s, n]) => ({ id: "e2e-dyktando-" + n, tresc: `[dyktuj ${s}] Napisz słowo, które słyszysz.`, odpowiedzi: [s], wyjasnienie: "ó" })) }),
  "zestawy/e2e-wielka.json": JSON.stringify({ format: 1, id: "e2e-wielka", temat: "e2e-polski", nazwa: "E2E Wielka litera",
    pytania: [{ id: "e2e-wielka-01", tresc: "Mieszkam w ___.", odpowiedzi: ["Warszawie"], bledne: ["warszawie"], wyjasnienie: "nazwy miast wielką literą" }] }),
});

/** Lektor na niby z głosem angielskim i polskim: zapisuje tekst i język. */
const lektor = () => {
  window.__mowa = [];
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  Object.defineProperty(window, "speechSynthesis", { value: {
    speaking: false, pending: false, cancel() {}, resume() {}, onvoiceschanged: null,
    getVoices: () => [{ name: "Google UK English Female", lang: "en-GB" }, { name: "Google polski", lang: "pl-PL" }],
    speak(u) { window.__mowa.push([u.text, u.lang]); setTimeout(() => { if (u.onstart) u.onstart(); if (u.onend) u.onend(); }, 20); } } });
};

test("[R-11][R-116] dyktando: polski lektor, tekst ukryty, zawsze wpisywanie, bez polskich liter = błąd", async ({ browser }) => {
  const rodzic = await (await browser.newContext()).newPage();
  await h.zalogujRodzica(rodzic);
  await rodzic.click("nav [data-tab=material]");
  await rodzic.locator("#paczkaPlik").setInputFiles({ name: "polski.zip", mimeType: "application/zip", buffer: PACZKA });
  await rodzic.locator("#paczkaZastosuj").click();
  await expect(rodzic.locator("#paczkaMsg")).toHaveText("Zastosowano — materiał jest w bazie.");
  await rodzic.click("nav [data-tab=goals]");
  await h.nowyFormularz(rodzic);
  await h.ustawCel(rodzic, { nazwa: "E2E dyktando", obszar: "polski", zestawy: ["e2e-dyktando"], powtorek: 1, nauka: "wybor" });

  const ctx = await browser.newContext();
  await ctx.addInitScript(lektor);
  const u = await ctx.newPage();
  const karta = await h.startUcznia(u, "Sebastian", "E2E dyktando");
  const ans = await h.odpowiedzi(u, h.goalIdZ(await karta.locator("a.go").getAttribute("href")));
  await karta.locator("a.go").click();
  await u.locator("#introNext").click();
  await u.locator("#introNext").click();

  await expect(u.locator("#typeForm")).toBeVisible();
  await expect(u.locator("#choices")).toBeHidden();
  await expect(u.locator("#q .transcript")).toBeHidden();
  await expect(u.locator("#q")).not.toContainText("[dyktuj");
  const slowo = ans.get(await u.locator("#quiz").getAttribute("data-item"));
  await u.evaluate(() => { window.__mowa = []; });
  await u.locator("#q .lis").first().click();
  await expect.poll(() => u.evaluate(() => window.__mowa)).toContainEqual([slowo, "pl-PL"]);

  await u.fill("#typeIn", slowo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l"));
  await u.press("#typeIn", "Enter");
  await expect(u.locator("#fb.no")).toContainText("polskie litery");
  await u.fill("#typeIn", slowo);
  await u.press("#typeIn", "Enter");
  await expect(u.locator("#fb.ok")).toBeVisible();
});

test("[R-116] wybór „warszawie” to błąd; w panelu ustawienia porównania są zablokowane", async ({ browser }) => {
  const rodzic = await (await browser.newContext()).newPage();
  await h.zalogujRodzica(rodzic);
  await rodzic.selectOption("#gArea", "polski");
  for (const id of ["#mCase", "#mPolish", "#mTypo"]) {
    await expect(rodzic.locator(id)).toBeDisabled();
    await expect(rodzic.locator(id)).not.toBeChecked();
  }
  await expect(rodzic.locator("#mPunct")).toBeEnabled();
  await h.ustawCel(rodzic, { nazwa: "E2E wielka", obszar: "polski", zestawy: ["e2e-wielka"], powtorek: 1, nauka: "wybor" });

  const u = await (await browser.newContext()).newPage();
  const karta = await h.startUcznia(u, "Sebastian", "E2E wielka");
  await karta.locator("a.go").click();
  await u.locator("#introNext").click();
  await u.locator('#choices button[data-v="warszawie"]').click();
  await expect(u.locator("#fb.no")).toContainText("Warszawie");
  await u.locator('#choices button[data-v="Warszawie"]').click();
  await expect(u.locator("#fb.ok")).toBeVisible();
});
