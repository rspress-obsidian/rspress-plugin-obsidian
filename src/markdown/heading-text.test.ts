import { describe, expect, test } from "bun:test";
import { parseHeadingText } from "./heading-text";

describe("parseHeadingText", () => {
	test.each([
		["1. Intro **bold**", "1. Intro bold"],
		["2) Step `one`", "2) Step one"],
		["- Dash *em*", "- Dash em"],
		["> Not a *quote*", "> Not a quote"],
		["**Bold** first", "Bold first"],
	])("keeps the leading characters of %p", (source, text) => {
		expect(parseHeadingText(source).text).toBe(text);
	});
});
