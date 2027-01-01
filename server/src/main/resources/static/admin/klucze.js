/**
 * R-116: panel rodzica, zakładka „Uczniowie” — klucze dostępu (passkeys) do logowania odciskiem palca, twarzą albo
 * PIN-em urządzenia. Każde urządzenie ma swój klucz; zgubiony telefon = usuń jego klucz tutaj.
 */
import { html, render, useState, useEffect } from "/apps/wspolne/vendor/preact-htm.js";
import { adminApi } from "/apps/wspolne/api.js";
import { obslugiwane, dodaj, usun } from "/apps/wspolne/klucze.js";

/** Podpowiedź nazwy klucza z przeglądarki: „Android”, „iPhone”, „Windows”… */
export function nazwaUrzadzenia(ua = navigator.userAgent) {
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Telefon z Androidem";
  if (/Windows/.test(ua)) return "Komputer z Windows";
  if (/Mac OS X/.test(ua)) return "Mac";
  if (/Linux/.test(ua)) return "Komputer z Linuksem";
  return "To urządzenie";
}

const data = s => s ? new Date(s).toLocaleString("pl-PL", { dateStyle: "medium", timeStyle: "short" }) : "—";

function Klucze() {
  const [lista, setLista] = useState(/** @type {any[]|null} */ (null));
  const [nazwa, setNazwa] = useState(nazwaUrzadzenia());
  const [czeka, setCzeka] = useState(false), [msg, setMsg] = useState(/** @type {{ok: boolean, t: string}|null} */ (null));
  const wczytaj = () => adminApi("GET", "/api/klucze").then(setLista).catch(e => setMsg({ ok: false, t: e.message }));
  useEffect(() => { wczytaj(); }, []);

  async function dodajKlucz() {
    setCzeka(true); setMsg({ ok: true, t: "Potwierdź odciskiem palca na urządzeniu…" });
    try {
      await dodaj(nazwa.trim() || nazwaUrzadzenia());
      setMsg({ ok: true, t: "Gotowe. Na stronie logowania wybierz „👆 Zaloguj odciskiem palca”." });
      await wczytaj();
    } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) }); }
    setCzeka(false);
  }
  async function usunKlucz(k) {
    if (!confirm(`Usunąć klucz „${k.nazwa}”? To urządzenie nie zaloguje się już odciskiem palca.`)) return;
    try { await usun(k.id); setMsg({ ok: true, t: `Usunięto „${k.nazwa}”.` }); await wczytaj(); }
    catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) }); }
  }

  return html`<section class="card" id="kluczeKarta">
    <h2>🔐 Logowanie bez hasła</h2>
    <p class="soft" style="margin-top:0">Dodaj klucz dostępu, a do panelu zalogujesz się odciskiem palca, twarzą albo PIN-em urządzenia —
      tak jak je odblokowujesz. Odcisk palca zostaje w telefonie; serwer dostaje tylko klucz publiczny, więc nie ma tu czego ukraść.
      Hasło dalej działa jako zapasowe. <a href="/admin/klucze-lab.html" id="kluczLab">🧪 Zobacz, jak to działa w środku</a></p>
    ${!obslugiwane() && html`<p class="msg err" id="kluczBrak">Ta przeglądarka albo ten adres nie obsługuje kluczy. Otwórz panel przez
      HTTPS (np. https://nauka-seb.duckdns.org/admin), a nie przez adres IP w sieci domowej.</p>`}
    ${lista && lista.length > 0 && html`<div class="studs" id="kluczLista">${lista.map(k => html`<div class="stud" data-klucz=${k.id}>
      <b>${k.synchronizowany ? "☁️" : "📱"} ${k.nazwa}</b>
      <span class="soft">dodany ${data(k.utworzony)} · ostatnio ${data(k.ostatnio)}${k.synchronizowany ? " · w chmurze (Google/Apple)" : ""}</span>
      <button class="warn" onClick=${() => usunKlucz(k)}>Usuń</button></div>`)}</div>`}
    ${lista && lista.length === 0 && html`<p class="soft" id="kluczPusto">Nie ma jeszcze żadnego klucza.</p>`}
    ${obslugiwane() && html`<div class="row">
      <input id="kluczNazwa" maxlength="60" value=${nazwa} onInput=${e => setNazwa(e.currentTarget.value)}
        aria-label="Nazwa klucza, np. Telefon taty" style="max-width:260px" />
      <button class="go" id="kluczDodaj" disabled=${czeka} onClick=${dodajKlucz}>👆 Dodaj to urządzenie</button></div>`}
    ${msg && html`<p class=${"msg " + (msg.ok ? "ok" : "err")} id="kluczMsg" aria-live="polite">${msg.t}</p>`}
  </section>`;
}

/** @param {HTMLElement} el */
export function pokazKlucze(el) {
  render(html`<${Klucze} />`, el);
}
