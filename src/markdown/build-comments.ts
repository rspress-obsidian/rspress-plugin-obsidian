import type { RsbuildPlugin } from "@rsbuild/core";
import { hasComments, isMdx, removeAllComments } from "./comments.js";
import { cleanSiteDataModule, readSidebarTitle } from "./sidebar-comments.js";

/**
 * Comments in output no remark plugin reaches.
 *
 * Rspress writes a Markdown copy of each page (`<route>.md`, `llms-full.txt`)
 * from a build that runs no plugin remark plugins, so comments have to leave
 * the source before that build reads it. Its auto sidebar is rebuilt from the
 * raw files into a virtual module after every plugin hook has run.
 */
export const buildCommentsPlugin = (getDocsRoot: () => string | undefined): RsbuildPlugin => ({
	name: "rspress-plugin-obsidian:build-comments",
	setup(api) {
		api.transform(
			{ test: /\.mdx?$/, environments: ["node_md"], order: "pre" },
			({ code, resourcePath }) =>
				hasComments(code)
					? removeAllComments(code.replace(/\r\n?/g, "\n"), { mdx: isMdx(resourcePath) })
					: code,
		);
		// Files are read on every run, so the dev server sees each edit.
		api.transform({ test: /virtual-site-data/, order: "post" }, ({ code, addDependency }) =>
			cleanSiteDataModule(code, (fileKey) =>
				readSidebarTitle(getDocsRoot() ?? "", fileKey, addDependency),
			),
		);
	},
});
