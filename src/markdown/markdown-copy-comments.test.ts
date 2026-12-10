import { describe, expect, it } from "bun:test";
import { markdownCopyCommentsPlugin } from "./markdown-copy-comments.js";

type Transform = (context: { code: string; resourcePath: string }) => string;

/** The plugin's transforms, as registered with Rsbuild. */
function registered() {
	const transforms: { descriptor: object; run: Transform }[] = [];
	const api = {
		transform: (descriptor: object, run: Transform) => transforms.push({ descriptor, run }),
	};
	markdownCopyCommentsPlugin().setup(api as never);
	return transforms;
}

describe("markdownCopyCommentsPlugin", () => {
	it("strips comments from sources of the Markdown-copy build only", () => {
		const copies = registered()[0];
		expect(copies?.descriptor).toMatchObject({ environments: ["node_md"], order: "pre" });
		expect(copies?.run({ resourcePath: "a.md", code: "a %% x\r\ny %% b <!-- z -->\r\nc" })).toBe(
			"a  b \nc",
		);
		expect(copies?.run({ resourcePath: "a.md", code: "plain\r\n" })).toBe("plain\r\n");
	});

	it("reads .mdx with MDX rules", () => {
		const copies = registered()[0];
		const code =
			'export const open = "<!--";\n\n<div title="%% kept %%">\n\n    a %% x %%\n\n</div>';
		expect(copies?.run({ resourcePath: "a.mdx", code })).toBe(code.replace("%% x %%", ""));
	});

	it("cleans titles in the generated site data module", () => {
		const siteData = registered()[1];
		expect(siteData?.descriptor).toMatchObject({ order: "post" });
		expect(siteData?.run({ resourcePath: "s.js", code: '{"text": "A %% x %%"}' })).toBe(
			'{"text": "A"}',
		);
	});
});
