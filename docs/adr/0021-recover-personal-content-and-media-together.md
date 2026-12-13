# Recover the catalog and original media together

A journal restored with broken photo references is incomplete. Pair versioned database backups with independently protected copies of original media and a manifest of file identities, sizes, and checksums. [Supabase database backups](https://supabase.com/docs/guides/platform/backups) cover storage metadata and exclude the files themselves.

## Consequences

For synchronized data, aim for a daily paired recovery point and restoration within one day of a declared loss. Keep a rolling 30-day independent recovery window. These are initial operating targets pending timed restore drills. Verify a representative restore before accepting personal cloud data and after material storage changes. Test a missing photo, a failed backup, an older export, and a restoration after deletion.

Use the same versioned portable package for export, import into a clean browser, and return to local-only use. Include structured records, Markdown, original uploads, layouts, presets, snapshots, references, and reader-created artwork. Exclude credentials and active access grants. Verify contents before replacing anything. Explain any unavailable third-party assets and supply generated bindings.

Ordinary deletions go to recoverable trash for 30 days. Permanently deleting an item removes that item, its derivatives, and its access grants. Confirmed account closure revokes all sessions and publications and removes the account’s active cloud data and derivatives. In both cases, expire affected backups within the recovery window. Keep deletion records long enough to prevent restoration from bringing erased data back. A downloaded export and an offline device outside the service remain under the reader's control.

Use encrypted transport and storage with private media access and audited, restricted support access. The cloud service can process synchronized content for recovery and user-requested publication. Do not claim end-to-end encryption. Keep local-only content on the device, with explicit consent for external lookups that disclose titles.
