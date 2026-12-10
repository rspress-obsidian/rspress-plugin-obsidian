/**
 * Page metadata the way Dataview indexes it (`data-import/markdown-file.ts` and
 * `data-import/inline-field.ts` of blacksmithgu/obsidian-dataview): frontmatter
 * properties, `key:: value` inline fields, and list items / tasks with their
 * nesting, fields and emoji shorthands.
 */
import { getContentLineFlags } from "../shared/content-flags.js";
import { escapeRegExp } from "../shared/escape.js";
import { INLINE_TAG_PATTERN, tagNameFromMatch } from "../shared/paths.js";
import { yamlDateAsLocal } from "../shared/yaml-date.js";
import { DataviewLink, parseDateLiteral, parseDuration } from "./dataview-values.js";
import { PRIORITIES, TASK_FIELDS, type TaskField } from "./task-fields.js";
import type { DataviewListItem, DataviewTask } from "./types.js";

/** One `[key:: value]`, `(key:: value)`, emoji shorthand or full-line `key:: value`. */
export interface InlineField {
	key: string;
	value: string;
	/** Offset of the opening bracket (or emoji, or line start). */
	start: number;
	/** Offset just past the closing bracket. */
	end: number;
	wrapping: "[" | "(" | "emoji" | "line";
}

const WRAPPER_CLOSE: Record<string, string> = { "[": "]", "(": ")" };

/** Bracket-depth matching, so `[up:: [[Home]]]` closes on its own `]`. */
function findClosing(
	line: string,
	start: number,
	open: string,
	close: string,
): { value: string; end: number } | undefined {
	let nesting = 0;
	let escaped = false;
	for (let index = start; index < line.length; index += 1) {
		const char = line[index];
		if (char === "\\") {
			escaped = !escaped;
			continue;
		}
		if (escaped) {
			escaped = false;
			continue;
		}
		if (char === open) nesting += 1;
		else if (char === close) nesting -= 1;
		if (nesting < 0) return { value: line.slice(start, index).trim(), end: index + 1 };
	}
	return undefined;
}

function findWrappedField(line: string, start: number): InlineField | undefined {
	const open = line[start] ?? "";
	const close = WRAPPER_CLOSE[open];
	if (!close) return undefined;
	const separator = line.indexOf("::", start + 1);
	if (separator < 0) return undefined;
	const key = line.slice(start + 1, separator).trim();
	// A key never spans a bracket: `See [a link](x) and k:: v` is not a field.
	if (/[[\]()]/.test(key)) return undefined;
	const closing = findClosing(line, separator + 2, open, close);
	if (!closing) return undefined;
	return {
		key,
		value: closing.value,
		start,
		end: closing.end,
		wrapping: open === "[" ? "[" : "(",
	};
}

/** Tasks-plugin fields Dataview exposes as `key:: value` when written with an emoji. */
const EMOJI_DATE_KEYS: ReadonlyArray<readonly [field: TaskField, key: string]> = [
	["created", "created"],
	["start", "start"],
	["scheduled", "scheduled"],
	["due", "due"],
	["done", "completion"],
	["cancelled", "cancelled"],
];

/** Tasks-plugin and Dataview emoji shorthands for task dates. */
const EMOJI_DATE_FIELDS: Array<{ pattern: RegExp; key: string }> = EMOJI_DATE_KEYS.flatMap(
	([field, key]) =>
		(TASK_FIELDS[field].emojis ?? []).map((emoji) => ({
			pattern: new RegExp(`${escapeRegExp(emoji)}\\uFE0F?\\s*(\\d{4}-\\d{2}-\\d{2})`, "u"),
			key,
		})),
);

/** Tasks-plugin priority signifiers, which Dataview itself leaves as text. */
const PRIORITY_EMOJI: Array<[string, string]> = PRIORITIES.flatMap((spec) =>
	spec.emoji ? [[spec.emoji, spec.inline ?? spec.query] as [string, string]] : [],
);

/** Every Tasks-plugin signifier, so a 🔁 rule stops at the next one. */
const TASK_SIGNIFIER = new RegExp(
	`(?:${[
		...Object.values(TASK_FIELDS).flatMap((spec) => spec.emojis ?? []),
		...PRIORITIES.map((spec) => spec.emoji).filter(Boolean),
		"\u{1F3C1}",
	]
		.map(escapeRegExp)
		.join("|")}|\\[|\\()`,
	"u",
);

function extractTaskShorthands(line: string, isTask: boolean): InlineField[] {
	const fields: InlineField[] = [];
	for (const { pattern, key } of EMOJI_DATE_FIELDS) {
		const match = pattern.exec(line);
		if (!match) continue;
		fields.push({
			key,
			value: match[1] ?? "",
			start: match.index,
			end: match.index + match[0].length,
			wrapping: "emoji",
		});
	}
	if (!isTask) return fields;
	for (const [emoji, priority] of PRIORITY_EMOJI) {
		const at = line.indexOf(emoji);
		if (at < 0) continue;
		fields.push({
			key: "priority",
			value: priority,
			start: at,
			end: at + emoji.length,
			wrapping: "emoji",
		});
		break;
	}
	const recurrence = line.indexOf("\u{1F501}");
	if (recurrence >= 0) {
		const from = recurrence + "\u{1F501}".length;
		const rest = line.slice(from);
		const stop = rest.search(TASK_SIGNIFIER);
		const rule = (stop < 0 ? rest : rest.slice(0, stop)).trim();
		if (rule) {
			fields.push({
				key: "recurrence",
				value: `"${rule.replace(/["\\]/g, "\\$&")}"`,
				start: recurrence,
				end: from + (stop < 0 ? rest.length : stop),
				wrapping: "emoji",
			});
		}
	}
	return fields;
}

/**
 * `[key:: value]` and `(key:: value)` fields in a line, plus the task emoji
 * shorthands when `includeTaskFields`, in source order and never overlapping.
 */
export function extractInlineFields(
	line: string,
	includeTaskFields = false,
	isTask = false,
): InlineField[] {
	let fields: InlineField[] = [];
	for (const wrapper of ["[", "("]) {
		let found = line.indexOf(wrapper);
		while (found >= 0) {
			const field = findWrappedField(line, found);
			if (!field) {
				found = line.indexOf(wrapper, found + 1);
				continue;
			}
			fields.push(field);
			found = line.indexOf(wrapper, field.end);
		}
	}
	if (includeTaskFields) fields = fields.concat(extractTaskShorthands(line, isTask));
	fields.sort((left, right) => left.start - right.start);
	const kept: InlineField[] = [];
	for (const field of fields) {
		const last = kept[kept.length - 1];
		if (!last || last.end <= field.start) kept.push(field);
	}
	return kept;
}

/**
 * A key that may stand alone on a line: leading markup (`- `, `**`, `> `) is
 * skipped, then letters, digits, spaces, `_`, `/`, `-` and emoji, then trailing
 * `_*~\``. Anything else — `[`, `:` — means the line is prose, not a field.
 */
const FULL_LINE_KEY =
	/^[^0-9\p{L}\p{N}_]*((?:[\p{L}\p{N}_\s/-]|\p{Extended_Pictographic}|\u200d|\ufe0f)+?)[_*~`]*$/u;

/** `key:: value` filling a whole line (or list item). */
function extractFullLineField(text: string): InlineField | undefined {
	const separator = text.indexOf("::");
	if (separator < 0) return undefined;
	const match = FULL_LINE_KEY.exec(text.slice(0, separator).trim());
	const key = match?.[1]?.trim();
	if (!key) return undefined;
	return {
		key,
		value: text.slice(separator + 2).trim(),
		start: 0,
		end: text.length,
		wrapping: "line",
	};
}

const TAG_ATOM = /^#[^\u2000-\u206F\u2E00-\u2E7F'!"#$%&()*+,.:;<=>?@^`{|}~[\]\\\s]+$/u;

function parseInlineAtom(text: string): { ok: true; value: unknown } | { ok: false } {
	const value = text.trim();
	if (!value) return { ok: false };
	const date = parseDateLiteral(value);
	if (date) return { ok: true, value: date };
	const duration = parseDuration(value);
	if (duration) return { ok: true, value: duration.normalize() };
	const quoted = /^"((?:\\.|[^"\\])*)"$/.exec(value);
	if (quoted) return { ok: true, value: unescapeString(quoted[1] ?? "") };
	if (TAG_ATOM.test(value)) return { ok: true, value };
	const link = /^(!?)\[\[([^[\]]*?)\]\]$/.exec(value);
	if (link) return { ok: true, value: DataviewLink.parseInner(link[2] ?? "", link[1] === "!") };
	if (/^(?:true|false|True|False)$/.test(value))
		return { ok: true, value: value.toLowerCase() === "true" };
	if (/^-?\d+(?:\.\d+)?$/.test(value)) return { ok: true, value: Number.parseFloat(value) };
	if (value === "null") return { ok: true, value: null };
	return { ok: false };
}

/** Dataview's string escapes: `\"` and `\\` unescape, any other `\x` stays as written. */
export function unescapeString(value: string): string {
	return value.replace(/\\(.)/gu, (match, char: string) =>
		char === '"' || char === "\\" || char === "'" ? char : match,
	);
}

/** Split on commas outside quotes and `[[…]]`. */
function splitInlineList(value: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let quoted = false;
	let start = 0;
	for (let index = 0; index < value.length; index += 1) {
		const char = value[index];
		if (quoted) {
			if (char === "\\") index += 1;
			else if (char === '"') quoted = false;
			continue;
		}
		if (char === '"') quoted = true;
		else if (char === "[") depth += 1;
		else if (char === "]") depth -= 1;
		else if (char === "," && depth === 0) {
			parts.push(value.slice(start, index));
			start = index + 1;
		}
	}
	parts.push(value.slice(start));
	return parts;
}

/**
 * An inline field value as Dataview reads it: a date, duration, quoted string,
 * tag, link, boolean, number or `null` — or a comma-separated list of those —
 * and otherwise the text itself. An empty value is `null`.
 */
function parseInlineValue(value: string): unknown {
	if (value.trim() === "") return null;
	const parts = splitInlineList(value);
	if (parts.length > 1) {
		const atoms: unknown[] = [];
		for (const part of parts) {
			const atom = parseInlineAtom(part);
			if (!atom.ok) return value;
			atoms.push(atom.value);
		}
		return atoms;
	}
	const atom = parseInlineAtom(value);
	return atom.ok ? atom.value : value;
}

/**
 * A frontmatter string becomes a date, duration or link when it is exactly
 * one (`due: 2026-01-05`, `up: "[[Home]]"`), the way Dataview reads
 * properties. YAML timestamps arrive as JS dates at UTC; their wall-clock
 * fields are kept as local time, matching how Obsidian reads a property.
 */
function frontmatterLeaf(value: unknown): unknown {
	if (value instanceof Date) {
		return yamlDateAsLocal(value) ?? value;
	}
	if (typeof value !== "string") return value;
	const date = parseDateLiteral(value);
	if (date) return date;
	const duration = parseDuration(value);
	if (duration) return duration;
	const link = /^(!?)\[\[([^[\]]*?)\]\]$/.exec(value.trim());
	if (link) return DataviewLink.parseInner(link[2] ?? "", link[1] === "!");
	return value;
}

/**
 * Copy a frontmatter value into plain arrays and objects.
 *
 * js-yaml resolves a YAML alias to one shared object, so an alias bomb
 * (`bomb: &l0 [x, …]` plus nine references to the level below, per level) is a
 * handful of distinct arrays — but copying every element eagerly walks every
 * *path* through it, which is `9^depth` nodes: twelve levels of ~400 bytes of
 * frontmatter never finishes. Copies are therefore memoized by object identity,
 * so a repeated object is copied once and every reference reuses that copy and
 * the walk is linear in the number of distinct values — legitimate frontmatter
 * (nested maps, lists of maps) copies exactly as before.
 *
 * The ceiling is that distinct-value count rather than a depth or node cap,
 * which keeps shared frontmatter behaviorally identical. A value that is still
 * being copied — a genuinely cyclic `&a [*a]`, which js-yaml parses —
 * collapses to `null`: an unfinishable value degrades instead of recursing
 * until the stack blows.
 */
function normalizeFrontmatterValue(
	value: unknown,
	copies: WeakMap<object, unknown>,
	active: WeakSet<object>,
): unknown {
	if (value === undefined) return null;
	if (!value || typeof value !== "object" || value instanceof Date) return frontmatterLeaf(value);
	if (copies.has(value)) return copies.get(value);
	if (active.has(value)) return null;
	active.add(value);
	const copy = Array.isArray(value)
		? value.map((item) => normalizeFrontmatterValue(item, copies, active))
		: Object.fromEntries(
				Object.entries(value).map(([key, item]) => [
					key,
					normalizeFrontmatterValue(item, copies, active),
				]),
			);
	active.delete(value);
	copies.set(value, copy);
	return copy;
}

/**
 * Dataview's `canonicalizeVarName`: lowercase letters, digits, `_` and `-`
 * kept, whitespace becomes `-`, emoji kept, everything else dropped — so
 * `Due Date` is also readable as `due-date` and `**Status**` as `status`.
 */
function canonicalizeKey(key: string): string {
	let result = "";
	for (const match of key.matchAll(
		/(\p{Extended_Pictographic}(?:\u200d\p{Extended_Pictographic}|\ufe0f)*)|([\p{L}\p{N}_-]+)|(\s)|./gsu,
	)) {
		if (match[1]) result += match[1];
		else if (match[2]) result += match[2].toLocaleLowerCase();
		else if (match[3]) result += "-";
	}
	return result;
}

type FieldGroups = Map<string, unknown[]>;

function addField(groups: FieldGroups, key: string, value: unknown): void {
	const existing = groups.get(key);
	if (existing) existing.push(value);
	else groups.set(key, [value]);
}

function mergeFieldGroups(target: FieldGroups, source: FieldGroups): void {
	for (const [key, values] of source) {
		const existing = target.get(key);
		if (existing) existing.push(...values);
		else target.set(key, [...values]);
	}
}

/**
 * Flatten collected values: one value stays a scalar, a repeated key becomes a
 * list, and every key is also reachable by its canonical form unless another
 * field already owns that name.
 */
function finalizeFields(groups: FieldGroups): Record<string, unknown> {
	const canonical: FieldGroups = new Map();
	for (const [key, values] of groups) {
		const name = canonicalizeKey(key);
		if (!name || groups.has(name)) continue;
		const existing = canonical.get(name);
		if (existing) existing.push(...values);
		else canonical.set(name, [...values]);
	}
	const fields: Record<string, unknown> = {};
	for (const source of [groups, canonical]) {
		for (const [key, values] of source) {
			fields[key] = values.length === 1 ? values[0] : values;
		}
	}
	return fields;
}

const LIST_MARKER = "([-*+]|\\d{1,9}[.)])";
/**
 * One list item line: indent, marker (`-`, `*`, `+`, `1.`, `1)`) and text.
 * Exported because Tasks and Kanban read the same lines the inline-field
 * scanner walks; a second regex is how `-\t[ ] x` became a task in one
 * plugin and not the other.
 */
export const LIST_ITEM = new RegExp(`^([ \\t]*)${LIST_MARKER}(?:([ \\t]+)(.*))?$`, "u");
/** A task marker (`[x]` …) at the start of a list item's text, with what follows. */
export const TASK_BOX = /^\[(.)\](?:[ \t]+([\s\S]*))?$/u;
/**
 * The same marker at the head of a multi-line item source, ending where the
 * text begins — Kanban reads a card's source by prefix and needs the lengths.
 */
export const LIST_ITEM_PREFIX = new RegExp(
	`^([ \\t]*)${LIST_MARKER}(?:[ \\t]+|(?=\\r?\\n)|$)`,
	"u",
);
export const TASK_BOX_PREFIX = /^\[(.)\](?:[ \t]+|(?=\r?\n)|$)/u;
const THEMATIC_BREAK = /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const HEADING = /^[ \t]{0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
/** Lines that interrupt a paragraph, so they cannot lazily continue a list item. */
const BLOCK_START = /^[ \t]*(?:#{1,6}(?:[ \t]|$)|```|~~~|<[a-zA-Z/!]|\|)/;
const WIKILINK = /(!?)\[\[([^[\]]+?)\]\]/g;

function columnWidth(whitespace: string): number {
	let width = 0;
	for (const char of whitespace) width += char === "\t" ? 4 - (width % 4) : 1;
	return width;
}

interface OpenItem {
	item: DataviewListItem;
	contentIndent: number;
	textLines: string[];
}

/** Registry of each page's raw frontmatter, read back for `file.frontmatter`. */
const frontmatterByFields = new WeakMap<Record<string, unknown>, Record<string, unknown>>();

/** The frontmatter `extractDataviewMetadata` saw for a page's `fields` object. */
export function frontmatterOf(fields: Record<string, unknown>): Record<string, unknown> {
	return frontmatterByFields.get(fields) ?? {};
}

/** The `[[wikilinks]]` in a piece of text, as Dataview links. */
export function linksInText(text: string): DataviewLink[] {
	return [...text.matchAll(WIKILINK)].map((match) =>
		DataviewLink.parseInner(match[2] ?? "", match[1] === "!"),
	);
}

/** The `#tags` in a piece of text, with their `#`. */
function tagsInText(text: string): string[] {
	const tags: string[] = [];
	for (const match of text.matchAll(INLINE_TAG_PATTERN)) {
		const tag = tagNameFromMatch(match[1] ?? "");
		if (tag) tags.push(`#${tag}`);
	}
	return tags;
}

function copyFrontmatter(
	frontmatter: Record<string, unknown>,
	pageFields: FieldGroups,
): Record<string, unknown> {
	const copies = new WeakMap<object, unknown>();
	const active = new WeakSet<object>();
	const copy: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(frontmatter)) {
		const normalized = normalizeFrontmatterValue(value, copies, active);
		copy[key] = normalized;
		addField(pageFields, key, normalized);
	}
	return copy;
}

/** The inline fields of a line outside any list, or else its full-line field. */
function addLineFields(fields: FieldGroups, line: string): void {
	if (line.length > 32_768 || !line.includes("::")) return;
	const trimmed = line.trim();
	const inline = extractInlineFields(trimmed);
	if (inline.length > 0) {
		for (const field of inline) addField(fields, field.key, parseInlineValue(field.value));
		return;
	}
	const full = extractFullLineField(trimmed);
	if (full) addField(fields, full.key, parseInlineValue(full.value));
}

/** A line without its block quote markers, and how deeply it was quoted. */
function unquoteLine(raw: string): { line: string; depth: number } {
	const quote = /^((?:[ \t]*>)*)/.exec(raw)?.[1] ?? "";
	const depth = (quote.match(/>/g) ?? []).length;
	const line = raw.slice(quote.length);
	return { depth, line: depth > 0 && line.startsWith(" ") ? line.slice(1) : line };
}

/**
 * Walks a note's lines, collecting its list items and the fields written
 * outside them.
 */
class ListScanner {
	/** Every list item, in the order it opened. */
	readonly items: OpenItem[] = [];
	private readonly open: OpenItem[] = [];
	private quoteDepth = 0;
	private previousBlank = true;
	private section: string | undefined;

	constructor(
		private readonly filePath: string,
		private readonly pageFields: FieldGroups,
	) {}

	/** A frontmatter or fenced line: it ends any open list. */
	interrupt(): void {
		this.open.length = 0;
		this.previousBlank = true;
	}

	read(raw: string, index: number): void {
		const { line, depth } = unquoteLine(raw);
		if (depth !== this.quoteDepth) {
			this.open.length = 0;
			this.quoteDepth = depth;
		}
		if (line.trim() === "") {
			this.previousBlank = true;
			return;
		}
		if (this.readHeading(line)) return;
		if (THEMATIC_BREAK.test(line)) {
			this.interrupt();
			return;
		}
		if (!this.readItem(line, index) && !this.readContinuation(line, index)) {
			this.open.length = 0;
			addLineFields(this.pageFields, line);
		}
		this.previousBlank = false;
	}

	private readHeading(line: string): boolean {
		const heading = HEADING.exec(line);
		if (!heading) return false;
		this.open.length = 0;
		this.section = (heading[2] ?? "").trim();
		addLineFields(this.pageFields, line);
		this.previousBlank = false;
		return true;
	}

	private readItem(line: string, index: number): boolean {
		const match = LIST_ITEM.exec(line);
		if (!match) return false;
		const indent = columnWidth(match[1] ?? "");
		const symbol = match[2] ?? "-";
		const spacing = columnWidth(match[3] ?? " ");
		const contentIndent = indent + symbol.length + (spacing > 4 ? 1 : spacing);
		while ((this.open.at(-1)?.contentIndent ?? 0) > indent) this.open.pop();
		const entry = this.createItem(symbol, match[4] ?? "", index, contentIndent);
		this.open.push(entry);
		this.items.push(entry);
		return true;
	}

	private createItem(
		symbol: string,
		source: string,
		index: number,
		contentIndent: number,
	): OpenItem {
		const parent = this.open.at(-1);
		const box = TASK_BOX.exec(source);
		const status = box?.[1];
		const text = box ? (box[2] ?? "") : source;
		const item: DataviewListItem = {
			text: "",
			line: index,
			lineCount: 1,
			path: this.filePath,
			fields: {},
			symbol,
			children: [],
			tags: [],
			...(parent ? { parent: parent.item.line } : {}),
			...(this.section !== undefined ? { section: this.section } : {}),
			...(status !== undefined ? { status } : {}),
		};
		parent?.item.children.push(index);
		return { item, contentIndent, textLines: [text.trim()] };
	}

	/**
	 * Right after item text a line continues it lazily, as in CommonMark; after
	 * a blank line it is a paragraph of the deepest item it is indented under,
	 * and closes the items nested deeper than that.
	 */
	private readContinuation(line: string, index: number): boolean {
		if (this.open.length === 0 || BLOCK_START.test(line)) return false;
		const indent = columnWidth(/^[ \t]*/.exec(line)?.[0] ?? "");
		const owner = this.previousBlank
			? this.open.findLastIndex((entry) => entry.contentIndent <= indent)
			: this.open.length - 1;
		const entry = this.open[owner];
		if (!entry) return false;
		this.open.length = owner + 1;
		entry.textLines.push(line.trim());
		entry.item.lineCount = index - entry.item.line + 1;
		return true;
	}
}

/** Fill in an item's text, fields and tags once all its lines are known. */
function finalizeItem({ item, textLines }: OpenItem, pageFields: FieldGroups): void {
	item.text = textLines.join("\n");
	const flat = textLines.join(" ");
	const itemFields: FieldGroups = new Map();
	const isTask = item.status !== undefined;
	for (const field of extractInlineFields(flat, true, isTask)) {
		addField(itemFields, field.key, parseInlineValue(field.value));
	}
	if (!isTask && itemFields.size === 0) {
		const full = extractFullLineField(flat);
		if (full) addField(itemFields, full.key, parseInlineValue(full.value));
	}
	item.fields = finalizeFields(itemFields);
	item.tags = tagsInText(flat);
	if (!isTask) mergeFieldGroups(pageFields, itemFields);
}

function asTask(item: DataviewListItem): DataviewTask {
	const status = item.status ?? " ";
	const completed = status === "x" || status === "X";
	return Object.assign(item, { status, completed, fullyCompleted: completed });
}

/** A task is fully completed only when every task nested under it is. */
function markIncompleteAncestors(tasks: DataviewTask[], lists: DataviewListItem[]): void {
	const byLine = new Map(lists.map((item) => [item.line, item]));
	const taskByLine = new Map(tasks.map((task) => [task.line, task]));
	for (const task of tasks) {
		if (task.completed) continue;
		let parentLine = task.parent;
		while (parentLine !== undefined) {
			const ancestor = taskByLine.get(parentLine);
			if (ancestor) ancestor.fullyCompleted = false;
			parentLine = byLine.get(parentLine)?.parent;
		}
	}
}

/**
 * Index a note's Dataview metadata: frontmatter properties and inline fields
 * (as `fields`, raw keys plus canonical ones), and its list items and tasks.
 * Fields written on plain list items are page fields too; fields on a task
 * belong to that task, as in Dataview.
 */
export function extractDataviewMetadata(
	markdown: string,
	frontmatter: Record<string, unknown>,
	filePath: string,
): {
	fields: Record<string, unknown>;
	tasks: DataviewTask[];
	lists: DataviewListItem[];
} {
	const pageFields: FieldGroups = new Map();
	const frontmatterCopy = copyFrontmatter(frontmatter, pageFields);

	const lines = markdown.split(/\r?\n/);
	// The shared boundary rule, not a third copy of it: a note opening on a
	// thematic break with no closing `---` is content, not endless frontmatter.
	const isContent = getContentLineFlags(lines);
	const scanner = new ListScanner(filePath, pageFields);
	for (const [index, line] of lines.entries()) {
		if (isContent[index]) scanner.read(line, index);
		else scanner.interrupt();
	}

	for (const entry of scanner.items) finalizeItem(entry, pageFields);
	const lists = scanner.items.map((entry) => entry.item);
	const tasks = lists.filter((item) => item.status !== undefined).map(asTask);
	markIncompleteAncestors(tasks, lists);

	const fields = finalizeFields(pageFields);
	frontmatterByFields.set(fields, frontmatterCopy);
	return { fields, tasks, lists };
}
