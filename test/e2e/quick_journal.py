import sys, os, json, threading
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
from http.server import BaseHTTPRequestHandler, HTTPServer
from playwright.sync_api import sync_playwright

got = []
state = {'doc': 'JDC.pdf'}
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _send(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self): self._send(200 if self.headers.get('X-PDM-Key') == 'k123' else 401, {'ok': True})
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or b'{}')
        if self.path == '/api/integration/journal':
            if body.get('doc'): state['doc'] = body['doc']
            return self._send(200, {'doc': state['doc'], 'docs': ['JDC.pdf', 'Autre journal.pdf']})
        if self.path == '/api/integration/quick-days':
            return self._send(200, {'days': [{'date': '2026-12-14', 'label': 'Lundi 14/12', 'error': None, 'courses': [{'key': 'MATH', 'rows': 2, 'row': 1, 'periods': [1, 2]}, {'key': 'EN', 'rows': 1, 'row': 3, 'periods': [3]}]}], 'doc': 'JDC.pdf', 'echo': body.get('days_line')})
        if self.path == '/api/integration/quick':
            if body.get('rows'):
                got.append((self.headers.get('X-PDM-Key'), body)); r = body['rows']
                return self._send(200, {'ok': ['x'] * len(r), 'errors': [], 'doc': 'JDC.pdf', 'placed': [{'date': x['date'], 'key': x['key'], 'text': x['text'], 'rows': 1, 'done': 1} for x in r]})
            got.append((self.headers.get('X-PDM-Key'), body))
            if 'P90' in body['line']: return self._send(200, {'ok': [], 'errors': ["« P90 » n'est pas dans le journal du 14/12 — codes ce jour : EN, MATH"], 'doc': 'JDC.pdf'})
            if body.get('repeat'):
                r = body['repeat']; assert r == [{'date': '2026-12-14', 'key': 'MATH', 'text': 'test'}], r
                return self._send(200, {'ok': ['14/12 MATH'], 'errors': [], 'doc': 'JDC.pdf', 'placed': [{'date': '2026-12-14', 'key': 'MATH', 'text': 'test', 'rows': 2, 'done': 2}]})
            return self._send(200, {'ok': ['14/12 EN', '14/12 MATH'], 'errors': [], 'doc': 'JDC.pdf', 'placed': [
                {'date': '2026-12-14', 'key': 'EN', 'text': 'idioms ex 4', 'rows': 1, 'done': 1}, {'date': '2026-12-14', 'key': 'MATH', 'text': 'test', 'rows': 2, 'done': 1}]})
        self._send(200, {'ok': True})
srv = HTTPServer(('127.0.0.1', 5098), H); threading.Thread(target=srv.serve_forever, daemon=True).start()

with sync_playwright() as pw:
    br = pw.chromium.launch(); pg = br.new_page(viewport={'width': 1200, 'height': 900})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg)
    # PDM non relié : message clair
    pg.goto(B + '/#/settings'); pg.wait_for_timeout(600)
    r = pg.evaluate("""async()=>{const r=await fetch('/api/pdm/config',{method:'PUT',credentials:'same-origin',headers:{'X-DW':'1','Content-Type':'application/json'},body:JSON.stringify({url:'http://127.0.0.1:5098',key:'k123'})});return r.status}""")
    assert r == 200, r
    pg.keyboard.press('Alt+j'); pg.wait_for_selector('#quickInput', state='visible')
    pg.fill('#quickInput', 'ven EN idioms ex 4 ; MATH test'); pg.keyboard.press('Enter')
    pg.wait_for_selector('.qk-feed .qk-chip.ok:has-text("EN")', timeout=5000)
    assert pg.input_value('#quickInput') == '' and 'Entrée : recopier sur la 2e heure' in pg.inner_text('.qk-feed')
    # Entrée sur champ vide : seul le cours de 2 heures est recopié (le cours d'une heure est ignoré)
    pg.keyboard.press('Enter'); pg.wait_for_selector('.qk-chip.ok:has-text("2e heure")', timeout=5000)
    assert 'Entrée' not in pg.inner_text('.qk-feed')
    pg.keyboard.press('Enter'); pg.wait_for_selector('.qk-chip.info:has-text("Rien à recopier")', timeout=5000)
    pg.fill('#quickInput', 'ven EN idioms ex 4 ; MATH test'); pg.keyboard.press('Enter'); pg.wait_for_selector('.qk-chip.rep', timeout=5000)
    key, body = [g for g in got if g[1].get('line')][-1]; assert key == 'k123' and body['line'].startswith('ven EN') and len(body['today']) == 10 and body['user_id'], body
    # /rempli : tableau d'un jour, une ligne par période, envoi groupé
    pg.fill('#quickInput', '/rempli lundi'); pg.keyboard.press('Enter'); pg.wait_for_selector('.qk-table input', timeout=5000)
    assert pg.locator('.qk-table input').count() == 3 and 'Lundi 14/12' in pg.inner_text('.qk-dh')
    ins = pg.locator('.qk-table input'); ins.nth(0).fill('devoir'); pg.click('.qk-dn >> nth=0'); assert ins.nth(1).input_value() == 'devoir'
    ins.nth(2).fill('quiz'); pg.keyboard.press('Control+Enter'); pg.wait_for_selector('.qk-chip.ok:has-text("3 lignes")', timeout=5000)
    rb = [g[1] for g in got if g[1].get('rows')][-1]['rows']; assert [(r['key'], r['text'], r['row']) for r in rb] == [(1, 'devoir', 0), (2, 'devoir', 0), (3, 'quiz', 0)], rb
    assert not pg.is_visible('.qk-table')
    pg.fill('#quickInput', '14/12/2026 P90 x'); pg.keyboard.press('Enter'); pg.wait_for_selector('.qk-chip.err', timeout=5000)
    assert 'P90' in pg.inner_text('.qk-feed') and 'MATH' in pg.inner_text('.qk-feed')
    assert pg.inner_text('.qk-jname') == 'JDC'
    pg.click('.qk-jbtn'); pg.select_option('.qk-sel', 'Autre journal.pdf'); pg.wait_for_selector('.qk-jname:has-text("Autre journal")', timeout=5000)
    assert state['doc'] == 'Autre journal.pdf'
    pg.keyboard.press('Escape'); assert not pg.is_visible('#quickBar')
    # le raccourci marche aussi depuis une page
    pg.goto(B + '/'); pg.wait_for_timeout(500); pg.keyboard.press('Alt+j'); assert pg.is_visible('#quickInput')
    pg.evaluate("""()=>fetch('/api/pdm/config',{method:'DELETE',credentials:'same-origin',headers:{'X-DW':'1'}})""")
    pg.fill('#quickInput', 'EN x'); pg.keyboard.press('Enter'); pg.wait_for_selector('.qk-chip.err', timeout=5000)
    assert 'pas relié' in pg.inner_text('.qk-feed'), pg.inner_text('.qk-feed')
    assert not errs, errs
    br.close()
print('OK quick journal')
