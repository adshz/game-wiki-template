/**
 * Worker in front of the static assets (wrangler.toml: `main`, with the
 * assets bound as ASSETS and `run_worker_first` for pages).
 *
 * One job: tell the page which country the visitor is in, so the cookie
 * prompt is shown only where the law asks for it (PUBLIC_CONSENT_MODE=region,
 * see src/lib/consent.ts). Every HTML response gets the cookie
 * `aw-geo=<two-letter country>` from Cloudflare's own request.cf.country
 * (XX when Cloudflare has none). No third-party lookup and no extra request;
 * the asset itself is served unchanged, so it stays cacheable.
 *
 * Test override: add ?aw-geo=DE (or US, …) to a URL to get that country's
 * cookie. It can only make a visitor's own browser show or skip the prompt.
 *
 * Optional: with the variable CANONICAL_HOST set (the site's apex domain),
 * requests for www.<apex> and for the *.workers.dev address get a 301 to the
 * same path on the apex.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const apex = env.CANONICAL_HOST;
    if (
      apex &&
      url.hostname !== apex &&
      (url.hostname.endsWith('.workers.dev') || url.hostname === 'www.' + apex)
    ) {
      return Response.redirect('https://' + apex + url.pathname + url.search, 301);
    }
    const res = await env.ASSETS.fetch(request);
    if (!(res.headers.get('content-type') || '').includes('text/html')) return res;
    const forced = (url.searchParams.get('aw-geo') || '').toUpperCase();
    const country = /^[A-Z]{2}$/.test(forced) ? forced : (request.cf && request.cf.country) || 'XX';
    const out = new Response(res.body, res);
    out.headers.append(
      'Set-Cookie',
      'aw-geo=' + country + '; Path=/; Max-Age=86400; SameSite=Lax; Secure',
    );
    return out;
  },
};
