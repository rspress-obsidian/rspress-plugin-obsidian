import { readFileSync } from "node:fs";
import path from "node:path";
import type { RsbuildPlugin } from "@rsbuild/core";
import { hasComments, removeAllComments } from "./comments.js";
import { cleanSiteDataModule, replacementSidebarTitle } from "./title-comments.js";

/**
 * Comments in output no remark plugin reaches.
 *
 * Rspress writes a Markdown copy of each page (`<route>.md`, `llms-full.txt`)
 * from a build that runs no plugin remark plugins, so comments have to leave
 * the source before that build reads it. Its auto sidebar is rebuilt from the
 * raw files into a virtual module after every plugin hook has run.
 */
export const markdownCopyCommentsPlugin = (
	getDocsRoot: () => string | undefined,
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
		// Files are read here, on every run, so the dev server sees each edit.
		api.transform({ test: /virtual-site-data/, order: "post" }, ({ code, addDependency }) => {
			const root = getDocsRoot();
			return cleanSiteDataModule(code, (fileKey) => {
				for (const extension of [".md", ".mdx"]) {
					const file = path.join(root ?? "", fileKey + extension);
					let source: string;
					try {
						source = readFileSync(file, "utf-8");
					} catch {
						continue;
					}
					addDependency(file);
					const name = path.basename(fileKey);
					return replacementSidebarTitle(source, name, extension === ".mdx");
				}
				return undefined;
			});
		});
	},
});
