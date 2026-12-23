"""Export ZIP des icônes : importées, mes images, icônes DeepWell utilisées."""
import io, json, zipfile
from dwh import *

with sync_playwright() as pw:
    br = pw.chromium.launch(); ctx = br.new_context(accept_downloads=True); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request
    svg = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>'
    up = r.post(B + '/api/files', headers={'x-dw': '1', 'content-type': 'image/svg+xml', 'x-filename': 'mon%20logo.svg'}, data=svg).json()
    assert r.post(B + '/api/pages/icons/collection', headers=H, data=json.dumps({'url': up['url'], 'name': 'mon logo'})).ok
    up2 = r.post(B + '/api/files', headers={'x-dw': '1', 'content-type': 'image/svg+xml', 'x-filename': 'notion-chat.svg'}, data=svg).json()
    r.post(B + '/api/pages/icons/collection', headers=H, data=json.dumps({'url': up2['url'], 'name': 'chat'}))
    from_db = None
    assert r.patch(B + f'/api/pages/{pid}', headers=H, data=json.dumps({'icon': 'lucide:bell:blue'})).ok
    res = r.get(B + '/api/pages/icons/export'); assert res.status == 200 and res.headers['content-type'] == 'application/zip'
    z = zipfile.ZipFile(io.BytesIO(res.body())); names = z.namelist(); print(names)
    assert 'mes-images/mon logo.svg' in names and 'deepwell/bell.svg' in names and 'LISEZ-MOI.txt' in names, names
    assert z.read('mes-images/mon logo.svg') == svg
    # le bouton dans le sélecteur d'icônes
    pg.goto(B + '/#/' + pid); pg.wait_for_timeout(1500)
    assert not errs, errs
    assert pg.request.get(B + '/api/pages/icons/export').status == 200
    br.close()
print('OK icons_export')
