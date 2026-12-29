#!/usr/bin/env python3
"""Fetches what the release `nav` has now (its catalog.json and the files that names) into a folder release_join.py takes, without the
ids that are built anew. Each file is checked against the list's sha256, so what is not built stays the very file cars have.

  python3 tools/release_live.py OUT [ID ...]      ID: left out
"""
import hashlib, json, os, shutil, sys, urllib.request

BASE = 'https://github.com/coffeexcoding-MY/TA/releases/download/nav/'


def get(name):
    with urllib.request.urlopen(BASE + name, timeout=120) as r:
        return r.read()


def main(out, skip):
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    cat = json.loads(get('catalog.json'))
    cat['components'] = [c for c in cat['components'] if c['id'] not in skip]
    if not cat['components']:
        sys.exit('release_live.py: the published list is empty')
    for c in cat['components']:
        a = c['artifact']
        if not a['url'].startswith(BASE):
            sys.exit('release_live.py: %s: not an address of the release nav: %s' % (c['id'], a['url']))
        for name, sha in [(a['url'][len(BASE):], a['sha256'])] + ([(c['icon'], c['iconSha256'])] if c.get('icon') else []):
            if os.path.basename(name) != name:
                sys.exit('release_live.py: %s: a strange name: %s' % (c['id'], name))
            data = get(name)
            if hashlib.sha256(data).hexdigest() != sha:
                sys.exit('release_live.py: %s: %s is not what the list says' % (c['id'], name))
            with open(os.path.join(out, name), 'wb') as f:
                f.write(data)
        print('%s %s stays' % (c['id'], c['version']))
    with open(os.path.join(out, 'catalog.json'), 'w') as f:
        json.dump(cat, f, indent=2)
        f.write('\n')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1], set(sys.argv[2:]))
