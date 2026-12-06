import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/$/, '');
const PRODUCTION_POINTS_AT_LOCAL =
  import.meta.env.PROD && /localhost|127\.0\.0\.1/.test(API_URL);
const STORAGE_KEY = 'nameroute_ens_agents_v1';

const QUICK_PROMPTS = [
  {
    label: 'JS bug',
    text: 'Why does my React useEffect run infinitely when I pass an object literal in the dependency array, and how do I fix it?',
  },
  {
    label: 'Summarize spec',
    text: 'Summarize how ENSIP-26 text records let decentralized AI agents advertise capabilities and A2A endpoints without a central registry.',
  },
  {
    label: 'Write SQL',
    text: 'Write an optimized PostgreSQL query to find the top 5 customers by total order value in the last 30 days, excluding refunded orders.',
  },
];

function nodeText(node) {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (node?.props?.children) return nodeText(node.props.children);
  return '';
}

function CodeBlock({ children }) {
  const [copied, setCopied] = useState(false);
  const lang = /language-([\w-]+)/.exec(children?.props?.className || '')?.[1];

  async function copy() {
    try {
      await navigator.clipboard.writeText(nodeText(children?.props?.children).replace(/\n$/, ''));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <div className="not-prose my-5 overflow-hidden rounded-lg border border-neutral-800 bg-[#0d0d0d]">
      <div className="flex items-center justify-between border-b border-neutral-900 px-4 py-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-600">
          {lang || 'code'}
        </span>
        <button
          type="button"
          onClick={copy}
          className="cursor-pointer text-xs text-neutral-500 transition-colors hover:text-neutral-100"
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="m-0 overflow-x-auto p-4 font-mono text-[13px] leading-6">{children}</pre>
    </div>
  );
}

const MARKDOWN_COMPONENTS = {
  pre: CodeBlock,
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
  a: ({ children, ...props }) => (
    <a {...props} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
};

const labelClass = 'text-[11px] uppercase tracking-[0.14em] text-neutral-500';
const blockClass = 'rounded-xl border border-neutral-900 p-5';
const linkButton =
  'text-xs text-neutral-500 hover:text-neutral-100 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default';

export default function App() {
  const [ensNames, setEnsNames] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [agents, setAgents] = useState([]);
  const [selectedInspector, setSelectedInspector] = useState(null);
  const [newEnsInput, setNewEnsInput] = useState('');
  const [loadingDirectory, setLoadingDirectory] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [routing, setRouting] = useState(false);
  const [routeResult, setRouteResult] = useState(null);
  const [error, setError] = useState('');

  async function fetchAgents(namesToResolve = ensNames) {
    setLoadingDirectory(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/api/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ names: namesToResolve }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to resolve ENS agents');

      const resolved = data.agents || [];
      setAgents(resolved);

      if (namesToResolve.length === 0 && resolved.length > 0) {
        const fetchedNames = resolved.map((a) => a.ensName);
        setEnsNames(fetchedNames);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(fetchedNames));
      }

      setSelectedInspector((prev) => {
        if (!prev) return resolved[0] || null;
        return resolved.find((a) => a.ensName === prev.ensName) || resolved[0] || null;
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingDirectory(false);
    }
  }

  useEffect(() => {
    fetchAgents(ensNames);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleAddAgent(e) {
    e.preventDefault();
    const cleaned = newEnsInput.trim().toLowerCase();
    if (!cleaned || ensNames.includes(cleaned)) return;
    const updated = [...ensNames, cleaned];
    setEnsNames(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    setNewEnsInput('');
    await fetchAgents(updated);
  }

  async function handleRemoveAgent(nameToRemove) {
    const updated = ensNames.filter((n) => n !== nameToRemove);
    setEnsNames(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    await fetchAgents(updated);
  }

  async function handleResetDefaults() {
    localStorage.removeItem(STORAGE_KEY);
    setEnsNames([]);
    await fetchAgents([]);
  }

  async function handleRouteTask(e) {
    e.preventDefault();
    if (!prompt.trim()) return;
    setRouting(true);
    setError('');
    setRouteResult(null);

    try {
      const res = await fetch(`${API_URL}/api/route`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, ensNames }),
      });
      const data = await res.json();
      if (!res.ok) {
        const missing = Array.isArray(data.resolvedAgents)
          ? data.resolvedAgents
              .map((agent) => {
                const gaps = [
                  !agent.context ? 'agent-context' : null,
                  !agent.endpoint ? 'agent-endpoint[a2a]' : null,
                ].filter(Boolean);
                return gaps.length ? `${agent.ensName} missing ${gaps.join(' and ')}` : null;
              })
              .filter(Boolean)
              .join('; ')
          : '';
        throw new Error([data.error || 'Routing failed', missing].filter(Boolean).join(' — '));
      }
      setRouteResult(data);
      if (data.trace?.selectedAgent) {
        setSelectedInspector(data.trace.selectedAgent);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setRouting(false);
    }
  }

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-200 antialiased">
      <div className="mx-auto max-w-7xl px-6 py-10 lg:py-14">
        {/* Header */}
        <header className="flex flex-wrap items-end justify-between gap-4 pb-8 border-b border-neutral-900">
          <div>
            <h1 className="text-lg font-medium tracking-tight text-neutral-50">NameRoute</h1>
            <p className="mt-1 text-sm text-neutral-500">
              Route a task to the right AI agent, resolved live from ENS on Sepolia.
            </p>
          </div>
          <div className="flex items-center gap-5">
            <button
              onClick={() => fetchAgents(ensNames)}
              disabled={loadingDirectory}
              className={linkButton}
            >
              {loadingDirectory ? 'Refreshing…' : 'Refresh'}
            </button>
            <button onClick={handleResetDefaults} className={linkButton}>
              Reset
            </button>
          </div>
        </header>

        {/* Notices */}
        {PRODUCTION_POINTS_AT_LOCAL && (
          <p className="mt-6 border-l border-amber-500/60 pl-3 text-sm text-amber-200/90">
            This production build is still calling {API_URL}. Set VITE_API_URL to the deployed API
            (no trailing slash) and redeploy the client.
          </p>
        )}
        {error && (
          <p className="mt-6 border-l border-red-500/60 pl-3 text-sm text-red-300/90">{error}</p>
        )}

        <main className="mt-8 grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Agents */}
          <aside className={`lg:col-span-4 ${blockClass}`}>
            <div className="flex items-baseline justify-between">
              <h2 className={labelClass}>1 · Agents</h2>
              <span className="text-xs text-neutral-600">{agents.length}</span>
            </div>

            <form onSubmit={handleAddAgent} className="mt-4 flex items-center gap-3 border-b border-neutral-800 focus-within:border-neutral-500 transition-colors">
              <input
                type="text"
                value={newEnsInput}
                onChange={(e) => setNewEnsInput(e.target.value)}
                placeholder="agent.name.eth"
                spellCheck={false}
                className="flex-1 bg-transparent py-2 font-mono text-sm text-neutral-100 placeholder:text-neutral-700 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newEnsInput.trim()}
                className={linkButton}
              >
                Add
              </button>
            </form>

            <ul className="mt-2 lg:max-h-[70vh] lg:overflow-y-auto">
              {!loadingDirectory && agents.length === 0 && (
                <li className="py-4 text-sm text-neutral-600">
                  No agents yet. Add a Sepolia .eth name above.
                </li>
              )}
              {agents.map((agent) => {
                const isReady = Boolean(agent.context && agent.endpoint);
                const isSelected = selectedInspector?.ensName === agent.ensName;

                return (
                  <li key={agent.ensName} className="border-b border-neutral-900 py-4">
                    <button
                      type="button"
                      onClick={() => setSelectedInspector(agent)}
                      className="block w-full cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          title={isReady ? 'Ready' : 'Incomplete records'}
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            isReady ? 'bg-emerald-400' : 'bg-amber-400'
                          }`}
                        />
                        <span
                          className={`font-mono text-sm break-all transition-colors ${
                            isSelected ? 'text-neutral-50' : 'text-neutral-400 hover:text-neutral-200'
                          }`}
                        >
                          {agent.ensName}
                        </span>
                      </div>
                      <p className="mt-1.5 pl-3.5 text-xs leading-relaxed text-neutral-500 line-clamp-2">
                        {agent.context || 'Missing agent-context record'}
                      </p>
                    </button>
                    <div className="mt-2 flex items-center gap-4 pl-3.5">
                      <a
                        href={agent.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-neutral-600 hover:text-neutral-200 transition-colors"
                      >
                        ENS ↗
                      </a>
                      <button
                        type="button"
                        onClick={() => handleRemoveAgent(agent.ensName)}
                        className="text-xs text-neutral-600 hover:text-red-400 transition-colors cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* Router */}
          <section className={`lg:col-span-5 min-w-0 ${blockClass}`}>
            <h2 className={labelClass}>2 · Task</h2>

            <form onSubmit={handleRouteTask} className="mt-4">
              <textarea
                rows={5}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask a coding, documentation, or SQL question…"
                className="w-full resize-none border-b border-neutral-800 bg-transparent pb-3 text-base leading-relaxed text-neutral-100 placeholder:text-neutral-700 focus:border-neutral-500 focus:outline-none transition-colors"
              />

              <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {QUICK_PROMPTS.map((qp) => (
                    <button
                      key={qp.label}
                      type="button"
                      onClick={() => setPrompt(qp.text)}
                      className={linkButton}
                    >
                      {qp.label}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  disabled={routing || !prompt.trim()}
                  className="rounded-md bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-950 hover:bg-white disabled:opacity-30 disabled:cursor-default transition cursor-pointer"
                >
                  {routing ? 'Routing…' : 'Route task'}
                </button>
              </div>
            </form>

            {routeResult && (
              <div className="mt-12 space-y-10">
                {/* Trace */}
                <div>
                  <h3 className={labelClass}>Trace</h3>
                  <dl className="mt-4 space-y-3 text-sm">
                    <div className="flex gap-4">
                      <dt className="w-20 shrink-0 text-neutral-600">Resolved</dt>
                      <dd className="text-neutral-300">
                        {routeResult.trace.resolvedCount} agents from Sepolia
                      </dd>
                    </div>
                    <div className="flex gap-4">
                      <dt className="w-20 shrink-0 text-neutral-600">Selected</dt>
                      <dd className="min-w-0 text-neutral-300">
                        <span className="font-mono text-neutral-50 break-all">
                          {routeResult.trace.selectedAgent.ensName}
                        </span>
                        <span className="block mt-1 text-neutral-500">
                          {routeResult.trace.reason}
                        </span>
                      </dd>
                    </div>
                    <div className="flex gap-4">
                      <dt className="w-20 shrink-0 text-neutral-600">Endpoint</dt>
                      <dd className="min-w-0 font-mono text-xs text-neutral-400 break-all pt-0.5">
                        {routeResult.trace.calledEndpoint}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Answer */}
                <div>
                  <h3 className={labelClass}>Response</h3>
                  <div className="md-response prose prose-invert prose-neutral mt-4 max-w-none prose-headings:font-medium prose-headings:tracking-tight prose-a:text-neutral-100 prose-a:underline-offset-4 prose-strong:text-neutral-50 prose-hr:border-neutral-900">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      rehypePlugins={[rehypeHighlight]}
                      components={MARKDOWN_COMPONENTS}
                    >
                      {routeResult.answer}
                    </ReactMarkdown>
                  </div>
                </div>
              </div>
            )}

          </section>

          {/* Inspector */}
          <section className={`lg:col-span-3 min-w-0 ${blockClass}`}>
            <h2 className={labelClass}>3 · Inspector</h2>
            <p className="mt-2 text-xs text-neutral-600">
              Select an agent to view its live on-chain record.
            </p>
            {selectedInspector ? (
              <pre className="mt-4 max-h-[70vh] overflow-auto whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-neutral-400">
                {JSON.stringify(selectedInspector, null, 2)}
              </pre>
            ) : (
              <p className="mt-4 text-sm text-neutral-600">No agent selected.</p>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}