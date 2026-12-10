import type { RsbuildPlugin } from "@rsbuild/core";
import { hasComments, removeAllComments } from "./comments.js";
import { cleanSiteDataModule } from "./title-comments.js";

/**
 * Rspress writes a Markdown copy of each page (`<route>.md`, `llms-full.txt`)
 * from a build that runs no plugin remark plugins, so comments have to leave
 * the source before that build reads it.
 */
export const markdownCopyCommentsPlugin = (
	sidebarTitles: ReadonlyMap<string, string> = new Map(),
): RsbuildPlugin => ({
	name: "rspress-plugin-obsidian:markdown-copy-comments",
	setup(api) {
		api.transform(
			{ test: /\.mdx?$/, environments: ["node_md"], order: "pre" },
			({ code, resourcePath }) =>
				hasComments(code)
					? removeAllComments(code.replace(/\r\n?/g, "\n"), { mdx: resourcePath.endsWith(".mdx") })
					: code,
		);
		// The auto sidebar is rebuilt from the raw files into this virtual module
		// after every plugin hook has run, so it can only be cleaned here.
		api.transform({ test: /virtual-site-data/, order: "post" }, ({ code }) =>
			cleanSiteDataModule(code, sidebarTitles),
		);
	},
});
