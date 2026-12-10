import { filterCommentedToc, hasComments } from "./comments.js";
import { rewriteOutline } from "./outline.js";
import { withoutComments } from "./title-comments.js";

/** Frontmatter fields the theme shows as text. */
const SHOWN_FIELDS = ["title", "description", "excerpt"];

interface PageText {
	title?: string;
	frontmatter?: Record<string, unknown>;
}

/** Cut comments from the frontmatter text a page publishes, and its title. */
export function cleanFrontmatterText(page: PageText): void {
	const { frontmatter } = page;
	if (!frontmatter) return;
	for (const field of SHOWN_FIELDS) {
		if (field in frontmatter) frontmatter[field] = withoutComments(frontmatter[field]);
	}
	// A title from an `# H1` is cleaned from the source by `rewriteOutline`,
	// where a code span quoting `%%` can still be told from a comment.
	if (frontmatter.title && page.title !== undefined) page.title = withoutComments(page.title);
}

interface CompiledMeta extends PageText {
	toc?: Array<{ id: string; text: string; depth: number }>;
}

/** Remark plugin for the metadata Rspress compiles into each page's module. */
export function remarkCleanPageMeta(this: { data(): unknown }) {
	const data = this.data() as { pageMeta?: CompiledMeta };
	return (_tree: unknown, file: { value?: unknown }) => {
		const meta = data.pageMeta;
		if (!meta) return;
		cleanFrontmatterText(meta);
		const source = String(file.value ?? "");
		if (!hasComments(source)) return;
		const entries = (meta.toc ?? []).map((entry) => ({ ...entry, charIndex: -1 }));
		const page = {
			title: meta.title,
			frontmatter: meta.frontmatter,
			toc: filterCommentedToc(entries, source).map(({ charIndex: _, ...entry }) => entry),
			_flattenContent: source,
		};
		rewriteOutline(page);
		meta.toc = page.toc;
		meta.title = page.title;
	};
}
