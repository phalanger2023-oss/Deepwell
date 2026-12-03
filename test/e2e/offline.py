"""Hors ligne : une modification faite sans réseau est gardée puis envoyée au retour de la connexion."""
import sys, os, json, uuid; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1200, 'height': 800}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request; U = uuid.uuid4().hex[:5]
    ar = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Hors'})).json()
    r.put(B + f"/api/pages/{ar['id']}/blocks", headers=H, data=json.dumps({'blocks': [{'id': 'a' + U, 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('base')]}}]}))
    pg.goto(B + '/#/page/' + ar['id']); pg.wait_for_selector('.editor .txt'); pg.wait_for_timeout(1500)
    assert pg.evaluate("navigator.serviceWorker.getRegistration().then(r=>!!r)"), 'service worker'
    ctx.set_offline(True)
    pg.locator('.editor .txt').first.click(); pg.keyboard.press('End'); pg.keyboard.type(' hors-ligne'); pg.wait_for_timeout(2000)
    q = pg.evaluate("localStorage.getItem('dw_offline_queue')"); print('FILE', (q or '')[:120]); assert q and 'hors-ligne' in q
    got = r.get(B + f"/api/pages/{ar['id']}").json(); assert 'hors-ligne' not in json.dumps(got), 'pas encore envoyé'
    ctx.set_offline(False); pg.evaluate("window.dispatchEvent(new Event('online'))"); pg.wait_for_timeout(2500)
    got = r.get(B + f"/api/pages/{ar['id']}").json(); assert 'hors-ligne' in json.dumps(got), 'synchronisé'
    assert not pg.evaluate("localStorage.getItem('dw_offline_queue')") or pg.evaluate("localStorage.getItem('dw_offline_queue')") == '{}'
    print('erreurs', errs); assert not errs; print('OK'); b.close()
