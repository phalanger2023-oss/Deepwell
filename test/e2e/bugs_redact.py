"""Signalements de bugs (dépôt + lecture admin + export Markdown) ; caviardage ; date à côté d'une case cochée."""
import sys, os, json, uuid; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 850}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    pg.goto(B + '/#/settings/bug'); pg.wait_for_selector('.settings-panel input.input', timeout=8000)
    pg.fill('.settings-panel input.input >> nth=0', 'Date bizarre'); pg.fill('.settings-panel textarea', 'Décrit ici'); pg.click('button:has-text("Envoyer")'); pg.wait_for_timeout(800)
    res = r.get(B + '/api/bugs').json()['reports']; assert len(res) == 1 and res[0]['title'] == 'Date bizarre', res
    md = r.get(B + '/api/bugs/export.md').text(); print(md[:200]); assert 'Date bizarre' in md and 'Décrit ici' in md
    pg.goto(B + '/#/settings/reports'); pg.wait_for_selector('[data-bug]', timeout=8000); pg.click('[data-bug] button:has-text("Corrigé")'); pg.wait_for_timeout(600)
    assert r.get(B + '/api/bugs?status=fixed').json()['reports'][0]['status'] == 'fixed'
    # caviardage
    ar = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Cav'})).json(); U = uuid.uuid4().hex[:5]
    r.put(B + f"/api/pages/{ar['id']}/blocks", headers=H, data=json.dumps({'blocks': [{'id': 'a' + U, 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('secret '), rt('mot de passe', color='redacted'), rt(' fin')]}}]}))
    pg.goto(B + '/#/page/' + ar['id']); pg.wait_for_selector('.editor .txt'); pg.wait_for_timeout(600)
    cs = pg.evaluate("(()=>{const e=document.querySelector('.c-redacted');const c=getComputedStyle(e);return [c.backgroundColor,c.color]})()"); print(cs); assert cs[0] in ('rgb(17, 17, 17)', 'rgb(0, 0, 0)')
    # applique le caviardage via la barre
    pg.locator('.editor .txt').first.click(); pg.evaluate("(()=>{const t=document.querySelector('.editor .txt');const n=t.firstChild;const r=document.createRange();r.setStart(n,0);r.setEnd(n,6);const s=getSelection();s.removeAllRanges();s.addRange(r);})()"); pg.wait_for_timeout(400)
    pg.click('.fmt-bar .fmt-A'); pg.click('.fp-item:has-text("REDACTED — barre noire")'); pg.wait_for_timeout(2500)
    got = r.get(B + f"/api/pages/{ar['id']}").json(); gb = got.get('blocks') or got['page']['blocks']; print(json.dumps(gb[0]['content']['rich_text'])[:300])
    assert any(x.get('annotations', {}).get('color') == 'redacted' and 'secret' in x['plain_text'] for x in gb[0]['content']['rich_text'])
    print('erreurs', errs); assert not errs; print('OK'); b.close()
