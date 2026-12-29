#!/usr/bin/env python3
"""Lays out the BCS Store catalog of BCS ENGINE (iDrive 7) in dist/release-engine/: catalog.json, the app's OAP package
(without node_modules/oap-sdk, as release.py) and its icon. Every file is an asset of the GitHub release tagged `engine`.

The app has no service of its own and needs no other BCS app. The renderer: with pictures and touch (0.6.11).

Build first:  python3 kit/tools/build.py bcs_engine
Then:         python3 tools/release_engine.py [--base URL]
"""
import argparse, json, os, shutil, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from release import strip_sdk, artifact, sha256  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO, TAG, APP = 'coffeexcoding-MY/TA', 'engine', 'bcs_engine'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='https://github.com/%s/releases/download/%s/' % (REPO, TAG))
    a = ap.parse_args()
    out = os.path.join(ROOT, 'dist', 'release-engine')
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    app = json.load(open(os.path.join(ROOT, 'apps', APP, 'app.json')))
    pkg = os.path.join(ROOT, 'dist', '%s@%s.tgz' % (APP, app['version']))
    if not os.path.isfile(pkg):
        sys.exit('release_engine.py: %s missing (python3 kit/tools/build.py %s)' % (pkg, APP))
    to = os.path.join(out, os.path.basename(pkg))
    strip_sdk(pkg, to, int(os.environ.get('SOURCE_DATE_EPOCH', '0')))
    for f in (pkg, pkg[:-4] + '.mgu'):   # they hold BMW's oap-sdk: never uploaded
        if os.path.exists(f):
            os.remove(f)
    icon = APP + '.png'
    shutil.copy(os.path.join(ROOT, 'apps', APP, 'icon.png'), os.path.join(out, icon))
    cat = {'schema': 2, 'components': [{
        'id': APP, 'kind': 'app', 'title': app['title'], 'description': app['description'], 'version': app['version'],
        'artifact': artifact(to, a.base),
        'requires': {'mgu-render': '0.6.11', 'mgu-inputgate': '1.0.0'},
        'uninstallable': True, 'mguHmi': ['ID7'], 'icon': icon, 'iconSha256': sha256(os.path.join(out, icon)),
    }]}
    with open(os.path.join(out, 'catalog.json'), 'w') as f:
        json.dump(cat, f, indent=2)
        f.write('\n')
    for n in sorted(os.listdir(out)):
        print('%10d  %s' % (os.path.getsize(os.path.join(out, n)), n))


if __name__ == '__main__':
    main()
