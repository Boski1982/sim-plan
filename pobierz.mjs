// Pobiera publiczne dane z gry Sim Companies (świat Magnates) do jednego pliku dane.json.
// Zasady gry: tylko GET, bez logowania, najwyżej 1 zapytanie na 5 minut.
// Każde uruchomienie najpierw bierze ceny. Gdy minął termin danych sklepów albo kar, czeka 5,5 minuty
// i robi jeszcze jedno zapytanie. Złe dane nigdy nie nadpisują dobrych.
import fs from "node:fs";
const PLIK = process.argv[2] || "dane.json", GRA = process.env.TEST_BAZA || "https://www.simcompanies.com/api/";
const MIN = 60e3, H = 60 * MIN, teraz = Date.now();
const dod = (x) => { const n = Number(x); return Number.isFinite(n) && n > 0 ? n : null; };
const zle = () => { throw new Error("niepelne_dane"); };
const ZRODLA = {
  ceny: { url: "v3/market-ticker/0/", co: 0, czytaj(j) {
    const o = {};
    if (Array.isArray(j)) for (const x of j) if (x && (x.realmId ?? 0) === 0 && dod(x.kind) && dod(x.price)) o[+x.kind] = +x.price;
    return Object.keys(o).length < 50 ? zle() : o;
  } },
  detal: { url: "v4/0/resources-retail-info/", co: 24 * H, czytaj(j) {
    const o = {};
    if (Array.isArray(j)) for (const x of j) {
      const p = x && x.quality == null && Array.isArray(x.retailData) ? dod(x.retailData.filter((y) => y.averagePrice > 0).at(-1)?.averagePrice) : null;
      if (p && dod(x.dbLetter)) o[+x.dbLetter] = Math.round(p * 1e3) / 1e3;
    }
    return Object.keys(o).length < 20 ? zle() : o;
  } },
  kary: { url: "v2/production-modifiers/0/", co: 6 * H, czytaj(j) {
    if (!Array.isArray(j?.resourceProductionModifiers)) zle();
    const o = {};
    for (const m of j.resourceProductionModifiers) {
      const s = Number(m.speedModifier);
      if (!dod(m.kind) || !Number.isFinite(s) || !/^\d{4}-\d\d-\d\dT[\d:.+Z-]+$/.test(String(m.until))) zle();
      o[+m.kind] = { s, e: String(m.until) };
    }
    return o;
  } },
};
const PRZERWA = process.env.TEST_BAZA ? 300 : 5.5 * MIN;
const spij = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
let d = {};
if (fs.existsSync(PLIK)) d = JSON.parse(fs.readFileSync(PLIK, "utf8"));
if ((d.nie_przed || 0) > teraz) { console.log("Za wcześnie na kolejne zapytanie, pomijam."); process.exit(0); }
d.nast ||= {};
async function pobierz(co) {
  const z = ZRODLA[co], t = Date.now();
  let blad = "";
  d.nie_przed = t + PRZERWA;
  try {
    const o = await fetch(GRA + z.url, { headers: { Accept: "application/json", "User-Agent": "sim-plan (prywatna pomoc do gry)" }, signal: AbortSignal.timeout(30000) })
      .catch(() => { throw new Error("brak_polaczenia"); });
    if (!o.ok) { if (o.status === 403 || o.status === 429) d.nie_przed = t + H; throw new Error("http_" + o.status); }
    const j = await o.json().catch(() => { throw new Error("to_nie_sa_dane"); });
    d[co] = { v: z.czytaj(j), at: t };
  } catch (e) { blad = e.message; }
  if (z.co) d.nast[co] = t + (blad ? 3 * H : z.co);
  d.proba = { co, blad, at: t };
  fs.writeFileSync(PLIK, JSON.stringify(d));
  console.log(blad ? `BŁĄD ${co}: ${blad}` : `OK ${co}: ${Object.keys(d[co].v).length} pozycji`);
}
await pobierz("ceny");
// Z dwóch rzadszych źródeł bierzemy to, które czeka dłużej. Po odmowie gry nie pytamy drugi raz.
const nast = ["kary", "detal"].filter((k) => (d.nast[k] || 0) <= teraz).sort((a, b) => (d.nast[a] || 0) - (d.nast[b] || 0))[0];
if (nast && d.nie_przed - Date.now() <= PRZERWA) { await spij(d.nie_przed - Date.now()); await pobierz(nast); }
