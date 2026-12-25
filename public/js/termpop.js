// Clic (ou toucher) sur une pastille de terminologie : fiche avec la définition, dont les liens (documents d'introduction…) sont cliquables.
import { classOf, classLabel, classStyle, parseDef } from './dwclasses.js';

let pop = null;
const close = () => { pop?.remove(); pop = null; };
/** Seules les adresses internes (/#/page/…) et http(s) sont suivies. */
const okHref = (u) => /^\/#\/[\w\-\/]+$/.test(u) || /^https?:\/\//i.test(u);

function entries(m) { // [{label, def}] pour le préfixe puis le terme
  const out = []; const pre = m.prefix ? classOf(m.prefix) : null, c = classOf(m.key);
  if (pre) out.push(pre); if (c) out.push(c); return out;
}

function open(el) {
  let m; try { m = JSON.parse(el.getAttribute('data-rt') || 'null')?.mention?.dw_class; } catch { m = null; }
  if (!m) return;
  const list = entries(m).filter((t) => t.def);
  if (!list.some((t) => parseDef(t.def).some((x) => x.href && okHref(x.href)))) return; // rien de cliquable : l'infobulle suffit
  close();
  const st = classStyle(m.key);
  pop = document.createElement('div'); pop.className = 'tm-pop'; pop.setAttribute('role', 'dialog');
  if (st) pop.style.setProperty('--tc', st.color);
  const head = document.createElement('div'); head.className = 'tm-pop-h'; head.textContent = classLabel(m); pop.append(head);
  for (const t of list) {
    const p = document.createElement('p'); p.className = 'tm-pop-d';
    if (list.length > 1) { const b = document.createElement('b'); b.textContent = t.label + ' : '; p.append(b); }
    for (const x of parseDef(t.def)) {
      if (x.href && okHref(x.href)) {
        const a = document.createElement('a'); a.textContent = x.title; a.href = x.href;
        if (/^https?:/i.test(x.href)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
        else a.addEventListener('click', (e) => { e.preventDefault(); close(); location.hash = x.href.slice(1); });
        p.append(a);
      } else p.append(document.createTextNode(x.text ?? x.title));
    }
    pop.append(p);
  }
  document.body.append(pop);
  const r = el.getBoundingClientRect(), w = pop.offsetWidth, hgt = pop.offsetHeight;
  let left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8), top = r.bottom + 6;
  if (top + hgt > innerHeight - 8) top = Math.max(8, r.top - hgt - 6);
  pop.style.left = left + 'px'; pop.style.top = top + 'px';
}

document.addEventListener('click', (e) => {
  const atom = e.target.closest?.('.atom-dw_class');
  if (atom && !atom.classList.contains('unknown')) { if (pop && pop._for === atom) return close(); open(atom); if (pop) pop._for = atom; return; }
  if (pop && !pop.contains(e.target)) close();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
window.addEventListener('hashchange', close);
