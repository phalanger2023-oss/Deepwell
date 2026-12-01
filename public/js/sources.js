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
  function looksLikeSource(s) {
    s = String(s).trim();
    return /^[^\n]{1,90}?\(\s*(?:1[5-9]|20)\d\d\b/.test(s) // Nom, I. (Année
      || /^[^\n]{1,90}?\(\s*(?:s\.?\s?d\.?|n\.?\s?d\.?|\?+)\s*\)/i.test(s) // (s.d.) = sans date
      || /^\p{Lu}[\p{L}'’\-]+,?\s+\p{Lu}\.?[^\n]{0,40}\b(?:1[5-9]|20)\d\d\b/u.test(s) // Sadin É. 2022 …
      || (/consult[ée]e?\s+le\s+\d/i.test(s) && /\b(?:1[5-9]|20)\d\d\b/.test(s)) // …Consulté le … avec une année
      || (/\[\s*vid[ée]o\s*\]/i.test(s) && /\b(?:1[5-9]|20)\d\d\b/.test(s));
  }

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

    // --- parties laissées à compléter ([titre], [?]…) : on le signale sans casser le reste
    const holes = (s.match(/\[(?!\s*vid[ée]o\s*\])[^\]]*\]/gi) || []);
    if (holes.length) { err("Il reste à compléter : " + holes.join(", ") + "."); return res(/consult[ée]/i.test(s) ? "internet" : /\(\s*réalisateur/i.test(s) ? "video" : /\((?:1[5-9]|20)\d\d,/.test(s) ? "imprime" : "livre"); }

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
    const A1 = "\\p{Lu}[\\p{L}'’\\-]*(?: [\\p{L}'’\\-]+)*, (?:\\p{Lu}\\.(?: ?-?\\p{Lu}\\.)*)";
    const reAut = new RegExp("^" + A1 + "(?:,? (?:&|et) " + A1 + ")*(?:,? et al\\.)? ?$", "u");
    if (!auteur.trim()) err("L'auteur manque : Nom, I. (ou, pour une vidéo, le pseudo / nom de la chaîne) avant les parenthèses.");
    else if (kind === "video") { /* pseudo, nom de chaîne ou Nom, I. : tout est accepté */ }
    else if (!reAut.test(auteur)) {
      if (/,/.test(auteur) || /\p{Lu}[\p{L}'’\-]+ \p{Lu}\.?\s*$/u.test(auteur.trim())) err("L'auteur doit s'écrire « Nom, I. » : le nom, une virgule, l'initiale du prénom suivie d'un point, puis une espace avant la parenthèse.");
      else warn("Si l'auteur est une personne, écris « Nom, I. ». Si c'est une organisation ou un site (UNESCO, Le Vif…), tu peux garder son nom tel quel.");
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
    if (/^(?:s\.?\s?d\.?|n\.?\s?d\.?)$/i.test(inside)) warn("Date inconnue : « (s.d.) » est accepté, mais cherche la date si tu peux (page « mentions légales », fin de l'article, description de la vidéo).");
    else if (kind === "livre") {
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
      const mm = tail.match(/^Consulté le (\d{1,2})\/(\d{1,2})\/(\d{4}) sur (\S+)$/);
      if (!mm) {
        if (!/^Consulté/.test(tail)) err("Écris « Consulté » avec une majuscule.");
        else if (!/^Consulté le \d{1,2}\/\d{1,2}\/\d{4}/.test(tail)) err("La date de consultation s'écrit jj/mm/aaaa, par exemple « Consulté le 20/08/2024 ».");
        else if (!/ sur \S+/.test(tail)) err("Il manque « sur » puis le lien du site après la date de consultation.");
        else err("Après le lien, rien ne doit suivre (pas d'espace ni de texte en plus).");
      } else {
        if (!dateOk(mm[1], mm[2], mm[3])) err("La date de consultation n'existe pas.");
        else if (mm[1].length < 2 || mm[2].length < 2) warn("Écris la date de consultation avec deux chiffres : jj/mm/aaaa (ex. 05/03/2026).");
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


  // ---------- Proposition de correction : récupère les informations de la référence et la réécrit selon le modèle choisi ----------
  const MOIS_PRE = [["janv", 0], ["févr", 1], ["fevr", 1], ["mars", 2], ["avr", 3], ["mai", 4], ["juin", 5], ["juil", 6], ["août", 7], ["aout", 7], ["sept", 8], ["oct", 9], ["nov", 10], ["déc", 11], ["dec", 11]];
  const moisIdx = (w) => { const x = w.toLowerCase(); for (const [p, i] of MOIS_PRE) if (x.startsWith(p)) return i; return -1; };
  const RX_MOIS = "janv\\w*|f[ée]vr\\w*|mars|avr\\w*|mai|juin|juil\\w*|ao[uû]t|sept\\w*|oct\\w*|nov\\w*|d[ée]c\\w*";
  const maj1 = (w) => (w ? w[0].toLocaleUpperCase("fr") + w.slice(1) : w);

  function fmtAuteur(a, video) {
    a = a.replace(/\([^)]*\)/g, "").replace(/[.,\s]+$/, "").replace(/^\s+/, "");
    if (!a) return { txt: "", sure: false };
    let name, first = "", sure = true;
    const ini = (w) => /^\p{Lu}\.?(?:-\p{Lu}\.?)*$/u.test(w);
    if (a.includes(",")) { const [n, ...r] = a.split(","); name = n.trim(); first = r.join(" ").trim(); }
    else {
      const t = a.split(/\s+/), k = t.findIndex((w, j) => j > 0 && ini(w));
      if (k > 0) { name = t.slice(0, k).join(" "); first = t.slice(k).join(" "); }
      else if (t.length >= 2 && /\p{L}/u.test(t[0]) && t[0] === t[0].toLocaleUpperCase("fr")) { name = t[0]; first = t.slice(1).join(" "); }
      else if (t.length >= 2) { name = t[t.length - 1]; first = t.slice(0, -1).join(" "); sure = false; }
      else name = a;
    }
    name = name.split(" ").map((w) => (w === w.toLocaleUpperCase("fr") && w.length > 1 ? maj1(w.toLocaleLowerCase("fr")) : maj1(w))).join(" ");
    if (!first) return { txt: video ? name : name, sure: video ? true : false, noInitial: !video };
    const initials = first.split(/\s+/).filter(Boolean).map((w) => w.split("-").map((x) => x[0].toLocaleUpperCase("fr") + ".").join("-")).join(" ");
    return { txt: `${name}, ${initials}`, sure };
  }

  /** input : texte ou runs ; forceKind : livre | imprime | internet | video (sinon le type détecté). Retourne { kind, parts:[{t,i?,miss?}], text, missing:[…], notes:[…] }. */
  function suggest(input, forceKind) {
    const plain = typeof input === "string" ? input : input.map((r) => r.t).join("");
    const det = checkSource(plain).kind, kind = forceKind || det;
    const missing = [], notes = [];
    let s = plain.replace(/\s+/g, " ").trim().replace(/\s+([.,;)])/g, "$1");
    const isVid = /\[\s*vid[ée]o\s*\]/i.test(s); s = s.replace(/\[\s*vid[ée]o\s*\]\.?/gi, " ").replace(/\s+/g, " ").trim();
    // consultation + lien
    let cd = "", link = "";
    const ci = s.search(/consult[ée]e?(?![\p{L}])/iu);
    let tailTxt = ""; if (ci >= 0) { tailTxt = s.slice(ci); s = s.slice(0, ci).replace(/[\s.,;]+$/, ""); }
    const dm = tailTxt.match(/(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2,4})/);
    if (dm) { const y = dm[3].length === 2 ? "20" + dm[3] : dm[3]; cd = `${dm[1].padStart(2, "0")}/${dm[2].padStart(2, "0")}/${y}`; }
    const URL = /(https?:\/\/[^\s]+|www\.[^\s]+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|be|fr|org|net|eu|ch|ca|info|tv|io|lu)\b[^\s]*)/i;
    let um = tailTxt.match(URL) || s.match(URL);
    if (um) { link = um[1].replace(/[.,;]+$/, ""); if (!tailTxt.match(URL)) s = s.replace(um[1], " ").replace(/\s+/g, " ").replace(/\s+[.,;:]/g, "").trim(); }
    // date : entre parenthèses, sinon la première année trouvée
    let year = "", day = "", mon = -1, auteurRaw = "", after = "", realis = /\(\s*réalisateur\s*\)/i.test(s);
    s = s.replace(/\(\s*réalisateur\s*\)\.?/gi, " ").replace(/\s+/g, " ");
    const parseDM = (txt) => {
      const a = txt.match(new RegExp("(1er|\\d{1,2})\\s+(" + RX_MOIS + ")\\b", "i")); if (a) { day = a[1].toLowerCase() === "1er" ? "1er" : String(+a[1]); mon = moisIdx(a[2]); return; }
      const b = txt.match(/(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(?:1[5-9]|20)\d\d/); if (b) { day = String(+b[1]); mon = +b[2] - 1; }
    };
    const pm = s.match(/\(([^)]*\b(?:1[5-9]|20)\d\d\b[^)]*)\)/);
    if (pm) { year = pm[1].match(/\b(?:1[5-9]|20)\d\d\b/)[0]; parseDM(pm[1]); auteurRaw = s.slice(0, pm.index); after = s.slice(pm.index + pm[0].length); }
    else { const ym = s.match(/\b(?:1[5-9]|20)\d\d\b/); if (ym) { year = ym[0]; auteurRaw = s.slice(0, ym.index).replace(/[\s(,]+$/, ""); after = s.slice(ym.index + 4).replace(/^[\s).,]+/, ""); parseDM(after.slice(0, 30)); const w = after.match(new RegExp("^\\s*,?\\s*(?:1er|\\d{1,2})\\s+(?:" + RX_MOIS + ")\\b\\.?", "i")); if (w) after = after.slice(w[0].length); } else { auteurRaw = ""; after = s; } }
    after = after.replace(/^[\s.,;:)\-–]+/, "").replace(/\s+pp?\.\s*(?=\d)/gi, " ");
    const aut = fmtAuteur(auteurRaw, kind === "video");
    // titre et dernier élément (maison d'édition / journal / site / plateforme)
    let segs = after.split(/\.\s+(?=\S)/).map((x) => x.trim().replace(/[.\s]+$/, "")).filter(Boolean);
    let titre = "", dernier = "", page = "";
    const last = segs.length ? segs[segs.length - 1] : "";
    if (kind === "imprime") {
      const pmx = last.match(/^(.+?),?\s*(?:pp?\.?\s*|pages?\s+)?(\d+(?:\s?[-–]\s?\d+)?)$/i);
      if (pmx && segs.length >= 2) { dernier = pmx[1].trim(); page = pmx[2].replace(/\s/g, ""); titre = segs.slice(0, -1).join(". "); }
      else if (segs.length >= 2) { dernier = last; titre = segs.slice(0, -1).join(". "); }
      else titre = segs.join(". ");
      if (pmx && segs.length === 1) { titre = ""; dernier = pmx[1].trim(); page = pmx[2]; }
    } else if (segs.length >= 2) { dernier = last; titre = segs.slice(0, -1).join(". "); }
    else if (kind === "livre" && segs.length === 1 && segs[0].includes(", ")) { const k = segs[0].lastIndexOf(", "); titre = segs[0].slice(0, k); dernier = segs[0].slice(k + 2); notes.push("La maison d'édition a été repérée après la dernière virgule : vérifie-la."); }
    else titre = segs.join(". ");
    if (!dernier && (kind === "internet" || kind === "video") && link) {
      const host = link.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[\/?#]/)[0].replace(/\.[a-z]{2,}$/i, "");
      if (host) { dernier = maj1(host); notes.push(`Le nom du site a été déduit du lien (« ${dernier} ») : vérifie-le.`); }
    }
    const todayStr = () => { const d = new Date(); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`; };
    const needWeb = kind === "internet" || kind === "video";
    if (needWeb && !cd) { cd = todayStr(); notes.push("La date de consultation manquait : elle est mise à aujourd'hui, à vérifier."); }
    if (needWeb && !link) { missing.push("lien"); }
    // assemblage
    const parts = []; const T = (t, i) => parts.push(i ? { t, i: true } : { t }), M = (t) => { parts.push({ t, miss: true }); };
    const put = (v, ph, key) => { if (v) T(v); else { M(ph); missing.push(key); } };
    if (aut.txt) T(aut.txt); else { M("[Nom, I.]"); missing.push("auteur"); }
    if (aut.noInitial && aut.txt && kind !== "video") { missing.push("initiale du prénom"); parts.push({ t: " ", }); parts.push({ t: "[I.]", miss: true }); }
    if (aut.txt && !aut.sure && kind !== "video") notes.push("L'ordre Nom / Prénom a été deviné : vérifie l'auteur.");
    if (kind === "video") T(" (Réalisateur).");
    const dateTxt = () => {
      if (kind === "livre") return year || null;
      return year ? (day && mon >= 0 ? `${year}, ${day} ${MOIS[mon]}` : null) : null;
    };
    T(" (");
    if (kind === "livre") put(year, "[année]", "année");
    else { const d = dateTxt(); if (d) T(d); else { if (year) T(year + ", "); else missing.push("année"); M("[jour mois]"); missing.push("jour et mois"); } }
    T("). ");
    if (kind === "livre") { if (titre) T(titre, true); else { M("[titre]"); missing.push("titre"); } T(". "); put(dernier, "[maison d'édition]", "maison d'édition"); T("."); }
    else if (kind === "imprime") { if (titre) T(titre); else { M("[titre de l'article]"); missing.push("titre"); } T(". "); if (dernier) T(dernier, true); else { M("[journal]"); missing.push("journal"); } T(", "); put(page, "[n° de page]", "n° de page"); T("."); }
    else {
      if (titre) T(titre, true); else { M("[titre]"); missing.push("titre"); }
      if (kind === "video") T(" [vidéo]"); T(". "); put(dernier, kind === "video" ? "[plateforme]" : "[nom du site]", kind === "video" ? "plateforme" : "nom du site"); T(". Consulté le " + cd + " sur "); if (link) T(link); else M("[lien]");
    }
    const text = parts.map((p) => p.t).join("").replace(/\s{2,}/g, " ");
    return { kind, parts, text, missing: [...new Set(missing)], notes };
  }


  /** Bloc « Proposition » pour une source fausse : choix du type, texte proposé (italiques, parties à compléter en surbrillance), Copier / Remplacer.
      src : texte ou runs ; opts.onReplace(parts) : appelée avec [{t, i?}] quand on clique sur « Remplacer dans le texte » (absente = pas de bouton). */
  function fixUI(src, opts) {
    opts = opts || {};
    const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
    const box = mk("div", "srcfix"), row = mk("div", "srcfixrow"), sel = mk("select", "srcfixsel");
    const det = checkSource(src).kind;
    ["livre", "imprime", "internet", "video"].forEach((k) => { const o = mk("option", "", LABEL[k]); o.value = k; if (k === det) o.selected = true; sel.append(o); });
    sel.setAttribute("aria-label", "Type de source");
    row.append(mk("span", "", "Proposition pour : "), sel);
    const prop = mk("div", "srcprop"), info = mk("div", "srcfixinfo"), btns = mk("div", "srcfixbtns");
    const bCopy = mk("button", "srcbtn", "Copier"); bCopy.type = "button";
    const bRep = opts.onReplace ? mk("button", "srcbtn primary", "Remplacer dans le texte") : null; if (bRep) bRep.type = "button";
    btns.append(...(bRep ? [bRep, bCopy] : [bCopy]));
    box.append(row, prop, info, btns);
    let cur = null;
    const draw = () => {
      cur = suggest(src, sel.value); prop.textContent = "";
      cur.parts.forEach((p) => { const e = mk(p.miss ? "mark" : p.i ? "i" : "span", "", p.t); prop.append(e); });
      info.textContent = "";
      if (cur.missing.length) info.append(mk("div", "srcmsg err", "À compléter (zones surlignées) : " + cur.missing.join(", ") + "."));
      cur.notes.forEach((n) => info.append(mk("div", "srcmsg warn", "⚠ " + n)));
      if (!cur.missing.length) { const r = checkSource(cur.text); info.append(mk("div", "srcmsg " + (r.ok ? "ok" : "err"), r.ok ? "La proposition respecte le modèle." : "À vérifier : " + r.problems.map((x) => x.msg).join(" "))); }
    };
    sel.addEventListener("change", draw);
    bCopy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(cur.text); bCopy.textContent = "Copié ✔"; } catch (e) { const ta = mk("textarea"); ta.value = cur.text; document.body.append(ta); ta.select(); try { document.execCommand("copy"); bCopy.textContent = "Copié ✔"; } catch (e2) { bCopy.textContent = "Copie impossible"; } ta.remove(); }
      setTimeout(() => { bCopy.textContent = "Copier"; }, 1800);
    });
    if (bRep) bRep.addEventListener("click", () => { opts.onReplace(cur.parts.map((p) => (p.i ? { t: p.t, i: true } : { t: p.t }))); bRep.textContent = "Remplacé ✔"; bRep.disabled = true; });
    draw(); return box;
  }


  /** Pense-bête : petit panneau (Ctrl+Alt+P) qui rappelle les 4 modèles, des exemples et les astuces du cours. Rappuyer sur la touche le ferme / le rouvre. */
  function penseBete() {
    const old = document.querySelector(".srcmemo"); if (old) { old.remove(); return false; }
    const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
    const box = mk("div", "srcmemo"); box.setAttribute("role", "note"); box.setAttribute("aria-label", "Pense-bête sources");
    const head = mk("div", "srcmemohead"), x = mk("button", "srcx", "✕"); x.type = "button"; x.setAttribute("aria-label", "Fermer"); x.addEventListener("click", () => box.remove());
    head.append(mk("strong", "", "Pense-bête : écrire une source"), x); box.append(head);
    const ITAL = { livre: "Titre", imprime: "Titre du journal", internet: "Titre", video: "Titre" };
    const EX = {
      livre: ["Sadin, É. (2022). ", ["L’ère de l’individu tyran : La fin d’un monde commun", 1], ". Le Livre de poche."],
      imprime: ["Bilteryst, A. (2013, 27 octobre). Trop d'enfants cassés dans les cours de récré. ", ["L'Avenir", 1], ", 3."],
      internet: ["Leroy, C. (2023, 10 août). ", ["Cybersécurité : Il y a énormément de vulnérabilités…", 1], ". Le Vif. Consulté le 20/08/2024 sur https://www.levif.be/…"],
      video: ["Nom, I. (Réalisateur). (2020, 5 mars). ", ["Titre de la vidéo", 1], " [vidéo]. YouTube. Consulté le 12/11/2026 sur youtube.com"],
    };
    for (const k of ["livre", "imprime", "internet", "video"]) {
      const it = mk("div", "srcmemoitem"); it.append(mk("div", "srcmemokind", LABEL[k]), mk("div", "srcmemomodel", MODELE[k]));
      const ex = mk("div", "srcmemoex"); EX[k].forEach((p) => ex.append(Array.isArray(p) ? mk("i", "", p[0]) : document.createTextNode(p))); it.append(ex); box.append(it);
    }
    const tips = mk("ul", "srcmemotips");
    ["Le titre (ou le journal pour un article imprimé) est en italique si tu tapes, souligné si tu écris à la main.", "Mois en toutes lettres et en minuscules : (2013, 27 octobre). Un livre : seulement (2022).", "« Consulté le » = le jour où tu as ouvert la page (jj/mm/aaaa). Si tu écris à la main, le lien peut s'arrêter à .com / .be / .fr.", "Vidéo : à la place de l'auteur, tu peux mettre le pseudo ou le nom de la chaîne.", "Tu ne sais pas une info ? Mets-la entre crochets, ex. [maison d'édition] : Ctrl+Alt+S te rappelle ce qui manque.", "L'essentiel : être logique et cohérent d'une source à l'autre."].forEach((t) => tips.append(mk("li", "", t)));
    box.append(tips, mk("div", "srcmemofoot", "Ctrl+Alt+P : fermer / rouvrir · Ctrl+Alt+S : vérifier mes sources"));
    document.body.append(box); return true;
  }

  window.PDMSources = { checkSource, looksLikeSource, suggest, fixUI, penseBete, LABEL, MODELE };
})();
