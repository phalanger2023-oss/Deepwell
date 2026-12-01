/* AMPL — « Aide-Mémoire Parfaitement Légal » (aucun rapport avec une quelconque antisèche).
   Petit terminal caché, identique dans DeepWell et PDM : des notes de texte liées au compte DeepWell, qu'on peut coller dans la zone
   où l'on écrit, « taper » à l'écran lettre par lettre, ou faire sortir à la place de ses vraies frappes (mode fantôme).
   Raccourcis volontairement absents des menus et de l'aide : Ctrl+Alt+K ouvre/ferme le terminal, Ctrl+Alt+J lance/arrête le mode fantôme, Ctrl+Alt+1…9 arme directement la note N (Ctrl+Alt+0 : stop). */
(() => {
  if (window.__ampl) return; window.__ampl = true;
  const API = "/api/copion", CK = "ampl_cache_v1";
  let items = null, term = null, target = null, ghost = null, lastIdx = 0, typing = 0;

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
  async function load() {
    if (items) return items;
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
  const css = "position:fixed;left:12px;bottom:12px;width:min(480px,calc(100vw - 24px));height:min(280px,50vh);z-index:2147483000;background:rgba(12,14,12,.94);color:#8fe28f;font:13px/1.45 ui-monospace,Menlo,Consolas,monospace;border:1px solid #2e5a2e;border-radius:8px;box-shadow:0 8px 30px rgba(0,0,0,.45);display:flex;flex-direction:column;overflow:hidden";
  function openTerm() {
    if (term) return;
    const keepT = target, keepR = savedRange;
    term = document.createElement("div"); term.style.cssText = css; term.setAttribute("data-ampl", "1");
    const out = document.createElement("div"); out.style.cssText = "flex:1;overflow:auto;padding:8px 10px;white-space:pre-wrap;word-break:break-word";
    const row = document.createElement("div"); row.style.cssText = "display:flex;gap:6px;padding:6px 10px;border-top:1px solid #1f3b1f";
    const ps = document.createElement("span"); const inp = document.createElement("input");
    inp.type = "text"; inp.spellcheck = false; inp.autocomplete = "off"; inp.style.cssText = "flex:1;background:transparent;border:0;outline:0;color:#c8f7c8;font:inherit;min-width:0";
    row.append(ps, inp); term.append(out, row); document.body.append(term);
    const prompt = (t) => { ps.textContent = t || "rien-à-signaler$"; };
    const say = (t, c) => { const d = document.createElement("div"); d.textContent = t; if (c) d.style.color = c; out.append(d); out.scrollTop = out.scrollHeight; };
    prompt();
    say("AMPL v1.0 — Aide-Mémoire Parfaitement Légal™", "#d8ffd8");
    say("Aucun rapport avec une quelconque antisèche. Tapez « aide ».", "#5f9f5f");
    let multi = null;
    const nom = (a) => { const k = Number(a); return Number.isInteger(k) && k >= 1 && k <= items.length ? k - 1 : -1; };
    const list = () => { if (!items.length) return say("(rien — comme votre conscience)", "#5f9f5f"); items.forEach((c, i) => say(`${i + 1}. ${c.name}  [${c.text.length} car.]`)); };
    const help = () => ["liste · voir N · ajouter NOM  (puis le texte, ligne vide pour finir)", "ajouter NOM | texte en une ligne", "coller N      → écrit le texte d'un coup dans la zone", "frappe N [ms] → le « tape » lettre par lettre", "fantome N     → vos touches font sortir le texte (Échap ou Ctrl+Alt+J : stop)", "suppr N · vide · quitter (ou Échap)"].forEach((l) => say(l, "#9fd89f"));
    async function run(line) {
      say("$ " + line, "#d8ffd8");
      if (multi) { // saisie multiligne
        if (line === "") { const txt = multi.lines.join("\n").trim(); const n = multi.name; multi = null; prompt(); if (!txt) return say("annulé : texte vide."); items.push({ name: n, text: txt }); say((await save()) ? `ajouté : « ${n} » (${txt.length} car.)` : "ajouté sur cet appareil (synchro impossible pour l'instant)."); return; }
        multi.lines.push(line); return;
      }
      const m = line.match(/^(\S+)\s*(.*)$/); if (!m) return; const cmd = m[1].toLowerCase(), arg = m[2];
      await load();
      if (cmd === "aide" || cmd === "?") return help();
      if (cmd === "liste" || cmd === "ls") return list();
      if (cmd === "vide" || cmd === "clear") { out.textContent = ""; return; }
      if (cmd === "quitter" || cmd === "exit") return closeTerm();
      if (cmd === "ajouter" || cmd === "+") {
        const [n, ...rest] = arg.split("|"), name = (n || "").trim() || `copion ${items.length + 1}`, one = rest.join("|").trim();
        if (one) { items.push({ name, text: one.replace(/\\n/g, "\n") }); return say((await save()) ? `ajouté : « ${name} »` : "ajouté sur cet appareil (synchro impossible pour l'instant)."); }
        multi = { name, lines: [] }; prompt("texte>"); return say("Tapez le texte (une ligne vide pour terminer).", "#5f9f5f");
      }
      const i = nom(arg.split(/\s+/)[0]);
      if (["voir", "coller", "frappe", "fantome", "fantôme", "suppr", "rm"].includes(cmd)) {
        if (i < 0) return say("Numéro inconnu (voir « liste »).", "#e08f8f");
        const c = items[i]; lastIdx = i;
        if (cmd === "voir") return say(c.text);
        if (cmd === "suppr" || cmd === "rm") { items.splice(i, 1); await save(); return say(`supprimé : « ${c.name} »`); }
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
    load(); setTimeout(() => inp.focus(), 0);
  }
  function closeTerm() { if (!term) return; term.remove(); term = null; }
  const refocusSoon = () => setTimeout(refocus, 0);

  // ---- « fausse frappe » : le texte s'écrit tout seul, lettre par lettre
  function typeOut(text, ms) {
    const id = ++typing; let k = 0;
    const step = () => {
      if (id !== typing || k >= text.length || !target || !target.isConnected) return;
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
      e.preventDefault(); e.stopPropagation();
      const n = Number(dg[1]); if (n === 0) return stopGhost();
      await load(); const c = items[n - 1]; if (!c) return;
      closeTerm(); if (!editable(document.activeElement)) { if (!(target && target.isConnected)) return; refocus(); }
      lastIdx = n - 1; startGhost(n - 1); return;
    }
    if (e.ctrlKey && e.altKey && !e.metaKey && (k === "k" || k === "j" || e.code === "KeyK" || e.code === "KeyJ")) {
      e.preventDefault(); e.stopPropagation();
      if (e.code === "KeyJ" || k === "j") {
        if (ghost) return stopGhost();
        await load(); if (!items.length) return; if (!(target && target.isConnected)) return;
        refocus(); startGhost(Math.min(lastIdx, items.length - 1)); return;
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
    if (ghost.pos >= ghost.text.length) stopGhost();
  }, true);
})();
