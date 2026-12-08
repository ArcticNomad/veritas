import { Fragment, useMemo } from 'react';
import katex from 'katex';
import { apiUrl } from '../lib/api.js';

/**
 * Question text with maths, code and images — a deliberately small, safe subset:
 *   $x^2$  or \(x^2\)          inline LaTeX (KaTeX)
 *   $$\int f$$ or \[ ... \]    display LaTeX
 *   `code`                     inline code
 *   ```python ... ```          code block
 *   ![caption](veritas-img:ID) uploaded image
 *   \$                         a literal dollar sign
 * Everything else is plain text (no HTML is ever interpreted).
 */

const KATEX_OPTS = { throwOnError: false, output: 'html', trust: false, strict: 'ignore', maxSize: 40, maxExpand: 500 };

function math(src, display) {
  try {
    return katex.renderToString(src, { ...KATEX_OPTS, displayMode: display });
  } catch {
    return null;
  }
}

const BLOCK = /```([\w+#-]*)[ \t]*\n?([\s\S]*?)```|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g;
// inline $..$: no space just inside the delimiters and no digit right after the closing $ (so "$5 and $10" stays text)
const INLINE = /\\\$|(?<!\\)\$(?=\S)((?:[^$\n\\]|\\.)+?)(?<=\S)\$(?!\d)|\\\((.+?)\\\)|`([^`\n]+)`|!\[([^\]\n]*)\]\((veritas-img:[a-f0-9]{32}\.(?:png|jpg|webp|gif))\)/g;

export function parseRich(text) {
  const out = [];
  const src = String(text ?? '');
  let last = 0;
  for (const m of src.matchAll(BLOCK)) {
    if (m.index > last) out.push(...parseInline(src.slice(last, m.index)));
    if (m[2] !== undefined) out.push({ t: 'code', lang: m[1], v: m[2].replace(/\n$/, '') });
    else out.push({ t: 'math', display: true, v: (m[3] ?? m[4]).trim() });
    last = m.index + m[0].length;
  }
  if (last < src.length) out.push(...parseInline(src.slice(last)));
  return out;
}

function parseInline(s) {
  const out = [];
  let last = 0;
  let buf = '';
  for (const m of s.matchAll(INLINE)) {
    buf += s.slice(last, m.index);
    last = m.index + m[0].length;
    if (m[0] === '\\$') { buf += '$'; continue; }
    if (buf) { out.push({ t: 'text', v: buf }); buf = ''; }
    if (m[1] !== undefined || m[2] !== undefined) out.push({ t: 'math', display: false, v: m[1] ?? m[2] });
    else if (m[3] !== undefined) out.push({ t: 'icode', v: m[3] });
    else out.push({ t: 'img', alt: m[4], ref: m[5] });
  }
  buf += s.slice(last);
  if (buf) out.push({ t: 'text', v: buf });
  return out;
}

export const imageUrl = (ref) => apiUrl(`/files/images/${ref.replace(/^veritas-img:/, '')}`);

export default function RichText({ text, className = '', inline = false }) {
  const parts = useMemo(() => parseRich(text), [text]);
  const Tag = inline ? 'span' : 'div';
  return (
    <Tag className={`rich ${inline ? '' : 'whitespace-pre-wrap'} ${className}`}>
      {parts.map((p, i) => {
        if (p.t === 'text') return <Fragment key={i}>{p.v}</Fragment>;
        if (p.t === 'icode') return <code key={i} className="rounded bg-paper-2 px-1 py-0.5 font-mono text-[0.9em]">{p.v}</code>;
        if (p.t === 'code') {
          return (
            <pre key={i} className="my-2 overflow-x-auto whitespace-pre rounded-xl bg-ink-900 p-3 font-mono text-[13px] leading-relaxed text-stone-100">
              {p.lang && <div className="mb-1 text-[10px] uppercase tracking-wider text-stone-400">{p.lang}</div>}
              <code>{p.v}</code>
            </pre>
          );
        }
        if (p.t === 'img') {
          return (
            <span key={i} className={inline ? 'inline-block align-middle' : 'my-2 block'}>
              <img src={imageUrl(p.ref)} alt={p.alt || 'Figure'} className={`max-w-full rounded-lg ring-1 ring-line ${inline ? 'max-h-24' : 'max-h-[28rem]'}`} loading="lazy" />
              {!inline && p.alt && <span className="mt-1 block text-xs text-stone-500">{p.alt}</span>}
            </span>
          );
        }
        const html = math(p.v, p.display);
        if (html == null) return <code key={i}>{p.v}</code>;
        // KaTeX escapes its input and `trust: false` disables \href/\url/\htmlClass etc.
        return p.display
          ? <span key={i} className="my-2 block overflow-x-auto" dangerouslySetInnerHTML={{ __html: html }} />
          : <span key={i} dangerouslySetInnerHTML={{ __html: html }} />;
      })}
    </Tag>
  );
}
