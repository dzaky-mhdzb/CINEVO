import { APP_NAME } from "#lib/core/brand.js";

/** What an email says, once: `emailHtml` and `emailText` both render it. */
export interface EmailContent {
	/** The inbox preview line. */
	preview: string;
	/**
	 * The site's public origin: where the logo is served, and the host named in
	 * the top line. Defaults to the button's origin, which for an admin email is
	 * the dashboard's own host, so admin emails pass the site's.
	 */
	site?: string;
	/** What the email is about, shown next to the name in its top line ("Account"). */
	topic?: string;
	heading: string;
	/** Plain text; a line break inside one stays a line break. */
	paragraphs: string[];
	/** A value shown on its own, monospaced (a URL, an address). */
	detail?: string;
	action?: { label: string; url: string };
	footnote: string;
}

function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

const FONT =
	"-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

// One graphite ramp. The only colour in the email is the logo itself.
const PAGE = "#141415";
const RAISED = "#19191b";
const HAIRLINE = "rgba(237,237,237,0.08)";
const TEXT = "#ededed";
const SECONDARY = "#a1a1a6";
const MUTED = "#85858b";

/** The site the email is from: `site`, else the origin the button links to. */
function siteOf(content: EmailContent): URL | null {
	const origin = content.site ?? content.action?.url;
	if (!origin) {
		return null;
	}
	try {
		return new URL(origin);
	} catch {
		return null;
	}
}

function slateLine(content: EmailContent, site: URL | null): string {
	const name = content.topic
		? `${APP_NAME} · ${escapeHtml(content.topic)}`
		: APP_NAME;
	const host = site
		? `<td align="right" style="font-family:${MONO};font-size:12px;line-height:16px;color:${MUTED}"><a href="${escapeHtml(site.origin)}" style="color:${MUTED};text-decoration:none">${escapeHtml(site.host)}</a></td>`
		: "";
	// The host is a link of its own, styled muted: Gmail turns bare domain text
	// into a blue underlined link otherwise.
	return `<tr><td style="padding:0 0 16px;border-bottom:1px solid ${HAIRLINE}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-family:${MONO};font-size:12px;line-height:16px;color:${MUTED}">${name}</td>${host}
</tr></table>
</td></tr>`;
}

// Tables and inline styles only: that is all mail clients reliably render.
export function emailHtml(content: EmailContent): string {
	const site = siteOf(content);
	const logo = site
		? `<tr><td style="padding:0 0 40px"><img src="${escapeHtml(`${site.origin}/icon-192.png`)}" width="40" height="40" alt="${APP_NAME}" style="display:block;border:0;border-radius:10px"></td></tr>`
		: "";
	const paragraphs = content.paragraphs
		.map(
			(text) =>
				`<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:${SECONDARY}">${escapeHtml(text).replaceAll("\n", "<br>")}</p>`,
		)
		.join("");
	const action = content.action
		? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 0"><tr><td style="border-radius:10px;background:${TEXT}"><a href="${escapeHtml(content.action.url)}" style="display:inline-block;padding:12px 20px;font-family:${FONT};font-size:15px;line-height:20px;font-weight:600;color:${PAGE};text-decoration:none;border-radius:10px">${escapeHtml(content.action.label)}</a></td></tr></table>`
		: "";
	const detail = content.detail
		? `<div style="margin:32px 0 0;padding:12px 16px;border-radius:8px;background:${RAISED};border:1px solid ${HAIRLINE};font-family:${MONO};font-size:12px;line-height:20px;color:${SECONDARY};word-break:break-all">${escapeHtml(content.detail)}</div>`
		: "";
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${escapeHtml(content.heading)}</title>
</head>
<body style="margin:0;padding:0;background:${PAGE};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(content.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAGE}">
<tr><td align="center" style="padding:48px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;font-family:${FONT}">
${logo}
${slateLine(content, site)}
<tr><td style="padding:32px 0 0">
<h1 style="margin:0 0 16px;font-size:28px;line-height:36px;font-weight:500;color:${TEXT}">${escapeHtml(content.heading)}</h1>
${paragraphs}${action}${detail}
</td></tr>
<tr><td style="padding:40px 0 0">
<div style="border-top:1px solid ${HAIRLINE};padding:16px 0 0;font-size:12px;line-height:20px;color:${MUTED}">${escapeHtml(content.footnote)}</div>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

export function emailText(content: EmailContent): string {
	return [
		content.heading,
		...content.paragraphs,
		...(content.detail ? [content.detail] : []),
		...(content.action
			? [`${content.action.label}: ${content.action.url}`]
			: []),
		"--",
		content.footnote,
	].join("\n\n");
}
