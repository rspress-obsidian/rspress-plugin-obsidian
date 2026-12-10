import { describe, expect, test } from "bun:test";
import { cutClosedComments, parseFrontmatter, stripValueComments } from "./frontmatter.js";

describe("stripValueComments", () => {
	test("cleans shared and self-containing values once, without copying them", () => {
		const shared = ["a %% x %%"];
		const value: Record<string, unknown> = { first: shared, second: shared };
		value.self = value;
		stripValueComments(value);
		expect(value.first).toBe(shared);
		expect(value.second).toBe(shared);
		expect(value.self).toBe(value);
		expect(shared).toEqual(["a"]);
	});
});

describe("frontmatter comments", () => {
	test("cuts closed comments and keeps a lone delimiter and code", () => {
		expect(cutClosedComments("a %% x %% b <!-- y -->")).toBe("a b");
		expect(cutClosedComments("%%Y-%m")).toBe("%%Y-%m");
		expect(cutClosedComments("`%% kept %%`")).toBe("`%% kept %%`");
	});

	test("cleans every field the parser returns", () => {
		const { data } = parseFrontmatter('---\nhero:\n  name: "N %% x %%"\n---\n');
		expect(data.hero).toEqual({ name: "N" });
	});
});
