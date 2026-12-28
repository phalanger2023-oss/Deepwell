/**
 * Localisation estimée d'une adresse IP, 100 % hors ligne (base geoip-lite embarquée : aucune donnée ne quitte le serveur).
 * C'est une estimation : précise au niveau du pays, souvent de la région, parfois de la ville (la position de l'opérateur, pas de la personne).
 */
import net from 'node:net';
import { Reader } from 'maxmind';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

// Base plus fine : DB-IP « City Lite » (CC BY 4.0, mise à jour chaque mois par le paquet npm) + base des fournisseurs d'accès (ASN).
// Chargées à la première utilisation ; si elles manquent, on retombe sur geoip-lite.
const req = createRequire(import.meta.url);
const readers = {};
const reader = (pkg, file) => { // un fichier par famille d'adresses (IPv4 / IPv6), chargé seulement quand il sert (économie de mémoire)
  const key = `${pkg}/${file}`;
  if (!(key in readers)) { readers[key] = null; try { readers[key] = new Reader(readFileSync(`${path4(pkg)}/${file}`)); } catch { readers[key] = null; } }
  return readers[key];
};
let legacy; const geoLegacy = (ip) => { // ancienne base : seulement si la nouvelle est absente
  if (legacy === undefined) { try { legacy = req('geoip-lite'); } catch { legacy = null; } }
  try { return legacy?.lookup(ip) || null; } catch { return null; }
};
const path4 = (pkg) => { const p = req.resolve(`${pkg}/package.json`); return p.slice(0, p.lastIndexOf('/')); };
const rd = (pkg, base, ip) => { try { return reader(pkg, `${base}-${ip.includes(':') ? 'ipv6' : 'ipv4'}.mmdb`)?.get(ip) || null; } catch { return null; } };
// fournisseurs de serveurs / VPN : l'adresse indique alors le centre de données, pas la personne
const HOSTING = /\b(ovh|hetzner|amazon|aws|google|microsoft|azure|digitalocean|linode|akamai|cloudflare|oracle|vultr|scaleway|contabo|leaseweb|choopa|m247|datacamp|nordvpn|proton|mullvad|express ?vpn|private internet|cyberghost|surfshark|hosting|datacenter|data center|cloud|vps|server)\b/i;

let names; try { names = new Intl.DisplayNames(['fr'], { type: 'region' }); } catch { names = null; }
const cache = new Map();

const normalize = (ip) => String(ip || '').trim().replace(/^::ffff:/i, '');
const isPrivate = (ip) => /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) || ip === '::1' || /^f[cd][0-9a-f]{2}:/i.test(ip) || /^fe80:/i.test(ip) || ip === 'localhost';

/** { label, country, region, city, ll } — label vide si inconnue. */
export function locate(rawIp) {
  const ip = normalize(rawIp);
  if (!ip || ip.length > 45 || !net.isIP(ip)) return { label: '' }; // seule une vraie adresse IP atteint les bibliothèques de localisation
  if (cache.has(ip)) return cache.get(ip);
  let out;
  if (isPrivate(ip)) out = { label: 'Réseau local', local: true };
  else {
    const c = rd('@ip-location-db/dbip-city-mmdb', 'dbip-city', ip);
    const a = rd('@ip-location-db/asn-mmdb', 'asn', ip);
    const g = c ? null : geoLegacy(ip);
    const isp = a?.autonomous_system_organization || '';
    const kind = isp && HOSTING.test(isp) ? 'serveur / VPN probable' : '';
    const cc = c?.country_code || g?.country || '';
    const city = String(c?.city || g?.city || '').replace(/\s*\(.*\)\s*$/, '');
    const region = c?.state1 || g?.region || '';
    if (!cc && !city) out = { label: '', isp, kind };
    else {
      const country = cc ? (names?.of(cc) || cc) : '';
      const parts = [city, city ? '' : region, country].filter(Boolean);
      out = { label: parts.join(', '), country: cc, region, city, ll: c?.latitude != null ? [c.latitude, c.longitude] : g?.ll || null, isp, kind };
    }
  }
  if (cache.size > 5000) cache.clear();
  cache.set(ip, out);
  return out;
}
export const geoLabel = (ip) => locate(ip).label;
