// Serveur local : node server.js  ->  http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const { scrapeVenue, fetchBlinds, mergePast, updateResults, VENUES } = require('./scraper');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const DATA = path.join(__dirname, 'data');
fs.mkdirSync(DATA, { recursive: true });

const status = {}; // venue -> { running, phase, done, total, message, error, startedAt }
const blindsCache = new Map();

const dataFile = (v) => path.join(DATA, `${v}.json`);
const send = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json' };

function startUpdate(venue, full = false) {
  if (status[venue]?.running) return false;
  status[venue] = { running: true, phase: 'start', done: 0, total: 0, message: 'Démarrage…', startedAt: Date.now() };
  let previous = null;
  try { previous = JSON.parse(fs.readFileSync(dataFile(venue), 'utf8')); } catch {}
  scrapeVenue(venue, (p) => Object.assign(status[venue], p), { previous, full })
    .then(async (r) => {
      const kept = mergePast(previous, r);
      await updateResults(venue, r);
      fs.writeFileSync(dataFile(venue), JSON.stringify(r, null, 1));
      const mode = r.mode === 'full' ? 'synchro complète' : `${r.detailsFetched} fiche${r.detailsFetched > 1 ? 's' : ''} relue${r.detailsFetched > 1 ? 's' : ''}`;
      status[venue] = { running: false, phase: 'done', message: `${r.count} tournois mis à jour (${mode}, ${r.requests} requêtes)${kept ? ` · ${kept} passés conservés` : ''}`, finishedAt: Date.now() };
      console.log(`[${venue}] ${r.mode} · ${r.requests} requêtes · ${r.count} tournois (dont ${kept} passés conservés)`);
    })
    .catch((e) => {
      status[venue] = { running: false, phase: 'error', error: String(e.message || e), message: 'Échec de la mise à jour' };
      console.error(`[${venue}]`, e);
    });
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const venue = VENUES[url.searchParams.get('venue')] ? url.searchParams.get('venue') : 'namur';
  try {
    if (url.pathname === '/api/events') {
      if (!fs.existsSync(dataFile(venue))) return send(res, 200, { venue, updatedAt: null, events: [] });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return fs.createReadStream(dataFile(venue)).pipe(res);
    }
    if (url.pathname === '/api/update' && req.method === 'POST') {
      const started = startUpdate(venue, url.searchParams.get('full') === '1');
      return send(res, 202, { started, status: status[venue] });
    }
    if (url.pathname === '/api/status') return send(res, 200, status[venue] || { running: false });
    const bm = url.pathname.match(/^\/api\/blinds\/([0-9a-f-]{36})$/i);
    if (bm) {
      if (!blindsCache.has(bm[1])) blindsCache.set(bm[1], await fetchBlinds(bm[1]));
      return send(res, 200, blindsCache.get(bm[1]));
    }

    // fichiers statiques
    let p = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
    if (!p.startsWith(PUBLIC) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  } catch (e) {
    send(res, 500, { error: String(e.message || e) });
  }
});

// Si le port est pris (agenda déjà lancé ailleurs), on essaie le suivant au lieu de planter.
let port = PORT;
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && port < PORT + 10) {
    console.log(`Port ${port} déjà utilisé, essai sur ${port + 1}…`);
    server.listen(++port);
  } else {
    console.error(e.message);
    process.exit(1);
  }
});
server.on('listening', () => {
  console.log(`Agenda Circus Poker : http://localhost:${port}`);
  if (!fs.existsSync(dataFile('namur'))) startUpdate('namur');
});
server.listen(port);
