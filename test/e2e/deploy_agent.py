"""Script serveur (dw-deploy-agent) contre une vraie instance : prise de demande, progression, échec, version déployée, retour arrière refusé sans historique."""
import sys, os, json, time, subprocess, urllib.request, http.cookiejar, tempfile
sys.path.insert(0, os.path.dirname(__file__))
from dwh import B, H
jar = http.cookiejar.CookieJar(); op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
def call(m, path, d=None, hdr=None):
    r = urllib.request.Request(B + path, json.dumps(d).encode() if d is not None else None, {'Content-Type': 'application/json', 'X-DW': '1', **(hdr or {})}, method=m)
    try:
        with op.open(r) as x: return x.status, json.loads(x.read() or b'{}')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
st, _ = call('POST', '/api/auth/register', {'email': 'o@b.fr', 'name': 'O', 'password': 'motdepasse1'})
if st != 200: call('POST', '/api/auth/login', {'email': 'o@b.fr', 'password': 'motdepasse1'})
tok = call('POST', '/api/deploy/token', {})[1]['token']
env = tempfile.NamedTemporaryFile('w', suffix='.env', delete=False); env.write(f'DW_URL={B}\nDW_TOKEN={tok}\n'); env.close()
agent = subprocess.Popen([sys.executable, 'serveur/dw-deploy-agent.py'], env={**os.environ, 'DW_ENV': env.name, 'DW_DEPLOY_CMD': '/tmp/agt/fake-deploy.sh', 'DW_POLL_S': '1', 'DW_APPS_BASE': '/tmp/agt/apps'})
try:
    for _ in range(15):
        s = call('GET', '/api/deploy/status')[1]
        if s['agent']['online']: break
        time.sleep(1)
    assert s['agent']['online'] and s['agent']['configured'], s['agent']
    assert s['apps']['deepwell']['deployed'], 'le script doit transmettre la version déployée'
    print('en ligne, version déployée', s['apps']['deepwell']['deployed'][:8])
    st, r = call('POST', '/api/deploy/request', {'app': 'deepwell', 'action': 'deploy'}); assert st == 200, (st, r)
    for _ in range(20):
        j = call('GET', f"/api/deploy/jobs/{r['id']}")[1]
        if j['status'] in ('done', 'failed'): break
        time.sleep(1)
    print(j['status'], repr(j['log'])); assert j['status'] == 'done' and '== fake deepwell deploy' in j['log'] and 'ligne 2' in j['log']
    st, r = call('POST', '/api/deploy/request', {'app': 'pdm', 'action': 'rebuild'}); assert st == 200
    for _ in range(20):
        j = call('GET', f"/api/deploy/jobs/{r['id']}")[1]
        if j['status'] in ('done', 'failed'): break
        time.sleep(1)
    print(j['status'], j['exit_code']); assert j['status'] == 'failed' and j['exit_code'] == 1 and 'échec simulé' in j['log']
    assert call('POST', '/api/deploy/request', {'app': 'pdm', 'action': 'rollback'})[0] == 409
    print('OK')
finally:
    agent.kill()
