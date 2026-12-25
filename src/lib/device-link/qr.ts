import { encode } from "uqr";

/** A QR code as one SVG path: a unit square per dark module, no quiet zone. */
export interface QrPath {
	size: number;
	d: string;
}

export function qrPath(text: string): QrPath {
	const { data, size } = encode(text, { ecc: "M", border: 0 });
	let d = "";
	data.forEach((row, y) => {
		row.forEach((dark, x) => {
			if (dark) {
				d += `M${x} ${y}h1v1h-1z`;
			}
		});
	});
	return { size, d };
}

/** What a waiting device learns when it polls its code. */
export type DeviceLinkStatus = "pending" | "expired" | "approved" | "refused";

/** The device's half of a link: only it can claim the approval with this. */
export const DEVICE_LINK_COOKIE = "cinevo_device_link";
