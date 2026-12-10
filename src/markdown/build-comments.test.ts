import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { RsbuildPlugin } from "@rsbuild/core";
import { buildCommentsPlugin } from "./build-comments.js";
import { markdown } from "./index.js";

type Transform = (context: {
	code: string;
	resourcePath: string;
	addDependency?: (file: string) => void;
}) => string;

/** The plugin's transforms, as registered with Rsbuild. */
function registered(docs?: string) {
	const transforms: { descriptor: object; run: Transform }[] = [];
	const api = {
		transform: (descriptor: object, run: Transform) => transforms.push({ descriptor, run }),
	};
	buildCommentsPlugin(() => docs).setup(api as never);
	return transforms;
}

describe("buildCommentsPlugin", () => {
	it("strips comments from sources of the Markdown-copy build only", () => {
		const copies = registered()[1];
		expect(copies?.descriptor).toMatchObject({ environments: ["node_md"], order: "pre" });
		expect(copies?.run({ resourcePath: "a.md", code: "a %% x\r\ny %% b <!-- z -->\r\nc" })).toBe(
			"a  b \nc",
		);
		expect(copies?.run({ resourcePath: "a.md", code: "plain\r\n" })).toBe("plain\r\n");
	});

	it("cuts an indented .mdx comment beside Rspress heading ids or unreadable MDX", () => {
		const copies = registered()[1];
		for (const first of ["## A {#a}", "<unclosed"]) {
			const code = `${first}\n\n<div>\n\n    x %% y %%\n\n</div>`;
			expect(copies?.run({ resourcePath: "a.mdx", code })).toBe(code.replace("%% y %%", ""));
		}
	});

	it("cleans frontmatter in every build, line by line, and leaves the body", () => {
		const frontmatter = registered()[0];
		expect(frontmatter?.descriptor).not.toHaveProperty("environments");
		const code = '---\ntitle: "T %% x %%"\nfmt: "%%Y"\nother: "%%"\n---\n\nBody %% kept %%';
		const run = (input: string) => frontmatter?.run({ resourcePath: "a.md", code: input });
		expect(run(code)).toBe(code.replace(" %% x %%", ""));
		expect(run("plain")).toBe("plain");
	});

	it("is handed the docs root by the plugin, as the page metadata step is", () => {
		const plugin = markdown();
		const remark = plugin.markdown?.remarkPlugins?.[1] as [unknown, { getDocsRoot(): unknown }];
		plugin.config?.({ root: "/site/docs" } as never, {} as never, true);
		expect(String(remark[1].getDocsRoot())).toContain("docs");

		const builders = (plugin.builderConfig?.plugins ?? []) as unknown as RsbuildPlugin[];
		const own = builders.find((entry) => entry.name?.endsWith(":build-comments"));
		const runs: Transform[] = [];
		own?.setup({ transform: (_: object, run: Transform) => runs.push(run) } as never);
		const data = { themeConfig: { nav: [{ text: "A", _fileKey: "gone" }] } };
		const code = `export default ${JSON.stringify(data)};`;
		const siteData = runs.at(-1);
		expect(siteData?.({ resourcePath: "s.js", code, addDependency: () => {} })).toBe(code);
	});

	it("reads .mdx with MDX rules", () => {
		const copies = registered()[1];
		const code =
			'export const open = "<!--";\n\n<div title="%% kept %%">\n\n    a %% x %%\n\n</div>';
		expect(copies?.run({ resourcePath: "a.mdx", code })).toBe(code.replace("%% x %%", ""));
	});

	it("cleans titles in the generated site data module from the files", () => {
		const docs = mkdtempSync(path.join(tmpdir(), "sidebar-"));
		try {
			writeFileSync(path.join(docs, "a.mdx"), "%%\n# Old\n\n%%\n\n# New\n");
			const [, , siteData] = registered(docs);
			expect(siteData?.descriptor).toMatchObject({ order: "post" });
			const entry = { text: "Old", _fileKey: "a" };
			const code = `export default ${JSON.stringify({ themeConfig: { nav: [entry] } })};`;
			const missing = code.replace('"a"', '"gone"');
			const run = (input: string) =>
				siteData?.run({ resourcePath: "s.js", code: input, addDependency: () => {} });
			expect(run(code)).toBe(code.replace("Old", "New"));
			expect(run(missing)).toBe(missing);
		} finally {
			rmSync(docs, { recursive: true, force: true });
		}
	});
});
