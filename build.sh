#!/bin/bash
# Build step for Netlify: injects Supabase URL and anon key into public/app.js
# so the browser can connect to Supabase without Vite.
set -e

echo "Injecting Supabase config into public/app.js..."

if [ -z "$SUPABASE_URL" ] || [ -z "$SUPABASE_ANON_KEY" ]; then
  echo "ERROR: SUPABASE_URL and SUPABASE_ANON_KEY must be set as Netlify env vars."
  exit 1
fi

sed -i "s|__SUPABASE_URL__|$SUPABASE_URL|g" public/app.js
sed -i "s|__SUPABASE_ANON_KEY__|$SUPABASE_ANON_KEY|g" public/app.js

echo "Build complete."
