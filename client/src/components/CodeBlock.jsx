import { useEffect, useMemo, useRef, useState } from 'react';
import { highlightCode } from '../lib/highlight';

const LANGUAGE_LABELS = {
  js: 'JavaScript',
  javascript: 'JavaScript',
  jsx: 'JSX',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  tsx: 'TSX',
  py: 'Python',
  python: 'Python',
  sql: 'SQL',
  sh: 'Shell',
  bash: 'Bash',
  shell: 'Shell',
  json: 'JSON',
  html: 'HTML',
  xml: 'XML',
  css: 'CSS',
  yml: 'YAML',
  yaml: 'YAML',
  md: 'Markdown',
  markdown: 'Markdown',
  go: 'Go',
  rs: 'Rust',
  rust: 'Rust',
  java: 'Java',
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  php: 'PHP',
  ruby: 'Ruby',
  diff: 'Diff',
};

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* fall through to the legacy path (e.g. non-secure contexts) */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/**
 * Reusable code block with syntax highlighting, a copy button, and a blinking
 * caret while `streaming` is true. Works standalone or inside Markdown.
 *
 * Props
 * - code:      the source text (may grow while streaming)
 * - language:  fence info string, e.g. "js", "python", "sql" (optional)
 * - streaming: show the caret at the end of the code
 * - className: extra classes for the outer wrapper
 */
export default function CodeBlock({ code, language, streaming = false, className = '' }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);

  const html = useMemo(() => highlightCode(code, language), [code, language]);
  const label = LANGUAGE_LABELS[language?.toLowerCase()] ?? language ?? 'Code';

  useEffect(() => () => clearTimeout(timer.current), []);

  async function handleCopy() {
    if (await copyText(code)) {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <div
      role="group"
      aria-label={`${label} code`}
      className={`not-prose my-5 overflow-hidden rounded-xl border border-neutral-800 bg-[#0d0d0d] ${className}`}
    >
      <div className="flex items-center justify-between border-b border-neutral-900 bg-neutral-900/60 px-4 py-2">
        <span className="font-mono text-xs text-neutral-500">{label}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex cursor-pointer items-center gap-1.5 text-xs text-neutral-500 transition-colors hover:text-neutral-100"
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          <span aria-live="polite">{copied ? 'Copied' : 'Copy code'}</span>
        </button>
      </div>

      <pre className="m-0 overflow-x-auto p-4 font-mono text-[13px] leading-6 text-neutral-300">
        {html ? <code dangerouslySetInnerHTML={{ __html: html }} /> : <code>{code}</code>}
        {streaming && <span className="stream-caret" aria-hidden="true" />}
      </pre>
    </div>
  );
}
