# QC Integration App — Setup Steps

Click-by-click guide to get the app live and install it on your phone.
Do not put real passwords or keys in this file.

## Part A: Supabase (free tier)

1. Go to supabase.com and create a free account.
2. Click "New Project", give it a name, pick a region, and set a database password. Write this password down — you will not see it again.
3. Wait for the project to finish provisioning.
4. In the left sidebar, go to **SQL Editor**.
5. Copy the entire contents of `supabase-schema.sql` and paste it into the SQL Editor.
6. Click **Run**. This creates all tables, security policies, the `uploads` storage bucket, and realtime publication.
7. Go to **Authentication → Settings → Email**.
8. Turn **OFF** "Enable email confirmations" (or "Confirm email") so users can sign in without waiting for an email.
9. Go to **Settings → API**.
10. Copy the **Project URL** and the **anon public** key. You will need these for Netlify.

## Part B: Netlify (free tier)

1. Push this repo to GitHub (see Part F).
2. Go to netlify.com and create a free account.
3. Click "Add new site" → "Import an existing project" → connect GitHub.
4. Select this repository (`qc-integration-app`).
5. Build settings (detected from netlify.toml):
   - Base directory: leave blank (root)
   - Build command: `./build.sh`
   - Publish directory: `public`
6. Click "Deploy site".
7. Go to **Site settings → Environment variables**.
8. Add these six variables:

| Variable | Where to get it | Secret? |
|----------|-----------------|---------|
| VITE_SUPABASE_URL | Supabase → Settings → API → Project URL | No |
| VITE_SUPABASE_ANON_KEY | Supabase → Settings → API → anon public key | No |
| INVITE_CODE | You choose (at least 12 characters) | YES |
| SUPABASE_SERVICE_ROLE_KEY | Supabase → Settings → API → service_role key | YES |
| HERMES_URL | Your Hermes API server URL (for AI features) | No |
| HERMES_KEY | Your Hermes API key | YES |

9. Trigger a redeploy so `build.sh` picks up the variables.
10. Your app is live at the Netlify URL (e.g. `https://yoursite.netlify.app`).

## Part C: First sign-up

1. Open the Netlify URL on your phone or computer.
2. Tap "Create profile".
3. Enter your name, email (use a real email or a fake one like `yourname@team.co.za`), password, and the invite code you set in Netlify.
4. Choose your role: Inspector, NDT, or Office. (Admin is not available at sign-up.)
5. Tap "Create profile and enter".

## Part D: Make yourself Admin

Supabase does not assign Admin automatically. You must run one SQL command once.

1. Go to Supabase → **SQL Editor**.
2. Find your user id:
   - Run: `select id, email from auth.users;`
   - Or go to **Authentication → Users** and copy your id from the list.
3. Run this exact command (replace `YOUR-USER-ID` with your actual id):

   ```sql
   update members set role = 'Admin' where id = 'YOUR-USER-ID';
   ```

4. Refresh the app. Your profile chip should now say Admin.

Only an Admin can change other people's roles or remove team members. Admin cannot be assigned through the app or through sign-up — only through this SQL command.

## Part E: Install on your phone

**Android (Chrome):**
1. Open the Netlify URL in Chrome.
2. Tap the three-dot menu → "Add to Home screen".
3. Tap "Add". The app icon appears on your home screen.

**iPhone (Safari):**
1. Open the Netlify URL in Safari.
2. Tap the Share button (square with arrow).
3. Scroll down and tap "Add to Home Screen".
4. Tap "Add".

The app now opens like a native app. Cached parts work offline.

## Part F: Push to GitHub

1. Open a terminal in this folder.
2. `git add -A`
3. `git commit -m "Add SETUP-STEPS.md deployment guide"`
4. `git push`

## Env var summary (six names)

| Variable | Secret? | Notes |
|----------|---------|-------|
| VITE_SUPABASE_URL | No | Supabase project URL |
| VITE_SUPABASE_ANON_KEY | No | Supabase anon public key |
| INVITE_CODE | YES | At least 12 chars; never share publicly |
| SUPABASE_SERVICE_ROLE_KEY | YES | Bypasses all security; never expose |
| HERMES_URL | No | Your Hermes AI server URL |
| HERMES_KEY | YES | Your Hermes API key |

Never commit `.env` or any file containing real keys.