# Save locally and reconcile changes by intent

A phone can edit a review while an offline laptop rearranges a shelf. Replacing the entire library with the last device's copy loses one of those changes. Save the edit and its pending synchronization record together in IndexedDB, then reconcile acknowledged revisions per reader when connected.

## Consequences

Use stable identifiers and a unique operation identifier for retries. The server authorizes the reader, checks the base revision, validates the change, and records its result atomically. A retry returns the existing result. Devices pull missed changes, including deletions. A stale device beyond retained history reloads a fresh baseline and reconciles its pending edits before resuming.

| Collision | Resolution |
| --- | --- |
| Different fields or separate new entries | Combine both |
| Two edits to the same journal text | Keep both revisions and let the reader reconcile |
| Concurrent placement into the same space | Keep the accepted placement and preview a valid alternative for the pending move |
| One book moved twice, including across rooms | Resolve as one move involving both surfaces. Never duplicate the copy |
| Furniture move affecting multiple shelves | Revalidate all affected placements, routes, locks, and reservations together before committing |
| Edit arrives after deletion | Preserve recoverable work for review without silently restoring the deleted record |
| Import interrupted or repeated | Resume from staging, apply confirmed changes once, and preserve the import history |

Show local, pending, synchronized, and needs-attention states. Pending media prevents a fully synchronized status. Preserve unsent work across interruptions and require a choice before clearing it on sign-out. Account switching isolates drafts, files, and caches. A shared-device session avoids persistent private storage unless chosen.

Keep the interface, catalog, and previously saved rooms usable offline. Offer an explicit offline download for selected rooms and personal media. Rebuild replaceable assets first when space is tight. Never claim a failed write succeeded. Offer immediate export or space recovery if a save fails.

[IndexedDB transactions](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) support local saves. [Browser storage policies](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) make quotas, persistence requests, and eviction handling necessary. A guest's independent export is their recovery path if local storage disappears.
