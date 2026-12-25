#!/bin/bash
# Tunnel update script — run this whenever your free Cloudflare tunnel URL changes.
# Budget is R0: no domain, no paid services.
#
# Prerequisites (run once):
#   npm install -g netlify-cli
#   netlify login          # opens browser to authenticate Netlify
#   netlify link           # links this folder to your Netlify site (pick your QC app)
#
# Usage:
#   1. Start your Cloudflare tunnel and copy the new URL (e.g. https://abc123.trycloudflare.com)
#   2. Edit NEW_URL below
#   3. Run this script: ./tunnel-update.sh
#
# It updates HERMES_URL in Netlify and redeploys so the /api/ai function can reach your Hermes server.

NEW_URL="https://your-new-tunnel.trycloudflare.com"

if [ "$NEW_URL" = "https://your-new-tunnel.trycloudflare.com" ]; then
  echo "ERROR: Edit NEW_URL in this script first."
  exit 1
fi

echo "Updating HERMES_URL to $NEW_URL ..."
netlify env:set HERMES_URL "$NEW_URL"

echo "Redeploying ..."
netlify deploy --build --prod

echo "Done. Check https://app.netlify.com for deploy status."
