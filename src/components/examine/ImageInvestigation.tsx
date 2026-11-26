import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { imageUrl, imageReceipt, revealImageExplanation, type AttemptOrder } from '../../clinical/investigationApi';

const disclosure = 'AI-generated educational illustration, not a real patient study.';
export function ImageInvestigation({ attemptId, order, onOrder, learningOnly = false }: { attemptId: string; order: AttemptOrder; onOrder: (order: AttemptOrder) => void; learningOnly?: boolean }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [learning, setLearning] = useState('');
  const requestId = useRef<string>();
  const controller = useRef<AbortController>();
  const callback = useRef(onOrder);
  callback.current = onOrder;
  const token = order.image?.deliveryToken;
  const orderId = order.orderId;
  useEffect(() => {
    const abort = new AbortController(); controller.current = abort;
    let objectUrl = '';
    setReady(false); setUrl(''); setError(''); setLearning('');
    async function load() {
      try {
        const response = await fetch(imageUrl(attemptId, orderId), { credentials: 'include', cache: 'no-store', signal: abort.signal });
        if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw new Error('Image unavailable.');
        const blob = await response.blob();
        if (!blob.size || blob.size > 8 * 1024 * 1024) throw new Error('Image unavailable.');
        objectUrl = URL.createObjectURL(blob);
        if (!abort.signal.aborted) setUrl(objectUrl);
      } catch {
        if (!abort.signal.aborted) {
          setError('Image could not be loaded. Requesting the free written fallback.');
          try { callback.current(await imageReceipt(attemptId, orderId, token!, 'load-failed', abort.signal)); }
          catch { if (!abort.signal.aborted) setError('Image and written fallback could not be retrieved. Retry loading this report. No new assistance was charged.'); }
        }
      }
    }
    if (started) void load();
    return () => { abort.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [attemptId, orderId, token, started]);

  async function acknowledgeImage(image: HTMLImageElement) {
    try {
      await image.decode();
      const updated = await imageReceipt(attemptId, orderId, token!, 'ready', controller.current?.signal);
      if (!controller.current?.signal.aborted) { callback.current(updated); setReady(true); }
    } catch { await fallback('decode-failed'); }
  }
  async function fallback(state: 'decode-failed' | 'inaccessible') {
    try {
      const updated = await imageReceipt(attemptId, orderId, token!, state, controller.current?.signal);
      if (!controller.current?.signal.aborted) callback.current(updated);
    } catch { if (!controller.current?.signal.aborted) setError('Written fallback could not be retrieved. Retry loading the report. No new assistance was charged.'); }
  }
  async function reveal() {
    setConfirm(false); setBusy(true); setError('');
    requestId.current = order.image?.pendingRequestId ?? requestId.current ?? crypto.randomUUID();
    try {
      const reply = await revealImageExplanation(attemptId, orderId, requestId.current, controller.current?.signal);
      if (!controller.current?.signal.aborted) {
        if (reply.order) callback.current(reply.order);
        if (reply.explanation) setLearning(reply.explanation);
      }
    } catch { if (!controller.current?.signal.aborted) setError('Explanation delivery is unresolved. Resume the same explanation before completing the encounter.'); }
    finally { if (!controller.current?.signal.aborted) setBusy(false); }
  }
  const revealed = order.image?.explanationRevealed || !!learning;
  return <section className="investigation-image" aria-label="Synthetic investigation illustration">
    <p>{disclosure}</p>
    {!learningOnly && <p>Image assistance: {order.image?.explanationCount ?? 0} distinct investigations; deduction {order.image?.deduction ?? 0}/3 points.{order.image?.deduction === 3 && ' The 3-point cap has been reached. Further distinct explanations are recorded without any additional deduction.'}</p>}
    {!started && <div>
      <button type="button" onClick={() => setStarted(true)}>Open illustration (free)</button>
      {(learningOnly || order.image?.deliveryState !== 'ready') && !order.image?.pendingRequestId && <button type="button" onClick={() => void fallback('inaccessible')}>I cannot access this image — use accessible written report (free)</button>}
      <p>Choose the accessible written report before opening if you cannot use an illustration. Viewing an image is free; its explanation uses the assistance policy.</p>
    </div>}
    {started && !url && !error && <p role="status">Loading the ordered illustration…</p>}
    {url && <><img src={url} alt="Synthetic investigation illustration. Interpretation available by explicit request." onLoad={(event) => void acknowledgeImage(event.currentTarget)} onError={() => void fallback('decode-failed')} />
      <button type="button" onClick={() => setZoomed(true)}>Enlarge image (free)</button></>}
    {zoomed && url && <ImageViewer url={url} onClose={() => setZoomed(false)} />}
    {!revealed && <>
      <button type="button" disabled={(!ready && !order.image?.pendingRequestId && !requestId.current) || busy} onClick={() => learningOnly || order.image?.pendingRequestId || requestId.current ? void reveal() : setConfirm(true)}>
        {busy ? 'Reconciling explanation…' : learningOnly ? 'Show image explanation (free learning review)' : order.image?.pendingRequestId || requestId.current ? 'Resume pending explanation' : 'Show image explanation (-0.5 points)'}
      </button>
    </>}
    {confirm && <div role="group" aria-label="Confirm image assistance" className="image-confirm">
      <p>This explanation costs 0.5 raw points for this investigation, once only. The encounter-wide deduction is capped at 3 points out of 85. At the cap, further assistance is recorded with no additional deduction. After evaluation it is free for learning.</p>
      <button type="button" onClick={() => void reveal()}>Confirm explanation</button>
      <button type="button" onClick={() => setConfirm(false)}>Cancel</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    {revealed && <div className="investigation-report">{learning || order.resultSnapshot?.resultText}</div>}
  </section>;
}

/** Native modal focus, explicit gestures and keyboard controls. No diagnostic alt text. */
function ImageViewer({ url, onClose }: { url: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const distance = useRef(0);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const node = viewport.current;
    if (!node) return;
    const measure = () => setBounds({ width: node.clientWidth, height: node.clientHeight });
    const observer = new ResizeObserver(measure); observer.observe(node); measure();
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const marker = crypto.randomUUID();
    history.pushState({ ...history.state, medsimImageViewer: marker }, '', location.href);
    dialog.current?.showModal();
    const back = () => close.current();
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close.current(); }
      if (event.key === '+' || event.key === '=') { event.preventDefault(); setScale((s) => Math.min(4, s + .25)); }
      if (event.key === '-') { event.preventDefault(); setScale((s) => Math.max(1, s - .25)); }
      const moves: Record<string, [number, number]> = { ArrowLeft: [-30, 0], ArrowRight: [30, 0], ArrowUp: [0, -30], ArrowDown: [0, 30] };
      if (moves[event.key]) { event.preventDefault(); const [x, y] = moves[event.key]; setPan((p) => ({ x: p.x + x, y: p.y + y })); }
    };
    window.addEventListener('popstate', back);
    window.addEventListener('keydown', keys, true);
    return () => {
      window.removeEventListener('popstate', back); window.removeEventListener('keydown', keys, true);
      if (history.state?.medsimImageViewer === marker) history.back();
      previousFocus?.focus();
    };
  }, []);
  return createPortal(<dialog className="image-viewer" ref={dialog} aria-label="Synthetic investigation image viewer" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header><strong>{disclosure}</strong><button type="button" onClick={onClose} autoFocus>Close (Esc)</button></header>
    <div className="image-tools">
      <button type="button" onClick={() => setScale((s) => Math.min(4, s + .25))}>Zoom in (+)</button>
      <button type="button" onClick={() => setScale((s) => Math.max(1, s - .25))}>Zoom out (-)</button>
      <button type="button" onClick={() => { setScale(1); setPan({ x: 0, y: 0 }); setRotation(0); }}>Fit image</button>
      <button type="button" onClick={() => setRotation((r) => (r + 90) % 360)}>Rotate 90°</button>
      <span aria-live="polite">{Math.round(scale * 100)}%</span>
    </div>
    <p>Free viewing. Pinch to zoom, drag to pan, or use +/- and arrow keys. Close returns to the result.</p>
    <div className="image-viewport" ref={viewport} tabIndex={0} aria-label="Image pan and zoom area" onPointerDown={(event) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); distance.current = 0;
    }} onPointerMove={(event) => {
      const last = pointers.current.get(event.pointerId); if (!last) return;
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const points = [...pointers.current.values()];
      if (points.length === 2) {
        const next = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        const ratio = distance.current ? next / distance.current : 1;
        setScale((s) => Math.max(1, Math.min(4, s * ratio)));
        distance.current = next;
      } else if (scale > 1) setPan((p) => ({ x: p.x + event.clientX - last.x, y: p.y + event.clientY - last.y }));
    }} onPointerUp={(event) => { pointers.current.delete(event.pointerId); distance.current = 0; }} onPointerCancel={(event) => { pointers.current.delete(event.pointerId); distance.current = 0; }}>
      <img draggable={false} src={url} alt="Synthetic educational investigation illustration" style={{ maxWidth: rotation % 180 ? bounds.height : '100%', maxHeight: rotation % 180 ? bounds.width : '100%', transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale}) rotate(${rotation}deg)` }} />
    </div>
  </dialog>, document.body);
}
