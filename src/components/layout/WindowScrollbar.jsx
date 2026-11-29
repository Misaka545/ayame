import { useEffect, useRef, useState } from 'react';
import { getLenis } from '../../lib/smoothScroll';

const MIN_THUMB = 40;

function scrollWindowTo(y) {
  const lenis = getLenis();
  if (lenis) lenis.scrollTo(y, { immediate: true });
  else window.scrollTo(0, y);
}

/**
 * Desktop app only. Windows draws the page scrollbar over the full window
 * height, beside our custom title bar; this replaces it with a slim one
 * that starts below the title bar. Drag the thumb or click the track.
 */
export default function WindowScrollbar() {
  const trackRef = useRef(null);
  const drag = useRef(null);
  const idleTimer = useRef(0);
  const [bar, setBar] = useState({ visible: false, size: 0, offset: 0 });
  const [active, setActive] = useState(false);

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const track = trackRef.current;
      if (!track) return;
      const view = window.innerHeight;
      const total = document.documentElement.scrollHeight;
      const trackH = track.clientHeight;
      if (total <= view + 1 || trackH <= 0) {
        setBar((b) => (b.visible ? { ...b, visible: false } : b));
        return;
      }
      const size = Math.max(MIN_THUMB, (trackH * view) / total);
      const max = total - view;
      const offset = (Math.min(window.scrollY, max) / max) * (trackH - size);
      setBar({ visible: true, size, offset });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const onScroll = () => {
      schedule();
      setActive(true);
      clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(() => setActive(false), 900);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', schedule);
    // content height changes (filters, lazy views) without a scroll event
    const ro = new ResizeObserver(schedule);
    ro.observe(document.body);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(idleTimer.current);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', schedule);
      ro.disconnect();
    };
  }, []);

  const ratio = () => {
    const trackH = trackRef.current?.clientHeight || 1;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    return max / Math.max(1, trackH - bar.size);
  };

  const onThumbDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startY: e.clientY, startScroll: window.scrollY, ratio: ratio() };
    setActive(true);
  };

  const onThumbMove = (e) => {
    if (!drag.current) return;
    const { startY, startScroll, ratio: r } = drag.current;
    scrollWindowTo(startScroll + (e.clientY - startY) * r);
  };

  const onThumbUp = () => {
    drag.current = null;
  };

  // Clicking the track jumps so the thumb centres on the click
  const onTrackDown = (e) => {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const target = e.clientY - rect.top - bar.size / 2;
    scrollWindowTo(Math.max(0, target * ratio()));
  };

  return (
    <div
      ref={trackRef}
      className={`window-scrollbar ${bar.visible ? '' : 'is-hidden'} ${active ? 'is-active' : ''}`}
      onPointerDown={onTrackDown}
      aria-hidden="true"
    >
      <div
        className="window-scrollbar-thumb"
        style={{ height: bar.size, transform: `translateY(${bar.offset}px)` }}
        onPointerDown={onThumbDown}
        onPointerMove={onThumbMove}
        onPointerUp={onThumbUp}
        onPointerCancel={onThumbUp}
      />
    </div>
  );
}
