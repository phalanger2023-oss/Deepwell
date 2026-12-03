"""Menu // (classes + définition), mots des classes remplacés (réglage dév.), menu : (emoji) et :nom: ."""
import sys, os, json, uuid; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 850}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    a = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Menus'})).json()
    pg.goto(B + '/#/page/' + a['id']); pg.wait_for_selector('.editor .txt'); pg.locator('.editor .txt').first.click()
    # // : classes
    pg.keyboard.type('//thau'); pg.wait_for_timeout(500)
    first = pg.inner_text('.slash-menu .slash-item.sel'); print(first); assert 'Thaumiel' in first and 'valeur importante' in first
    pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    at = pg.locator('.atom-dw_class'); assert at.count() == 1 and at.inner_text() == 'Thaumiel'
    pg.hover('.atom-dw_class'); pg.wait_for_timeout(300)
    assert pg.evaluate("getComputedStyle(document.querySelector('.atom-dw_class'),'::after').opacity") == '1'
    assert 'auteur' in pg.get_attribute('.atom-dw_class', 'data-def')
    # une URL « https:// » ne déclenche pas le menu //
    pg.keyboard.press('End'); pg.keyboard.type(' https://exemple.fr'); pg.wait_for_timeout(300); assert pg.locator('.slash-menu:not([hidden])').count() == 0
    # emoji : « :tada » puis Entrée ; « :tada: » direct
    pg.keyboard.type(' :tada'); pg.wait_for_timeout(900); em = pg.inner_text('.slash-menu .slash-item.sel'); print(em); assert '🎉' in em
    pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    pg.keyboard.type(' :fire:'); pg.wait_for_timeout(500)
    txt = pg.inner_text('.editor .txt'); print(repr(txt)); assert '🎉' in txt and '🔥' in txt and ':fire:' not in txt
    # classes en base : mention dw_class
    pg.wait_for_timeout(1500); gb = r.get(B + f"/api/pages/{a['id']}").json(); c = json.dumps(gb['blocks'][0]['content']); assert 'dw_class' in c
    # réglage mode développeur : remplacement automatique des mots
    r.put(B + '/api/settings', headers=H, data=json.dumps({'dev_mode': '1', 'dw_class_auto': '1'}))
    b2 = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Auto'})).json()
    r.put(B + f"/api/pages/{b2['id']}/blocks", headers=H, data=json.dumps({'blocks': [{'id': 'z1', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('Ceci est Archon et Hypota-Thaumiel ok')]}}]}))
    pg.goto(B + '/#/page/' + b2['id']); pg.reload(); pg.wait_for_selector('.atom-dw_class'); n = pg.locator('.atom-dw_class').count(); print(n); assert n == 2
    print(pg.locator('.atom-dw_class').nth(1).inner_text(), pg.get_attribute('.atom-dw_class >> nth=1', 'data-def'))
    r.put(B + '/api/settings', headers=H, data=json.dumps({'dev_mode': '0', 'dw_class_auto': '0'}))
    print('erreurs', errs); assert not errs; print('OK'); b.close()
