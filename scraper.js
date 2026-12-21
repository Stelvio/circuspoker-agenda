// Scraper de l'agenda Circus Poker.
// list/1 = Namur, list/2 = Spa, list/3 = Paris. Pagination : ?PageIndex=N
const BASE = 'https://www.circus-poker.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';

const VENUES = { namur: 1, spa: 2, paris: 3 };

const MONTHS = {
  janvier: 1, février: 2, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6,
  juillet: 7, août: 8, aout: 8, septembre: 9, octobre: 10, novembre: 11, décembre: 12, decembre: 12,
};

function decode(s) {
  return String(s ?? '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&rsquo;/g, '’').replace(/&eacute;/g, 'é').replace(/&egrave;/g, 'è')
    .replace(/&agrave;/g, 'à').replace(/&ocirc;/g, 'ô');
}
const strip = (s) => decode(String(s ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const money = (s) => {
  const d = strip(s).split(/[,]/)[0].replace(/[^\d]/g, '');
  return d ? Number(d) : null;
};

let requests = 0; // compteur de requêtes envoyées au Circus (par synchro)

async function get(url, tries = 3) {
  for (let i = 0; ; i++) {
    requests++;
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'fr-BE,fr' } });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      return await r.text();
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((res) => setTimeout(res, 800 * (i + 1)));
    }
  }
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

function parseList(html) {
  const totalPages = Number((html.match(/data-total-pages="(\d+)"/) || [])[1] || 1);
  const total = Number((html.match(/"numberOfItems":\s*"(\d+)"/) || [])[1] || 0);

  // catégorie (type de jeu) depuis le JSON-LD
  const category = {};
  for (const m of html.matchAll(/"name":\s*"[^"]*",\s*"category":\s*"([^"]*)",\s*"productId":\s*"([^"]+)"/g)) {
    category[m[2]] = decode(m[1]);
  }

  const events = [];
  const blocks = html.split(/<div class="events-list__item /).slice(1);
  for (const b of blocks) {
    const id = (b.match(/ticket\/details\/([0-9a-f-]{36})/) || [])[1];
    if (!id) continue;
    const color = (b.match(/--poker-type-color:\s*(#[0-9a-fA-F]{3,8})/) || [])[1] || null;
    const dateTxt = strip((b.match(/events-list-item__date[^>]*>([\s\S]*?)<\/div>/) || [])[1]);
    const name = strip((b.match(/ticket\/details\/[^"]+">([\s\S]*?)<\/a>/) || [])[1]);
    const gtdBlock = (b.match(/events-list-item__guaranteed">([\s\S]*?)<div class="events-list-item__buy-in/) || [])[1] || '';
    const buyBlock = (b.match(/events-list-item__buy-in">([\s\S]*?)<div class="events-list-item__live/) || [])[1] || '';
    const gi = gtdBlock.match(/price__integer">([^<]*)</);
    const bi = buyBlock.match(/price__integer">([^<]*)</);
    const live = /events-list-item__live">\s*<[a-z]/i.test(b);
    events.push({
      id, name, color, dateTxt,
      guaranteed: gi ? money(gi[1]) : null,
      buyIn: bi ? money(bi[1]) : null,
      game: category[id] || null,
      live,
    });
  }
  return { totalPages, total, events };
}

function parseFrenchDate(txt) {
  // "Jeudi 10 décembre 2026 - 16:00"
  const m = txt.toLowerCase().match(/(\d{1,2})\s+([a-zéû]+)\s+(\d{4})\s*-\s*(\d{1,2}):(\d{2})/);
  if (!m || !MONTHS[m[2]]) return null;
  const p = (n) => String(n).padStart(2, '0');
  return `${m[3]}-${p(MONTHS[m[2]])}-${p(m[1])}T${p(m[4])}:${m[5]}`;
}

function parseDetail(html) {
  const out = {};
  const tf = html.match(/<div class="text-formatted">\s*<h2>([\s\S]*?)<\/h2>\s*<p>([\s\S]*?)<\/p>/);
  if (tf) {
    out.game = strip(tf[1]);
    out.start = parseFrenchDate(strip(tf[2]));
  }
  const addr = html.match(/<address>([\s\S]*?)<\/address>/);
  if (addr) out.address = strip(addr[1]).replace(/^Adresse\s*:\s*/i, '');

  const fields = {};
  for (const m of html.matchAll(/<div class="event-infos-item\s*([^"]*)">\s*<h[24] class="event-infos-item__title">([\s\S]*?)<\/h[24]>([\s\S]*?)<\/div>/g)) {
    if (m[1].includes('grayed-out')) continue;
    const key = strip(m[2]);
    const p = m[3].match(/<p>([\s\S]*?)<\/p>/);
    if (p) fields[key] = p[1];
  }
  const txt = (k) => (fields[k] != null ? strip(fields[k]) : null);
  out.guaranteed = fields['Guaranteed'] != null ? money(fields['Guaranteed']) : null;
  out.buyIn = fields['Buy-in'] != null ? money(fields['Buy-in']) : null;
  out.prizePool = fields['Prize pool'] != null ? money(fields['Prize pool']) : null;
  out.bounty = fields['Value k-o'] != null ? money(fields['Value k-o']) : null;
  const stack = txt('Starting pack');
  out.startingStack = stack ? Number(stack.replace(/[^\d]/g, '')) || stack : null;
  out.earlyBird = txt('Early bird');
  const blind = txt('Blind');
  out.blindMinutes = blind ? Number((blind.match(/\d+/) || [])[0]) || null : null;
  out.lateReg = txt('Registration close');
  out.kind = txt('Kind');
  out.ranking = txt('Ranking');
  return out;
}

// Année : la liste ne donne que jj.mm -> on déduit (chronologique, à partir d'aujourd'hui)
function inferStart(dateTxt, prevIso) {
  const m = dateTxt.match(/(\d{1,2})\.(\d{1,2})\s*\|\s*(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const p = (n) => String(n).padStart(2, '0');
  const now = new Date();
  let year = prevIso ? Number(prevIso.slice(0, 4)) : now.getFullYear();
  const prevMonth = prevIso ? Number(prevIso.slice(5, 7)) : now.getMonth() + 1;
  if (Number(m[2]) < prevMonth - 1) year++;
  return `${year}-${p(m[2])}-${p(m[1])}T${p(m[3])}:${m[4]}`;
}

// Champs remplis par la page détaillée d'un tournoi.
const DETAIL_KEYS = ['game', 'start', 'address', 'guaranteed', 'buyIn', 'prizePool', 'bounty',
  'startingStack', 'earlyBird', 'blindMinutes', 'lateReg', 'kind', 'ranking'];
const FULL_EVERY_DAYS = 7;

// Synchro incrémentale : la liste (7 pages) est toujours relue en entier. La page détaillée
// d'un tournoi n'est relue que si c'est un nouveau tournoi, si sa ligne dans la liste a changé
// (nom, date, heure, buy-in, garanti…), s'il commence dans les 48 h ou a déjà commencé
// (prize pool), ou si sa lecture précédente avait échoué. Sinon on reprend les détails déjà
// enregistrés. Une synchro complète est faite si demandée ou si la dernière date de plus de 7 jours.
async function scrapeVenue(venue = 'namur', onProgress = () => {}, { previous = null, full = false } = {}) {
  requests = 0;
  const vid = VENUES[venue] ?? Number(venue);
  const lastFull = previous?.fullSyncAt ? new Date(previous.fullSyncAt) : null;
  if (!lastFull || Date.now() - lastFull > FULL_EVERY_DAYS * 864e5) full = true;
  const prevById = new Map((previous?.events || []).map((e) => [e.id, e]));
  const listUrl = (page) => `${BASE}/fr/ticketing/ticket/list/${vid}?PageIndex=${page}`;

  onProgress({ phase: 'list', done: 0, total: 1, message: 'Lecture de la page 1…' });
  const first = parseList(await get(listUrl(1)));
  const pages = [first];
  let done = 1;
  onProgress({ phase: 'list', done, total: first.totalPages, message: `Pages de l'agenda : 1/${first.totalPages}` });
  const rest = await pool(
    Array.from({ length: first.totalPages - 1 }, (_, i) => i + 2), 4,
    async (n) => {
      const r = parseList(await get(listUrl(n)));
      done++;
      onProgress({ phase: 'list', done, total: first.totalPages, message: `Pages de l'agenda : ${done}/${first.totalPages}` });
      return r;
    });
  pages.push(...rest);

  // dédoublonnage
  const seen = new Set();
  const events = [];
  for (const p of pages) for (const e of p.events) if (!seen.has(e.id)) { seen.add(e.id); events.push(e); }

  let prev = null;
  for (const e of events) {
    e.listSig = [e.name, e.color, e.dateTxt, e.guaranteed, e.buyIn, e.game, e.live].join('|');
    e.start = inferStart(e.dateTxt, prev); prev = e.start || prev;
  }

  const soon = Date.now() + 48 * 3600e3;
  const toFetch = [];
  let reused = 0;
  for (const e of events) {
    const old = prevById.get(e.id);
    const ok = !full && old && old.listSig === e.listSig && !old.detailError
      && old.start && new Date(old.start) > soon;
    if (old?.results) e.results = old.results;
    if (ok) {
      for (const k of DETAIL_KEYS) if (old[k] != null && old[k] !== '') e[k] = old[k];
      reused++;
    } else toFetch.push(e);
  }

  let d = 0;
  onProgress({ phase: 'details', done: 0, total: toFetch.length, message: `Détails des tournois : 0/${toFetch.length}` });
  await pool(toFetch, 6, async (e) => {
    try {
      const det = parseDetail(await get(`${BASE}/fr/ticketing/ticket/details/${e.id}`));
      for (const [k, v] of Object.entries(det)) if (v != null && v !== '') e[k] = v;
    } catch (err) {
      e.detailError = String(err.message || err);
    }
    d++;
    onProgress({ phase: 'details', done: d, total: toFetch.length, message: `Détails des tournois : ${d}/${toFetch.length}` });
  });

  for (const e of events) {
    e.url = `${BASE}/fr/ticketing/ticket/details/${e.id}`;
    e.blindsUrl = `${BASE}/fr/ticketing/blind/list/${e.id}`;
    delete e.dateTxt;
  }
  events.sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  const now = new Date().toISOString();
  return {
    venue, updatedAt: now, fullSyncAt: full ? now : previous.fullSyncAt,
    mode: full ? 'full' : 'incremental', requests, detailsFetched: toFetch.length, detailsReused: reused,
    fetchedIds: toFetch.map((e) => e.id),
    count: events.length, expected: first.total, events,
  };
}

async function fetchBlinds(id) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('id invalide');
  const html = await get(`${BASE}/fr/ticketing/blind/list/${id}`);
  const body = (html.match(/<tbody>([\s\S]*?)<\/tbody>/) || [])[1] || '';
  const rows = [];
  for (const tr of body.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const c = [...tr[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((m) => strip(m[1]));
    if (c.length < 6) continue;
    rows.push({ type: c[0], level: c[1] ? Number(c[1]) : null, minutes: Number(c[2]) || null, sb: Number(c[3]) || 0, bb: Number(c[4]) || 0, ante: Number(c[5]) || 0 });
  }
  return rows;
}

// ---------- résultats ----------
// Page /fr/ranking/result/details/<lieu>?ticketId=<id> : entrées, prize pool, joueurs restants,
// et les places payées (place, nom, gain). Les joueurs éliminés sans gain ne sont pas gardés.
const resultsUrl = (venue, id) => `${BASE}/fr/ranking/result/details/${VENUES[venue] ?? venue}?ticketId=${id}`;

function parseResults(html) {
  if (!html.includes('results-detail__toolbar')) return { available: false }; // « Aucun classement disponible »
  const st = html.match(/results-detail__stat">\s*<strong>(\d+)<\/strong>\s*<span>\s*\/\s*(\d+)/);
  const pp = html.match(/Prize pool\s*:\s*<\/strong>\s*<span class="price__integer">([^<]*)</);
  const up = html.match(/results-detail__updated">[\s\S]*?<time datetime="([^"]+)"/);
  const body = (html.match(/<tbody>([\s\S]*?)<\/tbody>/) || [])[1] || '';
  const paid = [];
  for (const tr of body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const c = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => strip(m[1]));
    const prize = c.length >= 5 && /\d/.test(c[4]) ? money(c[4]) : null;
    if (prize) paid.push({ pos: Number(c[0]) || null, name: c[1], prize });
  }
  paid.sort((a, b) => (a.pos ?? 1e9) - (b.pos ?? 1e9));
  return {
    available: true,
    remaining: st ? Number(st[1]) : null,
    entries: st ? Number(st[2]) : null,
    prizePool: pp ? money(pp[1]) : null,
    lastUpdate: up ? up[1] : null,
    paid,
  };
}

// Relit les résultats des tournois commencés depuis moins de 7 jours, jusqu'à ce qu'ils soient
// définitifs : lus plus de 36 h après le début (le lendemain, le tournoi est terminé).
// Retourne le nombre de pages lues.
async function updateResults(venue, r) {
  const now = Date.now();
  const todo = r.events.filter((e) => {
    if (!e.start) return false;
    const t = new Date(e.start).getTime();
    if (t > now) return false;
    if (now - t < 7 * 864e5 && !e.results?.final) return true;
    // rattrapage : résultats déjà lus avant l'ajout des places payées (30 derniers jours)
    return now - t < 30 * 864e5 && e.results?.available && !Array.isArray(e.results.paid);
  });
  await pool(todo, 4, async (e) => {
    try {
      const res = parseResults(await get(resultsUrl(venue, e.id)));
      res.fetchedAt = new Date().toISOString();
      res.final = e.results?.final || now - new Date(e.start).getTime() > 36 * 3600e3;
      e.results = res;
    } catch { /* on réessaiera à la prochaine synchro */ }
  });
  return todo.length;
}

// Le Circus retire les tournois passés de son agenda : on reprend ceux de la synchro précédente
// qui ont déjà commencé et ne sont plus en ligne. (Un tournoi futur qui disparaît est
// considéré comme annulé et n'est pas gardé.) Retourne le nombre de tournois conservés.
function mergePast(previous, r) {
  const online = new Set(r.events.map((e) => e.id));
  const now = new Date();
  const past = (previous?.events || []).filter((e) => e.start && !online.has(e.id) && new Date(e.start) < now)
    .map((e) => ({ ...e, archived: true }));
  r.events = [...past, ...r.events].sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  r.online = online.size;
  r.archived = past.length;
  r.count = r.events.length;
  return past.length;
}

module.exports = { scrapeVenue, fetchBlinds, mergePast, updateResults, parseResults, parseList, parseDetail, VENUES, requestCount: () => requests };

if (require.main === module) {
  // node scraper.js namur [chemin/ancien.json] [--full]
  const args = process.argv.slice(2);
  const prevFile = args.find((a) => a.endsWith('.json'));
  const previous = prevFile ? JSON.parse(require('fs').readFileSync(prevFile, 'utf8')) : null;
  scrapeVenue(args.find((a) => !a.startsWith('--') && !a.endsWith('.json')) || 'namur',
    (p) => process.stderr.write(`\r${p.message}        `), { previous, full: args.includes('--full') })
    .then((r) => { process.stderr.write('\n'); console.log(JSON.stringify(r, null, 2)); })
    .catch((e) => { console.error(e); process.exit(1); });
}
