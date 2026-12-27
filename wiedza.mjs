// Raz na dobę buduje plik wiedza.json: fazy gospodarki, tempo produkcji i sprzedaży,
// koszty budowy, obroty na giełdzie oraz cykle cen w tygodniu.
// Źródło: publiczne API Simco Tools (https://api.simcotools.com), bez logowania.
// Limit źródła to 2 zapytania na sekundę, my pytamy najwyżej raz na 0,8 s.
import fs from "node:fs";
const PLIK = process.argv[2] || "wiedza.json", BAZA = process.env.TEST_BAZA || "https://api.simcotools.com/v1/realms/0/";
const ODSTEP = process.env.TEST_BAZA ? 0 : 800, teraz = Date.now(), DZIEN = 864e5;
const spij = (ms) => new Promise((r) => setTimeout(r, ms));
const licz = (x) => { const n = Number(x); return Number.isFinite(n) ? n : null; };
const zaokr = (x, m = 4) => (x === null || !Number.isFinite(x) ? null : Number(x.toPrecision(m)));
const sr = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
let zapytan = 0, odmowy = 0;
async function api(s) {
  for (let proba = 0; proba < 3; proba++) {
    if (zapytan++) await spij(ODSTEP);
    let o;
    try { o = await fetch(BAZA + s, { headers: { Accept: "application/json", "User-Agent": "sim-plan (+https://github.com/Boski1982/sim-plan)" }, signal: AbortSignal.timeout(30000) }); }
    catch { await spij(ODSTEP * 5); continue; }
    if (o.ok) return o.json();
    if (o.status === 429 || o.status >= 500) { odmowy++; if (odmowy > 12) throw new Error("zrodlo_przeciazone"); await spij(ODSTEP * 12); continue; }
    throw new Error("http_" + o.status);
  }
  throw new Error("brak_polaczenia");
}
let w = {};
if (fs.existsSync(PLIK)) w = JSON.parse(fs.readFileSync(PLIK, "utf8"));
const bledy = [];
// Każda część osobno: awaria jednej nie kasuje pozostałych ani wcześniejszych dobrych danych.
async function czesc(nazwa, f) {
  try { const v = await f(); if (v === null || v === undefined) throw new Error("puste"); w[nazwa] = v; console.log("OK", nazwa); }
  catch (e) { bledy.push(nazwa + ":" + e.message); console.log("BŁĄD", nazwa, e.message); }
}

// ---------- fazy gospodarki ----------
let zakresy = [];
await czesc("faza", async () => {
  const j = await api("phases?disable_pagination=true");
  zakresy = j.ranges.map((r) => ({ f: r.phase, od: Date.parse(r.start), do: r.end ? Date.parse(r.end) : null, t: licz(r.weeks) || 1 }))
    .filter((r) => ["normal", "boom", "recession"].includes(r.f) && r.od).sort((a, b) => a.od - b.od);
  if (zakresy.length < 10) throw new Error("za_malo_faz");
  const ost = zakresy.at(-1), od = Date.parse("2020-10-01");
  // Szansa zmiany w piątek: ile tygodni trwały fazy i czym się kończyły.
  const licznik = {};
  zakresy.forEach((r, i) => {
    if (r.od < od) return;
    const l = (licznik[r.f] ||= { tyg: 0, na: {} }), nast = zakresy[i + 1];
    const tyg = Math.max(1, Math.round(((nast ? nast.od : teraz) - r.od) / (7 * DZIEN)));
    l.tyg += tyg;
    if (nast) l.na[nast.f] = (l.na[nast.f] || 0) + 1;
  });
  const szanse = {};
  for (const [f, l] of Object.entries(licznik)) szanse[f] = { tyg: l.tyg, na: Object.fromEntries(Object.entries(l.na).map(([k, v]) => [k, zaokr(v / l.tyg, 3)])) };
  return { teraz: ost.f, od: ost.od, szanse, historia: zakresy.slice(-12).map((r) => [r.f, r.od]) };
});

// ---------- tempo produkcji i sprzedaży w każdej fazie ----------
await czesc("tempo", async () => {
  const h = {}, det = {}, zdarz = {}, wej = {}, tr = {}, gdzie = {}, plac = {};
  for (const f of ["normal", "boom", "recession"]) {
    const j = await api(`resources?disable_pagination=true&phase=${f}`);
    if (!Array.isArray(j.resources) || j.resources.length < 100) throw new Error("za_malo_produktow");
    if (j.phase && j.phase !== f) throw new Error("inna_faza");
    h[f] = {}; det[f] = {};
    for (const r of j.resources) {
      const id = +r.id, m = licz(r.speedModifier) || 0, p = licz(r.producedAnHour);
      // Źródło wlicza bieżące zdarzenie tygodnia, a strona dolicza je sama, więc tu je zdejmujemy.
      if (p > 0) h[f][id] = zaokr(p / (1 + m / 100), 6);
      const q0 = (r.retailInfo || []).find((x) => (licz(x.quality) || 0) === 0);
      // Parametry modelu sprzedaży: szt./h, średnia cena, nasycenie, pensje, poziomy na szt., koszt, pensje modelu, waga jakości, zysk na poziom.
      if (q0) { const m = ["modeledUnitsSoldAnHour", "averagePrice", "saturation", "salesWages", "buildingLevelsNeededPerUnitPerHour", "modeledProductionCostPerUnit", "modeledStoreWages", "retailModelingQualityWeight", "profitPerBuildingLevel"].map((k) => zaokr(licz(q0[k]), 6)); if (m.every((x) => x !== null)) det[f][id] = m; }
      if (f === "normal") {
        if (m) zdarz[id] = m;
        const wx = Object.entries(r.inputs || {}).map(([k, x]) => [+k, licz(x?.quantity ?? x)]).filter((x) => x[0] > 0 && x[1] > 0);
        if (wx.length) wej[id] = wx;
        tr[id] = licz(r.transportation); plac[id] = licz(r.wages);
        gdzie[id] = +r.producedAt || null;
      }
    }
  }
  return { h, detal: det, zdarzenia: zdarz, wejscia: wej, transport: tr, budynek: gdzie, place: plac };
});

// ---------- koszt i czas budowy ----------
await czesc("budowa", async () => {
  if (w.budowa && teraz - (w.budowa.at || 0) < 30 * DZIEN) return w.budowa;
  const lista = (await api("buildings?disable_pagination=true")).buildings.map((b) => +b.id).filter(Boolean), v = {};
  for (const id of lista) { const b = (await api("buildings/" + id)).building; if (licz(b.costUnits) && licz(b.buildDuration)) v[id] = [licz(b.costUnits), licz(b.buildDuration) / 3600]; }
  if (Object.keys(v).length < 15) throw new Error("za_malo_budynkow");
  return { at: teraz, v };
});

// ---------- ceny robotów według jakości ----------
await czesc("roboty", async () => {
  const v = {};
  for (const x of (await api("market/vwaps/114")).vwaps) if (+x.resourceId === 114 && licz(x.vwap) > 0) v[+x.quality] = zaokr(licz(x.vwap));
  if (!v[0]) throw new Error("brak_ceny_robotow");
  return v;
});

// ---------- zamówienia rządowe ----------
await czesc("rzad", async () => {
  const j = await api("government-orders?page_size=12");
  return j.orders.map((o) => ({ n: String(o.projectName || "").slice(0, 60), od: Date.parse(o.created), dni: licz(o.daysToFulfill), p: (o.resources || []).map((r) => [+r.resourceId, licz(r.quality) || 0]) }))
    .filter((o) => o.od && teraz - o.od < 14 * DZIEN);
});

// ---------- ceny dzienne z roku: obroty, średnie i cykle ----------
const fazaDnia = (t) => { const r = zakresy.findLast((x) => x.od <= t); return r ? r.f : null; };
export function cykl(swiece) {
  const d = swiece.map((c) => ({ t: Date.parse(c.date), p: licz(c.vwap) || licz(c.close), v: licz(c.volume) || 0 })).filter((x) => x.t && x.p > 0).sort((a, b) => a.t - b.t);
  if (d.length < 14) return null;
  const poDniu = new Map(d.map((x) => [Math.round(x.t / DZIEN), x]));
  const dzis = Math.round(teraz / DZIEN), okno = (n) => d.filter((x) => Math.round(x.t / DZIEN) >= dzis - n);
  const s7 = okno(7), s30 = okno(30);
  if (!s30.length) return null;
  const wynik = { o: Math.round(sr(okno(14).map((x) => x.v)) || 0), s7: zaokr(sr(s7.map((x) => x.p))), s30: zaokr(sr(s30.map((x) => x.p))), min: zaokr(Math.min(...s30.map((x) => x.p))), max: zaokr(Math.max(...s30.map((x) => x.p))) };
  // Dzień tygodnia: cena dnia względem średniej z 7 dni wokół niego, więc trend się znosi.
  const dni = Array.from({ length: 7 }, () => []);
  for (const x of d) {
    const k = Math.round(x.t / DZIEN), o = [];
    for (let i = -3; i <= 3; i++) { const y = poDniu.get(k + i); if (y) o.push(y.p); }
    if (o.length === 7) dni[(new Date(x.t).getUTCDay() + 6) % 7].push([x.t, x.p / sr(o) - 1]);
  }
  if (Math.min(...dni.map((a) => a.length)) >= 12) {
    const obetnij = (a) => { const s = [...a].sort((x, y) => x - y), n = Math.floor(s.length * 0.1); return s.slice(n, s.length - n); };
    const m = dni.map((a) => { const v = obetnij(a.map((x) => x[1])), s = sr(v), sd = Math.sqrt(sr(v.map((x) => (x - s) ** 2))) || 1e-9; return { s, t: s / (sd / Math.sqrt(v.length)), a }; });
    const srodek = d[Math.floor(d.length / 2)].t;
    // Wzór uznajemy tylko, gdy jest wyraźny i widać go w obu połowach roku.
    const pewny = (x) => { const p1 = sr(x.a.filter((y) => y[0] < srodek).map((y) => y[1])), p2 = sr(x.a.filter((y) => y[0] >= srodek).map((y) => y[1])); return Math.abs(x.s) >= 0.005 && Math.abs(x.t) >= 3 && Math.sign(p1) === Math.sign(x.s) && Math.sign(p2) === Math.sign(x.s) && Math.min(Math.abs(p1), Math.abs(p2)) >= 0.0025; };
    wynik.dni = m.map((x) => zaokr(x.s * 100, 2)); wynik.pewne = m.map((x) => (pewny(x) ? 1 : 0)); wynik.tyg = Math.min(...dni.map((a) => a.length));
  }
  // Faza gospodarki: cena w danej fazie względem średniej z ok. 13 tygodni wokół.
  if (zakresy.length && d.length > 150) {
    const f = { normal: [], boom: [], recession: [] };
    d.forEach((x) => { const o = d.filter((y) => Math.abs(y.t - x.t) <= 45 * DZIEN); const z = fazaDnia(x.t); if (z && o.length >= 60) f[z].push(x.p / sr(o.map((y) => y.p)) - 1); });
    wynik.fazy = Object.fromEntries(Object.entries(f).filter(([, a]) => a.length >= 14).map(([k, a]) => [k, [zaokr(sr(a) * 100, 2), a.length]]));
  }
  return wynik;
}
await czesc("rynek", async () => {
  const id = Object.keys(w.tempo?.transport || {}).map(Number).filter((x) => x > 0);
  if (id.length < 100) throw new Error("brak_listy_produktow");
  const v = {}, od = teraz - 364 * DZIEN;
  let zle = 0;
  for (const k of id) {
    try { const j = await api(`market/resources/${k}/0/candlesticks?granularity=1d&start=${od}`); const c = cykl(j.candlesticks || []); if (c) v[k] = c; }
    catch (e) { if (e.message === "zrodlo_przeciazone") throw e; if (++zle > 25) throw new Error("za_duzo_bledow"); }
  }
  if (Object.keys(v).length < 60) throw new Error("za_malo_cen");
  return v;
});
// ---------- trwające wyzwanie w grze: cel, koniec i najlepsze czasy ----------
await czesc("wyzw", async () => {
  const j = await api("../../challenges");
  const c = j.challenges.find((x) => Date.parse(x.startDate) <= teraz && Date.parse(x.endDate) > teraz);
  if (!c) return { koniec: 0, cel: [] };
  const g = c.goal, cel = g.resources?.length ? g.resources.map((r) => [r.resourceId, r.amount]) : [[g.resourceId, g.target]];
  return { id: c.id, tytul: c.title, koniec: Date.parse(c.endDate), czas: licz(c.timeAcceleration) || 1, prod: licz(c.productionModifier) || 1, cel, top: (c.finishers || []).slice(0, 10).map((x) => x.durationSeconds) };
});
w.at = teraz; w.bledy = bledy;
fs.writeFileSync(PLIK, JSON.stringify(w));
console.log(`Zapytań: ${zapytan}, rozmiar: ${Math.round(fs.statSync(PLIK).size / 1024)} KB, błędy: ${bledy.join(", ") || "brak"}`);
if (!w.tempo && !w.rynek) process.exit(1);
