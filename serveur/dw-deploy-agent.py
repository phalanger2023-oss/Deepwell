#!/usr/bin/env python3
"""Script de mise à jour à distance (compte `julien`) : interroge DeepWell en SORTIE (HTTPS), exécute l'unique commande autorisée
`sudo deploy-julien <deepwell|pdm> <deploy|rebuild|rollback>` et renvoie la progression.
Ne reçoit jamais de commande libre : l'appli et l'action sont validées ici avant tout lancement. Bibliothèque standard seulement.
Configuration : /home/julien/.dw-deploy.env (DW_URL, DW_TOKEN), lisible par julien seulement."""
import json, os, re, subprocess, sys, threading, time, urllib.request

ENV = os.environ.get("DW_ENV", "/home/julien/.dw-deploy.env")
BASE = os.environ.get("DW_APPS_BASE", "/home/julien/apps")
APPS = {"deepwell": BASE + "/deepwell", "pdm": BASE + "/pdm"}
ACTIONS = {"deploy", "rebuild", "rollback"}
POLL_S, JOB_MAX_S = int(os.environ.get("DW_POLL_S", "8")), 30 * 60

def conf():
    c = {}
    for ln in open(ENV):
        if "=" in ln and not ln.lstrip().startswith("#"):
            k, v = ln.strip().split("=", 1); c[k] = v
    return c["DW_URL"].rstrip("/"), c["DW_TOKEN"]

URL, TOKEN = conf()

def post(path, data, timeout=20):
    req = urllib.request.Request(URL + path, json.dumps(data).encode(), {"Content-Type": "application/json", "Authorization": "Bearer " + TOKEN, "X-DW": "1", "User-Agent": "dw-deploy-agent"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read() or b"{}")

def head(app):
    try:
        return subprocess.run(["git", "-C", APPS[app], "rev-parse", "HEAD"], capture_output=True, text=True, timeout=10).stdout.strip()
    except Exception:
        return ""

def heads():
    return {a: h for a in APPS if re.fullmatch(r"[0-9a-f]{40}", h := head(a))}

def run_job(job):
    jid, app, action = job["id"], job["app"], job["action"]
    if app not in APPS or action not in ACTIONS:
        post("/api/deploy/agent/report", {"id": jid, "chunk": "Demande refusée par le script du serveur.\n", "done": True, "exit_code": 2}); return
    buf, lock, last = [], threading.Lock(), [0.0]
    def flush(force=False, final=None):
        with lock:
            n = len(buf)
            if not n and not final: return True
            if not force and not final and time.time() - last[0] < 3: return True
            data = "".join(buf[:n])
        body = {"id": jid, "chunk": data}
        if final: body.update(final)
        try:
            post("/api/deploy/agent/report", body)
        except Exception:
            return False   # DeepWell redémarre peut-être (c'est lui qu'on met à jour) : on garde le texte et on réessaie
        with lock: del buf[:n]   # seulement ce qui vient d'être envoyé
        last[0] = time.time(); return True
    cmd = os.environ.get("DW_DEPLOY_CMD", "sudo -n /usr/local/sbin/deploy-julien").split() + [app, action]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
    t0 = time.time()
    def reader():
        for ln in p.stdout:
            with lock: buf.append(ln)
            flush()
    th = threading.Thread(target=reader, daemon=True); th.start()
    while th.is_alive():
        th.join(2); flush()
        if time.time() - t0 > JOB_MAX_S:
            p.kill()
            with lock: buf.append("\n[arrêté : durée maximale dépassée]\n")
            break
    code = p.wait(); th.join(5)
    final = {"done": True, "exit_code": code, "sha": head(app)}
    deadline = time.time() + 15 * 60
    while time.time() < deadline:   # le résultat final est renvoyé tant que DeepWell n'a pas fini de redémarrer
        if flush(force=True, final=final): return
        time.sleep(5)

def main():
    while True:
        try:
            r = post("/api/deploy/agent/poll", {"heads": heads()})
            if r.get("job"): run_job(r["job"])
        except Exception as e:
            print("poll:", e, file=sys.stderr, flush=True)
        time.sleep(POLL_S)

if __name__ == "__main__":
    main()
