import { APP_HEADLINE } from "#lib/core/brand.js";

// The page search engines index for the whole site: its title is the headline.
export const load = () => ({ documentTitle: APP_HEADLINE });
