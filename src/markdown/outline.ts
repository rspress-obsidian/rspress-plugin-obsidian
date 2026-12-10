import path from "node:path";
import { getContentLineFlags } from "../shared/content-flags.js";
import { blankCommentRanges, findCommentRanges, hasComments, isMdx } from "./comments.js";
import { type PageHeading, scanPageHeadings } from "./heading-text.js";

/** Headings whose rendered text differs from what Rspress's outline shows. */
const OBSIDIAN_HEADING_SYNTAX = /\[\[|%%|==|\$/;
const ATX_TITLE = /^ {0,3}#(?:[ \t]|$)/;

interface HeadedPage {
	toc: Array<{ id: string; text: string; depth: number }>;
	title?: string;
	frontmatter?: Record<string, unknown>;
	_flattenContent?: string;
	_filepath?: string;
	_relativePath?: string;
}

/** A page's headings as rendered, beside the lines they were written on. */
interface ReadHeadings {
	headings: PageHeading[];
	rawLines: string[];
	/** Shows other text than Rspress read: syntax, or a comment cut out. */
	differs: (heading: PageHeading) => boolean;
}

function readHeadings(raw: string, mdx: boolean): ReadHeadings {
	const visible = hasComments(raw)
		? blankCommentRanges(raw, findCommentRanges(raw, false, mdx))
		: raw;
	const lines = visible.split(/\r?\n/);
	const rawLines = raw.split(/\r?\n/);
	return {
		headings: scanPageHeadings(lines, getContentLineFlags(lines)),
		rawLines,
		differs: (heading) =>
			OBSIDIAN_HEADING_SYNTAX.test(heading.source) ||
			rawLines[heading.line] !== lines[heading.line],
	};
}

/**
 * Entries are paired by position with the top-level `h2`–`h4` headings Rspress
 * lists; when the two disagree on how many there are, the outline is left alone
 * rather than mislabelled.
 */
function rewriteEntries(toc: HeadedPage["toc"], { headings, differs }: ReadHeadings): void {
	const outline = headings.filter((h) => h.topLevel && h.depth >= 2 && h.depth <= 4);
	if (outline.length !== toc.length) return;
	toc.forEach((entry, position) => {
		const heading = outline[position];
		if (!heading) return;
		entry.id = heading.id;
		if (differs(heading)) entry.text = heading.text;
	});
}

/** What to call a page whose every title is hidden: its file, or its folder. */
export function fallbackTitle(relativePath: string): string {
	const parts = relativePath.replace(/\.mdx?$/, "").split(/[\\/]/);
	const name = parts.pop() ?? "";
	return name === "index" ? parts.pop() || "Home" : name;
}

/** Rspress titled the page from the first `#` heading, hidden or not. */
function rewriteTitle(page: HeadedPage, { headings, rawLines, differs }: ReadHeadings): void {
	if (page.frontmatter?.title) return;
	// Found on the raw line: `# %% x %%` has no text left to be a heading with.
	const isContent = getContentLineFlags(rawLines);
	const written = rawLines.findIndex((line, i) => isContent[i] && ATX_TITLE.test(line));
	const shown = headings.find((h) => h.topLevel && h.depth === 1);
	const isHidden = written !== -1 && written !== shown?.line;
	if (!isHidden && !(shown && differs(shown))) return;
	// Never empty: `llms.txt` re-reads the raw heading for a page with no title.
	page.title =
		shown?.text || fallbackTitle(page._relativePath ?? path.basename(page._filepath ?? ""));
}

/**
 * Rewrite a page's outline and H1-derived title to match the rendered page.
 *
 * Rspress builds both from its own parse of the source before any plugin runs,
 * so `## Using [[api|the API]]` was listed as raw syntax with an id no element
 * carries. The ids are recomputed with the same per-page allocation the
 * rendered headings use; text is replaced only where Obsidian syntax made it
 * differ, so ordinary inline markdown is left as Rspress renders it.
 */
export function rewriteHeadings(page: HeadedPage): void {
	if (!page._flattenContent) return;
	const read = readHeadings(page._flattenContent, isMdx(page._filepath));
	rewriteEntries(page.toc, read);
	rewriteTitle(page, read);
}
