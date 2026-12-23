/** Notifications push sur CET appareil : autorisation, abonnement, essai, installation de l'application. */
import { api } from './api.js';

let installEvent = null; // proposition d'installation du navigateur (Chrome / Android / Chromebook), gardée pour le bouton « Installer »
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
window.addEventListener('appinstalled', () => { installEvent = null; });

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isInstalledApp = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
export const canInstall = () => !!installEvent;
export async function installApp() { if (!installEvent) return false; installEvent.prompt(); const r = await installEvent.userChoice.catch(() => null); installEvent = null; return r?.outcome === 'accepted'; }

const toU8 = (b64) => { const p = '='.repeat((4 - (b64.length % 4)) % 4), raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
const sameKey = (sub, key) => { try { const a = new Uint8Array(sub.options.applicationServerKey), b = toU8(key); return a.length === b.length && a.every((x, i) => x === b[i]); } catch { return false; } };

/** État pour l'affichage : { supported, permission, subscribed, installed, devices }. */
export async function pushState() {
  const st = { supported: pushSupported(), permission: 'Notification' in window ? Notification.permission : 'denied', subscribed: false, installed: isInstalledApp(), devices: [] };
  if (!st.supported) return st;
  try { const reg = await navigator.serviceWorker.ready; st.subscribed = !!(await reg.pushManager.getSubscription()); } catch { /* pas de service worker */ }
  try { st.devices = (await api.get('/api/push')).devices; } catch { /* hors ligne */ }
  return st;
}
/** Demande l'autorisation (à appeler depuis un clic) puis enregistre l'appareil auprès du serveur. */
export async function enablePush() {
  if (!pushSupported()) throw new Error('Ce navigateur ne gère pas les notifications');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Notifications refusées : autorise-les dans les réglages du site (cadenas à côté de l’adresse)' : 'Autorisation non donnée');
  const reg = await navigator.serviceWorker.ready, { key } = await api.get('/api/push/key');
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) { await sub.unsubscribe(); sub = null; } // clés du serveur changées : nouvel abonnement
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toU8(key) });
  await api.post('/api/push/subscribe', { subscription: sub.toJSON() });
}
export async function disablePush() {
  const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
  if (sub) { await api.post('/api/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
}
export const removeDevice = (id) => api.post('/api/push/unsubscribe', { id });
export const testPush = () => api.post('/api/push/test');
