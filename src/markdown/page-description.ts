/**
 * The page description (`<meta name="description">`, search index, page data).
 *
 * Rspress extracts it from the source before any remark plugin runs, so it
 * would publish `%%comments%%` and show raw Obsidian syntax. This rebuilds it
 * from the same part of the page — what follows the `# title`, up to the first
 * `##` — as a reader sees it.
 */
import type { Root, RootContent } from "mdast";
import { findCommentRanges, hasComments, isMdx, removeAllComments } from "./comments.js";
import { wikiLinkDisplayText } from "./labels.js";
import { findWikilinkMatches, parseWikiLink } from "./parse-wikilink.js";
import { parseObsidianMarkdown } from "./syntax.js";

/** The block types Rspress leaves out of a description. */
const SKIPPED_BLOCKS = new Set(["code", "html", "table", "thematicBreak", "image"]);
const OBSIDIAN_SYNTAX = /\[\[|\[!|==|\^/;
const CALLOUT_HEADER = /^\[![^\]\s]+\][+-]?[ \t]*/gm;
const BLOCK_ID = /(^|[ \t])\^[A-Za-z0-9_-]+$/gm;

interface TextNode {
	type: string;
	value?: unknown;
	children?: TextNode[];
}

function wikiLinkText(raw: string): string {
	const [match] = findWikilinkMatches(raw);
	if (!match || raw.startsWith("!")) return "";
	return wikiLinkDisplayText(parseWikiLink(match.inner, match.fullMatch));
}

function nodeText(node: TextNode): string {
	if (node.children) return node.children.map(nodeText).join("");
	if (typeof node.value !== "string" || node.type === "html") return "";
	if (node.type === "wikiLink") return wikiLinkText(node.value);
	if (node.type !== "text") return node.value;
	return node.value.replace(CALLOUT_HEADER, "").replace(BLOCK_ID, "$1");
}

/** The blocks between the first `#` heading and the next `##`. */
function leadBlocks(tree: Root): RootContent[] {
	const blocks: RootContent[] = [];
	let afterTitle = false;
	for (const node of tree.children) {
		if (node.type === "heading" && node.depth === 2) break;
		if (node.type === "heading" && node.depth === 1) afterTitle = true;
		else if (afterTitle && !SKIPPED_BLOCKS.has(node.type)) blocks.push(node);
	}
	return blocks;
}

/** Rspress's own rule: a `:::` block is left out, markers alone if unclosed. */
function stripContainerDirectives(text: string): string {
	const lines = text.split("\n");
	const kept: string[] = [];
	let openedAt = -1;
	lines.forEach((line, index) => {
		if (openedAt === -1 && /^\s*:::\s*\w+/.test(line)) openedAt = index;
		else if (openedAt === -1) kept.push(line);
		else if (/^\s*:::\s*$/.test(line)) openedAt = -1;
	});
	if (openedAt !== -1) kept.push(...lines.slice(openedAt + 1));
	return kept.join("\n");
}

function describe(source: string): string {
	const visible = removeAllComments(source, { fragment: true }).replace(/\r\n/g, "\n");
	const tree = parseObsidianMarkdown(visible, { enableMath: false });
	const text = leadBlocks(tree).map(nodeText).join("\n");
	return stripContainerDirectives(text).replace(/\s+/g, " ").trim();
}

interface DescribedPage {
	description?: string;
	frontmatter?: Record<string, unknown>;
	_filepath?: string;
	_flattenContent?: string;
}

/** Replace an extracted description that would publish comments or raw syntax. */
export function cleanPageDescription(page: DescribedPage): void {
	const source = page._flattenContent;
	if (!page.description || !source || page.frontmatter?.description) return;
	const commented = hasComments(source);
	if (!commented && !OBSIDIAN_SYNTAX.test(page.description)) return;
	// MDX is not read by this parser: drop a description that may hold a comment.
	if (isMdx(page._filepath)) {
		// A `%%` inside code is no comment, and must not cost the description.
		if (findCommentRanges(source, true, true).length > 0) page.description = undefined;
		return;
	}
	page.description = describe(source) || undefined;
}
