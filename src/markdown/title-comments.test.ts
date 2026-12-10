import { describe, expect, it } from "bun:test";
import { cleanSiteDataModule, replacementSidebarTitle, withoutComments } from "./title-comments.js";

const none = () => undefined;

describe("title comments", () => {
	it("removes both comment styles from a title", () => {
		expect(withoutComments("Plan %% secret %% <!-- hidden --> 2026")).toBe("Plan 2026");
		expect(withoutComments("Use `%% literal %%`")).toBe("Use `%% literal %%`");
	});

	it("leaves a non-string title alone", () => {
		expect(withoutComments(2024)).toBe(2024);
	});

	it("cleans entries anywhere in the site data module and keeps the rest", () => {
		const data = {
			title: "%% site %%",
			themeConfig: {
				sidebar: {
					"/": [
						{
							text: "Old",
							items: [{ text: 'A "q" %% x %%', description: "D <!-- y -->" }],
							overviewHeaders: [2],
							_fileKey: "a",
						},
						{ text: "My label", _fileKey: "a" },
					],
				},
			},
		};
		const code = `export default ${JSON.stringify(data, null, 2)};`;
		const cleaned = cleanSiteDataModule(code, () => ({ picked: "Old", shown: "New" }));
		const [first, second] = JSON.parse(cleaned.slice(15, -1)).themeConfig.sidebar["/"];
		expect(first.text).toBe("New");
		expect(first.items[0]).toEqual({ text: 'A "q"', description: "D" });
		expect(second.text).toBe("My label");
		expect(cleaned).toContain("%% site %%");
		expect(cleaned.endsWith(";")).toBe(true);
	});

	it("leaves the code a dev server appends after the data", () => {
		const data = JSON.stringify({ themeConfig: { nav: [{ text: "A %% x %%" }] } }, null, 2);
		const appended = ";\nif (module.hot) { module.hot.accept(); }\n";
		expect(cleanSiteDataModule(`export default ${data}${appended}`, none)).toBe(
			`export default {"themeConfig":{"nav":[{"text":"A"}]}}${appended}`,
		);
	});

	it("returns an untouched module as it was, readable or not", () => {
		const code = 'export default {\n  "themeConfig": {}\n};';
		expect(cleanSiteDataModule(code, none)).toBe(code);
		expect(cleanSiteDataModule("export default broken", none)).toBe("export default broken");
	});

	it("replaces a sidebar title only when a comment hides it", () => {
		const hidden = "%%\n# Old\n\n%%\n\n# New\n\n";
		expect(replacementSidebarTitle(hidden, "page")).toEqual({ picked: "Old", shown: "New" });
		expect(replacementSidebarTitle("# %% x %%\n\nBody\n", "page")?.shown).toBe("page");
		expect(replacementSidebarTitle("# Seen %% x %%\n\n", "page")).toBeUndefined();
		expect(replacementSidebarTitle(`---\ntitle: Mine\n---\n${hidden}`, "page")).toBeUndefined();
		const mdx = 'export const open = "<!--";\n\n# Literals\n\n';
		expect(replacementSidebarTitle(mdx, "page", true)).toBeUndefined();
	});
});
