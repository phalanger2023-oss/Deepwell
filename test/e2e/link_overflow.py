"""Marque-pages, intégrations et cartes de fichier : jamais plus larges que la page (URL / nom très longs)."""
import sys, json, uuid; sys.path.insert(0, 'test/e2e')
from dwh import *
LONG = 'https://exemple.test/' + 'segment-tres-long-sans-espace-' * 8 + '?a=' + 'x' * 120
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context(viewport={'width': 900, 'height': 800}).new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    root = setup(pg); r = pg.request; u = uuid.uuid4().hex[:6]
    meta = {'url': LONG, 'title': 'Titre ' + 'très-long-' * 20, 'site': 'Site', 'description': 'D' * 400, 'icon': ''}
    blocks = [
        {'id': 'bk' + u, 'parent_id': None, 'type': 'bookmark', 'content': {'url': LONG, 'meta': meta}},
        {'id': 'bn' + u, 'parent_id': None, 'type': 'bookmark', 'content': {'url': LONG}},
        {'id': 'em' + u, 'parent_id': None, 'type': 'embed', 'content': {'url': LONG}},
        {'id': 'fi' + u, 'parent_id': None, 'type': 'file', 'content': {'url': 'https://exemple.test/f', 'name': 'nom-de-fichier-' * 20 + '.pdf'}},
        {'id': 'lp' + u, 'parent_id': None, 'type': 'link_preview', 'content': {'url': LONG, 'meta': meta}},
    ]
    pid = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Débord'})).json()['id']
    assert r.put(B + f'/api/pages/{pid}/blocks', headers=H, data=json.dumps({'blocks': blocks})).status == 200
    pg.goto(B + '/#/page/' + pid); pg.reload(); pg.wait_for_selector('.bookmark', timeout=8000); pg.wait_for_timeout(2000)
    bad = pg.evaluate("""() => { const host = document.querySelector('.block').parentElement.getBoundingClientRect(), out = [];
      for (const el of document.querySelectorAll('.block .bookmark, .block iframe.embed, .block .file-card, .block .media, .block .bm-text, .block .bm-line')) { const b = el.getBoundingClientRect(); if (b.right > host.right + 1 || b.left < host.left - 1) out.push(el.className + ' ' + Math.round(b.right - host.right)); }
      return { out, scroll: document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll('.scroll,.page')].some((e) => e.scrollWidth > e.clientWidth + 1) } }""")
    print(bad); assert not bad['out'] and not bad['scroll'], bad
    print('erreurs', errs); assert not errs; print('OK'); br.close()
