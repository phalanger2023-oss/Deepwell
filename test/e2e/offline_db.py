"""Hors ligne : une entrée de base jamais ouverte reste lisible et modifiable ; la modification part au retour du réseau."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    br = pw.chromium.launch(); ctx = br.new_context(viewport={'width': 1200, 'height': 900}, service_workers='allow'); pg = ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg)
    pg.goto(B + '/'); pg.wait_for_timeout(800)
    def api(m, u, b=None):
        return pg.evaluate("async([m,u,b])=>{const r=await fetch(u,{method:m,headers:{'X-DW':'1','Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});return r.json()}", [m, u, b])
    db = api('POST', '/api/pages', {'kind': 'database', 'title': 'BaseOffline'})
    dbid = db.get('id') or db['page']['id']
    ids = []
    for t in ['Alpha', 'Beta', 'Gamma']:
        r = api('POST', '/api/pages', {'title': t, 'parent_id': dbid}); ids.append(r.get('id') or r['page']['id'])
    pg.goto(B + '/#/page/' + dbid); pg.wait_for_timeout(1500)
    pg.evaluate("navigator.serviceWorker.ready.then(()=>0)"); pg.wait_for_timeout(500)
    pg.reload(); pg.wait_for_timeout(2500)  # le service worker contrôle la page ; les entrées sont préchargées
    manifest = pg.evaluate("fetch('/offline-manifest.json').then(r=>r.json())")
    assert '/js/statsui.js' in manifest['files'] and '/js/api.js' in manifest['files'], manifest['files'][:5]
    cached = pg.evaluate("async()=>{const c=await caches.open('dw-data-v2');return (await c.keys()).map(r=>new URL(r.url).pathname)}")
    for i in ids: assert f'/api/pages/{i}' in cached, ('entrée non préchargée', i)
    assert '/api/pages/tree' in cached
    assert pg.evaluate("caches.open('dw-shell-v2').then(c=>c.match('/js/statsui.js')).then(r=>!!r)")
    ctx.set_offline(True)
    pg.wait_for_timeout(300)
    # entrée jamais ouverte, lue hors ligne
    r = pg.evaluate("async(i)=>{const r=await fetch('/api/pages/'+i);return [r.status,(await r.json()).page.title]}", ids[1]); assert r == [200, 'Beta'], r
    # modification hors ligne -> mise en file + copie locale à jour
    res = pg.evaluate("async(i)=>{const {api}=await import('/js/api.js');return await api.patch('/api/pages/'+i,{title:'Beta 2'})}", ids[1]); assert res.get('queued'), res
    t = pg.evaluate("async(i)=>(await (await fetch('/api/pages/'+i)).json()).page.title", ids[1]); assert t == 'Beta 2', t
    t = pg.evaluate("async(d)=>(await (await fetch('/api/pages/'+d)).json()).children.find(c=>c.title.startsWith('Beta')).title", dbid); assert t == 'Beta 2', t
    n = pg.evaluate("import('/js/api.js').then(m=>m.pendingCount())"); assert n == 1, n
    pg.evaluate("dispatchEvent(new Event('offline'))"); pg.wait_for_timeout(200)
    ctx.set_offline(False)
    pg.evaluate("import('/js/api.js').then(m=>m.flushOffline())"); pg.wait_for_timeout(1200)
    assert pg.evaluate("import('/js/api.js').then(m=>m.pendingCount())") == 0
    srv = api('GET', '/api/pages/' + ids[1]); assert srv['page']['title'] == 'Beta 2', srv['page']['title']
    for i in ids + [dbid]: api('DELETE', '/api/pages/' + i)
    assert not errs, errs
    print('OK offline db'); br.close()
