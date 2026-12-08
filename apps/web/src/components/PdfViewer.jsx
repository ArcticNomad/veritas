import { useEffect, useRef, useState } from 'react';
import { Loader2, ZoomIn, ZoomOut, AlertTriangle } from 'lucide-react';
import * as pdfjs from 'pdfjs-dist/build/pdf.min.mjs';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/**
 * Renders a PDF onto <canvas> elements inside the page.
 * Used in the exam room instead of the browser's PDF plugin, which has download/print buttons and can
 * trigger a "save file" prompt — that kicks the student out of full-screen and raises a false flag.
 * No toolbar, no download, no text selection.
 */
export default function PdfViewer({ url, className = '' }) {
  const wrap = useRef(null);
  const pagesRef = useRef(null);
  const [doc, setDoc] = useState(null);
  const [err, setErr] = useState('');
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let task;
    setDoc(null);
    setErr('');
    (async () => {
      try {
        const res = await fetch(url, { credentials: 'include' });
        if (!res.ok) throw new Error(res.status === 403 ? 'The question paper is only available during your attempt.' : 'Could not load the question paper.');
        const data = new Uint8Array(await res.arrayBuffer());
        task = pdfjs.getDocument({ data, isEvalSupported: false });
        const d = await task.promise;
        if (!cancelled) setDoc(d);
      } catch (e) {
        if (!cancelled) setErr(e.message || 'Could not load the question paper.');
      }
    })();
    return () => { cancelled = true; task?.destroy?.(); };
  }, [url]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!doc || !width || !pagesRef.current) return undefined;
    let cancelled = false;
    const host = pagesRef.current;
    host.innerHTML = '';
    (async () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      for (let n = 1; n <= doc.numPages && !cancelled; n++) {
        const page = await doc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const cssW = Math.max(200, (width - 32) * zoom);
        const vp = page.getViewport({ scale: (cssW / base.width) * dpr });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        canvas.style.width = `${Math.floor(cssW)}px`;
        canvas.className = 'mx-auto mb-4 block bg-white shadow-md ring-1 ring-black/5';
        canvas.setAttribute('aria-label', `Page ${n}`);
        host.appendChild(canvas);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, canvas }).promise;
      }
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [doc, width, zoom]);

  return (
    <div ref={wrap} className={`relative h-full overflow-auto bg-stone-200 ${className}`} onContextMenu={(e) => e.preventDefault()}>
      <div className="sticky top-2 z-10 ml-auto mr-2 flex w-fit items-center gap-1 rounded-lg bg-white/90 p-1 shadow ring-1 ring-black/5">
        <button type="button" className="btn-ghost btn-sm" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} title="Zoom out" aria-label="Zoom out"><ZoomOut className="size-4" /></button>
        <span className="w-10 text-center text-xs font-semibold tabular-nums">{Math.round(zoom * 100)}%</span>
        <button type="button" className="btn-ghost btn-sm" onClick={() => setZoom((z) => Math.min(3, z + 0.25))} title="Zoom in" aria-label="Zoom in"><ZoomIn className="size-4" /></button>
      </div>
      {!doc && !err && <div className="grid h-64 place-items-center text-stone-500"><Loader2 className="size-6 animate-spin" /></div>}
      {err && <div className="m-6 flex gap-2 rounded-xl bg-amber-50 p-4 text-sm text-amber-900"><AlertTriangle className="size-4 shrink-0" /> {err}</div>}
      <div ref={pagesRef} className="px-4 pb-4 pt-1" />
    </div>
  );
}
