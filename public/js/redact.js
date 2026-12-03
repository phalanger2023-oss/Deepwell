// Zones REDACTED : texte masqué par une barre noire, éventuellement verrouillé par un code (chiffré AES-GCM, clé dérivée du code par PBKDF2).
// La zone verrouillée est un atome de texte riche { type:'mention', mention:{ type:'dw_redacted', dw_redacted:{ style, s, i, c } } } :
// le texte d'origine n'apparaît plus en clair dans la page (ni dans la recherche, ni dans les exports) ; seul le bon code le restitue.
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function keyOf(code, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** Chiffre `text` avec `code` → { s, i, c } (base64). */
export async function lockText(text, code) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyOf(code, salt), new TextEncoder().encode(text)));
  return { s: b64(salt), i: b64(iv), c: b64(ct) };
}
/** Déchiffre ; lève une erreur si le code est faux. */
export async function unlockText(lock, code) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(lock.i) }, await keyOf(code, unb64(lock.s)), unb64(lock.c));
  return new TextDecoder().decode(pt);
}
const ANN = { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: 'default' };
/** Atome REDACTED. `lock` = { s, i, c } ou null (zone vide : rien derrière la barre). */
export const redactedItem = (style = 'label', lock = null) => ({
  type: 'mention', mention: { type: 'dw_redacted', dw_redacted: { style, ...(lock || {}) } }, annotations: { ...ANN }, plain_text: '[REDACTED]', href: null,
});
