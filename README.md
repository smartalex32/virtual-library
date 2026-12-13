# Virtual Library

Start a guest catalog of finished books. Data stays in this browser profile on this origin. Clearing site data erases the catalog. The [PRD](PRD.md) describes the planned library experience.

## Local development

Use Node.js 24 and npm. Run `npm ci`, then `npm run dev` and open the localhost address Vite prints.

## Verification

Install the test browser once with `npx playwright install chromium`. Run `npm run check` for the catalog tests, type checking, production build and Chromium tests. On Linux, install browser system dependencies with `npx playwright install --with-deps chromium`.

For a manual offline check, run `npm run build` and `npm run preview`. Open the preview on localhost while online, wait for service worker installation, disconnect, add a book and reopen the same address. Production requires HTTPS. The development server skips service worker registration.
