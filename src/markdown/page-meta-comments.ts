import { filterCommentedToc, hasComments } from "./comments.js";
import { rewriteOutline } from "./outline.js";
import { withoutComments } from "./title-comments.js";

/** Frontmatter fields the theme shows as text. */
const SHOWN_FIELDS = ["title", "description", "excerpt"];

interface PageText {
	title?: string;
	description?: string;
	frontmatter?: Record<string, unknown>;
}

/** Cut comments from the frontmatter text a page publishes, and its title. */
export function cleanFrontmatterText(page: PageText): void {
	const { frontmatter } = page;
	if (!frontmatter) return;
	for (const field of SHOWN_FIELDS) {
		if (field in frontmatter) frontmatter[field] = withoutComments(frontmatter[field]);
	}
	// Rspress copied these two before any hook ran. A title from an `# H1` is
	// cleaned by `rewriteOutline` instead, which can tell a code span apart.
	for (const field of ["title", "description"] as const) {
		if (frontmatter[field] === undefined || page[field] === undefined) continue;
		page[field] = withoutComments(page[field]);
	}
}

interface CompiledMeta extends PageText {
	toc?: Array<{ id: string; text: string; depth: number }>;
}

/** Remark plugin for the metadata Rspress compiles into each page's module. */
export function remarkCleanPageMeta(this: { data(): unknown }) {
	const data = this.data() as { pageMeta?: CompiledMeta };
	return (_tree: unknown, file: { value?: unknown; path?: string }) => {
		const meta = data.pageMeta;
		if (!meta) return;
		cleanFrontmatterText(meta);
		const source = String(file.value ?? "");
		if (!hasComments(source)) return;
		const mdx = file.path?.endsWith(".mdx");
		const entries = (meta.toc ?? []).map((entry) => ({ ...entry, charIndex: -1 }));
		const page = {
			title: meta.title,
			frontmatter: meta.frontmatter,
			toc: filterCommentedToc(entries, source, mdx).map(({ charIndex: _, ...entry }) => entry),
			_flattenContent: source,
			_filepath: file.path,
		};
		rewriteOutline(page);
		meta.toc = page.toc;
		meta.title = page.title;
	};
}
