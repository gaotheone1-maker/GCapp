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
8. Turn **OFF** "Enable email confirmations" so users can sign in without waiting for an email.
9. Go to **Authentication → Settings → General** (or the sign-up settings panel).
10. Turn **OFF** "Allow new users to sign up". This blocks anyone from creating an account directly through Supabase. All accounts must be created through the app's sign-up screen, which checks the invite code. Do this **before** sharing the site with your team.
11. Go to **Settings → API**.
12. Copy the **Project URL** and the **anon public** key. You will need these for Netlify.

## Part B: Netlify (free tier)

1. Push this repo to GitHub (see Part G).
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
3. Enter a **username** (for example `gao`), your name, a password, and the invite code you set in Netlify.
4. The app turns your username into `gao@example.com` behind the scenes — you do not type an email address.
5. Choose your role: Inspector, NDT, or Office. (Admin is not available at sign-up.)
6. Tap "Create profile and enter".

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

   The role trigger allows this from the SQL editor because `auth.uid()` is null there. It will **not** allow a normal app user to change roles through the app.

4. Refresh the app. Your profile chip should now say Admin.

Only an Admin can change other people's roles, remove team members, or reset passwords. Admin cannot be assigned through sign-up or through the app — only through this SQL command.

## Part E: Reset a member's password (Admin only)

Because usernames map to fake `@example.com` addresses, standard email password resets will not work. An Admin can reset a password directly:

1. Sign in as Admin.
2. Tap your profile (avatar) → "Your profile".
3. Find the team member in the list.
4. Tap "Reset password" next to their name.
5. Enter a temporary password (8+ characters). The app does not show or log this password after sending it.
6. Tell the member the temporary password in person or by another secure channel.
7. The member signs in with their username and the temporary password, then changes it in their profile.

## Part F: Install on your phone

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

## Part G: Push to GitHub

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

## Admin dashboard

The Admin screen is available to users with the `Admin` role in the `members` table. It shows three panels:

- **Connection**: Hermes API server status (online / key rejected / offline / not set up) with response time.
- **Team**: All members with name, username, role, title, join date, last sign-in, plus Edit, Reset password, and Remove actions.
- **Task scores**: Per-job readiness (template, notes, NDT, photos, draft) and per-person task counts, plus a "Needs attention" list.

To enable it:

1. Make yourself Admin in Supabase (see Part D of Setup Steps).
2. Set `HERMES_URL` and `HERMES_KEY` in Netlify environment variables for the Connection panel to work.
3. Deploy the `netlify/functions/admin-dashboard.js` function and add the redirect in `netlify.toml` (already included).
4. The Admin nav item appears automatically when you sign in as Admin.

## Zwane GVI Rev 03 template

A built-in Zwane GVI Rev 03 visual inspection report template is available on the Report screen. Click "Use Zwane GVI Rev 03" to insert it into the template field. The template uses only generic placeholders (e.g. [Client], [Site], [Unit]) — no real client data is included.

When the Zwane template is active, the AI drafting rules are adjusted to:
- Use only facts from job notes, chat, NDT records and template fields
- Write "N/A" only when the notes explicitly say N/A, otherwise "NOT PROVIDED"
- Never invent measurements, serial numbers, report numbers or names
- Leave all signature and approval lines blank ("Signature: ____")

The "Export PDF" button opens a print-friendly A4 view of the draft for Save as PDF. The "Template reference" button shows the form layout filled only with placeholders.

## What you can test without the AI (computer can be off)

Everything except the "Draft report with AI" button and the AI assistant orb. Those call `/api/ai`, which needs your Hermes server running. All of the following work with Supabase only:

- Sign up with the invite code
- Sign in / sign out
- Create, open, and close jobs
- Send and read chat messages (live, via Supabase Realtime)
- Upload photos and video clips
- Add, view, and delete NDT calibration records
- Load and edit a report template (.docx or .txt)
- Type and save report notes
- Manually write and save a draft report (without AI)
- Approve a report
- Export a report to Word (.docx)
- Install the PWA on your phone
- Admin: reset a member's password, change roles, remove members