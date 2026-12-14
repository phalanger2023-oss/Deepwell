// Saisie rapide pour le journal de classe (Alt+J), disponible sur toutes les pages de DeepWell :
// « ven EN idioms ex 4 ; MATH test » est envoyé à PDM, qui l'écrit au bon jour et à côté du bon cours.
import { api } from './api.js';

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let bar = null, input = null, msg = null, busy = false;

function show(t, err) { msg.textContent = t; msg.className = 'qk-msg' + (err ? ' err' : ''); }

async function send() {
  const line = input.value.trim(); if (!line || busy) return;
  busy = true; show('Envoi…');
  try {
    const d = await api.post('/api/pdm/quick', { line, today: iso(new Date()) });
    if (!d.errors.length) input.value = '';
    show((d.ok.length ? `✓ ${d.ok.join(' · ')} (dans ${String(d.doc).replace(/\.pdf$/i, '')})` : '') + (d.errors.length ? `${d.ok.length ? '  ' : ''}✗ ${d.errors.join(' ; ')}` : ''), !!d.errors.length);
  } catch (e) { show(String(e.message || 'Échec').replace(/^PDM : /, ''), true); }
  busy = false;
}

function build() {
  bar = document.createElement('div'); bar.id = 'quickBar'; bar.hidden = true;
  bar.innerHTML = '<div class="qk-row"><input id="quickInput" type="text" autocomplete="off" spellcheck="true" lang="fr" placeholder="ven EN idioms ex 4 ; MATH test géométrie"><button type="button" class="qk-go">Écrire</button><button type="button" class="qk-x" aria-label="Fermer">✕</button></div><div class="qk-jr"><span>Journal : <b class="qk-jname">…</b></span> <button type="button" class="qk-chg">Changer</button><select class="qk-sel" hidden aria-label="Choisir le journal de classe"></select></div><div class="qk-msg"></div><div class="qk-help">Journal de classe (dans PDM). Jour (lun… ven, hier, 12/12) puis CODE ou n° de période + texte ; plusieurs : sépare par « ; ». Sans jour = aujourd’hui.</div>';
  document.body.appendChild(bar);
  input = bar.querySelector('#quickInput'); msg = bar.querySelector('.qk-msg');
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } else if (e.key === 'Escape') toggle(false); e.stopPropagation(); });
  bar.querySelector('.qk-go').addEventListener('click', send);
  bar.querySelector('.qk-x').addEventListener('click', () => toggle(false));
  const sel = bar.querySelector('.qk-sel');
  bar.querySelector('.qk-chg').addEventListener('click', () => { sel.hidden = !sel.hidden; if (!sel.hidden) sel.focus(); });
  sel.addEventListener('change', async () => { await loadJournal(sel.value); sel.hidden = true; show('✓ Journal changé : ' + sel.value.replace(/\.pdf$/i, '')); input.focus(); });
}
async function loadJournal(set) {
  try {
    const j = await api.post('/api/pdm/journal', set ? { doc: set } : {});
    bar.querySelector('.qk-jname').textContent = j.doc ? j.doc.replace(/\.pdf$/i, '') : 'aucun (choisis-en un)';
    const sel = bar.querySelector('.qk-sel'); sel.replaceChildren();
    for (const n of j.docs || []) { const o = document.createElement('option'); o.value = n; o.textContent = n.replace(/\.pdf$/i, ''); if (n === j.doc) o.selected = true; sel.appendChild(o); }
  } catch (e) { bar.querySelector('.qk-jname').textContent = 'indisponible'; show(String(e.message || '').replace(/^PDM : /, ''), true); }
}
function toggle(on) {
  if (!bar) build();
  const open = on === undefined ? bar.hidden : on;
  bar.hidden = !open;
  if (open) { input.focus(); loadJournal(); }
}
document.addEventListener('keydown', (e) => {
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing && (e.key === 'j' || e.key === 'J' || e.code === 'KeyJ') && document.getElementById('app')) { e.preventDefault(); toggle(); }
});
