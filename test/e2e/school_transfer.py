"""Base scolaire : déplacer / copier un fichier d'une fiche vers une autre (Google simulé par /tmp/dwt/mock.mjs, serveur sur :3056)."""
import sys, json, subprocess, os, time, sqlite3, urllib.request
from playwright.sync_api import sync_playwright
import shutil; shutil.rmtree('/tmp/dwt/data', ignore_errors=True); os.makedirs('/tmp/dwt/data', exist_ok=True); open('/tmp/dwt/mock.log', 'w').close()
env = dict(os.environ, DATA_DIR='/tmp/dwt/data', PORT='3056', NODE_OPTIONS='--import /tmp/dwt/mock.mjs', GOOGLE_CLIENT_ID='x', GOOGLE_CLIENT_SECRET='y')
srv = subprocess.Popen(['node', 'server/index.js'], env=env, stdout=open('/tmp/dwt/srv.log', 'w'), stderr=subprocess.STDOUT)
try:
    B = 'http://127.0.0.1:3056'; H = {'x-dw': '1', 'content-type': 'application/json'}
    for _ in range(40):
        try: urllib.request.urlopen(B); break
        except Exception: time.sleep(.3)
    with sync_playwright() as p:
        br = p.chromium.launch(); pg = br.new_context().new_page(); r = pg.request
        res = r.post(B + '/api/auth/register', headers=H, data=json.dumps({'email': 'a@test.fr', 'name': 'Admin', 'password': 'motdepasse1'}))
        if res.status != 200: r.post(B + '/api/auth/login', headers=H, data=json.dumps({'email': 'a@test.fr', 'password': 'motdepasse1'}))
        uid = r.get(B + '/api/auth/me', headers=H).json().get('id') or r.get(B + '/api/auth/me', headers=H).json()['user']['id']
        db = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Cours', 'kind': 'database'})).json()['id']
        r.patch(B + f'/api/pages/{db}', headers=H, data=json.dumps({'props': {'dw_school': {'enabled': True, 'options': {'drive': True}}}, 'schema': {'Name': {'id': 'title', 'name': 'Name', 'type': 'title', 'title': {}}}}))
        mk = lambda t: r.post(B + '/api/pages', headers=H, data=json.dumps({'title': t, 'parent_id': db})).json()['id']
        a, b = mk('Chapitre A'), mk('Chapitre B')
        import importlib
        con = sqlite3.connect('/tmp/dwt/data/deepwell.db') if os.path.exists('/tmp/dwt/data/deepwell.db') else None
        assert con, os.listdir('/tmp/dwt/data')
        enc = subprocess.run(['node', '-e', "import('./server/drive.js').then(m=>console.log(m.enc('rt')))"], env=env, capture_output=True, text=True).stdout.strip()
        con.execute('INSERT OR REPLACE INTO drive_tokens(user_id,refresh_token,email) VALUES(?,?,?)', (uid, enc, 'a@b.c'))
        # une fiche A avec 2 fichiers (envoyé + rattaché) ; dossier Drive « existant » pour B créé par le serveur
        for i, (kind, did) in enumerate([('upload', 'fileUploadAAAAAAAA1'), ('link', 'fileLinkAAAAAAAAA2')]):
            con.execute('INSERT INTO school_files(id,page_id,drive_id,name,mime,size,kind,created_at) VALUES(?,?,?,?,?,?,?,?)', (f'sf{i}', a, did, f'doc{i}.pdf', 'application/pdf', 10, kind, 1))
        con.commit()
        sib = r.get(B + f'/api/school/pages/{a}/siblings', headers=H).json(); print(sib); assert [x['id'] for x in sib['pages']] == [b]
        bad = r.post(B + '/api/school/files/sf0/transfer', headers=H, data=json.dumps({'to_page_id': a, 'mode': 'move'})); assert bad.status == 400, bad.text()
        cp = r.post(B + '/api/school/files/sf1/transfer', headers=H, data=json.dumps({'to_page_id': b, 'mode': 'copy'})); print(cp.text()); assert cp.status == 200
        cp2 = r.post(B + '/api/school/files/sf1/transfer', headers=H, data=json.dumps({'to_page_id': b, 'mode': 'copy'})); assert cp2.status == 400, 'doublon refusé'
        cu = r.post(B + '/api/school/files/sf0/transfer', headers=H, data=json.dumps({'to_page_id': b, 'mode': 'copy'})); print(cu.text()); assert cu.status == 200
        n = lambda pid: con.execute('SELECT COUNT(*) FROM school_files WHERE page_id=?', (pid,)).fetchone()[0]
        assert n(a) == 2 and n(b) == 2, (n(a), n(b))
        mv = r.post(B + '/api/school/files/sf0/transfer', headers=H, data=json.dumps({'to_page_id': b, 'mode': 'move'})); print(mv.text()); assert mv.status == 200, mv.text()
        con2 = sqlite3.connect('/tmp/dwt/data/deepwell.db'); cnt = lambda pid: con2.execute('SELECT COUNT(*) FROM school_files WHERE page_id=?', (pid,)).fetchone()[0]
        assert cnt(a) == 1 and cnt(b) == 3, (cnt(a), cnt(b))
        log = open('/tmp/dwt/mock.log').read(); assert 'addParents=' in log and '/copy' in log, log[-800:]
        info = r.get(B + f'/api/school/pages/{b}', headers=H).json(); print([f['name'] for f in info['files']]); assert len(info['files']) == 3
        ck = r.post(B + f'/api/school/pages/{b}/check', headers=H, data='{}'); print(ck.text()[:400]); assert ck.status == 200
        j = ck.json(); assert isinstance(j['lost'], list) and isinstance(j['added'], list)
        assert any(x['name'] in ('copie', 'doc0.pdf') for x in j['lost']), 'fichiers absents du dossier Drive simulé signalés'
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(B + '/#/page/' + b); pg.wait_for_selector('.sf-row', timeout=10000)
        assert pg.locator('.sf-row').count() == 3
        pg.locator('.sf-row', has_text='copie').locator('button[aria-label="Déplacer ou copier"]').click(); pg.wait_for_selector('.modal select')
        pg.locator('.modal select').select_option(label='Chapitre A'); pg.locator('.modal button.primary').click(); pg.wait_for_timeout(1200)
        assert pg.locator('.sf-row').count() == 2, pg.locator('.sf-row').count()
        assert cnt(a) == 2 and cnt(b) == 2, (cnt(a), cnt(b))
        print('erreurs', errs); assert not errs
        print('OK'); br.close()
finally:
    srv.terminate()
