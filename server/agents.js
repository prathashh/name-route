import express from 'express';
import { GoogleGenAI } from '@google/genai';

const router = express.Router();
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function runSpecialist(systemPrompt, userPrompt) {
  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: userPrompt,
    config: { systemInstruction: systemPrompt },
  });
  return response.text;
}

router.post('/code', async (req, res) => {
  try {
    if (!req.body.prompt) return res.status(400).json({ error: 'Prompt is required' });
    const answer = await runSpecialist(
      'You are an expert JS/TS/React code reviewer. Be concise, point out bugs clearly, and provide fixed code.',
      req.body.prompt
    );
    res.json({ agent: 'Code Reviewer', answer });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/docs', async (req, res) => {
  try {
    if (!req.body.prompt) return res.status(400).json({ error: 'Prompt is required' });
    const answer = await runSpecialist(
      'You are a technical documentation summarizer. Return clear, structured bullet points.',
      req.body.prompt
    );
    res.json({ agent: 'Doc Summarizer', answer });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/sql', async (req, res) => {
  try {
    if (!req.body.prompt) return res.status(400).json({ error: 'Prompt is required' });
    const answer = await runSpecialist(
      'You are a PostgreSQL/MySQL specialist. Provide clean SQL queries and brief optimization tips.',
      req.body.prompt
    );
    res.json({ agent: 'SQL Helper', answer });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;