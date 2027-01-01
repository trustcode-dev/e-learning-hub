// R-118: pytania wielokrotnego wyboru — „Zaznacz N odpowiedzi”, wszystko albo nic, poprawka po błędzie.
const { test, expect } = require("./fixtury");
const h = require("./pomocnicze");

test("[R-118] wielokrotny wybór w „Ćwicz”: liczba dobrych, błąd i poprawka, wzór ze wszystkimi dobrymi, koniec rundy", async ({ browser }) => {
  const rodzic = await (await browser.newContext()).newPage();
  await h.zalogujRodzica(rodzic);
  const zid = "e2e-wiele-" + Date.now();
  await h.nowyZestaw(rodzic, zid, "Które są ssakami? = pies & kot | wróbel, karp, żaba ; karmią młode mlekiem\nKtóre liczby są parzyste? = 2 & 4 & 8 | 3, 5");
  const nazwa = "E2E wiele " + Date.now();
  await h.ustawCel(rodzic, { nazwa, obszar: "angielski", zestawy: [zid], pytan: 2, powtorek: 1, nauka: "wpisywanie", test: "wpisywanie" });

  const uczen = await (await browser.newContext()).newPage();
  const karta = await h.startUcznia(uczen, "Sebastian", nazwa);
  const gid = h.goalIdZ(await karta.locator("a.go").getAttribute("href"));
  const r = await uczen.request.get(`/api/goals/${gid}/items`);
  const pytania = new Map((await r.json()).map(it => [it.setId + "|" + it.key, it]));
  expect([...pytania.values()].every(it => it.multi)).toBeTruthy();
  await karta.locator("a.go").click();

  // „Poznaj” pokazuje wszystkie dobre odpowiedzi
  await expect(uczen.locator("#introQ")).toContainText(/pies, kot|2, 4, 8/);
  while (await uczen.locator("#introNext").isVisible()) await uczen.locator("#introNext").click();

  // pierwsze pytanie: zaznaczanie zamiast wpisywania, mimo „wpisywanie” w celu
  await expect(uczen.locator("#multiInfo")).toBeVisible();
  await expect(uczen.locator("#typeForm")).toBeHidden();
  let it = pytania.get(await uczen.locator("#quiz").getAttribute("data-item"));
  await expect(uczen.locator("#multiInfo")).toContainText(`Zaznacz ${it.answers.length} odpowiedzi`);
  const opcja = v => uczen.locator(`#choices button[data-v="${v}"]`);

  // błąd: jedna dobra mniej, jedna zła więcej → „Sprawdź” aktywne dopiero przy właściwej liczbie zaznaczeń
  await expect(uczen.locator("#multiOk")).toBeDisabled();
  const zle = await uczen.locator("#choices button").evaluateAll((bs, dobre) => bs.map(b => b.dataset.v).filter(v => !dobre.includes(v)), it.answers);
  for (const a of it.answers.slice(1)) await opcja(a).click();
  await expect(uczen.locator("#multiOk")).toBeDisabled();
  await opcja(zle[0]).click();
  await expect(uczen.locator("#multiOk")).toBeEnabled();
  await uczen.click("#multiOk");
  await expect(uczen.locator("#fb")).toContainText("Poprawnie: " + it.answers.join(", "));
  await expect(opcja(zle[0])).toBeDisabled();   // poprawka: złe wyłączone

  // poprawka: zaznacz wszystkie dobre
  for (const a of it.answers) await opcja(a).click();
  await uczen.click("#multiOk");
  await expect(uczen.locator("#fb")).toContainText("teraz dobrze");
  await expect(opcja(it.answers[0])).toHaveClass(/good/);
  await uczen.locator("#nextBtn").click();

  // reszta rundy na dobrze aż do końca
  for (let n = 0; n < 20; n++) {
    await expect(uczen.locator("#multiOk:visible, #scrEnd:visible").first()).toBeVisible();
    if (await uczen.locator("#scrEnd").isVisible()) break;
    it = pytania.get(await uczen.locator("#quiz").getAttribute("data-item"));
    for (const a of it.answers) await opcja(a).click();
    await uczen.click("#multiOk");
    await expect(uczen.locator("#fb")).toContainText("Dobrze");
    await uczen.locator("#nextBtn").click();
  }
  await expect(uczen.locator("#scrEnd")).toBeVisible();

});
