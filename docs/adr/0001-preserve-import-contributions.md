# Preserve each import's contribution to the catalog

Several platforms can describe the same reading experience, and a later export can omit a book the reader still wants to keep. The catalog retains source associations through merges and tracks the origin of individual values so repeated imports can update the same records without duplicating them, overriding reader edits, or treating omissions as deletions.

## Consequences

Catalog ingestion and normalization handles platform-specific exports. Reader-initiated file imports work without continuous access to third-party accounts, and future official integrations can use the same reconciliation rules.

Readers preview changes before applying an import. Undo reverses that import's contributions, preserves unrelated later edits, and surfaces conflicts for review. Restoring the entire catalog to an earlier snapshot would lose later work.
