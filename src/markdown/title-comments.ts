import { hasComments, removeAllComments } from "./comments.js";

/**
 * Rspress takes a page's title from the raw `# H1`, comments included, in three
 * separate places: page data, compiled page metadata and the auto sidebar.
 */
export function withoutComments(title: string): string {
	if (!hasComments(title)) return title;
	return removeAllComments(title, { fragment: true }).replace(/\s+/g, " ").trim();
}

/** Clean the `"text"` of every sidebar and nav entry in the site data module. */
export function cleanSiteDataModule(code: string): string {
	if (!hasComments(code)) return code;
	return code.replace(
		/("text":\s*)("(?:[^"\\]|\\.)*")/g,
		(_, key: string, value: string) => key + JSON.stringify(withoutComments(JSON.parse(value))),
	);
}

/** Remark plugin for the title Rspress compiles into the page's metadata. */
export function remarkCleanPageTitle(this: { data(): unknown }) {
	const data = this.data() as { pageMeta?: { title?: string } };
	return () => {
		if (data.pageMeta?.title) data.pageMeta.title = withoutComments(data.pageMeta.title);
	};
}
