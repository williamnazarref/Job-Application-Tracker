# Job Application Tracker — cloud sync activation
The GitHub Pages address stays unchanged: https://williamnazarref.github.io/Job-Application-Tracker/

The hosted version still saves encrypted data in the browser and accepts the same access code. Cloud sync is optional until a Supabase project is configured.

## Provision a private cloud account
1. In your own Supabase Dashboard, create or select a project. Review any plan or billing terms before creating a paid project.
2. In SQL Editor, run the entire `supabase-sync.sql` migration in this repository. It creates only new tracker-specific objects, enables RLS, grants authenticated users access to their own rows, and enables Realtime.
3. In Authentication > URL Configuration, set this tracker URL as an allowed redirect (include the trailing slash). Use the same Site URL when this is a dedicated tracker project.
4. In Authentication > Users, add your own email user. Restrict sign-ups if appropriate for a dedicated project. Configure email delivery (the site's usual SMTP/email limits apply). You may set a password or use the email sign-in link. The same identity must be used on every device.
5. Copy the Project URL and public publishable key (legacy anon key is also supported). Do not copy a secret or service-role key. Set them in `cloud-config.js` and commit to main, or enter them in Data & backup > Cross-device cloud sync > Cloud project settings on each device.
6. After the GitHub Pages build, open the same URL on the original browser first. Unlock as usual, export a JSON backup, sign into the cloud account and approve the initial merge. Wait for "Live sync" or "Cloud synced."
7. Open on another device, unlock with the same tracker access code, and sign into the exact same cloud account. Approve the initial merge; check that records, notes, dates and totals agree. Repeat on Windows, macOS, Android and iOS browsers.

## Behavior
- Local saves stay independent of the connection. The cloud receives only AES-GCM encrypted tracker snapshots; account isolation is enforced server-side, not merely by the access-code screen.
- Realtime events request a revision-checked refresh. Focus, reconnect and 30-second polling provide fallback. The app does not claim it can sync while closed, locked, or without network access.
- First connection merges records without discarding local-only records. Restore/clear from the app after enabling sync is a normal change that can propagate, so export a backup first. Concurrent edits to different fields merge; overlapping record edits produce a reviewable conflict copy. Concurrent deletion and editing preserve the edit.
- The same browser refuses to upload to a different cloud account after it has been bound to an identity. Disconnect does not delete local data or cloud records.
- This version synchronizes saved records and activity, not unsaved form drafts, device notification permissions, or browser audio settings. Interview reminders retain their existing local browser limitations.
- Existing access-code auth remains a local unlock, not server login. Supabase Auth provides real cloud authorization; use a strong cloud account credential.
- Large snapshots over the database payload limit fail safely and remain local; keep regular JSON backups. Realtime delivery for very large snapshots can fall back to polling.
- The initial release was tested against a simulated backend. Live Supabase account and device tests require actual project credentials and deployment of the migration.

## Rollback
The previous `index.html` remains in Git history. Do not delete the existing browser data or cloud database. Export a backup before any rollback.
