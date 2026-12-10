import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { build } from "@rspress/core";

// End-to-end check of the real Rspress build output. Opt-in: build the docs
// first (`bun run docs:build`), then run
// `RUN_DOCS_BUILD_TESTS=1 bun test test/markdown/integration.test.ts` — the
// step every leg of the `test` CI job runs right after its docs build. The gate
// is explicit because the build must also be from the current tree: a stale
// `doc_build/` can pass while today's sources emit different markup, so rebuild
// before enabling it.
const DOC_BUILD = path.resolve(import.meta.dir, "..", "..", "doc_build");

const enabled = process.env.RUN_DOCS_BUILD_TESTS === "1";
if (!enabled) {
	console.info(
		"[integration] skipped — run `bun run docs:build`, then RUN_DOCS_BUILD_TESTS=1 bun test test/markdown/integration.test.ts.",
	);
} else if (!fs.existsSync(path.join(DOC_BUILD, "index.html"))) {
	// Asked for and impossible: skipping here would let the CI step go green
	// having checked nothing.
	throw new Error(
		"[integration] RUN_DOCS_BUILD_TESTS=1 but doc_build/index.html is missing — run `bun run docs:build` first.",
	);
}

/** Read a built page, failing loudly when the route was not emitted. */
function page(relativePath: string): string {
	const filePath = path.join(DOC_BUILD, relativePath);
	expect(fs.existsSync(filePath)).toBe(true);
	return fs.readFileSync(filePath, "utf-8");
}

/** An emitted href resolves when either the route file or its `.html` exists. */
function routeExists(href: string): boolean {
	const clean = href.replace(/^\/|\/$/g, "").split("#")[0] ?? "";
	const candidates = [
		path.join(DOC_BUILD, `${clean}.html`),
		path.join(DOC_BUILD, clean, "index.html"),
	];
	return candidates.some((candidate) => fs.existsSync(candidate));
}

/** Every built HTML file, recursively. */
function htmlFiles(dir: string): string[] {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const entryPath = path.join(dir, entry.name);
		if (entry.isDirectory()) return htmlFiles(entryPath);
		return entry.name.endsWith(".html") ? [entryPath] : [];
	});
}

describe.skipIf(!enabled)("rspress build integration", () => {
	test("emits docs, vault, canvas and tag pages", () => {
		for (const relativePath of [
			"index.html",
			"markdown/guide/examples.html",
			"vault/Welcome.html",
			"canvas/demo.html",
			"tags/examples.html",
		]) {
			expect(fs.existsSync(path.join(DOC_BUILD, relativePath))).toBe(true);
		}
	});

	test("resolves wikilinks to published routes", () => {
		const html = page("markdown/guide/examples.html");
		for (const href of ["/markdown/guide/getting-started", "/markdown/guide/advanced"]) {
			expect(html).toContain(`href="${href}"`);
			expect(routeExists(href)).toBe(true);
		}
		expect(html).not.toContain("[[markdown/guide");
	});

	test("resolves Obsidian-style markdown links and leaves no .md destinations", () => {
		const html = page("markdown/guide/examples.html");
		expect(html).toContain('href="/markdown/guide/getting-started');
		expect(html).not.toContain("getting-started.md");
	});

	test("renders plugin-owned callouts and restores the types Rspress claims", () => {
		const html = page("markdown/guide/examples.html");
		for (const type of ["success", "question", "bug", "example", "quote", "abstract", "failure"]) {
			expect(html).toContain(`callout-${type}`);
		}
		for (const type of ["note", "tip", "warning", "danger", "info"]) {
			expect(html).toContain(`callout-${type}`);
		}
	});

	test("renders foldable callouts as details elements", () => {
		expect(page("markdown/guide/examples.html")).toContain("<details");
	});

	test("renders highlights, footnote references and tag links", () => {
		const html = page("markdown/guide/examples.html");
		expect(html).toContain("<mark>");
		expect(html).toContain("footnote-ref");
		expect(html).toContain('href="/tags/examples"');
	});

	test("strips Obsidian comments", () => {
		expect(page("markdown/guide/examples.html")).not.toContain(
			"This text will not appear in the rendered page",
		);
	});

	test("transcludes sections with a prefixed source and resolved body", () => {
		const html = page("markdown/guide/examples.html");
		expect(html).toContain('class="obsidian-transclusion"');
		expect(html).toContain('data-src="/markdown/guide/getting-started');
	});

	test("keeps vault hrefs inside transclusions on the vault prefix", () => {
		// Regression guard: transcluded content used to fall back to an index
		// built without the vault route prefix, emitting `/Welcome` instead of
		// `/vault/Welcome`.
		const html = page("vault/create a link.html");
		expect(html).toContain('class="obsidian-transclusion"');
		const transclusion = html.slice(html.indexOf('class="obsidian-transclusion"'));
		expect(transclusion).toContain('href="/vault/');
		expect(transclusion).not.toContain('href="/Welcome"');
	});

	test("renders math to KaTeX HTML", () => {
		const html = page("markdown/guide/examples.html");
		expect(html).toContain('class="obsidian-math"');
		expect(html).toContain('class="obsidian-math-display"');
		expect(html).toContain("katex");
		// Prices stay prose: inline math requires no space inside the delimiters.
		expect(html).toContain("$5 and $10");
	});

	test("emits mermaid placeholders for the client renderer", () => {
		const html = page("markdown/guide/examples.html");
		expect(html).toContain('class="obsidian-mermaid-block"');
		expect(html).toContain("data-code=");
	});

	test("drops comments that span paragraphs and lists", () => {
		const html = page("markdown/guide/examples.html");

		expect(html).not.toContain("This paragraph is not published either");
		expect(html).not.toContain("Neither is this list item");
		expect(html).toContain("Still visible.");
	});

	test("renders the backlinks panel", () => {
		expect(page("markdown/guide/examples.html")).toContain("obsidian-backlinks");
	});

	test("every internal href in the built site resolves to the file the host will serve", () => {
		// The guard for the whole class of dead links this suite kept missing: an
		// index route emitted without its trailing slash (Rspress turns `/guide`
		// into `guide.html`, and the file is `guide/index.html`). Passive href
		// assertions only check the ones a test author remembered to look at.
		const missing: string[] = [];

		for (const file of htmlFiles(DOC_BUILD)) {
			const html = fs.readFileSync(file, "utf-8");
			for (const match of html.matchAll(/href="(\/[^"]*)"/g)) {
				const href = match[1] ?? "";
				// A static host percent-decodes the request before mapping it to a
				// file, so `/vault/create%20a%20link` must be checked against
				// `vault/create a link.html`.
				const encoded = href.split("#")[0]?.split("?")[0] ?? "";
				if (!encoded.startsWith("/")) continue;

				let target = encoded;
				try {
					target = decodeURIComponent(encoded);
				} catch {
					continue; // not valid percent-encoding: Rspress's problem, not a route
				}
				// Assets and externals are served as-is; only route hrefs are checked.
				if (/\.(?!html$)[a-z0-9]+$/i.test(target)) continue;

				const targetFile = target.endsWith("/")
					? path.join(DOC_BUILD, target, "index.html")
					: target.endsWith(".html")
						? path.join(DOC_BUILD, target)
						: path.join(DOC_BUILD, `${target}.html`);

				if (!fs.existsSync(targetFile)) {
					missing.push(`${path.relative(DOC_BUILD, file)} -> ${href}`);
				}
			}
		}

		expect(missing).toEqual([]);
	});
});

// A site of its own: the docs show comment syntax on purpose, so only a vault
// written for this can be searched for text that must never be published.
describe.skipIf(!enabled)("comments never reach any published file", () => {
	test("body, headings, title, description, sidebar and Markdown copies", async () => {
		const root = fs.mkdtempSync(path.join(import.meta.dir, ".leak-"));
		const docs = path.join(root, "docs");
		const outDir = path.join(root, "out");
		try {
			// Loaded here, by computed path: `dist/` does not exist yet when CI
			// type-checks and runs the unit tests.
			const entry = path.resolve(import.meta.dir, "..", "..", "dist", "index.js");
			const { markdown } = (await import(entry)) as typeof import("../../src/index.js");
			fs.mkdirSync(docs);
			fs.writeFileSync(path.join(root, "rspress.config.ts"), "");
			fs.writeFileSync(path.join(docs, "index.md"), "# Home\n\nWelcome.\n");
			fs.writeFileSync(
				path.join(docs, "note.md"),
				"# Plan %% PRIVATE-title %%\r\n\r\nPublic %% PRIVATE-lead %% words <!-- PRIVATE-html -->.\r\n\r\n## Next <!-- PRIVATE-heading -->\r\n\r\n%%\r\nPRIVATE-block\r\n%%\r\n",
			);
			// Each of these once leaked, broke the build, or lost visible text.
			const pages: Record<string, string[]> = {
				"page.mdx": ["# MDX %% PRIVATE-mdx %%", "", "Shown."],
				"headings.md": [
					"# Headings",
					"",
					"## Next %% PRIVATE-toc %%",
					"",
					"%%",
					"## PRIVATE-hidden",
					"%%",
				],
				"retitled.md": ["%%", "# PRIVATE-oldtitle", "", "%%", "", "# Renamed", "", "Body."],
				"excerpt.md": ["---", 'excerpt: "Shown %% PRIVATE-excerpt %%"', "---", "", "# Excerpt"],
				"code.md": ["# `%%` syntax", "", "Body."],
				"tip.md": ["# Tip", "", ":::tip", "Inside.", ":::", "", "Use a == b here."],
				"described.md": ["---", 'description: "D %% PRIVATE-description %%"', "---", "", "# D"],
				"onlycomment.md": ["# %% PRIVATE-only %%", "", "Body."],
				"guide/index.md": [
					"---",
					"overviewHeaders: [2]",
					"---",
					"",
					"%%",
					"# PRIVATE-group",
					"",
					"%%",
					"",
					"# Guide",
					"",
				],
				"guide/ids.mdx": [
					"# Ids",
					"",
					"## A {#a}",
					"",
					"<div>",
					"",
					"    x %% PRIVATE-id %%",
					"",
					"</div>",
				],
				"mine.md": ["---", "title: Mine", "---", "", "%%", "# PRIVATE-mine", "", "%%", "", "# Not"],
				"fields.md": [
					"---",
					'title: "Fields %% PRIVATE-fmtitle %%"',
					'author: "Ann %% PRIVATE-author %%"',
					'tags: ["t %% PRIVATE-tag %%"]',
					"---",
					"",
					"Body.",
				],
				"home.md": ["---", "pageType: home", "hero:", "  name: 'N %% PRIVATE-hero %%'", "---"],
				"_part.mdx": ["Partial-shown %% PRIVATE-partial %%"],
				"imports.mdx": ['import Part from "./_part.mdx";', "", "# Imports", "", "<Part />"],
				"idtitle.md": ["# Kept {#top}", "", "%% PRIVATE-note %%"],
				"fenced.md": [
					"%%",
					"# PRIVATE-older",
					"",
					"%%",
					"",
					"```sh",
					"# run this",
					"```",
					"",
					"# Real",
					"",
				],
				"folder/index.md": ["# %% PRIVATE-draft %%", "", "Body."],
				"percent.mdx": ["# Percent", "", "A plain intro.", "", "```c", 'printf("%%");', "```"],
				"literals.mdx": [
					'export const open = "<!--";',
					"",
					"# Literals",
					"",
					'<div title="%% kept %%">Visible-after</div>',
					"",
					"<div>",
					"",
					"    indented %% PRIVATE-indented %%",
					"",
					"</div>",
					"",
					"Last-line {open}",
				],
			};
			for (const [name, lines] of Object.entries(pages)) {
				fs.mkdirSync(path.dirname(path.join(docs, name)), { recursive: true });
				fs.writeFileSync(path.join(docs, name), `${lines.join("\n")}\n`);
			}

			// As `rspress build` runs: `bun test` sets "test", which adds source maps.
			const mode = process.env.NODE_ENV;
			process.env.NODE_ENV = "production";
			try {
				await build({
					docDirectory: docs,
					// Only named, for the bundler cache key; the config is passed inline.
					configFilePath: path.join(root, "rspress.config.ts"),
					config: { root: docs, outDir, llms: true, plugins: [markdown()] },
				});
			} finally {
				process.env.NODE_ENV = mode;
			}

			const files = (fs.readdirSync(outDir, { recursive: true }) as string[]).filter((name) =>
				fs.statSync(path.join(outDir, name)).isFile(),
			);
			// The copies must exist, or the search below proves nothing about them.
			expect(files).toContain("note.md");
			expect(files).toContain("llms-full.txt");
			const read = (name: string) => fs.readFileSync(path.join(outDir, name), "utf-8");
			// Any case: a heading's anchor id is its text lowercased.
			expect(files.filter((name) => /private-/i.test(read(name)))).toEqual([]);

			expect(read("code.html")).toMatch(/<title>%% syntax/);
			expect(read("tip.html")).toContain('content="Use a == b here."');
			expect(read("literals.md")).toContain("Visible-after");
			expect(read("literals.md")).toContain("Last-line");
			expect(read("literals.html")).toContain("Visible-after");
			expect(read("literals.html")).toContain("Last-line");
			expect(read("literals.html")).toMatch(/<title>Literals/);
			expect(read("index.html")).toContain(">Literals<");
			expect(read("index.html")).toContain(">Mine<");
			expect(read("index.html")).toContain(">Kept<");
			expect(read("index.html")).toContain(">Real<");
			expect(read("index.html")).not.toContain(">run this<");
			expect(read("imports.html")).toContain("Partial-shown");
			expect(read("folder/index.html")).toMatch(/<title>folder/);
			expect(read("percent.html")).toContain('content="A plain intro.');
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	}, 120_000);
});
