import { describe, expect, it } from "bun:test";
import { cleanSiteDataModule, replacementSidebarTitle, withoutComments } from "./title-comments.js";

describe("title comments", () => {
	it("removes both comment styles from a title", () => {
		expect(withoutComments("Plan %% secret %% <!-- hidden --> 2026")).toBe("Plan 2026");
		expect(withoutComments("Use `%% literal %%`")).toBe("Use `%% literal %%`");
	});

	it("cleans entry titles in the site data module and keeps the rest", () => {
		const code = `export default {"text": "A \\"q\\" %% x %%", "other": "%% kept %%"}\nexport const x = 1;`;
		expect(cleanSiteDataModule(code)).toBe(
			`export default {"text": "A \\"q\\"", "other": "%% kept %%"}\nexport const x = 1;`,
		);
	});

	it("leaves a non-string title alone", () => {
		expect(withoutComments(2024)).toBe(2024);
	});

	it("replaces a sidebar title a comment hides, matched by file", () => {
		const source = "%%\n# Old\n\n%%\n\n# New\n\n";
		expect(replacementSidebarTitle(source, "page")).toBe("New");
		expect(replacementSidebarTitle("%%\n# Old\n\n%%\n", "page")).toBe("page");
		expect(replacementSidebarTitle("# Seen %% x %%\n\n", "page")).toBeUndefined();

		const code =
			'[{"text": "Old", "link": "/a", "_fileKey": "a"}, {"text": "Old", "_fileKey": "b"}]';
		expect(cleanSiteDataModule(code, new Map([["a", "New"]]))).toBe(code.replace("Old", "New"));
	});
});
