// R-120: publiczny opis formatu materiału — link z panelu, przykładowa paczka, sprawdzanie paczki zgodne z serwerem.
const { test, expect } = require("./fixtury");
const fs = require("fs");
const h = require("./pomocnicze");

const plik = (buffer, name = "paczka.zip") => ({ name, mimeType: "application/zip", buffer });
const pobrany = async (page, sel) => { const [d] = await Promise.all([page.waitForEvent("download"), page.click(sel)]); return { nazwa: d.suggestedFilename(), dane: fs.readFileSync(await d.path()) }; };

test("[R-120] opis formatu bez logowania: przykład, polecenie dla AI, obrazki, pobrana strona działa z pliku", async ({ page, browser }, info) => {
  await page.goto("/format/");
  await expect(page.locator("html")).toHaveAttribute("data-gotowe", "1");
  await expect(page.locator("#pokazZestaw")).toContainText("przyklad-planety-start-01");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.fill("#aiTemat", "Dinozaury");
  await expect(page.locator("#polecenie")).toContainText("Temat: Dinozaury");

  // własne SHA-256 (strona po http w sieci domowej) daje to samo co przeglądarka
  expect(await page.evaluate(async () => { for (const n of [0, 1, 55, 56, 63, 64, 65, 1000]) { const b = new Uint8Array(n).map((_, i) => i * 7); if (NaukaFormat.sha256js(b) !== await NaukaFormat.sha256(b)) return n; } return "ok"; })).toBe("ok");

  await page.locator("#obrazy").setInputFiles({ name: "kropka.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
  await expect(page.locator("#obrazyWynik code")).toHaveText(/^\[obraz sha256:[0-9a-f]{64}\.svg\]$/);

  const przyklad = await pobrany(page, "#pobierzPrzyklad");
  await page.locator("#paczka").setInputFiles(plik(przyklad.dane));
  await expect(page.locator("#wynik .ok")).toContainText("Paczka jest poprawna");
  await expect(page.locator("#wynik .warn")).toHaveCount(0);

  const strona = await pobrany(page, "#pobierzStrone");
  const sciezka = info.outputPath(strona.nazwa);
  fs.writeFileSync(sciezka, strona.dane);
  const obok = await (await browser.newContext()).newPage();
  await obok.goto("file://" + sciezka);
  await obok.locator("#paczka").setInputFiles(plik(przyklad.dane));
  await expect(obok.locator("#wynik .ok")).toBeVisible();
  await obok.context().close();
});

test("[R-120] sprawdzanie na stronie zgadza się z podglądem importu na serwerze", async ({ page }) => {
  await h.zalogujRodzica(page, "material");
  await expect(page.locator("#opisFormatu #formatOtworz")).toHaveAttribute("href", "/format/");

  const P = (n, zmiany) => ({ id: `e2e-format-0${n}`, tresc: "Pytanie " + n, odpowiedzi: ["tak"], bledne: ["nie", "może"], wyjasnienie: "Bo tak.", trudnosc: 10, ...zmiany });
  const zle = [P(1, { odpowiedzi: [] }), P(2, { bledne: ["tak", "nie"] }), P(3, { bledne: ["nie", " nie "] }), P(4, { trudnosc: 101 }), P(5, { tresc: " " }),
    P(6, { wielokrotny: true }), P(7, { wielokrotny: true, odpowiedzi: ["a", "b", "c", "d", "e"], bledne: ["f", "g", "h", "i"] }),
    P(8, { tresc: `[obraz sha256:${"0".repeat(64)}.png] Co to?` }), P(9, { tresc: "[obraz sha256:zly.png] Co to?" }), P(1, {})];
  const ostrzezenia = [P(1, { wyjasnienie: "" }), P(2, { trudnosc: undefined }), P(3, { odpowiedzi: ["bardzo długa odpowiedź, która się zdradza"] })];
  const paczka = pytania => h.zip({
    "obszary.json": JSON.stringify({ format: 1, tematy: [{ id: "it-e2e-format", obszar: "it", nazwa: "E2E Format", app: "cwicz" }] }),
    "zestawy/e2e-format.json": JSON.stringify({ format: 1, id: "e2e-format", temat: "it-e2e-format", nazwa: "E2E Format", pytania }) });
  const token = decodeURIComponent((await page.context().cookies()).find(c => c.name === "XSRF-TOKEN").value);
  const serwer = async dane => (await page.request.post("/api/material/paczka?proba=true", { headers: { "X-XSRF-TOKEN": token }, multipart: { plik: plik(dane) } })).json();
  const pytania = l => l.map(x => (typeof x === "string" ? x : `${x.pytanie}`).match(/e2e-format-0\d/)[0]).sort();

  const przyklad = await (async () => { await page.goto("/format/"); return pobrany(page, "#pobierzPrzyklad"); })();
  const rp = await serwer(przyklad.dane);
  expect(rp.bledy).toEqual([]);
  expect(rp.ostrzezenia).toEqual([]);

  for (const lista of [zle, ostrzezenia]) {
    const dane = paczka(lista), s = await serwer(dane);
    const tu = await page.evaluate(b64 => NaukaFormat.sprawdz(Uint8Array.from(atob(b64), c => c.charCodeAt(0))), dane.toString("base64"));
    expect(pytania(tu.bledy)).toEqual(pytania(s.bledy));
    expect(pytania(tu.ostrz)).toEqual(pytania(s.ostrzezenia));
  }
});
