import { describe, expect, it } from "bun:test";
import { cleanSiteDataModule, remarkCleanPageTitle, withoutComments } from "./title-comments.js";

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

	it("cleans the compiled page title", () => {
		const data = { pageMeta: { title: "A %% x %%" } };
		remarkCleanPageTitle.call({ data: () => data })();
		expect(data.pageMeta.title).toBe("A");
	});
});
