# Virtual Library

Choose **Tour the demo** to browse sample books by shelf or walk through the furnished Reading Nook with **Explore**. Return to **Demo library**, then choose **Start my library** or **Resume my library**. The sample books and placements never enter your collection.

Start a guest catalog of finished books. Choose **Place on shelf** beside a completed book, select an open position in the Reading Nook by touch, click or arrow keys, then confirm or cancel. Data stays in this browser profile on this origin. Clearing site data erases the catalog and arrangement. The [PRD](PRD.md) describes the planned library experience.

## Explore the Reading Nook

Choose **Explore** to enter the furnished room. Its three shelves show the same saved copies as the organizer. Select a spine to read the title, author and position. **Organizer** returns to the 2D library, which also works without WebGL 2.

- Walk with **WASD** and turn with the arrow keys or by dragging. **Free look** captures the mouse. Press **Esc** to release it.
- Tap a destination or use the four movement buttons. Travel keeps your view direction. Choose **Face bookcase** at the case to look straight at the shelves. Use **Zoom in** for smaller lettering.
- Open **Controls** to change the walking keys, turn without dragging, show a joystick or switch to instant travel. Reduced motion uses instant travel automatically.

## Local development

Use Node.js 24 and npm. Run `npm ci`, then `npm run dev` and open the localhost address Vite prints.

## Verification

Install the test browser once with `npx playwright install chromium`. Run `npm run check` for the catalog tests, type checking, production build and Chromium tests. On Linux, install browser system dependencies with `npx playwright install --with-deps chromium`.

For a manual offline check, run `npm run build` and `npm run preview`. Open the preview on localhost while online, wait for service worker installation, disconnect, add a book, place it on a shelf and reopen the same address. Production requires HTTPS. The development server skips service worker registration.
