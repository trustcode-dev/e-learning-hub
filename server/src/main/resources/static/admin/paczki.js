/*
 * Panel rodzica, zakładka „Materiał”: eksport wybranej części materiału (R-113), import paczki z podglądem
 * zmian (R-96) i treścią „było / jest” (R-115) oraz raport braków materiału (R-99). Komponenty Preact + htm bez budowania (R-59).
 */
import { html, render, useState } from "/apps/wspolne/vendor/preact-htm.js";
import { ile } from "/apps/wspolne/ui.js";
import { csrf } from "/apps/wspolne/api.js";

const PYTANIA = ["pytanie", "pytania", "pytań"], ZESTAWY = ["zestaw", "zestawy", "zestawów"], OBRAZKI = ["obrazek", "obrazki", "obrazków"];
const BLEDY = ["błąd", "błędy", "błędów"], OSTRZEZENIA = ["ostrzeżenie", "ostrzeżenia", "ostrzeżeń"], TEMATY = ["temat", "tematy", "tematów"];
const rozmiar = b => b >= 1048576 ? (b / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";

/**
 * Wysłanie paczki z paskiem postępu (paczka może mieć setki MB, na malinkę idzie długo).
 * @param {File} plik @param {boolean} proba @param {(pct: number) => void} onProgress
 */
export function wyslijPaczke(plik, proba, onProgress) {
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append("plik", plik);
    const x = new XMLHttpRequest();
    x.open("POST", `/api/material/paczka?proba=${proba}`);
    x.setRequestHeader("X-XSRF-TOKEN", csrf());
    x.setRequestHeader("Accept", "application/json");
    x.upload.onprogress = e => e.lengthComputable && onProgress(Math.round(e.loaded * 100 / e.total));
    x.onload = () => {
      let d = null; try { d = JSON.parse(x.responseText); } catch (e) { /* np. 413 z nginx */ }
      if (x.status >= 200 && x.status < 300) resolve(d);
      else reject(new Error((d && (d.message || d.error)) || (x.status === 413 ? "Paczka za duża dla serwera (nginx: client_max_body_size)" : "błąd " + x.status)));
    };
    x.onerror = () => reject(new Error("Brak połączenia z serwerem"));
    x.send(fd);
  });
}

/** Podsumowanie raportu: ile czego zmieni import. */
export function podsumuj(r) {
  const z = r.zestawy || [];
  const suma = k => z.reduce((s, x) => s + (x[k] || []).length, 0);
  return {
    noweZestawy: z.filter(x => x.stan === "nowy").length,
    zmienioneZestawy: z.filter(x => x.stan === "zmieniony").length,
    bezZmian: z.filter(x => x.stan === "bez zmian").length,
    nowe: suma("nowe"), zmienione: suma("zmienione"), usuniete: suma("usuniete"),
    obrazkiNowe: r.obrazkiNowe || 0, obrazkiIstniejace: r.obrazkiIstniejace || 0,
    bledy: (r.bledy || []).length, ostrzezenia: (r.ostrzezenia || []).length
  };
}

/** Czy jest co zapisać: brak błędów i choć jedna zmiana. */
export const moznaZastosowac = r => {
  const p = podsumuj(r);
  return p.bledy === 0 && (p.noweZestawy + p.zmienioneZestawy + p.obrazkiNowe > 0);
};

const gdzie = u => [u.zestaw, u.pytanie].filter(Boolean).join(" · ");

function Uwagi({ lista, klasa, tytul, otwarte }) {
  if (!lista.length) return null;
  return html`<details class=${"uwagi " + klasa} open=${otwarte}>
    <summary><b>${tytul}</b></summary>
    <ul>${lista.slice(0, 300).map(u => html`<li>${gdzie(u) && html`<code>${gdzie(u)}</code> — `}${u.opis}</li>`)}</ul>
    ${lista.length > 300 && html`<p class="soft">…i ${lista.length - 300} więcej.</p>`}
  </details>`;
}

function Lista({ ids, etykieta }) {
  if (!ids || !ids.length) return null;
  return html`<details><summary>${etykieta}: ${ids.length}</summary>
    <div class="ids">${ids.slice(0, 200).map(i => html`<code>${i}</code> `)}${ids.length > 200 && html`<span class="soft">…i ${ids.length - 200} więcej</span>`}</div></details>`;
}

/* ---------- treść zmian „było / jest” (R-115) ---------- */
/**
 * Różnica dwóch tekstów po słowach (najdłuższy wspólny podciąg); znacznik obrazka to jedno słowo.
 * @returns {{ t: string, r: "=" | "-" | "+" }[]} kawałki: wspólne, usunięte, dodane
 */
export function roznica(a, b) {
  const slowa = s => (s || "").match(/\[[^\]\n]*\]|\s+|[^\s[]+|\[/g) || [];
  const x = slowa(a), y = slowa(b), n = x.length, m = y.length, out = [];
  const dodaj = (t, r) => { const o = out[out.length - 1]; if (o && o.r === r) o.t += t; else out.push({ t, r }); };
  if (n * m > 1e6) { if (n) dodaj(a, "-"); if (m) dodaj(b, "+"); return out; }   // bardzo długie teksty: bez szukania wspólnych słów
  const d = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) d[i][j] = x[i] === y[j] ? d[i + 1][j + 1] + 1 : Math.max(d[i + 1][j], d[i][j + 1]);
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && x[i] === y[j]) { dodaj(x[i], "="); i++; j++; }
    else if (i < n && (j >= m || d[i + 1][j] >= d[i][j + 1])) dodaj(x[i++], "-");
    else dodaj(y[j++], "+");
  }
  return out;
}

/** Obrazek z treści pytania; nowy obrazek z paczki trafia na serwer dopiero po „Zastosuj”, więc w podglądzie jest opis. */
function Obrazek({ p }) {
  const [brak, setBrak] = useState(false);
  return brak ? html`<span class="tag nowy">🖼️ nowy obrazek</span>` : html`<img class="zmimg" src=${"/obrazy/" + p} alt="obrazek" onError=${() => setBrak(true)} />`;
}

/** Tekst ze znacznikami [obraz …] zamienionymi na obrazki. */
const zObrazkami = t => t.split(/(\[obraz [a-z0-9][a-z0-9._\/-]*\])/).map(k => {
  const m = k.match(/^\[obraz (.+)\]$/);
  return m && !m[1].includes("..") ? html`<${Obrazek} key=${m[1]} p=${m[1]} />` : k;
});

const POLA = [["pytanie", "Pytanie"], ["odpowiedzi", "Odpowiedź"], ["bledne", "Błędne"], ["wyjasnienie", "Wyjaśnienie"], ["kod", "Kod"]];
const tekstPola = (tr, k) => { const v = tr && tr[k]; return Array.isArray(v) ? v.join(" | ") : v || ""; };

/** Pola, które się różnią między „było” i „jest”. */
export const zmienionePola = z => POLA.filter(([k]) => tekstPola(z.bylo, k) !== tekstPola(z.jest, k));

function Strona({ kawalki, znak, etykieta }) {
  const moje = kawalki.filter(k => k.r === "=" || k.r === znak);
  return html`<div class=${"strona " + (znak === "-" ? "bylo" : "jest")}><b>${etykieta}</b>
    <div class="t">${moje.length ? moje.map(k => k.r === "=" ? zObrazkami(k.t) : znak === "-" ? html`<del>${zObrazkami(k.t)}</del>` : html`<ins>${zObrazkami(k.t)}</ins>`)
      : html`<span class="soft">(puste)</span>`}</div></div>`;
}

function ZmianaPytania({ z }) {
  const pola = z.bylo && z.jest ? zmienionePola(z) : POLA.filter(([k]) => tekstPola(z.jest || z.bylo, k));
  return html`<div class="zmiana" data-pytanie=${z.id}><code class="soft">${z.id}</code>
    ${!pola.length && html`<p class="soft">Treść bez zmian — różni się tylko zapis techniczny.</p>`}
    ${pola.map(([k, nazwa]) => {
      const a = tekstPola(z.bylo, k), b = tekstPola(z.jest, k);
      if (!z.bylo || !z.jest) return html`<div class="pole" data-pole=${k}><span class="soft">${nazwa}</span><div class="t">${zObrazkami(a || b)}</div></div>`;
      const kawalki = roznica(a, b);
      return html`<div class="pole" data-pole=${k}><span class="soft">${nazwa}</span>
        <${Strona} kawalki=${kawalki} znak="-" etykieta="Było" /><${Strona} kawalki=${kawalki} znak="+" etykieta="Jest" /></div>`;
    })}</div>`;
}

function Tresci({ z }) {
  const t = z.tresci || [];
  const grupy = [
    ["zmienione", "👀 Zmienione — było / jest", t.filter(x => x.bylo && x.jest), z.zmienione],
    ["usuniete", "🗑️ Usunięte — treść", t.filter(x => !x.jest), z.usuniete],
    ["nowe", "🆕 Nowe — treść", t.filter(x => !x.bylo), z.nowe]];
  return grupy.filter(g => g[2].length).map(([id, tytul, lista, ids]) => html`<details class="tresci" data-grupa=${id} open=${id === "zmienione" && lista.length <= 10}>
    <summary><b>${tytul}: ${ids.length}</b></summary>
    ${lista.map(x => html`<${ZmianaPytania} key=${x.id} z=${x} />`)}
    ${ids.length > lista.length && html`<p class="soft">…i ${ids.length - lista.length} więcej (duża paczka — pokazana część treści).</p>`}</details>`);
}

/** Raport z podglądu albo zastosowania paczki. */
export function Raport({ r }) {
  const p = podsumuj(r);
  const zm = (r.zestawy || []).filter(x => x.stan !== "bez zmian");
  return html`<div class="raport" aria-live="polite">
    <div class="tiles">
      <div class="tile"><div class="k">nowe zestawy</div><div class="v">${p.noweZestawy}</div></div>
      <div class="tile"><div class="k">zmienione zestawy</div><div class="v">${p.zmienioneZestawy}</div></div>
      <div class="tile"><div class="k">bez zmian (pominięte)</div><div class="v">${p.bezZmian}</div></div>
      <div class="tile"><div class="k">nowe pytania</div><div class="v">${p.nowe}</div></div>
      <div class="tile"><div class="k">zmienione pytania</div><div class="v">${p.zmienione}</div></div>
      <div class=${"tile" + (p.usuniete ? " uwaga" : "")}><div class="k">usunięte pytania</div><div class="v">${p.usuniete}</div></div>
      <div class="tile"><div class="k">nowe obrazki (${p.obrazkiIstniejace} już są)</div><div class="v">${p.obrazkiNowe}</div></div>
    </div>
    <${Uwagi} lista=${r.bledy || []} klasa="err" tytul=${"⛔ " + ile(p.bledy, BLEDY) + " — popraw paczkę, import jest zablokowany"} otwarte=${true} />
    <${Uwagi} lista=${r.ostrzezenia || []} klasa="warnbox" tytul=${"⚠️ " + ile(p.ostrzezenia, OSTRZEZENIA) + " (nie blokują importu)"} otwarte=${false} />
    ${zm.length > 0 && html`<div class="tablewrap"><table class="mtab paczka">
      <thead><tr><th>Zestaw</th><th>Stan</th><th>Pytań</th><th>Zmiany</th></tr></thead>
      <tbody>${zm.map(z => html`<tr data-zestaw=${z.id}>
        <td><b>${z.nazwa}</b><br /><code class="soft">${z.id}</code></td>
        <td><span class=${"tag " + (z.stan === "nowy" ? "nowy" : "zm")}>${z.stan}</span></td>
        <td>${z.pytania}</td>
        <td><${Lista} ids=${z.nowe} etykieta="nowe" /><${Lista} ids=${z.zmienione} etykieta="zmienione" />
          <${Lista} ids=${z.usuniete} etykieta="usunięte (postęp zostaje w bazie)" /></td>
      </tr>${(z.tresci || []).length > 0 && html`<tr class="wtresci" data-tresci=${z.id}><td colspan="4"><${Tresci} z=${z} /></td></tr>`}`)}</tbody></table></div>`}
  </div>`;
}

/* ---------- eksport wybranego zakresu (R-113) ---------- */
export const FILTRY = [
  { id: "", nazwa: "wszystkie pytania" },
  { id: "zgloszone", nazwa: "ze zgłoszeniem 🚩" },
  { id: "slabe", nazwa: "słabe (poniżej 60% dobrych, min. 5 odpowiedzi)" },
  { id: "bez-wyjasnienia", nazwa: "bez wyjaśnienia" },
  { id: "bez-trudnosci", nazwa: "bez trudności" },
];

/** Adres eksportu dla wybranego zakresu; brak obszaru = cały materiał. */
export function adresEksportu({ obszar, tematy, filtr, obrazki }) {
  const q = new URLSearchParams();
  if (tematy.length) q.set("temat", tematy.join(","));
  else if (obszar) q.set("obszar", obszar);
  if (filtr) q.set("filtr", filtr);
  if (!obrazki) q.set("obrazki", "false");
  const s = q.toString();
  return "/api/material/paczka" + (s ? "?" + s : "");
}

function Eksport({ drzewo }) {
  const [obszar, setObszar] = useState(""), [tematy, setTematy] = useState(/** @type {string[]} */ ([]));
  const [filtr, setFiltr] = useState(""), [obrazki, setObrazki] = useState(true);
  const [czeka, setCzeka] = useState(false), [msg, setMsg] = useState(null);
  const a = drzewo.find(x => x.id === obszar);
  const pytan = t => t.sets.reduce((n, z) => n + z.items, 0);
  const zestawow = a ? (tematy.length ? a.topics.filter(t => tematy.includes(t.id)) : a.topics).reduce((n, t) => n + t.sets.length, 0)
    : drzewo.reduce((n, x) => n + x.topics.reduce((m, t) => m + t.sets.length, 0), 0);
  const url = adresEksportu({ obszar, tematy, filtr, obrazki });

  function przelacz(id) { setTematy(tematy.includes(id) ? tematy.filter(x => x !== id) : [...tematy, id]); setMsg(null); }
  async function pobierz() {
    setCzeka(true); setMsg(null);
    try {
      const r = await fetch(url, { credentials: "same-origin", headers: { Accept: "application/zip, application/json" } });
      if (!r.ok) {
        let d = null; try { d = await r.json(); } catch (e) { /* bez treści */ }
        throw new Error((d && (d.message || d.error)) || "błąd " + r.status);
      }
      const nazwa = ((r.headers.get("Content-Disposition") || "").match(/filename="?([^";]+)/) || [])[1] || "material.zip";
      const blob = await r.blob();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob); link.download = nazwa;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      setMsg({ ok: true, t: `Pobrano ${nazwa} (${rozmiar(blob.size)}).` });
    } catch (x) { setMsg({ ok: false, t: x.message }); }
    setCzeka(false);
  }

  return html`<section class="card" id="paczkaEksportKarta">
    <h2>⬇️ Eksport materiału</h2>
    <p class="soft" style="margin-top:0">Pobierz tylko tę część, którą chcesz poprawić albo uzupełnić. Zestawy idą zawsze w całości,
      więc po poprawkach zaimportujesz paczkę z powrotem bez ryzyka dla reszty materiału. Przy wybranym zakresie w paczce jest też
      <code>raport.json</code>: skuteczność, zgłoszenia i trudność każdego pytania (import go pomija).</p>
    <div class="row">
      <label>Obszar <select id="eksObszar" value=${obszar} onChange=${e => { setObszar(e.currentTarget.value); setTematy([]); setMsg(null); }}>
        <option value="">— cały materiał —</option>
        ${drzewo.map(o => html`<option value=${o.id}>${o.name}</option>`)}</select></label>
      <label>Pytania <select id="eksFiltr" value=${filtr} onChange=${e => { setFiltr(e.currentTarget.value); setMsg(null); }}>
        ${FILTRY.map(f => html`<option value=${f.id}>${f.nazwa}</option>`)}</select></label>
      <label><input type="checkbox" id="eksObrazki" checked=${obrazki} onChange=${e => setObrazki(e.currentTarget.checked)} /> z obrazkami</label>
    </div>
    ${a && html`<p class="soft" style="margin:8px 0 0">Tematy (nic nie zaznaczone = cały obszar „${a.name}”):</p>
      <div class="ekstematy" id="eksTematy">${a.topics.map(t => html`<label data-temat=${t.id}>
        <input type="checkbox" value=${t.id} checked=${tematy.includes(t.id)} onChange=${() => przelacz(t.id)} />
        ${t.name} <span class="soft">${pytan(t)}</span></label>`)}</div>`}
    <div class="row">
      <button class="go" id="paczkaEksport" data-url=${url} disabled=${czeka || !zestawow} onClick=${pobierz}>
        ${czeka ? "Przygotowuję…" : `⬇️ Pobierz paczkę (${ile(zestawow, ZESTAWY)}${filtr ? ", tylko z pasującymi pytaniami" : ""})`}</button>
    </div>
    ${msg && html`<div class=${"msg " + (msg.ok ? "ok" : "err")} id="eksMsg">${msg.t}</div>`}
  </section>`;
}

/* ---------- import paczki (R-96) ---------- */
function ImportPaczki({ poZmianie }) {
  const [plik, setPlik] = useState(/** @type {File|null} */ (null));
  const [raport, setRaport] = useState(null), [post, setPost] = useState(null), [msg, setMsg] = useState(null);

  async function wybrano(e) {
    const f = e.currentTarget.files[0]; e.currentTarget.value = "";
    if (!f) return;
    setPlik(f); setRaport(null); setMsg(null);
    try { setPost(0); setRaport(await wyslijPaczke(f, true, setPost)); }
    catch (x) { setMsg({ ok: false, t: x.message }); setPlik(null); }
    setPost(null);
  }
  async function zastosuj() {
    const p = podsumuj(raport);
    if (p.usuniete && !confirm(`Paczka usunie ${ile(p.usuniete, PYTANIA)} z bazy. Postęp ucznia w pozostałych pytaniach zostaje. Zastosować?`)) return;
    try {
      setPost(0);
      const r = await wyslijPaczke(plik, false, setPost);
      setRaport(r);
      if (r.zastosowano) { setMsg({ ok: true, t: "Zastosowano — materiał jest w bazie." }); setPlik(null); poZmianie(); }
      else setMsg({ ok: false, t: "Nie zastosowano — paczka ma błędy." });
    } catch (x) { setMsg({ ok: false, t: x.message }); }
    setPost(null);
  }
  function anuluj() { setPlik(null); setRaport(null); setMsg(null); }

  return html`<section class="card" id="paczkaImport">
    <h2>📦 Import paczki materiału</h2>
    <p class="soft" style="margin-top:0">Plik <code>.zip</code> z <code>obszary.json</code>, <code>zestawy/*.json</code> i <code>obrazy/</code> (<a href="/format/" target="_blank" rel="noopener">opis formatu</a>).
      Najpierw zobaczysz, co się zmieni — nic nie jest zapisywane, dopóki nie klikniesz „Zastosuj”. Pytania są rozpoznawane po identyfikatorze, więc poprawki nie zerują postępu.</p>
    <div class="row">
      <label class="up">${post != null ? `Wysyłanie… ${post}%` : plik ? "📂 Inna paczka" : "📂 Wybierz paczkę (.zip)"}
        <input type="file" id="paczkaPlik" accept=".zip,application/zip" disabled=${post != null} onChange=${wybrano} /></label>
    </div>
    ${plik && html`<p><b>${plik.name}</b> <span class="soft">${rozmiar(plik.size)}${raport && !raport.zastosowano ? " · podgląd, jeszcze nic nie zapisano" : ""}</span></p>`}
    ${raport && html`<${Raport} key=${raport.zastosowano ? "zapis" : "podglad"} r=${raport} />`}
    ${plik && raport && !raport.zastosowano && html`<div class="row">
      <button class="go" id="paczkaZastosuj" disabled=${post != null || !moznaZastosowac(raport)} onClick=${zastosuj}>✅ Zastosuj</button>
      <button class="warn" onClick=${anuluj}>Anuluj</button>
      ${!moznaZastosowac(raport) && html`<span class="soft">${podsumuj(raport).bledy ? "Najpierw popraw błędy w paczce." : "Paczka nic nie zmienia."}</span>`}
    </div>`}
    ${msg && html`<div class=${"msg " + (msg.ok ? "ok" : "err")} id="paczkaMsg">${msg.t}</div>`}
  </section>`;
}

/* ---------- opis formatu do wysłania (R-120) ---------- */
function OpisFormatu() {
  const [msg, setMsg] = useState("");
  const adres = location.origin + "/format/";
  async function wyslij() {
    const dane = { title: "Format materiału — Nauka", text: "Opis, jak przygotować paczkę pytań", url: adres };
    try {
      if (navigator.share) { await navigator.share(dane); return; }
      await navigator.clipboard.writeText(adres);
      setMsg("Skopiowano link.");
    } catch (x) { if (/** @type {Error} */ (x).name !== "AbortError") setMsg("Skopiuj link ręcznie: " + adres); }
  }
  return html`<section class="card" id="opisFormatu">
    <h2>📐 Opis formatu do wysłania</h2>
    <p class="soft" style="margin-top:0">Ktoś ma przygotować materiał? Wyślij mu link: znajdzie tam opis formatu, przykładową paczkę, gotowe polecenie dla AI
      i sprawdzanie paczki. Nie musi się logować i nie widzi Twoich danych.</p>
    <div class="row">
      <button class="go" id="formatWyslij" onClick=${wyslij}>📤 Wyślij link</button>
      <a id="formatOtworz" href="/format/" target="_blank" rel="noopener">Otwórz opis</a>
    </div>
    ${msg && html`<div class="msg ok" id="formatMsg" role="status">${msg}</div>`}
  </section>`;
}

/* ---------- raport braków (R-99) ---------- */
function Braki({ obszary, api }) {
  const domyslny = obszary.some(o => o.id === "it") ? "it" : (obszary[0] || { id: "" }).id;
  const [wybrany, setObszar] = useState("");
  const obszar = obszary.some(o => o.id === wybrany) ? wybrany : domyslny;   // drzewo obszarów dochodzi po chwili
  const [cel, setCel] = useState(150), [b, setB] = useState(null), [msg, setMsg] = useState(null), [czeka, setCzeka] = useState(false);

  async function sprawdz() {
    setCzeka(true); setMsg(null);
    try { setB(await api("GET", `/api/material/braki?cel=${cel}&obszar=${encodeURIComponent(obszar)}`)); }
    catch (x) { setMsg(x.message); }
    setCzeka(false);
  }
  const tematy = b ? b.tematy : [];
  const brakRazem = tematy.reduce((s, t) => s + t.brakuje, 0);
  return html`<section class="card" id="braki">
    <h2>🔎 Braki materiału</h2>
    <p class="soft" style="margin-top:0">Lista zadań do kolejnych paczek: tematy z mniejszą liczbą pytań niż cel, pytania bez wyjaśnienia i bez trudności, brakujące obrazki.</p>
    <div class="row">
      <label>Obszar <select id="brakiObszar" value=${obszar} onChange=${e => setObszar(e.currentTarget.value)}>
        ${obszary.map(o => html`<option value=${o.id}>${o.name}</option>`)}</select></label>
      <label>Cel na temat <input id="brakiCel" type="number" min="1" max="5000" style="width:6em" value=${cel}
        onInput=${e => setCel(Math.max(1, +e.currentTarget.value || 1))} /> pytań</label>
      <button class="go" id="brakiSprawdz" disabled=${czeka} onClick=${sprawdz}>${czeka ? "Sprawdzam…" : "Sprawdź"}</button>
    </div>
    ${msg && html`<div class="msg err">${msg}</div>`}
    ${b && html`<div aria-live="polite">
      <div class="tiles">
        <div class="tile"><div class="k">${odmTematy(tematy.length)} poniżej celu</div><div class="v">${tematy.length}</div></div>
        <div class="tile"><div class="k">brakujących pytań</div><div class="v">${brakRazem}</div></div>
        <div class="tile"><div class="k">bez wyjaśnienia</div><div class="v">${b.bezWyjasnieniaRazem}</div></div>
        <div class="tile"><div class="k">bez trudności</div><div class="v">${b.bezTrudnosciRazem}</div></div>
        <div class="tile"><div class="k">brakujące obrazki</div><div class="v">${b.obrazki.length}</div></div>
      </div>
      ${!tematy.length && !b.bezWyjasnieniaRazem && !b.bezTrudnosciRazem && !b.obrazki.length && html`<p class="ok">✅ Niczego nie brakuje.</p>`}
      ${tematy.length > 0 && html`<div class="tablewrap"><table class="mtab" id="brakiTematy">
        <thead><tr><th>Temat</th><th>Pytań</th><th>Brakuje do ${b.cel}</th><th></th></tr></thead>
        <tbody>${tematy.map(t => html`<tr data-temat=${t.id}><td><b>${t.nazwa}</b><br /><code class="soft">${t.id}</code></td>
          <td>${t.pytania}</td><td>${t.brakuje}</td>
          <td><div class="bar"><i style=${`width:${Math.min(100, Math.round(t.pytania * 100 / b.cel))}%`}></i></div></td></tr>`)}</tbody></table></div>`}
      <${Probka} n=${b.bezWyjasnieniaRazem} lista=${b.bezWyjasnienia} tytul="Pytania bez wyjaśnienia" />
      <${Probka} n=${b.bezTrudnosciRazem} lista=${b.bezTrudnosci} tytul="Pytania bez trudności" />
      ${b.obrazki.length > 0 && html`<details class="uwagi err"><summary><b>Brakujące obrazki: ${b.obrazki.length}</b></summary>
        <ul>${b.obrazki.map(o => html`<li>${o.setName}: <code>${o.marker}</code></li>`)}</ul></details>`}
    </div>`}
  </section>`;
}
const odmTematy = n => ile(n, TEMATY).replace(/^\d+ /, "");

function Probka({ n, lista, tytul }) {
  if (!n) return null;
  return html`<details><summary><b>${tytul}: ${n}</b>${n > lista.length ? html` <span class="soft">(pierwsze ${lista.length})</span>` : ""}</summary>
    <div class="ids">${lista.map(p => html`<code title=${"zestaw " + p.zestaw}>${p.pytanie}</code> `)}</div></details>`;
}

const STYL = `
#paczki table.mtab{min-width:0;width:100%}#paczki .mtab td:first-child{min-width:0;word-break:break-word}
#tab-material .tile.uwaga{border-color:var(--s-bad)}
#tab-material .tile .v{font-size:26px}
#tab-material .uwagi{margin:8px 0;padding:6px 10px;border-radius:10px;border:1px solid currentColor}
#tab-material .uwagi ul{margin:6px 0 0;padding-left:20px;max-height:320px;overflow:auto}
#tab-material .warnbox{color:light-dark(#8a5a00,#fbb315)}
#tab-material .ids{max-height:160px;overflow:auto;font-size:12px;line-height:1.7}
#tab-material .tag.nowy{background:color-mix(in srgb,var(--s-good) 25%,transparent)}
#tab-material .tag.zm{background:color-mix(in srgb,var(--s-warn) 30%,transparent)}
#tab-material .tresci summary{cursor:pointer;padding:6px 0}
#tab-material .zmiana{border:1px solid var(--line);border-radius:12px;padding:10px;margin:6px 0 10px;overflow-wrap:anywhere}
#tab-material .zmiana .pole{margin-top:8px}
#tab-material .zmiana .t{white-space:pre-wrap;line-height:1.5}
#tab-material .zmiana [data-pole=kod] .t{font-family:ui-monospace,monospace;font-size:13px}
#tab-material .strona{border-left:4px solid var(--s-bad);padding:2px 0 2px 10px;margin:4px 0}
#tab-material .strona.jest{border-left-color:var(--s-good)}
#tab-material .strona del{background:color-mix(in srgb,var(--s-bad) 22%,transparent);text-decoration-thickness:1px}
#tab-material .strona ins{background:color-mix(in srgb,var(--s-good) 25%,transparent);text-decoration:none;font-weight:600}
#tab-material .zmiana .tag{white-space:nowrap}
#tab-material .zmimg{display:block;max-width:100%;max-height:220px;margin:6px 0;background:#fff;border-radius:8px}
#tab-material .bar{width:90px;height:8px;background:var(--s-none);border-radius:4px;overflow:hidden}
#tab-material .bar i{display:block;height:100%;background:var(--s-good)}
#tab-material .ekstematy{display:flex;flex-wrap:wrap;gap:4px 14px;margin:6px 0 10px;max-height:260px;overflow:auto}
#tab-material .ekstematy label{display:flex;gap:6px;align-items:center}
`;

/**
 * Wstawia karty eksportu, importu paczki i raportu braków.
 * @param {HTMLElement} el
 * @param {{ api: Function, drzewo: {id: string, name: string, topics: {id: string, name: string, sets: {id: string, items: number}[]}[]}[], poZmianie: () => void }} o
 */
export function pokazPaczki(el, o) {
  if (!document.getElementById("paczkiStyl")) {
    const s = document.createElement("style"); s.id = "paczkiStyl"; s.textContent = STYL; document.head.appendChild(s);
  }
  const obszary = o.drzewo.map(a => ({ id: a.id, name: a.name }));
  render(html`<${Eksport} drzewo=${o.drzewo} /><${ImportPaczki} poZmianie=${o.poZmianie} /><${OpisFormatu} /><${Braki} obszary=${obszary} api=${o.api} />`, el);
}
