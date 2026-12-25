// Zegar GitHuba pomija większość uruchomień, dlatego każde pobranie cen uruchamia następne.
// Przerwę między nimi robi GitHub (środowisko „przerwa” z licznikiem czasu). Tu decydujemy, co dalej.
const { GITHUB_API_URL: API, GITHUB_REPOSITORY: REPO, GH_TOKEN, GITHUB_RUN_ID, START } = process.env;
const MIN = 6e4, H = 60 * MIN, D = 24 * H, teraz = +process.env.TEST_TERAZ || Date.now();
async function gh(sciezka, tresc, typ = "application/vnd.github+json") {
  const o = await fetch(`${API}/repos/${REPO}/${sciezka}`, {
    method: tresc ? "POST" : "GET", body: tresc && JSON.stringify(tresc), signal: AbortSignal.timeout(30000),
    headers: { Accept: typ, Authorization: `Bearer ${GH_TOKEN}`, "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
  });
  if (!o.ok) throw new Error(`${sciezka.split("?")[0]}: HTTP ${o.status}`);
  return o.status === 204 ? null : o.json().catch(() => null);
}
const koniec = (t) => { console.log(t); process.exit(0); };

// Bez prawdziwej przerwy powstałaby szybka pętla, więc wtedy nie uruchamiamy nic więcej.
if (!(+START > 0 && teraz - START * 1000 >= 15 * MIN)) koniec("Nie było przerwy, nie uruchamiam następnego pobrania.");

// Tak jak przy harmonogramach GitHuba: po 60 dniach bez zmian w repozytorium automat się zatrzymuje.
if (teraz - Date.parse((await gh("commits/main")).commit.committer.date) > 60 * D) koniec("60 dni bez zmian, zatrzymuję automat.");

// Wiedza o grze: raz na dobę i po piątkowej zmianie fazy gospodarki. Najwyżej jedna próba na 3 godziny.
try {
  const at = (await gh("contents/wiedza.json?ref=wiedza", null, "application/vnd.github.raw+json"))?.at || 0;
  const pt = new Date(teraz); pt.setUTCHours(15, 15, 0, 0); pt.setUTCDate(pt.getUTCDate() - ((pt.getUTCDay() + 2) % 7));
  if (+pt > teraz) pt.setUTCDate(pt.getUTCDate() - 7);
  if (teraz - at > 23 * H || at < +pt) {
    const ost = (await gh("actions/workflows/wiedza.yml/runs?per_page=1")).workflow_runs[0];
    if (!ost || teraz - Date.parse(ost.created_at) > 3 * H) { await gh("actions/workflows/wiedza.yml/dispatches", { ref: "main" }); console.log("Uruchomiłem odświeżenie wiedzy."); }
  }
} catch (e) { console.log("Wiedza:", e.message); }

// Gdy czeka już inne uruchomienie, ono poprowadzi automat dalej. Dzięki temu łańcuch jest zawsze jeden.
const inne = (await gh("actions/workflows/ceny.yml/runs?status=waiting&per_page=20")).workflow_runs.filter((r) => String(r.id) !== GITHUB_RUN_ID);
if (inne.length) koniec("Czeka już inne uruchomienie, to kończę.");
await gh("actions/workflows/ceny.yml/dispatches", { ref: "main" });
console.log("Uruchomiłem następne pobranie cen.");
