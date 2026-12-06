import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import dns from 'node:dns/promises';
import net, { isIP } from 'node:net';
import { resolveAgentFromENS } from './ens.js';
import { routePromptToAgent } from './router.js';
import specialistAgentsRouter, { runAgent, runCustomAgent } from './agents.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '32kb' }));

app.use('/agents', specialistAgentsRouter);

const LOCAL_AGENT_PATHS = {
  '/agents/code': 'code',
  '/agents/docs': 'docs',
  '/agents/sql': 'sql',
};

// Used only when the DEFAULT_AGENTS env var is missing or empty.
const FALLBACK_AGENTS = [
  'code.nameroute.eth',
  'docs.nameroute.eth',
  'sql.nameroute.eth',
];

// Hosts that count as "this API" (built-in agents run in-process instead of over HTTP).
// Set PUBLIC_API_HOST in Vercel if you ever move the API to another domain.
const DEFAULT_PUBLIC_API_HOST = 'name-route-api.vercel.app';

function configuredNames() {
  const fromEnv = (process.env.DEFAULT_AGENTS || '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  return fromEnv.length > 0 ? fromEnv : FALLBACK_AGENTS;
}

function namesFromBody(value) {
  if (!Array.isArray(value)) return [];
  const cleaned = value.map((name) => String(name || '').trim().toLowerCase()).filter(Boolean);
  return [...new Set(cleaned)].slice(0, 12);
}

function resolveNames(value) {
  const fromBody = namesFromBody(value);
  return fromBody.length > 0 ? fromBody : configuredNames();
}

app.get('/', (req, res) => {
  res.json({ name: 'NameRoute API', status: 'running', health: '/api/health' });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    runtime: process.env.VERCEL ? 'vercel-express' : 'local',
    defaultAgentsSource: (process.env.DEFAULT_AGENTS || '').trim() ? 'env' : 'fallback',
    defaultAgents: configuredNames(),
  });
});

// ---------- Safe calling of agent endpoints ----------

const httpError = (status, message) => Object.assign(new Error(message), { status });

function isPrivateAddress(addr) {
  if (isIP(addr) === 4) {
    const [a, b] = addr.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const v6 = addr.toLowerCase();
  if (v6 === '::1' || v6 === '::') return true;
  if (v6.startsWith('fc') || v6.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(v6)) return true;
  if (v6.startsWith('::ffff:')) return true;
  return false;
}

async function assertPublicHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  let addrs;
  try {
    addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  } catch {
    throw httpError(502, `Could not resolve agent host "${host}".`);
  }
  if (addrs.length === 0 || addrs.some(({ address }) => isPrivateAddress(address))) {
    throw httpError(502, 'Agent endpoint host is not allowed.');
  }
}

async function readCapped(res, maxBytes = 256 * 1024) {
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw httpError(502, 'Specialist response too large.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function trustedHosts() {
  const hosts = [
    process.env.PUBLIC_API_HOST || DEFAULT_PUBLIC_API_HOST,
    process.env.VERCEL_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_BRANCH_URL,
  ];
  if (!process.env.VERCEL) {
    const port = process.env.PORT || 4000;
    hosts.push(`localhost:${port}`, `127.0.0.1:${port}`);
  }
  return new Set(
    hosts.filter(Boolean).map((h) => h.toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, ''))
  );
}

// Returns { data, executedVia } where executedVia is 'in-process', 'in-process-custom' or 'http'.
// `agent` is the resolved ENS agent ({ ensName, context, endpoint, ... }).
async function callChosenAgent(endpoint, prompt, agent) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw httpError(502, 'Agent endpoint is not a valid URL.');
  }

  const allowedProtocols = process.env.VERCEL ? ['https:'] : ['https:', 'http:'];
  if (!allowedProtocols.includes(url.protocol)) {
    throw httpError(502, 'Agent endpoint must be an https URL.');
  }

  const kind = LOCAL_AGENT_PATHS[url.pathname.replace(/\/$/, '') || '/'];

  // ENS records for agents hosted on this API point at this API. Calling that URL
  // over HTTP deadlocks a Vercel function (and fails deployment protection).
  // Run the handler directly and still report the on-chain URL in the trace.
  if (trustedHosts().has(url.host.toLowerCase())) {
    if (kind) {
      // Built-in specialist with its own dedicated prompt.
      return { data: await runAgent(kind, prompt), executedVia: 'in-process' };
    }
    // Any other path on this API: run a generic agent whose role comes from the
    // ENS agent-context record, so new agents work without a code change.
    return {
      data: await runCustomAgent(agent.ensName, agent.context, prompt),
      executedVia: 'in-process-custom',
    };
  }

  await assertPublicHost(url.hostname);

  let agentRes;
  try {
    agentRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
      redirect: 'error',
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw httpError(502, 'Could not reach the specialist agent (network error, timeout or redirect).');
  }

  const rawBody = await readCapped(agentRes);
  let agentData;
  try {
    agentData = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    agentData = { answer: rawBody };
  }

  if (!agentRes.ok) {
    throw httpError(
      502,
      String(agentData.error || `Specialist agent returned HTTP ${agentRes.status}`).slice(0, 300)
    );
  }
  return { data: agentData, executedVia: 'http' };
}

// ---------- API routes ----------

app.post('/api/resolve', async (req, res) => {
  try {
    const names = resolveNames(req.body?.names);
    if (names.length === 0) {
      return res.status(400).json({
        error: 'No ENS names to resolve. Add a .eth name or set DEFAULT_AGENTS.',
        agents: [],
      });
    }

    const resolved = await Promise.all(names.map(resolveAgentFromENS));
    res.json({ agents: resolved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/route', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: 'Prompt is required' });
    if (prompt.length > 8000) {
      return res.status(400).json({ error: 'Prompt is too long (max 8000 characters).' });
    }

    const names = resolveNames(req.body?.ensNames);
    if (names.length === 0) {
      return res.status(400).json({
        error: 'No ENS names to route against. Add a .eth name or set DEFAULT_AGENTS.',
      });
    }

    const tEns = Date.now();
    const resolvedAgents = await Promise.all(names.map(resolveAgentFromENS));
    const ensMs = Date.now() - tEns;
    const validAgents = resolvedAgents.filter((agent) => agent.context && agent.endpoint);

    if (validAgents.length === 0) {
      return res.status(400).json({
        error: 'No valid ENS agents found with both agent-context and agent-endpoint[a2a] records.',
        resolvedAgents,
      });
    }

    const tRouter = Date.now();
    const decision = await routePromptToAgent(prompt, validAgents);
    const routerMs = Date.now() - tRouter;
    const selectedName = String(decision.selectedEnsName || '').trim().toLowerCase();
    const chosen = validAgents.find((agent) => agent.ensName === selectedName) || validAgents[0];

    const tAgent = Date.now();
    const { data: agentData, executedVia } = await callChosenAgent(chosen.endpoint, prompt, chosen);
    const agentMs = Date.now() - tAgent;

    const answer =
      typeof agentData.answer === 'string' && agentData.answer.trim()
        ? agentData.answer
        : JSON.stringify(agentData, null, 2);

    res.json({
      trace: {
        resolvedCount: validAgents.length,
        selectedAgent: chosen,
        reason: decision.reason,
        calledEndpoint: chosen.endpoint,
        executedVia,
        timings: { ensMs, routerMs, agentMs },
      },
      answer,
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 4000;

if (!process.env.VERCEL) {
  app.listen(PORT, () => console.log(`NameRoute server running locally on port ${PORT}`));
}

export default app;