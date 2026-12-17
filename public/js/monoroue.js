/**
 * Panneau « Monoroue » : conditions de route pour aller à l'école en Inmotion V10 (voir server/monoroue.js).
 * Chargé à la demande, seulement pour les pages transformées par la commande « /monoroue ».
 */
import { h, toast, modal } from './util.js';
import { api } from './api.js';

const TINTS = ['#2e7d32', '#b8860b', '#d9730d', '#c62828'];
const dayLabel = (d) => `${d.name} ${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function tripRow(t) {
  const kind = t.kind === 'aller' ? 'Aller' : t.kind === 'retour' ? 'Retour' : 'Sortie';
  const facts = [`${t.temp[0] === t.temp[1] ? t.temp[0] : `${t.temp[0]} à ${t.temp[1]}`} °C`, t.rain > 0 ? `pluie ${t.rain} mm/h` : 'sec', `rafales ${t.gust} km/h`, t.ice ? 'gel possible' : null, t.dark ? 'nuit' : null].filter(Boolean).join(' · ');
  return h('div', { class: 'mono-trip', style: `border-left:4px solid ${TINTS[t.level]}` },
    h('div', { class: 'mono-trip-h' }, h('span', { class: 'mono-dot' }, t.color), h('b', {}, kind), h('span', { class: 'muted' }, ` ${t.from}–${t.to}`), h('span', { class: 'mono-label', style: `color:${TINTS[t.level]}` }, t.label)),
    h('div', { class: 'muted small' }, facts),
    t.reasons.length ? h('ul', { class: 'mono-why' }, ...t.reasons.map((r) => h('li', { style: r.level >= 2 ? `color:${TINTS[r.level]}` : '' }, r.text))) : h('div', { class: 'small' }, 'Rien à signaler.'));
}

function dayCard(d) {
  if (d.noClass) return h('div', { class: 'mono-day' }, h('div', { class: 'mono-day-h' }, h('b', {}, cap(dayLabel(d))), h('span', { class: 'muted' }, ' pas de cours')));
  const sub = d.free ? 'sortie libre (9 h – 17 h)' : `cours ${d.start}–${d.end}${d.assumed ? ' (horaire supposé : pas de page de journal)' : ''}`;
  return h('div', { class: 'mono-day' }, h('div', { class: 'mono-day-h' }, h('span', { class: 'mono-dot big' }, COLOR(d.level)), h('b', {}, cap(d.today ? `aujourd’hui, ${dayLabel(d)}` : dayLabel(d))), h('span', { class: 'muted small' }, ` ${sub}`)),
    ...d.trips.map(tripRow));
}
const COLOR = (n) => ['🟢', '🟡', '🟠', '🔴'][n];

function settingsDialog(page, s, done) {
  const trip = h('input', { type: 'number', min: 5, max: 120, value: s.trip_min, style: 'width:80px' }), days = h('input', { type: 'number', min: 1, max: 9, value: s.days, style: 'width:80px' });
  const per = {}; const rows = [];
  for (let p = 1; p <= 10; p++) { const a = h('input', { type: 'time', value: s.periods[p][0] }), b = h('input', { type: 'time', value: s.periods[p][1] }); per[p] = [a, b]; rows.push(h('div', { class: 'row', style: 'gap:8px;align-items:center' }, h('span', { style: 'width:70px' }, `Période ${p}`), a, '→', b)); }
  const m = modal('Réglages Monoroue', h('div', { class: 'btn-dlg' },
    h('label', {}, 'Durée du trajet (minutes) ', trip), h('label', {}, 'Nombre de jours de cours affichés ', days),
    h('p', { class: 'muted small' }, 'Heures des périodes (le journal de classe donne la première et la dernière période de chaque jour) :'), ...rows,
    h('div', { class: 'row', style: 'justify-content:flex-end;gap:8px;margin-top:10px' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Annuler'),
      h('button', { class: 'btn primary', onclick: async () => {
        const periods = {}; for (const p in per) periods[p] = [per[p][0].value, per[p][1].value];
        try { await api.put(`/api/monoroue/${page.id}/settings`, { trip_min: Number(trip.value), days: Number(days.value), periods }); m.close(); toast('Réglages enregistrés'); done(); } catch (e) { toast(e.message || 'Échec'); }
      } }, 'Enregistrer'))));
}

export async function mountMonoroue(host, page, { onIcon } = {}) {
  let extra = 0;
  const draw = async () => {
    host.replaceChildren(h('div', { class: 'mono muted' }, 'Chargement de la météo…'));
    let r; try { r = await api.get(`/api/monoroue/${page.id}?extra=${extra}`); } catch (e) { return host.replaceChildren(h('div', { class: 'mono banner' }, `Météo indisponible : ${e.message || 'réessaie dans un instant'}`, h('button', { class: 'btn small', onclick: draw }, 'Réessayer'))); }
    if (!r.enabled) return host.replaceChildren();
    onIcon?.(r.color);
    const head = h('div', { class: 'mono-head' }, h('span', { class: 'mono-big' }, r.color), h('div', {},
      h('b', {}, r.next ? `${r.next.kind === 'aller' ? 'Prochain aller' : r.next.kind === 'retour' ? 'Prochain retour' : 'Prochaine sortie'} : ${['favorable', 'prudence', 'risqué', 'déconseillé'][r.next.level]}` : 'Pas de trajet à évaluer'),
      h('div', { class: 'muted small' }, `Inmotion V10 · ${r.place} · mis à jour à ${new Date(r.updated).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })}${r.schoolPeriod ? '' : ' · hors période de cours : aujourd’hui seulement'}`)),
      h('div', { style: 'margin-left:auto;display:flex;gap:6px' },
        !r.schoolPeriod && extra < 8 ? h('button', { class: 'btn small', onclick: () => { extra = Math.min(8, extra + 3); draw(); } }, 'Voir plus de jours') : null,
        h('button', { class: 'btn small', onclick: draw, title: 'Actualiser' }, '↻'), h('button', { class: 'btn small', onclick: () => settingsDialog(page, r.settings, draw) }, 'Réglages')));
    const legend = h('div', { class: 'muted small mono-legend' }, '🟢 favorable · 🟡 prudence · 🟠 risqué · 🔴 déconseillé. Conseil indicatif d’après la météo prévue (V10 : pneu route 16″, IP55 = éclaboussures oui, flaques profondes non, limite −10 °C). En cas de doute, prends le bus.');
    host.replaceChildren(h('div', { class: 'mono' }, head, ...r.days.map(dayCard), legend));
  };
  await draw();
}
