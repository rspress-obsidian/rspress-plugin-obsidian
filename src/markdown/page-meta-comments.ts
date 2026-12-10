import path from "node:path";
import { stripValueComments } from "../shared/frontmatter.js";
import { filterCommentedToc, hasComments, isMdx, withoutComments } from "./comments.js";
import { rewriteHeadings } from "./outline.js";

interface PageText {
	title?: string;
	description?: string;
	frontmatter?: Record<string, unknown>;
}

/** Cut comments from a page's frontmatter, and the title and description. */
export function cleanFrontmatterText(page: PageText): void {
	const { frontmatter } = page;
	if (!frontmatter) return;
	// In place: Rspress holds this object and publishes it as it ends up.
	stripValueComments(frontmatter);
	// Rspress copied these two before any hook ran. A title from an `# H1` is
	// cleaned by `rewriteHeadings` instead, which can tell a code span apart.
	for (const field of ["title", "description"] as const) {
		if (frontmatter[field] === undefined || page[field] === undefined) continue;
		page[field] = withoutComments(page[field]);
	}
}

interface CompiledMeta extends PageText {
	toc?: Array<{ id: string; text: string; depth: number }>;
}

function relativeToDocs(filePath = "", docsRoot?: string): string {
	return docsRoot ? path.relative(docsRoot, filePath) : path.basename(filePath);
}

/** Remark plugin for the metadata Rspress compiles into each page's module. */
export function remarkCleanPageMeta(
	this: { data(): unknown },
	{ getDocsRoot }: { getDocsRoot?: () => string | undefined } = {},
) {
	const data = this.data() as { pageMeta?: CompiledMeta };
	return (_tree: unknown, file: { value?: unknown; path?: string }) => {
		const meta = data.pageMeta;
		if (!meta) return;
		cleanFrontmatterText(meta);
		const source = String(file.value ?? "");
		if (!hasComments(source)) return;
		const entries = (meta.toc ?? []).map((entry) => ({ ...entry, charIndex: -1 }));
		const page = {
			title: meta.title,
			frontmatter: meta.frontmatter,
			toc: filterCommentedToc(entries, source, isMdx(file.path)).map(
				({ charIndex: _, ...entry }) => entry,
			),
			_flattenContent: source,
			_filepath: file.path,
			_relativePath: relativeToDocs(file.path, getDocsRoot?.()),
		};
		rewriteHeadings(page);
		meta.toc = page.toc;
		meta.title = page.title;
	};
}
