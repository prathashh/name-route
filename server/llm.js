import { GoogleGenAI } from '@google/genai';

export const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';

export function getAI() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const error = new Error('GEMINI_API_KEY is not configured on the server.');
    error.status = 500;
    error.appError = true;
    throw error;
  }
  return new GoogleGenAI({ apiKey });
}

export function explainGeminiError(err) {
  const raw = err?.message || 'Gemini request failed';
  try {
    const parsed = JSON.parse(raw);
    return parsed.error?.message || raw;
  } catch {
    return raw;
  }
}
