// Historique du serveur (courbes sur une période) et fiche d'incident — onglet Réglages › Serveur.
import { h, fmtDate } from './util.js';
import { api } from './api.js';

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids.filter(Boolean)); return e; };
const hm = (t) => new Date(t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const dur = (ms) => { const m = Math.max(1, Math.round(ms / 60_000)), d = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60); return d ? `${d} j ${hh} h` : hh ? `${hh} h ${m % 60} min` : `${m} min`; };

const CHARTS = [
  { k: 'cpu', t: 'Processeur de la machine', u: ' %', sub: '100 % = tous les cœurs occupés', min: 100, warn: 100 },
  { k: 'mem', t: 'Mémoire de la machine', u: ' %', min: 100, warn: 85 },
  { k: 'rss', t: 'Mémoire de DeepWell', u: ' Mo' },
  { k: 'lag', t: 'Réactivité de Node', u: ' ms', sub: 'plus bas = mieux', warn: 100 },
  { k: 'disk', t: 'Disque utilisé', u: ' %', min: 100, warn: 85 },
  { k: 'p95', t: 'Temps de réponse (95 % des requêtes)', u: ' ms', warn: 2000 },
  { k: 'e5xx', t: 'Requêtes en erreur (10 min)', u: '' },
  { k: 'failed', t: 'Tâches en échec (24 h)', u: '' },
];

function chart(c, pts, from, to, mark) {
  const W = 320, Hh = 96, L = 6, R = 6, T = 8, B = 16, vals = pts.map((p) => p[c.k]).filter((v) => v != null);
  const box = h('div', { class: 'sh-chart' });
  if (!vals.length) { box.append(h('div', { class: 'sh-t' }, c.t), h('div', { class: 'muted small' }, 'Pas de relevé sur cette période')); return box; }
  const max = Math.max(c.min || 0, ...vals) * 1.05 || 1, X = (t) => L + ((t - from) / Math.max(1, to - from)) * (W - L - R), Y = (v) => T + (1 - v / max) * (Hh - T - B);
  let d = '', open = false;
  for (const p of pts) { const v = p[c.k]; if (v == null) { open = false; continue; } d += `${open ? 'L' : 'M'}${X(p.at).toFixed(1)} ${Y(v).toFixed(1)} `; open = true; }
  const svg = sv('svg', { viewBox: `0 0 ${W} ${Hh}`, class: 'sh-svg', role: 'img', 'aria-label': c.t, preserveAspectRatio: 'none' });
  if (mark) { const a = Math.max(L, X(mark.from)), b = Math.min(W - R, X(mark.to ?? to)); if (b > a) svg.append(sv('rect', { x: a, y: T, width: Math.max(2, b - a), height: Hh - T - B, class: 'sh-mark' })); }
  if (c.warn && max > c.warn) svg.append(sv('line', { x1: L, x2: W - R, y1: Y(c.warn), y2: Y(c.warn), class: 'sh-warn' }));
  svg.append(sv('line', { x1: L, x2: W - R, y1: Hh - B, y2: Hh - B, class: 'sh-axis' }), sv('path', { d, class: 'sh-line', fill: 'none' }),
    sv('text', { x: L, y: Hh - 3, class: 'sh-x' }, hm(from)), sv('text', { x: W - R, y: Hh - 3, class: 'sh-x', 'text-anchor': 'end' }, hm(to)));
  const peak = Math.max(...vals), last = vals[vals.length - 1], r = (n) => Math.round(n * 10) / 10;
  box.append(h('div', { class: 'sh-t' }, c.t), svg, h('div', { class: 'muted small' }, `maximum ${r(peak)}${c.u} · dernier relevé ${r(last)}${c.u}${c.sub ? ` · ${c.sub}` : ''}`));
  return box;
}

/** Grille de courbes pour une période ; `mark` = { from, to } : zone colorée (incident). */
export async function charts(from, to, mark = null) {
  const r = await api.get(`/api/admin/status/history?from=${Math.round(from)}&to=${Math.round(to)}`);
  const wrap = h('div', {});
  if (r.since && r.since > from + 120_000) wrap.append(h('p', { class: 'muted small' }, `Les relevés commencent le ${hm(r.since)} : avant, il n’y a pas de données.`));
  wrap.append(h('div', { class: 'sh-grid' }, CHARTS.map((c) => chart(c, r.points, from, to, mark))));
  return wrap;
}

/** Section « Historique et incidents » : période au choix + liste des incidents récents. */
export async function historySection(box) {
  const out = h('div', {}), list = h('div', {});
  let hours = 6;
  const draw = async () => {
    const to = Date.now();
    const btn = (n, l) => h('button', { class: `btn small${n === hours ? ' primary' : ''}`, onclick: () => { hours = n; draw(); } }, l);
    out.replaceChildren(h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap;margin-bottom:8px' }, btn(1, '1 h'), btn(6, '6 h'), btn(24, '24 h'), btn(168, '7 jours')), h('p', { class: 'muted small' }, 'Chargement…'));
    try { const c = await charts(to - hours * 3600_000, to); out.lastChild.replaceWith(c); } catch (e) { out.lastChild.textContent = e.message; }
  };
  const drawList = async () => {
    const inc = await api.get('/api/admin/status/incidents').catch(() => []);
    list.replaceChildren(h('h4', {}, 'Incidents récents'), ...(inc.length ? inc.map((i) => h('a', { class: 'sh-inc', href: `#/settings/server/${i.id}` },
      h('span', { class: `sh-dot l${i.level}` }), h('span', { class: 'sh-it' }, i.title), h('span', { class: 'muted small' }, `${hm(i.started)} · ${i.ended ? `durée ${dur(i.ended - i.started)}` : 'en cours'}`))) : [h('p', { class: 'muted small' }, 'Aucun incident enregistré depuis la mise à jour.')]));
  };
  box.replaceChildren(out, list); await Promise.all([draw(), drawList()]);
}

/** Fiche d'un incident : cause probable, chiffres au moment de l'apparition, courbes de la période. */
export async function incidentCard(box, id) {
  box.replaceChildren(h('p', { class: 'muted' }, 'Chargement de la fiche…'));
  let i; try { i = await api.get(`/api/admin/status/incidents/${encodeURIComponent(id)}`); } catch { box.replaceChildren(h('p', {}, 'Cette fiche n’existe plus.'), h('a', { class: 'btn', href: '#/settings/server' }, 'Retour')); return; }
  const end = i.ended || Date.now(), s = i.snap || {};
  const facts = [['Processeur', s.cpu_pct != null ? `${s.cpu_pct} %` : null], ['Mémoire machine', s.mem_pct != null ? `${s.mem_pct} %` : null], ['Mémoire DeepWell', s.rss_mb != null ? `${s.rss_mb} Mo` : null],
    ['Disque libre', s.disk_free_pct != null ? `${s.disk_free_pct} %` : null], ['Retard de Node', s.lag_ms != null ? `${s.lag_ms} ms` : null], ['Requêtes en erreur (10 min)', s.req_5xx != null ? `${s.req_5xx}` : null], ['Tâches en échec (24 h)', s.failed_jobs != null ? `${s.failed_jobs}` : null]].filter(([, v]) => v != null);
  const body = h('div', {});
  box.replaceChildren(h('a', { class: 'btn small', href: '#/settings/server' }, '← Retour'),
    h('h3', { style: 'margin:10px 0 4px' }, i.title),
    h('p', { class: 'muted' }, `Depuis le ${hm(i.started)} · ${i.ended ? `rétabli le ${hm(i.ended)} (durée ${dur(i.ended - i.started)})` : `toujours en cours (${dur(Date.now() - i.started)})`}`),
    h('div', { class: 'sh-cause' }, h('b', {}, 'Cause probable'), h('p', {}, i.cause || i.body || 'Aucune précision enregistrée.')),
    facts.length ? h('div', { class: 'st-grid' }, facts.map(([l, v]) => h('div', { class: 'st-card' }, h('div', { class: 'st-l' }, l), h('div', { class: 'st-v' }, v)))) : null,
    h('h4', {}, 'Courbes de la période'), body);
  try { body.replaceChildren(await charts(i.started - 45 * 60_000, end + 20 * 60_000, { from: i.started, to: i.ended || null })); } catch (e) { body.textContent = e.message; }
}
