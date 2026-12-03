"""Dans un modèle, @Aujourd'hui / @Maintenant du menu @ insèrent un repère (pas la date) ; en page normale, la vraie date."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    post = lambda path, d=None: r.post(B + path, headers=H, data=json.dumps(d or {})).json()
    db = post('/api/databases', {'title': 'Base T'}) if False else None
    dbp = post('/api/pages', {'title': 'Base T', 'kind': 'database'})
    tpl = post(f"/api/pages/{dbp['id']}/templates", {'title': 'Modèle T'})
    def insert(page_id, q):
        pg.goto(B + '/#/page/' + page_id); pg.wait_for_selector('.editor .txt'); pg.wait_for_timeout(500)
        pg.locator('.editor .txt').first.click(); pg.keyboard.type('@' + q); pg.wait_for_timeout(800); pg.keyboard.press('Enter'); pg.wait_for_timeout(800)
        return pg.evaluate("[...document.querySelectorAll('.atom')].map(e=>e.textContent)")
    t1 = insert(tpl['id'], 'Maint'); print(t1); assert t1 == ['@Maintenant']
    pg.keyboard.press('End'); pg.keyboard.type(' '); 
    t2 = insert(tpl['id'], 'Aujou'); print(t2); assert '@Aujourd’hui' in t2
    n = post('/api/pages', {'title': 'Normale'}); t3 = insert(n['id'], 'Maint'); print(t3); assert t3 and not t3[0].startswith('@')
    # classement : les dates passent avant les nombreuses pages au titre voisin
    for i in range(6): post('/api/pages', {'title': f'Aujourd hui cours {i}'}); post('/api/pages', {'title': f'Maintenant plus tard {i}'})
    pg.goto(B + '/#/page/' + n['id']); pg.wait_for_selector('.editor .txt'); pg.locator('.editor .txt').first.click()
    for q, want in [('Aujou', 'Aujourd’hui'), ('Maint', 'Maintenant'), ('dem', 'Demain'), ('now', 'Maintenant')]:
        pg.keyboard.type('@' + q); pg.wait_for_timeout(1200)
        first = pg.evaluate("(()=>{const e=document.querySelector('.slash-menu .on, .slash-menu .sel, .slash-pop .on, [class*=slash] .on');return e?e.textContent:null})()"); print(q, first)
        assert first and want in first, (q, first)
        pg.keyboard.press('Escape'); pg.keyboard.press('Control+a'); pg.keyboard.press('Backspace'); pg.wait_for_timeout(300)
    print('erreurs', errs); assert not errs; print('OK'); b.close()
