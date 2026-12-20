# BellProof development workspace

Use Node 24 and npm 11. The root package-lock.json covers api, engine, intake and web. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173 and press Ctrl+C in the terminal to stop both processes. The Express server listens on 127.0.0.1:4188. Keep this port aligned with web/vite.config.js. The launcher runs each service from its own directory. Vite reloads frontend changes. Restart the launcher after backend or environment changes.

## Step 6 cloud candidate

The cloud candidate uses Amplify Hosting, Cognito, API Gateway, Lambda, DynamoDB, private S3 and CloudWatch while keeping the local SQLite startup path above. See [docs/cloud-step6.md](docs/cloud-step6.md) for AWS readiness, deployment, admin provisioning, acceptance verification and cleanup. Do not deploy into a shared account without coordinating the candidate stack name and budget first.

## Local accounts

Keep both servers on loopback. Restart both after upgrading. The default HTTP app requires sign-in. In the registration form choose a username (3-40 letters, digits, dots, underscores or hyphens) and a password of 12-128 characters.

- Parent: leave the invite empty. Replace the fictional examples and click **Save profiles**. A fresh browser signed in to this same server can load them. Older browser-only profiles are not imported because they have no verified owner. Reload before editing if another browser saved changes.
- Admin: run **npm run admin-invite** in another terminal in this project on the server machine. Keep the one-time code private. Use **Create an account** and **Have an admin invitation?** within 15 minutes. Use a distinct username. The command uses the same api/.env database as the API. There is no default administrator or password recovery.
- Use separate browser profiles or a private window for simultaneous parent and admin sessions. Cookies are shared between ordinary tabs. Sign out on shared computers. Sessions expire after eight hours or on sign-out.
- SQLite holds password verifiers, accounts, profiles and advisory history on this machine. Protect the database and backups. This is a local historical replay. Use fictional names. No email verification or cloud synchronization is configured.

Preview 1056, then hold to publish. Upload data/1071.pdf and repeat. The parent board polls for published revisions. Admin history includes resets and previous runs.

## Local HTTP contract

POST /api/register and /api/login accept username and password. Registration optionally accepts invite. GET /api/session restores the account. Use the HTTP-only session cookie and send X-Session with the returned binding on protected calls. Send X-BellProof set to 1 on writes. POST /api/logout revokes the session. Cedar uses the server's account role for advisory actions. GET and PUT /api/family are parent-only. PUT requires the last version and an array of one to four children with id, name and grade. A stale save returns 409.

| Method and path | Role | Input and successful result |
| --- | --- | --- |
| GET /api/health | Public | Process liveness only |
| GET /api/board | Parent or admin | Latest published board, including revision and 12 decisions |
| POST /api/preview | Admin | JSON with a string sampleId or multipart with one file field named file. Returns a private draft with diff and an optional verification report |
| POST /api/publish | Admin | JSON with only draftId and baseRevision. Returns the board stored by the server with its new revision |
| POST /api/reset | Admin | Empty JSON object. Starts a new replay at 1054 and invalidates old drafts |
| GET /api/history | Admin | Ordered array of seed, publication and reset events, including previous replay runs |

Start with sample 1056 on the seeded board and follow with 1071. Uploads must match original team-kit bytes. The file limit is 15 MiB with a separate 64 KiB allowance for form framing. JSON requests are limited to 8 KiB. Preview does not change the published board.

Errors contain code and message. Invalid input returns 400, forbidden actions 403, unknown drafts 404, stale revisions and out-of-order circulars 409, excessive bodies 413, review failures 422, unavailable extraction 503 and extraction timeouts 504. A rejected preview can include an admin-only report. Never auto-publish a stale draft. Refresh and preview again.

## Local configuration

- The API processes the three approved PDFs locally with reviewed rules by default. Even an existing AI_MODE=gemini setting alone cannot enable outbound extraction. Only set ALLOW_EXTERNAL_EXTRACTION=true with a chosen AI_MODE after approving external processing of circular text. This switch governs the app server. Do not run standalone online provider tools for private data.
- api/.env is optional. Defaults are reviewed mode, port 4188 and a local SQLite file under api/database. Use api/.env.example for provider settings. Keep keys in the API environment only.
- web/.env.local is optional. See web/.env.example for VITE_API_MODE and VITE_API_BASE_URL. Use mock only for standalone UI development. VITE_ variables are public.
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
