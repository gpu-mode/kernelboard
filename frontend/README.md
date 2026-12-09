# KernelBoard Frontend

Framework-free TypeScript (Vite build, vitest + jsdom tests). How it works and how to port a
page: [ARCHITECTURE.md](./ARCHITECTURE.md).

```bash
npm install
KERNELBOARD_API=http://127.0.0.1:5001 npm run dev   # Vite dev server, /api proxied to Flask
npm test -- --run                                  # unit + page tests
npm run check                                      # strict tsc, type-aware oxlint, knip: 0 findings
npm run lint                                       # oxlint only (CI step)
npm run build                                      # -> ../kernelboard/static/app, served by Flask
```
