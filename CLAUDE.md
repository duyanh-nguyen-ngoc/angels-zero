# CLAUDE.md

See [`AGENTS.md`](AGENTS.md) for the canonical architecture, Gitflow workflow, and engineering rules.

## Quick Commands
- **Serve local unbundled dev:** `python server.py` (`http://127.0.0.1:8090/`)
- **Fast local checks:** `npm run lint`, `npm run typecheck`, `npm run hygiene`, `npm run test:unit`
- **Stamp, bundle & E2E smoke:** `node angel-zero/scripts/stamp_versions.mjs`, `npm run build`, `npm run test:editor`, `npm run test:smoke`
- **Roadmap & `?debug` URL hooks:** [`angel-zero/PLAN.md`](angel-zero/PLAN.md)
