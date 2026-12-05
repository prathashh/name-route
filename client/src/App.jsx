import { useEffect, useState } from 'react';

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/$/, '');
const PRODUCTION_POINTS_AT_LOCAL =
  import.meta.env.PROD && /localhost|127\.0\.0\.1/.test(API_URL);
const STORAGE_KEY = 'nameroute_ens_agents_v1';

const QUICK_PROMPTS = [
  {
    label: 'JS Bug',
    text: 'Why does my React useEffect run infinitely when I pass an object literal in the dependency array, and how do I fix it?',
  },
  {
    label: 'Summarize Spec',
    text: 'Summarize how ENSIP-26 text records let decentralized AI agents advertise capabilities and A2A endpoints without a central registry.',
  },
  {
    label: 'Write SQL',
    text: 'Write an optimized PostgreSQL query to find the top 5 customers by total order value in the last 30 days, excluding refunded orders.',
  },
];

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
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/80 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <span>🧭</span> NameRoute
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              ENSv2 + ENSIP-26 • Sepolia Live
            </span>
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            DNS-powered AI agent router resolving skills &amp; endpoints directly from Ethereum Sepolia.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => fetchAgents(ensNames)}
            disabled={loadingDirectory}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 transition cursor-pointer"
          >
            {loadingDirectory ? 'Resolving Sepolia...' : '↻ Refresh from Sepolia'}
          </button>
          <button
            onClick={handleResetDefaults}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
          >
            Reset Defaults
          </button>
        </div>
      </header>

      {PRODUCTION_POINTS_AT_LOCAL && (
        <div className="mx-6 mt-4 p-3 rounded-lg bg-amber-950/60 border border-amber-700/60 text-amber-100 text-sm">
          This production build is still calling {API_URL}. Set VITE_API_URL to the deployed API
          (no trailing slash) and redeploy the client.
        </div>
      )}

      {error && (
        <div className="mx-6 mt-4 p-3 rounded-lg bg-red-950/60 border border-red-700/60 text-red-200 text-sm">
          {error}
        </div>
      )}

      {/* 3-Panel Main Layout */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-6">
        {/* LEFT PANEL: Live ENS Agent Directory */}
        <section className="lg:col-span-4 bg-slate-900/60 border border-slate-800 rounded-xl p-4 flex flex-col gap-4">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              1. Live ENS Agent Directory ({agents.length})
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Zero hardcoded URLs. Add any Sepolia <code>.eth</code> agent below.
            </p>
          </div>

          <form onSubmit={handleAddAgent} className="flex gap-2">
            <input
              type="text"
              value={newEnsInput}
              onChange={(e) => setNewEnsInput(e.target.value)}
              placeholder="agent.yourname.eth"
              className="flex-1 px-3 py-2 text-sm rounded-lg bg-slate-950 border border-slate-700 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              className="px-3 py-2 text-sm font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 transition cursor-pointer"
            >
              + Add
            </button>
          </form>

          <div className="space-y-3 overflow-y-auto max-h-[65vh] pr-1">
            {!loadingDirectory && agents.length === 0 && (
              <p className="text-xs text-slate-400">
                No agents yet. Add a Sepolia .eth name, or set DEFAULT_AGENTS on the API and refresh.
              </p>
            )}
            {agents.map((agent) => {
              const isReady = Boolean(agent.context && agent.endpoint);
              const isSelected = selectedInspector?.ensName === agent.ensName;

              return (
                <div
                  key={agent.ensName}
                  onClick={() => setSelectedInspector(agent)}
                  className={`p-3 rounded-lg border transition cursor-pointer ${
                    isSelected
                      ? 'bg-indigo-950/40 border-indigo-500'
                      : 'bg-slate-950/70 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-indigo-300 break-all">
                      {agent.ensName}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full shrink-0 font-medium ${
                        isReady
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                      }`}
                    >
                      {isReady ? 'Ready' : 'Incomplete'}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300 mt-2 line-clamp-3">
                    {agent.context || 'Missing agent-context text record'}
                  </p>

                  <p className="text-[11px] font-mono text-slate-400 mt-2 truncate">
                    {agent.endpoint || 'Missing agent-endpoint[a2a] record'}
                  </p>

                  <div className="mt-3 flex items-center justify-between text-xs">
                    <a
                      href={agent.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="text-indigo-400 hover:underline"
                    >
                      View on ENS ↗
                    </a>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveAgent(agent.ensName);
                      }}
                      className="text-slate-500 hover:text-red-400 cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* CENTER PANEL: Task Chat & Routing Trace */}
        <section className="lg:col-span-5 bg-slate-900/60 border border-slate-800 rounded-xl p-4 flex flex-col gap-4">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              2. Prompt Router &amp; Live Execution
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              NameRoute reads live Sepolia records, picks the best specialist, and calls its ENS endpoint.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp.label}
                type="button"
                onClick={() => setPrompt(qp.text)}
                className="px-2.5 py-1 text-xs rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
              >
                ⚡ {qp.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleRouteTask} className="flex flex-col gap-2">
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask a coding, documentation, or SQL question..."
              className="w-full p-3 text-sm rounded-lg bg-slate-950 border border-slate-700 focus:outline-none focus:border-indigo-500 resize-none"
            />
            <button
              type="submit"
              disabled={routing || !prompt.trim()}
              className="py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 font-semibold text-sm transition cursor-pointer"
            >
              {routing ? 'Resolving ENS & Routing Task...' : 'Route Task →'}
            </button>
          </form>

          {routeResult && (
            <div className="space-y-4 overflow-y-auto max-h-[48vh] pr-1">
              {/* 3-Step Trace Card */}
              <div className="p-3.5 rounded-lg bg-slate-950 border border-emerald-500/40 space-y-2 text-xs">
                <div className="font-semibold text-emerald-400 uppercase tracking-wider">
                  Live Routing Trace
                </div>
                <div className="flex gap-2">
                  <span className="text-emerald-400 font-bold">1.</span>
                  <span>
                    Resolved <strong>{routeResult.trace.resolvedCount}</strong> valid agents live from Ethereum Sepolia.
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="text-emerald-400 font-bold">2.</span>
                  <span>
                    Router selected{' '}
                    <strong className="font-mono text-indigo-300">
                      {routeResult.trace.selectedAgent.ensName}
                    </strong>{' '}
                    — &ldquo;{routeResult.trace.reason}&rdquo;
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="text-emerald-400 font-bold">3.</span>
                  <span className="break-all">
                    Called live ENS endpoint:{' '}
                    <code className="text-amber-300">{routeResult.trace.calledEndpoint}</code>
                  </span>
                </div>
              </div>

              {/* Specialist Answer Card */}
              <div className="p-4 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                  Specialist Agent Response
                </div>
                <div className="text-sm text-slate-100 whitespace-pre-wrap leading-relaxed">
                  {routeResult.answer}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT PANEL: Raw On-Chain ENS Inspector */}
        <section className="lg:col-span-3 bg-slate-900/60 border border-slate-800 rounded-xl p-4 flex flex-col gap-3">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              3. Raw On-Chain ENS Inspector
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Click any agent card to inspect its live Sepolia payload.
            </p>
          </div>

          {selectedInspector ? (
            <pre className="flex-1 p-3 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-emerald-300 overflow-auto max-h-[68vh] whitespace-pre-wrap break-all">
              {JSON.stringify(selectedInspector, null, 2)}
            </pre>
          ) : (
            <div className="text-xs text-slate-500">No agent selected.</div>
          )}
        </section>
      </main>
    </div>
  );
}