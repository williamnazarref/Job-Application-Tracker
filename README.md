# Job Application Tracker — protected web edition

This package contains the existing job application tracker with Edit, Close and Delete controls and a real server-verified, single-access-code login. The login is a light, responsive single-field form; the tracker retains dark mode.

## Windows quick start
1. Install Python 3.10 or newer if necessary. Extract this entire ZIP into a folder you control. Do not use a shared/public folder.
2. Double-click START_TRACKER.bat. It creates a virtual environment, installs requirements, and on first setup generates a private random access code. Save that code in your password manager; it appears only in the terminal, never on the login page or in the bundled files.
3. After the server starts, open **http://127.0.0.1:8765** in Opera, Chrome, Edge or another modern browser. Enter your code; every typed character is masked. The server redirects you into the tracker.
4. Keep the server terminal open while using the app. Press Ctrl+C in the terminal to stop it.

If setup was interrupted or the launcher says no code is configured, run the manual init command below.

## Manual setup (Windows PowerShell)
```powershell
py -3 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe server.py init-code
.venv\Scripts\python.exe server.py serve
```
On macOS/Linux: use `python3 -m venv .venv`, then `.venv/bin/python` in place of the Windows commands.

Use `server.py init-code --choose` to set your own private code (16–256 characters, case-sensitive; leading and trailing whitespace ignored). By default a generated code expires after 365 days. Use `--days N` to change that when creating or rotating it. To revoke and replace your code, run `server.py rotate-code` (or `--choose`) with the same virtual-environment Python. Rotation invalidates existing sessions but retains application records.

No sample or demo codes are included. Incorrect and expired codes receive a generic error. The server limits attempts. Browser sessions expire after at most 12 hours.

## Data and migration
The web edition stores all tracker records in **data/tracker.sqlite3** (SQLite). It does not read the older standalone app's browser-local storage. In your older tracker, export a JSON backup (or CSV); then sign into this web edition and use Data & backup > Restore JSON/CSV. Export regular backups and protect them; they contain personal job-search information. The database is not encrypted at rest, so keep the containing directory private and consider device encryption. Do not share the database or backups publicly.

Edit opens the existing application record. Close sets Closed / No Response, stops reminders and retains historical records. Delete asks for confirmation and removes the record and its related information. You can change a closed status again from the register.

## To make the login accessible through a public HTTPS hyperlink
The included local address works only on the computer running the server. This package is not already deployed to a public web host.
- Choose a trusted hosting provider with a persistent private disk and Python support, install requirements, provision the access code on the server terminal, and set TRACKER_DATA_DIR to the persistent private directory.
- Set TRACKER_PUBLIC_ORIGIN to your actual HTTPS origin, with no trailing path, e.g. the origin assigned by your host. The server validates the Host and Origin headers. Configure the HTTPS reverse proxy to preserve the public Host; do not expose the backend plain-HTTP port to the Internet. Serve through a private interface/network as supported by your host.
- Run `python server.py serve --host 0.0.0.0 --port 8765` only inside a private deployment behind that proxy; otherwise use the default loopback binding.
- The HTTPS setup enables Secure cookies and HSTS. Local loopback HTTP is intentionally allowed for local use. Do not use public plain HTTP.
- Protect the data directory, rotate codes as needed, and back up the persistent data. This is a single-owner app: anyone with your access code has access to the same tracker. Separate users would require separate accounts and authorization.
- For Internet-facing operation, review proxy configuration and security with your hosting provider, and add external rate limiting/monitoring appropriate to your deployment. The app has basic built-in rate limiting and session protection but is not a third-party security-audited production service.

## Files
- server.py: authentication, database, access-code provisioning, private tracker API.
- assets/login.html, login.css, login.js: responsive login UI.
- assets/tracker.html, tracker.js: the updated tracker frontend, served only after authentication.
- START_TRACKER.bat and requirements.txt: Windows launch and dependencies.

Opening the HTML inside assets directly does not run the protected application. Start the server and use the login hyperlink instead.
