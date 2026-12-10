import path from "node:path";
import { getContentLineFlags } from "../shared/content-flags.js";
import { blankCommentRanges, findCommentRanges, hasComments } from "./comments.js";
import { type PageHeading, scanPageHeadings } from "./heading-text.js";

/** Headings whose rendered text differs from what Rspress's outline shows. */
const OBSIDIAN_HEADING_SYNTAX = /\[\[|%%|==|\$/;

/**
 * Rewrite a page's outline (and H1-derived title) to match the rendered page.
 *
 * Rspress builds the outline from its own parse of the source before any
 * plugin runs, so `## Using [[api|the API]]` was listed as raw syntax with an
 * id no element carries. The ids are recomputed with the same per-page
 * allocation the rendered headings use; the text is replaced only where
 * Obsidian syntax made it differ, so ordinary inline markdown in the outline
 * is left as Rspress renders it. Entries are paired by position with the
 * top-level `h2`–`h4` headings Rspress lists; when the two disagree on how many
 * there are, the outline is left alone rather than mislabelled.
 */
export function rewriteOutline(page: {
	toc: Array<{ id: string; text: string; depth: number }>;
	title?: string;
	frontmatter?: Record<string, unknown>;
	_flattenContent?: string;
	_filepath?: string;
}): void {
	const raw = page._flattenContent ?? "";
	if (!raw) return;
	const mdx = page._filepath?.endsWith(".mdx");
	const source = hasComments(raw)
		? blankCommentRanges(raw, findCommentRanges(raw, false, mdx))
		: raw;
	const lines = source.split(/\r?\n/);
	const rawLines = raw.split(/\r?\n/);
	const headings = scanPageHeadings(lines, getContentLineFlags(lines));
	// A heading shows other text than Rspress read: syntax, or a comment cut out.
	const differs = (heading: PageHeading): boolean =>
		OBSIDIAN_HEADING_SYNTAX.test(heading.source) || rawLines[heading.line] !== lines[heading.line];
	const outline = headings.filter((h) => h.topLevel && h.depth >= 2 && h.depth <= 4);
	if (outline.length === page.toc.length) {
		page.toc.forEach((entry, position) => {
			const heading = outline[position];
			if (!heading) return;
			entry.id = heading.id;
			if (differs(heading)) entry.text = heading.text;
		});
	}
	// Rspress titled the page from the first `#` heading, hidden or not.
	if (page.frontmatter?.title) return;
	const isTitle = (h: PageHeading): boolean => h.topLevel && h.depth === 1;
	// Found on the raw line: `# %% x %%` has no text left to be a heading with.
	const isContent = getContentLineFlags(rawLines);
	const written = rawLines.findIndex((line, i) => isContent[i] && /^ {0,3}#(?:[ \t]|$)/.test(line));
	const shown = headings.find(isTitle);
	const hidden = written !== -1 && written !== shown?.line;
	if (!hidden && !(shown && differs(shown))) return;
	// Never empty: `llms.txt` re-reads the raw heading for a page with no title.
	page.title = shown?.text || path.basename(page._filepath ?? "").replace(/\.mdx?$/, "");
}
