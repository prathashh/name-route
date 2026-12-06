import { useStreamedText } from '../hooks/useStreamedText';
import StreamingMarkdown from './StreamingMarkdown';

const prefersReducedMotion =
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The agent's answer, revealed progressively as formatted Markdown. */
export default function AgentResponse({ answer, className = '' }) {
  const { text, done, skip } = useStreamedText(answer ?? '', { enabled: !prefersReducedMotion });

  return (
    <div className={className}>
      <StreamingMarkdown content={text} streaming={!done} />
      {!done && (
        <button
          type="button"
          onClick={skip}
          className="mt-3 cursor-pointer text-xs text-neutral-500 transition-colors hover:text-neutral-100"
        >
          Skip
        </button>
      )}
    </div>
  );
}