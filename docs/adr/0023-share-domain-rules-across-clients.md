# Use five modules with shared domain rules

Both interfaces must agree on what counts as a completion and whether a book fits. Use one TypeScript application with a browser client and a modular server, sharing the domain rules and keeping final cloud authorization and validation on the server. Separate deployments for every feature would increase operating effort before there is evidence of a scaling need.

| Module | Questions the rest of the application can ask | Details kept inside |
| --- | --- | --- |
| Catalog and journal | What would this import change? What did I read? What belongs in this journal or retrospective? | Source formats, edition matching, provenance, reversible imports, dates, personal entries, statistics and achievements |
| Library space | Will this fit? What would move? Can I apply or undo this arrangement? | Room plans, theme clearances, surface occupancy, accessibility of routes, groups, locks, organization and migrations |
| Exploration | What can I see or select here? How can I reach, inspect, or preview it? | Scene streaming, cameras, picking, controls, lighting, audio, animation and device quality |
| Reader storage | Who owns this change? Is it saved? Can I reconcile, export, recover, or erase it? | Identity, local transactions, remote revisions, media, isolation, backups and migration |
| Publishing | What exactly can this visitor see? Can the reader release, replace, or withdraw it? | Consent, filtered copies, visitor access, discovery and moderation |

React and Vite serve the accessible 2D interface and application controls. Load the Three.js scene on demand. Keep frame-by-frame movement outside the UI update cycle. Use a browser worker for expensive parsing and layout previews with cancellation and progress. The renderer consumes approved scene data and sends requests for changes. It cannot decide placement, ownership, or visibility.

Keep data and saved environments versioned independently of render assets. Preserve catalog identities, copy identities, and relative placements through asset upgrades. Validate an older save against the new rules before switching, retain a recoverable original, and show any unavoidable changes.
