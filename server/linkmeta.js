/**
 * Aperçu d'un lien web (comme Notion) : titre, nom du site, description et petit logo (renvoyé en « data: » : rien n'est chargé depuis le site
 * par le navigateur). Garde-fous : http(s) seulement, adresses privées/locales refusées (y compris après redirection), taille et durée limitées.
 */
import dns from 'node:dns/promises';
import net from 'node:net';
import express from 'express';
import { requireAuth } from './auth.js';

export const linkmetaRouter = express.Router();

const UA = 'Mozilla/5.0 (compatible; DeepWellLinkPreview/1.0)';
const cache = new Map(); // url -> { at, data }
const TTL = 6 * 3600_000;

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb');
}

async function assertPublic(u) {
  if (!/^https?:$/.test(u.protocol)) throw new Error('Lien non pris en charge');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) { if (isPrivateIp(host)) throw new Error('Adresse non autorisée'); return; }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('Adresse non autorisée');
  const addrs = await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('Adresse non autorisée');
}

/** GET avec redirections suivies à la main (chaque saut est revérifié) ; corps lu jusqu'à `max` octets. */
async function safeGet(url, { max = 400_000, accept = 'text/html,*/*;q=0.5' } = {}) {
  let u = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(u);
    const r = await fetch(u, { redirect: 'manual', headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'fr,en;q=0.7' }, signal: AbortSignal.timeout(6000) });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location'), u); continue; }
    if (!r.ok) throw new Error(`Réponse ${r.status}`);
    const chunks = []; let n = 0;
    for await (const ch of r.body) { chunks.push(ch); n += ch.length; if (n >= max) break; }
    return { url: u, type: (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), buf: Buffer.concat(chunks).subarray(0, max) };
  }
  throw new Error('Trop de redirections');
}

const decode = (s) => String(s || '').replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (_, e) => {
  if (e[0] === '#') { const c = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(c) && c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[e.toLowerCase()];
}).replace(/\s+/g, ' ').trim();

const metaTag = (html, key) => {
  for (const m of html.matchAll(/<meta\s+[^>]*>/gi)) {
    const t = m[0], k = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(t)?.[1]?.toLowerCase();
    if (k === key) { const c = /content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i.exec(t); return decode(c?.[1] ?? c?.[2] ?? ''); }
  }
  return '';
};

/** Extrait titre / site / description / icône d'une page HTML. */
export function parseMeta(html, base) {
  const head = html.slice(0, 200_000);
  const title = metaTag(head, 'og:title') || metaTag(head, 'twitter:title') || decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] || '');
  const site = metaTag(head, 'og:site_name') || metaTag(head, 'application-name');
  const description = (metaTag(head, 'og:description') || metaTag(head, 'description') || metaTag(head, 'twitter:description')).slice(0, 300);
  let icon = '';
  for (const m of head.matchAll(/<link\s+[^>]*>/gi)) {
    const t = m[0], rel = /rel\s*=\s*["']([^"']+)["']/i.exec(t)?.[1]?.toLowerCase() || '', href = /href\s*=\s*["']([^"']+)["']/i.exec(t)?.[1];
    if (href && /(^|\s)(shortcut icon|icon|apple-touch-icon)(\s|$)/.test(rel)) { try { icon = new URL(decode(href), base).href; } catch { /* lien d'icône invalide */ } if (/(^|\s)icon(\s|$)/.test(rel)) break; }
  }
  return { title: title.slice(0, 200), site: site.slice(0, 80), description, icon };
}

async function iconData(candidates) {
  for (const c of candidates) {
    if (!c) continue;
    try {
      const r = await safeGet(c, { max: 60_000, accept: 'image/*' });
      if (r.buf.length < 40 || r.buf.length >= 60_000) continue;
      const type = /^image\/(png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|svg\+xml)$/.test(r.type) ? r.type : /\.ico(\?|$)/i.test(c) ? 'image/x-icon' : '';
      if (type) return `data:${type};base64,${r.buf.toString('base64')}`;
    } catch { /* on essaie l'icône suivante */ }
  }
  return '';
}

export async function linkMeta(rawUrl) {
  const url = new URL(rawUrl);
  const key = url.href, hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const host = url.hostname.replace(/^www\./, '');
  let data = { url: key, host, title: '', site: '', description: '', icon: '' };
  try {
    const r = await safeGet(key);
    if (/html|xml/.test(r.type) || !r.type) {
      const m = parseMeta(r.buf.toString('utf8'), r.url);
      data = { ...data, ...m, icon: '' };
      data.icon = await iconData([m.icon, new URL('/favicon.ico', r.url).href]);
    }
  } catch (e) { data.error = e.message; }
  if (!data.icon && !data.error) data.icon = '';
  cache.set(key, { at: Date.now(), data });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return data;
}

linkmetaRouter.get('/', requireAuth, async (req, res) => {
  let u; try { u = new URL(String(req.query.url || '')); } catch { return res.status(400).json({ error: 'Lien invalide' }); }
  if (!/^https?:$/.test(u.protocol)) return res.status(400).json({ error: 'Lien invalide' });
  res.json(await linkMeta(u.href));
});
