/* Vérificateur de sources : compare une référence bibliographique aux 4 modèles du cours de français
   (livre, article imprimé, article d'internet, vidéo). Aucune IA, aucun réseau : tout se passe dans le navigateur.
   Modèles :
     livre     Nom, I. (Année). Titre complet. Maison d'édition.
     imprimé   Nom, I. (Année, jour mois). Titre de l'article. Titre du journal, n° de la/des page(s).
     internet  Nom, I. (Année, jour mois). Titre de l'article. Nom du site. Consulté le jj/mm/aaaa sur lien.
     vidéo     Nom, I. (Réalisateur). (Année, jour mois). Titre de la vidéo [vidéo]. Plateforme. Consulté le jj/mm/aaaa sur lien.
   Mise en forme : le titre (livre, article d'internet, vidéo) ou le nom du journal (article imprimé) est en italique (ou souligné à la main). */
(function () {
  const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const LABEL = { livre: "Livre", imprime: "Article imprimé", internet: "Article d'internet", video: "Vidéo" };
  const MODELE = {
    livre: "Nom, I. (Année). Titre complet. Maison d'édition.",
    imprime: "Nom, I. (Année, jour mois). Titre de l'article. Titre du journal, n° de la/des page(s).",
    internet: "Nom, I. (Année, jour mois). Titre de l'article. Nom du site. Consulté le jj/mm/aaaa sur lien.",
    video: "Nom, I. (Réalisateur). (Année, jour mois). Titre de la vidéo [vidéo]. Plateforme. Consulté le jj/mm/aaaa sur lien.",
  };

  /** Une ligne ressemble-t-elle à une référence ? (un nom, puis une année entre parenthèses près du début) */
  function looksLikeSource(s) { return /^[^\n]{1,90}?\(\s*(?:1[5-9]|20)\d\d\b/.test(String(s).trim()); }

  const dateOk = (jj, mm, aaaa) => { const d = +jj, m = +mm, y = +aaaa; return m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= 2100; };

  /** runs : [{t, i, u}] d'un paragraphe (ou simple chaîne). Retourne { kind, label, modele, ok, problems:[{lvl,msg}] }. */
  function checkSource(input) {
    const hasFmt = typeof input !== "string"; // texte brut : la mise en forme est inconnue, on ne la vérifie pas
    const runs = hasFmt ? input : [{ t: input }];
    const raw = runs.map((r) => r.t).join("");
    const lead = raw.length - raw.trimStart().length, s = raw.trim();
    const fmt = []; // true = italique ou souligné, par caractère de s
    runs.forEach((r) => { for (const _ of r.t) fmt.push(!!(r.i || r.u)); });
    const f = fmt.slice(lead, lead + s.length);
    const probs = [], err = (msg) => probs.push({ lvl: "err", msg }), warn = (msg) => probs.push({ lvl: "warn", msg });
    const res = (kind) => ({ kind, label: kind ? LABEL[kind] : "Source", modele: kind ? MODELE[kind] : "", ok: !probs.some((p) => p.lvl === "err"), problems: probs });

    // --- type
    const isVideo = /\[\s*vid[ée]o\s*\]/i.test(s) || /\(\s*réalisateur\s*\)/i.test(s), isWeb = /consult[ée]/i.test(s);
    const m1 = s.match(/\(([^)]*)\)/);
    const hasDay = m1 && /^\s*(?:1[5-9]|20)\d\d\s*,/.test(m1[1]);
    const kind = isVideo ? "video" : isWeb ? "internet" : hasDay ? "imprime" : "livre";

    // --- espaces et ponctuation générale
    if (/ {2,}/.test(s)) err("Il y a deux espaces à la suite quelque part.");
    if (/\s[.,;]/.test(s)) err("Une espace est placée avant un point ou une virgule.");
    if (/\)[^\s.,]/.test(s) && !/\)\./.test(s)) warn("Il manque une espace ou un point après une parenthèse fermante.");

    // --- auteur
    const iPar = s.indexOf("(");
    const auteur = iPar > 0 ? s.slice(0, iPar) : "";
    if (kind === "video") {
      if (!auteur.trim()) err("L'auteur manque : Nom, I. (ou le pseudo / nom de la chaîne), avant les parenthèses.");
    } else if (!/^\p{Lu}[\p{L}'’\-]*(?: [\p{L}'’\-]+)*, (?:\p{Lu}\.(?: ?-?\p{Lu}\.)* ?)$/u.test(auteur)) {
      err("L'auteur doit s'écrire « Nom, I. » : le nom, une virgule, l'initiale du prénom suivie d'un point, puis une espace avant la parenthèse.");
    }

    // --- parenthèses : [Réalisateur] puis date
    const pars = [...s.matchAll(/\(([^)]*)\)/g)];
    let dateIdx = 0, afterDate = null;
    if (kind === "video") {
      if (!pars[0] || !/^réalisateur$/i.test(pars[0][1].trim())) warn("Après l'auteur, le modèle demande « (Réalisateur). » avant la date.");
      dateIdx = pars.findIndex((p) => /\d{4}/.test(p[1]));
    }
    const dp = pars[dateIdx];
    if (!dp) { err("La date entre parenthèses manque : (Année) pour un livre, (Année, jour mois) sinon."); return res(kind); }
    const inside = dp[1].trim();
    if (kind === "livre") {
      if (!/^(?:1[5-9]|20)\d\d$/.test(inside)) err("Pour un livre, seule l'année va entre parenthèses : (2022).");
    } else if (!new RegExp("^(?:1[5-9]|20)\\d\\d, (?:1er|\\d{1,2}) (?:" + MOIS.join("|") + ")$").test(inside)) {
      err("La date doit être (Année, jour mois) avec le mois en toutes lettres et en minuscules, par exemple (2013, 27 octobre).");
    }
    const endPar = dp.index + dp[0].length;
    if (s[endPar] !== ".") { err("Un point doit suivre la parenthèse de la date : (2022)."); return res(kind); }
    const rest = s.slice(endPar + 1).replace(/^\s+/, ""), restOff = s.length - rest.length;
    if (!rest) { err("Le titre manque après la date."); return res(kind); }
    if (s[endPar + 1] !== " ") err("Il faut une espace après le point qui suit la date.");

    const frac = (a, b) => { // part du texte [a,b) de s en italique/souligné
      let n = 0, t = 0; for (let k = a; k < b; k++) { if (/\s/.test(s[k])) continue; t++; if (f[k]) n++; } return t ? n / t : 1;
    };
    const needFmt = (a, b, what) => { if (hasFmt && b > a && frac(a, b) < 0.8) err(`${what} doit être en italique (ou souligné si tu écris à la main).`); };

    const lastSentence = (str) => { // coupe au dernier « . » suivi d'une espace : [début, dernière phrase]
      const k = str.lastIndexOf(". "); return k < 0 ? null : [k + 1, k + 2];
    };

    if (kind === "livre") {
      const body = rest.replace(/\s+$/, "");
      if (!body.endsWith(".")) err("La référence d'un livre se termine par un point après la maison d'édition.");
      const cut = lastSentence(body.slice(0, -1) + ".");
      if (!cut) { err("Il manque soit le titre, soit la maison d'édition : Titre complet. Maison d'édition."); }
      else {
        const tEnd = restOff + cut[0] - 1;
        needFmt(restOff, tEnd, "Le titre du livre");
        const pub = body.slice(cut[1], -1).trim(); if (!pub) err("La maison d'édition manque.");
      }
    } else if (kind === "imprime") {
      const body = rest.replace(/\s+$/, ""), cut = lastSentence(body);
      if (!cut) err("Il manque le titre de l'article ou le nom du journal : Titre de l'article. Titre du journal, n° de page.");
      else {
        const last = body.slice(cut[1]), mm = last.match(/^(.+?), ?(\d+(?:\s?[-–]\s?\d+)?)\.$/);
        if (!mm) err("La fin doit être « Titre du journal, n° de la page. » (ex. L'Avenir, 3.).");
        else { const a = restOff + cut[1]; needFmt(a, a + mm[1].length, "Le nom du journal"); if (/, p\.?\s?\d/.test(last)) warn("Le modèle met juste le numéro de page, sans « p. »."); }
        if (!cut[0] || body.slice(0, cut[0] - 1).trim().length < 2) err("Le titre de l'article manque.");
      }
    } else { // internet et vidéo
      const ic = rest.search(/consult[ée]/i);
      if (ic < 0) { err("« Consulté le jj/mm/aaaa sur lien » manque à la fin."); return res(kind); }
      const tail = rest.slice(ic), head = rest.slice(0, ic).replace(/\s+$/, "");
      const mm = tail.match(/^Consulté le (\d{2})\/(\d{2})\/(\d{4}) sur (\S+)$/);
      if (!mm) {
        if (!/^Consulté/.test(tail)) err("Écris « Consulté » avec une majuscule.");
        else if (!/^Consulté le \d{2}\/\d{2}\/\d{4}/.test(tail)) err("La date de consultation s'écrit jj/mm/aaaa, par exemple « Consulté le 20/08/2024 ».");
        else if (!/ sur \S+/.test(tail)) err("Il manque « sur » puis le lien du site après la date de consultation.");
        else err("Après le lien, rien ne doit suivre (pas d'espace ni de texte en plus).");
      } else {
        if (!dateOk(mm[1], mm[2], mm[3])) err("La date de consultation n'existe pas.");
        if (!/^(?:https?:\/\/)?[\w.-]+\.[a-z]{2,}(?:[/?#]\S*)?$/i.test(mm[4])) err("Le lien doit ressembler à une adresse (…​.com, .be, .fr, …).");
      }
      if (!/\.$/.test(head)) err("Un point doit finir le nom du site / de la plateforme, avant « Consulté ».");
      const hb = head.replace(/\.$/, ""), cut = lastSentence(hb + ".");
      if (kind === "internet") {
        if (!cut) err("Il manque le titre de l'article ou le nom du site : Titre de l'article. Nom du site.");
        else { needFmt(restOff, restOff + cut[0] - 1, "Le titre de l'article"); if (!hb.slice(cut[1] - 1).trim()) err("Le nom du site manque."); }
      } else {
        const iv = hb.search(/\[\s*vid[ée]o\s*\]/i);
        if (!/\[vidéo\]/.test(hb)) err("Écris « [vidéo] » (entre crochets, en minuscules, avec l'accent) après le titre.");
        if (iv > 0 && hb[iv - 1] !== " ") err("Il faut une espace entre le titre et « [vidéo] ».");
        if (iv >= 0) { needFmt(restOff, restOff + iv, "Le titre de la vidéo"); const after = hb.slice(iv).replace(/^\[[^\]]*\]\.?\s*/, ""); if (!after.trim()) err("Le nom de la plateforme manque (YouTube, …)."); else if (!/^\[[^\]]*\]\./.test(hb.slice(iv))) err("Un point doit suivre « [vidéo] »."); }
      }
    }
    return res(kind);
  }

  window.PDMSources = { checkSource, looksLikeSource, LABEL, MODELE };
})();
