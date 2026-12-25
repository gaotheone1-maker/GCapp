# QC Integration App

Boiler and pressure plant inspection team app — jobs, live group chat with photos/clips, NDT calibration records, AI report drafting, and Word report downloads.

## What this is

A standalone installable web app (PWA) built from the original "QC Integration App" single-file Claude app. It runs in any browser and installs on phones like a native app.

## Tech stack (all free)

- **Frontend**: plain HTML/CSS/JavaScript (no build step, no framework)
- **Storage + live chat + auth**: Supabase free tier (PostgreSQL, Realtime, Storage)
- **AI proxy**: Netlify Function that calls your own Hermes API server (OpenAI-compatible)
- **PWA**: manifest, icons, service worker for offline use
- **Hosting**: Netlify (free tier) or Cloudflare Pages

## Folder layout

```
qc-integration-app/
  original/          # Original Claude-only source (read-only reference)
  public/            # Deployed app files
    index.html       # Main app
    styles.css       # (inlined in index.html; kept separate if needed)
    app.js           # App logic: Supabase, chat, NDT, report, AI, PWA
    sw.js            # Service worker for offline support
    manifest.json    # PWA manifest
    logo.png         # Team logo (Gao Creative Studios)
    icons/           # PWA icons (192, 512, maskable)
  netlify/
    functions/
      ai.js          # AI proxy function -> Hermes API server
  .env.example       # Copy to .env and fill in your values (never commit .env)
  .gitignore         # Excludes node_modules, .env, logs, etc.
  netlify.toml       # Netlify build + redirect config
  package.json       # Project metadata
```

## Environment setup

1. Copy `.env.example` to `.env`:
   ```
   cp .env.example .env
   ```

2. Fill in `.env` with your own values. Never commit `.env` — it's gitignored.

   | Variable | What it is |
   |----------|------------|
   | `VITE_SUPABASE_URL` | Your Supabase project URL (Settings > API) |
   | `VITE_SUPABASE_ANON_KEY` | Supabase anon (public) key |
   | `VITE_INVITE_CODE` | Team invite code — strangers can't sign up without it |
   | `VITE_HERMES_URL` | Your Hermes API server URL (e.g. a Cloudflare tunnel) |
   | `VITE_HERMES_KEY` | Your Hermes API key |

3. For Netlify, set `HERMES_URL` and `HERMES_KEY` in the Netlify dashboard (Site settings > Environment variables). The frontend `VITE_*` vars go in Netlify environment variables too.

## Supabase setup

1. Create a free project at [supabase.com](https://supabase.com).
2. In the SQL Editor, run the schema from `SKILL references/supabase-schema.md` (or create the tables manually):
   - `members`, `jobs`, `job_messages`, `channel_messages`, `ndt_records`, `reports`
3. Enable Row Level Security (RLS) on every table.
4. Create a private Storage bucket called `uploads` (max 30 MB per file).
5. Add the URL and anon key to `.env` / Netlify environment variables.

## AI server warning

The AI report drafting and assistant call your own Hermes API server at `HERMES_URL`. That computer **must stay on** for the AI to work. If you use a free Cloudflare quick-tunnel, the URL changes when the tunnel restarts — use a fixed domain or dynamic DNS instead.

The browser never sees `HERMES_KEY` — it stays on the Netlify function server.

## PWA install

- **Android**: open the web link in Chrome, tap the menu, "Add to Home Screen". Or install the APK from GitHub Releases.
- **iPhone**: open the web link in Safari, tap Share, then "Add to Home Screen".

## GitHub deployment

1. Create a GitHub repo called `qc-integration-app`.
2. Push this folder.
3. Connect the repo to Netlify (or Cloudflare Pages).
4. Set environment variables in the hosting dashboard.
5. Deploy — the app gets a public link your team can open on any phone.

## Testing

1. Run locally: open `public/index.html` in a browser, or serve with any static server.
2. Create two test accounts with the invite code.
3. Create a job, send a chat message, upload a photo, add an NDT record, draft a report with AI, download the Word file.
4. Delete test data when done.

## License

MIT. Free to use for your inspection team.
