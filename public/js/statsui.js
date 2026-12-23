/** Réglages → Administration → Statistiques : menu en gaufrier (une tuile par thème), puis le détail avec graphiques. Chargé à la demande. */
import { h, toast } from './util.js';
import { api } from './api.js';
import { vi } from './icons.js';
import { renderChart } from './charts.js';

const PERIODS = [[7, '7 jours'], [30, '30 jours'], [90, '90 jours'], [365, '1 an'], ['all', 'Depuis le début']];
const tz = () => -new Date().getTimezoneOffset();
const nf = (n, d = 0) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d }).format(n);
const hrs = (x) => (x >= 100 ? `${nf(x)} h` : x >= 1 ? `${nf(x, 1)} h` : `${nf(Math.round(x * 60))} min`);
const dur = (s) => (s == null ? '—' : s >= 3600 ? `${nf(s / 3600, 1)} h` : s >= 60 ? `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')} s` : `${Math.round(s)} s`);
const bytes = (b) => (b >= 1073741824 ? `${nf(b / 1073741824, 1)} Go` : b >= 1048576 ? `${nf(b / 1048576, 1)} Mo` : `${nf(b / 1024)} Ko`);
const shortDay = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;
const longDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const HOW = {
  hours: 'Temps passé sur les pages, visiteurs par lien inclus. Une pause de plus de 90 s n’est pas comptée.',
  avg: 'Heures passées ÷ nombre de jours où il y a eu au moins une visite (les jours sans visite ne comptent pas).',
  days: 'Jours de la période avec au moins une visite.',
  streak: 'Jours consécutifs avec au moins une visite d’un compte connecté, jusqu’à aujourd’hui (ou hier si aujourd’hui est vide). Le record porte sur tout l’historique.',
  logins: 'Connexions réussies sur la période. « Pages ouvertes » = nombre de visites de pages (une visite = une page ouverte).',
  night: 'Part du temps passé entre 0 h et 5 h (heure de ton appareil) sur le temps total de la période.',
  fails: 'Tentatives de connexion refusées (mauvais mot de passe) sur la période.',
  created: 'Pages créées sur la période (sans les modèles). Le total compte toutes les pages non archivées.',
  dbs: 'Bases de données créées sur la période.',
  edits: 'Une « version » est un enregistrement conservé dans l’historique d’une page : plus il y en a, plus tu as retravaillé tes pages.',
  comments: 'Commentaires déposés sur les pages pendant la période.',
  files: 'Fichiers envoyés pendant la période et leur poids cumulé.',
  words: 'Estimation : nombre de caractères de tous les blocs ÷ 6. Un roman moyen compte environ 80 000 mots.',
  upd: 'Demandes de mise à jour lancées depuis DeepWell sur la période (réussies, échouées ou en cours).',
  rate: 'Mises à jour réussies ÷ mises à jour terminées (les demandes encore en cours ne comptent pas).',
  avgdur: 'Moyenne des durées (fin − début) des mises à jour réussies ; le plus rapide et le plus long sont donnés en dessous.',
  totdur: 'Somme des durées des mises à jour réussies de la période.',
  last: 'Dernière demande de mise à jour, tout historique confondu.',
  annotated: 'Documents PDM pour lesquels au moins un élément (surlignage, note, texte, forme…) a été enregistré. Chaque document est reconnu par un code anonyme.',
  annotations: 'Pour chaque document : le plus grand nombre d’éléments annotés vu lors d’un enregistrement ; on additionne ces maximums (supprimer des annotations ne fait pas baisser le total).',
  opens: 'Nombre d’ouvertures de documents dans PDM ; en dessous, le nombre de documents différents vus depuis le début.',
  adds: 'Documents PDF ajoutés à PDM pendant la période.',
  dl: 'Téléchargements de documents (avec leurs annotations) depuis PDM.',
  users: 'Comptes DeepWell actifs. Les sessions comptent les connexions encore valides.',
  links: 'Liens publics créés ; « suivis » = liens dont les clics sont comptés.',
  backups: 'Nombre et poids total des sauvegardes conservées.',
  uptime: 'Temps écoulé depuis le dernier démarrage du serveur.',
  saved: 'Pour chaque entrée des notes de version (DeepWell + PDM) : temps qu’un développeur seul y aurait passé − temps réellement passé avec l’IA ; on y ajoute le temps d’un déploiement à la main pour chaque mise à jour lancée depuis DeepWell. Les valeurs de départ sont des hypothèses modifiables en bas de page.',
  savedDays: 'Heures économisées ÷ 8 h (une journée de travail).',
  perDayAi: 'Heures économisées cumulées ÷ nombre de jours écoulés depuis la création du site (première page ou première version) : elle évolue chaque jour.',
  perItem: 'Heures économisées ÷ nombre d’entrées réalisées.',
  energy: 'Énergie estimée de l’IA : entrées × énergie par type d’entrée (hypothèse), exprimée en kWh.',
  co2: 'Énergie (kWh) × grammes de CO₂ par kWh (hypothèse du réseau électrique). Équivalent voiture : 107 g de CO₂ par km (moyenne des voitures neuves en Europe, EEA 2023-2024).',
  water: 'Énergie (kWh) × litres d’eau par kWh (refroidissement des centres de données et production d’électricité). Une bouteille = 50 cl.',
  ratio: 'Heures économisées ÷ kWh consommés : ce que rapporte chaque kWh de l’IA.',
  disk: 'Place libre sur le disque qui contient les données.',
};
const kpi = (icon, value, label, sub, how) => h('div', { class: 'st-kpi', title: how ? `Comment c’est calculé : ${how}` : null }, h('div', { class: 'st-ico' }, vi(icon, 18)), h('div', { class: 'st-val' }, value), h('div', { class: 'st-lab' }, label), sub ? h('div', { class: 'st-sub muted small' }, sub) : null, how ? h('div', { class: 'st-how small' }, how) : null);
/** Carte de graphique : titre, légende (ce que mesurent les axes, l’unité, la règle de calcul), puis le contenu. */
const card = (title, ...kids) => h('section', { class: 'st-card' }, title ? h('h4', {}, title) : null, ...kids);
const cardN = (title, note, ...kids) => h('section', { class: 'st-card' }, h('h4', {}, title), note ? h('p', { class: 'st-note small' }, note) : null, ...kids);
const cardA = (title, note, ...kids) => h('section', { class: 'st-card' }, h('h4', {}, title), h('p', { class: 'st-note always small' }, note), ...kids); // légende toujours visible
const period = (d, days) => h('p', { class: 'st-period muted small' }, `Période : du ${new Date(`${d.labels[0]}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })} au ${new Date(`${d.labels[d.labels.length - 1]}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })} (${d.labels.length} jours, heure de ton appareil). Le bouton « Explications » affiche ou masque le détail des calculs.`);
const rank = (rows) => h('ol', { class: 'st-rank' }, rows.length ? rows.map(([name, val]) => h('li', {}, h('span', { class: 'st-rn' }, name), h('b', {}, val))) : h('li', { class: 'muted' }, 'Rien pour l’instant'));
const fullDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
/** Étiquettes de l'axe (une sur ~12 quand il y a beaucoup de jours) ; les dates complètes restent dans `.dates` pour l'infobulle. */
const lab = (labels) => { const st = Math.ceil(labels.length / 12), out = labels.map((d, i) => (i % st === 0 || i === labels.length - 1 ? (labels.length > 400 ? `${d.slice(5, 7)}/${d.slice(2, 4)}` : shortDay(d)) : '')); for (let k = out.length - 2; k >= Math.max(0, out.length - 1 - Math.ceil(st / 2)); k--) if (out[k]) out[k] = ''; // pas de chevauchement avec la dernière date
  out.dates = labels; return out; };
/** Valeur détaillée de l'infobulle selon l'unité déduite du nom de la série. */
const tipValue = (v, si, name) => (/^Heures/.test(name) ? (v >= 1 ? `${Math.floor(v)} h ${String(Math.round((v % 1) * 60)).padStart(2, '0')} min (${nf(v, 2)} h)` : `${Math.round(v * 60)} min`) : /^Mo/.test(name) ? `${nf(v, 2)} Mo` : /^Octets/.test(name) ? bytes(v) : `${nf(v, 2)}`);
const chart = (type, labels, series, extra = {}) => renderChart({ tip: { title: extra.titleOf || (labels.dates ? (i) => fullDay(labels.dates[i]) : null), value: (v, si) => tipValue(v, si, series[si]?.name || '') }, type: labels.length > 31 && type === 'bar' ? 'area' : type, labels, series, showLegend: true, integer: extra.integer ?? series.every((x) => x.values.every(Number.isInteger)), ...extra });

/** Définition des thèmes : tuile (icône, titre, résumé calculé) + page de détail. */

const LINK = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
/** Tableau des sources : chaque estimation, ce qu'en disent les sources publiées, et ce qui reste une hypothèse. */
function sourcesTable() {
  const row = (what, value, status, cls, srcs, note) => h('tr', {}, h('td', {}, h('b', {}, what), h('div', { class: 'muted small' }, value)), h('td', {}, h('span', { class: `st-tag ${cls}` }, status)), h('td', {}, h('div', { class: 'small' }, note), h('div', { class: 'small st-links' }, ...srcs.flatMap((x, i) => (i ? [' · ', LINK(...x)] : [LINK(...x)])))));
  return h('div', { class: 'st-src' }, h('table', { class: 'plain' }, h('thead', {}, h('tr', {}, h('th', {}, 'Estimation'), h('th', {}, 'Fiabilité'), h('th', {}, 'Ce que disent les sources'))), h('tbody', {},
    row('Énergie d’une requête IA', '≈ 0,24 à 0,34 Wh pour une requête médiane', 'Publié (requête courte)', 'ok', [['https://cloud.google.com/blog/products/infrastructure/measuring-the-environmental-impact-of-ai-inference', 'Google (Gemini, mai 2025)'], ['https://arxiv.org/abs/2508.15734', 'rapport technique'], ['https://www.cbsnews.com/news/ai-environment-impact-study-energy-usage-google-gemini-prompt', 'ChatGPT ≈ 0,34 Wh (Sam Altman)']], 'Google mesure 0,24 Wh pour la requête médiane de Gemini ; OpenAI avance environ 0,34 Wh pour ChatGPT. Ce sont des chiffres des fournisseurs eux-mêmes, pour une requête courte.'),
    row('Énergie par entrée (40 / 15 / 5 Wh)', 'nouveauté / amélioration / correction', 'Mon hypothèse', 'warn', [], 'Aucune source directe : j’ai supposé qu’une entrée demande des dizaines à des centaines de requêtes, bien plus longues que la requête médiane (≈ 160 requêtes médianes pour 40 Wh). Le vrai chiffre peut être très différent, dans les deux sens.'),
    row('CO₂ par kWh en Belgique', '150 g par kWh (valeur par défaut)', 'Publié', 'ok', [['https://www.electricitymaps.com/grid-in-review-2025/belgium', 'Electricity Maps : 153 g (2024), 182 g (2025)'], ['https://statista.com/statistics/1290132/carbon-intensity-power-sector-belgium', 'Ember : 138 g (2023)']], 'Les centres de données de ton fournisseur d’IA ne sont pas forcément en Belgique : ce facteur est un ordre de grandeur, pas la réalité exacte. Google annonce 0,03 g de CO₂ par requête médiane avec son propre mix.'),
    row('Eau par kWh', '1,8 L par kWh (valeur par défaut)', 'Fourchette publiée', 'mid', [['https://www.datacenterdynamics.com/en/opinions/three-water-numbers-none-of-them-comparable/', 'Analyse des 3 chiffres (LBNL, Green Grid)'], ['https://www.deeplearning.ai/the-batch/google-study-directly-measures-electricity-water-use-and-greenhouse-emissions-of-its-models', 'Google : ≈ 1,15 L/kWh']], 'Selon ce qu’on compte : 0,36 L/kWh d’eau consommée sur le site (LBNL, 2023), ≈ 4,5 L/kWh avec l’eau des centrales électriques (LBNL), 1,8 à 1,9 L/kWh souvent cité, ≈ 1,1 L/kWh chez Google. 1,8 est au milieu de la fourchette.'),
    row('Temps gagné par l’IA', 'défaut : environ −93 % du temps', 'Mon hypothèse (plus optimiste que les études)', 'bad', [['https://arxiv.org/abs/2302.06590', 'Étude GitHub Copilot : −55,8 % (IC 21 à 89 %)'], ['https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/', 'Étude METR (2025) : +19 % de temps']], 'L’étude contrôlée Copilot (tâche simple, 2022) mesure 55,8 % de temps en moins ; l’étude METR (développeurs expérimentaux sur leurs propres projets, début 2025) mesure au contraire 19 % de temps en plus. Mes valeurs par défaut (6 h → 0,4 h par nouveauté) sont bien plus optimistes que ces deux mesures : utilise « Hypothèse prudente » pour un calcul plus sobre.'),
    row('Heures d’un développeur seul', '6 h / 2 h / 0,75 h par entrée', 'Mon hypothèse', 'warn', [], 'Estimation personnelle du travail d’un développeur sans IA ; aucune source. À ajuster selon ce que tu juges réaliste.'),
    row('Temps d’une mise à jour à la main', '10 min', 'Mon hypothèse', 'warn', [], 'Connexion au serveur, commande, vérification : estimation personnelle.'),
    row('Équivalent en voiture', '107 g de CO₂ par km', 'Publié', 'ok', [['https://www.eea.europa.eu/en/newsroom/news/average-co2-emissions-from-new-cars-and-new-vans', 'Agence européenne de l’environnement (2024)']], 'Moyenne des voitures neuves en Europe : 106,8 g/km en 2024 (mesure en laboratoire).'),
    row('Journée de travail, bouteille', '8 h ; 50 cl', 'Convention', 'ok', [], 'Simples unités de comparaison.'))));
}

const THEMES = [
  { key: 'usage', icon: 'clock', title: 'Utilisation', blurb: 'Heures passées, connexions, habitudes',
    tile: (d) => `${hrs(d.kpis.hours)} sur 30 jours · ${d.kpis.activeDays} jours actifs`,
    page(d, days) {
      const k = d.kpis, peak = d.byHour.indexOf(Math.max(...d.byHour)), dow = d.byDow.indexOf(Math.max(...d.byDow));
      return [
        h('div', { class: 'st-kpis' }, kpi('clock', hrs(k.hours), 'passées sur DeepWell', `moyenne : ${nf(k.avgPerActiveDay, 1)} h par jour actif`, HOW.hours + ' Moyenne = heures ÷ jours actifs.'), kpi('calendar', nf(k.activeDays), 'jours actifs', `sur ${d.labels.length} jours`, HOW.days),
          kpi('flame', `${k.streak.current} j`, 'série en cours', `record : ${k.streak.best} j`, HOW.streak), kpi('key-round', nf(k.logins), 'connexions', `${nf(k.visits)} pages ouvertes`, HOW.logins),
          kpi('moon', `${k.nightShare} %`, 'du temps entre 0 h et 5 h', k.nightShare > 20 ? 'oiseau de nuit 🦉' : 'plutôt du matin au soir', HOW.night), kpi('shield', nf(k.failedLogins), 'échecs de connexion', k.failedLogins ? 'à surveiller' : 'rien à signaler', HOW.fails)),
        cardN('Heures passées par jour', 'Barres : une par jour. Axe vertical = heures passées ce jour-là (somme des visites, tous visiteurs). Axe horizontal = jours (jour/mois).', chart('bar', lab(d.labels), [{ name: 'Heures passées par jour', values: d.hours }])),
        h('div', { class: 'st-two' }, cardN('Pages ouvertes et connexions', 'Deux courbes par jour : nombre de pages ouvertes (visites) et nombre de connexions réussies.', chart('line', lab(d.labels), [{ name: 'Pages ouvertes', values: d.visits }, { name: 'Connexions', values: d.logins }])),
          cardN('Personnes actives par jour', 'Nombre de personnes différentes (comptes ou visiteurs de lien) ayant ouvert au moins une page ce jour-là.', chart('bar', lab(d.labels), [{ name: 'Personnes actives', values: d.people }]))),
        h('div', { class: 'st-two' }, cardN(`À quelle heure ? (pic : ${peak} h)`, 'Total des heures passées sur toute la période, regroupées par heure de la journée (0 h à 23 h, heure de ton appareil).', chart('bar', d.byHour.map((_, i) => `${i}h`), [{ name: 'Heures passées (total de la période)', values: d.byHour }], { titleOf: (i) => `Entre ${i} h et ${i + 1} h` })),
          cardN(`Quel jour ? (préféré : ${d.weekdays[dow]})`, 'Total des heures passées sur toute la période, regroupées par jour de la semaine.', chart('bar', d.weekdays, [{ name: 'Heures passées (total de la période)', values: d.byDow }], { titleOf: (i) => ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'][i] + ' (tous les jours de ce nom)' }))),
        h('div', { class: 'st-two' }, cardN('Qui passe du temps', 'Classement par heures passées sur la période ; les visites = pages ouvertes par cette personne.', rank(d.users.map((u) => [u.name, `${nf(u.hours, 1)} h · ${u.visits} visites`]))),
          cardN('Appareils', 'Répartition des visites (pages ouvertes) selon l’appareil et le navigateur détectés.', d.devices.length ? chart('donut', d.devices.map((x) => x[0]), [{ name: 'Visites', values: d.devices.map((x) => x[1]) }]) : h('p', { class: 'muted' }, 'Aucune visite sur la période.'))),
        cardN('Pages où tu passes le plus de temps', 'Les 8 pages avec le plus d’heures passées sur la période, et leur nombre de visites.', rank(d.pages.map((p) => [`${p.icon && p.icon.length < 6 ? `${p.icon} ` : ''}${p.title}`, `${nf(p.hours, 1)} h · ${p.visits} visites`]))),
      ];
    } },
  { key: 'content', icon: 'file-text', title: 'Contenu', blurb: 'Pages, modifications, commentaires, fichiers',
    tile: (d) => `${nf(d.totals.pages)} pages · ≈ ${nf(d.totals.words)} mots`,
    page(d, days) {
      const k = d.kpis, t = d.totals;
      return [
        h('div', { class: 'st-kpis' }, kpi('file-plus', nf(k.pagesCreated), 'pages créées', `${nf(t.pages)} au total`, HOW.created), kpi('database', nf(k.databasesCreated), 'bases créées', `${nf(t.databases)} au total`, HOW.dbs), kpi('pencil', nf(k.edits), 'versions enregistrées', 'historique des pages', HOW.edits),
          kpi('message-square', nf(k.comments), 'commentaires', `${nf(t.comments)} au total`, HOW.comments), kpi('paperclip', nf(k.files), 'fichiers envoyés', `${nf(k.mb, 1)} Mo sur la période`, HOW.files), kpi('type', nf(t.words), 'mots écrits (≈)', `${nf(t.blocks)} blocs · ≈ ${nf(t.words / 80000, 1)} roman${t.words >= 160000 ? 's' : ''}`, HOW.words)),
        cardN('Pages créées par jour', 'Barres : pages (bleu) et bases de données (rouge) créées chaque jour. Axe vertical = nombre.', chart('bar', lab(d.labels), [{ name: 'Pages', values: d.created }, { name: 'Bases', values: d.databases }])),
        h('div', { class: 'st-two' }, cardN('Ton espace grandit', 'Nombre total de pages à la fin de chaque jour : total au début de la période + pages créées jusque-là.', chart('area', lab(d.labels), [{ name: 'Pages au total', values: d.growth }])), cardN('Modifications par jour', 'Nombre de versions enregistrées dans l’historique des pages chaque jour.', chart('bar', lab(d.labels), [{ name: 'Versions enregistrées', values: d.edits }]))),
        h('div', { class: 'st-two' }, cardN('Commentaires par jour', 'Nombre de commentaires déposés chaque jour.', chart('bar', lab(d.labels), [{ name: 'Commentaires par jour', values: d.comments }])), cardN('Fichiers envoyés (Mo)', 'Poids des fichiers envoyés chaque jour, en mégaoctets (Mo).', chart('bar', lab(d.labels), [{ name: 'Mo envoyés par jour', values: d.mb }]))),
        h('div', { class: 'st-two' }, cardN('Types de blocs les plus utilisés', 'Nombre de blocs de chaque type dans tout l’espace (texte, titre, liste, tableau…).', d.blocks.length ? chart('hbar', d.blocks.map((b) => b[0]), [{ name: 'Nombre de blocs', values: d.blocks.map((b) => b[1]) }]) : h('p', { class: 'muted' }, 'Aucun bloc.')),
          cardN('Pages les plus retravaillées', 'Pages avec le plus de versions enregistrées sur la période.', rank(d.edited.map((p) => [`${p.icon && p.icon.length < 6 ? `${p.icon} ` : ''}${p.title}`, `${p.n} versions`])))),
      ];
    } },
  { key: 'updates', icon: 'refresh-cw', title: 'Mises à jour', blurb: 'Déploiements, réussite, durée',
    tile: (d) => `${d.kpis.total} mise${d.kpis.total > 1 ? 's' : ''} à jour sur 30 jours${d.kpis.successRate != null ? ` · ${d.kpis.successRate} % réussies` : ''}`,
    page(d) {
      const k = d.kpis;
      return [
        h('div', { class: 'st-kpis' }, kpi('refresh-cw', nf(k.total), 'mises à jour', `${nf(k.allTime)} depuis le début`, HOW.upd), kpi('check', k.successRate == null ? '—' : `${k.successRate} %`, 'réussies', `${k.ok} réussies · ${k.failed} échecs`, HOW.rate),
          kpi('timer', dur(k.avgSeconds), 'durée moyenne', `de ${dur(k.fastest)} à ${dur(k.slowest)}`, HOW.avgdur), kpi('hourglass', dur(k.totalSeconds), 'passées à mettre à jour', 'cumulé sur la période', HOW.totdur),
          kpi('rocket', k.last ? new Date(k.last.requested_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '—', 'dernière mise à jour', k.last ? `${k.last.app === 'pdm' ? 'PDM' : 'DeepWell'} · ${k.last.status === 'done' ? 'réussie' : k.last.status === 'failed' ? 'échec' : k.last.status}` : 'aucune pour l’instant', HOW.last)),
        cardN('Mises à jour par jour', 'Barres : mises à jour réussies (bleu) et échouées (rouge) chaque jour, DeepWell et PDM confondus.', chart('bar', lab(d.labels), [{ name: 'Réussies', values: d.ok }, { name: 'Échecs', values: d.ko }])),
        h('div', { class: 'st-two' }, cardN('Type de mise à jour', 'Répartition des mises à jour de la période : déploiement simple, reconstruction ou retour arrière.', k.total ? chart('donut', d.byAction.map((x) => x[0]), [{ name: 'Mises à jour', values: d.byAction.map((x) => x[1]) }]) : h('p', { class: 'muted' }, 'Aucune mise à jour sur la période.')),
          cardN('Quelle appli ?', 'Répartition des mises à jour de la période entre DeepWell et PDM.', k.total ? chart('donut', d.byApp.map((x) => x[0]), [{ name: 'Mises à jour', values: d.byApp.map((x) => x[1]) }]) : h('p', { class: 'muted' }, 'Aucune mise à jour sur la période.'))),
      ];
    } },
  { key: 'pdm', icon: 'pen-line', title: 'PDM', blurb: 'Documents ouverts et annotés',
    tile: (d) => (d.linked ? `${nf(d.totals.annotated)} document${d.totals.annotated > 1 ? 's' : ''} annoté${d.totals.annotated > 1 ? 's' : ''} · ${nf(d.totals.annotations)} annotations` : 'PDM pas encore relié'),
    page(d) {
      const k = d.kpis, t = d.totals;
      return [
        d.linked ? null : h('p', { class: 'form-err' }, 'PDM n’est pas relié à DeepWell (Réglages → Google Drive → PDM) : aucune statistique ne peut arriver.'),
        t.since ? null : h('p', { class: 'muted' }, 'Les compteurs arrivent dès que PDM, mis à jour, enregistre un document : rien de plus à faire. PDM n’envoie jamais le nom ni le contenu d’un document, seulement un code court, le type d’action et un nombre.'),
        h('div', { class: 'st-kpis' }, kpi('check-check', nf(t.annotated), 'documents annotés', `${nf(k.annotatedPeriod)} sur la période`, HOW.annotated), kpi('highlighter', nf(t.annotations), 'annotations posées', 'surlignages, notes, textes, formes', HOW.annotations), kpi('folder-open', nf(k.opens), 'ouvertures', `${nf(t.docs)} documents différents`, HOW.opens),
          kpi('file-plus', nf(k.adds), 'documents ajoutés', null, HOW.adds), kpi('download', nf(k.downloads), 'téléchargements', `${nf(t.downloads)} depuis le début`, HOW.dl)),
        cardN('Activité par jour', 'Ouvertures de documents (bleu) et enregistrements (rouge) reçus de PDM chaque jour. Les enregistrements sont regroupés : au plus un toutes les 2 minutes par document.', chart('bar', lab(d.labels), [{ name: 'Ouvertures', values: d.opens }, { name: 'Enregistrements', values: d.saves }])),
        h('div', { class: 'st-two' }, cardN('Documents annotés par jour', 'Nombre de documents différents enregistrés avec au moins une annotation ce jour-là.', chart('bar', lab(d.labels), [{ name: 'Documents annotés', values: d.annotated }])), cardN('Documents les plus annotés', 'Nombre d’éléments annotés par document (leur nom n’est jamais transmis : ils sont numérotés).', rank(d.top.map((x) => [x.label, `${x.n} annotations`])))),
      ].filter(Boolean);
    } },
  { key: 'ai', icon: 'sparkles', title: 'Impact de l’IA', blurb: 'Temps économisé, énergie, CO₂, eau (estimations)',
    tile: (d) => `≈ ${hrs(d.totals.hoursSaved)} économisées · ${nf(d.totals.energyKwh, 1)} kWh`,
    page(d, days, ctx) {
      const t = d.totals, co2km = (t.co2kg * 1000) / 107, bottles = t.waterL / 0.5, TN = { nouveautes: 'Nouveautés', ameliorations: 'Améliorations', corrections: 'Corrections' };
      const inp = (g, k, w = 70) => h('input', { class: 'input st-in', type: 'number', min: '0', step: 'any', value: String(g == null ? d.coeffs[k] : d.coeffs[g][k]), 'data-g': g || '', 'data-k': k, style: `width:${w}px` });
      const form = h('form', { class: 'st-coef', onsubmit: async (e) => {
        e.preventDefault(); const body = { humanH: {}, aiH: {}, energyWh: {} };
        e.target.querySelectorAll('input').forEach((i) => { const v = Number(i.value); if (i.dataset.g) body[i.dataset.g][i.dataset.k] = v; else body[i.dataset.k] = v; });
        try { await api.put('/api/stats/ai/coeffs', body); toast('Hypothèses enregistrées'); ctx.reload(); } catch (er) { toast(er.message, 'error'); }
      } },
      h('table', { class: 'plain' }, h('thead', {}, h('tr', {}, h('th', {}, 'Par entrée des notes de version'), h('th', {}, 'Heures d’un développeur seul'), h('th', {}, 'Heures avec l’IA'), h('th', {}, 'Énergie de l’IA (Wh)'))),
        h('tbody', {}, Object.keys(TN).map((k) => h('tr', {}, h('td', {}, TN[k]), h('td', {}, inp('humanH', k)), h('td', {}, inp('aiH', k)), h('td', {}, inp('energyWh', k)))))),
      h('div', { class: 'st-coef-row' }, h('label', {}, 'CO₂ (g par kWh) ', inp(null, 'gridGPerKwh', 80)), h('label', {}, 'Eau (L par kWh) ', inp(null, 'waterLPerKwh', 80)), h('label', {}, 'Minutes gagnées par mise à jour ', inp(null, 'deployMin', 80))),
      h('div', { class: 'dp-actions' }, h('button', { class: 'btn primary', type: 'submit' }, 'Enregistrer les hypothèses'),
        h('button', { class: 'btn', type: 'button', title: 'Remplit « Heures avec l’IA » pour que l’IA fasse gagner 56 % du temps (étude contrôlée GitHub Copilot), au lieu de ~93 % par défaut. Tu dois ensuite enregistrer.', onclick: (e) => { const f = e.target.closest('form'); for (const k of Object.keys(TN)) { const hh = f.querySelector(`input[data-g="humanH"][data-k="${k}"]`), ai = f.querySelector(`input[data-g="aiH"][data-k="${k}"]`); ai.value = String(Math.round(Number(hh.value) * 0.442 * 100) / 100); } toast('Valeurs prudentes remplies : clique sur « Enregistrer les hypothèses »'); } }, 'Hypothèse prudente (−56 %)'),
        h('button', { class: 'btn', type: 'button', onclick: async () => { try { await api.put('/api/stats/ai/coeffs', {}); toast('Valeurs par défaut rétablies'); ctx.reload(); } catch (er) { toast(er.message, 'error'); } } }, 'Valeurs par défaut')));
      return [
        h('div', { class: 'st-clair' }, h('b', {}, 'En clair : '), `depuis la création du site (il y a ${d.daysSinceStart} jours), l’IA t’a fait gagner environ ${hrs(t.hoursSaved)} de travail (≈ ${nf(t.hoursSaved / 8, 0)} journées de 8 h), soit ${nf(t.perDay, 1)} h par jour en moyenne. Pour cela elle aurait consommé environ ${nf(t.energyKwh, 1)} kWh, ${nf(t.co2kg, 1)} kg de CO₂ et ${nf(t.waterL, 0)} L d’eau.`),
        h('p', { class: 'st-warn small' }, 'Ce sont des ESTIMATIONS, pas des mesures : DeepWell ne peut pas savoir ce que l’IA consomme réellement. Les chiffres viennent des notes de version (une entrée = un travail fait avec l’IA) et des hypothèses modifiables en bas de page ; change-les pour coller à ta réalité.'),
        h('div', { class: 'st-kpis' }, kpi('sparkles', hrs(t.hoursSaved), 'de travail économisées', `≈ ${nf(t.hoursSaved / 8, 1)} journées de 8 h`, HOW.saved), kpi('trending-up', `${nf(t.perDay, 2)} h`, 'économisées par jour en moyenne', `depuis la création (${d.daysSinceStart} jours)`, HOW.perDayAi),
          kpi('gauge', `${nf(t.perItem, 1)} h`, 'économisées par entrée', `${nf(t.items)} entrées · ${nf(t.deploys)} mises à jour`, HOW.perItem), kpi('zap', `${nf(t.energyKwh, 2)} kWh`, 'consommés par l’IA (estim.)', `${nf(t.energyKwh * 1000)} Wh`, HOW.energy),
          kpi('cloud', `${nf(t.co2kg, 2)} kg`, 'de CO₂ (estim.)', `≈ ${nf(co2km, 1)} km en voiture`, HOW.co2), kpi('droplet', `${nf(t.waterL, 1)} L`, 'd’eau (estim.)', `≈ ${nf(bottles, 0)} bouteilles de 50 cl`, HOW.water),
          kpi('leaf', t.hoursPerKwh == null ? '—' : `${nf(t.hoursPerKwh)} h`, 'économisées par kWh', 'rendement de l’IA', HOW.ratio)),
        cardN('Temps économisé cumulé', 'Chaque point = toutes les heures économisées depuis la création du site, additionnées jusqu’à ce jour. La courbe ne peut que monter : plus elle monte vite, plus tu as publié de choses ce jour-là. Axe vertical = heures cumulées.', chart('area', lab(d.labels), [{ name: 'Heures économisées (cumul)', values: d.cumHours }])),
        h('h3', { class: 'st-h3' }, 'Les moyennes évolutives, expliquées'),
        h('p', { class: 'st-how-to' }, 'Une « moyenne évolutive » est une moyenne qui se recalcule chaque jour avec tout ce qui s’est passé jusque-là. Voici trois façons de la regarder ; chaque courbe est sur sa propre échelle pour qu’on la lise facilement.'),
        cardA('1. Combien d’heures gagnées par jour, en moyenne ?', `Chaque point = total des heures économisées jusqu’à ce jour ÷ nombre de jours depuis la création du site. La courbe monte les jours où tu publies beaucoup, et redescend doucement les jours calmes. Au début elle bouge beaucoup (peu de jours), puis elle se stabilise. Dernier point : ${nf(d.avgPerDay.at(-1), 2)} h par jour.`, chart('line', lab(d.labels), [{ name: 'Heures gagnées par jour (moyenne depuis la création)', values: d.avgPerDay }], { integer: false })),
        cardA('2. Combien d’heures gagnées par travail réalisé ?', `Chaque point = total des heures économisées ÷ nombre d’entrées réalisées jusque-là. Haut = plutôt de gros travaux (nouveautés), bas = plutôt de petites corrections. Dernier point : ${nf(d.avgPerItem.at(-1), 2)} h par entrée.`, chart('line', lab(d.labels), [{ name: 'Heures gagnées par entrée (moyenne)', values: d.avgPerItem }])),
        cardA('3. Et en ce moment ? (7 derniers jours)', `Chaque point = heures économisées pendant les 7 derniers jours ÷ 7. Elle montre le rythme récent, sans le poids du passé : si elle est au-dessus de la courbe 1, tu vas plus vite qu’avant ; en dessous, tu ralentis. Dernier point : ${nf(d.rolling7.at(-1), 2)} h par jour.`, chart('line', lab(d.labels), [{ name: 'Heures gagnées par jour (7 derniers jours)', values: d.rolling7 }])),
        h('div', { class: 'st-two' }, cardN('Temps économisé par jour', 'Heures économisées le jour même (entrées publiées ce jour-là et mises à jour lancées).', chart('bar', lab(d.labels), [{ name: 'Heures économisées', values: d.hours }])),
          cardN('Entrées réalisées par jour', 'Nombre d’entrées des notes de version (nouveautés, améliorations, corrections) datées de ce jour.', chart('bar', lab(d.labels), [{ name: 'Entrées', values: d.items }]))),
        h('div', { class: 'st-two' }, cardN('Énergie estimée par jour', 'Wh consommés par l’IA le jour même (entrées × énergie par entrée).', chart('bar', lab(d.labels), [{ name: 'Énergie (Wh)', values: d.energyWh }])),
          cardN('CO₂ estimé par jour', 'Grammes de CO₂ : énergie du jour × facteur du réseau électrique.', chart('bar', lab(d.labels), [{ name: 'CO₂ (g)', values: d.co2g }]))),
        cardN('Eau estimée par jour', 'Litres d’eau : énergie du jour × litres par kWh.', chart('bar', lab(d.labels), [{ name: 'Eau (L)', values: d.waterL }])),
        h('div', { class: 'st-two' }, cardN('Type d’entrées', 'Répartition de toutes les entrées depuis le début.', chart('donut', d.byType.map((x) => TN[x[0]]), [{ name: 'Entrées', values: d.byType.map((x) => x[1]) }])),
          cardN('Quelle appli ?', d.pdmIncluded ? 'Entrées par application, depuis le début.' : 'PDM n’a pas pu être lu sur GitHub : seules les entrées de DeepWell sont comptées pour l’instant.', chart('donut', d.byApp.map((x) => x[0]), [{ name: 'Entrées', values: d.byApp.map((x) => x[1]) }]))),
        cardA('Sources et fiabilité de chaque estimation', 'Ce qui est publié par des sources externes et ce qui est mon hypothèse. Plus la mention est « hypothèse », moins le chiffre est solide.', sourcesTable()),
        cardN('Hypothèses de calcul (modifiables)', 'Tout part de ces valeurs : change-les puis enregistre, les chiffres se recalculent.', form),
      ];
    } },
  { key: 'absences', icon: 'users', title: 'Absences des profs', blurb: 'Toute l’école, un jour = une absence',
    tile: (d) => (d.kpis.since ? `${nf(d.kpis.total)} absence${d.kpis.total > 1 ? 's' : ''} · ${nf(d.kpis.mine)} pour ta classe` : 'Pas encore de données'),
    page(d) {
      const k = d.kpis;
      return [
        h('p', { class: 'muted small' }, k.since ? `Les chiffres commencent le ${fullDay(k.since)} (début de la lecture du tableau de l’école). Un professeur absent une journée compte pour UNE absence, quel que soit le nombre de classes concernées. Le nom du professeur est déduit de la ligne : à vérifier quand il y aura de vraies absences.` : 'Aucune absence enregistrée pour le moment : le tableau de l’école est lu pendant les jours de cours et les chiffres apparaîtront ici dès qu’il y aura des absences.'),
        h('div', { class: 'st-kpis' }, kpi('users', nf(k.total), 'absences', 'tous les professeurs', ''), kpi('graduation-cap', nf(k.mine), 'touchent ta classe', null, ''), kpi('calendar-days', nf(k.daysWithAbsences), 'jours avec absences', `${nf(k.avg, 1)} en moyenne ces jours-là`, ''), kpi('trophy', k.record ? nf(k.record.n) : '—', 'record sur un jour', k.record ? longDay(k.record.day) : null, '')),
        cardN('Absences par jour', 'Barres : professeurs différents absents ce jour-là (bleu) et, parmi eux, ceux qui touchent ta classe (rouge).', chart('bar', lab(d.labels), [{ name: 'Absences (tous les professeurs)', values: d.perDay }, { name: 'Touchent ta classe', values: d.mine }])),
        h('div', { class: 'st-two' }, cardN('Quel jour de la semaine ?', 'Moyenne d’absences par jour de la semaine, sur les jours où il y en a eu.', chart('bar', d.weekdays, [{ name: 'Absences en moyenne', values: d.weekdayAvg }])),
          cardN('Les plus souvent absents', 'Les 10 professeurs avec le plus de jours d’absence sur la période (dont combien touchent ta classe).', rank(d.profs.map((p) => [p.name, `${p.n} jour${p.n > 1 ? 's' : ''}${p.mine ? ` · ${p.mine} pour toi` : ''}`])))),
      ];
    } },
  { key: 'system', icon: 'server', title: 'Système', blurb: 'Espace, sauvegardes, comptes',
    tile: (d) => `${bytes(d.sizes.reduce((a, s) => a + s[1], 0))} utilisés · ${d.counts.users} compte${d.counts.users > 1 ? 's' : ''}`,
    page(d) {
      return [
        h('div', { class: 'st-kpis' }, kpi('users', nf(d.counts.users), 'comptes', null, HOW.users), kpi('key-round', nf(d.counts.sessions), 'sessions ouvertes', null, HOW.users), kpi('link', nf(d.counts.links), 'liens publics', `${nf(d.counts.tracked)} liens suivis · ${nf(d.counts.clicks)} clics`, HOW.links),
          kpi('hard-drive', nf(d.backups.count), 'sauvegardes', `${bytes(d.backups.size)} · ${d.backups.not_on_drive} pas sur Drive`, HOW.backups), kpi('power', `${nf(d.uptimeSeconds / 3600, 1)} h`, 'serveur démarré depuis', d.node, HOW.uptime), d.disk ? kpi('hard-drive', bytes(d.disk.free), 'libres sur le disque', `sur ${bytes(d.disk.total)}`, HOW.disk) : null),
        cardN('Où part la place', 'Poids de chaque élément sur le disque (base de données, fichiers, sauvegardes…).', chart('donut', d.sizes.map((s) => s[0]), [{ name: 'Octets utilisés', values: d.sizes.map((s) => s[1]) }])),
      ];
    } },
];

/** Moments forts : records et petites phrases, calculés à partir des autres thèmes (30 derniers jours). */
function highlights(all) {
  const u = all.usage, c = all.content, out = [];
  if (u.kpis.record) out.push(['trophy', 'Jour record', `${longDay(u.kpis.record.day)} : ${hrs(u.kpis.record.hours)} sur DeepWell`]);
  if (u.kpis.streak.best) out.push(['flame', 'Plus longue série', `${u.kpis.streak.best} jour${u.kpis.streak.best > 1 ? 's' : ''} de suite (en cours : ${u.kpis.streak.current})`]);
  const peak = u.byHour.indexOf(Math.max(...u.byHour)); if (u.kpis.hours > 0) out.push(['sun', 'Heure de pointe', `${peak} h — ${peak < 5 ? 'oiseau de nuit' : peak < 9 ? 'lève-tôt' : peak < 18 ? 'plutôt en journée' : 'plutôt en soirée'}`]);
  if (u.kpis.hours > 0) out.push(['film', 'En équivalent', `${nf(u.kpis.hours / 2, 1)} film${u.kpis.hours >= 4 ? 's' : ''} de 2 h passés sur DeepWell ce mois-ci`]);
  if (c.totals.words) out.push(['book-open', 'Tu as écrit', `≈ ${nf(c.totals.words)} mots, soit ${nf(c.totals.words / 80000, 1)} roman${c.totals.words >= 160000 ? 's' : ''}`]);
  const bestPage = c.created.indexOf(Math.max(...c.created)); if (Math.max(...c.created) > 1) out.push(['file-plus', 'Plus gros jour de création', `${longDay(c.labels[bestPage])} : ${Math.max(...c.created)} pages`]);
  if (c.edited[0]) out.push(['pencil', 'Page la plus retravaillée', `« ${c.edited[0].title} » : ${c.edited[0].n} versions`]);
  if (all.updates.kpis.total) out.push(['rocket', 'Mises à jour', `${all.updates.kpis.total} ce mois-ci${all.updates.kpis.avgSeconds ? `, ${dur(all.updates.kpis.avgSeconds)} en moyenne` : ''}`]);
  if (all.ai?.totals.hoursSaved) out.push(['sparkles', 'Avec l’IA', `≈ ${hrs(all.ai.totals.hoursSaved)} de travail économisées pour ${nf(all.ai.totals.energyKwh, 1)} kWh (estimation)`]);
  if (all.pdm.totals.annotated) out.push(['highlighter', 'Côté PDM', `${nf(all.pdm.totals.annotated)} documents annotés, ${nf(all.pdm.totals.annotations)} annotations`]);
  return out;
}

export async function tabStats(p, { section }) {
  const root = h('div', { class: 'stats-root' }); p.append(root);
  const gone = () => !root.isConnected;
  let days = 30, theme = null, cache = {}, explain = (() => { try { return localStorage.getItem('dw_st_explain') !== '0'; } catch { return true; } })();
  root.classList.toggle('st-explain', explain);
  const get = async (key) => { try { return (cache[`${key}:${days}`] ||= await api.get(`/api/stats/${key}?days=${key === 'system' ? 1 : days}&tz=${tz()}`)); } catch (e) { toast(e.message, 'error'); return null; } };

  async function home() {
    theme = null; root.replaceChildren(section('Statistiques', 'Choisis un thème. Tout est calculé à partir de ce que DeepWell enregistre déjà ; rien de plus n’est collecté sur les personnes.', h('p', { class: 'muted' }, 'Chargement…')));
    days = 30; const data = await Promise.all(THEMES.map((t) => get(t.key))); if (gone()) return;
    const all = Object.fromEntries(THEMES.map((t, i) => [t.key, data[i]]));
    const grid = h('div', { class: 'st-grid', role: 'list' }, THEMES.map((t, i) => h('button', { class: 'st-tile', role: 'listitem', onclick: () => open(t.key) },
      h('span', { class: 'st-tile-ico' }, vi(t.icon, 26)), h('b', {}, t.title), h('span', { class: 'muted small' }, t.blurb), h('span', { class: 'st-tile-sum' }, data[i] ? t.tile(data[i]) : '—'))));
    const hl = all.usage && all.content && all.updates && all.pdm ? highlights(all) : [];
    root.replaceChildren(section('Statistiques', 'Choisis un thème. Tout est calculé à partir de ce que DeepWell enregistre déjà ; rien de plus n’est collecté sur les personnes.', grid),
      hl.length ? section('Moments forts', 'Tes records et quelques chiffres amusants (30 derniers jours).', h('div', { class: 'st-hl' }, hl.map(([ic, t, v]) => h('div', { class: 'st-hl-item' }, vi(ic, 18), h('div', {}, h('b', {}, t), h('div', { class: 'muted small' }, v)))))) : null);
  }
  async function open(key) {
    theme = THEMES.find((t) => t.key === key);
    const bar = h('div', { class: 'st-bar' }, h('button', { class: 'btn small', onclick: home }, vi('layout-grid', 14), ' Tous les thèmes'), h('b', { class: 'st-title' }, vi(theme.icon, 16), ` ${theme.title}`),
      h('button', { class: 'btn small', 'aria-pressed': String(explain), onclick: (e) => { explain = !explain; try { localStorage.setItem('dw_st_explain', explain ? '1' : '0'); } catch {} root.classList.toggle('st-explain', explain); e.currentTarget.setAttribute('aria-pressed', String(explain)); } }, vi('info', 14), ' Explications'),
      key === 'system' ? null : h('span', { class: 'st-periods' }, PERIODS.map(([n, l]) => h('button', { class: `rel-chip ${n === days ? 'on' : ''}`, onclick: () => { days = n; open(key); } }, l))));
    root.replaceChildren(bar, h('p', { class: 'muted' }, 'Chargement…'));
    const d = await get(key); if (gone() || theme?.key !== key) return;
    try { root.replaceChildren(bar, ...(d ? [key === 'system' ? null : period(d), ...theme.page(d, PERIODS.find((x) => x[0] === days)?.[1] || `${days} jours`, { reload: () => { cache = {}; open(key); } })].filter(Boolean) : [h('p', { class: 'form-err' }, 'Statistiques indisponibles pour le moment.')])); }
    catch (e) { root.replaceChildren(bar, h('p', { class: 'form-err' }, `Affichage impossible : ${e.message}`)); }
  }
  home();
}
