/**
 * Récap du vendredi (17 h) et infos « notables » (au plus 2 de plus par semaine, 3 notifications au maximum) sur tes statistiques :
 * on compare chaque chiffre à tes habitudes (28 derniers jours / 8 dernières semaines) et on ne dit quelque chose que si l'écart vaut la peine.
 */
import { db, now, getSetting, setSetting } from './db.js';
import { notifyAdmins } from './push.js';
import { brussels } from './absences.js';

const DAY = 86400_000, WD = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const dow = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
const mondayOf = (d) => addDays(d, -((dow(d) + 6) % 7));
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
const dur = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}` : `${Math.round(min)} min`);
const plural = (n, s, p = `${s}s`) => `${n} ${n > 1 ? p : s}`;

// ---------- chiffres d'un jour (heure de Bruxelles) ----------
function bounds(d) { // [début, fin[ du jour « d » à Bruxelles (gère l'heure d'été)
  const c = [Date.parse(`${d}T00:00:00+01:00`), Date.parse(`${d}T00:00:00+02:00`)].find((x) => brussels(x).date === d && brussels(x - 1).date !== d) ?? Date.parse(`${d}T00:00:00+01:00`);
  return [c, c + DAY];
}
const n1 = (sql, ...a) => { try { return Number(db.prepare(sql).get(...a)?.v) || 0; } catch { return 0; } };
export function dayMetrics(d) {
  const [a, b] = bounds(d);
  return {
    time: n1('SELECT SUM(seconds) v FROM visits WHERE started_at>=? AND started_at<?', a, b) / 60, // minutes passées sur DeepWell
    pages: n1('SELECT COUNT(*) v FROM pages WHERE created_at>=? AND created_at<?', a, b),
    edits: n1('SELECT COUNT(*) v FROM blocks WHERE updated_at>=? AND updated_at<?', a, b),
    abs: n1('SELECT COUNT(*) v FROM absence_days WHERE day=?', d), absMine: n1('SELECT SUM(mine) v FROM absence_days WHERE day=?', d),
    mono: getSetting(`fun_mono_${d}`, null) == null ? null : Number(getSetting(`fun_mono_${d}`)),
  };
}
const series = (key, end, n) => Array.from({ length: n }, (_, i) => dayMetrics(addDays(end, -n + i))[key]); // les n jours AVANT « end »

// ---------- infos notables (fonction pure) ----------
/** `today` : chiffres du jour ; `base` : listes des 28 jours précédents ; `streak` : jours de suite d'activité ; `redsWeek` : matins rouges cette semaine. Renvoie la meilleure info ou null. */
export function pickNotable({ today, base, streak = 0, redsWeek = 0, prevReds = 0 }) {
  const c = [];
  const active = base.time.filter((x) => x > 0);
  if (active.length >= 7 && today.time >= 45) { const m = mean(active), s = sd(active); if (today.time >= 1.8 * m && today.time > m + 2 * s) c.push({ score: today.time / m, title: '⏱️ Grosse journée sur DeepWell', body: `${dur(today.time)} aujourd’hui, alors que tu fais d’habitude environ ${dur(m)} les jours où tu y vas.` }); }
  const pm = mean(base.pages);
  if (base.pages.length >= 7 && today.pages >= 3 && today.pages >= 2.5 * Math.max(pm, 0.4)) c.push({ score: today.pages / Math.max(pm, 0.4), title: '📄 Journée de création', body: `${plural(today.pages, 'page créée', 'pages créées')} aujourd’hui (d’habitude ${pm < 1 ? 'moins d’une' : `≈ ${pm.toFixed(1).replace('.', ',')}`} par jour).` });
  if (streak >= 7 && streak % 7 === 0) c.push({ score: 1.5, title: '🔥 Série en cours', body: `${streak} jours de suite sur DeepWell.` });
  const am = base.abs.filter((x) => x > 0);
  if (am.length >= 5 && today.abs >= 5 && today.abs >= 2 * mean(am)) c.push({ score: today.abs / mean(am), title: '🧑‍🏫 Journée chargée côté profs', body: `${today.abs} professeurs absents aujourd’hui, d’habitude ≈ ${Math.round(mean(am))}.` });
  if (redsWeek >= 3 && prevReds < 3) c.push({ score: 1.4, title: '🧊 Semaine difficile en monoroue', body: `${redsWeek}ᵉ matin rouge cette semaine : le bus sera sans doute plus sage.` });
  c.sort((x, y) => y.score - x.score); return c[0] || null;
}

// ---------- récap du vendredi (fonction pure) ----------
export function buildRecap({ week, prevWeeks, mono, absSchool, absMine, dayNames, bestDay }) {
  const lines = [];
  if (week.time > 0) {
    const m = mean(prevWeeks.map((w) => w.time).filter((x) => x > 0)), diff = m > 0 ? Math.round((week.time / m - 1) * 100) : null;
    lines.push(`⏱️ DeepWell : ${dur(week.time)}${diff != null && Math.abs(diff) >= 15 ? ` (${diff > 0 ? '+' : ''}${diff} % par rapport à d’habitude)` : ''}${bestDay ? `, jour le plus actif : ${bestDay}` : ''}`);
  }
  if (week.pages > 0) lines.push(`📄 ${plural(week.pages, 'page créée', 'pages créées')}${week.edits > 0 ? `, ${plural(week.edits, 'bloc modifié', 'blocs modifiés')}` : ''}`);
  const levels = mono.filter((x) => x != null);
  if (levels.length) { const g = levels.filter((x) => x === 0).length, y = levels.filter((x) => x === 1).length, o = levels.filter((x) => x === 2).length, r = levels.filter((x) => x === 3).length; lines.push(`🛴 Matins de monoroue : ${[g && `${g} 🟢`, y && `${y} 🟡`, o && `${o} 🟠`, r && `${r} 🔴`].filter(Boolean).join(', ')}`); }
  if (absSchool > 0) lines.push(`🧑‍🏫 ${plural(absSchool, 'absence de prof', 'absences de profs')} dans l’école${absMine ? `, dont ${absMine} pour ta classe` : ', aucune pour ta classe'}`);
  return lines.length ? { title: '📊 Ta semaine', body: lines.join('\n') } : null;
}

// ---------- balayage ----------
const getState = () => { try { return JSON.parse(getSetting('fun_state', '{}')) || {}; } catch { return {}; } };
export async function funSweep({ at = now(), force = null } = {}) {
  const b = brussels(at), state = getState(), monday = mondayOf(b.date), out = {};
  if (state.week !== monday) { state.week = monday; state.extras = 0; }
  const friday = dow(b.date) === 5;
  if (friday && b.hm >= '17:00' && b.hm < '19:00' && state.recap !== b.date || force === 'recap') {
    const days = Array.from({ length: 5 }, (_, i) => addDays(monday, i)), ms = days.map(dayMetrics);
    const sumOf = (a) => ({ time: a.reduce((t, m) => t + m.time, 0), pages: a.reduce((t, m) => t + m.pages, 0), edits: a.reduce((t, m) => t + m.edits, 0) });
    const prevWeeks = Array.from({ length: 8 }, (_, w) => sumOf(Array.from({ length: 5 }, (_, i) => dayMetrics(addDays(monday, -7 * (w + 1) + i)))));
    const best = ms.reduce((m, x, i) => (x.time > (m?.t || 0) ? { t: x.time, i } : m), null);
    const recap = buildRecap({ week: sumOf(ms), prevWeeks, mono: ms.map((m) => m.mono), absSchool: ms.reduce((t, m) => t + m.abs, 0), absMine: ms.reduce((t, m) => t + m.absMine, 0), bestDay: best && best.t >= 20 ? WD[dow(days[best.i])] : null });
    if (force !== 'recap') state.recap = b.date;
    if (recap) { out.recap = recap; await notifyAdmins({ ...recap, tag: 'fun-recap', url: '/#/settings/stats' }, { ttl: 6 * 3600, urgency: 'low' }); }
  } else if (!friday && b.hm >= '19:00' && b.hm < '21:00' && state.notable !== b.date && state.extras < 2 || force === 'notable') {
    if (force !== 'notable') state.notable = b.date;
    const today = dayMetrics(b.date), prev = (key) => series(key, b.date, 28); let streak = 0;
    for (let i = 0; i < 60; i++) { if (dayMetrics(addDays(b.date, -i)).time > 0) streak++; else break; }
    const wk = Array.from({ length: 5 }, (_, i) => dayMetrics(addDays(monday, i)).mono).filter((x) => x === 3).length;
    const todayRed = today.mono === 3 ? 1 : 0;
    const pick = pickNotable({ today, base: { time: prev('time'), pages: prev('pages'), abs: prev('abs') }, streak, redsWeek: wk, prevReds: wk - todayRed });
    if (pick) { out.notable = pick; if (force !== 'notable') state.extras = (state.extras || 0) + 1; await notifyAdmins({ title: pick.title, body: pick.body, tag: 'fun-notable', url: '/#/settings/stats' }, { ttl: 6 * 3600, urgency: 'low' }); }
  }
  setSetting('fun_state', JSON.stringify(state)); return out;
}
export function startFunStats() { return setInterval(() => funSweep().catch((e) => console.error('[infos-fun]', e.message)), 10 * 60_000).unref(); }
