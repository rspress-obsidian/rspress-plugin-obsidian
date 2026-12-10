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
function sidebarHeading(body: string): string | undefined {
	const match = body.match(/^#\s+(.*?)\n$/m) ?? body.match(/^#\s+(.*)$/m);
	return match?.[1]?.replace(/\s*\\?\{#[^{}]*\}\s*$/, "").trim();
}

/** A sidebar entry's title as Rspress picked it, and what to show instead. */
export interface SidebarTitle {
	picked: string;
	shown: string;
}

/**
 * Set when the auto sidebar would pick a `# …` line a comment hides. Cutting
 * comments from the entry's own text cannot help there: the delimiters may be
 * on other lines. A title the author set in frontmatter is left alone.
 */
export function replacementSidebarTitle(
	source: string,
	fileName: string,
	mdx = false,
): SidebarTitle | undefined {
	if (!hasComments(source)) return undefined;
	const frontmatter = frontmatterLength(source);
	if (/^title:[ \t]*\S/m.test(source.slice(0, frontmatter))) return undefined;
	const picked = sidebarHeading(source.slice(frontmatter));
	const visible = removeAllComments(source, { mdx }).slice(frontmatter);
	const shown = visible
		.match(/^#[ \t]+(?=\S)(.*)$/m)?.[1]
		?.replace(/\s+/g, " ")
		.trim();
	if (picked === undefined || withoutComments(picked) === shown) return undefined;
	return { picked, shown: shown || fileName };
}

type Replacement = (fileKey: string) => SidebarTitle | undefined;

function cleanEntries(node: unknown, replacement: Replacement): void {
	if (typeof node !== "object" || node === null) return;
	const entry = node as { text?: unknown; description?: unknown; _fileKey?: unknown };
	if (typeof entry.text === "string") {
		const found = typeof entry._fileKey === "string" ? replacement(entry._fileKey) : undefined;
		// Only Rspress's own pick is replaced: a `_meta.json` label stays.
		entry.text = found?.picked === entry.text ? found.shown : withoutComments(entry.text);
	}
	if (entry.description !== undefined) entry.description = withoutComments(entry.description);
	for (const value of Object.values(entry)) cleanEntries(value, replacement);
}

/** Clean every sidebar and nav entry in the `virtual-site-data` module. */
export function cleanSiteDataModule(code: string, replacement: Replacement): string {
	const start = code.indexOf("{");
	// The dev server appends its own code. Pretty-printed, as Rspress writes it,
	// the object ends at the first line that is a bare closing brace.
	const closing = code.indexOf("\n}", start);
	const end = closing === -1 ? code.lastIndexOf("}") + 1 : closing + 2;
	let siteData: { themeConfig?: unknown };
	try {
		siteData = JSON.parse(code.slice(start, end));
	} catch (error) {
		console.warn(`[rspress-plugin-obsidian] Sidebar titles not checked for comments: ${error}`);
		return code;
	}
	const before = JSON.stringify(siteData);
	cleanEntries(siteData.themeConfig, replacement);
	if (JSON.stringify(siteData) === before) return code;
	return code.slice(0, start) + JSON.stringify(siteData) + code.slice(end);
}
