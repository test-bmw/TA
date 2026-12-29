#!/usr/bin/env python3
"""Lays out the BCS Store catalog of BCS CLUSTER (iDrive 7) in dist/release-cluster/: catalog.json, the app's OAP package
(without node_modules/oap-sdk, as release.py) and its icon. Every file is an asset of the GitHub release tagged `cluster`.

Its service bcs-cluster-d (native/bcs-cluster-d, since 1.39.0) goes with it, of the same version, and the app requires it. Both draw through bcs-nav-render, which comes with
BCS NAV and is not packed again here: BCS NAV has to be on the car.

Build first:  python3 kit/tools/build.py bcs_cluster_theme
              (cd native/bcs-cluster-d && node $MGU_STORE/deploy/hu artifact . --out dist)
Then:         python3 tools/release_cluster.py [--base URL]
"""
import argparse, json, os, shutil, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from release import strip_sdk, mark_uninstallable, artifact, sha256  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO, TAG, APP, RENDER = 'coffeexcoding-MY/TA', 'cluster', 'bcs_cluster_theme', '0.10.0'   # RENDER: the oldest it was tested with
TOOL = 'bcs-cluster-d'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='https://github.com/%s/releases/download/%s/' % (REPO, TAG))
    a = ap.parse_args()
    out = os.path.join(ROOT, 'dist', 'release-cluster')
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    app = json.load(open(os.path.join(ROOT, 'apps', APP, 'app.json')))
    pkg = os.path.join(ROOT, 'dist', '%s@%s.tgz' % (APP, app['version']))
    if not os.path.isfile(pkg):
        sys.exit('release_cluster.py: %s missing (python3 kit/tools/build.py %s)' % (pkg, APP))
    to = os.path.join(out, os.path.basename(pkg))
    strip_sdk(pkg, to, int(os.environ.get('SOURCE_DATE_EPOCH', '0')))
    for f in (pkg, pkg[:-4] + '.mgu'):   # they hold BMW's oap-sdk: never uploaded
        if os.path.exists(f):
            os.remove(f)
    icon = APP + '.png'
    shutil.copy(os.path.join(ROOT, 'apps', APP, 'icon.png'), os.path.join(out, icon))
    tool = json.load(open(os.path.join(ROOT, 'native', TOOL, 'component.json')))
    if tool['version'] != app['version']:
        sys.exit('release_cluster.py: %s is %s, the app %s (python3 tools/cluster_service.py)' % (TOOL, tool['version'], app['version']))
    kit = os.path.join(ROOT, 'native', TOOL, 'dist', '%s@%s.tgz' % (TOOL, tool['version']))
    if not os.path.isfile(kit):
        sys.exit('release_cluster.py: %s missing (cd native/%s && node $MGU_STORE/deploy/hu artifact . --out dist)' % (kit, TOOL))
    kit = shutil.copy(kit, out)
    mark_uninstallable(kit, int(os.environ.get('SOURCE_DATE_EPOCH', '0')))
    cat = {'schema': 2, 'components': [{
        'id': APP, 'kind': 'app', 'title': app['title'], 'description': app['description'], 'version': app['version'],
        'artifact': artifact(to, a.base),
        'requires': {TOOL: tool['version'], 'bcs-nav-render': RENDER, 'mgu-render': '0.6.11', 'mgu-inputgate': '1.0.0'},
        'uninstallable': True, 'mguHmi': ['ID7'], 'icon': icon, 'iconSha256': sha256(os.path.join(out, icon)),
    }, {
        'id': TOOL, 'kind': 'tool', 'title': tool['title'], 'description': tool['description'], 'version': tool['version'],
        'artifact': artifact(kit, a.base), 'requires': tool['requires'], 'uninstallable': True, 'mguHmi': ['ID7'],
    }]}
    with open(os.path.join(out, 'catalog.json'), 'w') as f:
        json.dump(cat, f, indent=2)
        f.write('\n')
    for n in sorted(os.listdir(out)):
        print('%10d  %s' % (os.path.getsize(os.path.join(out, n)), n))


if __name__ == '__main__':
    main()
