#!/usr/bin/env python3
"""bcs-cluster-d's component.json: its version is the app's, its files are the engine's (every file of apps/bcs_cluster_theme that engine.js, link.js, license.js, tube_now.js
and someip_schema.js need, followed by their require() lines; the centre screen's own stay out).

  python3 tools/cluster_service.py            writes native/bcs-cluster-d/component.json
  python3 tools/cluster_service.py --check    says whether it is up to date (kit/tools/test_cluster_service.js, the builds)
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP, OUT = os.path.join(ROOT, 'apps', 'bcs_cluster_theme'), os.path.join(ROOT, 'native', 'bcs-cluster-d', 'component.json')
START = ['engine.js', 'link.js', 'license.js', 'tube_now.js', 'someip_schema.js']


def needed():
    seen, todo = set(), list(START)
    while todo:
        n = todo.pop()
        if n in seen:
            continue
        seen.add(n)
        if not n.endswith('.js'):
            continue
        src = open(os.path.join(APP, n), encoding='utf-8').read()
        # any './name' in the code: require('./x'), and the tables of names (scene.js FONT_FILE, PICTURES)
        for m in re.findall(r"""['"]\./([A-Za-z0-9_]+)(\.js)?['"]""", src):
            if os.path.isfile(os.path.join(APP, m[0] + '.js')):
                todo.append(m[0] + '.js')
        todo += [p for p in re.findall(r"[A-Za-z0-9_]+\.pack", src) if os.path.isfile(os.path.join(APP, p))]
    return sorted(seen)


def component():
    v = json.load(open(os.path.join(APP, 'app.json'), encoding='utf-8'))['version']
    own = [('clusterd.js', '0644'), ('signals.js', '0644'), ('component.json', '0644'), ('check.sh', '0755')]
    files = [{'path': n, 'from': n, 'mode': m} for n, m in own]
    files += [{'path': 'app/' + n, 'from': '../../apps/bcs_cluster_theme/' + n, 'mode': '0644'} for n in needed() + ['NOTICE']]
    files.append({'path': 'LICENSE', 'from': '../../LICENSE', 'mode': '0644'})
    return {
        'id': 'bcs-cluster-d', 'kind': 'tool', 'version': v, 'license': 'GPL-3.0-or-later', 'title': 'BCS CLUSTER service',
        'description': 'The car side of BCS CLUSTER: its themes on the instrument cluster and the head-up display from the start of the head unit on, before the apps are there. Listens to the car only, '
                       'draws through bcs-nav-render. Controlled by the BCS CLUSTER app over /run/bcs-cluster-d/ctl.sock',
        'requires': {'mgu-deploy': '0.8.35', 'bcs-nav-render': '0.10.0'}, 'uninstallable': True, 'mguHmi': ['ID7'], 'files': files, 'check': ['check.sh'],
        'units': [{'name': 'bcs-cluster-d.service', 'from': 'systemd/bcs-cluster-d.service'}],
        'enable': [{'unit': 'bcs-cluster-d.service', 'target': 'multi-user.target'}], 'restart': ['bcs-cluster-d.service'],
    }


if __name__ == '__main__':
    want = json.dumps(component(), indent=2) + '\n'
    if '--check' in sys.argv:
        if not os.path.isfile(OUT) or open(OUT, encoding='utf-8').read() != want:
            sys.exit('cluster_service.py: native/bcs-cluster-d/component.json is not up to date: python3 tools/cluster_service.py')
    else:
        open(OUT, 'w', encoding='utf-8').write(want)
        print('%s %s, %d files' % ('bcs-cluster-d', component()['version'], len(component()['files'])))
