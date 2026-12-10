import { readFileSync } from "node:fs";
import path from "node:path";
import { frontmatterLength, getContentLineFlags } from "../shared/content-flags.js";
import {
	blankComments,
	findCommentRanges,
	hasComments,
	isMdx,
	withoutComments,
} from "./comments.js";
import { scanPageHeadings, withoutExplicitId } from "./heading-text.js";
import { fallbackTitle } from "./outline.js";

/** The `# …` line Rspress's auto sidebar takes its title from, comments and all. */
function sidebarLine(body: string): RegExpMatchArray | null {
	return body.match(/^#\s+(.*?)\n$/m) ?? body.match(/^#\s+(.*)$/m);
}

/** A sidebar entry's title as Rspress picked it, and what to show instead. */
export interface SidebarTitle {
	picked: string;
	shown: string;
}

/** The first `#` heading a reader sees, never a `#` line inside code. */
function visibleTitle(source: string, mdx: boolean): string | undefined {
	const lines = blankComments(source, mdx).split(/\r?\n/);
	const headings = scanPageHeadings(lines, getContentLineFlags(lines));
	return headings.find((h) => h.topLevel && h.depth === 1)?.text;
}

/**
 * Set when a comment hides the line the auto sidebar picks, or runs past it.
 * Cutting comments from the entry's own text cannot help there, because a
 * delimiter is on another line. A frontmatter `title` is left alone.
 */
export function replacementSidebarTitle(
	source: string,
	fileKey: string,
	mdx = false,
): SidebarTitle | undefined {
	if (!hasComments(source)) return undefined;
	const frontmatter = frontmatterLength(source);
	if (/^title:[ \t]*\S/m.test(source.slice(0, frontmatter))) return undefined;
	const line = sidebarLine(source.slice(frontmatter));
	if (line?.[1] === undefined) return undefined;
	const picked = withoutExplicitId(line[1]);
	const start = frontmatter + (line.index ?? 0);
	const end = start + line[0].trimEnd().length;
	const isSplit = findCommentRanges(source, false, mdx).some(
		(range) => range.start < end && range.end > start && (range.start <= start || range.end > end),
	);
	if (!isSplit && withoutComments(picked) !== "") return undefined;
	return { picked, shown: visibleTitle(source, mdx) || fallbackTitle(fileKey) };
}

/** The replacement for the page a sidebar entry's `_fileKey` names. */
export function readSidebarTitle(
	docsRoot: string,
	fileKey: string,
	onRead: (file: string) => void,
): SidebarTitle | undefined {
	for (const extension of [".md", ".mdx"]) {
		const file = path.join(docsRoot, fileKey + extension);
		let source: string;
		try {
			source = readFileSync(file, "utf-8");
		} catch {
			continue;
		}
		onRead(file);
		return replacementSidebarTitle(source, fileKey, isMdx(file));
	}
	return undefined;
}

type Replacement = (fileKey: string) => SidebarTitle | undefined;

function cleanEntries(node: unknown, replacement: Replacement): void {
	if (typeof node !== "object" || node === null) return;
	const entry = node as Record<string, unknown>;
	const found = typeof entry._fileKey === "string" ? replacement(entry._fileKey) : undefined;
	for (const [field, value] of Object.entries(entry)) {
		if (typeof value !== "string") cleanEntries(value, replacement);
		// Only Rspress's own pick is replaced: a `_meta.json` label stays.
		else if (field === "text" && value === found?.picked) entry[field] = found.shown;
		else if (field !== "link" && field !== "_fileKey") entry[field] = withoutComments(value);
	}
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
