import { describe, expect, it } from "bun:test";
import { remarkCleanPageMeta } from "./page-meta-comments.js";

function compiled(source: string, meta: object, filePath?: string) {
	const data = { pageMeta: structuredClone(meta) };
	remarkCleanPageMeta.call({ data: () => data })(undefined, { value: source, path: filePath });
	return data.pageMeta;
}

describe("remarkCleanPageMeta", () => {
	it("cleans the title, outline and frontmatter text", () => {
		const source = "# A %% x %%\n\n## B %% y %%\n\n%%\n## Hidden\n%%\n";
		const meta = {
			title: "A %% x %%",
			frontmatter: { excerpt: "E %% z %%" },
			toc: [
				{ id: "b--y-", text: "B %% y %%", depth: 2 },
				{ id: "hidden", text: "Hidden", depth: 2 },
			],
		};
		expect(compiled(source, meta)).toEqual({
			title: "A",
			frontmatter: { excerpt: "E" },
			toc: [{ id: "b", text: "B", depth: 2 }],
		});
	});

	it("titles a page from the heading a reader sees", () => {
		const source = "%%\n# Old\n%%\n\n# New\n";
		expect(compiled(source, { title: "Old", toc: [] })).toMatchObject({ title: "New" });
	});

	it("keeps comment syntax a heading quotes in code", () => {
		const source = "# `%%` syntax\n";
		expect(compiled(source, { title: "%% syntax", toc: [] })).toMatchObject({
			title: "%% syntax",
		});
	});

	it("cleans a frontmatter description Rspress already copied", () => {
		const meta = { description: "P %% x %%", frontmatter: { description: "P %% x %%" }, toc: [] };
		expect(compiled("", meta)).toMatchObject({ description: "P" });
	});

	it("names a page after its file when its title is nothing but a comment", () => {
		const meta = { title: "%% x %%", toc: [] };
		expect(compiled("# %% x %%\n\nBody\n", meta, "/d/page.md")).toMatchObject({ title: "page" });
	});
});
