/** Réglages › Icônes : liste de toutes les icônes (importées, mes images, icônes DeepWell utilisées), téléchargement une par une (SVG ou PNG, pensé pour le téléphone), renommer, recolorer, supprimer. */
import { h, toast, confirmBox } from './util.js';
import { api } from './api.js';
import { ICON_COLORS } from './icons.js';
import { saveBlob } from './school-files.js';

const safeName = (s) => String(s || 'icone').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\.(svg|png|jpe?g|webp|gif|avif|ico)$/i, '').slice(0, 100) || 'icone';
const hex = (c) => ICON_COLORS[c] || (/^#[0-9a-f]{6}$/i.test(c || '') ? c : null);

/** Texte SVG avec couleur imposée (les icônes DeepWell utilisent currentColor). */
function paintSvg(txt, color) {
  let t = txt.replace(/<!--[\s\S]*?-->/g, '').replace(/class="[^"]*"/, '').replace(/currentColor/g, color || '#000000');
  if (!/\bwidth=/.test(t)) t = t.replace(/<svg\b/, '<svg width="24" height="24"');
  return t;
}
/** Dessine une image (SVG ou autre) en PNG carré. */
async function toPng(blob, size = 512, bg = null) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Image illisible')); i.src = url; });
    const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, size, size); }
    const w = img.naturalWidth || size, hh = img.naturalHeight || size, r = Math.min(size / w, size / hh);
    x.drawImage(img, (size - w * r) / 2, (size - hh * r) / 2, w * r, hh * r);
    return await new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error('Conversion impossible'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}

export async function tabIcons(p, { section }) {
  let coll = [], used = [], filter = 'all', q = '';
  const load = async () => { [coll, used] = await Promise.all([api.get('/api/pages/icons/collection'), api.get('/api/pages/icons/used')]); };
  await load();
  const list = h('div', { class: 'ic-list' });
  const items = () => [
    ...coll.filter((i) => i.source === 'import').map((i) => ({ k: 'import', id: i.id, name: i.name || 'Icône', url: i.url, svg: !!i.svg })),
    ...coll.filter((i) => i.source !== 'import').map((i) => ({ k: 'upload', id: i.id, name: i.name || 'Image', url: i.url, svg: !!i.svg })),
    ...used.map((u) => ({ k: 'deepwell', name: u.name, url: `/icons/${encodeURIComponent(u.name)}.svg`, svg: true, color: u.color, count: u.count })),
  ];
  const fetchBlob = async (it, color) => {
    if (it.k === 'deepwell') return new Blob([paintSvg(await (await fetch(it.url)).text(), color)], { type: 'image/svg+xml' });
    const r = await fetch(it.url); if (!r.ok) throw new Error('Téléchargement impossible'); return await r.blob();
  };
  async function download(it, fmt, color) {
    try {
      const blob = await fetchBlob(it, color), base = safeName(it.name);
      if (fmt === 'png') return saveBlob(await toPng(it.svg || it.k === 'deepwell' ? new Blob([await blob.text()], { type: 'image/svg+xml' }) : blob), base + '.png');
      const ext = blob.type === 'image/svg+xml' ? '.svg' : '.' + ((blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('+xml', ''));
      saveBlob(blob, base + ext);
    } catch (e) { toast(e.message); }
  }
  function card(it) {
    const tint = h('input', { type: 'color', class: 'ip-color-in', title: 'Couleur', value: hex(it.color) || '#337ea9' }); tint.hidden = !it.svg;
    let color = it.k === 'deepwell' ? (hex(it.color) || '#000000') : null;
    tint.oninput = () => { color = tint.value; if (prev.firstChild?.classList?.contains('ic-tint')) prev.firstChild.style.background = color; };
    const prev = h('div', { class: 'ic-prev' }, it.k === 'deepwell'
      ? h('span', { class: 'ic-tint', style: `background:${color};-webkit-mask:url(${it.url}) center/contain no-repeat;mask:url(${it.url}) center/contain no-repeat` })
      : h('img', { src: it.url, alt: '', loading: 'lazy' }));
    const tag = { import: 'Importée', upload: 'Mon image', deepwell: 'DeepWell' }[it.k];
    const actions = h('div', { class: 'ic-act' },
      h('button', { class: 'btn small', onclick: () => download(it, it.svg ? 'svg' : 'file', color) }, it.svg ? 'Télécharger SVG' : 'Télécharger'),
      h('button', { class: 'btn small', onclick: () => download(it, 'png', color) }, 'PNG'));
    if (it.id) {
      actions.append(
        h('button', { class: 'btn small', onclick: async () => {
          const n = prompt('Nouveau nom', it.name); if (n == null || !n.trim()) return;
          try { await api.patch('/api/pages/icons/collection/' + it.id, { name: n }); it.name = n.trim(); const c = coll.find((x) => x.id === it.id); if (c) c.name = it.name; draw(); } catch (e) { toast(e.message); }
        } }, 'Renommer'),
        it.svg ? h('button', { class: 'btn small', title: 'Crée une copie dans cette couleur (l’original reste intact)', onclick: async () => {
          try { await api.post('/api/pages/icons/recolor', { url: it.url, color: tint.value }); toast('Copie colorée ajoutée'); await load(); draw(); } catch (e) { toast(e.message); }
        } }, 'Garder en couleur') : null,
        h('button', { class: 'btn small danger', onclick: async () => {
          if (!(await confirmBox(`Retirer « ${it.name} » de la collection ? Les pages qui l’utilisent la gardent.`))) return;
          try { await api.del('/api/pages/icons/collection/' + it.id); await load(); draw(); } catch (e) { toast(e.message); }
        } }, 'Retirer'));
    }
    return h('div', { class: 'ic-card' }, prev, h('div', { class: 'ic-name', title: it.name }, it.name), h('div', { class: 'muted small' }, tag + (it.count ? ` · ${it.count} page${it.count > 1 ? 's' : ''}` : '')), it.svg ? h('div', { class: 'ic-col' }, h('span', { class: 'muted small' }, 'Couleur'), tint) : null, actions);
  }
  function draw() {
    const all = items().filter((i) => (filter === 'all' || i.k === filter) && (!q || i.name.toLowerCase().includes(q)));
    list.replaceChildren(...(all.length ? all.map(card) : [h('p', { class: 'muted' }, 'Aucune icône.')]));
  }
  const search = h('input', { type: 'search', class: 'input', placeholder: 'Rechercher une icône…', oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw(); } });
  const chips = h('div', { class: 'tabs subs' }, [['all', 'Toutes'], ['import', 'Importées'], ['upload', 'Mes images'], ['deepwell', 'DeepWell']].map(([k, l]) => h('a', { href: '#', role: 'button', class: k === filter ? 'on' : '', onclick: (e) => { e.preventDefault(); filter = k; chips.querySelectorAll('a').forEach((a) => a.classList.toggle('on', a === e.currentTarget)); draw(); } }, l)));
  const zipBtn = h('button', { class: 'btn', onclick: async () => {
    zipBtn.disabled = true;
    try { const r = await fetch('/api/pages/icons/export', { credentials: 'same-origin' }); if (!r.ok) throw new Error('Export impossible'); saveBlob(await r.blob(), 'deepwell-icones.zip'); } catch (e) { toast(e.message); } finally { zipBtn.disabled = false; }
  } }, 'Tout télécharger (ZIP)');
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    if (!file.files[0]) return;
    try { const up = await api.upload(file.files[0]); await api.post('/api/pages/icons/collection', { url: up.url, name: up.name || file.files[0].name }); await load(); draw(); toast('Image ajoutée'); } catch (e) { toast(e.message); }
  } });
  p.append(section('Icônes', 'Toutes les icônes de tes pages, au même endroit. Sur téléphone, « Télécharger » les enregistre dans les téléchargements de l’appareil ; le PNG s’ajoute facilement à la galerie.',
    h('div', { class: 'share-row' }, zipBtn, h('button', { class: 'btn', onclick: () => file.click() }, 'Ajouter une image'), file), search, chips, list));
  draw();
}
