# BellProof development workspace

Use Node 24 and npm 11. The root package-lock.json covers api, engine, intake and web. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173 and press Ctrl+C in the terminal to stop both processes. The Express server listens on 127.0.0.1:4188. Keep this port aligned with web/vite.config.js. The launcher runs each service from its own directory. Vite reloads frontend changes. Restart the launcher after backend or environment changes.

This is a local historical replay. X-Demo-Role is a demo selector. Keep the services on loopback. The UI defaults to mock data until the admin endpoints are connected. The Vite proxy already exposes GET /api/board with a parent or admin role. Preview, publish and reset still return 501 for authorized requests.

## Local configuration

- api/.env is optional. Defaults are reviewed mode, port 4188 and a local SQLite file under api/database. Use api/.env.example for provider settings. Keep keys in the API environment only.
- web/.env.local is optional. See web/.env.example for VITE_API_MODE and VITE_API_BASE_URL. Select http to exercise the actual API. VITE_ variables are public.
- Place the original team kit PDFs 1054.pdf, 1056.pdf and 1071.pdf in data/ for intake tests and PDF verification. Git ignores these files. The JSON fixtures are tracked.
- On Windows x64 the workspace installs a pinned Node 24 executable for npm scripts. Select Node 24 in your shell too so npm itself uses the supported runtime. On other platforms use the version in .nvmrc.

## Commands

| Command | Purpose |
| --- | --- |
| npm test | Run all four independent suites |
| npm run lint | Check the React app |
| npm run build | Build web/dist |
| npm run evaluate | Replay the historical engine cases |
| npm run ai:benchmark | Run the offline proposal benchmark |
| npm run ai:verify --workspace api | Check original PDFs without calling a model |
| npm test --workspace intake | Run one workspace suite |

Use npm install <package> --workspace <name> from the root for new dependencies. Commit the updated root lockfile. No paid services are required for the commands above.
