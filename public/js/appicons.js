/** Icônes de l'application (installation, notifications) : l'icône du site choisie dans les réglages, dessinée en PNG par le navigateur de l'administrateur puis envoyée au serveur. */
import { api } from './api.js';
import { parseIcon } from './icons.js';
import { ICON_COLORS } from './icons.js';

const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].slice(0, 6).map((x) => x.toString(16).padStart(2, '0')).join('');
const load = (href) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('image illisible')); i.src = href; });
const svgUrl = (inner) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 24 24">${inner}</svg>`)}`;

/**
 * Dessine l'icône dans un carré `size`. `glyph` = fonction (ctx, centre, taille) qui dessine le motif ; `bg` = couleur de fond ;
 * `maskable` : fond plein jusqu'aux bords (Android le découpe en rond/carré arrondi) et motif dans la zone sûre (≈ 60 %) ; sinon carré arrondi.
 */
function render(size, { bg, maskable, glyph }) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
  x.fillStyle = bg; if (maskable) x.fillRect(0, 0, size, size); else { x.beginPath(); x.roundRect(0, 0, size, size, size * 0.22); x.fill(); }
  const d = size * (maskable ? 0.56 : 0.66); glyph(x, size / 2, d);
  return c.toDataURL('image/png');
}

/** Selon le type d'icône du site : { bg, glyph(ctx, centre, taille) }. */
async function design(icon, accent) {
  const p = parseIcon(icon); if (!p) return null;
  if (p.kind === 'emoji') return { bg: '#ffffff', glyph: (x, c, d) => { x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `${d * 0.9}px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif`; x.fillText(p.text, c, c + d * 0.05); } };
  if (p.kind === 'vector') { // motif blanc sur fond de la couleur de l'icône
    const svg = await fetch(`/icons/${encodeURIComponent(p.name)}.svg`).then((r) => r.text()), inner = (svg.match(/<svg[^>]*>([\s\S]*?)<\/svg>/) || [])[1] || '';
    const img = await load(svgUrl(`<g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`));
    return { bg: ICON_COLORS[p.color] || (/^#[0-9a-f]{3,8}$/i.test(p.color || '') ? p.color : accent), glyph: (x, c, d) => x.drawImage(img, c - d / 2, c - d / 2, d, d) };
  }
  const img = await load(p.url); // image : posée sur fond blanc
  return { bg: '#ffffff', glyph: (x, c, d) => { const r = Math.min(d / (img.naturalWidth || d), d / (img.naturalHeight || d)); const w = (img.naturalWidth || d) * r, h = (img.naturalHeight || d) * r; x.drawImage(img, c - w / 2, c - h / 2, w, h); } };
}

/**
 * Met à jour les icônes de l'application si l'icône du site a changé. Sans icône choisie : on retire les icônes personnalisées (retour aux icônes de base).
 * En cas d'échec (image externe non autorisée…), les icônes de base restent et l'échec est signalé dans la console du navigateur.
 */
export async function syncAppIcons({ favicon, accent }) {
  try {
    const cur = (await api.get('/api/appicons')).sig, icon = String(favicon || '').trim();
    if (!icon) { if (cur) await api.del('/api/appicons'); return; }
    const col = /^#[0-9a-f]{6}$/i.test(accent || '') ? accent : '#2563eb', want = await sha(`v2|${icon}|${col}`);
    if (cur === want) return;
    const d = await design(icon, col); if (!d) return;
    await api.put('/api/appicons', { sig: want, icons: { '192': render(192, d), '512': render(512, d), 'maskable-512': render(512, { ...d, maskable: true }) } });
  } catch (e) { console.warn('[icônes de l’application] icônes de base conservées :', e.message); }
}
