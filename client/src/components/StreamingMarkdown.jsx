import { Children, createContext, useContext, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import CodeBlock from './CodeBlock';

// Tells the (stable) <pre> renderer whether the last code block is still open.
const StreamContext = createContext({ active: false, length: 0 });

const REMARK_PLUGINS = [remarkGfm];

function nodeText(node) {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (node?.props?.children) return nodeText(node.props.children);
  return '';
}

/** True when the text ends inside an unclosed ``` / ~~~ fence. */
function hasOpenFence(text) {
  let open = null;
  for (const line of text.split('\n')) {
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!match) continue;
    const [, fence, rest] = match;
    if (!open) {
      open = { char: fence[0], length: fence.length };
    } else if (fence[0] === open.char && fence.length >= open.length && rest.trim() === '') {
      open = null;
    }
  }
  return open !== null;
}

/**
 * While streaming, a half-typed closing fence ("`" or "``") would flash as
 * code text before turning into a fence. Hide it until it is complete.
 */
function stabilize(text) {
  return text.replace(/\n {0,3}`{1,2}$/, '\n').trimEnd();
}

function Pre({ node, children }) {
  const { active, length } = useContext(StreamContext);
  const codeElement = Children.toArray(children)[0];
  const language = /language-([\w+#-]+)/.exec(codeElement?.props?.className || '')?.[1];
  const code = nodeText(codeElement?.props?.children).replace(/\n$/, '');
  const endsDocument = (node?.position?.end?.offset ?? 0) >= length - 1;

  return <CodeBlock code={code} language={language} streaming={active && endsDocument} />;
}

// Module-level so React keeps code blocks mounted between streaming updates.
const COMPONENTS = {
  pre: Pre,
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
  a: ({ children, href, title }) => (
    <a href={href} title={title} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
};

/**
 * Renders Markdown that may still be arriving. Feed it a growing string and set
 * `streaming` while chunks are coming in; the open code block gets a caret.
 */
export default function StreamingMarkdown({ content, streaming = false, className = '' }) {
  const source = useMemo(() => (streaming ? stabilize(content) : content), [content, streaming]);
  const context = useMemo(
    () => ({ active: streaming && hasOpenFence(source), length: source.length }),
    [streaming, source],
  );

  return (
    <StreamContext.Provider value={context}>
      <div
        className={`md-response prose prose-invert prose-neutral max-w-none prose-headings:font-medium prose-headings:tracking-tight prose-a:text-neutral-100 prose-a:underline-offset-4 prose-strong:text-neutral-50 prose-hr:border-neutral-900 ${className}`}
      >
        <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={COMPONENTS}>
          {source}
        </ReactMarkdown>
      </div>
    </StreamContext.Provider>
  );
}
