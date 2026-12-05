import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { resolveAgentFromENS } from './ens.js';
import { routePromptToAgent } from './router.js';
import specialistAgentsRouter from './agents.js';

const app = express();
app.use(cors());
app.use(express.json());

app.use('/agents', specialistAgentsRouter);

app.get('/', (req, res) => {
  res.json({ name: 'NameRoute API', status: 'running', health: '/api/health' });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', runtime: 'vercel-express' });
});

app.post('/api/resolve', async (req, res) => {
  try {
    const names = Array.isArray(req.body?.names) && req.body.names.length > 0
      ? req.body.names
      : (process.env.DEFAULT_AGENTS || '').split(',').map((s) => s.trim()).filter(Boolean);

    const resolved = await Promise.all(names.map(resolveAgentFromENS));
    res.json({ agents: resolved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/route', async (req, res) => {
  try {
    const { prompt, ensNames } = req.body || {};
    if (!prompt?.trim()) return res.status(400).json({ error: 'Prompt is required' });

    const names = Array.isArray(ensNames) && ensNames.length > 0
      ? ensNames
      : (process.env.DEFAULT_AGENTS || '').split(',').map((s) => s.trim()).filter(Boolean);

    // Step 1: Live ENS resolution from Sepolia
    const resolvedAgents = await Promise.all(names.map(resolveAgentFromENS));
    const validAgents = resolvedAgents.filter((a) => a.context && a.endpoint);

    if (validAgents.length === 0) {
      return res.status(400).json({
        error: 'No valid ENS agents found with both agent-context and agent-endpoint[a2a] records.',
        resolvedAgents,
      });
    }

    // Step 2: Router LLM picks the best agent from live ENS agent-context
    const decision = await routePromptToAgent(prompt, validAgents);
    const chosen =
      validAgents.find((a) => a.ensName === decision.selectedEnsName) || validAgents[0];

    // Step 3: Call the chosen agent's live URL from its ENS record
    const agentRes = await fetch(chosen.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
    });

    const rawBody = await agentRes.text();
    let agentData;
    try {
      agentData = JSON.parse(rawBody);
    } catch {
      agentData = { answer: rawBody };
    }

    if (!agentRes.ok) {
      return res.status(502).json({
        error: `Specialist agent at ${chosen.endpoint} returned HTTP ${agentRes.status}`,
        details: agentData,
      });
    }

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
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 4000;

if (!process.env.VERCEL) {
  app.listen(PORT, () => console.log(`NameRoute server running locally on port ${PORT}`));
}

export default app;