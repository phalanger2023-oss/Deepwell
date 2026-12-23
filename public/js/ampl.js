/* Console — petite console geek, identique dans DeepWell et PDM : des notes de texte liées au compte DeepWell, qu'on peut coller dans la zone
   où l'on écrit, « taper » à l'écran lettre par lettre, ou faire sortir à la place de ses vraies frappes (mode fantôme).
   Ctrl+Alt+K ouvre/ferme la console. Taper 7274 dans la console active le « mode mémo » (les notes), retaper 7274 le désactive
   (simple interrupteur côté navigateur, pas une sécurité). En mode mémo : Ctrl+Alt+J = mode fantôme, Ctrl+Alt+1…9 = arme la note N (3 appuis rapides = collée d'un coup), Ctrl+Alt+0 = stop. */
(() => {
  if (window.__ampl) return; window.__ampl = true;
  const API = "/api/copion", CK = "ampl_cache_v1";
  let sendHook = null;
  let tap = 0, lastDigit = 0, lastDigitT = 0, unlocked = false, items = null, term = null, target = null, ghost = null, lastIdx = 0, typing = 0;

  const editable = (e) => e && (e.isContentEditable || (e.tagName === "TEXTAREA") || (e.tagName === "INPUT" && /^(text|search|url|email|)$/.test(e.type || "")));
  const inTerm = (e) => term && e && term.contains(e);
  let savedRange = null;
  document.addEventListener("focusin", (e) => { if (editable(e.target) && !inTerm(e.target)) target = e.target; }, true);
  document.addEventListener("selectionchange", () => {
    const s = getSelection(); if (!s.rangeCount) return;
    const n = s.anchorNode, el = n && (n.nodeType === 1 ? n : n.parentElement);
    if (el && el.isContentEditable && !inTerm(el)) { savedRange = s.getRangeAt(0).cloneRange(); target = el.closest("[contenteditable]") || el; }
  });

  const cache = () => { try { return JSON.parse(localStorage.getItem(CK) || "[]"); } catch (e) { return []; } };
  let loadedAt = 0;
  async function load(force) {
    if (items && !force && Date.now() - loadedAt < 20000) return items;
    loadedAt = Date.now();
    items = cache();
    try { const r = await fetch(API, { credentials: "same-origin", signal: AbortSignal.timeout(3000) }); if (r.ok) { items = (await r.json()).items || []; localStorage.setItem(CK, JSON.stringify(items)); } } catch (e) { /* hors ligne : copie locale */ }
    return items;
  }
  async function save() {
    try { localStorage.setItem(CK, JSON.stringify(items)); } catch (e) {}
    try { const r = await fetch(API, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-DW": "1" }, body: JSON.stringify({ items }), signal: AbortSignal.timeout(4000) }); if (r.ok) { items = (await r.json()).items || items; localStorage.setItem(CK, JSON.stringify(items)); return true; } } catch (e) {}
    return false;
  }

  // ---- insertion dans la zone où l'on écrivait
  function refocus() {
    if (!target || !target.isConnected) return false;
    target.focus({ preventScroll: true });
    if (target.isContentEditable && savedRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); }
    return true;
  }
  const flat = (t) => (target && target.isContentEditable ? t.replace(/\s*\n+\s*/g, " ") : t); // un bloc de texte = une ligne ; les champs multilignes gardent leurs retours
  const put = (t) => document.execCommand("insertText", false, t);

  // ---- terminal
  const css = "position:fixed;left:12px;bottom:12px;width:min(480px,calc(100vw - 24px));height:min(280px,50vh);z-index:2147483000;background:rgba(22,13,4,.95);color:#ffb347;font:13px/1.45 ui-monospace,Menlo,Consolas,monospace;border:1px solid #8a4b0f;border-radius:8px;box-shadow:0 8px 30px rgba(0,0,0,.45);display:flex;flex-direction:column;overflow:hidden";
  function openTerm() {
    if (term) return;
    const keepT = target, keepR = savedRange;
    term = document.createElement("div"); term.style.cssText = css; term.setAttribute("data-ampl", "1");
    const out = document.createElement("div"); out.style.cssText = "flex:1;overflow:auto;padding:8px 10px;white-space:pre-wrap;word-break:break-word";
    const row = document.createElement("div"); row.style.cssText = "display:flex;gap:6px;padding:6px 10px;border-top:1px solid #4a2c0a";
    const ps = document.createElement("span"); const inp = document.createElement("input");
    inp.type = "text"; inp.spellcheck = false; inp.autocomplete = "off"; inp.style.cssText = "flex:1;background:transparent;border:0;outline:0;color:#ffd9a0;font:inherit;min-width:0";
    row.append(ps, inp); term.append(out, row); document.body.append(term);
    const x = document.createElement("button"); x.type = "button"; x.textContent = "\u2715"; x.setAttribute("aria-label", "Fermer la console"); x.style.cssText = "position:absolute;top:2px;right:4px;width:34px;height:34px;background:transparent;border:0;color:#b8793a;font:16px/1 inherit;cursor:pointer"; x.onclick = () => closeTerm(); term.append(x);
    const prompt = (t) => { ps.textContent = t || (unlocked ? "memo#" : "memo$"); };
    const say = (t, c) => { const d = document.createElement("div"); d.textContent = t; if (c) d.style.color = c; out.append(d); out.scrollTop = out.scrollHeight; };
    prompt();
    say("console v1.1", "#ffe2bd");
    say(unlocked ? "Mode mémo actif. Tapez « aide »." : "Tapez « aide ».", "#b8793a");
    let multi = null, pend = null, sendBuf = null;
    sendHook = (text, name) => { sendBuf = { text, name }; say(`Texte reçu (${text.length} car.). Numéro de la note (1-${maxNum()}, Entrée = premier libre) ?`, "#ffc27a"); prompt("n°>"); };
    const RED = "#e08f8f";
    // enregistre une note : k = index (0-based) choisi, ou -1 pour la mettre à la fin ; demande confirmation avant d'écraser
    const putNote = async (k, name, text) => {
      const idx = k < 0 ? Math.max(0, firstFree()) : k;
      const doIt = async () => {
        while (items.length < idx) items.push(EMPTY());
        if (idx < items.length) items[idx] = { name, text }; else items.push({ name, text });
        say((await save()) ? `enregistré : n° ${idx + 1} « ${name} » (${text.length} car.)` : `enregistré sur cet appareil : n° ${idx + 1} (synchro impossible pour l'instant).`);
      };
      if (idx < items.length && items[idx].text) { pend = doIt; prompt("o/n>"); return say(`Le n° ${idx + 1} existe déjà (« ${items[idx].name} »). L'écraser ? (o/n)`, "#ffc27a"); }
      return doIt();
    };
    const EMPTY = () => ({ name: "", text: "" });
    const firstFree = () => { const i = items.findIndex((c) => !c.text); return i < 0 ? items.length : i; };
    const maxNum = () => Math.max(10, items.length + 1); // numéros libres de 1 à 10 (au-delà : à la suite)
    const trim = () => { while (items.length && !items[items.length - 1].text) items.pop(); };
    const nom = (a) => { const k = Number(a); return Number.isInteger(k) && k >= 1 && k <= items.length && items[k - 1].text ? k - 1 : -1; };
    const list = () => { if (!items.some((c) => c.text)) return say("(aucune note — « ajouter » pour en créer une)", "#b8793a"); items.forEach((c, i) => { if (c.text) say(`${i + 1}. ${c.name}  [${c.text.length} car.]`); }); };
    const QUOTES = ["Un bon commentaire vaut mieux qu'un long débogage.", "Fais-le marcher, puis fais-le bien, puis fais-le vite.", "Il n'y a que deux difficultés en informatique : nommer les choses, invalider les caches et les erreurs d'un-en-trop.", "Sauvegarde. Puis sauvegarde la sauvegarde.", "Le meilleur code est celui qu'on n'a pas eu besoin d'écrire."];
    const JOKES = ["Pourquoi les développeurs confondent Halloween et Noël ? Parce que 31 oct = 25 déc.", "Il y a 10 types de personnes : celles qui comprennent le binaire et les autres.", "Mon code marche, je ne sais pas pourquoi. Mon code ne marche pas, je ne sais pas pourquoi non plus."];
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const help = () => {
      const l = ["COMMANDES DE LA CONSOLE", "  date · heure           → la date, l'heure", "  citation · blague      → une citation, une blague au hasard", "  de [N] · pile          → lancer un dé (N faces, 6 par défaut) · pile ou face", "  whoami · uname         → qui es-tu · quelle version", "  echo TEXTE             → répète le texte", "  vide                   → efface l'écran", "  quitter                → ferme la console (Échap aussi)"];
      if (unlocked) l.push("", "MODE MÉMO (tape 7274 pour le quitter)", "  liste                  → montre tes notes, numérotées", "  voir N                 → affiche la note N", "  ajouter NOM / TEXTE    → crée une note en une ligne ; le « / » se tape vraiment dans la console. Exemple : ajouter cours / Bonjour tout le monde", "  ajouter N NOM / TEXTE  → la crée au numéro N (si le N existe déjà : confirmation o/n avant d'écraser). Exemple : ajouter 2 maths / Pythagore", "  ajouter NOM            → note sur plusieurs lignes : tape le texte, puis une ligne vide pour finir", "  deplacer A B           → change le numéro d'une note : la note A passe au numéro B (les autres se décalent)", "  suppr N                → supprime la note N", "  coller N               → écrit la note N d'un coup dans la zone de texte où tu étais (clique dedans AVANT d'ouvrir la console)", "  frappe N [ms]          → l'écrit lettre par lettre (ms = vitesse, 45 par défaut)", "  fantome N              → chaque touche que tu tapes écrit la lettre suivante de la note", "", "RACCOURCIS (sans ouvrir la console)", "  Ctrl+Alt+K             → ouvre / ferme la console", "  Ctrl+Alt+1 … 9         → arme la note correspondante (mode fantôme) ; 3 appuis rapides = collée d'un coup", "  Ctrl+Alt+J             → lance / arrête le fantôme avec la dernière note", "  Ctrl+Alt+0 ou Échap    → arrête le fantôme");
      else l.push("", "Astuce : ↑ et ↓ rappellent les commandes précédentes.");
      l.forEach((x) => say(x, /^[A-ZÉ ]+(\(|$)/.test(x) ? "#ffe2bd" : "#ffc27a"));
    };
    const fun = (cmd, arg) => {
      const d = new Date();
      switch (cmd) {
        case "date": say(d.toLocaleDateString("fr-BE", { weekday: "long", day: "numeric", month: "long", year: "numeric" })); return true;
        case "heure": case "time": say(d.toLocaleTimeString("fr-BE")); return true;
        case "citation": say(pick(QUOTES)); return true;
        case "blague": say(pick(JOKES)); return true;
        case "de": case "dé": { const n = Math.max(2, Math.min(1000, Number(arg) || 6)); say(`🎲 d${n} → ${1 + Math.floor(Math.random() * n)}`); return true; }
        case "pile": case "face": say(Math.random() < 0.5 ? "pile" : "face"); return true;
        case "whoami": say("un geek, visiblement"); return true;
        case "uname": say("console 1.1 (navigateur) — " + (navigator.platform || "inconnu")); return true;
        case "echo": say(arg); return true;
      }
      if (window.consoleExt && window.consoleExt(cmd, arg, say)) return true; // commandes ajoutées par l'application hôte
      return false;
    };
    async function run(line) {
      say("$ " + line, "#ffe2bd");
      if (sendBuf) { // texte reçu d'une zone du document : on choisit le numéro (Entrée = premier libre)
        const sb = sendBuf, v = line.trim(); sendBuf = null; prompt();
        let k = -1; if (v) { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > maxNum()) return say(`Numéro impossible : choisis entre 1 et ${maxNum()}.`, RED); k = n - 1; }
        return putNote(k, sb.name, sb.text);
      }
      if (pend) { const f = pend; pend = null; prompt(); return /^(o|oui|y|yes)$/i.test(line.trim()) ? f() : say("annulé : rien n'a été modifié."); }
      if (multi) { // saisie multiligne
        if (line === "") { const txt = multi.lines.join("\n").trim(), mm = multi; multi = null; prompt(); if (!txt) return say("annulé : texte vide."); return putNote(mm.k, mm.name, txt); }
        multi.lines.push(line); return;
      }
      const m = line.match(/^(\S+)\s*(.*)$/); if (!m) return; const cmd = m[1].toLowerCase(), arg = m[2];
      if (line.trim() === "7274") { unlocked = !unlocked; prompt(); return say(unlocked ? "mode mémo activé." : "mode mémo désactivé.", "#b8793a"); }
      if (unlocked) await load();
      if (cmd === "aide") return help();
      if (fun(cmd, arg)) return;
      if (!unlocked && ["liste", "ls", "voir", "coller", "frappe", "fantome", "fantôme", "suppr", "rm", "ajouter", "+", "deplacer", "déplacer", "mv"].includes(cmd)) return say(`commande inconnue : ${cmd} — tapez « aide ».`, "#e08f8f");
      if (cmd === "liste" || cmd === "ls") return list();
      if (cmd === "vide" || cmd === "clear") { out.textContent = ""; return; }
      if (cmd === "quitter" || cmd === "exit") return closeTerm();
      if (cmd === "ajouter" || cmd === "+") {
        let rest = arg, k = -1; const mn = rest.match(/^(\d+)(?:\s+(.*))?$/);
        if (mn) { k = Number(mn[1]) - 1; rest = mn[2] || ""; if (k < 0 || k >= maxNum()) return say(`Numéro impossible : choisis entre 1 et ${maxNum()}.`, RED); }
        const sep = rest.search(/[\/|]/), name = (sep < 0 ? rest : rest.slice(0, sep)).trim() || `note ${k < 0 ? firstFree() + 1 : k + 1}`, one = sep < 0 ? "" : rest.slice(sep + 1).trim();
        if (one) return putNote(k, name, one.replace(/\\n/g, "\n"));
        multi = { name, k, lines: [] }; prompt("texte>"); return say("Tapez le texte (une ligne vide pour terminer).", "#b8793a");
      }
      if (cmd === "deplacer" || cmd === "déplacer" || cmd === "mv") {
        const [x, y] = arg.split(/\s+/).map(Number);
        if (!Number.isInteger(x) || !Number.isInteger(y) || x < 1 || y < 1 || x > items.length || y > maxNum() || !items[x - 1].text) return say(`Usage : deplacer ANCIEN NOUVEAU (ANCIEN = une note existante, NOUVEAU entre 1 et ${maxNum()}).`, RED);
        if (x === y) return say("Même numéro : rien à faire.");
        while (items.length < y) items.push(EMPTY());
        const it = items[x - 1], other = items[y - 1]; items[y - 1] = it; items[x - 1] = other; trim(); await save();
        say(other.text ? `« ${it.name} » prend le n° ${y} ; « ${other.name} » passe au n° ${x}.` : `« ${it.name} » passe du n° ${x} au n° ${y}.`); return list();
      }
      const i = nom(arg.split(/\s+/)[0]);
      if (["voir", "coller", "frappe", "fantome", "fantôme", "suppr", "rm"].includes(cmd)) {
        if (i < 0) return say("Numéro inconnu (voir « liste »).", "#e08f8f");
        const c = items[i]; lastIdx = i;
        if (cmd === "voir") return say(c.text);
        if (cmd === "suppr" || cmd === "rm") { items[i] = EMPTY(); trim(); await save(); return say(`supprimé : « ${c.name} »`); }
        const back = () => { closeTerm(); return refocus(); };
        if (cmd === "coller") { if (!(target && target.isConnected)) return say("Aucune zone de texte à remplir : cliquez d'abord dedans, puis rouvrez.", "#e08f8f"); back(); put(flat(c.text)); return; }
        if (cmd === "frappe") { if (!(target && target.isConnected)) return say("Aucune zone de texte à remplir.", "#e08f8f"); const ms = Math.max(5, Math.min(400, Number(arg.split(/\s+/)[1]) || 45)); back(); typeOut(flat(c.text), ms); return; }
        if (!(target && target.isConnected)) return say("Cliquez d'abord dans la zone où écrire.", "#e08f8f");
        back(); startGhost(i); return;
      }
      say(`commande inconnue : ${cmd} — tapez « aide ».`, "#e08f8f");
    }
    const hist = []; let hi = 0;
    inp.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); const v = inp.value; inp.value = ""; if (v.trim() || multi) { hist.push(v); hi = hist.length; } run(multi ? v : v.trim()); }
      else if (e.key === "Escape") { e.preventDefault(); closeTerm(); refocusSoon(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); if (hi > 0) inp.value = hist[--hi]; }
      else if (e.key === "ArrowDown") { e.preventDefault(); inp.value = hi < hist.length - 1 ? hist[++hi] : ""; hi = Math.min(hi + 1, hist.length); }
    }, true);
    ["keyup", "keypress", "input"].forEach((t) => inp.addEventListener(t, (e) => e.stopPropagation()));
    term._keep = { t: keepT, r: keepR };
    inp.focus(); load(true); setTimeout(() => inp.focus(), 0);
  }
  function closeTerm() { if (!term) return; term.remove(); term = null; sendHook = null; }
  window.__amplToggle = () => (term ? closeTerm() : openTerm()); // bouton « Console » visible sur téléphone (pas de Ctrl+Alt+K au tactile)
  // Proposé par l'application (menu clic droit d'une zone de texte) : seulement en mode mémo
  window.AMPL = {
    isOn: () => unlocked,
    send: async (text, name) => { if (!unlocked || !String(text || "").trim()) return false; await load(true); openTerm(); if (sendHook) sendHook(String(text).trim(), String(name || String(text).trim().split(/\s+/).slice(0, 4).join(" ")).slice(0, 60)); return true; },
  };
  const refocusSoon = () => setTimeout(refocus, 0);

  // ---- petit point discret (coin bas-droit) : la note est entièrement écrite
  function doneDot() {
    const d = document.createElement("div"); d.setAttribute("data-ampl-done", "1");
    d.style.cssText = "position:fixed;right:6px;bottom:6px;width:5px;height:5px;border-radius:50%;background:#ffb347;opacity:.55;z-index:2147483000;pointer-events:none;transition:opacity .6s";
    document.body.append(d); setTimeout(() => { d.style.opacity = "0"; }, 1200); setTimeout(() => d.remove(), 1900);
  }

  // ---- « fausse frappe » : le texte s'écrit tout seul, lettre par lettre
  function typeOut(text, ms) {
    const id = ++typing; let k = 0;
    const step = () => {
      if (id !== typing || !target || !target.isConnected) return;
      if (k >= text.length) return doneDot();
      if (document.activeElement !== target && !target.contains(document.activeElement)) refocus();
      const ch = text[k++]; put(ch);
      setTimeout(step, ms * (0.6 + Math.random() * 0.9) + (ch === " " && Math.random() < 0.12 ? ms * 4 : 0));
    };
    step();
  }

  // ---- mode fantôme : chaque vraie touche imprimable écrit la lettre suivante du copion
  function startGhost(i) { ghost = { text: flat(items[i].text), pos: 0 }; }
  function stopGhost() { ghost = null; }
  window.addEventListener("keydown", async (e) => {
    const k = e.key.toLowerCase();
    // Ctrl+Alt+1…9 : arme directement la note N (aucun terminal, aucun écran) ; ensuite chaque touche tapée écrit la lettre suivante. Ctrl+Alt+0 : stop.
    const dg = /^(?:Digit|Numpad)([0-9])$/.exec(e.code || "");
    if (dg && e.ctrlKey && e.altKey && !e.metaKey) {
      if (!unlocked) return;
      e.preventDefault(); e.stopPropagation();
      const n = Number(dg[1]); if (n === 0) return stopGhost();
      await load(); const c = items[n - 1]; if (!c || !c.text) return;
      closeTerm(); if (!editable(document.activeElement)) { if (!(target && target.isConnected)) return; refocus(); }
      lastIdx = n - 1;
      // trois appuis rapprochés sur le même chiffre : la note est collée d'un coup
      const now = Date.now(); tap = (lastDigit === n && now - lastDigitT < 900) ? tap + 1 : 1; lastDigit = n; lastDigitT = now;
      if (tap >= 3) { tap = 0; stopGhost(); put(flat(c.text)); doneDot(); return; }
      startGhost(n - 1); return;
    }
    if (e.ctrlKey && e.altKey && !e.metaKey && (k === "k" || k === "j" || e.code === "KeyK" || e.code === "KeyJ")) {
      e.preventDefault(); e.stopPropagation();
      if (e.code === "KeyJ" || k === "j") {
        if (ghost) return stopGhost();
        if (!unlocked) return;
        await load(); if (!items.length) return; if (!(target && target.isConnected)) return;
        const gi = Math.min(lastIdx, items.length - 1); if (!items[gi].text) return;
        refocus(); startGhost(gi); return;
      }
      return term ? closeTerm() : openTerm();
    }
    if (!ghost || inTerm(e.target)) return;
    if (e.key === "Escape") return stopGhost();
    if (e.key === "Backspace") { ghost.pos = Math.max(0, ghost.pos - 1); return; }
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    const a = document.activeElement; if (!editable(a)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (ghost.pos >= ghost.text.length) return stopGhost();
    put(ghost.text[ghost.pos++]);
    if (ghost.pos >= ghost.text.length) { stopGhost(); doneDot(); }
  }, true);
})();
