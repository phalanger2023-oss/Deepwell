"""Le menu de mise en forme suit le texte sélectionné quand on défile."""
import sys, json, uuid; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context(viewport={'width': 1200, 'height': 700}).new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request
    u = uuid.uuid4().hex[:5]
    bl = [{'id': f'b{u}{i}', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt(f'Ligne numéro {i} avec du texte à sélectionner')]}} for i in range(60)]
    r.put(B + f'/api/pages/{pid}/blocks', headers=H, data=json.dumps({'blocks': bl}))
    pg.goto(B + '/#/page/' + pid); pg.reload(); pg.wait_for_selector(f'[data-id="b{u}30"]'); pg.wait_for_timeout(800)
    pg.locator(f'[data-id="b{u}30"] .txt').scroll_into_view_if_needed(); pg.locator(f'[data-id="b{u}30"] .txt').dblclick(); pg.wait_for_timeout(400)
    bar = pg.locator('.fmt-bar'); assert bar.is_visible()
    gap = lambda: pg.evaluate("()=>{const b=document.querySelector('.fmt-bar').getBoundingClientRect();const r=getSelection().getRangeAt(0).getBoundingClientRect();return Math.round(r.top-b.bottom)}")
    g0 = gap(); print('écart initial', g0)
    pg.mouse.wheel(0, 120); pg.wait_for_timeout(500); g1 = gap(); print('après défilement', g1); assert abs(g1 - g0) <= 3
    pg.mouse.wheel(0, -60); pg.wait_for_timeout(500); g2 = gap(); assert abs(g2 - g0) <= 3, g2
    pg.mouse.wheel(0, 3000); pg.wait_for_timeout(500); assert not bar.is_visible(), 'masqué quand la sélection sort de l’écran'
    pg.evaluate("()=>getSelection().anchorNode.parentElement.scrollIntoView({block:'center'})"); pg.mouse.wheel(0, 1); pg.wait_for_timeout(700); print('retour', bar.is_visible()); assert bar.is_visible()
    print('erreurs', errs); assert not errs; print('OK'); br.close()
