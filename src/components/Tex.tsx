import katex from 'katex';
import { useMemo } from 'react';

export default function Tex({ children, block = false }: { children: string; block?: boolean }) {
  const html = useMemo(
    () => katex.renderToString(children, { displayMode: block, throwOnError: false, strict: false }),
    [children, block],
  );
  return block ? <div className="formula" dangerouslySetInnerHTML={{ __html: html }} /> : <span dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Format a number for KaTeX substitution. */
export const n = (v: number, p = 3) => {
  if (!Number.isFinite(v)) return v > 0 ? '\\infty' : '-\\infty';
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e5)) {
    const [m, e] = v.toExponential(p - 1).split('e');
    return `${m}\\times10^{${Number(e)}}`;
  }
  return v.toFixed(p);
};
export const nv = (x: number[], p = 3) => `\\begin{pmatrix}${x.map((v) => n(v, p)).join('\\\\')}\\end{pmatrix}`;
export const nr = (x: number[], p = 3) => `(${x.map((v) => n(v, p)).join(',\\,')})`;
