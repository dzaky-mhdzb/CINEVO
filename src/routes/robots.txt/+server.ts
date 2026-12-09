import type { RequestHandler } from "./$types";

/**
 * Crawlers may index the public sign-in pages (everything else needs an
 * account); the API and the admin area stay out. Built per request so the
 * sitemap line carries whatever origin the instance is served from.
 */
export const GET: RequestHandler = ({ url }) =>
	new Response(
		[
			"User-agent: *",
			"Disallow: /api/",
			"Disallow: /admin",
			"Disallow: /dev",
			"Disallow: /party",
			"",
			`Sitemap: ${url.origin}/sitemap.xml`,
			"",
		].join("\n"),
		{
			headers: {
				"content-type": "text/plain; charset=utf-8",
				"cache-control": "public, max-age=3600",
			},
		},
	);
