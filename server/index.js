import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { resolveAgentFromENS } from './ens.js';
import { routePromptToAgent } from './router.js';
import specialistAgentsRouter, { runAgent } from './agents.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '32kb' }));

app.use('/agents', specialistAgentsRouter);

const LOCAL_AGENT_PATHS = {
  '/agents/code': 'code',
  '/agents/docs': 'docs',
  '/agents/sql': 'sql',
};

app.get('/', (req, res) => {
  res.json({ name: 'NameRoute API', status: 'running', health: '/api/health' });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    runtime: 'vercel-express',
    defaultAgentsSource: (process.env.DEFAULT_AGENTS || '').trim() ? 'env' : 'fallback',
    defaultAgents: configuredNames(),
  });
});

// Used only when the DEFAULT_AGENTS env var is missing or empty.
const FALLBACK_AGENTS = [
  'code.nameroute.eth',
  'docs.nameroute.eth',
  'sql.nameroute.eth',
];

function configuredNames() {
  const fromEnv = (process.env.DEFAULT_AGENTS || '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  return fromEnv.length > 0 ? fromEnv : FALLBACK_AGENTS;
}

function namesFromBody(value) {
  if (!Array.isArray(value)) return [];
  return value.map((name) => String(name || '').trim()).filter(Boolean).slice(0, 12);
}

function resolveNames(value) {
  const fromBody = namesFromBody(value);
  return fromBody.length > 0 ? fromBody : configuredNames();
}

function isBlockedTarget(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }

  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;

  const a = Number(match[1]);
  const b = Number(match[2]);
  if ([a, b, Number(match[3]), Number(match[4])].some((part) => part > 255)) return true;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function requestHosts(req) {
  const forwarded = req.headers['x-forwarded-host'];
  const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const fromEnv = [
    process.env.VERCEL_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_BRANCH_URL,
  ];

  return [rawForwarded, req.headers.host, ...fromEnv]
    .filter(Boolean)
    .map((host) => String(host).split(',')[0].trim().toLowerCase().replace(/^https?:\/\//, ''));
}

async function callChosenAgent(endpoint, prompt, req) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    const error = new Error(`Agent endpoint is not a valid URL: ${endpoint}`);
    error.status = 502;
    throw error;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    const error = new Error('Agent endpoint must be an http or https URL.');
    error.status = 502;
    throw error;
  }

  const kind = LOCAL_AGENT_PATHS[url.pathname.replace(/\/$/, '') || '/'];
  const hosts = new Set(requestHosts(req));
  const sameDeployment = hosts.has(url.host.toLowerCase()) || hosts.has(url.hostname.toLowerCase());

  if (!sameDeployment && isBlockedTarget(url.hostname)) {
    const error = new Error('Agent endpoint host is not allowed.');
    error.status = 502;
    throw error;
  }

  // ENS records for the built-in specialists point at this API. Calling that URL
  // over HTTP deadlocks a Vercel function (and fails deployment protection).
  // Run the handler directly and still report the on-chain URL in the trace.
  if (kind && sameDeployment) {
    return runAgent(kind, prompt);
  }

  const agentRes = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
    signal: AbortSignal.timeout(45_000),
  });

  const rawBody = await agentRes.text();
  let agentData;
  try {
    agentData = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    agentData = { answer: rawBody };
  }

  if (!agentRes.ok) {
    const error = new Error(
      agentData.error || `Specialist agent at ${endpoint} returned HTTP ${agentRes.status}`
    );
    error.status = 502;
    throw error;
  }

  return agentData;
}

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

    const resolvedAgents = await Promise.all(names.map(resolveAgentFromENS));
    const validAgents = resolvedAgents.filter((agent) => agent.context && agent.endpoint);

    if (validAgents.length === 0) {
      return res.status(400).json({
        error: 'No valid ENS agents found with both agent-context and agent-endpoint[a2a] records.',
        resolvedAgents,
      });
    }

    const decision = await routePromptToAgent(prompt, validAgents);
    const selectedName = String(decision.selectedEnsName || '').trim().toLowerCase();
    const chosen = validAgents.find((agent) => agent.ensName === selectedName) || validAgents[0];
    const agentData = await callChosenAgent(chosen.endpoint, prompt, req);

    res.json({
      trace: {
        resolvedCount: validAgents.length,
        selectedAgent: chosen,
        reason: decision.reason,
        calledEndpoint: chosen.endpoint,
      },
      answer: agentData.answer || JSON.stringify(agentData),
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
