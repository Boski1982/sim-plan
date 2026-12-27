// ==UserScript==
// @name         Sim Plan – łącznik
// @namespace    https://boski1982.github.io/sim-plan/
// @version      1.3.0
// @description  Czyta ekran gry Sim Companies i podaje dane do Sim Plan w tej samej przeglądarce. Niczego nie klika.
// @match        https://www.simcompanies.com/*
// @match        https://boski1982.github.io/sim-plan/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_xmlhttpRequest
// @connect      www.simcompanies.com
// @run-at       document-idle
// @noframes
// @downloadURL  https://boski1982.github.io/sim-plan/sim-plan.user.js
// @updateURL    https://boski1982.github.io/sim-plan/sim-plan.user.js
// ==/UserScript==
(() => {
  // Łącznik Sim Plan: czyta to, co gra już pokazuje na ekranie, i podaje planowi w tej samej przeglądarce.
  // Niczego nie klika, nie wysyła danych do sieci i nie zna hasła do gry.
  const PLAN = "https://boski1982.github.io/sim-plan/", PLAN_O = "https://boski1982.github.io", GRA_O = "https://www.simcompanies.com";
  const TICKER = GRA_O + "/api/v3/market-ticker/", PRZERWA = 330000;
  const GM = typeof GM_getValue === "function" && typeof GM_setValue === "function";
  const ceny = (j, sw) => (Array.isArray(j) ? j.filter((x) => (x.realmId ?? sw) === sw && x.price > 0).map((x) => [+x.kind, +x.price]) : []);

  // ---------- na stronie planu (tylko wersja zainstalowana) ----------
  if (location.origin === PLAN_O) {
    if (!GM || !location.pathname.startsWith("/sim-plan")) return;
    const daj = () => window.postMessage({ simplan: 1, zrodlo: "lacznik", d: Object.values(GM_getValue("dane", {})) }, PLAN_O);
    const pytaj = () => {
      if (typeof GM_xmlhttpRequest !== "function" || Date.now() - GM_getValue("ceny_t", 0) < PRZERWA) return;
      GM_setValue("ceny_t", Date.now()); // jedno zapytanie na 5,5 minuty, także przy kilku kartach
      GM_xmlhttpRequest({ method: "GET", url: TICKER + "0/", anonymous: true, timeout: 20000, onload: (o) => {
        try { const c = ceny(JSON.parse(o.responseText), 0); if (c.length < 50) return; const d = GM_getValue("dane", {}); d.ceny = { v: 1, s: "ceny", t: Date.now(), swiat: "0", c }; GM_setValue("dane", d); daj(); } catch { /* zostają ceny z GitHuba */ }
      } });
    };
    window.addEventListener("message", (e) => { if (e.origin === PLAN_O && e.data && e.data.simplan === "prosze") daj(); });
    if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener("dane", daj);
    document.addEventListener("visibilitychange", () => document.hidden || pytaj());
    setInterval(() => document.hidden || pytaj(), 60000);
    daj(); pytaj();
    return;
  }
  if (location.origin !== GRA_O) { alert("Kliknij tę zakładkę, gdy masz otwartą grę Sim Companies."); return; }
  if (window.__simplan) { window.__simplan(); return; }

  // ---------- w grze ----------
  const wez = (s, w = document) => [...w.querySelectorAll(s)];
  const glowny = () => /company\/0\//.test((document.querySelector("#topmenu-profile") || { getAttribute() {} }).getAttribute("href") || "");
  function czytaj(wyz) {
    const m = location.pathname.match(/\/(landscape|headquarters\/(?:overview|accounting|executives|warehouse)|b\/\d+)\/?$/);
    if (!m) return null;
    const pr = document.querySelector("#topmenu-profile");
    if (!glowny() && !wyz) return null; // w wyzwaniu czytamy tylko raz, po kliknięciu gracza
    const d = { v: 1, s: m[1], t: Date.now(), swiat: ((pr && pr.getAttribute("href")) || "").replace(/^.*company\/(\d+)\/.*$/, "$1"), kasa: (document.querySelector("#money-balance") || {}).innerText || "" };
    if (d.s === "landscape") {
      d.bud = wez('a[href*="/b/"]').map((a) => [a.getAttribute("href").replace(/^.*\/b\/(\d+).*$/, "$1"), a.innerText.trim(), wez("[aria-label]", a).map((x) => x.getAttribute("aria-label")).join("|"), wez("img[alt]", a).map((i) => i.alt).filter(Boolean).join("|")]);
      return d.bud.length ? d : null;
    }
    if (d.s === "headquarters/warehouse") { d.mag = wez("[role=link][aria-label]").map((x) => x.getAttribute("aria-label")); return d.mag.length ? d : null; }
    d.txt = (document.querySelector("#page") || document.body).innerText.slice(0, d.s === "headquarters/accounting" ? 20000 : 8000);
    return d.txt.length > 150 ? d : null;
  }
  // surowy wycinek ekranu wyzwania: rozbiera go strona planu, więc poprawki odczytu nie wymagają nowego przycisku
  const zrzut = (s) => wez(s).filter((e) => !(e.parentElement && e.parentElement.closest(s))).map((r) => { const o = []; (function id(n, g) { if (o.length > 400) return; if (n.nodeType === 3) { const x = n.data.trim(); if (x) o.push([g, x.slice(0, 200)]); return; } if (n.nodeType !== 1 || /^(STYLE|SCRIPT)$/.test(n.nodeName)) return; const a = {}; for (const k of ["href", "aria-label", "alt", "src", "role"]) { const v = n.getAttribute(k); if (v) a[k] = v.slice(0, 200); } const c = (String(n.getAttribute("class") || "").match(/test-[\w-]+/g) || []).join(" "); if (c) a.klasa = c; if (Object.keys(a).length) o.push([g, n.nodeName, a]); n.childNodes.forEach((x) => id(x, g + 1)); })(r, 0); return o; });
  const klucz = (d) => (d.wyz ? "wyz:" : "") + d.s;
  const bezCzasu = (d) => JSON.stringify({ ...d, t: 0, txt: d.txt && d.txt.replace(/\d+:\d\d(:\d\d)?/g, ""), bud: d.bud && d.bud.map((x) => [x[0], x[1].replace(/\d+[a-z]+/g, ""), x[2].replace(/\d+/g, ""), x[3]]) });
  let zebrane = GM ? GM_getValue("dane", {}) : {}, poprz = "", wyslane = "", okno = null, zwin = false, swiat = null;
  const wyslij = () => { try { if (okno && !okno.closed) okno.postMessage({ simplan: 1, zrodlo: "zakladka", d: Object.values(zebrane) }, PLAN_O); } catch { /* karta zamknięta */ } };

  const box = document.createElement("div");
  box.style.cssText = "position:fixed;left:10px;top:70px;z-index:99999;max-width:250px;background:#10223a;color:#fff;font:14px/1.4 system-ui,sans-serif;padding:12px 14px;border-radius:12px;box-shadow:0 4px 18px rgba(0,0,0,.35);cursor:move;user-select:none;touch-action:none";
  document.body.append(box);
  // okienko można przesunąć myszką; miejsce zostaje zapamiętane
  const ustaw = (x, y) => { box.style.left = Math.max(0, Math.min(innerWidth - 60, x)) + "px"; box.style.top = Math.max(0, Math.min(innerHeight - 60, y)) + "px"; };
  try { const m = JSON.parse(localStorage.getItem("simplan-miejsce")); if (m && m[0] >= 0 && m[1] >= 0) ustaw(m[0], m[1]); } catch { /* zostaje u góry */ }
  box.addEventListener("pointerdown", (e) => {
    if (e.target.tagName === "BUTTON") return;
    e.preventDefault(); const r = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const ruch = (k) => ustaw(k.clientX - dx, k.clientY - dy);
    const stop = () => { removeEventListener("pointermove", ruch); removeEventListener("pointerup", stop); const p = box.getBoundingClientRect(); try { localStorage.setItem("simplan-miejsce", JSON.stringify([p.left, p.top])); } catch { /* bez pamięci */ } };
    addEventListener("pointermove", ruch); addEventListener("pointerup", stop);
  });
  const maly = (t, tlo) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.style.cssText = "font:600 14px system-ui,sans-serif;padding:9px 12px;border:0;border-radius:8px;cursor:pointer;margin:8px 8px 0 0;color:#fff;background:" + tlo; return b; };
  function pokaz() {
    box.textContent = "";
    if (zwin) { const b = maly("Plan", "#ff7a1a"); b.style.margin = "0"; b.onclick = () => { zwin = false; pokaz(); }; box.style.padding = "0"; box.append(b); return; }
    box.style.padding = "12px 14px";
    const swiezy = (s) => zebrane[s] && Date.now() - zebrane[s].t < 36e5, godz = (s) => new Date(zebrane[s].t).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
    const t = document.createElement("div"); t.style.fontWeight = "700"; t.textContent = glowny() ? "Sim Plan czyta firmę" : "Plan wyzwania"; box.append(t); swiat = glowny();
    if (!swiat) { const p = document.createElement("div"); p.textContent = "Otwórz mapę wyzwania albo Magazyn i kliknij przycisk. Odczytam jeden raz to, co widać."; box.append(p);
      const w = maly("Wczytaj wyzwanie", "#c2560a"); w.onclick = () => { const d = czytaj(true); if (!d || !/^(landscape|headquarters\/warehouse|b\/\d+)$/.test(d.s)) { p.textContent = "Nic tu nie widzę. Otwórz mapę wyzwania albo Magazyn i kliknij jeszcze raz."; return; } d.wyz = 1; d.ekran = { pas: zrzut('a[href*="/challenge"]'), mapa: zrzut('a[href*="/b/"],[class*="test-construction"],[class*="test-building"]') }; if (GM) zebrane = GM_getValue("dane", {}); zebrane[klucz(d)] = d; if (GM) GM_setValue("dane", zebrane); okno = window.open(PLAN + "#wyzwanie", "simplan"); setTimeout(wyslij, 800); setTimeout(wyslij, 2500); }; box.append(w); }
    else for (const [s, n] of [["landscape", "Mapa"], ["headquarters/warehouse", "Magazyn"]]) { const p = document.createElement("div"); p.textContent = swiezy(s) ? "✓ " + n + " " + godz(s) : "→ kliknij: " + n; box.append(p); }
    const b = maly(swiat ? "Pokaż plan" : "Pokaż plan wyzwania", "#c2560a"); b.onclick = () => { okno = window.open(swiat ? PLAN : PLAN + "#wyzwanie", "simplan"); }; box.append(b);
    const z = maly("Zwiń", "#33475f"); z.onclick = () => { zwin = true; pokaz(); }; box.append(z);
  }
  window.addEventListener("message", (e) => { if (e.origin === PLAN_O && e.data && e.data.simplan === "prosze") { okno = e.source; wyslij(); } });
  function krok() {
    const d = czytaj(); if (!d) return;
    const j = bezCzasu(d);
    if (j !== poprz) { poprz = j; return; } // bierzemy dopiero stan, który się nie zmienia, czyli wczytany do końca
    if (j === wyslane && Date.now() - zebrane[klucz(d)]?.t < 60000) return;
    if (GM) zebrane = GM_getValue("dane", {});
    zebrane[klucz(d)] = d; wyslane = j;
    if (GM) GM_setValue("dane", zebrane);
    wyslij(); pokaz();
  }
  // ceny giełdy Magnatów: najwyżej jedno publiczne zapytanie na 5,5 minuty
  const kiedy = () => (GM ? GM_getValue("ceny_t", 0) : +localStorage.getItem("simplan-ceny") || 0);
  function pytajWGrze() {
    if (GM || !glowny() || document.hidden || Date.now() - kiedy() < PRZERWA) return;
    localStorage.setItem("simplan-ceny", Date.now());
    fetch(TICKER + "0/", { credentials: "omit" }).then((o) => o.json()).then((x) => {
      const c = ceny(x, 0); if (c.length < 50) return;
      zebrane.ceny = { v: 1, s: "ceny", t: Date.now(), swiat: "0", c };
      wyslij();
    }).catch(() => {});
  }
  pytajWGrze(); setInterval(pytajWGrze, 60000);
  window.__simplan = () => { zwin = false; pokaz(); };
  zwin = GM; pokaz(); krok(); setInterval(() => { if (glowny() !== swiat && !zwin) pokaz(); krok(); }, 1500);
})();
