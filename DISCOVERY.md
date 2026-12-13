# Virtual Library · Discovery decisions

The reader should be able to find a familiar spine, pull the book out, and rediscover what it meant to them. A carefully arranged shelf and a reflection written years later both belong to the reader. Imports, visual upgrades, and changes of device must respect that.

The reader approved the recommendations through question 178 and delegated the remaining discovery decisions. The later choices below are recommendations made under that delegation. The [product requirements document](PRD.md) consolidates those decisions. Provider compatibility, operating assumptions, and performance still need evidence. After discovery, the reader approved the vertical slices. Follow the [issue tracker guide](docs/agents/issue-tracker.md) for the implementation backlog.

## Where the interview landed

| Questions | Decision | Further reading |
| --- | --- | --- |
| 1–16 | A public, initially free application for personal reading museums. Completed works earn a place on the primary shelves. The reader can choose the scale and curate the collection. | [Shared vocabulary](GLOSSARY.md) |
| 17–30 | Manual entry and repeatable, reversible imports. A work, an edition, a reading experience, and a displayed copy can each have different counts. | [Import ownership](docs/adr/0001-preserve-import-contributions.md) · [Matching](docs/adr/0002-match-reading-experiences-separately.md) |
| 31–40 | Recognizable covers, original spines, optional matching sets, and controlled physical variation. | [Dimensions](docs/adr/0003-preserve-placed-book-dimensions.md) · [Bindings](docs/adr/0004-generate-bindings-independently-of-cover-art.md) |
| 41–60 | Assisted organization by default, full control in 2D and 3D, and protected reader choices. | [Placement](docs/adr/0005-share-shelf-placement-rules.md) · [Collections](docs/adr/0006-separate-collection-membership-from-placement.md) |
| 61–80 | All ten scales support all ten themes. Upgrades are optional, and old environments remain visitable. | [Room scales](docs/adr/0007-expand-authored-library-layouts.md) · [Moving](docs/adr/0008-transfer-bookcases-across-library-upgrades.md) · [Themes](docs/adr/0009-preserve-layouts-across-themes.md) |
| 81–103 | Save atmospheric and interior presets independently. Furniture can move while architecture and accessible routes stay intact. | [Atmosphere](docs/adr/0010-share-atmosphere-across-open-spaces.md) · [Furnishing](docs/adr/0011-move-loaded-bookcases-as-units.md) |
| 104–127 | Explore, focus, inspect, decorate, or relax. A book opens to the reader's journal. Full ebook reading and audiobook playback are deferred. | [Navigation](docs/adr/0012-separate-book-access-from-travel.md) · [Handling](docs/adr/0013-preserve-placement-during-inspection.md) · [Journals](docs/adr/0014-open-books-to-personal-journals.md) |
| 128–153 | Support manual progress, rich entries, optional resurfacing, portable exports, historical accomplishments, and annual retrospectives. Keep daily streaks and competitive ranking out. | [Journal ownership](docs/adr/0015-preserve-personal-journals-across-imports.md) · [Counting](docs/adr/0016-count-reading-independently-of-display.md) |
| 154–166 | Demonstration, local guest use, or a synchronized account. One reader owns one editable library and can return to local-only use. | [Ownership](docs/adr/0017-keep-library-ownership-independent-of-sign-in.md) · [Reconciliation](docs/adr/0018-reconcile-guest-libraries-explicitly.md) |
| 167–178 | Share reviewed versions of selected spaces and content. Visitors explore independently. Owners can preview, update, expire, and revoke access. | [Publication rules](docs/adr/0019-publish-reviewed-copies.md) |

## Choices made under delegated approval

### Visiting and community

Start with independent visits, direct invitations, private bookmarks, and saving a public title to one's own reading list. A visitor can tour a library while the owner is offline. No avatar, presence indicator, or persistent visitor change is needed. A guest exploring another library and a reader maintaining a local guest library have different permissions.

Keep photography and shareable stills, with the publication preview applied before sharing. Later additions include self-paced written tours, curated discovery, and opt-in following of published updates. Defer cinematic video export until its cost is measured. Defer friend graphs, guestbooks, comments, messages, clubs, live tours, avatars, and collaborative editing. Revisit live visits if readers repeatedly want to experience the same room together. Start that discussion with shared presence in an invitation-only publication, keeping ownership and editing separate.

Before accepting shared uploads, provide reporting, blocking, withdrawal, abuse limits, and a review and appeal process. Give moderators access to the reported publication and relevant report details only. Begin public discovery with curated submissions and explicit indexing consent. Leave recommendation feeds and rankings out. A public profile is required for discovery. Invite-only and unlisted links can use a library name alone.

### Trust, synchronization, and recovery

Private by default. Keep personal uploads, journals, and source history out of visitor data unless the reader selects an eligible excerpt or image. Do not sell reading data, use it for ad targeting, or collect private text in analytics. Use opt-in diagnostics with coarse device classes and aggregate timings. Avoid recording titles, search terms, photographs, credentials, and invitation links. Keep ordinary operational logs short-lived and restrict support access.

Choose [local saves with explicit conflict handling](docs/adr/0020-reconcile-offline-edits-by-intent.md), [paired recovery of records and media](docs/adr/0021-recover-personal-content-and-media-together.md), and [verified identity linking](docs/adr/0024-require-explicit-account-linking.md). An offline device can preserve an unsent journal edit. It cannot silently replace a newer arrangement or revive an erased account.

### Technology and experience

Use [five deep modules](docs/adr/0023-share-domain-rules-across-clients.md) in a TypeScript web application. Start with React and Vite, Three.js on WebGL 2, IndexedDB, a Node.js application server, managed PostgreSQL and private media on Supabase, and Auth0 as the preferred identity candidate. Keep provider-specific decisions behind the corresponding module. Use ordinary static asset delivery for shared architectural assets and private delivery for personal uploads.

Support desktop and phone browsers in both orientations. The catalog and 2D organizer remain usable if 3D cannot start. Target [WCAG 2.2 AA](https://www.w3.org/WAI/standards-guidelines/wcag/) for the web interface, including keyboard access, visible focus, alternatives to dragging, accessible names, and equivalent text and table views. Check VoiceOver and TalkBack, motion preferences, zoom, and recovery from interrupted touch input. Start with English interface copy while preserving multilingual titles and original scripts. Check long titles, right-to-left text, and missing glyphs in the catalog and on generated spines.

Validate [visible-shelf rendering](docs/adr/0022-render-visible-shelves-at-useful-detail.md) before scaling art production. Use the Reading Nook, Manor Study, and Great Library to test intimate, vertical, and multi-wing layouts. Pair a bright theme with a dark one and an effects-heavy one. Keep all 100 combinations in the vision and check every pairing for fit, routes, and legibility before claiming full coverage.

### Cost and sustainability

Keep the core experience initially free. Test demand for optional extra cloud media capacity, longer backup retention, and cosmetic packs only after measuring costs. Keep export, recovery of existing data, accessibility, the ten base themes, and essential furnishings independent of payment. A full storage allowance should pause new uploads while preserving access and export. Offer local continuation.

An illustrative small production baseline is **about $60 per month** for [Supabase Pro](https://supabase.com/pricing) from $25 and [Auth0 B2C Essentials](https://auth0.com/pricing) from $35 at 500 monthly active users. This excludes hosting, mail, offsite recovery, delivery overages, content rights, moderation, and asset production. Verify the selected features and current tiers before spending. No purchase is authorized by this estimate.

Track storage per synchronized reader, media delivery per visit, authentication volume, and backup growth. For example, 500 readers averaging 200 MB of originals already occupy 100 GB before derivatives or backups. Set spend alerts and cap optional media processing before incurring open-ended costs. Avoid promising unlimited hosted storage or unlimited concurrent visitors.

## Evidence still needed

| Risk | What would establish confidence |
| --- | --- |
| Import fidelity | Compare consented, redacted [StoryGraph](https://roadmap.thestorygraph.com/requests-ideas/posts/export-csv), [Goodreads](https://help.goodreads.com/s/question/0D51H00005UUXHhSAP/exportation-of-the-library), and [Audible](https://help.audible.com/s/article/manage-your-personal-data?language=en_GB) exports. Re-import twice, resolve an ambiguous reread, then undo after a local edit. Keep ownership separate from completion. Use manual confirmation where evidence runs out. |
| Metadata and rights | Start with reader-provided data and original bindings. Use [Open Library bulk data](https://openlibrary.org/developers/api) for eligible large lookups and limit [cover requests](https://openlibrary.org/dev/docs/api/covers). Check permissions for display, caching, color extraction, export, and republication separately, including [Google Books terms](https://developers.google.com/books/terms). Fall back to original artwork for unsupported uses. Verify rights for music, fonts, and furnishings too. |
| Login and recovery | Verify Google, Apple, password, email codes and links, passkeys, second factors, recovery, and account switching on desktop and mobile. Test different providers with the same email. Resolve the managed email-link constraint before final provider selection. |
| Reader ownership | Restore a portable package into a clean browser, test quota exhaustion, reconcile two devices moving the same copy, and recover a database with its matching photos. Verify guest transfer can fail safely midway. |
| Privacy | Publish one shelf containing a hidden title, a private inscription, and a family photo. Check the visitor scene, map, accessible text, search, asset requests, and social preview. Revoke access and verify new requests fail. Review supported markets, age policy, data retention, and moderation obligations before opening public discovery. |
| Performance and enjoyment | Measure real phones and laptops, including a long Ambient Mode session. Observe first-time readers finding a familiar title, moving it, returning after an interruption, and publishing exactly one intended shelf. Check that they can explain what is saved, synchronized, and visible. |

These checks are future validation work. The discovery session produced documentation only.
