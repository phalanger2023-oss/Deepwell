// Saisie rapide pour le journal de classe (Alt+J), disponible sur toutes les pages de DeepWell :
// « ven EN idioms ex 4 ; MATH test » est envoyé à PDM, qui l'écrit au bon jour et à côté du bon cours.
// Un même cours saisi 2 fois le même jour passe à sa 2e heure ; Entrée sur un champ vide recopie le dernier texte sur la 2e heure.
import { api } from './api.js';
import { vi } from './icons.js';

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const short = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const ord = (n) => (n === 1 ? '1re' : `${n}e`) + ' heure';
let bar = null, input = null, feed = null, busy = false, last = [], table = null;

function chip(kind, icon, text) {
  const c = document.createElement('span'); c.className = `qk-chip ${kind}`; c.append(vi(icon, 14), ' ' + text); return c;
}
function render(oks, errs, note) {
  feed.replaceChildren();
  oks.forEach((t) => feed.appendChild(chip('ok', 'check', t)));
  errs.forEach((t) => feed.appendChild(chip('err', 'triangle-alert', t)));
  if (note) feed.appendChild(chip('info', 'info', note));
  const more = last.filter((x) => x.done < x.rows);
  if (more.length) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'qk-chip rep';
    b.append(vi('copy-plus', 14), ` Entrée : recopier sur la ${ord(more[0].done + 1)}`);
    b.addEventListener('click', send); feed.appendChild(b);
  }
}
const label = (p) => `${short(p.date)} · ${String(p.key).toUpperCase()} · ${p.cmd ? (p.on ? 'annulé' : 'rétabli') : ord(p.done)}`;

async function send() {
  if (busy) return;
  const line = input.value.trim();
  const mr = /^\/\s*rempli(?:r)?\b\s*(.*)$/i.exec(line);
  if (mr) return openTable(mr[1]);
  const pend = line ? null : last.filter((x) => x.done < x.rows);
  if (!line && !pend.length) { render([], [], last.length ? "Rien à recopier : cours d'une heure" : 'Rien à recopier'); return; }
  busy = true;
  try {
    const body = line ? { line, today: iso(new Date()) } : { repeat: pend.map((x) => ({ date: x.date, key: x.key, text: x.text })) };
    const d = await api.post('/api/pdm/quick', body);
    if (line) { last = (d.placed || []).filter((p) => !p.cmd).map((p) => ({ date: p.date, key: p.key, text: p.text, rows: p.rows, done: p.done })); if (!d.errors.length) input.value = ''; }
    else (d.placed || []).forEach((p) => { const m = last.find((x) => x.date === p.date && String(x.key) === String(p.key)); if (m) m.done = p.done; });
    render((d.placed || []).map(label), d.errors, !(d.placed || []).length && !d.errors.length ? 'Rien à recopier' : '');
  } catch (e) { render([], [String(e.message || 'Échec').replace(/^PDM : /, '')]); }
  busy = false;
}

// ---------- /rempli : tout un jour dans un tableau ----------
function td(cls, ...kids) { const c = document.createElement('td'); if (cls) c.className = cls; c.append(...kids); return c; }
async function openTable(rest) {
  busy = true;
  try {
    const d = await api.post('/api/pdm/days', { days_line: rest, today: iso(new Date()) });
    closeTable(); feed.replaceChildren(); input.value = '';
    if (!d.days.length) { render([], [], d.note); busy = false; return; }
    table = document.createElement('div'); table.className = 'qk-table';
    const first = [];
    for (const day of d.days) {
      const h = document.createElement('div'); h.className = 'qk-dh'; h.textContent = day.label; table.appendChild(h);
      if (!day.courses) { const e = document.createElement('div'); e.className = 'qk-empty'; e.append(vi('triangle-alert', 14), ' ' + day.error); table.appendChild(e); continue; }
      const t = document.createElement('table');
      for (const c of day.courses) c.periods.forEach((n, k) => {
        const inp = document.createElement('input'); inp.type = 'text'; inp.autocomplete = 'off'; inp.spellcheck = true; inp.lang = 'fr'; inp.dataset.date = day.date; inp.dataset.key = n; inp.placeholder = k ? 'idem ci-dessus' : '';
        const tr = document.createElement('tr');
        tr.append(td('qk-c', c.key), td('qk-h', c.rows > 1 ? ord(k + 1) : `période ${n}`), td('', inp));
        if (c.rows > 1 && k < c.rows - 1) {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'qk-ibtn qk-dn'; b.title = "Recopier sur l'heure suivante"; b.appendChild(vi('copy-plus', 16));
          b.addEventListener('click', () => { const nx = tr.nextElementSibling.querySelector('input'); nx.value = inp.value; nx.focus(); });
          tr.appendChild(td('', b));
        } else tr.appendChild(td(''));
        t.appendChild(tr); first.push(inp);
      });
      table.appendChild(t);
    }
    const foot = document.createElement('div'); foot.className = 'qk-tf';
    const tip = document.createElement('span'); tip.className = 'qk-tip'; tip.textContent = 'Entrée : ligne suivante · Ctrl+Entrée : tout écrire';
    const no = document.createElement('button'); no.type = 'button'; no.className = 'qk-cancel'; no.textContent = 'Fermer'; no.addEventListener('click', () => { closeTable(); input.focus(); });
    const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'qk-fill'; ok.append(vi('check', 16), ' Tout écrire'); ok.addEventListener('click', fillAll);
    foot.append(tip, no, ok); table.appendChild(foot);
    table.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { closeTable(); input.focus(); return; }
      if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) return fillAll();
      const all = [...table.querySelectorAll('input')], nx = all[all.indexOf(e.target) + 1];
      if (nx) nx.focus(); else fillAll();
    });
    bar.querySelector('.qk-row').after(table);
    if (d.note) feed.appendChild(chip('info', 'info', d.note));
    if (first[0]) first[0].focus();
  } catch (e) { render([], [String(e.message || 'Échec').replace(/^PDM : /, '')]); }
  busy = false;
}
function closeTable() { if (table) { table.remove(); table = null; } }
async function fillAll() {
  if (busy) return;
  const rows = [...table.querySelectorAll('input')].filter((i) => i.value.trim()).map((i) => ({ date: i.dataset.date, key: +i.dataset.key, text: i.value.trim(), row: 0 }));
  if (!rows.length) { render([], [], 'Rien à écrire : remplis au moins une ligne'); return; }
  busy = true; last = [];
  try {
    const d = await api.post('/api/pdm/quick', { rows, today: iso(new Date()) });
    if (!d.errors.length) closeTable();
    render(d.placed.length ? [`${d.placed.length} ligne${d.placed.length > 1 ? 's' : ''} écrite${d.placed.length > 1 ? 's' : ''}`] : [], d.errors);
  } catch (e) { render([], [String(e.message || 'Échec').replace(/^PDM : /, '')]); }
  busy = false;
}

function build() {
  bar = document.createElement('div'); bar.id = 'quickBar'; bar.hidden = true;
  bar.innerHTML = '<div class="qk-top"><span class="qk-title"></span><button type="button" class="qk-jbtn" title="Changer de journal"><span class="qk-bk"></span><b class="qk-jname">…</b></button><select class="qk-sel" hidden aria-label="Choisir le journal de classe"></select><span class="qk-grow"></span><button type="button" class="qk-ibtn qk-info" aria-label="Aide" title="Aide"></button><button type="button" class="qk-ibtn qk-x" aria-label="Fermer" title="Fermer (Échap)"></button></div>' +
    '<div class="qk-row"><input id="quickInput" type="text" autocomplete="off" spellcheck="true" lang="fr" placeholder="ven EN idioms ex 4 ; /étude MATH ; /rempli demain"><button type="button" class="qk-go" aria-label="Écrire" title="Écrire (Entrée)"></button></div>' +
    '<div class="qk-feed"></div><div class="qk-help" hidden>Jour : lun… ven, hier ou 12/12 (sans jour = aujourd’hui). Puis le cours (MATH, MTH, maths… ou le n° de période) et le texte. Plusieurs cours : sépare par « ; ». Le même cours une 2e fois le même jour va à sa 2e heure. Entrée sur un champ vide recopie le dernier texte sur la 2e heure (rien pour un cours d’une heure). Jours : hier, avant-hier, demain, après-demain, +3 / -2, « ven prochain », « mar passé », « lun s+2 ». /étude [jour] CODE barre (ou rétablit) un cours annulé. /rempli [jours] ouvre un tableau pour remplir toute la journée ; /rempli tout ven ouvre tous les jours encore vides jusqu’à vendredi (les jours déjà remplis, même à moitié, sont ignorés).</div>';
  document.body.appendChild(bar);
  bar.querySelector('.qk-title').append(vi('zap', 16), ' Saisie rapide');
  bar.querySelector('.qk-bk').appendChild(vi('book-open', 14));
  bar.querySelector('.qk-info').appendChild(vi('info', 16)); bar.querySelector('.qk-x').appendChild(vi('x', 16)); bar.querySelector('.qk-go').appendChild(vi('send', 16));
  input = bar.querySelector('#quickInput'); feed = bar.querySelector('.qk-feed');
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } else if (e.key === 'Escape') toggle(false); e.stopPropagation(); });
  bar.querySelector('.qk-go').addEventListener('click', send);
  bar.querySelector('.qk-x').addEventListener('click', () => toggle(false));
  bar.querySelector('.qk-info').addEventListener('click', () => { const h = bar.querySelector('.qk-help'); h.hidden = !h.hidden; });
  const sel = bar.querySelector('.qk-sel');
  bar.querySelector('.qk-jbtn').addEventListener('click', () => { sel.hidden = !sel.hidden; if (!sel.hidden) sel.focus(); });
  sel.addEventListener('change', async () => { await loadJournal(sel.value); sel.hidden = true; last = []; render([], [], 'Journal : ' + sel.value.replace(/\.pdf$/i, '')); input.focus(); });
}
async function loadJournal(set) {
  try {
    const j = await api.post('/api/pdm/journal', set ? { doc: set } : {});
    bar.querySelector('.qk-jname').textContent = j.doc ? j.doc.replace(/\.pdf$/i, '') : 'aucun : choisis-en un';
    const sel = bar.querySelector('.qk-sel'); sel.replaceChildren();
    for (const n of j.docs || []) { const o = document.createElement('option'); o.value = n; o.textContent = n.replace(/\.pdf$/i, ''); if (n === j.doc) o.selected = true; sel.appendChild(o); }
  } catch (e) { bar.querySelector('.qk-jname').textContent = 'indisponible'; render([], [String(e.message || '').replace(/^PDM : /, '')]); }
}
function toggle(on) {
  if (!bar) build();
  const open = on === undefined ? bar.hidden : on;
  bar.hidden = !open;
  if (open) { input.focus(); loadJournal(); } else closeTable();
}
document.addEventListener('keydown', (e) => {
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing && (e.key === 'j' || e.key === 'J' || e.code === 'KeyJ') && document.getElementById('app')) { e.preventDefault(); toggle(); }
});
