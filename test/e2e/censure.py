"""Zones de censure : surlignage noir, texte chiffré, seul le créateur lit (double-clic) ; conversion des anciens REDACTED ; /censure ; menu du créateur."""
import sys, os, json, uuid; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 850}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request; U = uuid.uuid4().hex[:5]
    a = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Censure'})).json()
    # un ancien REDACTED envoyé à l'enregistrement est converti : jamais de texte en clair
    r.put(B + f"/api/pages/{a['id']}/blocks", headers=H, data=json.dumps({'blocks': [{'id': 'a' + U, 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('Sujet '), rt('SCP-173', color='expunged'), rt(' et texte libre')]}}]}))
    pg.goto(B + '/#/page/' + a['id']); pg.wait_for_selector('.atom-dw_censure'); pg.wait_for_timeout(500)
    assert 'SCP-173' not in json.dumps(r.get(B + f"/api/pages/{a['id']}").json())
    assert 'SCP-173' not in pg.inner_text('.editor')
    z = '.atom-dw_censure'
    cs = pg.evaluate("(()=>{const e=document.querySelector('.atom-dw_censure');const c=getComputedStyle(e);return [c.backgroundColor,c.color,getComputedStyle(e,'::after').content]})()"); print(cs)
    assert cs[0] == 'rgb(0, 0, 0)' and cs[2] in ('none', 'normal'), cs
    # double-clic par le créateur = lecture, puis masquage au clic ailleurs
    pg.dblclick(z); pg.wait_for_timeout(500)
    assert pg.inner_text(z) == 'SCP-173', pg.inner_text(z)
    pg.click('.editor .txt', position={'x': 3, 'y': 8}); pg.wait_for_timeout(300)
    assert 'SCP-173' not in pg.inner_text('.editor')
    # un autre utilisateur ne peut pas lire : double-clic refusé
    me = pg.evaluate("window.dwUserId()"); pg.evaluate("window.dwUserId = () => 'autre-utilisateur'")
    pg.dblclick(z); pg.wait_for_timeout(400); assert 'SCP-173' not in pg.inner_text('.editor'); pg.evaluate(f"window.dwUserId = () => '{me}'")
    # sélection + bouton de la barre
    pg.evaluate("(()=>{const t=document.querySelector('.editor .txt');const n=[...t.childNodes].find(x=>x.nodeType===3&&x.textContent.includes('texte libre'));const i=n.textContent.indexOf('texte libre');const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+5);const s=getSelection();s.removeAllRanges();s.addRange(r)})()")
    pg.click('.fmt-bar button[title^="Zone de censure"]'); pg.wait_for_timeout(900)
    assert pg.locator(z).count() == 2
    pg.wait_for_timeout(1800); blob = json.dumps(r.get(B + f"/api/pages/{a['id']}").json()); assert '"texte"' not in blob and 'texte libre' not in blob
    # menu du créateur : retirer la censure
    pg.locator(z).first.click(button='right'); pg.wait_for_selector('.ctx-menu'); pg.click('.ctx-menu >> text=Retirer la censure'); pg.wait_for_timeout(1500)
    assert pg.locator(z).count() == 1 and 'SCP-173' in pg.inner_text('.editor')
    # /censure : zone créée depuis le menu « / »
    pg.click('.editor .txt', position={'x': 400, 'y': 8}); pg.keyboard.press('End'); pg.keyboard.type(' /censure'); pg.wait_for_timeout(500); pg.keyboard.press('Enter'); pg.wait_for_selector('.modal input')
    pg.fill('.modal input', 'Mot de passe : 1234'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
    assert pg.locator(z).count() == 2
    pg.wait_for_timeout(1800); assert '1234' not in json.dumps(r.get(B + f"/api/pages/{a['id']}").json())
    print('erreurs', errs); assert not errs; print('OK'); b.close()
