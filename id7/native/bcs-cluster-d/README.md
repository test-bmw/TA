# bcs-cluster-d

BCS CLUSTER's gauges as a service of the car's own. What it does and when it draws nothing: `apps/bcs_cluster_theme/README.md`, "Its own service". Here are only the parts an app does not need:

| File | Does |
|---|---|
| `clusterd.js` | the engine (`app/engine.js`, packed from `apps/bcs_cluster_theme`), what is kept (`/var/opt/bcs-cluster-d/state`), the app's socket `/run/bcs-cluster-d/ctl.sock` |
| `signals.js` | the car's signals for a program that is no app; listens only |
| `component.json` | written by `python3 tools/cluster_service.py` |

On the car: `systemctl status bcs-cluster-d`, `journalctl -u bcs-cluster-d -b`.
