import express from 'express';
import { explainGeminiError, GEMINI_MODEL, getAI } from './llm.js';

const router = express.Router();

const SPECIALISTS = {
  code: {
    agent: 'Code Reviewer',
    system:
      'You are an expert JS/TS/React code reviewer. Be concise, point out bugs clearly, and provide fixed code.',
  },
  docs: {
    agent: 'Doc Summarizer',
    system:
      'You are a technical documentation summarizer. Return clear, structured bullet points.',
  },
  sql: {
    agent: 'SQL Helper',
    system:
      'You are a PostgreSQL/MySQL specialist. Provide clean SQL queries and brief optimization tips.',
  },
};

async function runSpecialist(systemPrompt, userPrompt) {
  const response = await getAI().models.generateContent({
    model: GEMINI_MODEL,
    contents: userPrompt,
    config: { systemInstruction: systemPrompt },
  });
  return response.text;
}

export async function runAgent(kind, prompt) {
  const spec = SPECIALISTS[kind];
  if (!spec) {
    const error = new Error(`Unknown specialist agent "${kind}".`);
    error.status = 404;
    error.appError = true;
    throw error;
  }
  if (!String(prompt || '').trim()) {
    const error = new Error('Prompt is required');
    error.status = 400;
    error.appError = true;
    throw error;
  }

  try {
    const answer = await runSpecialist(spec.system, prompt);
    return { agent: spec.agent, answer };
  } catch (err) {
    if (err.appError) throw err;
    const error = new Error(explainGeminiError(err));
    error.status = 502;
    throw error;
  }
}

function mount(kind) {
  router.post(`/${kind}`, async (req, res) => {
    try {
      const result = await runAgent(kind, req.body?.prompt);
      res.json(result);
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message });
    }
  });
}

mount('code');
mount('docs');
mount('sql');

export default router;
