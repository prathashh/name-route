import { useEffect, useState } from 'react';

/**
 * Reveals `text` progressively, like tokens arriving from a model.
 * Use it when the full answer is already in hand (non-streaming API).
 * With a real streaming API, skip this hook and pass the accumulated text
 * straight to <StreamingMarkdown streaming />.
 *
 * Long answers speed up so reveal never takes more than `maxDurationMs`.
 */
export function useStreamedText(
  text,
  { enabled = true, charsPerSecond = 700, maxDurationMs = 6000 } = {},
) {
  const [skippedFor, setSkippedFor] = useState(null);
  const [progress, setProgress] = useState({ text, count: 0 });

  const active = enabled && text.length > 0 && skippedFor !== text;
  const count = progress.text === text ? progress.count : 0;

  useEffect(() => {
    if (!active) return undefined;

    const rate = Math.max(charsPerSecond, text.length / (maxDurationMs / 1000));
    let start = null;
    let frame;

    const tick = (now) => {
      if (start === null) start = now;
      const next = Math.min(text.length, Math.floor(((now - start) / 1000) * rate));
      setProgress((prev) => (prev.text === text && prev.count === next ? prev : { text, count: next }));
      if (next < text.length) frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, text, charsPerSecond, maxDurationMs]);

  return {
    text: active ? text.slice(0, count) : text,
    done: !active || count >= text.length,
    skip: () => setSkippedFor(text),
  };
}