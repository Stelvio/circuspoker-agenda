// Synchro utilisée par GitHub Actions (et utilisable à la main) :
//   node sync.js            -> Namur, incrémentale
//   node sync.js namur spa  -> plusieurs lieux
//   FULL=1 node sync.js     -> synchro complète
// Écrit data/<lieu>.json (tournois + historique des passés) et data/blinds-<lieu>.json
// (structures des blinds, pour la version en ligne qui n'a pas de serveur).
const fs = require('fs');
const path = require('path');
const { scrapeVenue, fetchBlinds, mergePast, updateResults, VENUES, requestCount } = require('./scraper');

const DATA = path.join(__dirname, 'data');
fs.mkdirSync(DATA, { recursive: true });
const readJson = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };

async function syncVenue(venue) {
  const file = path.join(DATA, `${venue}.json`);
  const blindsPath = path.join(DATA, `blinds-${venue}.json`);
  const previous = readJson(file, null);

  const r = await scrapeVenue(venue, () => {}, { previous, full: process.env.FULL === '1' });
  const fetchedIds = new Set(r.fetchedIds);
  delete r.fetchedIds;
  const kept = mergePast(previous, r);
  const results = await updateResults(venue, r);

  // blinds : on relit celles des tournois à venir dont la fiche vient d'être relue, et celles qui manquent
  const blinds = readJson(blindsPath, {});
  const now = Date.now();
  const todo = r.events.filter((e) => !e.archived && (!blinds[e.id] || (fetchedIds.has(e.id) && new Date(e.start) > now)));
  let failed = 0;
  for (let i = 0; i < todo.length; i += 4) {
    await Promise.all(todo.slice(i, i + 4).map(async (e) => {
      try { blinds[e.id] = await fetchBlinds(e.id); } catch { failed++; }
    }));
  }
  const keep = new Set(r.events.map((e) => e.id));
  for (const id of Object.keys(blinds)) if (!keep.has(id)) delete blinds[id];

  r.requests = requestCount();
  fs.writeFileSync(file, JSON.stringify(r, null, 1));
  fs.writeFileSync(blindsPath, JSON.stringify(blinds));
  console.log(`[${venue}] ${r.mode} · ${r.requests} requêtes · ${r.count} tournois (${kept} passés conservés) · fiches relues ${r.detailsFetched} · blinds relues ${todo.length - failed}${failed ? ` (${failed} échecs)` : ''} · résultats lus ${results}`);
}

(async () => {
  const venues = process.argv.slice(2).filter((v) => VENUES[v]);
  for (const v of venues.length ? venues : ['namur']) await syncVenue(v);
})().catch((e) => { console.error(e); process.exit(1); });
