import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export async function routePromptToAgent(prompt, agents) {
  const agentListText = agents
    .map((a) => `- ENS Name: ${a.ensName}\n  Context: ${a.context}`)
    .join('\n');

  const systemInstruction = `You are NameRoute, an AI task router.
Given a user prompt and a list of available AI agents resolved live from ENS, pick the single best agent.
Respond ONLY with valid JSON in this exact format:
{ "selectedEnsName": "exact.ens.name", "reason": "one short sentence explaining why" }`;

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: `Available Agents:\n${agentListText}\n\nUser Prompt: ${prompt}`,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
    },
  });

  const rawText = (response.text || '').trim().replace(/^```json\s*|\s*```$/g, '');
  try {
    return JSON.parse(rawText);
  } catch {
    return {
      selectedEnsName: agents[0].ensName,
      reason: 'Fallback selection after non-JSON router response.',
    };
  }
}