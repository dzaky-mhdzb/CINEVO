import type { RequestHandler } from "./$types";

/** The pages a visitor without an account can open; the rest sit behind sign-in. */
const PUBLIC_PATHS = ["/auth/sign-in", "/auth/sign-up"];

export const GET: RequestHandler = ({ url }) =>
	new Response(
		[
			'<?xml version="1.0" encoding="UTF-8"?>',
			'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
			...PUBLIC_PATHS.map(
				(path) => `  <url><loc>${url.origin}${path}</loc></url>`,
			),
			"</urlset>",
			"",
		].join("\n"),
		{
			headers: {
				"content-type": "application/xml; charset=utf-8",
				"cache-control": "public, max-age=3600",
			},
		},
	);
