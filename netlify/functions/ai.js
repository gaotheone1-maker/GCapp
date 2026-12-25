// Netlify Function: proxies AI requests to the user's Hermes API server.
// Browser never sees HERMES_KEY. Reads HERMES_URL and HERMES_KEY from Netlify env vars.

export default async (req, context) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'content-type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS'
      }
    });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const hermesUrl = process.env.HERMES_URL;
  const hermesKey = process.env.HERMES_KEY;

  if (!hermesUrl || !hermesKey) {
    return new Response(JSON.stringify({ error: 'AI not configured on server' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const body = await req.text();

  try {
    const upstream = await fetch(`${hermesUrl.replace(/\/+$/, '')}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${hermesKey}`
      },
      body
    });

    const data = await upstream.text();
    return new Response(data, {
      status: upstream.status,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
      }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: 'Upstream AI unreachable' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
