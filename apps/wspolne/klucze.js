// R-116: klucze dostępu (passkeys, WebAuthn) — logowanie rodzica odciskiem palca, twarzą albo PIN-em urządzenia.
// Serwer (Spring Security) wydaje opcje z losowym wyzwaniem, przeglądarka prosi urządzenie o podpis, serwer sprawdza
// podpis kluczem publicznym zapisanym przy dodawaniu klucza. Hasło rodzica nigdy nie jest tu potrzebne.
import { csrf } from "./api.js";

/** Czy ta przeglądarka i ten adres pozwalają na klucze (HTTPS albo localhost). */
export const obslugiwane = () => typeof window !== "undefined" && !!window.PublicKeyCredential && window.isSecureContext;

/** @param {string} s base64url @returns {ArrayBuffer} */
export function zB64u(s) {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u.buffer;
}

/** @param {ArrayBuffer|null|undefined} buf @returns {string} base64url */
export function doB64u(buf) {
  if (!buf) return "";
  const u = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * POST z CSRF i JSON-em.
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<any>}
 */
async function post(path, body) {
  /** @type {Record<string, string>} */
  const headers = { "Accept": "application/json", "X-XSRF-TOKEN": csrf() };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(path, { method: "POST", credentials: "same-origin", headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(r.status === 401 ? "Ten klucz nie pasuje do panelu. Zaloguj się hasłem." : "błąd " + r.status);
  return data;
}

/** @param {any} lista @returns {PublicKeyCredentialDescriptor[]} */
const deskryptory = lista => (lista || []).map(/** @param {any} c */ c => ({ type: c.type, id: zB64u(c.id), transports: c.transports }));

/** Czytelny komunikat dla błędów przeglądarki (anulowanie, zły adres…). @param {unknown} e @returns {Error} */
function blad(e) {
  const n = e instanceof Error ? e.name : "";
  if (n === "NotAllowedError" || n === "AbortError") return new Error("Anulowane albo czas minął.");
  if (n === "InvalidStateError") return new Error("To urządzenie ma już klucz do panelu.");
  if (n === "SecurityError") return new Error("Klucze działają tylko pod adresem panelu z HTTPS (np. https://nauka-seb.duckdns.org).");
  return e instanceof Error ? e : new Error(String(e));
}

/**
 * Logowanie kluczem. Zwraca adres, pod który przejść po zalogowaniu.
 * @returns {Promise<string>}
 */
export async function zaloguj() {
  const o = await post("/webauthn/authenticate/options");
  /** @type {PublicKeyCredentialRequestOptions} */
  const publicKey = { ...o, challenge: zB64u(o.challenge), allowCredentials: deskryptory(o.allowCredentials) };
  let cred;
  try {
    cred = /** @type {PublicKeyCredential|null} */ (await navigator.credentials.get({ publicKey }));
  } catch (e) { throw blad(e); }
  if (!cred) throw new Error("Nie wybrano klucza.");
  const r = /** @type {AuthenticatorAssertionResponse} */ (cred.response);
  const wynik = await post("/login/webauthn", {
    id: cred.id, rawId: doB64u(cred.rawId), type: cred.type,
    response: { authenticatorData: doB64u(r.authenticatorData), clientDataJSON: doB64u(r.clientDataJSON),
      signature: doB64u(r.signature), userHandle: doB64u(r.userHandle) },
    clientExtensionResults: cred.getClientExtensionResults(),
    authenticatorAttachment: cred.authenticatorAttachment,
  });
  const cel = wynik && wynik.redirectUrl;
  return cel && cel.includes("/admin") ? cel : "/admin/index.html";
}

/**
 * Dodaje klucz tego urządzenia do konta rodzica (trzeba być zalogowanym).
 * @param {string} nazwa np. „Telefon Irka”
 * @returns {Promise<void>}
 */
export async function dodaj(nazwa) {
  const o = await post("/webauthn/register/options");
  /** @type {PublicKeyCredentialCreationOptions} */
  const publicKey = { ...o, challenge: zB64u(o.challenge), user: { ...o.user, id: zB64u(o.user.id) },
    excludeCredentials: deskryptory(o.excludeCredentials) };
  let cred;
  try {
    cred = /** @type {PublicKeyCredential|null} */ (await navigator.credentials.create({ publicKey }));
  } catch (e) { throw blad(e); }
  if (!cred) throw new Error("Nie utworzono klucza.");
  const r = /** @type {AuthenticatorAttestationResponse} */ (cred.response);
  await post("/webauthn/register", { publicKey: { label: nazwa, credential: {
    id: cred.id, rawId: doB64u(cred.rawId), type: cred.type,
    response: { attestationObject: doB64u(r.attestationObject), clientDataJSON: doB64u(r.clientDataJSON),
      transports: typeof r.getTransports === "function" ? r.getTransports() : [] },
    clientExtensionResults: cred.getClientExtensionResults(),
    authenticatorAttachment: cred.authenticatorAttachment,
  } } });
}

/**
 * Usuwa klucz (np. zgubiony telefon).
 * @param {string} id identyfikator klucza (base64url)
 * @returns {Promise<void>}
 */
export async function usun(id) {
  const r = await fetch("/webauthn/register/" + encodeURIComponent(id), { method: "DELETE", credentials: "same-origin",
    headers: { "X-XSRF-TOKEN": csrf() } });
  if (!r.ok) throw new Error("błąd " + r.status);
}
