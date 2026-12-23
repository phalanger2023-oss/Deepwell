/**
 * Icônes de l'application installée (Android, Chromebook, notifications) = l'icône choisie dans Réglages → Apparence.
 * Le navigateur de l'administrateur dessine l'icône en PNG (192, 512, « maskable ») et l'envoie ici ; sans icône choisie, les PNG de base de /public servent.
 * Le manifeste (/manifest.webmanifest) est généré : nom du site, couleur d'accent, icônes à jour.
 */
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getSetting, setSetting } from './db.js';
import { requireAuth, requireAdmin } from './auth.js';

const DIR = path.join(DATA_DIR, 'appicons');
const SIZES = { '192': 192, '512': 512, 'maskable-512': 512 };
const MAX_BYTES = 400_000;
const file = (name) => path.join(DIR, `app-icon-${name}.png`);
export const sig = () => (Object.keys(SIZES).every((k) => fs.existsSync(file(k))) ? getSetting('appicon_sig', '') : '');

/** Dimensions d'un PNG (lues dans son en-tête) ou null si ce n'est pas un PNG. */
export function pngSize(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a || buf.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/** Routes publiques (à monter AVANT le service des fichiers statiques). */
export function appIconPublic(app) {
  app.get('/manifest.webmanifest', (req, res) => {
    const s = sig(), v = s ? `?v=${encodeURIComponent(s)}` : '', accent = /^#[0-9a-f]{6}$/i.test(getSetting('accent', '')) ? getSetting('accent', '') : '#2563eb';
    const name = (getSetting('site_name', '') || 'DeepWell').slice(0, 45);
    res.type('application/manifest+json').set('Cache-Control', 'no-cache').json({
      name, short_name: name.slice(0, 12), description: 'Pages, notes et bases de données auto-hébergées', lang: 'fr', id: '/', start_url: '/', scope: '/', display: 'standalone', display_override: ['standalone'], orientation: 'any', categories: ['productivity', 'education'],
      shortcuts: [{ name: 'Absences des professeurs', short_name: 'Absences', url: '/#/absences' }, { name: 'Réglages', short_name: 'Réglages', url: '/#/settings' }],
      background_color: '#000000', theme_color: '#000000',
      icons: [{ src: `/app-icon-192.png${v}`, sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: `/app-icon-512.png${v}`, sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: `/app-icon-maskable-512.png${v}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
    });
  });
  app.get(/^\/app-icon-(192|512|maskable-512)\.png$/, (req, res, next) => {
    if (!sig()) return next(); // pas d'icône personnalisée : fichier de base de /public
    res.set('Cache-Control', 'no-cache').type('image/png').sendFile(file(req.params[0]));
  });
}

export const appiconsRouter = express.Router();
appiconsRouter.use(requireAuth, requireAdmin);
appiconsRouter.get('/', (req, res) => res.json({ sig: sig() }));
appiconsRouter.put('/', (req, res) => {
  const b = req.body || {}, icons = b.icons || {}, s = String(b.sig || '').slice(0, 80);
  if (!s) return res.status(400).json({ error: 'Signature manquante' });
  const out = {};
  for (const [k, n] of Object.entries(SIZES)) {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(icons[k] || ''));
    const buf = m && Buffer.from(m[1], 'base64'), dim = buf && pngSize(buf);
    if (!buf || buf.length > MAX_BYTES || !dim || dim.w !== n || dim.h !== n) return res.status(400).json({ error: `Icône « ${k} » invalide (PNG ${n}×${n}, 400 Ko au maximum)` });
    out[k] = buf;
  }
  fs.mkdirSync(DIR, { recursive: true });
  for (const [k, buf] of Object.entries(out)) fs.writeFileSync(file(k) + '.tmp', buf);
  for (const k of Object.keys(out)) fs.renameSync(file(k) + '.tmp', file(k)); // les trois fichiers sont posés ensemble
  setSetting('appicon_sig', s); res.json({ ok: true, sig: s });
});
appiconsRouter.delete('/', (req, res) => { for (const k of Object.keys(SIZES)) fs.rmSync(file(k), { force: true }); setSetting('appicon_sig', ''); res.json({ ok: true }); });
