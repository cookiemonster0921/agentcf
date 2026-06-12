// Lets TypeScript (and the Workers bundler, via the "Text" module rule in
// wrangler.jsonc) treat `.md` imports as plain string content.
declare module '*.md' {
	const content: string;
	export default content;
}
