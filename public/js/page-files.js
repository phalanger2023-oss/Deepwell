/**
 * Panneau « Fichiers » d'une ligne de base de données dont l'option « Fichiers » est activée (Réglages de la base ; désactivée par défaut).
 * Fichiers rangés sur Google Drive, envoyés directement du navigateur (jeton temporaire). Glisser-déposer accepté sur tout le panneau.
 * Chargé à la demande depuis app.js ; ne s'affiche que pour les lignes des bases concernées.
 */
import { h, toast, confirmBox, ask, fmtSize } from './util.js';
import { api } from './api.js';
import { vi } from './icons.js';
import { fetchFile, saveBlob, uploadToDrive, driveUrl, iconFor } from './school-files.js';

export async function mountPageFiles(host, page) {
  let info;
  try { info = await api.get(`/api/pfiles/pages/${page.id}`); } catch { return; }
  if (!info.applicable) return;
  let preview = null, busy = '';
  const status = h('span', { class: 'muted small' });
  const list = h('div', { class: 'sf-list' });
  const previewBox = h('div', { class: 'sf-preview' });
  const fileInput = h('input', { type: 'file', multiple: true, hidden: true });
  const addBtn = h('button', { class: 'btn small', onclick: () => fileInput.click() }, vi('upload', 14), 'Ajouter un fichier');
  const run = async (label, fn) => { busy = label; draw(); try { await fn(); } catch (e) { toast(e.message, 'error'); } busy = ''; draw(); };

  function draw() {
    addBtn.disabled = !!busy || !info.drive_connected; addBtn.hidden = !info.editable; status.textContent = busy;
    list.replaceChildren(...(info.files.length ? info.files.map(row) : [h('div', { class: 'muted small' }, info.drive_connected
      ? (info.editable ? 'Aucun fichier. Glisse-en ici ou utilise « Ajouter un fichier » (rangés sur Google Drive).' : 'Aucun fichier.')
      : 'Connectez Google Drive dans Réglages → Google Drive pour ajouter et ouvrir des fichiers.')]));
    previewBox.replaceChildren(...(preview ? [h('div', { class: 'sf-prev-head' }, h('b', {}, preview.name), h('a', { class: 'small', href: driveUrl(preview), target: '_blank', rel: 'noopener' }, 'Ouvrir dans Drive'),
      h('button', { class: 'icon-btn', title: 'Fermer l’aperçu', onclick: () => { preview = null; draw(); } }, '✕')),
      h('iframe', { class: 'sf-frame', src: `https://drive.google.com/file/d/${preview.drive_id}/preview`, title: `Aperçu de ${preview.name}`, allow: 'autoplay' })] : []));
  }
  const row = (f) => h('div', { class: 'sf-row' }, vi(iconFor(f), 16),
    h('button', { class: 'sf-name', title: 'Voir l’aperçu', onclick: () => { preview = f; draw(); } }, f.name),
    h('span', { class: 'muted small' }, f.size ? fmtSize(f.size) : ''),
    h('span', { class: 'sf-actions' },
      h('button', { class: 'icon-btn', title: 'Télécharger', 'aria-label': 'Télécharger', onclick: () => run('Téléchargement…', async () => saveBlob(new Blob([await fetchFile(f)]), f.name)) }, vi('download', 15)),
      info.editable ? h('button', { class: 'icon-btn', title: 'Renommer', 'aria-label': 'Renommer', onclick: () => rename(f) }, vi('pencil', 15)) : null,
      info.editable ? h('button', { class: 'icon-btn', title: 'Retirer', 'aria-label': 'Retirer', onclick: () => remove(f) }, vi('trash-2', 15)) : null));

  async function rename(f) {
    const name = (await ask('Renommer le fichier', 'Nom', f.name))?.trim();
    if (!name || name === f.name) return;
    await run('Renommage…', async () => { const r = await api.patch(`/api/pfiles/files/${f.id}`, { name }); f.name = r.name; if (!r.synced) toast('Renommé dans DeepWell. Google n’a pas répondu : nouvelle tentative automatique.'); });
  }
  async function remove(f) {
    if (!(await confirmBox(`Retirer « ${f.name} » ? Il sera mis dans la corbeille de Google Drive (récupérable depuis Drive).`))) return;
    await run('Suppression…', async () => {
      const r = await api.del(`/api/pfiles/files/${f.id}`);
      info.files = info.files.filter((x) => x.id !== f.id); if (preview?.id === f.id) preview = null;
      if (!r.synced) toast('Retiré de DeepWell. Google n’a pas répondu : nouvelle tentative automatique.');
    });
  }
  async function uploadFiles(files) {
    if (!files.length || !info.editable) return;
    if (!info.drive_connected) { toast('Connectez Google Drive dans Réglages → Google Drive pour ajouter des fichiers.', 'error'); return; }
    await run('Préparation de l’envoi…', async () => {
      const s = await api.post(`/api/pfiles/pages/${page.id}/upload-session`);
      for (const [i, file] of files.entries()) {
        const d = await uploadToDrive(file, s.folder_id, s.token, (p) => { busy = `Envoi ${i + 1}/${files.length} : ${Math.round(p * 100)} %`; status.textContent = busy; });
        info.files.push(await api.post(`/api/pfiles/pages/${page.id}/files`, { drive_id: d.id })); draw();
      }
      toast(files.length > 1 ? `${files.length} fichiers ajoutés sur Drive` : 'Fichier ajouté sur Drive');
    });
  }
  fileInput.addEventListener('change', () => { const fl = [...fileInput.files]; fileInput.value = ''; uploadFiles(fl); });

  const box = h('section', { class: 'sf pf' }, h('div', { class: 'sf-head' }, h('h3', {}, vi('folder', 16), 'Fichiers'), status, h('span', { class: 'sf-btns' }, addBtn), fileInput), list, previewBox);
  const isFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  box.addEventListener('dragover', (e) => { if (!info.editable || !isFiles(e)) return; e.preventDefault(); e.stopPropagation(); box.classList.add('pf-drop'); });
  box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('pf-drop'); });
  box.addEventListener('drop', (e) => { box.classList.remove('pf-drop'); if (!isFiles(e)) return; e.preventDefault(); e.stopPropagation(); uploadFiles([...e.dataTransfer.files]); });
  host.replaceChildren(box);
  draw();
}
