# Job Application Tracker — Private Cloud Sync

Original entry URL: https://williamnazarref.github.io/Job-Application-Tracker/

Private cloud workspace: https://job-application-tracker-cloud.willi-fern-2508.chatgpt.site/

The entry page retains the original local tracker and access code. The **Open cloud-synced tracker** link opens a private ChatGPT Sites workspace with a dedicated Cloudflare D1 database. Sign in using the same ChatGPT account on Windows, macOS, iOS and Android, then enter the original tracker code.

For existing local records, unlock the local tracker, go to Data & backup and export JSON. In the private cloud workspace, unlock and choose **Merge JSON backup**. Repeat on any device that has distinct local records. Merge preserves existing cloud data; regular Restore intentionally replaces the register.

Cloud changes are encrypted and checked automatically approximately every three seconds while the workspace is open and unlocked. A revision-checked commit protects against simultaneous overwrite; conflicting record edits are kept as reviewable copies. Sync resumes upon reconnect and focus. Browser notification permissions and sound activation remain specific to each device.

The prior optional Supabase files are retained in Git history and are no longer used by the live entry page. The private workspace does not require a Supabase account.

Do not upload exported JSON/CSV backups to this public repository. Keep backups private.
