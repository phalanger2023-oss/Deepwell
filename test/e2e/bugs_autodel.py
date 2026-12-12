"""Signalements : suppression en une fois des signalements copiés vers Claude."""
import sys, json, re; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(); pg = ctx.new_page(); setup(pg); r = pg.request
    ids = [r.post(B + '/api/bugs', headers=H, data=json.dumps({'title': f'Bug {i}', 'description': 'x'})).json()['id'] for i in range(3)]
    md = r.get(B + '/api/bugs/export.md?status=open').text(); found = re.findall(r'^- id : (\S+)$', md, re.M); assert set(ids) <= set(found), found
    n = r.post(B + '/api/bugs/delete-many', headers=H, data=json.dumps({'ids': ids[:2] + [123, None]})).json(); assert n['deleted'] == 2, n
    left = [x['id'] for x in r.get(B + '/api/bugs').json()['reports']]; assert ids[2] in left and ids[0] not in left and ids[1] not in left
    r.post(B + '/api/bugs/delete-many', headers=H, data=json.dumps({'ids': [ids[2]]})); print('OK'); br.close()
