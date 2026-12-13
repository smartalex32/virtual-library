# Virtual Library

**Product requirements document** · Desktop and mobile web · Initially free

A reader can walk up to a familiar spine, open the book to a memory from years ago, and put it back exactly where it belongs. They can do the same from a searchable catalog on a phone.

## Problem Statement

Reading histories are scattered across trackers, audiobook services, spreadsheets, and memory. A paperback read in childhood, a later audiobook listen, and two imports of the same review can look like four books. A purchase may say nothing about whether the reader finished it. Dates, ratings, edition details, and artwork are often incomplete or inconsistent.

Even a clean list loses much of what makes a collection personal. It cannot preserve the shelf of books a parent read aloud, the gap reserved for a final volume, or the photograph tucked into a favorite novel. Digital and audio collections may never have occupied a physical shelf at all.

Readers want both the pleasure of wandering and the ability to find one title immediately. They need to trust that an import, a move to a larger room, a lost device, or an invitation to a friend will respect their arrangements and private memories.

## Solution

Build a personal reading museum with a fully walkable, first-person 3D game environment and a complete, accessible 2D organizer. In Explore, readers can move around furniture, turn to look behind them and approach a shelf from different angles. The organizer and Explore share the same catalog, journal, and saved arrangement. Readers can explore a populated example, start locally without registering, or sign in for synchronization and publishing.

1. **Bring the history together.** Preview imports, reconcile duplicate evidence, and fill gaps manually. Preserve the reader's corrections and the original sources.
2. **Give each book a place.** Suggest a room and an initial arrangement. Let the reader choose any scale, personalize the bindings and interior, and protect intentional placements.
3. **Revisit the reading experience.** Walk, teleport, or search. Open a book to its journal, revisit earlier reads, or enjoy the room in Ambient Mode.
4. **Keep ownership with the reader.** Offer offline use, portable exports, recoverable changes, and optional cloud access. Share only a reviewed version of selected content.

**A representative outcome.** A reader imports the same paperback completion twice and later adds an audiobook reread. They see one work, two completions, and one displayed copy by default. They can display a second edition without earning a third completion. Moving the paperback to a desk frees shelf space. Publishing a shelf can leave both the desk and its private journal out of the visit.

Success means a first-time reader can find, inspect, move, and rediscover a book after reopening the app, explain what is saved and shared, and recover their collection outside the service. The full product covers ten room scales and ten themes. Performance, provider compatibility, and recovery times below are validation targets.

## User Stories

### Start and build a trustworthy catalog

| ID | Story | Observable outcome |
| --- | --- | --- |
| S01 | As a visitor, I want to explore before committing so I can judge the experience. | A populated demonstration opens without registration or an import. Starting my own library keeps demonstration books out of my history. |
| S02 | As a guest, I want to create and keep a personal library on this device. | I can import, journal, decorate, use all scales and themes, and export. I understand what clearing local data would lose. |
| S03 | As a reader, I want to combine histories from several services without retyping them. | StoryGraph, Goodreads, supported Audible exports, generic CSV, and manual entries feed one reviewable catalog. Uncertain completions can be confirmed in bulk. |
| S04 | As a reader, I want to add an obscure or incompletely remembered book. | A title, author, and confirmation suffice. I can preserve an unknown edition or an approximate date and enrich the record later. |
| S05 | As a rereader, I want distinct experiences preserved even when editions or sources overlap. | I can merge or separate works and experiences independently, keep a mixed-format read together, and review each original rating and date. |
| S06 | As a returning importer, I want to understand and reverse changes. | A preview distinguishes additions, updates, conflicts, skips, and errors. Repeating an unchanged import adds nothing. Undo protects my subsequent work. |
| S07 | As a reader, I want to manage current, planned, unfinished, and completed reading. | I can record progress, starts, finishes, and rereads. Unfinished books have separate spaces and never fill completed-book shelves. |

### Curate a collection and a place

| ID | Story | Observable outcome |
| --- | --- | --- |
| S08 | As a collector, I want to decide how each work appears. | I can show an omnibus together or split it, add completed editions, select covers, customize bindings, coordinate a series, and restore generated designs. |
| S09 | As a reader with limited space, I want to choose what stays on display. | I can put books on shelves or compatible surfaces, keep overflow available, and archive other titles without losing any reading history. |
| S10 | As a new owner, I want a welcoming room that fits my collection. | I can compare the recommended scale with actual fit, choose any scale, and begin with a furnished nook even at zero books. |
| S11 | As a curator, I want a useful first arrangement and control over later imports. | I can choose sorting, density, and placement rules from library to shelf, preview changes, and protect grouped volumes, locks, and reserved gaps. |
| S12 | As a collector, I want to arrange books precisely without having to aim perfectly. | I can snap, fine-tune, group, stack, lean, display covers, and move several books. I see what will shift before committing and can undo it. |
| S13 | As a reader, I want overlapping collections without accidental duplicates. | A work can belong to manual and rule-based collections. Location priorities or a review resolve competing destinations. |
| S14 | As my collection grows, I want to keep familiar arrangements. | I can expand, decline an upgrade, preview a move, transfer intact bookcases, resolve exceptions, or start fresh. I can revisit and restore the old environment. |
| S15 | As a decorator, I want to furnish a room and configure bookcases. | I can move loaded cases, adjust shelves, place art and objects, and save interior presets. Changes show fit and route conflicts before anything moves. |
| S16 | As an owner, I want each space to feel personal. | I can name my library, design a crest and bookplates, label locations, and vary room themes, finishes, and bindings without losing placements. |

### Explore, inspect, and remember

| ID | Story | Observable outcome |
| --- | --- | --- |
| S17 | As a desktop or mobile reader, I want to browse comfortably. | I can walk with WASD on desktop or tap a movement zone on my phone and look freely on either device. I can teleport, reach high shelves, sit, bookmark locations, and resume in a valid position. My phone supports both orientations. |
| S18 | As a reader looking for one title, I want to reach it directly. | Search offers inspection, a map location, a route, travel to the destination, or a highlighted shelf view when applicable. Unplaced books show their status. |
| S19 | As a reader using assistive technology or limited hardware, I want equivalent control. | I can import, inspect, organize, decorate, journal, and manage sharing using 2D controls without starting 3D or dragging objects. |
| S20 | As a reader browsing the shelves, I want to handle a book without losing its place. | I can rotate, zoom, open, carry, browse related books, and return. Closing the app mid-interaction leaves the saved placement intact. |
| S21 | As a reader, I want to remember what a book meant to me. | I can attach a note, review, photograph, quotation, or memory to the work, edition, or a particular read and find it in the book and unified journal. |
| S22 | As a journal owner, I want to revise, retrieve, and protect entries. | I can search text and tags, recover versions, separate event and writing dates, exclude memories from reminders, and remove a visual insert without deleting its source. |
| S23 | As a reader, I want to spend time in my library between completions. | I can choose a seat, save weather and lighting, adjust sounds, hide controls, and use a sleep timer or low-power mode. |
| S24 | As a reflective reader, I want an honest picture of my history. | I can drill from a statistic into contributing books, identify missing data, see historical milestones, replay a reconstruction, and curate a yearly retrospective. |

### Own, recover, and share

| ID | Story | Observable outcome |
| --- | --- | --- |
| S25 | As a guest registering for cloud access, I want to take my entire library with me. | I can review and verify the transfer before losing my local recovery copy. Signing into an existing account keeps the guest library separate unless I choose reconciliation. |
| S26 | As an account owner, I want to change login methods and recover access. | I can verify and link identities, manage recovery methods and sessions, and switch accounts without exposing another reader's drafts or photos. |
| S27 | As a reader using several devices, I want to work through interruptions. | I can see what is local, pending, synchronized, or needs attention. Offline work survives reconnection, and incompatible changes remain available for review. |
| S28 | As a reader leaving the service, I want my data in usable formats. | I can export, verify a clean restore with original media, return to local-only use, and close my account. |
| S29 | As an owner, I want to show one part of my library without revealing the rest. | I can preview the visitor experience, exclude books and personal details, publish, republish, expire, or revoke access. New private edits stay private. |
| S30 | As an invited or public visitor, I want to explore while the owner is away. | I can browse permitted content, inspect books, adjust the temporary experience, and save a title to my own list without changing the host's library. |
| S31 | As a curator, I want to tell a story through my collection. | I can produce still images and collection graphics. Later, I can publish a self-paced written tour or opt into curated discovery. |
| S32 | As a participant, I want control over unwanted contact and content. | I can block, report, or withdraw shared material. A moderator can review the reported publication and handle an appeal without accessing my private library. |

## Deep Modules & Public Interfaces

Five modules own the decisions that must stay consistent across devices and views. Each public interface describes an intention, the information a caller supplies, and a result the caller can rely on.

| Module | Public requests and results | Decisions kept inside |
| --- | --- | --- |
| **Catalog and journal** | Preview records from a named source → proposed changes, evidence, ambiguities, and rejected rows. Apply a reviewed import or undo a prior one → change summary and remaining conflicts. Record a read or entry, search, or request a retrospective → linked records and statistics with coverage. | Parsing, normalization, matching, provenance, enrichment, revisions, counting, and milestone eligibility. |
| **Library space** | Supply a collection, scale, preferences, or proposed move → preview of positions, affected objects, capacity, access, and alternatives. Confirm, undo, or restore → one valid arrangement or an explanation of what prevents it. Request a destination → reachable location or placement status. | Room geometry, fit, hierarchy, locks, reservations, collection assignment, placement rules, and migrations. |
| **Exploration** | Provide an authorized view, destination, preferences, and user action → current view, focus, available actions, and a request for any intended edit. Exit or cancel → previous valid viewpoint and unchanged saved placement. | Cameras, picking, animation, controls, sound, scene streaming, graphics quality, and presentation of accessible alternatives. |
| **Reader storage** | Establish a reader's access, save a versioned change, or reconcile a device → durable status, accepted revision, or recoverable conflict. Request transfer, export, verification, restore, or erasure → progress, evidence of completion, and any unresolved items. | Identity, local transactions, synchronization, account isolation, media integrity, migrations, recovery, and deletion. |
| **Publishing** | Supply selected content, permissions, and audience → exact visitor preview and exclusions. Release that preview, replace it, change access, or revoke → publication status. Open as a visitor → only authorized material or an access denial. | Consent, filtering, safe media copies, invitations, discovery, moderation, and revocation. |

**How they cooperate.** A reader moves a book from a shelf to a desk. Exploration identifies the copy and destination. Library space previews and validates the change. Reader storage saves the accepted move and reports its status. The catalog retains the same completion history. Publishing continues to serve the last reviewed version. A move from the 2D floor plan follows the same rules.

**Preview and confirmation.** A preview never changes saved data. If the underlying records, layout, or sharing permissions change before confirmation, revalidate and show any changed consequences before applying them. Cancelling preserves the last accepted state. Retrying a confirmed action returns its existing outcome.

## Implementation Decisions

### Catalog, imports, and reading history

**Preserve the distinctions that affect the reader.** A work is the creation, an edition is a particular version, a format describes how it was experienced, and a reading experience is one occasion of reading or listening. An import record is evidence. A displayed copy is an independently placed object. Each retains its own identity through edits, re-imports, and room changes.

- Different covers, bindings, translations, narrators, abridgments, and textbook revisions normally belong to the same work. Substantial adaptations and individual novels or manga volumes normally stand alone. Readers can override matches and include short works, comics, fan fiction, and titles without an ISBN.
- Start with one copy per completed work. An omnibus appears as read unless split. Preserve its original experience. Readers can choose additional completed editions and a primary appearance for a mixed-format read. Archive, display, and reading status are separate choices.
- Use reader-initiated StoryGraph and Goodreads CSV exports, a generic CSV mapping flow, manual entry, and validated Audible export formats. Give uncertain audiobook completions a searchable bulk review. Ownership alone never establishes completion. Later supported official connections must use the same import review process.
- Show progress and allow cancellation before applying a batch. Preserve source associations and original values after merges. An explicit reader edit wins. For competing imported ratings, use the preferred source or retain the current value and flag the conflict. Native ratings use quarter stars on a five-star scale. Unrated is distinct. The latest rated experience supplies the overall rating unless overridden.
- Track each batch's contributions. Missing records in a subsequent file trigger optional review. Only explicit action removes them. Undo preserves later independent edits, reports dependent conflicts, and keeps a minimal local record for otherwise orphaned personal content.

| Evidence after work matching | Initial handling |
| --- | --- |
| Unchanged, previously associated source record | Reuse the existing record without adding a completion. |
| Same edition and exact completion date across sources | Associate automatically with reversible provenance. |
| Same edition with exact dates one to three days apart | Suggest a match for review. |
| Different formats on the same date | Suggest one mixed-format experience. |
| Widely separated completion dates | Treat as separate reads unless corrected. |
| Missing or imprecise dates | Preserve uncertainty unless other evidence resolves it. |

These thresholds are provisional pending real export samples. Source adapters must preserve unknowns, original rating scales, and exact, partial, approximate, or unknown dates.

### Journals, statistics, and rewards

The virtual book and unified journal show the same entries. Support reviews, reflections, memories, quotations, notes, photographs, recommendations, and dedications. Use light rich text, Markdown shortcuts, links, spoiler sections, shared personal tags, and private-by-default media. Keep the event date separate from creation and modification. Attach passage references to the relevant edition using pages, chapters, ebook locations, percentages, audio timestamps, or free text. Unknown locations are valid.

Autosave and retain meaningful revisions. Offer full-text search, timelines, calendars, galleries, and optional anniversary reminders with global and individual exclusions. Readers can turn journal pages or jump to populated sections. Personal bookplates, ribbons, photos, and notes can represent entries without owning them. Favoriting and personal significance remain independent of scores.

| Measure | Counting rule |
| --- | --- |
| Lifetime accomplishment | Count distinct completed works including archived works. Extra copies and rereads add no unique works. |
| Reading activity | Count completed reads including rereads. A mixed-format read counts once. Starts and unfinished attempts stay separate. |
| Omnibus and anthology | Default to individually confirmed constituent novels, with a reader override. Count the omnibus length once. Default to one anthology unless stories are tracked individually. |
| Pages and audio | Keep known pages, completed audio at original speed, and actual listening time separate. Credit only known portions of a mixed read. Show coverage, estimates, and unresolved records separately. |
| Calendar totals | Use dates only at their known precision. A known year contributes to that year. Approximate dates appear separately. Undated completions count for lifetime totals. |
| Physical collection | Count a copy once wherever placed. Intended display count adds unplaced copies awaiting display. Archives, decorations, reserved gaps, and unfinished reading do not contribute. |

Offer reading activity, author and genre preferences, series progress, languages, publication periods, ratings, physical capacity, and personal milestones. Pair interactive timelines, calendars, distributions, growth charts, and spatial maps with records and accessible tables. Label playful physical comparisons as estimates. Distinguish a reconstruction based on completion dates from a visit to a saved historical environment.

Recognize imported milestones in one welcome summary. Celebrate unique works, depth, exploration, reading volume, and curation with optional decorative rewards. Recalculate eligibility after corrections while preserving earned items and preventing repeat grants. Support a retrospective for any sufficiently dated year, with owner-selected books, statistics, memories, and a shareable or printable presentation.

### Room progression and appearance

Use authored floor plans assembled from reusable sections. All scales are selectable. Recommend by intended display count and check actual fit against dimensions, available surfaces, reservations, and density. Start an empty library in the Reading Nook with furnishings and no invented completions.

| Scale | Recommended copies | Defining space |
| --- | --- | --- |
| Reading Nook | 1–25 | Window alcove, armchair, and one bookcase |
| Cozy Corner | 26–75 | Enclosed reading corner with adjoining shelves |
| Home Study | 76–150 | Office and desk surrounded by bookcases |
| Apartment Library | 151–300 | Dedicated lounge with several walls of shelves |
| Collector's Parlor | 301–600 | Fireplace salon and freestanding displays |
| Manor Study | 601–1,000 | Double-height gallery and rolling ladders |
| Private Athenaeum | 1,001–2,000 | Central reading room and connected chambers |
| Collegiate Hall | 2,001–4,000 | Vaulted hall with multiple gallery floors |
| Grand Rotunda | 4,001–7,500 | Circular atrium, radial wings, and elevated walks |
| Great Library | 7,501 and above | Monumental hall with expandable wings and annexes |

For bounded scales, test 20–30% spare capacity beyond the upper range at high occupancy with average upright volumes. This is a design target. Offer expansion within the scale and optional upgrades between scales. Transfer loaded bookcases with contents, rules, and labels intact. If a case cannot fit, preview alternatives preserving shelf order and identify conflicts. Save the previous environment before moving. Keep one editable library, with visitable and restorable historical snapshots.

**Scene approval.** Start with a 2D concept for each authored room and theme pairing, including the first Reading Nook. Show the eye-level composition, lighting, furnishings, clear walking routes and phone movement zones. Obtain the user's explicit approval of that mockup before any 3D asset modeling, blockout or scene construction. [Record the approved revision and scope](docs/adr/0009-preserve-layouts-across-themes.md). Revisit approval when the design changes materially.

**Art direction.** Give each space the warmth of a favorite place to read. A shaded lamp and candlelight can frame a snowy window in the nook. A larger parlor might gather chairs around a hearth. Choose details that suit the theme, keep book spines readable and preserve the atmosphere with motion and sound off. Use cinematic stylized realism. Pair every floor plan with every theme. Let the theme change materials, lighting, fixtures, openings, ornament, compatible furnishings, and exterior scenery within fixed clearances. Preserve floor plans, routes, and placements. Offer all themes during onboarding, with Dark Academia leading promotional imagery.

| Theme | Visual signature | Exterior |
| --- | --- | --- |
| Dark Academia | Walnut, leather, brass, Gothic arches | Rainy university courtyard |
| Sunlit Scandinavian | Pale oak, linen, sage, broad windows | Nordic lake and pines |
| Victorian Manor | Mahogany, velvet, ornate molding | Country estate |
| Cyberpunk Archive | Gunmetal, luminous shelving, holographic signs | Neon skyline |
| Japanese Minimalist | Cedar, bamboo, shoji screens | Garden and koi pond |
| Wizard's Tower | Weathered stone, indigo, floating candles | Mountains and celestial sky |
| Mid-Century Modern | Teak, geometric rugs, sculptural furniture | Hillside neighborhood |
| Ancient Alexandria | Limestone, lapis, mosaics, columns | Mediterranean harbor |
| Art Deco Salon | Marble, brass, emerald, geometric inlays | Illuminated city |
| Cottagecore Conservatory | Painted timber, botanicals, glass ceilings | Meadow and woodland |

Allow wing and room overrides, curated and saved finish palettes, and reversible previews. Preserve viewpoint when valid. Keep application navigation, type hierarchy, and accessibility consistent. Save atmosphere, interiors, binding style, shelf layouts, and complete historical environments independently.

**Books.** Use a permitted edition cover, a stable generated spine, and original typographic art wherever imagery is missing or unsuitable. Frame square audio art without distortion. Offer customizable covers, spine photographs, typography, materials, format emblems, optional reread wear, and matching or panoramic series designs. Use reliable dimensions when available, otherwise bounded estimates from format, category, and length. Prefer corresponding print dimensions for audio, then runtime. Later metadata changes leave placed dimensions fixed until a deliberate resize or reflow.

### Arrangement, furniture, and protection

- **Choose a destination.** The first arrangement defaults to genre, author, series, and volume, skipping missing fields. Offer alternate orders including title, completion date, rating, height, and color. Manual leaves additions unshelved, Assisted previews placements by default, and Automatic maintains selected rules in permitted areas. More specific shelf, case, room, or wing preferences override inherited ones. Respect locks and reserved gaps throughout.
- **Fit the volume.** Use continuous shelf space, snap guides, fine controls, and upright, leaning, stacked, face-out, and angled orientations. Check width, height, collisions, and depth with modest overhang. Preview the smallest required shift. Preserve gaps by default, with optional compaction, centering, and distribution. Settle stacks predictably. Offer another location or leave overflow unshelved. Never force an upgrade.
- **Keep related books together.** Prefer an intact series on the next shelf over a partial fit. Otherwise use adjacent shelves in order, favor continuous panoramas, and obtain confirmation before splitting an explicit group. Manual and smart collections can overlap. Resolve competing location assignments by reader priority, then review. Optional labels follow the room's theme.
- **Manage density.** Test Exhibition at 40–55%, Spacious at 55–70%, Balanced at 70–85% by default, Dense at 85–95%, and Maximum at physical fit. Large reorganizations preview moves, conflicts, and remaining space, then save a snapshot before applying. Support session undo and redo plus lasting named layouts.
- **Furnish safely.** Adjust case dimensions, shelves, dividers, doors, finishes, and lights. Move furniture and decorations freely within fit and access limits. Restrict fixtures to compatible locations. Decorations occupy real space. Protect stairs, doors, and reachable bookcases, warn about narrow passages, and offer transfer, unshelving, or cancellation when removing a loaded case. Warn about expensive effects and scale visual detail without removing the reader's arrangements.

### Exploration, comfort, and atmosphere

| Mode | Reader controls and exit behavior |
| --- | --- |
| Explore | Walk, use stairs and assisted ladders, teleport, sit, or use a floor map and themed directory. Bookmarks tied to furniture follow it. Resume at the last valid view or fall back to a reachable entrance. Allow a preferred start at the entrance, a bookmark, the catalog, or an ambient scene. |
| Shelf Focus | Align with a case and pan, zoom, or cross to adjacent shelves. Keep narrow titles selectable. Exit to the previous exploration viewpoint. |
| Inspect | Slide a book out, rotate, zoom, examine its covers, spine, and edges, or open its journal. Offer instant inspection and navigation by neighbor, series, author, collection, or edition. Carry one book at a time with its previous position reserved until a move is confirmed. Offer reliable external reading links. |
| Decorate | Switch among first-person, elevated, top-down, bookcase, and free-camera views. Preview, align, rotate, duplicate, and move selections. Confirm or cancel before changing the room. |
| Ambient | Hide controls, use a saved fixed view or gentle motion, and offer a sleep timer and reduced-power rendering. Reveal controls to exit or open the catalog. |

Desktop defaults to remappable WASD movement relative to the view, with opt-in mouse free look and a clear release action. Support click-to-move and keyboard-only use.

On phones, tap a reachable movement zone to travel to it. Drag anywhere on the unobstructed scene to look around freely without moving. A tap on a book selects it. Looking around never triggers travel or selection on release. Preserve the reader’s chosen view direction on arrival. Offer a joystick, teleportation and accessible alternatives to dragging. Support portrait and landscape. Keep motion steady, prevent falls, and disable head bobbing by default. Comfort settings include snap turns, field of view, reduced movement, and instant or faded transitions.

Support fixed, device-local, accelerated, and manually adjusted time. Weather includes clear, overcast, rain, storms, snow, fog, and wind. Seasons are manual or calendar-based with holiday decorations opt-in. Open spaces share compatible conditions. Enclosed rooms can override the atmosphere. Offer individual lights and room controls, minimum browsing illumination, inspection lighting, and optional darkness in Ambient Mode.

Sound starts off. Give ambience, positional sounds, interactions, and optional licensed music separate controls. Let readers adjust motion from still to cinematic. Reduced-motion preferences override presets. Support functional furnishings such as chairs, lamps, fireplaces, a music player, and a cart for unshelved books. Preserve functional access even when the art is fantastical.

### Accounts, privacy, and persistence

**Ownership.** One account represents one reader. A public identity is optional until discovery. Support Google, Apple, email and password, passwordless email, supported passkeys, optional multifactor authentication, recovery codes, alerts, and device revocation. Require fresh proof of both identities for linking and retain a recovery route. Matching email addresses alone cannot merge accounts.

**Transfer.** Explain local storage limits and encourage independent exports. For a new account, verify records, original media, and environments before releasing the local recovery copy. For an existing account, keep guest data separate by default. Offer guided comparison, explicit catalog reconciliation, a choice of active environment, and preservation of the alternative as a historical snapshot. Isolate private data on shared devices and make remembered sessions optional.

**Synchronization.** Save the local change and its pending operation together. Use stable identities, base revisions, and retry-safe operations. The server authorizes, validates, and records accepted changes atomically. Combine independent edits. Preserve both competing text versions. For competing moves, retain the accepted placement and offer a valid alternative for the pending one. Revalidate affected routes and surfaces together. A stale device reconciles against a fresh baseline. Late edits cannot revive deleted records automatically.

Keep the catalog and saved rooms usable offline and offer downloads of chosen spaces and media. Show pending media and preserve unsent work across interruptions. Ask before discarding it at sign-out. Free replaceable cache space first on quota pressure. If a write fails, explain what remains unsaved and offer export. Sync owned data and presets while keeping camera, active mode, graphics, volume, and controls device-specific.

**Recovery and erasure.** Provide a versioned portable archive with structured JSON, Markdown journal entries, original uploads, relationships, artwork, presets, layouts, and snapshots. Include CSV history and a formatted PDF keepsake option. Exclude credentials and live access grants. Verify file identities, sizes, and checksums before replacing data. Explain unavailable third-party assets. Use the same package for clean restores and return to local-only mode.

Back up synchronized records and original files together. Target daily recovery points, a rolling 30-day recovery window, and restoration within one day of declared loss, pending timed drills. Ordinary deletions enter recoverable trash for 30 days. Permanent deletion removes affected live content, derivatives, and grants. Confirmed account closure revokes sessions and publications. Expire backup copies within the recovery window and prevent erased records from returning during recovery. Explain that independent downloads remain outside the service.

Encrypt traffic and stored cloud data. Restrict and audit support access. Cloud recovery and publication require service-side processing. Keep local libraries on-device unless the reader consents to external lookups or transfer. Use opt-in aggregate diagnostics, short-lived operational logs, and no private text, title searches, media, credentials, or invitation links in analytics.

### Publication and visits

Publish a reviewed copy of a whole library, wing, room, bookcase, shelf, collection, book, historical snapshot, or annual retrospective. Smaller exhibitions can stand alone. Private is the default. Invite-only requires authorized accounts. Unlisted links are forwardable. Public discovery requires an opted-in profile with a display name and unique username. Search-engine indexing is a separate choice.

Build the visitor experience from allowed content alone. Start with public book details and permitted artwork. Ratings, completion dates, reviews, excerpts, and other personal details require explicit selection. Approve each shared photo separately and strip embedded location data from the resized copy. Exclude original uploads, source history, and private identifiers. Close gaps left by excluded titles by default, or preserve gaps or neutral bindings. Regenerate maps, labels, counts, search, previews, and tour stops from the released material.

Use one reviewed version for the preview, 3D visit, and 2D view. Public and unlisted visits can work without registration. Visitor changes last only for that visit. Allow permitted bibliographic details to be saved independently. Owners manage invitations, passwords, expiration, replacement, withdrawal, and revocation. Recheck access to content and media on each request. Retire replaced releases and close affected shares on explicit withdrawal. Already saved screenshots cannot be recalled.

Support photography with hidden controls, framing, aspect ratio, and optional branding. Apply the same sharing review to exported public images. Require reporting, blocking, abuse limits, limited moderator access, withdrawal, and appeals before shared uploads. Later additions include self-paced written tours, curated opt-in discovery, and following published updates.

### Technology, performance, and operating limits

Use a TypeScript browser application and modular Node.js server. React and Vite support the 2D interface. Load Three.js with WebGL 2 on demand. Keep continuous movement independent of UI refreshes. Move expensive import parsing and arrangement previews to cancellable background work. Version durable data and environments independently of artwork. Preview migrations and preserve a recoverable original.

Use IndexedDB locally and prefer managed PostgreSQL and private object storage on Supabase for synchronized data. Apply reader-specific permissions to records and media. Keep publication access separate. Auth0 is the preferred identity candidate pending verification of explicit linking, account recovery, and cross-device email flows. Prefer email codes when a sign-in link cannot complete across browsers. Keep the email-link requirement open until a compatible flow is demonstrated.

**Render for the current view.** Stream the current room and nearby bays, simplify distant shelves, and cancel obsolete loads after teleportation. Reuse book shapes in groups, share spine texture sheets, and associate each selectable instance with its stable copy. Reserve detailed covers and opening animations for close inspection. Bound texture memory and active lights, release unused resources, pause hidden scenes, and scale shadows, particles, reflections, and resolution before sacrificing legibility. Recover from graphics loss using saved state. The organizer remains available independently.

Target an English interface with multilingual book data and original scripts. Aim for WCAG 2.2 AA across web controls and equivalent workflows. Provide visible focus, accessible labels, non-drag actions, text alternatives, and data tables. Preserve essential actions in both mobile orientations.

Start with reader-provided data and original bindings. Evaluate Open Library bulk metadata and selective Open Library or Google Books lookups. Avoid fetching thousands of covers during import. Verify display, caching, color extraction, export, and republication permissions independently. Use generated alternatives when unavailable. Clear music, typeface, and environmental asset rights before distribution.

Keep the core experience initially free. Preserve essential furniture, ten base themes, accessibility, export, and recovery regardless of future payment. Monitor authentication volume, storage per reader, delivery per visit, and backup growth. Set spend alerts and limit optional processing. At a storage limit, pause new uploads, preserve existing access and export, and offer local continuation. Provider pricing and production capacity require validation before commitment.

## Testing Decisions

Exercise each module through its public requests and returned results. For cross-module behavior, use the same browser controls, import files, portable packages, and visitor links a reader receives. Assert visible outcomes after cancellation, retries, reopening, and use on another device. Keep assertions independent of private helpers, storage tables, component trees, render objects, and the order of internal calls.

Use deterministic examples for matching, dates, geometry, and access decisions. Run integration tests with isolated readers and real browser storage. Use synthetic journals and consented, redacted provider samples. Substitute external services at their boundaries for repeatable failures, then verify representative provider behavior separately. Keep a small set of complete browser journeys for the boundaries where data could be lost or disclosed.

### Behavioral coverage

| Stories | Public seam and action | Required observation |
| --- | --- | --- |
| S01–S02 | Explore the demo, start a guest library, add a book offline, reopen, and export. | No sample history transfers. The book and arrangement return. Local-only status and the independent export are clear. |
| S03–S06 | Preview and apply overlapping files twice, including a purchase, a likely duplicate, a confirmed reread, conflicting scores, and a malformed row. Correct a rating, add a photo, then undo. | The second unchanged batch creates no copies or completions. Ownership stays unconfirmed. Ambiguity and errors are reviewable. The correction and photo survive undo with meaningful context. |
| S04–S08, S24 | Finish one work in mixed formats, reread it, add a second edition, then archive it. Split a confirmed three-novel omnibus. | One work and two completions survive display changes. Unknown portions stay unknown. The omnibus credits three works by default and its pages once. Partial dates do not invent a month or day. |
| S08–S09, S12 | Correct the thickness of a placed book, change binding style, carry it, close the browser, then confirm a move to a desk. | The original position survives enrichment and interruption. Only the confirmed move frees space. Display and reading totals stay unchanged. |
| S09–S11, S14 | Place 25 of 800 intended copies in a nook and archive 150 additional works. Try the suggested upgrade, decline it, then accept and revisit the old room. | The recommendation is Manor Study. The 775 waiting copies remain available. Transfer preserves compatible cases and reports exceptions. Visiting history leaves the active room unchanged. |
| S11–S15 | Preview the same crowded placement from 2D and 3D. Include a locked shelf, reserved gap, overlapping collections, and a group too large for one shelf. Cancel, confirm a valid alternative, and undo. | Both views agree on fit and conflicts. No silent split, duplicate, or blocked doorway occurs. Undo restores positions and decorations. |
| S11–S13, S27 | Preview a reorganization, then reserve a gap from another device before confirming. | The stale proposal cannot consume the new reservation. The reader sees a revised preview or an explanation. |
| S10, S14–S16 | Switch themes on occupied layouts and move a loaded case. Check all 100 scale and theme pairings for fit, routes, and readable labels. | The reader can still reach each display. Contents and labels travel with the case. Incompatible presets show a preview and cancellation preserves the room. |
| S17, S19 | Walk from the entrance to a shelf with WASD, strafe around the chair and turn back. In both phone orientations, drag to look, tap a zone, then select a spine. | The room shows depth from changing viewpoints. Neither path crosses furniture or walls. Looking alone leaves the reader in place and selects nothing. Travel preserves view direction. Selecting the spine never moves the reader to a zone. |
| S17–S20, S23 | Find a narrow spine on an upper floor, inspect it from search and Shelf Focus, sit, toggle Ambient Mode, and return. Repeat with reduced motion, muted sound, and graphics unavailable. | The same book is selected. Exits restore a valid viewpoint. Personal preferences prevail. The full 2D task remains available without 3D. |
| S21–S24 | Add a dated memory years later, attach a page reference and photo, revise it, remove a decorative insert, and exclude the memory from reminders. | Book and unified journal agree. Dates and edition references survive. The previous revision is recoverable and the excluded memory stays out of reminders. |
| S24 | Inspect a yearly total, correct a duplicate across an achievement threshold, then revisit the milestone. | Drill-down and table identify the same contributing works. Eligibility updates without removing or duplicating earned decor. Reconstructed history is clearly labeled. |
| S25–S26 | Interrupt a guest transfer, sign into a different existing account, attempt linking via a matching email, then switch users. | The local original is recoverable. No implicit merge occurs. Both logins require verification. Another reader cannot open private drafts, files, or exports. |
| S27 | Edit a journal offline while another device moves a book. Retry both changes, then submit conflicting edits to the same text and moves to the same gap. | Independent changes appear once. Competing text versions remain accessible. Only one placement occupies the gap. Pending media remains visibly pending. |
| S27–S28 | Exhaust local space, restore an older package into a clean browser, then try one with a missing photo. Reconnect a stale device after account closure. | Failed saves remain visible. A valid restore includes working media and arrangements. Damage is reported before replacement. Closed accounts and erased data stay erased. |
| S29–S31 | Publish one shelf with a hidden title, private inscription, and family photo. Compare owner preview with anonymous and invited visits, accessible text, search, map, thumbnails, and delivered media. | Only approved content is observable. The hidden items leave no identifying details. Private edits and visitor interactions do not change the release. |
| S29–S32 | Save a permitted book, report a publication, withdraw an image, expire an invitation, and revoke a previously working link. | Only eligible bibliographic data transfers. Moderation sees the reported material alone. Withdrawn releases and revoked media requests fail on subsequent access. |
| S31–S32 | Export a shareable still, block a participant, and appeal a moderation decision. When tours are available, remove access to a featured stop. | The still matches the approved preview. Blocking and appeal status are visible. A tour cannot reveal a withdrawn stop. |

### Evidence required before claiming readiness

- **Imports and providers.** Validate each advertised export variant with representative files. Check unavailable metadata, permission restrictions, interrupted imports, and provider outages. Confirm identity linking and recovery on desktop and mobile, including an email opened in a different browser.
- **Usability and accessibility.** Observe first-time readers importing, finding, moving, and sharing exactly one intended shelf. Ask them to identify what is local, synchronized, and visible. Repeat essential workflows using keyboard alone, zoom, reduced motion, VoiceOver, TalkBack, portrait and landscape, long titles, and right-to-left scripts.
- **Performance.** On representative physical laptops and midrange phones, target sustained navigation at 60 and 30 frames per second respectively, with 95th-percentile frame times near 16.7 and 33.3 milliseconds. Test 1,000, 7,500, and 7,501 copies, including the rotunda-to-library boundary. Evaluate navigation at 25,000 and stress at 100,000. Record cold entry, time to first selectable shelf, input stalls, and recovery after repeated room changes, a long ambient session, and graphics interruption. Use memory and draw calls for diagnosis.
- **Art and interaction.** Before scaling production, evaluate intimate, vertical, and multi-wing spaces under bright, dark, and effects-heavy themes. Review transitions between mixed themes, upper-floor access, book legibility, and visual quality at reduced detail.
- **Recovery and trust.** Time a paired database and media restore before accepting personal cloud data and after material storage changes. Exercise failed backups, missing originals, deletion, and entitlement checks. Verify moderation, applicable market and age policies, retention, permission to distribute assets, and operating costs before public discovery.

## Out of Scope

The following boundaries apply to the initial product. Later capabilities remain part of the long-term vision where indicated.

| Boundary | Excluded or deferred |
| --- | --- |
| Reading and listening | Full ebook rendering, protected-file handling, audiobook playback, streaming integrations, reading timers, daily streaks, competitive rankings, and social reading challenges. Manual progress and personal journals remain supported. |
| Source integration | Collecting third-party reading-service passwords, scraping private accounts, and promising automatic or two-way synchronization without supported provider access. |
| World building | Unrestricted construction, arbitrary uploaded 3D models, explorable exteriors, free-form physics, and character simulation. Double-depth shelving, arbitrary rotations, and loose floor piles are deferred. |
| Collaboration and social networking | Simultaneously editable household libraries, multiple independently evolving libraries per reader, real-time presence, avatars, live tours, messaging, guestbooks, comments, clubs, and algorithmic feeds. |
| Later enhancements | Self-paced written tours, curated public discovery, and opt-in following are later product capabilities. Recorded narration, cinematic video export, live weather synchronization, and annual goal systems require separate evaluation. |
| Commercial and operating promises | Paid plans, artificial currencies, affiliate sales, ad targeting, sale of reading data, unlimited hosted storage, and performance guarantees at stress-test sizes. Extra cloud capacity, retention, or cosmetic packs can be evaluated after costs are measured. |
