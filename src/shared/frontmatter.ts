import matter from "gray-matter";
import { frontmatterLength } from "./content-flags.js";

/**
 * Frontmatter parsing shared by the content index and the graph builder.
 *
 * gray-matter picks its parser from the language marker on the opening
 * delimiter, and its stock engine map routes `---js` to a parser that `eval`s
 * the block — so any vault note is a build-time code-execution primitive. The
 * only engines this plugin will run are YAML (the default) and JSON.
 */

/**
 * Language markers gray-matter may look an engine up for.
 *
 * `js`/`javascript` are listed so they reach the engine allow-list below,
 * which refuses them by throwing — keeping one refusal path (and one message)
 * for JavaScript frontmatter. Everything else not listed here is refused
 * before gray-matter is called at all.
 */
const KNOWN_LANGUAGE_MARKERS: Record<string, true> = {
	"": true,
	yaml: true,
	yml: true,
	json: true,
	js: true,
	javascript: true,
};

const JAVASCRIPT_FRONTMATTER_REFUSED =
	'JavaScript frontmatter ("---js") is not executed; use YAML or JSON frontmatter.';

/** Thrown when frontmatter is refused or cannot be parsed. */
class FrontmatterError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "FrontmatterError";
	}
}

/**
 * The `engines` allow-list to hand gray-matter.
 *
 * The stock JavaScript engine is replaced with a stub that throws, so a
 * `---js` block becomes a named {@link FrontmatterError} rather than executed
 * code. YAML and JSON keep their stock engines.
 */
const SAFE_FRONTMATTER_ENGINES: Record<string, { parse: (input: string) => object }> = {
	javascript: {
		parse(): object {
			throw new FrontmatterError(JAVASCRIPT_FRONTMATTER_REFUSED);
		},
	},
};

export interface ParsedFrontmatter {
	data: Record<string, unknown>;
	/** The language marker on the opening delimiter, lowercased (`""` for plain `---`). */
	language: string;
}

/**
 * The language marker after the opening delimiter, if the document has
 * frontmatter at all. Mirrors gray-matter's own test: `---` opens frontmatter,
 * `----` (a thematic break) does not.
 */
function detectLanguageMarker(markdown: string): string {
	if (!markdown.startsWith("---") || markdown.charAt(3) === "-") return "";
	const newline = markdown.indexOf("\n", 3);
	const line = newline === -1 ? markdown.slice(3) : markdown.slice(3, newline);
	return line.trim().toLowerCase();
}

/**
 * Parse a document's frontmatter without ever running an engine that can
 * execute code. Throws {@link FrontmatterError} for a refused language marker
 * or malformed YAML/JSON, so callers can name the file in their diagnostic.
 */
export function parseFrontmatter(markdown: string): ParsedFrontmatter {
	const language = detectLanguageMarker(markdown);
	if (!KNOWN_LANGUAGE_MARKERS[language]) {
		throw new FrontmatterError(
			`Unsupported frontmatter language "${language}"; only YAML and JSON frontmatter is read.`,
		);
	}

	const { data } = matter(markdown, { engines: SAFE_FRONTMATTER_ENGINES });
	// YAML happily parses a bare scalar, which is not a frontmatter object.
	const record = typeof data === "object" && data !== null && !Array.isArray(data) ? data : {};
	stripValueComments(record);
	return {
		data: record,
		language,
	};
}

/**
 * Obsidian's `publish` property: a page is published unless the property says
 * otherwise. `false`, `"false"`, `"no"` and `0` all mean "keep this in the
 * vault"; anything else — including a missing property — publishes it.
 */
export function isPublishedProperty(value: unknown): boolean {
	if (typeof value === "boolean") return value;
	if (typeof value === "string") {
		const lowered = value.trim().toLowerCase();
		return !(lowered === "false" || lowered === "no" || lowered === "0");
	}
	if (typeof value === "number") return value !== 0;
	return true;
}

/**
 * Drop a leading frontmatter block (see {@link frontmatterLength}) and return
 * the body byte-for-byte; a document without one is returned unchanged.
 * Deliberately byte-exact — the callers (transclusion, canvas note reading, the
 * graph's masked link scan) want the body back untouched, not a parsed
 * document.
 */
export function stripFrontmatter(markdown: string): string {
	return markdown.slice(frontmatterLength(markdown));
}

/** A code span (kept), or a comment that is both opened and closed. */
const CODE_OR_CLOSED_COMMENT = /(`+)[\s\S]*?\1|[ \t]*(?:%%[\s\S]*?%%|<!--[\s\S]*?-->)/g;

/**
 * `text` without its closed comments. A lone `%%` stays: frontmatter holds
 * format strings and percentages, which an unclosed-comment rule would eat.
 */
export function cutClosedComments(text: string): string {
	return text.replace(CODE_OR_CLOSED_COMMENT, (match, ticks?: string) => (ticks ? match : ""));
}

/**
 * {@link cutClosedComments} on every string of a parsed frontmatter value, in
 * place and visiting each object once: YAML aliases share objects, so copying
 * them grows exponentially, and an anchor may even contain itself.
 */
export function stripValueComments(value: unknown, seen = new Set<object>()): void {
	if (value === null || typeof value !== "object" || seen.has(value)) return;
	seen.add(value);
	const record = value as Record<string, unknown>;
	for (const key of Object.keys(record)) {
		const item = record[key];
		if (typeof item !== "string") {
			stripValueComments(item, seen);
			continue;
		}
		const cleaned = cutClosedComments(item);
		if (cleaned !== item) record[key] = cleaned.trim();
	}
}
