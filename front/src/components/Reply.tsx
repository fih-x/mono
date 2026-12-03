import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

// Links open in a new tab; wide tables scroll inside their own box.
const MARKDOWN: Components = {
	a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
	table: ({ children }) => <div className="table"><table>{children}</table></div>,
};

// Replies render as GitHub-flavoured Markdown into React elements: raw HTML in a reply is not rendered, and unsafe link URLs are dropped.
export function Reply({ text }: { text: string }) {
	return <Markdown remarkPlugins={[remarkGfm]} components={MARKDOWN}>{text}</Markdown>;
}
