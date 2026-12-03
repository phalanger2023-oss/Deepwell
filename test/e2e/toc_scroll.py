"""Sommaire (bloc + rail) amène au bon titre sur une longue page ; ajouter une ligne en bas garde le curseur visible."""
import sys, os, json, uuid; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
U = uuid.uuid4().hex[:6]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 700}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    a = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Longue'})).json()
    bl = [{'id': f'toc{U}', 'parent_id': None, 'type': 'table_of_contents', 'content': {}}]
    for i in range(12):
        bl.append({'id': f'h{i}{U}', 'parent_id': None, 'type': 'heading_2', 'content': {'rich_text': [rt(f'Partie {i}')]}})
        for j in range(10): bl.append({'id': f'p{i}_{j}{U}', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt(f'Ligne {i}.{j} ' + 'texte ' * 25)]}})
    assert r.put(B + f"/api/pages/{a['id']}/blocks", headers=H, data=json.dumps({'blocks': bl})).ok
    pg.goto(B + '/#/page/' + a['id']); pg.wait_for_selector('.t-heading_2'); pg.wait_for_timeout(1200)
    def check(label):
        pg.wait_for_timeout(2400)
        y = pg.evaluate("(()=>{const h=[...document.querySelectorAll('.t-heading_2')].find(x=>x.textContent.includes('Partie 11'));return h.getBoundingClientRect().top})()")
        print(label, y); assert 40 < y < 200, (label, y)
    link = pg.locator('.t-table_of_contents a').filter(has_text='Partie 11').first
    link.click(); check('bloc')
    pg.evaluate("window.scrollTo(0,0); document.querySelectorAll('*').forEach(e=>{if(e.scrollTop)e.scrollTop=0})"); pg.wait_for_timeout(500)
    # ajouter une ligne en bas : cliquer sous le dernier bloc, taper, Entrée plusieurs fois
    last = pg.locator('.editor .t-paragraph .txt').last; last.scroll_into_view_if_needed(); pg.wait_for_timeout(600); last.click(position={'x': 5, 'y': 8}); pg.keyboard.press('End')
    for _ in range(3): pg.keyboard.press('Enter'); pg.keyboard.type('nouvelle ligne')
    pg.wait_for_timeout(600)
    print(pg.evaluate("(()=>{const n=getSelection().anchorNode;return [n&&n.nodeName, n&&(n.nodeType===3?n.parentElement:n).className, document.activeElement.className, [...document.querySelectorAll('.editor .block')].length]})()"))
    vis = pg.evaluate("(()=>{const e=(getSelection().anchorNode.nodeType===3?getSelection().anchorNode.parentElement:getSelection().anchorNode).closest('.block').getBoundingClientRect();return [e.top,e.bottom,innerHeight]})()"); print(vis)
    assert 0 < vis[0] and vis[1] < vis[2], vis
    print('erreurs', errs); assert not errs; print('OK'); b.close()
