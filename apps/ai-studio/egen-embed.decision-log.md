### Title: AI Studio as an embedded (iframe) app of the EGEN Core

### Proposed by: CIVITAS Africa

### Date: 09.12.2026

## Context

AI Studio has to appear inside the EGEN Core's Shell. The Core's single integration route for external apps is the embed SDK (`docs/integration-apps/17` of `Frontend-esm-core`): the app runs in an iframe it owns, publishes `/egen-config.json`, and the operator approves its rights in `external-apps.json`. This is how the Penpot and tweakcn forks are integrated.

## Decision

1. **Iframe, SDK embed, no Module Federation.** AI Studio keeps its own build, runtime and React 19; it shares nothing with the Shell's React 18. No `egen-app` wrapper package, no change to the Core.
2. **Inert unless embedded.** `startEgenIntegration()` (`src/egen/egen-integration.ts`, started from `main.tsx`) does nothing outside an iframe. A standalone AI Studio is unchanged.
3. **Two capabilities, no more:** `locale` (the document follows the Core's language) and `navigation` (the Core's address bar and the app's show the same page). AI Studio has no router and rewrites its own URL, so `watchAddress` wraps this window's `pushState`/`replaceState` for the lifetime of the binding. A path sent by the Core is followed only if it stays on the app's own origin.
4. **Host origins are published, never `*`.** They come from `/egen-host-origins.json`, written at container start from `EGEN_FRAME_ANCESTORS`; the same variable sets the CSP `frame-ancestors`.
5. **Declaration at runtime, from a template.** `deploy/ai-studio/egen/egen-config.json.template` is filled at container start from `EGEN_PUBLIC_URL`, so one image serves any host. A test validates the result with the protocol's `validateManifest`.
6. **Off by default and safe by default.** Without `EGEN_FRAME_ANCESTORS` the image keeps `frame-ancestors 'none'` and `X-Frame-Options DENY`. With it, `X-Frame-Options` is dropped (it cannot name several origins) and CSP governs.
7. **Identity stays out of the Core.** Per the Core's rule (doc 17 §2.0), session and tokens do not travel through the SDK.

## Verified

- Unit tests of the integration (standalone, no origin, connected, refused, cleanup races, address watching, same-origin check) and of the start-up script (defaults untouched, origins validated, valid manifest).
- The generated declaration passes the Core's own `external:sync --strict` (`[embed] : ok`).

## Not verified / open

- Not run inside a live Shell: rendering in the rail, the rail icon name (`Workflow`) and the nginx container were not exercised.
- The nginx configuration and the Docker image were not built in this environment.
- **Production authentication is not solved here.** The backend's `AuthPort` is still the permissive reference one; an OIDC `AuthPort` and the frontend's own login (Keycloak) are a separate piece of work.
