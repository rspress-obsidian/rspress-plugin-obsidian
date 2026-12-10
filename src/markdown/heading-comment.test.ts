import { describe, expect, it } from "bun:test";
import { parseHeadingText } from "./heading-text.js";

describe("comments in heading text", () => {
	it("cuts one between escaped backticks and keeps one in a code span", () => {
		expect(parseHeadingText("a \\` %% x %% \\` b").text).toBe("a `  ` b");
		expect(parseHeadingText("`` ` %% kept %% ``").text).toBe("` %% kept %%");
	});
});
