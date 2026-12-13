# Require proof of both identities before linking

Matching email addresses alone cannot join two reading histories. Prefer Auth0 for managed sign-in with [separate identities by default](https://auth0.com/docs/manage-users/user-accounts/user-account-linking). [Supabase Auth's automatic email linking](https://supabase.com/docs/guides/auth/auth-identity-linking) conflicts with this choice. Use managed PostgreSQL and private object storage on Supabase independently of the login provider.

## Consequences

Map each verified issuer and subject to an internal reader identity. Require fresh proof of both logins before linking and preserve at least one recovery route. Support Google, Apple, email with a password, passwordless email, [passkeys where supported](https://auth0.com/docs/authenticate/database-connections/passkeys), optional multifactor authentication, recovery codes, device revocation, and sign-in alerts. Recheck identity before sensitive account actions.

[Auth0 email links](https://auth0.com/docs/authenticate/passwordless/authentication-methods/email-magic-link) have a same-browser constraint under Classic Login and do not work with Universal Login. Prefer the [email code flow](https://auth0.com/docs/authenticate/passwordless/authentication-methods/email-otp) across devices. Keep email links in scope and validate a compatible managed flow before provider commitment. Explicit linking and recovery take priority over login convenience.

Keep an application server between clients and privileged operations. Use [row-level policies](https://supabase.com/docs/guides/database/postgres/row-level-security) scoped to the verified reader, [private media](https://supabase.com/docs/guides/storage/buckets/fundamentals), and separate publication permissions. Verify wrong-account denial across rows, search, files, exports, snapshots, and devices before handling real journals.
