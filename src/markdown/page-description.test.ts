import { describe, expect, test } from "bun:test";
import { cleanPageDescription } from "./page-description";

function clean(source: string, extra: Record<string, unknown> = {}): string | undefined {
	const page = {
		description: source,
		frontmatter: {},
		_filepath: "/vault/Note.md",
		_flattenContent: `# Title\n\n${source}`,
		...extra,
	};
	cleanPageDescription(page);
	return page.description;
}

describe("cleanPageDescription", () => {
	test("never publishes a comment, even one spanning paragraphs", () => {
		const source = "Public %% INLINE %% text <!-- HTML -->.\n\n%%\n\nBLOCK\n\n%%\n\nAfter";
		expect(clean(source)).toBe("Public text . After");
	});

	test("does not publish a comment that hides the next section heading", () => {
		expect(clean("Lead %%\n\n## Hidden\n\nSECRET %% end")).toBe("Lead end");
	});

	test("shows Obsidian syntax as a reader sees it", () => {
		const source = "> [!tip]- Title\n> Body ![[other]] [[a|link]] [[b#c]] ==mark== ^id";
		expect(clean(source)).toBe("Title Body link b > c mark");
	});

	test("keeps syntax quoted in code", () => {
		expect(clean("Write `[[Page]]` or `==x==`.")).toBe("Write [[Page]] or ==x==.");
	});

	test("stops at the first section", () => {
		expect(clean("[[a]]\n\n## Next\n\nLater")).toBe("a");
	});

	test("leaves nothing when everything is private", () => {
		expect(clean("%% only %%")).toBeUndefined();
	});

	test("drops a commented MDX description rather than guessing", () => {
		expect(clean("a %% b %%", { _filepath: "/docs/page.mdx" })).toBeUndefined();
	});

	test("leaves an author's description and plain text alone", () => {
		expect(clean("x %% y %%", { frontmatter: { description: "mine" } })).toBe("x %% y %%");
		expect(clean("Just text.")).toBe("Just text.");
	});
});
