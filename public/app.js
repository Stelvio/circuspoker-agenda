'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtMoney = (n) => (n == null ? '—' : n.toLocaleString('fr-BE') + ' €');
const fmtInt = (n) => (n == null ? '—' : Number(n).toLocaleString('fr-BE'));
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const state = {
  venue: localStorage.getItem('venue') || 'namur',
  view: matchMedia('(max-width: 700px)').matches ? 'list' : 'week', // mobile : liste ; PC : semaine
  showPast: false, // vue Agenda : tournois passés masqués par défaut
  q: '',
  festivals: new Set(), // festivals cochés
  data: null,
  events: [],
  cursor: new Date(), // semaine / mois affichés
};

// ---------- infos des casinos (source : pages contact de circus-poker.com) ----------
const CASINOS = {
  namur: {
    name: 'Circus Casino Resort Namur',
    tagline: '1er Casino Resort de Belgique, au bord de la Meuse',
    photo: 'img/namur.jpg',
    hours: 'Ouvert 7 j/7 · 24 h/24',
    address: 'Avenue du Baron de Moreau 1, 5000 Namur, Belgique',
    phone: '+32 81 64 92 20',
    poker: "Jusqu'à 70 tables dédiées au cash game et aux tournois",
    site: 'https://www.circus-poker.com/fr/namur/contact',
  },
  spa: {
    name: 'Casino de Spa',
    tagline: 'Le plus vieux casino du monde, au cœur des Ardennes',
    photo: 'img/spa.jpg',
    hours: null,
    address: 'Rue Royale 4, 4900 Spa, Belgique',
    phone: '+32 87 77 20 52',
    poker: 'Tournois hebdo & mensuels, cash game · contact poker +32 455 18 11 74',
    site: 'https://www.circus-poker.com/fr/spa/contact',
  },
  paris: {
    name: 'Club Circus Paris',
    tagline: 'Le club de jeux du XVIe arrondissement',
    photo: 'img/paris.png',
    hours: 'Ouvert 7 j/7 · 15 h – 6 h',
    address: '37 Boulevard Murat, 75016 Paris, France',
    phone: '+33 1 81 70 69 00',
    poker: 'Plus de 30 tables : poker (tournois & cash game), Punto Banco, Blackjack…',
    site: 'https://www.circus-poker.com/fr/paris/contact',
  },
};

function renderCasino() {
  const c = CASINOS[state.venue];
  if (!c) { $('#casino').innerHTML = ''; return; }
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.name + ', ' + c.address)}`;
  const city = c.address.split(',').slice(-2, -1)[0].replace(/^\s*\d+\s*/, '').trim();
  const open = localStorage.getItem('casinoOpen') === '1';
  $('#casino').innerHTML = `
    <div class="casino-line">
      <button class="casino-toggle" id="casinoToggle" aria-expanded="${open}" title="Afficher / masquer les infos du casino"><b>${esc(c.name)}</b><span class="chev">▾</span></button>
      ${c.hours ? `<span class="ci">🕒 ${esc(c.hours)}</span>` : ''}
      <a class="ci" href="${esc(maps)}" target="_blank" rel="noopener" title="Itinéraire">📍 ${esc(city)}</a>
      <a class="ci" href="tel:${c.phone.replace(/[^+\d]/g, '')}">📞 ${esc(c.phone)}</a>
      <a class="ci" href="${esc(c.site)}" target="_blank" rel="noopener">Site ↗</a>
    </div>
    <div class="casino-more"${open ? '' : ' hidden'}>
      <div class="casino-photo" style="background-image:url('${c.photo}')"></div>
      <div class="casino-body">
        <p class="casino-tag">${esc(c.tagline)}</p>
        <ul class="casino-info">
          <li><span>📍</span>${esc(c.address)}</li>
          <li><span>♠</span>${esc(c.poker)}</li>
        </ul>
        <div class="casino-actions"><a class="btn" href="${esc(maps)}" target="_blank" rel="noopener">Itinéraire ↗</a></div>
      </div>
    </div>`;
  $('#casinoToggle').onclick = () => {
    const more = $('#casino .casino-more');
    more.hidden = !more.hidden;
    $('#casinoToggle').setAttribute('aria-expanded', String(!more.hidden));
    localStorage.setItem('casinoOpen', more.hidden ? '0' : '1');
  };
}

// ---------- données ----------
function enrich(e) {
  const d = e.start ? new Date(e.start) : null;
  let festival = null;
  let title = e.name.trim();
  let m = title.match(/^#?\s*([^|]+?)\s*\|\s*(.+)$/);
  if (m) { festival = m[1]; title = m[2]; }
  else if ((m = title.match(/^#([\w' ]+?)\s+[-–—]\s+(.+)$/))) { festival = m[1]; title = m[2]; }
  if (festival) festival = festival.replace(/^#/, '').replace(/\s*festival\s*/i, '').trim();
  title = title.replace(/^#\s*/, '');
  const qualifier = /qualif/i.test(e.name);
  return { ...e, date: d, festival, title, qualifier, plo: /omaha/i.test(e.game || ''), freeze: /freeze/i.test(e.kind || '') };
}

// Deux modes : local (node server.js, avec bouton de mise à jour) ou statique (GitHub Pages :
// données data/<lieu>.json mises à jour automatiquement par GitHub Actions).
let STATIC = location.hostname.endsWith('github.io'); // en ligne : pas de serveur à interroger
const STATIC_VENUES = ['namur', 'spa'];
const fresh = (u) => `${u}${u.includes('?') ? '&' : '?'}t=${Date.now()}`; // évite le cache de GitHub Pages

function enterStaticMode() {
  STATIC = true;
  if (!STATIC_VENUES.includes(state.venue)) state.venue = STATIC_VENUES[0];
  $('#venues').hidden = STATIC_VENUES.length < 2;
  $$('#venues button').forEach((b) => { b.hidden = !STATIC_VENUES.includes(b.dataset.venue); b.classList.toggle('on', b.dataset.venue === state.venue); });
  const btn = $('#btnUpdate');
  btn.disabled = true;
  btn.classList.add('static');
  btn.title = 'Le calendrier se met à jour automatiquement toutes les 3 heures';
  $('.sync-main', btn).innerHTML = '<span class="ico">↻</span> Mise à jour automatique';
}

async function load() {
  $('#main').innerHTML = '<div class="empty">Chargement…</div>';
  if (STATIC && !$('#btnUpdate').classList.contains('static')) enterStaticMode();
  let r = STATIC ? null : await fetch(`api/events?venue=${state.venue}`).catch(() => null);
  if (!STATIC && !(r && r.ok && (r.headers.get('content-type') || '').includes('json'))) enterStaticMode();
  if (STATIC) r = await fetch(fresh(`data/${state.venue}.json`));
  state.data = r.ok ? await r.json() : { events: [] };
  // les « Cash Game // 19:00 - 4:00 » ne sont pas des tournois : on ne les affiche pas
  state.events = (state.data.events || []).filter((e) => !/^\s*cash\s*game/i.test(e.name)).map(enrich).filter((e) => e.date);
  // un préfixe « #X - » n'est un festival que s'il revient souvent (sinon c'est juste le nom du tournoi)
  // Un vrai festival (Christmas, Winter…) regroupe au moins 3 tournois différents. Une série
  // hebdomadaire (« #Circus Monday - Double Chance », toujours le même tournoi) n'en est pas un.
  const byFest = {};
  for (const e of state.events) if (e.festival) (byFest[e.festival] ??= new Set()).add(e.title);
  for (const e of state.events) {
    const titles = e.festival && byFest[e.festival];
    if (titles && (titles.size < 3 || state.events.filter((x) => x.festival === e.festival).length < 3)) {
      e.festival = null; e.title = e.name.replace(/^#\s*/, '').trim();
    }
  }
  // festivals
  const fests = [...new Set(state.events.map((e) => e.festival).filter(Boolean))]
    .map((f) => ({ f, ...festivalRange(f) }))
    .sort((a, b) => a.from - b.from);
  for (const f of [...state.festivals]) if (!fests.some((x) => x.f === f)) state.festivals.delete(f);
  $('#festivals').innerHTML = fests.map(({ f, from, to }) =>
    `<label class="fcheck"><input type="checkbox" value="${esc(f)}"${state.festivals.has(f) ? ' checked' : ''}><span>${esc(f)}</span><small>${shortRange(from, to)}</small></label>`).join('');
  $('#updated').textContent = `${state.events.length} tournois`;
  renderLastSync();
  render();
}

function filtered() {
  const q = state.q.trim().toLowerCase();
  return state.events.filter((e) => {
    if (q && !(`${e.name} ${e.game} ${e.kind}`.toLowerCase().includes(q))) return false;
    if (state.festivals.size && !state.festivals.has(e.festival)) return false;
    return true;
  });
}

// ---------- rendu ----------
function tags(e) {
  const t = [];
  if (e.festival) t.push(`<span class="tag fest">${esc(e.festival)}</span>`);
  if (e.qualifier) t.push('<span class="tag q">Qualif</span>');
  t.push(`<span class="tag${e.plo ? ' plo' : ''}">${e.plo ? 'PLO' : 'NLH'}</span>`);
  if (e.kind) t.push(`<span class="tag">${esc(e.kind === 'Multiple entries' ? 'Re-entry' : e.kind)}</span>`);
  if (e.startingStack) t.push(`<span class="tag">${fmtInt(e.startingStack)} jetons</span>`);
  if (e.blindMinutes) t.push(`<span class="tag">${e.blindMinutes} min</span>`);
  if (e.bounty) t.push(`<span class="tag">KO ${fmtMoney(e.bounty)}</span>`);
  return t.join('');
}

function renderStats(list) {
  const now = new Date();
  const upcoming = list.filter((e) => e.date >= now);
  const next = upcoming[0];
  const last = list[list.length - 1];
  $('#stats').innerHTML = `
    <span class="st"><b>${list.length}</b>${list.length !== state.events.length ? ` / ${state.events.length}` : ''} tournois</span>
    ${next ? `<button class="st st-next" data-open="${next.id}" title="Ouvrir le prochain tournoi">Prochain : <b>${next.date.toLocaleDateString('fr-BE', { weekday: 'short', day: 'numeric', month: 'short' })} ${pad(next.date.getHours())}:${pad(next.date.getMinutes())}</b> <span class="st-name">${esc(next.title)}</span></button>` : ''}
    ${last ? `<span class="st">Jusqu'au <b>${last.date.toLocaleDateString('fr-BE', { day: 'numeric', month: 'short', year: 'numeric' })}</b></span>` : ''}`;
}

function render() {
  const searching = state.q.trim().length > 0;
  const special = searching || state.festivals.size > 0;
  $$('#views button').forEach((b) => b.classList.toggle('on', !special && b.dataset.view === state.view));
  $$('#venues button').forEach((b) => b.classList.toggle('on', b.dataset.venue === state.venue));
  if ($('#casino').dataset.venue !== state.venue) { renderCasino(); $('#casino').dataset.venue = state.venue; }
  const list = filtered();
  renderStats(list);
  if (!state.events.length) { $('#main').innerHTML = '<div class="empty">Aucune donnée. Cliquez sur « Mettre à jour le calendrier ».</div>'; return; }
  if (searching) return renderSearch(list);
  if (state.festivals.size) return renderFestival(list);
  ({ list: renderAgenda, week: renderWeek, month: renderMonth })[state.view](list);
}

// période couverte par un festival (tous ses tournois, indépendamment des filtres)
function festivalRange(f) {
  const evs = state.events.filter((e) => e.festival === f);
  return { from: evs[0].date, to: evs[evs.length - 1].date, count: evs.length };
}
function shortRange(from, to) {
  const o = { day: 'numeric', month: 'short' };
  return dayKey(from) === dayKey(to) ? from.toLocaleDateString('fr-BE', o) : `${from.toLocaleDateString('fr-BE', o)} → ${to.toLocaleDateString('fr-BE', o)}`;
}

// écran festival(s) : calendrier limité aux jours des festivals cochés
function renderFestival(list) {
  const names = [...state.festivals];
  const ranges = names.map(festivalRange);
  const from = new Date(Math.min(...ranges.map((r) => r.from)));
  const to = new Date(Math.max(...ranges.map((r) => r.to)));
  const count = ranges.reduce((n, r) => n + r.count, 0);
  const o = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
  const nDays = Math.round((new Date(to).setHours(0, 0, 0, 0) - new Date(from).setHours(0, 0, 0, 0)) / 86400000) + 1;
  const head = `<div class="search-h fest-h"><div><h2>${names.map(esc).join(' + ')}</h2>
    <p class="sub">Du ${from.toLocaleDateString('fr-BE', o)} au ${to.toLocaleDateString('fr-BE', o)} · ${nDays} jour${nDays > 1 ? 's' : ''} · ${list.length === count ? count : `${list.length} / ${count}`} tournois</p></div>
    <button class="btn ghost" data-clear-festival>✕ Tout décocher</button></div>`;
  // calendrier en colonnes : uniquement les jours du festival (une ligne jusqu'à 10 jours, sinon 7 par ligne)
  const today = dayKey(new Date());
  let cols = '';
  for (let i = 0; i < nDays; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    const k = dayKey(d);
    const evs = list.filter((e) => dayKey(e.date) === k);
    cols += `<div class="wcol${k === today ? ' is-today' : ''}"><h3>${d.toLocaleDateString('fr-BE', { weekday: 'long' })}<b>${d.getDate()} ${d.toLocaleDateString('fr-BE', { month: 'short' })}</b></h3>
      ${evs.map(weekEvent).join('') || '<div class="wnone">—</div>'}
    </div>`;
  }
  $('#main').innerHTML = head + `<div class="week" style="--cols: ${nDays <= 10 ? nDays : 7}">${cols}</div>`;
  window.scrollTo({ top: 0 });
}
function clearFestival() { state.festivals.clear(); $$('#festivals input').forEach((i) => { i.checked = false; }); render(); }

// écran de recherche : toujours en liste, quelle que soit la vue choisie
// vue Agenda : commence aujourd'hui ; les tournois déjà passés s'affichent sur demande
function renderAgenda(list) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const past = list.filter((e) => e.date < today).length;
  renderList(state.showPast ? list : list.filter((e) => e.date >= today));
  if (past) $('#main').insertAdjacentHTML('afterbegin', `<button class="btn ghost past-toggle" data-show-past>${state.showPast ? '↓ Masquer les tournois passés' : `↑ Afficher les ${past} tournois passés`}</button>`);
}

function renderSearch(list) {
  const head = `<div class="search-h"><h2>${list.length} résultat${list.length > 1 ? 's' : ''} pour « ${esc(state.q.trim())} »</h2><button class="btn ghost" data-clear-search>✕ Effacer la recherche</button></div>`;
  if (!list.length) { $('#main').innerHTML = head + '<div class="empty">Aucun tournoi ne correspond à cette recherche.</div>'; return; }
  renderList(list);
  $('#main').insertAdjacentHTML('afterbegin', head);
}

function renderList(list) {
  if (!list.length) { $('#main').innerHTML = '<div class="empty">Aucun tournoi ne correspond aux filtres.</div>'; return; }
  const now = new Date();
  const today = dayKey(now);
  const groups = new Map();
  for (const e of list) { const k = dayKey(e.date); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  let html = '';
  for (const [k, evs] of groups) {
    const d = evs[0].date;
    html += `<section class="day"><div class="day-h"><h2>${d.toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>${k === today ? '<span class="today">Aujourd\'hui</span>' : ''}<span class="count">${evs.length} tournoi${evs.length > 1 ? 's' : ''}</span></div>`;
    for (const e of evs) {
      html += `<article class="ev${e.date < now ? ' past' : ''}" data-id="${e.id}" style="--c:${esc(e.color || '')}">
        <div class="time">${pad(e.date.getHours())}:${pad(e.date.getMinutes())}</div>
        <div class="stripe"></div>
        <div><div class="name">${esc(e.title)}</div><div class="meta">${tags(e)}${resultsSummary(e) ? `<span class="res-sum">${resultsSummary(e)}</span>` : ''}</div></div>
        <div class="money gtd">${e.guaranteed ? `<div class="k">Garanti</div><div class="v">${fmtMoney(e.guaranteed)}</div>` : ''}</div>
        <div class="money"><div class="k">Buy-in</div><div class="v">${fmtMoney(e.buyIn)}</div></div>
        <div class="cal-btns">${phase(e) === 'upcoming' ? gcalLink(e) + outlookLink(e) : resultsLink(e)}</div>
      </article>`;
    }
    html += '</section>';
  }
  $('#main').innerHTML = html;
}

function startOfWeek(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }

// ---------- résultats ----------
// Avant le début : rien. Du début au lendemain 6 h : « Classement live ». Ensuite : « Résultats ».
const VENUE_IDS = { namur: 1, spa: 2, paris: 3 };
const resultsUrl = (e) => `https://www.circus-poker.com/fr/ranking/result/details/${VENUE_IDS[state.venue]}?ticketId=${e.id}`;
function phase(e) {
  const now = new Date();
  if (e.date > now) return 'upcoming';
  const end = new Date(e.date.getFullYear(), e.date.getMonth(), e.date.getDate() + 1, 6, 0);
  return now < end ? 'live' : 'done';
}
const ICON_TROPHY = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V18h3v3H8v-3h3v-3.1A5 5 0 0 1 8.3 12H8a4 4 0 0 1-4-4V5h3zm0 4H6v1a2 2 0 0 0 1 1.7zm10 0v2.7A2 2 0 0 0 18 8V7z"/></svg>';
function resultsLink(e, big = false) {
  const p = phase(e);
  if (p === 'upcoming') return '';
  const label = p === 'live' ? '<span class="live-dot"></span><span class="lbl">Classement live</span>' : `${ICON_TROPHY}<span class="lbl">Résultats</span>`;
  return `<a class="${big ? 'btn' : 'res-btn'} ${p === 'live' ? 'is-live' : 'is-done'}" href="${esc(resultsUrl(e))}" target="_blank" rel="noopener" title="Voir le classement sur circus-poker.com">${label}${big ? ' ↗' : ''}</a>`;
}
// places payées, lues pendant la synchro
function paidTable(e) {
  const r = e.results;
  if (phase(e) === 'upcoming' || !r?.available) return '';
  const head = `<h3>Top des places payées${r.entries ? ` <small>${fmtInt(r.entries)} entrées</small>` : ''}</h3>`;
  if (!r.paid?.length) {
    return `<div class="paid">${head}<p class="paid-none">${phase(e) === 'live' ? 'Tournoi en cours : les gains apparaîtront à la fin.' : 'Aucune place payée publiée pour ce tournoi (ex. Day 1 : les gains sont sur la journée finale).'} <a href="${esc(resultsUrl(e))}" target="_blank" rel="noopener">Classement complet ↗</a></p></div>`;
  }
  const at = r.fetchedAt ? new Date(r.fetchedAt).toLocaleString('fr-BE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return `<div class="paid">${head}<table><thead><tr><th>Place</th><th>Joueur</th><th>Gain</th></tr></thead><tbody>${r.paid.map((p) =>
    `<tr${p.pos === 1 ? ' class="win"' : ''}><td>${p.pos === 1 ? '🏆' : p.pos ?? ''}</td><td>${esc(p.name)}</td><td>${fmtMoney(p.prize)}</td></tr>`).join('')}</tbody></table>
    <p class="paid-src">Le Circus ne publie que le haut du classement. Source : circus-poker.com${at ? ` · lu le ${at}` : ''} · <a href="${esc(resultsUrl(e))}" target="_blank" rel="noopener">page officielle ↗</a></p></div>`;
}

// résumé lu pendant la synchro : « 168 entrées · prize pool 200 000 € »
function resultsSummary(e) {
  const r = e.results;
  if (!r?.available || !r.entries) return '';
  const pp = r.prizePool || e.prizePool;
  return `${r.entries} entrée${r.entries > 1 ? 's' : ''}${pp ? ` · ${fmtMoney(pp)}` : ''}`;
}

const weekEvent = (e) => `<div class="wev${e.date < new Date() ? ' past' : ''}" data-id="${e.id}" style="--c:${esc(e.color || '')}"><div class="t">${pad(e.date.getHours())}:${pad(e.date.getMinutes())}${e.festival ? ` <span class="wf">${esc(e.festival)}</span>` : ''}</div><div class="n">${esc(e.title)}</div><div class="b">${fmtMoney(e.buyIn)}${e.guaranteed ? ` · <span class="g">${fmtMoney(e.guaranteed)} GTD</span>` : ''}</div></div>`;

function renderWeek(list) {
  const start = startOfWeek(state.cursor);
  const end = new Date(start); end.setDate(end.getDate() + 6);
  const today = dayKey(new Date());
  let cols = '';
  for (let i = 0; i < 7; i++) {
    const d = new Date(start); d.setDate(d.getDate() + i);
    const k = dayKey(d);
    const evs = list.filter((e) => dayKey(e.date) === k);
    cols += `<div class="wcol${k === today ? ' is-today' : ''}"><h3>${d.toLocaleDateString('fr-BE', { weekday: 'long' })}<b>${d.getDate()} ${d.toLocaleDateString('fr-BE', { month: 'short' })}</b></h3>
      ${evs.map(weekEvent).join('')}
    </div>`;
  }
  const label = `${start.toLocaleDateString('fr-BE', { day: 'numeric', month: 'short' })} – ${end.toLocaleDateString('fr-BE', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  $('#main').innerHTML = `<div class="week-nav"><button class="btn" data-nav="-7">‹</button><h2>${label}</h2><button class="btn" data-nav="7">›</button><button class="btn ghost" data-nav="0">Aujourd'hui</button></div><div class="week">${cols}</div>`;
}

function renderMonth(list) {
  const c = state.cursor;
  const first = new Date(c.getFullYear(), c.getMonth(), 1);
  const start = startOfWeek(first);
  const today = dayKey(new Date());
  const byDay = new Map();
  for (const e of list) { const k = dayKey(e.date); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(e); }
  let cells = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].map((d) => `<div class="mh">${d}</div>`).join('');
  const d = new Date(start);
  for (let i = 0; i < 42; i++) {
    const k = dayKey(d);
    const evs = byDay.get(k) || [];
    cells += `<div class="mcell${d.getMonth() !== c.getMonth() ? ' out' : ''}${k === today ? ' is-today' : ''}${evs.length ? '' : ' empty'}"><div class="d"><span class="dw">${d.toLocaleDateString('fr-BE', { weekday: 'long' })} </span>${d.getDate()}<span class="dw"> ${d.toLocaleDateString('fr-BE', { month: 'long' })}</span></div>
      ${evs.map((e) => `<div class="mev" data-id="${e.id}" style="--c:${esc(e.color || '')}" title="${esc(e.title)} · ${fmtMoney(e.buyIn)}"><span class="t">${pad(e.date.getHours())}:${pad(e.date.getMinutes())}</span>${e.festival ? `<span class="mf">${esc(e.festival)}</span>` : ''}<span>${esc(e.title)}</span></div>`).join('')}
    </div>`;
    d.setDate(d.getDate() + 1);
    if (i >= 34 && d.getMonth() !== c.getMonth()) break;
  }
  $('#main').innerHTML = `<div class="month-nav"><button class="btn" data-nav="-m">‹</button><h2>${first.toLocaleDateString('fr-BE', { month: 'long', year: 'numeric' })}</h2><button class="btn" data-nav="m">›</button><button class="btn ghost" data-nav="0">Aujourd'hui</button></div><div class="month">${cells}</div>`;
}

// ---------- fiche détaillée ----------
async function openEvent(id) {
  const e = state.events.find((x) => x.id === id);
  if (!e) return;
  const when = e.date.toLocaleString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const lateEst = e.lateReg && e.blindMinutes ? estimateLate(e, null) : null;
  $('#drawerInner').innerHTML = `
    <button class="close" id="close" aria-label="Fermer">×</button>
    <h2>${esc(e.title)}</h2>
    <div class="when">${when}</div>
    ${e.address ? `<div class="addr">${esc(e.address)}</div>` : ''}
    <div class="meta" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:12px">${tags(e)}</div>
    <div class="grid2">
      <div class="cell"><div class="k">Buy-in</div><div class="v">${fmtMoney(e.buyIn)}</div></div>
      <div class="cell"><div class="k">Garanti</div><div class="v" style="color:var(--gold)">${fmtMoney(e.guaranteed)}</div></div>
      <div class="cell"><div class="k">Stack de départ</div><div class="v">${fmtInt(e.startingStack)}</div></div>
      <div class="cell"><div class="k">Niveaux</div><div class="v">${e.blindMinutes ? e.blindMinutes + ' min' : '—'}</div></div>
      <div class="cell"><div class="k">Fin des inscriptions</div><div class="v" id="lateReg">${esc(e.lateReg || '—')}${lateEst ? ` <small style="color:var(--muted);font-weight:500">≈ ${lateEst}</small>` : ''}</div></div>
      <div class="cell"><div class="k">Format</div><div class="v">${esc(e.kind || '—')}</div></div>
      ${e.results?.available && e.results.entries ? `<div class="cell"><div class="k">Entrées</div><div class="v">${e.results.entries}</div></div>` : ''}
      ${phase(e) === 'live' && e.results?.available && e.results.remaining ? `<div class="cell"><div class="k">Joueurs restants</div><div class="v">${e.results.remaining}</div></div>` : ''}
      ${(e.results?.prizePool || e.prizePool) ? `<div class="cell"><div class="k">Prize pool</div><div class="v">${fmtMoney(e.results?.prizePool || e.prizePool)}</div></div>` : ''}
      ${e.earlyBird ? `<div class="cell"><div class="k">Early bird</div><div class="v">${esc(e.earlyBird)}</div></div>` : ''}
    </div>
    <div class="actions">
      ${resultsLink(e, true)}
      ${phase(e) !== 'done' ? `<a class="btn primary" href="${esc(e.url)}" target="_blank" rel="noopener">S'inscrire ↗</a>` : ''}
      ${phase(e) === 'upcoming' ? `<a class="btn btn-ico" href="${esc(gcalUrl(e))}" target="_blank" rel="noopener">${ICON_GCAL} Google Agenda</a>
      <a class="btn btn-ico" href="#" data-ics="${esc(e.id)}" download="tournoi-circus.ics">${ICON_OUTLOOK} Outlook</a>` : ''}
    </div>
    ${paidTable(e)}
    <div class="blinds" id="blinds"><h3>Structure des blinds</h3><div class="empty" style="padding:20px">Chargement…</div></div>`;
  $('#drawer').classList.add('on');
  document.body.classList.add('drawer-open');
  $('#drawer').scrollTop = 0;
  $('#scrim').classList.add('on');
  $('#close').onclick = closeDrawer;
  try {
    const rows = await getBlinds(id);
    if (!Array.isArray(rows) || !rows.length) throw new Error();
    const lr = parseInt(e.lateReg, 10);
    const exact = estimateLate(e, rows);
    if (exact) $('#lateReg').innerHTML = `${esc(e.lateReg)} <small style="color:var(--muted);font-weight:500">≈ ${exact}</small>`;
    $('#blinds').innerHTML = `<h3>Structure des blinds</h3><table><thead><tr><th>Niv.</th><th>Min</th><th>SB</th><th>BB</th><th>Ante</th></tr></thead><tbody>${rows.map((r) => /break/i.test(r.type)
      ? `<tr class="brk"><td colspan="5">Pause ${r.minutes || ''} min</td></tr>`
      : `<tr class="${r.level === lr ? 'lr' : ''}"><td>${r.level ?? ''}</td><td>${r.minutes ?? ''}</td><td>${fmtInt(r.sb)}</td><td>${fmtInt(r.bb)}</td><td>${r.ante ? fmtInt(r.ante) : '—'}</td></tr>`).join('')}</tbody></table>`;
  } catch {
    $('#blinds').innerHTML = `<h3>Structure des blinds</h3><p style="color:var(--muted)">Indisponible. <a href="${esc(e.blindsUrl)}" target="_blank" rel="noopener" style="color:var(--gold)">Voir sur le site ↗</a></p>`;
  }
}

// heure de fin des inscriptions : niveaux × durée (+ pauses si la structure est connue)
function estimateLate(e, rows) {
  const n = parseInt(e.lateReg, 10);
  if (!n) return null;
  let mins = 0;
  if (rows) {
    for (const r of rows) {
      mins += r.minutes || 0;
      if (!/break/i.test(r.type) && r.level >= n) break;
    }
  } else if (e.blindMinutes) mins = n * e.blindMinutes;
  if (!mins) return null;
  const end = new Date(e.date.getTime() + mins * 60000);
  return `${pad(end.getHours())}:${pad(end.getMinutes())}${dayKey(end) !== dayKey(e.date) ? ' (+1 j)' : ''}`;
}

function closeDrawer() { $('#drawer').classList.remove('on'); $('#scrim').classList.remove('on'); document.body.classList.remove('drawer-open'); }

// ---------- ajout aux agendas (Google / Outlook) ----------
// mêmes infos pour les deux : début = heure du tournoi, fin = toujours 23:59 le même jour
const dtLocal = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
function calFields(e) {
  return {
    title: `♠ ${e.festival ? `${e.festival} | ` : ''}${e.title} (${e.buyIn ?? '?'} €)`,
    start: e.date,
    end: new Date(e.date.getFullYear(), e.date.getMonth(), e.date.getDate(), 23, 59),
    details: [
      `Buy-in ${fmtMoney(e.buyIn)}${e.guaranteed ? ` · Garanti ${fmtMoney(e.guaranteed)}` : ''}`,
      `Stack ${fmtInt(e.startingStack)} · niveaux ${e.blindMinutes || '?'} min · ${e.kind || ''}`,
      e.lateReg ? `Fin des inscriptions : ${e.lateReg}` : '',
      e.url,
    ].filter(Boolean).join('\n'),
    location: e.address || '',
  };
}
function gcalUrl(e) {
  const f = calFields(e);
  const q = new URLSearchParams({
    action: 'TEMPLATE', text: f.title, dates: `${dtLocal(f.start)}/${dtLocal(f.end)}`,
    ctz: 'Europe/Brussels', details: f.details, location: f.location,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}
// Outlook : fichier .ics généré dans le navigateur -> s'ouvre dans Outlook (PC) ou l'app agenda/Outlook (mobile)
// heure locale de Bruxelles "20261210T170000" -> "20261210T160000Z" (UTC, compris partout)
function brusselsToUtc(s) {
  const [y, mo, d, h, mi] = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/.exec(s).slice(1).map(Number);
  const offsetAt = (t) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  let t = Date.UTC(y, mo - 1, d, h, mi);
  t -= offsetAt(t - offsetAt(t));
  return new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}
function buildIcs(e) {
  const f = calFields(e);
  const ie = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/[;,]/g, (c) => '\\' + c).replace(/\r?\n/g, '\\n');
  const fold = (line) => line.match(/.{1,73}/gu).join('\r\n ');
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Agenda Circus Poker//FR', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${e.id}@agenda-circus`,
    `DTSTAMP:${now}`,
    `DTSTART:${brusselsToUtc(dtLocal(f.start))}`,
    `DTEND:${brusselsToUtc(dtLocal(f.end))}`,
    `SUMMARY:${ie(f.title)}`,
    `DESCRIPTION:${ie(f.details)}`,
    `LOCATION:${ie(f.location)}`,
    e.url ? `URL:${e.url}` : '',
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).map(fold).join('\r\n') + '\r\n';
}
// le lien reçoit son contenu au moment du clic (pas de fichier .ics par tournoi dans la page)
document.addEventListener('click', (ev) => {
  const a = ev.target.closest('a[data-ics]'); if (!a) return;
  const e = state.events.find((x) => x.id === a.dataset.ics); if (!e) return;
  a.href = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(buildIcs(e));
}, true);

// structure des blinds : API locale, ou fichier data/blinds-<lieu>.json en ligne
const blindsFile = {};
async function getBlinds(id) {
  if (!STATIC) return (await fetch(`api/blinds/${id}`)).json();
  blindsFile[state.venue] ??= fetch(fresh(`data/blinds-${state.venue}.json`)).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return (await blindsFile[state.venue])[id] || [];
}
// icônes (SVG inline, pas de dépendance)
const ICON_GCAL = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" fill="#fff"/><path d="M3 6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v2H3z" fill="#4285F4"/><path d="M17 21h1a3 3 0 0 0 3-3v-1h-4z" fill="#EA4335"/><path d="M3 17v1a3 3 0 0 0 3 3h1v-4z" fill="#34A853"/><path d="M17 8h4v9h-4z" fill="#FBBC04"/><text x="10.5" y="17.2" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="8" fill="#4285F4">31</text></svg>`;
const ICON_OUTLOOK = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="9" y="4" width="13" height="16" rx="2" fill="#28A8EA"/><path d="M9 11l6.5 4L22 11v7a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2z" fill="#0078D4"/><rect x="2" y="6" width="12" height="12" rx="2" fill="#0A5CB8"/><ellipse cx="8" cy="12" rx="3" ry="3.4" fill="none" stroke="#fff" stroke-width="1.8"/></svg>`;
const gcalLink = (e) =>
  `<a class="cal-ico" href="${esc(gcalUrl(e))}" target="_blank" rel="noopener" title="Ajouter à Google Agenda" aria-label="Ajouter à Google Agenda">${ICON_GCAL}</a>`;
const outlookLink = (e) =>
  `<a class="cal-ico" href="#" data-ics="${esc(e.id)}" download="tournoi-circus.ics" title="Ajouter à Outlook" aria-label="Ajouter à Outlook">${ICON_OUTLOOK}</a>`;

// ---------- mise à jour ----------
// dernière synchro, affichée dans le bouton (date + heure + temps écoulé)
function renderLastSync() {
  const at = state.data?.updatedAt ? new Date(state.data.updatedAt) : null;
  if (!at) { $('#lastSync').textContent = 'Jamais synchronisé'; return; }
  const min = Math.round((Date.now() - at) / 60000);
  const ago = min < 1 ? "à l'instant" : min < 60 ? `il y a ${min} min` : min < 1440 ? `il y a ${Math.floor(min / 60)} h` : `il y a ${Math.floor(min / 1440)} j`;
  $('#lastSync').innerHTML = `<span class="ls-long">Dernière synchro : ${at.toLocaleDateString('fr-BE', { day: '2-digit', month: '2-digit', year: 'numeric' })} à ${at.toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })} · ${ago}</span><span class="ls-short">↻ ${ago}</span>`;
}
setInterval(renderLastSync, 60000);

async function update() {
  if (STATIC) return;
  const btn = $('#btnUpdate');
  btn.disabled = true; btn.classList.add('spin');
  $('#progress').hidden = false;
  await fetch(`api/update?venue=${state.venue}`, { method: 'POST' });
  pollStatus();
}
async function pollStatus(initial = false) {
  if (STATIC) return;
  const s = await (await fetch(`api/status?venue=${state.venue}`)).json();
  if (initial && !s.running) return; // rien en cours : on n'affiche pas l'ancien statut
  const pct = s.total ? (s.phase === 'list' ? 10 * s.done / s.total : 10 + 90 * s.done / s.total) : 2;
  $('#progressBar').style.width = (s.running ? pct : 100) + '%';
  $('#progressText').textContent = s.error ? `Erreur : ${s.error}` : (s.message || '');
  if (s.running) { $('#btnUpdate').disabled = true; $('#btnUpdate').classList.add('spin'); $('#progress').hidden = false; return setTimeout(() => pollStatus(), 400); }
  $('#btnUpdate').disabled = false; $('#btnUpdate').classList.remove('spin');
  if (s.phase === 'done') { await load(); setTimeout(() => { $('#progress').hidden = true; }, 2500); }
}

// ---------- événements ----------
$('#btnUpdate').onclick = update;
localStorage.removeItem('flags');
$('#venues').onclick = (ev) => {
  const b = ev.target.closest('button'); if (!b) return;
  state.venue = b.dataset.venue; localStorage.setItem('venue', state.venue);
  $('#progress').hidden = true;
  load().then(() => pollStatus(true));
};
$('#views').onclick = (ev) => {
  const b = ev.target.closest('button'); if (!b) return;
  state.view = b.dataset.view; state.festivals.clear(); $$('#festivals input').forEach((i) => { i.checked = false; }); clearSearch();
};
$('#q').oninput = (ev) => { state.q = ev.target.value; render(); };
// recherche d'un joueur : ouvre la recherche de The Hendon Mob (rien n'est enregistré chez nous)
$('#hmForm').onsubmit = (ev) => {
  ev.preventDefault();
  const name = $('#hm').value.trim();
  if (name) window.open(`https://www.thehendonmob.com/search/?q=${encodeURIComponent(name)}`, '_blank', 'noopener');
};
$('#q').onkeydown = (ev) => { if (ev.key === 'Escape') clearSearch(); };
function clearSearch() { state.q = ''; $('#q').value = ''; render(); }
$('#festivals').onchange = (ev) => {
  const i = ev.target; if (!i.matches('input')) return;
  i.checked ? state.festivals.add(i.value) : state.festivals.delete(i.value);
  render();
};
$('#main').onclick = (ev) => {
  const nav = ev.target.closest('[data-nav]');
  if (nav) {
    const v = nav.dataset.nav; const c = new Date(state.cursor);
    if (v === '0') state.cursor = new Date();
    else if (v === 'm') state.cursor = new Date(c.getFullYear(), c.getMonth() + 1, 1);
    else if (v === '-m') state.cursor = new Date(c.getFullYear(), c.getMonth() - 1, 1);
    else { c.setDate(c.getDate() + Number(v)); state.cursor = c; }
    return render();
  }
  if (ev.target.closest('[data-clear-search]')) return clearSearch();
  if (ev.target.closest('[data-clear-festival]')) return clearFestival();
  if (ev.target.closest('[data-show-past]')) { state.showPast = !state.showPast; return render(); }
  if (ev.target.closest('a')) return;
  const card = ev.target.closest('[data-id]');
  if (card) openEvent(card.dataset.id);
};
$('#scrim').onclick = closeDrawer;

$('#stats').onclick = (ev) => { const b = ev.target.closest('[data-open]'); if (b) openEvent(b.dataset.open); };

// mobile : glisser à gauche / à droite pour changer de semaine ou de mois
let touch = null;
$('#main').addEventListener('touchstart', (ev) => { const t = ev.touches[0]; touch = { x: t.clientX, y: t.clientY }; }, { passive: true });
$('#main').addEventListener('touchend', (ev) => {
  if (!touch) return;
  const t = ev.changedTouches[0]; const dx = t.clientX - touch.x; const dy = t.clientY - touch.y; touch = null;
  if (Math.abs(dx) < 70 || Math.abs(dy) > 50) return;
  if (state.q.trim() || state.festivals.size || state.view === 'list') return;
  const c = new Date(state.cursor);
  if (state.view === 'week') c.setDate(c.getDate() + (dx < 0 ? 7 : -7));
  else c.setMonth(c.getMonth() + (dx < 0 ? 1 : -1), 1);
  state.cursor = c; render();
}, { passive: true });

// hauteur de la barre collante (pour placer les titres de jour juste en dessous)
new ResizeObserver(() => document.documentElement.style.setProperty('--stick', `${$('#sticky').offsetHeight}px`)).observe($('#sticky'));

// site installable (icône sur l'écran d'accueil, fonctionne hors connexion)
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeDrawer(); });

load().then(() => pollStatus(true));
