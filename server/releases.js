/**
 * Notes de version : source unique de l'historique affiché dans l'application (Notes de version).
 * RÈGLE : une seule mise à jour PAR JOUR. Plusieurs modifications le même jour = même entrée (en tête) et une seule
 * incrémentation de version dans package.json, sauf demande contraire de l'utilisateur. Nouvelle entrée = nouveau jour.
 * Catégories : nouveautes, ameliorations, corrections. `date` : AAAA-MM-JJ (null si non renseignée).
 */
export const RELEASES = [
  {
    version: '3.2.2', date: '2026-12-23',
    nouveautes: [
      'Formules mathématiques : écriture rapide, comme sur papier (a/b, x^2, x_i, sqrt(x), alpha, <=, ->, sum_(i=1)^n, mat(1,2;3,4), cases(…), "texte"). Le LaTeX reste accepté et peut être mélangé. Aperçu en direct, parenthèses automatiques, Tab pour sortir d’une parenthèse, suggestions pendant la frappe (lettres grecques, fonctions), signalement des erreurs de syntaxe.',
      'Formules : panneau flottant discret (bouton Σ ou Alt+M) avec symboles par thème, modèles de formules (algèbre, géométrie, analyse, sciences, statistiques) et aide-mémoire ; bouton pour copier le LaTeX.',
      'Formules : « $$ » puis espace crée un bloc équation ; Entrée passe à la ligne suivante, Maj+Entrée ajoute une équation dessous, Retour arrière dans une formule vide revient au texte ; « $x^2/3$ » dans un texte devient une formule en ligne, modifiable d’un clic.',
      'Réglages › Serveur : historique du serveur sur 7 jours (processeur, mémoire, disque, réactivité, temps de réponse, erreurs, tâches en échec) avec des courbes sur 1 h, 6 h, 24 h ou 7 jours, et liste des incidents récents. Chaque alerte a maintenant sa fiche : cause probable (par exemple « un autre programme de la machine consomme le processeur », routes en erreur, poids des dossiers sur le disque, adresses des connexions échouées), chiffres au moment du problème et courbes de la période. La notification ouvre directement cette fiche.',
      'Terminologie : les définitions peuvent contenir des liens (« [texte](adresse) », par exemple vers un document d’introduction) ; un clic sur la pastille d’un terme ouvre sa fiche avec les liens cliquables. Nouvelle option « Pas de remplacement automatique » pour un terme courant qui doit rester proposé par « // » sans être remplacé tout seul. De nouvelles catégories et de nouveaux termes sont ajoutés une seule fois à la mise à jour, sans jamais modifier ceux déjà personnalisés.',
      'Réglages › Terminologie : le menu « // » devient entièrement personnalisable. Catégories (nom, couleur, pastille pleine ou en pointillés, ordre), termes (nom, catégorie, définition affichée au survol, synonymes, préfixe comme « Hypota- »), ajout, modification, duplication, réordonnancement, recherche, compteur d’utilisations par terme, export et import (fusion ou remplacement) en fichier, retour à la liste d’origine. Tout le monde peut consulter la liste ; l’administrateur la modifie. Les pages ne retiennent que le terme : le renommer, le recolorer ou changer sa définition met toutes les pages à jour ; supprimer un terme déjà utilisé propose de le remplacer par un autre ou de le convertir en texte simple.',
      'Menu « // » : les termes affichent leur catégorie et leur couleur, se retrouvent aussi par leurs synonymes, et « Hypota-… » (ou tout autre préfixe) propose directement la combinaison. Le remplacement automatique des mots par leurs pastilles passe dans Réglages › Terminologie et ne demande plus le mode développeur.',
      'P.CM.S. : un jour sans cours (week-end, congés) affiche maintenant une vraie journée : lever et coucher du soleil avec la durée du jour, une bande heure par heure de 6 h à 22 h (niveau, température, pluie), les plages de pluie, neige ou orage avec leur quantité, les températures mini et maxi avec l’heure, le ressenti, le ciel, les rafales, l’indice UV, le brouillard, le gel, le vent fort et le meilleur créneau. La journée est découpée en 4 périodes (matin, midi, après-midi, soirée) évaluées chacune séparément.',
      'Notifications : la cloche de la barre latérale ouvre maintenant une page « Notifications » qui garde tout ce que DeepWell a envoyé (absences, P.CM.S., alertes serveur, informations), classé par jour, avec les non lues en évidence. Un clic sur une notification ouvre la page à l’origine (page des absences, page P.CM.S., état du serveur, statistiques) et la marque comme lue ; « Tout marquer comme lu » et « Tout effacer » sont disponibles. Les notifications des 90 derniers jours (200 au plus) sont conservées.',
      'Page « Absences des professeurs » (administrateur) : la commande de console « /absences » transforme la page ouverte en tableau des absences (comme la page P.CM.S.) ; « /absences off » la remet normale et « /absences fenetre » ouvre l’ancienne fenêtre. La fenêtre reste accessible avec « /absences fenetre ».',
      'Absences des professeurs : historique de toutes les absences enregistrées (60 derniers jours), jour par jour et par professeur (« Historique de toutes les absences »).',
      'Réglages › Icônes : liste de toutes les icônes (importées, images envoyées, icônes DeepWell utilisées) avec recherche ; téléchargement une par une en SVG ou PNG, renommer, garder une copie colorée, retirer, et tout télécharger en ZIP (aussi accessible depuis le sélecteur d’icônes).',
      'Absences des professeurs (administrateur) : DeepWell lit la page d’informations du jour d’un site scolaire (adresse et classe suivie réglables ; une seule lecture toutes les 15 min, seulement les jours d’école de 6 h 30 à 18 h 30, rien n’est enregistré tant que la page ne change pas). Cloche avec pastille dans la barre latérale, message à l’ouverture, fenêtre avec la ligne exacte, ses mentions, ce qui disparaît en cours de journée et l’état actuel de la page. Si le site ne répond plus ou change de forme, une alerte le signale. Notification à l’annonce d’une absence concernant la classe suivie, puis rappel le matin même à partir de 7 h (seulement pour les absences du jour dont l’annonce n’a pas déjà été notifiée ce jour-là).',
      'Application installable (Android, Chromebook, ordinateur : menu ⋮ de Chrome → « Installer DeepWell ») avec notifications même fermée : bouton « Activer sur cet appareil » dans la fenêtre des absences, avec essai et liste des appareils. Les nouvelles absences sont groupées en une notification ; un clic ouvre la fenêtre des absences. L’icône de l’application et des notifications est celle choisie dans Réglages → Apparence.',
      'P.CM.S. : notification chaque matin à 7 h, les jours de cours, avec la météo de l’aller et du retour (couleur, température, pluie, vent, gel, raison principale). Réglages de la page : case pour l’activer ou la couper, et bouton « Envoyer un essai maintenant ». Les notifications doivent être activées sur l’appareil.',
      'Alertes serveur par notification : disque presque plein, serveur lent ou en erreurs, sauvegarde trop ancienne, redémarrage inattendu, mémoire saturée, tâches en échec, connexions échouées à répétition. Une notification à l’apparition du problème, une au rétablissement, un rappel après 24 h s’il persiste.',
      'Informations d’utilisation par notification : un récapitulatif hebdomadaire le vendredi en fin d’après-midi, et au plus 2 informations supplémentaires par semaine, uniquement quand une valeur s’écarte nettement des habitudes d’utilisation.',
      'Statistiques : nouveau thème « Absences des profs » (toute l’école ; un professeur absent un jour compte pour une absence, même s’il est concerné par plusieurs classes).',
      'Heures calmes : aucune notification avant 7 h un jour de cours ; elles sont retenues et envoyées à 7 h. Seules les annonces de changement d’horaire de la classe suivie sont envoyées immédiatement.',
      'Téléphone : bouton dans le pied de la barre latérale pour les outils avancés, adaptés à l’écran du téléphone ; zones de toucher plus grandes, encoche et clavier pris en compte, tableaux défilants, fenêtres et menus mieux ajustés.',
      'Zones de censure : les anciens « REDACTED » et le surlignage noir ne font plus qu’un. Le texte caché est chiffré sur le serveur (il n’apparaît plus ni dans la page, ni dans la recherche, ni dans l’historique) et seul son créateur peut le lire, par double-clic. Le créateur a aussi un clic droit : voir, modifier le texte, retirer la censure, supprimer. Pour en créer une : sélectionne du texte puis le bouton noir de la barre, ou tape « / » puis « censure ». Toutes les anciennes zones REDACTED sont converties automatiquement (une sauvegarde est faite juste avant).',
    ],
    ameliorations: [
      'Interface : refonte épurée dans l’identité Notion — arrondis plus doux, ombres légères sans transparence, barre latérale plus aérée, fenêtres, menus et champs harmonisés. Les Réglages deviennent une carte flottante avec navigation à gauche et sections en cartes (en colonne simple sur téléphone).',
      'Performances : la localisation des adresses IP consomme beaucoup moins de mémoire (bases libérées après 5 min d’inactivité, ancienne base de secours de 110 Mo retirée : l’application et son image sont plus légères). Mises à jour : le choix « simple / sans cache » ne retombe plus systématiquement sur la reconstruction complète quand l’API GitHub refuse (limite d’appels) ; le journal d’un déploiement indique maintenant charge, mémoire, disque et durée.',
      'Exports : les formules sont toujours dessinées avant l’impression en PDF (y compris celles dans une ligne de texte), et l’export Markdown les écrit en LaTeX complet.',
      'Sécurité : politique de sécurité des contenus (CSP) et nouveaux en-têtes de protection (Permissions-Policy, HSTS en HTTPS) : seuls les scripts de DeepWell peuvent s’exécuter, un contenu injecté ne peut ni s’exécuter ni envoyer de données ailleurs. Les images, vidéos et intégrations (YouTube, Vimeo, Drive, pages https) fonctionnent comme avant.',
      'Sécurité : connexion limitée par adresse (40 échecs en 15 min, tous comptes confondus) en plus de la limite par compte ; changement de mot de passe et inscriptions limités aussi ; longueur des mots de passe bornée ; un e-mail inconnu coûte le même temps qu’un e-mail connu.',
      'Sécurité : bibliothèques ZIP et de localisation mises à jour (failles connues corrigées) ; import d’archives protégé contre les « bombes » ZIP (taille, nombre de fichiers, archives imbriquées) ; seules de vraies adresses IP sont localisées.',
      'Sauvegardes : chaque sauvegarde est relue et vérifiée automatiquement juste après sa création (intégrité de la base) ; le résultat est visible dans « État du serveur », et un problème déclenche l’alerte. Entretien horaire de la base (statistiques des index, journal WAL).',
      'Alertes du serveur : les alertes graves (disque presque plein, erreurs du serveur, sauvegarde absente, redémarrage inattendu) sont envoyées tout de suite, même pendant les heures calmes du matin ; les autres attendent toujours 7 h.',
      'Page Notifications repensée pour le téléphone : cartes plus grandes avec une couleur par catégorie, filtres (toutes, non lues, par catégorie), suppression d’une notification d’un appui sur ✕, et barre « Tout lu / Tout effacer » toujours visible en bas.',
      'Les classes insérées avec « // » (Neutra, Thaumiel…) passent de l’ovale à contour à un petit rectangle arrondi, sans contour, plus sobre.',
      'Page météo des trajets : chaque risque n’apparaît plus qu’une seule fois par période, avec son niveau en couleur ; les messages « plusieurs risques cumulés » sont remplacés par la liste précise des risques concernés. Le détail par lieu ne s’affiche que lorsqu’un lieu est nettement pire que l’autre.',
      'Page météo des trajets : brouillard, nuit et vent évalués de façon moins sévère (la pluie et le gel restent évalués strictement) ; le brouillard indique la visibilité en mètres.',
    ],
    corrections: [
      'Notifications d’alerte du serveur : elles ouvraient un onglet inexistant (le profil) au lieu de la page Serveur.',
      'Alerte « Sauvegarde trop ancienne » : la date de la dernière sauvegarde est maintenant la plus récente de toutes (une sauvegarde « avant déploiement » ancienne n’est plus prise à tort pour la dernière). Si une sauvegarde échoue vraiment, la cause est affichée dans l’alerte et en haut de la page Sauvegardes. Un sous-dossier dans les fichiers téléversés ne fait plus échouer la sauvegarde.',
      'Synchronisation Google Agenda : une page dont la date est refusée par Google (date impossible, heure invalide, fin avant le début) ne bloque plus les autres pages ; elle est ignorée au lieu de faire échouer la synchronisation en boucle. Les anciens échecs disparaissent une fois la synchronisation rétablie.',
      'Réglages Google Agenda : les pages qui ne peuvent pas être envoyées (date inexistante, année improbable, refus de Google) sont listées avec leur titre, la date en cause et la raison, avec un lien vers la page.',
      'Page Statut et alerte « tâches en échec » : le type de tâche et la dernière erreur sont maintenant indiqués.',
      'Icône de l’application Android/Chrome : icônes de base redessinées (le « D » était déformé) ; l’icône du site (emoji, icône vectorielle ou image) est dessinée proprement pour l’installation, avec une version adaptée aux formes rondes d’Android ; raccourcis (Absences, Réglages) et identifiant ajoutés au manifeste ; barre de navigation et fond de l’app Android en noir profond (plus de fond orange).',
    ],
  },
  {
    version: '3.2.1', date: '2026-12-18',
    nouveautes: [
      'Page P.CM.S. (Plateforme d’estimation de Condition Météorologique Situationnelle) : une page peut devenir un tableau d’évaluation de la route. Chaque jour de cours (horaire fixe de la semaine : début 8 h 25, fin selon le jour, modifiable ; le journal de classe de PDM reste possible comme source) montre l’aller et le retour avec un code couleur 🟢 favorable · 🟡 prudence · 🟠 risqué · 🔴 déconseillé, calculé d’après la météo du trajet (verglas, gel, pluie, neige, rafales, brouillard, nuit) et les limites du véhicule. La couleur du prochain trajet s’affiche dans l’icône de la page ; en congés scolaires (calendrier de la Fédération Wallonie-Bruxelles), seul le jour même est évalué, avec un bouton pour voir plus de jours. La météo du lieu de départ et de celui d’arrivée est prise en compte (le pire compte). Départ et destination par défaut modifiables (ils s’affichent dans le titre de la page), et un sélecteur change la destination pour la visite en cours sans toucher au défaut. La liste des lieux du menu est modifiable (renommer, retirer, ajouter une ville par recherche). Présentation retravaillée : une carte « prochain trajet » en haut, un bandeau de jours cliquables (couleurs de l’aller et du retour) pour consulter les prévisions des autres jours en un clic, puis le détail aller / retour en pastilles (température, pluie, vent, gel, nuit). Hors des jours de cours (congés scolaires et week-ends), la journée est évaluée dans son ensemble (6 h – 22 h), avec un bouton pour voir plus de jours. Bouton « Trajet personnalisé » : estime les conditions d’un point A à un point B à une date et une heure précises (distance et durée estimées, météo du départ, du milieu et de l’arrivée) et permet d’épingler ce trajet-là ; il est supprimé automatiquement une fois la date dépassée. La météo de la veille est prise en compte (route encore mouillée, eau tombée puis gelée pendant la nuit, plaques de verglas à l’ombre, routes détrempées) et le vent pèse moins dans le verdict : il faut des rafales d’environ 55 km/h pour un niveau « risqué ». Durée du trajet et heures des périodes réglables.',
    ],
    ameliorations: [],
    corrections: [],
  },
  {
    version: '3.2.0', date: '2026-12-13',
    nouveautes: [
      'Calendrier : volet des éléments épinglés à côté de la grille (repliable ; à droite ou à gauche au choix dans « Mon affichage »). Épingle ou désépingle à la main avec la punaise d’un élément, ou automatiquement avec des règles sur les propriétés combinables en « et » / « ou » (ex. Type = Devoir et Matière = Maths). Un élément épinglé reste aussi à sa date ; il quitte le volet quand tu le retires, que sa date est passée ou qu’il ne correspond plus à la règle. Utilisable au tactile.',
      'Saisie rapide du journal de classe (Alt+J), sur n’importe quelle page de DeepWell : tape « ven EN idioms ex 4 ; MATH test » et PDM l’écrit au bon jour, à côté du bon cours, sans ouvrir le document (nécessite PDM à jour et relié). La barre montre le journal utilisé (clique dessus pour en changer) et suit ta couleur d’accent. Un même cours saisi 2 fois le même jour passe à sa 2e heure ; Entrée sur un champ vide recopie le dernier texte sur la 2e heure. Jours : hier, avant-hier, demain, après-demain, +3 / -2, « ven prochain », « mar passé », « lun s+2 ». « /étude ven EN » barre (ou rétablit) un cours annulé, et « /rempli demain » ouvre un tableau pour remplir toute une journée ; « /rempli tout ven » ouvre d’un coup tous les jours encore vides jusqu’à vendredi, en ignorant ceux déjà remplis, même à moitié.',
      'Mode Noël : guirlande lumineuse qui pend en haut de l’écran, neige douce en fond, accent rouge et couleurs d’interface de saison (crème chaud en clair, vert sapin en sombre ; le noir profond reste noir). Il se met tout seul du 1er décembre au 6 janvier ; Réglages → Apparence → Mon affichage pour l’activer, le couper ou garder la guirlande sans neige. Un accent choisi par l’administrateur reste prioritaire, et la neige s’arrête si l’appareil demande moins d’animations.',
      'Nouveau système de mise à jour à distance : un seul bouton « Mettre à jour » (Réglages → Administration → Mises à jour). DeepWell compare la version en ligne et celle de GitHub et choisit tout seul entre un déploiement simple et une reconstruction sans cache (dépendances, Dockerfile ou compose modifiés) ; dans le doute il reconstruit. Le choix et sa raison s’affichent avant et dans le journal. « Forcer une reconstruction » reste disponible.',
      'Bases de données : nouvelle option « Fichiers sur Google Drive » (Réglages de la base). Désactivée par défaut et réglée base par base : une fois activée, chaque entrée de la base a un panneau « Fichiers » (glisser-déposer ou bouton) dont les fichiers sont rangés sur ton Drive dans « DeepWell Fichiers ». La désactiver ne supprime rien.',
      'Nouvelle page Statistiques (Réglages → Administration) : un menu en gaufrier avec cinq thèmes — Utilisation (heures passées, connexions, jours actifs, séries, heure et jour de pointe, appareils), Contenu (pages, bases, modifications, commentaires, fichiers, mots écrits), Mises à jour (réussite, durée), PDM (documents ouverts et annotés) et Système — avec des graphiques, une période au choix (7 jours à 1 an) et des « Moments forts » (records, équivalences amusantes). Période « Depuis le début » disponible, et survol détaillé de chaque valeur d’un graphique (date complète et valeur exacte, aussi au toucher). Nouveau thème « Impact de l’IA » : temps de travail économisé (cumul, moyennes évolutives par jour, par entrée et sur 7 jours), énergie, CO₂ et eau estimés, avec des hypothèses modifiables — ce sont des estimations, pas des mesures. Une carte « Sources et fiabilité » donne, pour chaque estimation, les sources publiées (Google, Electricity Maps, Ember, LBNL, EEA, études sur la productivité des développeurs) et indique clairement ce qui reste une hypothèse ; bouton « Hypothèse prudente » pour un calcul plus sobre. Chaque case et chaque graphique est expliqué (légende des axes, unité, formule des moyennes et totaux) via le bouton « Explications ». Tout est calculé à partir de ce que DeepWell enregistre déjà ; réservé aux administrateurs.',
    ],
    ameliorations: [
      'Mode hors ligne renforcé : toute l’application est gardée sur l’appareil (plus de module qui manque hors connexion) et les entrées d’une base sont préchargées dès que la base est ouverte, ainsi que tes pages récentes et favorites : elles restent lisibles même si tu ne les as jamais ouvertes. Modifier le titre, l’icône, la couverture ou les propriétés d’une entrée hors ligne est gardé sur l’appareil et envoyé tout seul au retour du réseau.',
      'Réseau lent ou instable : si DeepWell ne répond pas en 5 secondes, la copie gardée sur l’appareil s’affiche au lieu d’attendre. Une pastille « Hors ligne » indique l’état et le nombre de modifications en attente. La création d’une nouvelle entrée exige encore le réseau.',
      'Notes de version : champ de recherche (sans accent ni majuscule, plusieurs mots possibles) qui ne garde que les lignes concernées, surligne les mots trouvés et indique le nombre de résultats (Échap pour effacer).',
      'Page Mises à jour : un aperçu des notes de version de la mise à jour disponible s’affiche sous chaque appli avant de lancer la mise à jour (ce qui est nouveau par rapport à la version en ligne, lu sur GitHub).',
      'Pages : un fichier glissé dans la page est maintenant accepté aussi en dehors d’un bloc (marges, bas de page) ; il est ajouté après le dernier bloc.',
    ],
    corrections: [
      'Calendrier : quand le volet des épinglés est ouvert, les éléments gardent leur icône, leur titre (3 lignes, puis coupé) et leurs propriétés, comme dans Notion (avant, les propriétés et l’icône étaient masquées).',
      'Dupliquer une page depuis son lien direct (bloc sous-page) : la copie reçoit maintenant son propre lien juste après l’original, dans la même colonne ; on reste sur la page au lieu d’être envoyé sur la copie.',
      'Recherche (Ctrl K) : un clic droit (ou la touche Menu) sur un résultat ouvre les actions de la page : ouvrir dans un onglet, copier le lien, favoris, renommer, dupliquer, déplacer, mettre à la corbeille… La liste se met à jour après l’action.',
      'Calendrier : le volet des épinglés ne s’ouvre plus tout seul sur un écran étroit (zoom du navigateur), pour laisser la place au calendrier.',
      'Bases scolaires : « Éditer dans PDM » ouvre directement le document dans PDM en te connectant au passage (avant, si PDM demandait la connexion, le document était perdu en route).',
      'Marque-pages, aperçus de lien, intégrations et cartes de fichier : une adresse ou un nom très long ne dépasse plus du cadre de la page (la ligne est coupée avec « … »).',
    ],
  },
  {
    version: '3.1.3', date: '2026-12-12',
    nouveautes: [
      'Statistiques de la page : tableaux au même style que les bases de données (en-têtes, lignes, survol) et case « Ne pas compter mes consultations » pour exclure vos propres visites et clics (choix mémorisé).',
      'Clic droit sur un lien web d’une page : transformer en mention (logo + titre), lien nommé (nom du site), texte brut, texte seul, marque-page ou intégration.',
      'Statistiques de la page → Liens suivis : liste triable (plus récent, plus de clics, plus de visiteurs distincts…) avec clics, visiteurs et dernier clic ; un clic sur un lien détaille chaque passage (quand, qui, comment — clic, Ctrl+clic, molette, appareil —, d’où).',
      'Signalements : « Copier pour Claude » supprime maintenant automatiquement de la liste les signalements copiés (case à cocher pour désactiver).',
      'Couleur du texte et surlignage : petit menu façon Notion (grille de pastilles « A » et de carrés, rappel de la dernière couleur utilisée) au lieu d’une longue liste.',
      'Calendrier d’une base : clic droit sur un élément pour l’ouvrir, le renommer, changer sa date, le dupliquer, le déplacer ou le supprimer.',
      'Base scolaire : sur chaque fichier d’une fiche, nouveau bouton « Déplacer ou copier » vers une autre fiche (chapitre) de la même base ; le fichier est aussi déplacé ou copié dans Google Drive.',
      'Liens web (bloc « Marque-page ») : aperçu façon Notion avec le petit logo du site, le titre de la page, sa description et le nom du site. Les informations sont récupérées une fois par le serveur puis gardées dans le bloc.',
      'Base scolaire : bouton « Vérifier avec Drive » dans les fichiers d’une fiche. Il compare la liste avec le dossier Google Drive, ajoute les fichiers présents sur Drive mais absents de DeepWell, et signale ceux qui sont introuvables ou à la corbeille de Drive (rien n’est supprimé).',
      'Liens web : un lien https collé (ou déjà présent dans une page, quand son texte est l’adresse) s’affiche comme une mention façon Notion — petit logo du site et titre de la page. Les liens vers des pages DeepWell et les liens au texte personnalisé ne changent pas. À la collage, le menu propose « Mention » (par défaut), « Lien simple », texte brut, marque-page ou intégration.',
      'Réglages liés à votre compte : thème, taille du texte, barre latérale, dates… sont enregistrés sur le serveur avec votre compte DeepWell et vous les retrouvez sur n’importe quel appareil (PDM en fait de même).',
    ],
    ameliorations: [
      'Localisation par IP plus fine (base DB-IP, plus de villes que l’ancienne) et nouveau : fournisseur d’accès affiché (Proximus, Telenet, VOO, OVH…), avec la mention « serveur / VPN probable » quand l’adresse est celle d’un centre de données (le lieu n’est alors pas celui de la personne). Le fournisseur est aussi cherchable dans les journaux.',
      'Citations : plus d’espace entre la barre et le texte cité.',
    ],
    corrections: [
      'Statistiques de la page : la fenêtre ne s’affichait pas (elle s’élargissait hors de l’écran dès qu’un lien suivi avait une longue adresse, ne laissant que le fond sombre). Elle reste maintenant dans l’écran, défile à l’intérieur et tronque les longues adresses.',
      'Statistiques de la page : si l’affichage échoue, la fenêtre reste ouverte avec le message d’erreur et un bouton « Réessayer » (au lieu de ne rien montrer) ; un lien suivi en défaut n’empêche plus d’afficher le reste. Icône manquante corrigée dans le menu des pages.',
      'Mention de lien au début d’un bloc : la flèche gauche depuis la droite de la mention passe maintenant devant elle (pour écrire avant) au lieu de sauter au bloc du dessus ; il faut un appui de plus pour monter.',
      'Statistiques de la page : cartes de chiffres lisibles (plus de débordement) et fin du « null » affiché quand personne n’a modifié la page.',
      'Menu de mise en forme du texte sélectionné : il suit maintenant la sélection quand on fait défiler la page (et disparaît si la sélection sort de l’écran).',
      'Un bloc qui commence par un lien : on peut maintenant placer le curseur devant (clic sur le bord gauche du lien, ou à son extrémité droite) pour écrire avant ou après sans ouvrir le lien.',
      'Fiches de base de données : le bouton « Placer dans la page » n’apparaît plus que dans les fiches d’une base scolaire.',
      'Encadrés : l’emoji du cadre n’est plus lu comme du texte par les correcteurs (Antidote, LanguageTool, orthographe du navigateur), qui se trompaient au début de la phrase.',
    ],
  },
  {
    version: '3.1.2', date: '2026-12-07',
    nouveautes: [
      'Liste des raccourcis clavier : touche « ? » (ou « , » sur un clavier AZERTY), ou F1, hors zone de saisie. Les raccourcis sont classés par catégorie (navigation, écriture, blocs, historique).',
      'Texte sélectionné sur plusieurs blocs : nouveau bouton « liste » dans la barre de mise en forme pour les mettre en liste à puces, numérotée (dans l’ordre de la page) ou à cocher, ou les remettre en texte normal. Le menu « Transformer en… » de la sélection de blocs le permettait déjà.',
      'Calendrier d’une base de données : le « + » d’un jour ouvre maintenant la même fenêtre que « Nouvelle carte » du Kanban (titre, modèle, propriétés 1, 2, 3… au choix). Le jour cliqué est déjà rempli.',
    ],
    ameliorations: [],
    corrections: [
      'Addenda : le lien vers un addendum, dans la page du chapitre, gardait parfois l’ancien titre (sans le nom tapé après les deux points) quand on revenait trop vite sur la page parente. Le titre est maintenant enregistré avant de quitter la page.',
    ],
  },
  {
    version: '3.1.1', date: '2026-12-03',
    nouveautes: [
      'Menu « // » : insère une classe (Neutra, Thaumiel, Apollion, Archon, Prima, Hypota-…, etc.) sous forme de petite intégration colorée dont la définition s’affiche au survol. D’autres commandes « // » viendront. Mode développeur : option pour remplacer automatiquement tous les mots de la liste par leur intégration.',
      'Menu « : » façon Discord : tape « :sourire » (ou « :smile: ») pour insérer un emoji standard, classé par pertinence.',
      'Zones REDACTED : la commande /REDACTED crée une zone masquée sans rien derrière. Double-clic pour en voir le contenu ; clic droit → « Verrouiller avec un code… » pour exiger un code. Le fond noir reste visible en mode sombre.',
      'Coller un lien : il devient automatiquement un vrai lien, avec un petit menu façon Notion (lien, texte brut, mention, marque-page, intégration).',
      'Pages verrouillées : note facultative (raison du verrou) affichée sur l’écran du code ; clic droit → « Reverrouiller maintenant » sur une page ouverte ; nouveau réglage (Apparence → Pages verrouillées) pour qu’un code saisi ouvre d’un coup toutes les pages qui ont le même code (désactivé par défaut).',
      'Commentaires : survol du texte commenté = aperçu du commentaire (auteur, nombre de réponses) ; clic = ouvre directement le bon fil. On peut maintenant modifier son commentaire, résoudre / rouvrir une discussion, et les dates sont relatives (« il y a 5 min »). Entrée envoie, Maj + Entrée saute une ligne.',
      'Titres de page : les mentions @ (Maintenant, Aujourd’hui, dates…) fonctionnent aussi dans les titres, y compris dans les modèles ; un clic sur une date du titre permet de la modifier et d’y ajouter une heure.',
      'Réglages → Administration → Mises à jour (propriétaire uniquement) : déployer DeepWell et PDM depuis l’application, avec progression en direct, retour à la version précédente et historique. Avant chaque déploiement, la base est sauvegardée et la sauvegarde est vérifiée (intégrité, nombre de pages) ; sans sauvegarde valide, rien n’est lancé. Installation unique sur le serveur : voir serveur/INSTALLATION-MISES-A-JOUR.md.',
      'Espace disque : tailles (base, fichiers, sauvegardes) dans Mises à jour ; nombre de sauvegardes gardées en local réglable (une sauvegarde n’est supprimée que si elle est déjà sur Drive quand l’envoi Drive est activé) ; copie des fichiers dans les sauvegardes désactivable ; nettoyage des images Docker orphelines après déploiement.',
    ],
    ameliorations: [
      'Commentaires : aperçu au survol et panneau redessinés, plus sobres et plus proches de Notion (avatar, auteur, heure, citation du texte, actions discrètes). Le texte de l’aperçu n’était pas lisible en thème sombre : corrigé.',
      'Barre de sélection du texte : deux boutons dédiés, « surlignage noir » et « RED » (REDACTED avec étiquette), sans passer par le menu Couleur.',
      'Titres : taper # tout au début d’un Titre 3 ou d’un Titre 2 le fait monter d’un niveau.',
      'Déplacer une page dans une base de données : « Déplacer vers… » propose maintenant deux menus (Pages / Bases de données), on peut aussi glisser la page depuis la barre latérale sur la base (ou sur sa vue), et le menu clic droit d’une ligne a « Déplacer vers… » pour la sortir ou la changer de base.',
      'Mention de date écrite dans le contenu d’un titre repliable : elle garde la taille normale du texte (elle apparaissait minuscule).',
      'REDACTED : seul un administrateur peut voir ce qu’il y a derrière (double-clic) et utiliser le menu clic droit des zones.',
      'Zone REDACTED vide (/REDACTED) : elle s’intègre de nouveau dans la ligne de texte (elle déformait la mise en page, surtout dans l’aperçu latéral) ; le mot REDACTED est plus grand dans les cases.',
      'Pages verrouillées ouvertes : deux puces sous le titre — « reverrouiller » et « Auto : durée · modifier » (code, durée actuelle et note) ; la durée actuelle est préremplie.',
      'Verrous : « Reverrouiller maintenant » est aussi dans le clic droit des lignes de bases de données et des pages du panneau latéral (et plus seulement sur la page ouverte) ; « Modifier le code, la durée ou la note » préremplit la note du verrou de la bonne page.',
      'Les termes « expurgé » deviennent REDACTED dans toute l’interface.',
      'Les champs de codes et de clés ne déclenchent plus la proposition d’enregistrement de mot de passe du navigateur (hors connexion).',
      'Sommaire : le clic amène exactement au bon titre, même sur une très longue page (la position est recorrigée pendant le défilement).',
      'Ajouter une ligne en bas de page garde le curseur visible à l’écran.',
      'Citation : /citation transforme le bloc en gardant son texte ; même taille que le texte normal, avec une barre latérale façon Notion.',
      'Chargement : les données d’emoji sont mises en cache (1 jour).',
      'Chargement : les vues de bases de données (63 Ko) ne bloquent plus l’ouverture de l’application ; elles se chargent en arrière-plan dès que le navigateur est au repos.',
    ],
    corrections: [
      'Texte REDACTED noir sur noir en mode sombre : un liseré le rend de nouveau visible.',
      'Menu @ dans les titres : mêmes suggestions et même classement que dans le texte.',
    ],
  },
  {
    version: '3.1.0', date: '2026-12-03',
    nouveautes: [
      'Bases de données : « Nouvelle ligne » crée la page directement à partir du modèle par défaut (l’étoile) et l’ouvre aussitôt, sans fenêtre intermédiaire. Clic droit sur le bouton : la liste des modèles disponibles, pour en choisir un autre.',
      'Nouvelle mention « Maintenant » (date et heure), à côté d’« Aujourd’hui » (date seule) dans le menu @.',
      'Dans un modèle de page, Aujourd’hui et Maintenant du menu @ s’écrivent comme des repères (@Aujourd’hui, @Maintenant) au lieu de la date du jour : ils sont remplacés par la date (et l’heure) de CRÉATION de la page, comme dans Notion.',
      'Flèches : taper -> donne →, <- donne ←, <-> donne ↔.',
      'Texte caviardé : Couleur et surlignage → « Caviarder le texte » masque la sélection sous une barre noire (au survol, un aperçu pendant l’édition).',
      'Texte expurgé : Couleur et surlignage → « Expurger » remplace la sélection par une barre noire marquée [DONNÉES EXPURGÉES], façon dossier confidentiel.',
      'Mode hors ligne : l’application et les dernières pages lues restent disponibles sans connexion ; les modifications faites hors ligne sont gardées sur l’appareil puis envoyées automatiquement au retour de la connexion.',
      'Signalement de bugs : Réglages → Mon espace → « Signaler un bug » (titre, description, page concernée, navigateur et dernières erreurs techniques jointes). L’administrateur les lit dans Administration → Signalements et peut les copier tels quels (format texte structuré) ou les télécharger en .md.',
    ],
    ameliorations: [
      'Menu @ : les suggestions sont classées par pertinence. Maintenant, Aujourd’hui, Demain et Hier remontent en tête dès que tu tapes leur début (ou now, today…), au lieu de se perdre sous les pages au titre voisin.',
      'Sous-page : clic droit sur son lien principal (ou menu du bloc) → « Dupliquer la page » crée une vraie copie de la page. Dupliquer une mention, elle, ne copie que la mention.',
      'Un seul lien par page : si un bloc contenant le lien direct vers une sous-page est copié, dupliqué ou republié, les exemplaires en trop deviennent automatiquement de simples mentions (plus de doublon fantôme).',
      'Duplication de pages : déjà disponible (clic droit dans le panneau latéral ou menu de la page → Dupliquer).',
    ],
    corrections: [
      'Dates (mentions) à côté d’une case cochée, de texte en gras, italique ou barré : elles gardent leur propre style (plus de barré qui déborde sur la date, plus de gras/italique hérité).',
    ],
  },
  {
    version: '3.0.5', date: '2026-12-01',
    nouveautes: [
      "Vérification des sources (Ctrl+Alt+S) : compare chaque référence de la sélection (ou de la page) aux 4 modèles du cours — livre, article imprimé, article d'internet, vidéo — et indique ✔ conforme ou ✖ avec ce qui ne va pas. Sans IA, tout se passe dans le navigateur. Pour une source fausse, une proposition corrigée est affichée (choix : livre, article imprimé, article d'internet, vidéo), à copier ou à mettre à la place du texte.",
      'Pense-bête des sources (Ctrl+Alt+P) : un petit panneau rappelle les 4 modèles, des exemples et les astuces du cours ; rappuyer le ferme ou le rouvre. La vérification (Ctrl+Alt+S) est plus souple : organisations et plusieurs auteurs, date inconnue (s.d.), parties à compléter entre crochets.',
      'Correcteur orthographique : Ctrl+Alt+C l\'active, Ctrl+Alt+X le désactive dans les pages.',
      'Liste de tous les raccourcis clavier : Ctrl+Alt+H.',
      'Nouvelle carte (Kanban) : la fenêtre propose maintenant, en plus du titre et du modèle, les propriétés à choisir avant la création. Celle de la colonne où tu crées la carte garde la priorité.',
    ],
    ameliorations: [],
    corrections: [],
  },
  {
    version: '3.0.4', date: '2026-11-30',
    nouveautes: [
      'Base de données, clic droit sur une ligne : « Dupliquer la ligne » et « Copier le lien » s’ajoutent à Ouvrir, Renommer, Modèle, Verrou et Supprimer.',
    ],
    ameliorations: [
      'Clic droit sur une ligne de tableau : le menu s’ouvre aussi quand on clique sur le titre (il n’est ignoré que si on est déjà en train d’y écrire).',
    ],
    corrections: [],
  },
  {
    version: '3.0.3', date: '2026-11-29',
    nouveautes: [
      'Cadres qui contiennent des blocs : dans un cadre, Entrée sur le titre ouvre une ligne dans le cadre, et tous les blocs et commandes « / » y fonctionnent (titres, listes, images, cadres imbriqués…). Entrée sur une ligne vide en fin de cadre en sort.',
      'Déplacer des blocs dans un cadre : glisser un bloc sur la moitié basse d’un cadre (trait en pointillés) le range dedans.',
      'Encadrer la sélection : après Ctrl+clic sur plusieurs blocs, le bouton « Encadrer » les met dans un nouveau cadre ; le menu d’un bloc propose aussi « Mettre dans un cadre » et, pour un cadre, « Retirer le cadre (garder le contenu) ». Tout s’annule avec Ctrl+Z.',
    ],
    ameliorations: [
      'Import des commentaires Notion : avec l’option « commentaires attachés au texte », le mot ou la phrase commentés dans Notion sont retrouvés et surlignés dans DeepWell. Les commentaires déjà importés sont complétés au passage, sans doublon.',
      'Import des commentaires Notion : nouvelle case « Éviter les doublons » (cochée par défaut). Un commentaire identique (même texte, même auteur) déjà présent n’est pas recréé : il est rattaché à Notion, ce qui permet de relancer l’import sans risque.',
      'Texte commenté : en passant la souris dessus, une bulle affiche l’auteur et le début du commentaire ; un clic ouvre la discussion.',
    ],
    corrections: [
      'En changeant de page, les commentaires de la page quittée disparaissent : panneau fermé, surlignage et pastille remis à zéro.',
      'Navigation rapide : la réponse tardive d’une page déjà quittée ne s’affiche plus par-dessus la page ouverte.',
      'Téléphone : toucher en dehors du panneau latéral le referme (fond assombri), et plus de bande d’ombre sur le bord gauche quand il est fermé ; le contenu d’un cadre est moins décalé sur petit écran.',
    ],
  },
  {
    version: '3.0.2', date: '2026-11-27',
    nouveautes: [
      'Nouvelle ligne avec propriétés : dans une base de données, le bouton crayon à côté de « Nouveau » ouvre un écran de création où l’on choisit le titre, les propriétés et, si la base en a, un modèle (copie des propriétés et du contenu) avant de créer la ligne, avec correcteur orthographique dans les champs texte.',
      'Modèles à partir de pages existantes : clic droit sur une ligne → « Enregistrer comme modèle », ou menu des modèles → « Modèle depuis une page existante… » (liste de recherche).',
      'Blocs sélectionnés (Ctrl+clic sur plusieurs blocs) : Ctrl+C copie, Ctrl+X coupe, Ctrl+V colle (aussi d’une page à l’autre, avec la structure), Ctrl+Z / Ctrl+Y annulent et rétablissent.',
      'Connexions (administrateur) : localisation estimée de chaque IP (pays, région, ville — base hors-ligne embarquée, rien ne sort du serveur) dans les appareils, les consultations et le journal.',
      'Connexions : recherche libre (IP, compte, e-mail, page, appareil, ville, pays, type d’événement), filtre par type d’événement, période réglable ; clic sur un compte = ses pages consultées (nombre de visites, temps passé, dernière visite) et ses dernières connexions.',
      'Suivi de liens : clic droit sur un lien d’une page (administrateur) → « Suivre les clics sur ce lien ». Chaque clic est enregistré avec qui, quand, IP et position estimée — y compris pour les visiteurs d’un lien public.',
      'Statistiques de la page (administrateur, menu ••• de la page) : consultations, visiteurs distincts, temps total et moyen, courbe par jour, qui consulte (avec IP et position), clics sur les liens suivis, commentaires, versions et auteurs des modifications.',
      'Import Notion — commentaires : nouveau bouton « Importer les commentaires » (Réglages → Import Notion) qui pose les commentaires Notion sur les pages DeepWell existantes, retrouvées par leur nom, sans rien réimporter ni perdre tes modifications. Fils de discussion reconstruits, sans doublon, et en option les commentaires attachés aux blocs (bloc retrouvé par son texte, sinon commentaire sur la page avec le texte cité).',
      'Flèche gauche (et droite) dans l’éditeur : au bord d’un bloc, le curseur passe au bloc voisin au lieu de se perdre dans une zone vide.',
    ],
    ameliorations: [
      'Réglages réorganisés : catégories (Mon espace, Données, Administration, Développeur) avec leurs sous-catégories ; les catégories réservées à l’administrateur regroupent tout le pouvoir de gestion (utilisateurs, connexions et suivi, sauvegardes, serveur, options développeur).',
      'Bases de données : la position dans la vue (par exemple tout à droite d’un Kanban, le défilement d’une colonne, la hauteur de la page) est retenue par base et par vue : on la retrouve en revenant d’une autre page, et même après rechargement.',
      'Kanban : en quittant l’aperçu latéral d’une carte, la colonne reste à la même position de défilement.',
    ],
    corrections: [
      'Date de création des éléments d’une base de données : elle affiche maintenant la vraie date de création (et de dernière modification) au lieu d’une date erronée.',
      'Jeu de π : l’écran ne remonte plus tout seul quand on arrive en bas de la page.',
      'Ctrl+Z / Ctrl+Y fonctionnent aussi quand aucun curseur n’est dans un bloc (blocs sélectionnés, ou juste après une annulation).',
    ],
  },
  {
    version: '3.0.1', date: '2026-11-23',
    nouveautes: [
      'Jeu de π : le classement de tous les comptes est aussi visible par les invités d’une page π (lien public) ; leur propre partie, sans compte, n’y figure pas.',
      'Entrer dans le titre d’une page avec la touche Entrée crée un bloc de texte vide tout en haut de la page et s’y place.',
      'Jeu de π : « Taille des blocs » aussi disponible dans « Réciter de mémoire » (liste ou nombre précis de 1 à 50), commune avec « Apprendre » où la valeur personnalisée est aussi possible.',
    ],
    ameliorations: [],
    corrections: [],
  },
  {
    version: '3.0.0', date: '2026-11-23',
    nouveautes: [
      'DeepWell sort de l’alpha : c’est la version 3.0, officielle (les versions précédentes restent visibles dans l’historique, marquées « alpha »).',
      'Notes de version : bouton « Crédits » (réalisé par, en partenariat avec, une citation…), à remplir librement par l’administrateur ; il est aussi affiché dans les notes de version de PDM.',
      'Jeu de π : nombre personnalisé pour l’objectif (1 à 1000), pour le droit à l’erreur (jusqu’à 100) et pour les décimales affichées en mode « Apprendre » ; le compteur d’affichage se met maintenant à jour avec les boutons + / −.',
      'Compte unique avec PDM : les comptes DeepWell servent aussi à PDM (chacun y a ses propres documents). Ouvrir PDM sans être connecté renvoie ici pour se connecter, puis ramène à PDM. Le logo du site est aussi renvoyé à PDM au démarrage et à l’ouverture des réglages PDM, y compris quand l’icône choisie est une image SVG ou d’un autre format.',
      'Jeu de π : l’erreur qui met fin à la partie n’est plus comptée dans l’historique ni le classement ; seules les erreurs permises par le « droit à l’erreur » le sont.',
      'Lien avec PDM : l’icône du site que tu choisis dans Réglages → Apparence est envoyée automatiquement à PDM et sert de fond d’écran à son accueil (à chaque changement d’icône ou de couleur d’accent).',
      'Jeu de π : classement de tous les comptes (record, parties, victoires, vitesse, dernière partie) et, pour les administrateurs avec le mode développeur, le détail de chaque compte (taux d’erreur, jours actifs, meilleur par objectif, dernières parties).',
      'Jeu de π : les menus « Objectif » et « Droit à l’erreur » ne se referment plus tout seuls.',
      'Jeu de π en page à part : tape « /pi » dans une page pour créer une page « π — jeu de mémoire ». Scores et historique sont ceux de ton compte, communs à toutes tes pages π. Avec « Partager » → lien public, des personnes sans compte peuvent y jouer (leur historique reste alors dans leur navigateur).',
      'Menu « / » : les blocs dont un mot correspond exactement à ce que tu tapes passent en premier.',
      'Les addenda se rangent tout seuls dans l’ordre de leur numéro (… [0001/1], [0001/2]…) dès qu’on en ajoute un ou qu’on change son numéro ; les autres sous-pages ne bougent pas.',
      'Matricule des addenda comme avant : « Addendum [0001/1]-26-FR : » puis le nom (numéro du P.S.A. sur 4 chiffres, numéro de l’addendum sans zéro devant, année, abréviation de la matière — réglable dans les réglages de la base). Les anciens titres « Addendum #0001/01-… » restent comptés pour le numéro suivant.',
      'Export PDF : le titre choisi dans la fenêtre d’export devient aussi le nom du fichier proposé au téléchargement.',
      'Google Agenda : le titre de l’événement ajoute la matière de la ligne : « Nom de l’événement en Matière ».',
      'Vérifié : renommer une page, un addendum ou changer sa matière met à jour son dossier sur Google Drive (en tâche de fond ; l’addendum après environ 20 s).',
      'Drive des addenda : chaque addendum a son dossier (au nom exact de sa page) dans « Registre des addenda », avec un petit fichier texte (.txt) qui décrit son contenu. « Réorganiser les dossiers Drive… » range maintenant aussi les anciens dossiers d’addenda, renomme les descriptions, et retire les doublons réels présents sur Drive (même nom, même contenu) en plus de ceux connus de DeepWell, à la corbeille de Drive (récupérables).',
      'Les PDF des addenda sont déposés dans PDM (bouton « Éditer dans PDM »), comme les documents des matières, y compris ceux déjà présents lors de la réorganisation.',
      'Aperçu latéral et fiches de base : une ligne = une propriété, le nom à gauche et la valeur à droite, même quand l’aperçu est étroit ou en mode téléphone (avant, la valeur passait sous le nom).',
      'Calendrier : cases plus hautes, texte plus grand, titres sur plusieurs lignes au lieu d’être coupés.',
      'Mode téléphone : panneau latéral qui se glisse par-dessus, boutons plus grands, menus en bas de l’écran, colonnes empilées, texte sans zoom. Automatique sur écran étroit ou tactile ; réglable dans Réglages → Apparence → « Mode téléphone ».',
      'Aperçu invité : menu ⋯ d’une page → « Aperçu invité (lecture seule) » pour voir la page comme quelqu’un qui n’a que la lecture (sans panneau latéral ni boutons de partage), puis « Quitter l’aperçu ».',
      'Réglages → Serveur (administrateur) : état du serveur en direct (processeur, mémoire, disque, base de données, requêtes, tâches, dernière sauvegarde), ping mesuré depuis votre appareil (moyenne, gigue) et performances de l’appareil (fluidité, vitesse, réseau).',
      'Réglages → π : jeu de mémorisation des décimales de π. « Apprendre » affiche les décimales par blocs ; « Réciter de mémoire » vous fait taper les décimales (objectif et droit à l’erreur au choix, chronomètre). L’historique et le record sont gardés pour chaque compte.',
      'Export PDF : choix de la police du document, et option « Texte continu » (colonnes empilées) ; sinon les colonnes restent côte à côte comme à l’écran.',
      'Ctrl + A : une 1ʳᵉ pression sélectionne le texte du bloc, une 2ᵉ pression sélectionne tous les blocs de la page.',
      'Un texte souligné suivi de « : » : le « : » (et l’espace qui le précède) sortent automatiquement du soulignement.',
      'Propriétaires (Personnes, Créé par…) affichés en pastilles avec initiale, au lieu d’un identifiant, dans les tableaux, cartes et fiches.',
      'Mode scolaire — titre automatique des fiches : dès que la matière est choisie, le titre devient « P.S.A. #0007-26-MTH » (n° de l’entrée dans la matière, année de début d’année scolaire, abréviation de la matière). Il est recalculé si tu changes de matière, tant que tu n’as pas ajouté de nom. L’abréviation est modifiable dans Réglages de la base → « Abréviations des matières… » (par défaut : les 3 premières consonnes).',
      'Mode scolaire — nom des addenda : le bouton « ＋ Nouvel addendum » crée « Addendum #0007/02-26-MTH » (n° du P.S.A. / n° de l’addendum, année, abréviation) ; tu tapes le nom ensuite. Marche aussi avec les boutons déjà posés.',
      'Mode scolaire — Drive : nouvelle organisation « DeepWell Cours → Matière → Support → Document principal + Registre des addenda → un dossier par addendum ». Réglages de la base → « Réorganiser les dossiers Drive… » : essai à blanc, puis déplacement des supports existants et retrait des fichiers en double (la copie va à la corbeille de Drive).',
      'Mode scolaire — PDM : les PDF des addenda sont maintenant déposés dans PDM aussi (dossier …/Addenda/<addendum>), avec les liens « Éditer dans PDM » et « Original vierge » sur la page de l’addendum.',
      'Panneau latéral réordonnable : glisse les boutons du haut (Rechercher, Nouvelle page…) et les sections (Favoris, Pages, Partagé avec moi) par leur titre pour les remettre dans l’ordre voulu ; l’ordre est gardé sur cet appareil.',
      'Pages verrouillées par un code dans une base : elles gardent leur place dans le tri (le serveur ne donne que leur rang, jamais leur titre ni leurs valeurs) au lieu de tomber tout en bas.',
      'Raccourcis Markdown (# , ## , - , 1. , [] , > , ---) maintenant aussi dans les citations, cadres, listes, to-do et toggles (le texte est conservé) ; dans une cellule de tableau, « # » met en gras, « - » donne « • » et « [] » donne « ☐ ».',
      'Google Agenda : dans l’agenda seulement (pas dans tes bases), TST devient « test », DVR « devoir » et PRP « devoir côté » ; la matière de la ligne est ajoutée au titre de l’événement.',
    ],
    ameliorations: [
      'Tableaux : les titres et textes riches affichent maintenant les dates (lisibles, avec « @ ») et les mentions de page ; on peut les modifier sans perdre les mentions, et taper « @ » pour en ajouter. La date d’une colonne Date s’affiche lisiblement (jour, heure) et se choisit dans la même fenêtre que partout ailleurs.',
      'Le bouton Citation du menu « / » et de « Transformer en… » montre une barre verticale (comme le bloc) au lieu de guillemets.',
      'Mentions de page : fond gris foncé et texte blanc, pour bien les repérer (les dates restent en gris discret avec « @ »).',
      'Galerie et liste : la propriété Date est affichée sur la carte par défaut (même si c’est la date de la vue).',
      'Fermer un aperçu latéral garde la position de défilement de la base (plus de retour en haut de page).',
      'Drive : deux envois simultanés ne créent plus deux dossiers identiques, et un fichier envoyé deux fois (même nom, même taille) n’est gardé qu’une fois. Supprimer définitivement un addendum envoie aussi son dossier Drive à la corbeille de Drive (récupérable).',
    ],
    corrections: [
      'Export PDF : les couleurs sont toujours celles du thème clair (un thème sombre imprimait des cadres bleu nuit et du texte blanc), et les colonnes ne s’empilent plus à cause de la largeur de la feuille.',],
  },
  {
    version: '3.4.11', date: '2026-11-22',
    nouveautes: [
      'Exporter une page en PDF (menu « ⋯ » → « Exporter en PDF… ») : mise en page pour le papier (marges, titre, numéros de page), retours à la ligne et changements de page automatiques, blocs dépliants dépliés, choix du papier (A4 / Lettre), de l’orientation, de la taille du texte et des marges. Pour un cours ou un addendum : option « Titre simplifié » qui retire le matricule (P.S.A. #…) et l’intitulé « Addendum » pour ne garder que le nom qui suit (modifiable avant d’exporter), et option d’inclure les sous-pages (addenda) à la suite, une par page. Dans la fenêtre d’impression, choisir « Enregistrer au format PDF ».',
      'Bases de données : clic droit sur une ligne (liste, galerie, tableau, et Kanban) pour ouvrir, renommer, supprimer ou la rendre privée avec un code (modifier / retirer le code aussi), sans quitter la base.',
      'Google Agenda : dans « Réglages de la base », la case « Google Agenda » envoie chaque ligne datée de la base vers Google Agenda (journée entière sans heure, à l’heure sinon ; 1 h par défaut). Pour demander à Google Home « quels sont mes devoirs pour mardi ? ». Sens unique DeepWell → Google : créer, déplacer, renommer, supprimer ou verrouiller une ligne met l’événement à jour ; désactiver retire les événements créés par DeepWell. Agenda « DeepWell » à part ou agenda principal au choix. Nécessite d’autoriser Google Agenda une fois (Réglages → Google Drive).',
      'Rester connecté : case « Rester connecté 90 jours sur cet appareil » à la connexion (cochée par défaut ; sinon 30 jours). La durée se renouvelle à chaque visite.',
      'Réglages → Connexions (administrateur) : appareils connectés (avec bouton « Déconnecter »), consultations de pages avec le temps passé — comptes ET liens publics sans compte — et journal des connexions (réussies, échecs de mot de passe, déconnexions). Conservé 1 an.',
      'Pages verrouillées dans une base : tant que le code n’est pas saisi, la ligne apparaît « expurgée » (barres noires + mention EXPURGÉ) dans toutes les vues : ni titre, ni icône, ni propriétés, ni contenu ; elle n’apparaît pas non plus dans la recherche ni dans l’arborescence. Une ligne masquée ne peut plus être déplacée ni modifiée à l’aveugle.',
      'Un code saisi reste valable 24 h (nouvelle durée par défaut ; les verrous restés sur l’ancien défaut de 15 min passent à 24 h) et ouvre aussi toutes les autres pages qui ont le même code, quels que soient leurs autres réglages. « Verrouiller maintenant » (ou l’inactivité réglée sur la page) referme tout.',
      'Fichiers du chapitre dans l’aperçu latéral : les boutons d’une ligne de fichier passent à la ligne au lieu de dépasser du cadre.',
      'Anciennes pages du recueil (créées avant le 22/11/2026) : pastille jaune « À mettre à jour » + bouton « Mettre à jour cette page ». Une fenêtre liste les blocs de la page (l’ancienne structure « Original / Modifié » est déjà cochée), tu valides, et le bouton « Nouvel addendum » est ajouté si besoin. Une version de secours est gardée dans l’historique. Après la mise à jour, la pastille et le bouton disparaissent. Les pages récentes ne les ont jamais.',
      'Version annotée : sur un PDF du chapitre, le bouton « Ajouter une version annotée » (ex. un PDF déjà annoté sur Canva) l’envoie sur Drive à côté de l’original, qui reste vierge, sous le nom « … (annoté).pdf ». Elle est déposée dans PDM comme document à part, modifiable, dans le même dossier. Une seule version annotée par original. Le bouton n’existe que pour les documents « à mettre à jour » (pastille jaune) et disparaît dès que la carte est mise à jour.',
      'Mode développeur : menu « ⋯ » d’une carte → « Marquer comme à mettre à jour » (remet la pastille, le bouton de mise à jour et l’option de version annotée, même sur une carte récente).',
      'Mode développeur : clic droit sur la pastille → « Marquer comme modifiée » (retire pastille et bouton sans toucher à la page).',
      'Bloc « Fichiers du chapitre » : le panneau d’ajout de fichiers est maintenant un bloc déplaçable où tu veux dans la page (menu « / » → « Fichiers du chapitre »). Sur les pages existantes, le bouton « Placer dans la page » l’insère ; les nouvelles fiches P.S.A. l’ont d’office sous la ligne de date.',
      'Architecture de référence : en mode développeur, menu « ⋯ » d’une page → « Définir comme architecture de référence » (à faire sur la fiche qui sert de modèle). « Mettre à jour cette page » reconstruit ensuite les anciennes pages sur cette structure : ton contenu est recasé sous les sections du même nom (Cours, Addenda, Émanant du P.S.A.…), le reste est conservé sous « À classer ».',
      'L’architecture de référence devient aussi le modèle par défaut des prochaines cartes de la base (« Architecture de référence », date du jour dans l’encadré, sections vides). Redéfinir la référence remplace ce modèle.',
      'La pastille jaune apparaît aussi directement dans les vues de la base scolaire (tableau, Kanban, galerie, liste, calendrier), sur chaque ancienne page.',
      'Icône de l’onglet du navigateur : celle de la page affichée ; sans icône de page, l’icône du site choisie dans Réglages → Apparence ; sinon l’icône par défaut.',
    ],
    ameliorations: [
      'Architecture de référence : les blocs de texte vides qui servent d’espace (par exemple entre deux listes dépliantes) sont désormais conservés quand on met à jour une page. À refaire une fois : « Définir comme architecture de référence » sur ta page modèle.',
      'Titres de pages et de lignes de base de données : on peut maintenant y insérer des mentions avec « @ » (dates, pages), comme dans le texte.',
      'Verrouillage par code : la page se verrouille tout de suite après avoir défini le code (il faut le saisir pour la rouvrir). Une page protégée mais ouverte affiche une pastille « Déverrouillée · verrouiller » sous le titre (et un cadenas ouvert dans la liste de gauche) ; un clic la reverrouille.',
      'Bouton « Retour » du navigateur : en aperçu latéral, il ferme l’aperçu au lieu de quitter la base (Échap et la croix ne laissent pas d’entrée d’historique).',
      'Titres des lignes de base de données (liste, galerie, Kanban, tableau) : les dates s’affichent lisiblement et les mentions de date / de page gardent leur style. Les mentions portent un « @ » et un gris plus foncé, comme sur Notion.',
      'Vues de base de données : l’ordre d’affichage des propriétés se choisit (menu « Propriétés » → flèches ▲ ▼), pour le tableau comme pour les cartes (Kanban, galerie, liste, calendrier). Les propriétés masquées sont rangées en dessous.',
      'Titres (et titres dépliants) : plus d’espace au-dessus, pour mieux séparer les sections.',
      'Performances : arbre des pages et grandes bases ~5 à 6 fois plus rapides (droits d’accès préparés une fois, vérification des verrous évitée quand il n’y en a pas), index SQLite supplémentaires, réglages SQLite (cache, écriture WAL), fichiers du site compressés une seule fois et gardés en mémoire.',],
    corrections: [
      'Retour arrière dans un bloc de texte vide : le bloc est supprimé, y compris juste après un séparateur ou un bloc non textuel.',
    ],
  },
  {
    version: '3.4.10', date: '2026-11-22',
    nouveautes: [
      'Google Drive : chaque addendum a maintenant son propre dossier « Addenda / <nom de la page> », qui contient ses fichiers joints et un petit résumé écrit (<nom>.md, texte seul, très léger). Le résumé se met à jour tout seul quand tu modifies la page, et le dossier suit le renommage.',
      'Rétroactif : « Mettre à jour l’architecture… » range les addenda déjà existants (fichiers déjà envoyés déplacés dans le dossier de leur addendum, résumé créé). L’aperçu indique combien. Tous les futurs addenda sont traités automatiquement.',
    ],
    ameliorations: [
      '« Tout télécharger » classe les fichiers d’addenda dans « Addenda/<nom de l’addendum> ».',
    ],
    corrections: [],
  },
  {
    version: '3.4.9', date: '2026-11-22',
    nouveautes: [
      'Kanban : clic droit (ou appui long au doigt) sur une carte → Ouvrir, Renommer, Déplacer vers une colonne, Supprimer.',
      'Kanban : « Nouvelle carte » propose maintenant de choisir un modèle. Dans « Gérer les modèles », le bouton « Par défaut » présélectionne un modèle pour toute la base. La colonne où l’on crée la carte garde sa valeur (ex. la matière).',
    ],
    ameliorations: [],
    corrections: [
      'Chapitres : le cadre « Fichiers du chapitre » (Ajouter un fichier, PDM…) s’affiche désormais dès la première ouverture de la page, sans devoir créer un addendum puis revenir.',
    ],
  },
  {
    version: '3.4.8', date: '2026-11-22',
    nouveautes: [
      'Liaison avec PDM (éditeur de PDF) : quand le PDF de référence d’un chapitre est ajouté, il est déposé automatiquement dans PDM, dans un vrai dossier année / matière / chapitre. La page du chapitre affiche alors « Éditer dans PDM » (version annotée) et « Original vierge » (PDF d’origine jamais modifié). Les addenda ne sont pas envoyés.',
      'Réglages → Google Drive (administrateur) : adresse de PDM + clé de liaison, avec vérification de la connexion avant enregistrement. Option de base « Intégration de l’éditeur de PDF » à activer.',
      '« Mettre à jour l’architecture… » envoie aussi à PDM les PDF de cours déjà présents (l’aperçu indique combien).',
    ],
    ameliorations: [],
    corrections: [],
  },
  {
    version: '3.4.7', date: '2026-11-22',
    nouveautes: [
      'Mode scolaire : Réglages de la base → « Mettre à jour l’architecture… ». Un aperçu montre d’abord tout ce qui va changer, puis : les boutons sans aucune action sont retirés (pages et modèles), le bouton « ＋ Nouvel addendum » est ajouté dans la section « Addenda », et la matière « TBD » devient la valeur par défaut des nouvelles lignes (option créée si besoin ; une ligne créée depuis la colonne d’une matière garde cette matière). Si Drive est activé, une seconde fenêtre propose ensuite de ranger les cours existants dans Drive. Chaque page modifiée garde sa version d’avant dans l’historique.',
    ],
    ameliorations: [],
    corrections: [],
  },
  {
    version: '3.4.6', date: '2026-11-22',
    nouveautes: [],
    ameliorations: [
      'Google Drive (mode scolaire) : les fichiers de la page d’un chapitre vont maintenant dans un sous-dossier « Document principal » (créé au premier envoi), à côté du sous-dossier « Addenda » : année / matière / chapitre / Document principal ou Addenda. Les fichiers déjà envoyés restent où ils sont ; rien n’est déplacé sur Drive.',
    ],
    corrections: [],
  },
  {
    version: '3.4.5', date: '2026-11-22',
    nouveautes: [
      'Boutons → action « Créer une sous-page » : on peut maintenant choisir une page modèle existante dont tout le contenu (mise en forme, encadrés, séparateurs, boutons…) est copié dans la sous-page ; « @Today » dans le modèle devient la date du jour. Le contenu écrit à la main gagne aussi un encadré (ligne commençant par « !> ») et la vraie date du jour (« @Today »), et un bouton « ＋ En-tête d’addendum » met la date du jour dans un encadré entre deux séparateurs.',
      'Mode scolaire : un aperçu indique les pages concernées, puis le bouton est ajouté dans chaque bloc déroulant de la section « Addenda » (créant un addendum avec la date du jour dans un encadré entre deux séparateurs). Les pages qui ont déjà un tel bouton ou pas de section « Addenda » ne sont pas touchées ; chaque page garde sa version d’avant dans l’historique. Le modèle « P.S.A. » de départ contient désormais ces boutons.',
    ],
    ameliorations: [
      'Un séparateur ajouté par « / » est toujours suivi d’un bloc de texte prêt à écrire (comme pour « --- »). Une sous-page créée par un bouton ne se termine jamais par un séparateur.',
    ],
    corrections: [],
  },
  {
    version: '3.4.4', date: '2026-11-22',
    nouveautes: [
      'Base de données dans une page : clic droit sur son lien (ou appui long) → « Masquer l’aperçu (garder le lien) » / « Afficher l’aperçu de la base ». Le choix se fait base par base, et seul le lien reste quand l’aperçu est masqué.',
    ],
    ameliorations: [],
    corrections: [
      'Kanban d’une base affichée dans une page : les cartes ne se déplaçaient pas à la souris (l’éditeur de la page bloquait le glisser). C’est corrigé, à la souris comme au doigt.',
    ],
  },
  {
    version: '3.4.3', date: '2026-11-22',
    nouveautes: [],
    ameliorations: [
      'Écran tactile (Chromebook, tablette) : dans le Kanban, on déplace une carte d’une colonne à l’autre en la gardant appuyée un instant (une courte vibration confirme), puis en la glissant avec le doigt ; le tableau défile tout seul quand on approche du bord. Un simple glissement du doigt fait toujours défiler le tableau, et un appui court ouvre la fiche.',
    ],
    corrections: [
      'Kanban : le déplacement des cartes ne fonctionnait pas au doigt (le glisser-déposer du navigateur n’existe pas sur écran tactile).',
    ],
  },
  {
    version: '3.4.2', date: '2026-11-22',
    nouveautes: [
      'Valeurs par défaut : le bouton « Par défaut » d’une base permet de choisir, pour chaque propriété (sélection, statut, multi-sélection, case à cocher, nombre, texte, URL, e-mail, téléphone), la valeur que reçoit toute nouvelle ligne. Par exemple « Statut » = « À faire » : chaque nouvelle ligne arrive dans cette colonne du Kanban. Ça marche pour « Nouvelle ligne », les modèles (la valeur du modèle passe avant) et les boutons d’automatisation ; « Nouvelle carte » dans une colonne du Kanban garde la colonne choisie.',
    ],
    ameliorations: [
      'Kanban : en maintenant le clic gauche sur le fond, le tableau défile au lieu de sélectionner du texte (la sélection de texte est désactivée dans le Kanban, hors champs de saisie).',
      'Kanban : une barre de navigation en haut du tableau (visible dès que les colonnes débordent) : on tire son curseur ou on clique dessus pour aller directement à l’endroit voulu. On peut aussi attraper une carte pour faire défiler en maintenant Maj, ou avec un clic molette (un glisser normal déplace toujours la carte).',
    ],
    corrections: [],
  },
  {
    version: '3.4.1', date: '2026-11-22',
    nouveautes: [
      'Modèles de base de données : une petite flèche à côté de « Nouvelle ligne » ouvre la liste des modèles. Un clic sur un modèle crée une nouvelle ligne avec ses propriétés déjà remplies et son contenu prêt à annoter ; la date du jour remplace automatiquement « @Today ». On peut créer ses propres modèles, les modifier comme une page normale (la bannière en haut rappelle qu’on est dans un modèle), les dupliquer ou les supprimer depuis « Gérer les modèles ». Les modèles n’apparaissent ni dans le tableau, ni dans le Kanban, ni dans la recherche, et ne créent pas de dossier Drive.',
      'Mode scolaire : trois modèles de départ sont proposés une seule fois — « P.S.A. #00-26- » (Cours, Original, Modifié, Addenda avec « Émanant du P.S.A. » et « Lié à la P.S.A. »), « Fiche de révision » et « Exercices ». Ils se modifient et se suppriment librement, et ne reviennent pas une fois supprimés.',
    ],
    ameliorations: [
      'Boutons : l’action « Ajouter une page à une base de données » propose maintenant un « Modèle » (page vide par défaut). La page créée reprend le contenu et les propriétés du modèle choisi, la date du jour remplace « @Today », et un titre saisi remplace celui du modèle. Dans une base en mode scolaire avec Drive, le dossier du chapitre est créé aussi.',
      'Boutons : nouvelle action « Créer une sous-page de cette page », avec un titre, un contenu de départ facultatif (même écriture que « Ajouter des blocs »), l’endroit où placer le lien vers la sous-page, et l’option de l’ouvrir tout de suite.',
      'Bases de données : on peut « attraper » le fond d’une vue avec la souris pour la faire défiler (tableau, Kanban, galerie, liste, calendrier). Les champs, les liens et les cartes du Kanban gardent leur comportement habituel, et un simple clic sur une carte de la galerie ou une ligne de la liste ouvre toujours la fiche.',
      'Kanban : en glissant une carte près du bord gauche ou droit, le tableau défile tout seul vers les colonnes cachées (et la page défile en haut ou en bas de l’écran).',
      'Kanban : la vue tient maintenant dans l’écran. Chaque colonne a sa propre barre de défilement verticale, et la barre de défilement horizontale reste toujours visible en bas au lieu de se perdre sous la page.',
      'Kanban : deux flèches (gauche et droite) apparaissent sur les côtés pour passer d’un groupe de colonnes à l’autre. On peut aussi faire défiler avec la molette de la souris au-dessus du fond ou de l’en-tête d’une colonne, ou « attraper » le fond du tableau avec la souris pour le faire glisser.',
    ],
    corrections: [
      'Panneau latéral des bases de données : sur le site en ligne, il s’affichait comme une page blanche avec une icône triste, car le serveur interdisait l’affichage d’une page dans une autre. C’est maintenant autorisé pour DeepWell.',
    ],
  },
  {
    version: '3.4.0', date: '2026-11-19',
    nouveautes: [
      'Formules mathématiques : les blocs « Équation » et les équations placées dans une ligne de texte sont maintenant dessinées en vraies formules (fractions, indices, exposants, lettres grecques comme ϱ ou ϖ, accents…) au lieu de s’afficher en code LaTeX brut. Un clic sur un bloc ouvre le texte LaTeX pour le modifier. La bibliothèque (KaTeX) est incluse dans Deepwell, sans service extérieur, et ne se charge que sur les pages qui contiennent une formule. Une formule mal écrite reste affichée en texte brut.',
    ],
    ameliorations: [
      'Caractères spéciaux mathématiques : la liste des polices de secours inclut maintenant des polices de symboles mathématiques, pour mieux afficher ∑, ∫, ≈, ≠, √, ∞… dans le texte normal.',
      'Toutes les versions portent maintenant le nom « Alpha » (Alpha 3.4.0, Alpha 3.3.7…), dans la barre latérale et dans les notes de version, y compris les anciennes.',
      'Quelques petits détails cachés ont été ajoutés ici et là, en lien avec ta terminologie. À toi de les trouver.',
      'Quand la connexion est coupée, le message d’erreur explique maintenant clairement que la liaison est perdue.',
      'Écrans d’accès restreint (page verrouillée, page introuvable, lien indisponible) : une ligne de contenu masqué est ajoutée.',
    ],
    corrections: [],
  },
  {
    version: '3.3.7', date: '2026-11-19',
    nouveautes: [],
    ameliorations: [
      'Mentions de date : l’icône de calendrier est retirée (la date s’affiche seule, comme avant), et elle est mieux alignée avec le texte qui l’entoure au lieu de descendre un peu trop bas.',
    ],
    corrections: [],
  },
  {
    version: '3.3.6', date: '2026-11-19',
    nouveautes: [],
    ameliorations: [
      'Cadres : encore un peu plus de vide au-dessus et en dessous du texte.',
    ],
    corrections: [],
  },
  {
    version: '3.3.5', date: '2026-11-19',
    nouveautes: [],
    ameliorations: [
      'Page avec une image de couverture : l’icône de la page chevauche maintenant le bas de la couverture, le bas de l’image arrivant à peu près à la moitié de l’icône, comme dans Notion.',
    ],
    corrections: [],
  },
  {
    version: '3.3.4', date: '2026-11-19',
    nouveautes: [],
    ameliorations: [
      'Cadres : un peu de vide est ajouté au-dessus et en dessous du texte, à peu près comme dans Notion.',
    ],
    corrections: [],
  },
  {
    version: '3.3.3', date: '2026-11-19',
    nouveautes: [],
    ameliorations: [
      'Séparateurs : l’espace entre les blocs de part et d’autre est un peu élargi, à peu près comme dans Notion.',
    ],
    corrections: [],
  },
  {
    version: '3.3.2', date: '2026-11-19',
    nouveautes: [],
    ameliorations: [
      'Cadres : le texte a maintenant la même taille que le texte normal, l’icône est plus petite et le cadre est moins haut.',
      'Séparateurs : ils ne prennent plus de hauteur superflue autour de leur ligne.',
    ],
    corrections: [],
  },
  {
    version: '3.3.1', date: '2026-11-19',
    nouveautes: [
      'Nouveau thème « Noir profond » (Mon affichage → Thème) : fond d’un noir pur, avec un menu, des cartes et des menus contextuels qui restent bien distincts grâce à des gris étagés et de fins contours clairs. Il peut aussi être choisi comme thème par défaut dans Réglages → Apparence.',
    ],
    ameliorations: [],
    corrections: [],
  },
  {
    version: '3.3.0', date: '2026-11-19',
    nouveautes: [
      'Calendrier : chaque élément affiche maintenant ses propriétés (choisies avec le bouton « Propriétés ») et le début du texte de sa page, directement dans la case du jour.',
      'Tri disponible dans toutes les vues (Kanban et Calendrier compris) : le tri est appliqué aux cartes d’une colonne et aux éléments d’un même jour.',
      'Une base de données placée dans une page s’affiche directement dans la page, sans cliquer sur un lien. Elle ne se charge que lorsqu’on approche de son emplacement, pour garder la page rapide. Son titre reste un lien vers la base seule.',
    ],
    ameliorations: [
      'Notes de version : la dernière version et les nouveautés depuis ta dernière visite sont dépliées, les anciennes sont repliées. Chaque version indique son nombre d’entrées, et des filtres Nouveautés / Améliorations / Corrections permettent de ne voir qu’un type.',
    ],
    corrections: [],
  },
  {
    version: '3.2.1', date: '2026-11-19',
    nouveautes: [],
    ameliorations: [
      'Séparateurs et encadrés (appels) : l’espace autour d’eux est réduit, les pages sont plus compactes.',
      'Aperçu latéral d’une entrée : un peu plus d’espace vide à gauche et à droite du contenu.',
    ],
    corrections: [
      'Menus (propriétés affichées, nouvelle vue, menu d’une vue, menu d’une page) : ils se ferment maintenant au clic à l’extérieur, avec Échap, au défilement et au changement de page. Avant, un seul clic à l’intérieur suffisait à les rendre « collants ».',
      'Sélecteur d’options (Sélection, Statut, Multi-sélection) : il se ferme aussi quand on change de page.',
      'Menu « Propriétés » : les cases cochées correspondent maintenant à ce qui est réellement affiché dans la vue (galerie, liste, Kanban). Il n’est plus nécessaire de décocher puis recocher une propriété pour la voir apparaître.',
    ],
  },
  {
    version: '3.2.0', date: '2026-11-19',
    nouveautes: [
      'Stockage Google Drive pour les cours (Mode scolaire → option « Stockage Drive ») : le bouton « Nouveau chapitre » crée la page et son dossier Drive, rangé par année, matière et support (DeepWell Cours / Année / Matière / Support).',
      'Bouton « Ajouter un fichier » sur la page d’un chapitre : le fichier part directement de ton navigateur vers Drive, sans passer par le serveur. Les fichiers des addendums vont dans un sous-dossier « Addenda ».',
      'Sur la page d’un chapitre : aperçu Drive intégré (chargé au clic), téléchargement par fichier et « Tout télécharger » en une archive ZIP (chapitre et addendums), préparée dans ton navigateur.',
      'Renommer un chapitre ou changer sa matière déplace et renomme son dossier sur Drive. Renommer ou retirer un fichier est répercuté sur Drive (corbeille de Drive, récupérable). Si Google ne répond pas, DeepWell réessaie tout seul.',
      '« Rattacher mes cours existants » (Réglages de la base) : aperçu de ce qui sera fait, puis rangement de tes cours déjà présents. Les fichiers du serveur sont envoyés sur Drive (les copies du serveur sont conservées), les liens Drive existants sont rattachés au bon chapitre sans être déplacés, les liens Canva restent des liens.',
    ],
    ameliorations: [],
    corrections: [],
  },
  {
    version: '3.1.0', date: '2026-11-19',
    nouveautes: [
      'Page « Notes de version » : l’historique des versions de Deepwell, avec une pastille discrète sur le numéro de version tant que la dernière n’a pas été consultée.',
      'Réglage « Mode scolaire » dans les bases de données (bouton « Réglages » au-dessus de la base) : il regroupe les options scolaires à venir. Une base où il est désactivé se comporte comme une base ordinaire.',
    ],
    ameliorations: [
      'File de tâches interne avec nouvelles tentatives espacées, pour les opérations qui peuvent échouer temporairement (préparation des prochaines étapes Google Drive).',
    ],
    corrections: [],
  },
  { version: '3.0.6', date: null, nouveautes: ['Bases de données : colonne « Numéro automatique », tri croissant / décroissant avec comparaison numérique.'], ameliorations: [], corrections: [] },
  { version: '3.0.5', date: null, nouveautes: [], ameliorations: ['Aperçu latéral plus aéré ; vue liste des bases sans lignes de séparation.'], corrections: [] },
  { version: '3.0.4', date: null, nouveautes: ['Propriétés d’une ligne de base : listes « à la Notion » pour Sélection, Statut et Multi-sélection.'], ameliorations: [], corrections: [] },
  { version: '3.0.3', date: null, nouveautes: [], ameliorations: [], corrections: ['Aperçu latéral d’une ligne de base décalé vers la droite avec une barre de défilement horizontale.'] },
  { version: '3.0.2', date: null, nouveautes: [], ameliorations: [], corrections: ['Supprimer une mention ou tout le contenu d’un bloc avec Retour arrière ne bloque plus la saisie dans le bloc.'] },
];

// Version officielle : tout ce qui est plus ancien que la 3.0.0 reste affiché comme « alpha » (la 3.0.0 et les suivantes ne le sont pas)
const OFFICIAL = RELEASES.findIndex((r) => r.version === '3.0.0');
RELEASES.forEach((r, i) => { r.alpha = i > OFFICIAL; });
