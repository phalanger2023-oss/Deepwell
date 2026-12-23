/** Icônes de l'application (installation, notifications) : l'icône du site choisie dans les réglages, dessinée en PNG par le navigateur de l'administrateur puis envoyée au serveur. */
import { api } from './api.js';

const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].slice(0, 6).map((x) => x.toString(16).padStart(2, '0')).join('');
const load = (href) => new Promise((ok, ko) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ko(new Error('image illisible')); i.src = href; });

function draw(img, size, { maskable, accent, plain }) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
  const k = maskable ? 0.62 : plain ? 0.74 : 1;                     // zone sûre pour « maskable » ; fond clair pour les emoji/images sans fond
  if (maskable) { x.fillStyle = accent; x.fillRect(0, 0, size, size); }
  else if (plain) { x.fillStyle = '#ffffff'; x.beginPath(); x.roundRect(0, 0, size, size, size * 0.22); x.fill(); }
  const d = size * k, o = (size - d) / 2; x.drawImage(img, o, o, d, d);
  return c.toDataURL('image/png');
}

/**
 * Met à jour les icônes de l'application si l'icône du site a changé. `toHref(icon)` donne l'adresse de l'image de l'icône (comme pour l'onglet du navigateur).
 * Sans icône choisie : on retire les icônes personnalisées (retour aux icônes de base).
 */
export async function syncAppIcons({ favicon, accent }, toHref) {
  try {
    const cur = (await api.get('/api/appicons')).sig, icon = String(favicon || '').trim();
    if (!icon) { if (cur) await api.del('/api/appicons'); return; }
    const want = await sha(`${icon}|${accent || ''}`);
    if (cur === want) return;
    const href = await toHref(icon); if (!href) return;
    const img = await load(href), col = /^#[0-9a-f]{6}$/i.test(accent || '') ? accent : '#2383e2', plain = !/^lucide:/i.test(icon); // une icône vectorielle porte déjà son fond coloré
    await api.put('/api/appicons', { sig: want, icons: { '192': draw(img, 192, { accent: col, plain }), '512': draw(img, 512, { accent: col, plain }), 'maskable-512': draw(img, 512, { maskable: true, accent: col }) } });
  } catch { /* image externe non autorisée, hors ligne… : les icônes de base restent */ }
}
