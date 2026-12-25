/**
 * Panneau P.CM.S. (Plateforme d'estimation de Condition Météorologique Situationnelle) : conditions de route d'un trajet (voir server/pcms.js).
 * Chargé à la demande, seulement pour les pages transformées par la commande « /p.cm.s ».
 */
import { h, toast, modal } from './util.js';
import { api } from './api.js';

const TINTS = ['#2e7d32', '#b8860b', '#d9730d', '#c62828'];
const dayLabel = (d) => `${d.name} ${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const LVL_WORD = ['favorable', 'prudence', 'risqué', 'déconseillé'];
const short = (d) => d.name.slice(0, 3);
const dm = (d) => `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`;
const tempTxt = (t) => (t[0] === t[1] ? `${t[0]} °C` : `${t[0]} à ${t[1]} °C`);

/** Un trajet : couleur, horaire, chiffres clés en pastilles, puis les raisons du niveau. */
function tripRow(t, { onUnpin, onPin } = {}) {
  if (t.error) return h('div', { class: 'mono-trip', style: '--tint:var(--border)' }, h('div', { class: 'mono-trip-h' }, h('b', {}, `${t.A?.name || '?'} → ${t.B?.name || '?'}`), h('span', { class: 'muted' }, `${t.date} ${t.from || ''}`)), h('div', { class: 'mono-ok' }, t.error), onUnpin ? h('button', { class: 'btn small', onclick: onUnpin }, 'Retirer') : null);
  const kind = t.kind === 'perso' ? `${t.A.name} → ${t.B.name}` : t.kind === 'aller' ? 'Aller' : t.kind === 'retour' ? 'Retour' : t.kind === 'periode' ? t.period : 'Journée';
  const chips = [`🌡️ ${tempTxt(t.temp)}`, t.rain > 0 ? `🌧️ ${t.rain} mm/h` : '☀️ sec', `💨 ${t.gust} km/h`, t.ice && !t.reasons.some((r) => r.k === 'ice') ? '❄️ sol froid' : null, t.km != null ? `📏 ${t.km} km · ${t.estimated ? '≈ ' : ''}${t.dur} min` : null].filter(Boolean);
  const diff = t.places?.length > 1 && new Set(t.places.map((x) => x.level)).size > 1; // seulement si un lieu est pire que l’autre
  const per = diff ? h('div', { class: 'mono-places-line' }, 'Par lieu : ', t.places.map((x) => `${x.name} ${COLOR(x.level)}`).join('  ·  ')) : null;
  return h('div', { class: 'mono-trip', style: `--tint:${TINTS[t.level]}` },
    h('div', { class: 'mono-trip-h' }, h('span', { class: 'mono-dot' }, t.color), h('b', {}, kind), h('span', { class: 'muted' }, t.kind === 'perso' ? `${cap(t.name)} ${dm(t)} · ${t.from} – ${t.to}` : `${t.from} – ${t.to}`), h('span', { class: 'mono-label' }, t.label)),
    h('div', { class: 'mono-chips' }, ...chips.map((c) => h('span', { class: 'mono-chip-m' }, c))), per,
    onPin ? h('div', { class: 'mono-actions' }, h('button', { class: 'btn small primary', onclick: onPin }, '📌 Épingler ce trajet'), h('span', { class: 'muted small' }, 'cette date précise seulement ; supprimé tout seul une fois passé')) : null,
    onUnpin ? h('div', { class: 'mono-actions' }, h('button', { class: 'btn small', onclick: onUnpin }, '✕ Retirer'), h('span', { class: 'muted small' }, 'supprimé automatiquement après le trajet')) : null,
    t.reasons.length ? h('ul', { class: 'mono-why' }, ...t.reasons.map((r) => h('li', { class: r.level >= 2 ? 'hot' : '' }, h('span', { class: 'mono-why-dot', 'aria-hidden': 'true' }, COLOR(r.level)), h('span', {}, r.text)))) : h('div', { class: 'mono-ok' }, '✅ Rien à signaler.'));
}

/** Détail d'un jour : en-tête puis aller et retour côte à côte. */
function dayCard(d) {
  if (d.free && d.facts) return freeDayCard(d);
  if (d.noClass) return h('div', { class: 'mono-day' }, h('div', { class: 'mono-day-h' }, h('b', {}, cap(`${d.name} ${dm(d)}`)), h('span', { class: 'muted' }, 'pas de cours')));
  const sub = d.free ? 'journée dans son ensemble (6 h – 22 h)' : `cours ${d.start} – ${d.end}${d.assumed ? ' (horaire supposé)' : ''}`;
  return h('div', { class: 'mono-day' }, h('div', { class: 'mono-day-h' }, h('span', { class: 'mono-dot big' }, COLOR(d.level)), h('b', {}, cap(d.today ? `aujourd’hui, ${d.name} ${dm(d)}` : `${d.name} ${dm(d)}`)), h('span', { class: 'muted small' }, sub)),
    h('div', { class: 'mono-trips' }, ...d.trips.map(tripRow)));
}
const COLOR = (n) => ['🟢', '🟡', '🟠', '🔴'][n];
// ---------- jour sans cours : soleil, heure par heure, pluie datée, périodes évaluées séparément ----------
const hh = (hm) => (hm ? `${+hm.slice(0, 2)} h${hm.slice(3) === '00' ? '' : ` ${hm.slice(3)}`}` : '');
const range = (a, b) => `${hh(a)}–${hh(b)}`;
const dur = (min) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
const mm = (x) => String(x).replace('.', ',');

/** Bande heure par heure (6 h – 22 h) : couleur = niveau, barre bleue = pluie, 🌅 / 🌇 = lever et coucher du soleil. */
function hourStrip(d) {
  const f = d.facts, hm = (x) => x && x.slice(0, 2);
  const cells = d.hourly.map((x) => {
    const tip = `${hh(x.hm)} · ${x.temp ?? '?'} °C${x.feel != null && Math.abs(x.feel - x.temp) >= 2 ? ` (ressenti ${x.feel} °C)` : ''} · ${x.rain > 0 ? `pluie ${mm(x.rain)} mm/h` : 'sec'} · rafales ${x.gust} km/h${x.top ? ` · ${x.top}` : ''}`;
    const sun = hm(f.sunrise) === x.hm.slice(0, 2) ? '🌅' : hm(f.sunset) === x.hm.slice(0, 2) ? '🌇' : '';
    return h('div', { class: `mh ${x.day ? '' : 'night'}`, style: `--tint:${TINTS[x.level]}`, title: tip, tabindex: 0, 'aria-label': tip },
      h('span', { class: 'mh-sun' }, sun),
      h('span', { class: 'mh-t' }, x.temp == null ? '' : `${x.temp}°`),
      h('span', { class: 'mh-rain' }, h('i', { style: `height:${Math.min(100, Math.round(x.rain * 45))}%` })),
      h('span', { class: 'mh-bar' }),
      h('span', { class: 'mh-h' }, +x.hm.slice(0, 2) % 2 === 0 ? String(+x.hm.slice(0, 2)) : ''));
  });
  return h('div', { class: 'mono-hours', role: 'img', 'aria-label': 'Conditions heure par heure' }, ...cells);
}

function freeDayCard(d) {
  const f = d.facts, chips = [];
  const ap = f.sunApprox ? ' (≈)' : '';
  const sunTxt = f.sunrise && f.sunset ? [`🌅 Lever ${hh(f.sunrise)}${ap}`, `🌇 Coucher ${hh(f.sunset)}${ap}`, f.daylightMin ? `☀️ ${dur(f.daylightMin)} de jour` : null].filter(Boolean) : null;
  if (f.tmin && f.tmax) chips.push(`🌡️ ${f.tmin.v} °C (${hh(f.tmin.at)}) → ${f.tmax.v} °C (${hh(f.tmax.at)})`);
  if (f.feel && (f.feel[0] < f.tmin?.v - 1 || f.feel[1] < f.tmax?.v - 1)) chips.push(`🥶 Ressenti ${f.feel[0]} à ${f.feel[1]} °C`);
  if (f.sky) chips.push(`${f.sky === 'dégagé' ? '☀️' : f.sky === 'éclaircies' ? '🌤️' : f.sky === 'nuageux' ? '☁️' : '🌥️'} Ciel ${f.sky}`);
  if (f.gust && f.gust.v >= 30) chips.push(`💨 Rafales jusqu’à ${f.gust.v} km/h (${hh(f.gust.at)})`);
  if (f.uv) chips.push(`😎 UV ${mm(f.uv.v)} à ${hh(f.uv.at)} : ${f.uv.v >= 6 ? 'crème solaire' : 'à surveiller'}`);
  for (const x of f.fog) chips.push(`🌫️ ${x.dense ? 'Brouillard épais' : 'Brouillard'} ${range(x.from, x.to)}`);
  for (const x of f.frost) chips.push(`❄️ Gel ${range(x.from, x.to)}`);
  for (const x of f.windy) chips.push(`🌬️ Vent fort ${range(x.from, x.to)} (rafales ${x.max} km/h)`);
  const rain = f.precip.length
    ? h('div', { class: 'mono-rain' }, h('b', {}, f.precip.some((p) => p.kind === 'neige') ? '🌨️ Neige / pluie' : f.precip.some((p) => p.kind === 'orage') ? '⛈️ Orage' : '🌧️ Pluie'), ...f.precip.map((p) => h('span', { class: `mono-chip-m ${p.strong ? 'hot' : ''}` }, `${p.kind === 'orage' ? '⛈️ ' : p.kind === 'neige' ? '🌨️ ' : ''}${range(p.from, p.to)} · ${p.strong ? 'forte' : p.peak >= 0.5 ? 'modérée' : 'faible'} (${mm(p.total)} mm${p.peak > 0 ? `, jusqu’à ${mm(p.peak)} mm/h` : ''})`)),
      h('span', { class: 'muted small' }, `${mm(f.rainTotal)} mm au total de 6 h à 22 h`))
    : h('div', { class: 'mono-rain' }, h('b', {}, '☀️ Pas de précipitations prévues de 6 h à 22 h'));
  return h('div', { class: 'mono-day' },
    h('div', { class: 'mono-day-h' }, h('span', { class: 'mono-dot big' }, COLOR(d.level)), h('b', {}, cap(d.today ? `aujourd’hui, ${d.name} ${dm(d)}` : `${d.name} ${dm(d)}`)), h('span', { class: 'muted' }, 'pas de cours · journée en 4 périodes évaluées séparément')),
    sunTxt ? h('div', { class: 'mono-sun' }, ...sunTxt.map((x) => h('span', {}, x))) : null,
    hourStrip(d),
    h('div', { class: 'muted small mono-hours-l' }, 'Chaque case = une heure (couleur = niveau, barre bleue = pluie, grisé = nuit). Survole ou touche une case pour le détail.'),
    rain,
    chips.length ? h('div', { class: 'mono-chips' }, ...chips.map((c) => h('span', { class: 'mono-chip-m' }, c))) : null,
    f.best ? h('div', { class: 'mono-best' }, `${f.best.color} Meilleur créneau : ${range(f.best.from, f.best.to)}`) : null,
    h('div', { class: 'mono-trips mono-periods' }, ...d.trips.map((t) => tripRow(t))));
}


/** Choix d'un lieu dans la liste de la page + recherche par nom ; un lieu trouvé peut être ajouté à la liste (`onAdd`). */
function placePicker(places, current, onPick, onAdd) {
  const list = places.some((x) => x.name === current.name) ? places.slice() : [current, ...places];
  const sel = h('select', {}, ...list.map((x) => h('option', { value: x.name, selected: x.name === current.name }, x.name)));
  sel.onchange = () => onPick(list.find((x) => x.name === sel.value));
  const q = h('input', { type: 'search', placeholder: 'Chercher un lieu…', style: 'width:150px' }), out = h('div', { class: 'small' });
  const search = async () => {
    if (q.value.trim().length < 2) return;
    try {
      const r = await api.get(`/api/pcms/geocode?q=${encodeURIComponent(q.value.trim())}`);
      out.replaceChildren(...(r.results.length ? r.results.map((x) => h('span', { style: 'display:inline-flex;gap:2px;margin:2px' },
        h('button', { class: 'btn small', onclick: () => { out.replaceChildren(); q.value = ''; onPick(x); } }, `${x.name}${x.detail ? ` (${x.detail})` : ''}`),
        onAdd ? h('button', { class: 'btn small', title: 'Ajouter à la liste', onclick: () => onAdd(x) }, '＋') : null)) : [h('span', { class: 'muted' }, 'Aucun lieu trouvé')]));
    } catch (e) { out.replaceChildren(h('span', { class: 'muted' }, e.message || 'Recherche indisponible')); }
  };
  q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } };
  return h('div', { class: 'row', style: 'gap:6px;align-items:center;flex-wrap:wrap' }, sel, q, h('button', { class: 'btn small', onclick: search }, 'Chercher'), out);
}

/** Édition de la liste des lieux proposés : renommer, supprimer, ajouter (recherche par nom), rétablir la liste d'origine. */
function placesEditor(places, onChange) {
  const box = h('div', { class: 'mono-places' }); let q = null;
  const draw = () => {
    const search = h('input', { type: 'search', placeholder: 'Ajouter un lieu (nom de ville)…', style: 'width:200px' }), out = h('div', { class: 'small' });
    const go = async () => {
      if (search.value.trim().length < 2) return;
      try { const r = await api.get(`/api/pcms/geocode?q=${encodeURIComponent(search.value.trim())}`);
        out.replaceChildren(...(r.results.length ? r.results.map((x) => h('button', { class: 'btn small', style: 'margin:2px', onclick: () => { if (!places.some((y) => y.name.toLowerCase() === x.name.toLowerCase())) places.push({ name: x.name, lat: x.lat, lon: x.lon }); onChange(); draw(); } }, `＋ ${x.name}${x.detail ? ` (${x.detail})` : ''}`)) : [h('span', { class: 'muted' }, 'Aucun lieu trouvé')]));
      } catch (e) { out.replaceChildren(h('span', { class: 'muted' }, e.message || 'Recherche indisponible')); }
    };
    search.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
    box.replaceChildren(...places.map((pl, i) => h('div', { class: 'row', style: 'gap:6px;align-items:center;margin:2px 0' },
      h('input', { value: pl.name, 'aria-label': 'Nom du lieu', style: 'width:180px', onchange: (e) => { const v = e.target.value.trim().slice(0, 60); if (v) pl.name = v; else e.target.value = pl.name; onChange(); } }),
      h('span', { class: 'muted small' }, `${pl.lat.toFixed(3)}, ${pl.lon.toFixed(3)}`),
      h('button', { class: 'btn small', title: 'Retirer de la liste', 'aria-label': `Retirer ${pl.name}`, onclick: () => { places.splice(i, 1); onChange(); draw(); } }, '✕'))),
      h('div', { class: 'row', style: 'gap:6px;align-items:center;flex-wrap:wrap;margin-top:4px' }, search, h('button', { class: 'btn small', onclick: go }, 'Chercher'), out));
  };
  draw(); return box;
}

/** Trajet personnalisé : estime les conditions de A vers B à une date et une heure ; peut épingler CE trajet-là (une seule date). */
function routeDialog(page, s, done) {
  let A = s.origin, B = s.dest, result = null;
  const now = new Date(), pad = (n) => String(n).padStart(2, '0');
  const date = h('input', { type: 'date', value: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` }), time = h('input', { type: 'time', value: `${pad((now.getHours() + 1) % 24)}:00` });
  const dur = h('input', { type: 'number', min: 5, max: 600, placeholder: 'auto', style: 'width:80px' }), out = h('div', { class: 'mono-route-out' });
  const body = () => ({ from: A, to: B, date: date.value, time: time.value, dur: dur.value ? Number(dur.value) : null });
  const estimate = async () => {
    out.replaceChildren(h('div', { class: 'muted' }, 'Estimation…'));
    try {
      result = await api.post(`/api/pcms/${page.id}/route`, body());
      out.replaceChildren(tripRow(result, { onPin: async () => { try { await api.post(`/api/pcms/${page.id}/pins`, { ...body(), dur: result.dur }); toast('Trajet épinglé'); m.close(); done(); } catch (e) { toast(e.message || 'Échec'); } } }));
    } catch (e) { out.replaceChildren(h('div', { class: 'banner' }, e.message || 'Estimation impossible')); }
  };
  const m = modal('Trajet personnalisé', h('div', { class: 'btn-dlg' },
    h('div', {}, h('b', {}, 'De (A) '), placePicker(s.places, A, (pl) => { A = pl; })),
    h('div', {}, h('b', {}, 'Vers (B) '), placePicker(s.places, B, (pl) => { B = pl; })),
    h('div', { class: 'row', style: 'gap:10px;align-items:center;flex-wrap:wrap;margin-top:6px' }, h('label', {}, 'Date ', date), h('label', {}, 'Départ ', time), h('label', {}, 'Durée (min) ', dur)),
    h('p', { class: 'muted small' }, 'Durée vide : estimée d’après la distance (≈ 20 km/h). Prévisions jusqu’à 9 jours.'),
    h('div', { class: 'row', style: 'justify-content:flex-end;gap:8px;margin:6px 0' }, h('button', { class: 'btn primary', onclick: estimate }, 'Estimer')), out), { wide: true });
}

function settingsDialog(page, s, done) {
  let origin = s.origin, dest = s.dest; const places = s.places.map((x) => ({ ...x }));
  const notif = h('input', { type: 'checkbox', checked: s.notify_morning !== false });
  const trip = h('input', { type: 'number', min: 5, max: 120, value: s.trip_min, style: 'width:80px' }), days = h('input', { type: 'number', min: 1, max: 9, value: s.days, style: 'width:80px' });
  const WD = ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi'], wk = {}, wkRows = [];
  for (let d = 1; d <= 5; d++) { const a = h('input', { type: 'time', value: s.week[d][0] }), b = h('input', { type: 'time', value: s.week[d][1] }); wk[d] = [a, b]; wkRows.push(h('div', { class: 'row', style: 'gap:8px;align-items:center' }, h('span', { style: 'width:80px' }, WD[d]), 'début', a, 'fin', b)); }
  const source = h('select', {}, h('option', { value: 'week', selected: s.source !== 'journal' }, 'Horaire fixe de la semaine (recommandé)'), h('option', { value: 'journal', selected: s.source === 'journal' }, 'Journal de classe PDM (périodes)'));
  const per = {}; const rows = [];
  for (let p = 1; p <= 10; p++) { const a = h('input', { type: 'time', value: s.periods[p][0] }), b = h('input', { type: 'time', value: s.periods[p][1] }); per[p] = [a, b]; rows.push(h('div', { class: 'row', style: 'gap:8px;align-items:center' }, h('span', { style: 'width:70px' }, `Période ${p}`), a, '→', b)); }
  const m = modal('Réglages P.CM.S.', h('div', { class: 'btn-dlg' },
    h('div', {}, h('b', {}, 'Départ (domicile) '), placePicker(places, origin, (pl) => { origin = pl; })),
    h('div', {}, h('b', {}, 'Destination par défaut '), placePicker(places, dest, (pl) => { dest = pl; })),
    h('details', {}, h('summary', {}, `Lieux proposés dans le menu (${places.length})`), placesEditor(places, () => {})),
    h('label', {}, 'Source de l’horaire ', source),
    h('p', { class: 'muted small' }, 'Horaire fixe : début et fin des cours chaque jour de la semaine.'), ...wkRows,
    h('label', { class: 'row', style: 'gap:8px;align-items:center' }, notif, 'Notification à 7 h les jours de cours (météo de l’aller et du retour)'),
    h('div', { class: 'row', style: 'gap:8px' }, h('button', { class: 'btn', onclick: async () => { try { const r = await api.post(`/api/pcms/${page.id}/morning-test`, {}); toast(r.sent ? 'Notification envoyée sur ton téléphone' : 'Aucun appareil : active d’abord les notifications (cloche, Absences des professeurs)'); } catch (e) { toast(e.message, 'error'); } } }, 'Envoyer un essai maintenant')),
    h('label', {}, 'Durée du trajet (minutes) ', trip), h('label', {}, 'Nombre de jours de cours affichés ', days),
    h('details', {}, h('summary', {}, 'Heures des périodes (seulement pour la source « journal de classe »)'), ...rows),
    h('div', { class: 'row', style: 'justify-content:flex-end;gap:8px;margin-top:10px' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Annuler'),
      h('button', { class: 'btn primary', onclick: async () => {
        const periods = {}; for (const p in per) periods[p] = [per[p][0].value, per[p][1].value];
        try { await api.put(`/api/pcms/${page.id}/settings`, { origin, dest, places, source: source.value, week: Object.fromEntries(Object.entries(wk).map(([d, [a, b]]) => [d, [a.value, b.value]])), notify_morning: notif.checked, trip_min: Number(trip.value), days: Number(days.value), periods }); m.close(); toast('Réglages enregistrés'); done(); } catch (e) { toast(e.message || 'Échec'); }
      } }, 'Enregistrer'))));
}

const samePl = (a, b) => Math.abs(a.lat - b.lat) < 0.01 && Math.abs(a.lon - b.lon) < 0.01;

export async function mountPcms(host, page, { onIcon, onTitle } = {}) {
  let extra = 0, tmp = null, selDate = null; // tmp : destination choisie pour cette visite seulement ; selDate : jour affiché en détail
  const draw = async () => {
    host.replaceChildren(h('div', { class: 'mono muted' }, 'Chargement de la météo…'));
    let r; try { r = await api.get(`/api/pcms/${page.id}?extra=${extra}${tmp ? `&dname=${encodeURIComponent(tmp.name)}&dlat=${tmp.lat}&dlon=${tmp.lon}` : ''}`); } catch (e) { return host.replaceChildren(h('div', { class: 'mono banner' }, `Météo indisponible : ${e.message || 'réessaie dans un instant'}`, h('button', { class: 'btn small', onclick: draw }, 'Réessayer'))); }
    if (!r.enabled) return host.replaceChildren();
    if (r.isDefaultDest) onIcon?.(r.color);
    const dd = r.settings.dest, days = r.days;
    if (!days.some((d) => d.date === selDate)) selDate = (days.find((d) => d.trips?.length) || days[0])?.date;
    const addPlace = async (pl) => { try { await api.put(`/api/pcms/${page.id}/settings`, { places: [...r.settings.places, pl] }); toast(`${pl.name} ajouté au menu`); draw(); } catch (e) { toast(e.message || 'Échec'); } };
    const route = h('div', { class: 'mono-route' },
      h('div', { class: 'mono-route-l' }, h('span', { class: 'mono-tag', title: 'Plateforme d’estimation de Condition Météorologique Situationnelle' }, 'P.CM.S.'), h('b', { class: 'mono-title' }, `${r.settings.origin.name} → ${r.dest.name}`),
        h('span', { class: 'muted small' }, r.isDefaultDest ? 'destination par défaut' : `pour cette visite · par défaut : ${dd.name}`)),
      h('div', { class: 'mono-route-r' }, h('button', { class: 'btn small', onclick: draw, title: 'Actualiser la météo', 'aria-label': 'Actualiser' }, '↻'), h('button', { class: 'btn small', onclick: () => routeDialog(page, r.settings, draw) }, '＋ Trajet personnalisé'), h('button', { class: 'btn small', onclick: () => settingsDialog(page, r.settings, draw) }, '⚙ Réglages')));
    const dest = h('div', { class: 'mono-dest' }, h('span', { class: 'muted small' }, 'Destination'), h('span', { class: 'mono-pick' }, placePicker(r.settings.places, r.dest, (pl) => { tmp = samePl(pl, dd) ? null : pl; draw(); }, addPlace)),
      r.isDefaultDest ? null : h('span', { class: 'mono-dest-act' },
        h('button', { class: 'btn small', onclick: async () => { try { await api.put(`/api/pcms/${page.id}/settings`, { dest: tmp }); tmp = null; toast('Nouvelle destination par défaut'); onTitle?.(); draw(); } catch (e) { toast(e.message || 'Échec'); } } }, `Définir ${tmp.name} par défaut`),
        h('button', { class: 'btn small', onclick: () => { tmp = null; draw(); } }, `Revenir à ${dd.name}`)));
    const nx = r.next && days.find((d) => d.date === r.next.date), nt = nx?.trips?.find((t) => t.kind === r.next.kind);
    const head = h('div', { class: 'mono-head', style: r.next ? `--tint:${TINTS[r.next.level]}` : '' }, h('span', { class: 'mono-big' }, r.color),
      h('div', { class: 'mono-head-t' },
        h('b', { class: 'mono-head-h' }, r.next ? `${r.next.kind === 'aller' ? 'Prochain aller' : r.next.kind === 'retour' ? 'Prochain retour' : r.next.kind === 'periode' ? `Prochaine période (${r.next.period.toLowerCase()})` : 'Prochaine journée'} : ${LVL_WORD[r.next.level]}` : 'Pas de trajet à évaluer'),
        r.next && nx ? h('div', { class: 'small' }, `${cap(nx.today ? 'aujourd’hui' : `${nx.name} ${dm(nx)}`)} · ${r.next.from} – ${r.next.to}${nt?.reasons?.length ? ` · ${nt.reasons.slice(0, 2).map((x) => x.text.split(' (')[0]).join(', ')}` : ' · rien à signaler'}`) : null,
        h('div', { class: 'muted small' }, `Inmotion V10 · mis à jour à ${new Date(r.updated).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })}${r.schoolPeriod ? '' : ' · hors période de cours : aujourd’hui seulement'}`)));
    // bandeau des jours : un clic sur un jour affiche son détail (aller + retour) juste en dessous
    const strip = h('div', { class: 'mono-strip', role: 'tablist', 'aria-label': 'Jours' },
      ...days.map((d) => h('button', { class: `mono-chip ${d.date === selDate ? 'on' : ''} ${d.noClass ? 'off' : ''}`, role: 'tab', 'aria-selected': String(d.date === selDate), title: cap(`${d.name} ${dm(d)}`), onclick: () => { selDate = d.date; show(); } },
        h('span', { class: 'mono-chip-d' }, d.today ? 'Auj.' : short(d)), h('span', { class: 'mono-chip-n' }, dm(d)),
        d.noClass ? h('span', { class: 'mono-chip-x' }, 'pas de cours') : h('span', { class: 'mono-chip-dots' }, ...d.trips.map((t) => h('span', { title: t.kind }, t.color))))),
      !r.schoolPeriod && extra < 8 ? h('button', { class: 'mono-chip more', onclick: () => { extra = Math.min(8, extra + 3); draw(); } }, h('span', { class: 'mono-chip-d' }, '＋'), h('span', { class: 'mono-chip-n' }, 'jours')) : null);
    const detail = h('div', { class: 'mono-detail' });
    const show = () => { strip.querySelectorAll('.mono-chip:not(.more)').forEach((b, i) => { const on = days[i].date === selDate; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }); const d = days.find((x) => x.date === selDate); detail.replaceChildren(...(d ? [dayCard(d)] : [])); };
    show();
    const legend = h('div', { class: 'muted small mono-legend' }, '🟢 favorable · 🟡 prudence · 🟠 risqué · 🔴 déconseillé. Conseil indicatif d’après la météo prévue (V10 : pneu route 16″, IP55 = éclaboussures oui, flaques profondes non, limite −10 °C). En cas de doute, prends le bus.');
    const pinBox = r.pins?.length ? h('div', { class: 'mono-pins' }, h('div', { class: 'mono-pins-h' }, h('b', {}, '📌 Trajets épinglés'), h('span', { class: 'muted small' }, 'une date précise, supprimés automatiquement une fois passés')),
      h('div', { class: 'mono-trips' }, ...r.pins.map((t) => tripRow(t, { onUnpin: async () => { try { await api.del(`/api/pcms/${page.id}/pins/${t.pinId || t.id}`); draw(); } catch (e) { toast(e.message || 'Échec'); } } })))) : null;
    host.replaceChildren(h('div', { class: 'mono' }, route, dest, head, strip, detail, pinBox, legend));
  };
  await draw();
}
