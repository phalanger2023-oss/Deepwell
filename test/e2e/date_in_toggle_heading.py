"""Une mention de date dans le contenu d'un titre repliable garde la taille du texte (elle était réduite à ~60 %)."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1200, 'height': 900}); setup(pg); r = pg.request
    c = lambda m, u, d=None: getattr(r, m)(B + u, headers=H, data=json.dumps(d or {}))
    a = c('post', '/api/pages', {'title': 'D'}).json()
    ann = {'bold': False, 'italic': False, 'strikethrough': False, 'underline': False, 'code': False, 'color': 'default'}
    date = {'type': 'mention', 'mention': {'type': 'date', 'date': {'start': '2026-12-02'}}, 'annotations': ann, 'plain_text': '2 décembre 2026', 'href': None}
    bl = [{'id': 'dh1', 'parent_id': None, 'type': 'heading_2', 'content': {'rich_text': [rt('Titre ')], 'is_toggleable': True}}, {'id': 'dh1c', 'parent_id': 'dh1', 'type': 'paragraph', 'content': {'rich_text': [rt('-> '), date]}}]
    assert c('put', f"/api/pages/{a['id']}/blocks", {'blocks': bl}).ok
    pg.goto(B + '/#/page/' + a['id']); pg.wait_for_selector('.block'); pg.wait_for_timeout(600); pg.locator('.block button').first.click(); pg.wait_for_selector('.atom-date'); pg.wait_for_timeout(300)
    sizes = pg.evaluate("(() => { const d = document.querySelector('.atom-date'); return [getComputedStyle(d).fontSize, getComputedStyle(d.closest('.txt')).fontSize]; })()"); print(sizes)
    assert sizes[0] == sizes[1], sizes
    print('OK'); b.close()
