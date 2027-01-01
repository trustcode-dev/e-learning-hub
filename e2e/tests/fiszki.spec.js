// R-119: fiszki — odwracanie kart, samoocena, karta „nie wiedziałem” wraca w serii; nic nie liczy się do celu.
const { test, expect } = require("./fixtury");
const h = require("./pomocnicze");

test("[R-119] fiszki: przód i tył karty, „nie wiedziałem” wraca, podsumowanie, postęp celu bez zmian", async ({ browser }) => {
  const rodzic = await (await browser.newContext()).newPage();
  await h.zalogujRodzica(rodzic);
  const zid = "e2e-fiszki-" + Date.now();
  await h.nowyZestaw(rodzic, zid, "pies = dog ; zwierzę domowe\nkot = cat\nkoń = horse\nSsaki? = wieloryb & nietoperz | rekin, pingwin");
  const nazwa = "E2E fiszki " + Date.now();
  await h.ustawCel(rodzic, { nazwa, obszar: "angielski", zestawy: [zid], pytan: 4, powtorek: 1 });

  const uczen = await (await browser.newContext()).newPage();
  const karta = await h.startUcznia(uczen, "Sebastian", nazwa);
  await expect(karta).toContainText("Poznane w trybie nauki: 0 z 4");
  await karta.locator("[data-fiszki-goal]").click();
  await expect(uczen).toHaveURL(/tryb=fiszki/);
  await expect(uczen.locator("#flash")).toBeVisible();
  await expect(uczen.locator("#quiz")).toBeHidden();

  const odp = { pies: "dog", kot: "cat", "koń": "horse", "Ssaki?": "wieloryb, nietoperz" };
  let pierwsza = null, razyPierwsza = 0;
  for (let n = 0; n < 20; n++) {
    if (await uczen.locator("#scrEnd").isVisible()) break;
    const przod = (await uczen.locator("#flashFront").innerText()).trim();
    await expect(uczen.locator("#flashCard")).not.toHaveClass(/odwrocona/);
    await expect(uczen.locator("#flashOceny")).toBeHidden();
    if (n % 2) await uczen.keyboard.press("Space"); else await uczen.locator("#flashCard").click();
    await expect(uczen.locator("#flashCard")).toHaveClass(/odwrocona/);   // karta odwrócona w 3D
    await expect(uczen.locator("#flashOceny")).toBeVisible();
    await expect(uczen.locator("#flashBack")).toContainText(odp[przod]);
    await expect(uczen.locator("#flashBack .pyt")).toContainText(przod);   // pytanie przypomniane na tyle
    if (n === 0) {   // obrót w obie strony: z powrotem do pytania i znowu na odpowiedź; ocena zostaje dostępna
      await uczen.locator("#flashCard").click();
      await expect(uczen.locator("#flashCard")).not.toHaveClass(/odwrocona/);
      await expect(uczen.locator("#flashOceny")).toBeVisible();
      await uczen.keyboard.press("Space");
      await expect(uczen.locator("#flashCard")).toHaveClass(/odwrocona/);
    }
    if (przod === "pies") await expect(uczen.locator("#flashBack")).toContainText("zwierzę domowe");
    if (pierwsza === null) pierwsza = przod;
    if (przod === pierwsza && razyPierwsza++ === 0) await uczen.locator('#flashOceny [data-ocena="0"]').click();   // nie wiedziałem → wróci
    else if (n === 1) {   // przesunięcie karty w prawo = wiedziałem
      const b = await uczen.locator("#flashCard").boundingBox();
      await uczen.mouse.move(b.x + b.width * 0.3, b.y + b.height / 2);
      await uczen.mouse.down();
      await uczen.mouse.move(b.x + b.width * 0.8, b.y + b.height / 2, { steps: 5 });
      await uczen.mouse.up();
    } else await uczen.keyboard.press("3");   // wiedziałem
    // karta odlatuje, potem wjeżdża następna (albo koniec serii)
    await expect(uczen.locator("#flashCard:not(.odwrocona), #scrEnd:visible").first()).toBeVisible();
  }
  expect(razyPierwsza, "karta „nie wiedziałem” wróciła w tej samej serii").toBe(2);
  await expect(uczen.locator("#scrEnd")).toBeVisible();
  await expect(uczen.locator("#endScore")).toHaveText("😎 3 · 🤔 0 · 😕 1");
  await expect(uczen.locator("#endMistakes")).toContainText(pierwsza);
  await expect(uczen.locator("#testBtn")).toHaveText("Ćwicz w nauce");

  // fiszki nie liczą się do celu
  await uczen.click("#homeBtn");
  await uczen.waitForURL(/\/$/);
  await expect(uczen.locator("section.goal", { hasText: nazwa })).toContainText("Poznane w trybie nauki: 0 z 4");
});
