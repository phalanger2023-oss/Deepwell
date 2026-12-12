/**
 * Liens web façon Notion : un lien http(s) affiché comme une petite pastille « logo du site + titre de la page ».
 * Les infos viennent du serveur (/api/linkmeta, avec garde-fous) ; elles ne changent jamais la donnée enregistrée (le lien reste le lien).
 */
import { api } from './api.js';

const SEL = 'a.atom-weblink, a.atom-link_preview[href^="http"]';
const memo = new Map(); // url -> promesse { title, site, icon }
let running = 0; const waiting = [];
const next = () => { while (running < 3 && waiting.length) { running++; const job = waiting.shift(); job().finally(() => { running--; next(); }); } };
const fetchMeta = (url) => {
  if (!memo.has(url)) memo.set(url, new Promise((resolve) => {
    waiting.push(() => api.get(`/api/linkmeta?url=${encodeURIComponent(url)}`).then((m) => resolve(m || {}), () => resolve({})));
    next();
  }));
  return memo.get(url);
};

function fill(a, m) {
  const host = (() => { try { return new URL(a.href).hostname.replace(/^www\./, ''); } catch { return a.getAttribute('href') || ''; } })();
  const icon = m.icon ? Object.assign(document.createElement('img'), { className: 'wm-ico', src: m.icon, alt: '', width: 16, height: 16 }) : Object.assign(document.createElement('span'), { className: 'wm-ico wm-ph', textContent: (host[0] || '·').toUpperCase() });
  const label = document.createElement('span'); label.className = 'wm-txt'; label.textContent = m.title || m.site || host;
  a.replaceChildren(icon, label);
  a.classList.add('web-mention'); a.dataset.wm = '1'; a.title = a.href;
}

function enhance(root) {
  for (const a of (root.nodeType === 1 ? [...(root.matches?.(SEL) ? [root] : []), ...root.querySelectorAll(SEL)] : [])) {
    if (a.dataset.wm) continue;
    a.dataset.wm = '0'; a.classList.add('web-mention');
    const url = a.href; if (!/^https?:/i.test(url)) continue;
    const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } })();
    fill(a, { title: '' }); a.dataset.wm = '0'; // logo provisoire (initiale) + nom du site, en attendant le titre
    a.querySelector('.wm-txt').textContent = host;
    fetchMeta(url).then((m) => { if (a.isConnected) fill(a, m); });
  }
}

let started = false;
export function startWebMentions() {
  if (started) return; started = true;
  enhance(document.body);
  new MutationObserver((muts) => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) enhance(n); }).observe(document.body, { childList: true, subtree: true });
}
