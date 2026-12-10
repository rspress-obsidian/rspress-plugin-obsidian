import { frontmatterLength } from "../shared/content-flags.js";
import { hasComments, removeAllComments } from "./comments.js";

/**
 * Rspress takes a page's title from the raw `# H1`, comments included, in three
 * separate places: page data, compiled page metadata and the auto sidebar.
 */
export function withoutComments<T>(title: T): T | string {
	// YAML may hand over a number or a date: `title: 2024`.
	if (typeof title !== "string" || !hasComments(title)) return title;
	return removeAllComments(title, { fragment: true }).replace(/\s+/g, " ").trim();
}

/** The title Rspress's auto sidebar picks: the first `# …` line, comments and all. */
function sidebarHeading(source: string): string | undefined {
	const body = source.slice(frontmatterLength(source));
	const match = body.match(/^#\s+(.*?)\n$/m) ?? body.match(/^#\s+(.*)$/m);
	return match?.[1]?.replace(/\s*\\?\{#[^{}]*\}\s*$/, "");
}

/**
 * The title to show when the auto sidebar would pick a `# …` line a comment
 * hides, or `undefined` when its pick is visible. Cutting comments from the
 * entry's own text cannot help there: the delimiters are on other lines.
 */
export function replacementSidebarTitle(source: string, fileName: string): string | undefined {
	if (!hasComments(source)) return undefined;
	const picked = sidebarHeading(source);
	const shown = sidebarHeading(removeAllComments(source))?.replace(/\s+/g, " ").trim();
	if (picked === undefined || withoutComments(picked) === shown) return undefined;
	return shown || fileName;
}

/**
 * Clean the `"text"` of every sidebar and nav entry in the site data module.
 * `replacements` is keyed by the entry's `_fileKey`.
 */
export function cleanSiteDataModule(
	code: string,
	replacements: ReadonlyMap<string, string> = new Map(),
): string {
	if (replacements.size === 0 && !hasComments(code)) return code;
	return code.replace(
		/("text":\s*)("(?:[^"\\]|\\.)*")(?=([^{}[\]]*?"_fileKey":\s*("(?:[^"\\]|\\.)*"))?)/g,
		(_, key: string, value: string, _rest?: string, fileKey?: string) => {
			const replacement = fileKey ? replacements.get(JSON.parse(fileKey)) : undefined;
			return key + JSON.stringify(replacement ?? withoutComments(JSON.parse(value)));
		},
	);
}
