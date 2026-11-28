import * as React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "../lib/utils";

/**
 * Helper to wrap indices (e.g., -1 becomes length-1)
 */
function wrap(min, max, v) {
  const rangeSize = max - min;
  return ((((v - min) % rangeSize) + rangeSize) % rangeSize) + min;
}

/**
 * Physics Configuration
 * Base spring for spatial movement (x/z)
 */
const BASE_SPRING = {
  type: "spring",
  stiffness: 300,
  damping: 30,
  mass: 1,
};

/**
 * Scale Spring
 * Bouncier spring specifically for the visual "Click/Tap" feedback on the center card
 */
const TAP_SPRING = {
  type: "spring",
  stiffness: 450,
  damping: 18, // Lower damping = subtle overshoot/wobble "tap"
  mass: 1,
};

export function FocusRail({
  items,
  initialIndex = 0,
  loop = true,
  autoPlay = false,
  interval = 4000,
  className,
  onAddClick,
  onShuffle,
  onItemClick,
  topSlot,
}) {
  const [active, setActive] = React.useState(initialIndex);
  const [isHovering, setIsHovering] = React.useState(false);
  const lastWheelTime = React.useRef(0);

  const count = items.length;
  const activeIndex = wrap(0, count, active);
  const activeItem = items[activeIndex];

  // --- NAVIGATION HANDLERS ---
  const handlePrev = React.useCallback(() => {
    if (!loop && active === 0) return;
    setActive((p) => p - 1);
  }, [loop, active]);

  const handleNext = React.useCallback(() => {
    if (!loop && active === count - 1) return;
    setActive((p) => p + 1);
  }, [loop, active, count]);

  // --- MOUSE WHEEL / TRACKPAD LOGIC ---
  const onWheel = React.useCallback(
    (e) => {
      const now = Date.now();
      // Debounce: prevent rapid firing from inertia scrolling (400ms lockout)
      if (now - lastWheelTime.current < 400) return;

      // Detect horizontal scroll primarily, but also fallback to vertical if shift is held
      const isHorizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      const delta = isHorizontal ? e.deltaX : e.deltaY;

      // Threshold to avoid accidental micro-scrolls
      if (Math.abs(delta) > 20) {
        if (delta > 0) {
          handleNext();
        } else {
          handlePrev();
        }
        lastWheelTime.current = now;
      }
    },
    [handleNext, handlePrev]
  );

  // Autoplay logic
  React.useEffect(() => {
    if (!autoPlay || isHovering) return;
    const timer = setInterval(() => handleNext(), interval);
    return () => clearInterval(timer);
  }, [autoPlay, isHovering, handleNext, interval]);

  // Keyboard navigation
  const onKeyDown = (e) => {
    if (e.key === "ArrowLeft") handlePrev();
    if (e.key === "ArrowRight") handleNext();
  };

  // --- SWIPE / DRAG LOGIC ---
  const swipeConfidenceThreshold = 10000;
  const swipePower = (offset, velocity) => {
    return Math.abs(offset) * velocity;
  };

  const onDragEnd = (e, { offset, velocity }) => {
    const swipe = swipePower(offset.x, velocity.x);

    if (swipe < -swipeConfidenceThreshold) {
      handleNext();
    } else if (swipe > swipeConfidenceThreshold) {
      handlePrev();
    }
  };

  const visibleIndices = [-2, -1, 0, 1, 2];

  if (!items || items.length === 0) return null;

  return (
    <div
      className={cn(
        "group relative flex h-full w-full flex-col overflow-hidden bg-transparent text-[color:var(--text-primary)] outline-none select-none overflow-x-hidden",
        className
      )}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onWheel={onWheel}
    >
      {/* Background Ambience */}
      <div className="absolute inset-0 z-0 pointer-events-none">
        <AnimatePresence mode="popLayout">
          <motion.div
            key={`bg-${activeItem.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.4 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.8, ease: "easeOut" }}
            className="absolute inset-0"
          >
            {activeItem.imageSrc && (
              <img
                src={activeItem.imageSrc}
                alt=""
                className="h-full w-full object-cover blur-3xl saturate-200"
              />
            )}
            {/* Fade the blurred cover into the page background (follows light/dark theme) */}
            <div className="absolute inset-0" style={{ background: "linear-gradient(to top, var(--bg-main), color-mix(in srgb, var(--bg-main) 60%, transparent), transparent)" }} />
            <div className="absolute inset-0" style={{ background: "linear-gradient(to bottom, var(--bg-main), color-mix(in srgb, var(--bg-main) 60%, transparent), transparent)" }} />
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Main Stage */}
      <div className="relative z-10 flex flex-1 flex-col justify-start px-0 md:px-8 pt-4 pb-6 md:py-6 overflow-y-auto overflow-x-hidden">
        
        {/* Mobile App Title (Stays at the very top) */}
        <div className="flex md:hidden items-center gap-2 mb-2 mt-0 z-30 pointer-events-auto" style={{ padding: '0 1rem' }}>
          <img src="/icon.png" alt="Ayame Logo" style={{ width: '24px', height: '24px', objectFit: 'contain' }} />
          <h1 className="app-title" style={{ fontSize: '1.2rem', margin: 0 }}>Ayame</h1>
        </div>

        {/* Optional content above the carousel (e.g. "Continue" strip) */}
        {topSlot}

        {/* Centered Content Wrapper (Balances the remaining space on mobile, spreads on desktop) */}
        <div className="flex flex-col flex-1 justify-center md:justify-between gap-4 md:gap-0 mt-4 md:mt-0">
          
          {/* Header Area */}
          <div className="flex justify-between items-center w-full max-w-6xl mx-auto z-30 pointer-events-auto" style={{ padding: '0 1rem' }}>
            <h2 className="text-xl md:text-2xl font-semibold tracking-wide text-[color:var(--text-primary)]" style={{ fontFamily: 'var(--font-serif)' }}>
              Next Discoveries
            </h2>
            {onShuffle && (
              <button 
                onClick={onShuffle} 
                className="flex items-center justify-center w-10 h-10 rounded-full bg-[color:var(--bg-input)] hover:bg-[color:var(--bg-card-hover)] text-[color:var(--text-secondary)] hover:text-[color:var(--text-primary)] transition backdrop-blur-md border border-[color:var(--border-light)]"
                title="Shuffle Recommendations"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"></path>
                </svg>
              </button>
            )}
          </div>
        {/* DRAGGABLE RAIL CONTAINER */}
        <motion.div
          className="relative mx-auto flex h-[360px] w-full max-w-6xl items-center justify-center perspective-[1200px] cursor-grab active:cursor-grabbing"
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.2}
          onDragEnd={onDragEnd}
        >
          {visibleIndices.map((offset) => {
            const absIndex = active + offset;
            const index = wrap(0, count, absIndex);
            const item = items[index];

            if (!loop && (absIndex < 0 || absIndex >= count)) return null;

            const isCenter = offset === 0;
            const dist = Math.abs(offset);

            // Dynamic transforms
            const xOffset = offset * 320;
            const zOffset = -dist * 180;
            const scale = isCenter ? 1 : 0.85;
            const rotateY = offset * -20;

            const opacity = isCenter ? 1 : Math.max(0.1, 1 - dist * 0.5);
            const blur = isCenter ? 0 : dist * 6;
            const brightness = isCenter ? 1 : 0.5;

            return (
              <motion.div
                key={absIndex}
                className={cn(
                  "absolute overflow-hidden aspect-[3/4] w-[260px] md:w-[300px] rounded-2xl border-t border-white/20 bg-[color:var(--bg-card)] shadow-2xl transition-shadow duration-300",
                  isCenter ? "z-20 shadow-white/10" : "z-10"
                )}
                initial={false}
                animate={{
                  x: xOffset,
                  z: zOffset,
                  scale: scale, // Trigger "tap" via TAP_SPRING when this changes
                  rotateY: rotateY,
                  opacity: opacity,
                  filter: `blur(${blur}px) brightness(${brightness})`,
                }}
                transition={(val) => {
                    // Use bouncier spring for scale to create the "Tap" effect
                    if (val === "scale") return TAP_SPRING;
                    return BASE_SPRING;
                }}
                style={{
                  transformStyle: "preserve-3d",
                }}
                onClick={() => {
                  if (offset !== 0) setActive((p) => p + offset);
                }}
              >
                {item.imageSrc ? (
                  <img
                    src={item.imageSrc}
                    alt={item.title}
                    className="block h-full w-full rounded-2xl object-cover pointer-events-none"
                  />
                ) : (
                  <div className="h-full w-full rounded-2xl flex items-center justify-center bg-[color:var(--bg-input)] text-5xl text-[color:var(--text-muted)] font-serif">
                    {item.title.charAt(0)}
                  </div>
                )}

                {/* Lighting layers */}
                <div className="absolute inset-0 rounded-2xl bg-gradient-to-b from-white/10 to-transparent pointer-events-none" />
                <div className="absolute inset-0 rounded-2xl bg-black/10 pointer-events-none mix-blend-multiply" />
              </motion.div>
            );
          })}
        </motion.div>

        {/* Info & Controls */}
        <div className="mx-auto mt-2 md:mt-6 flex w-full max-w-4xl flex-col items-center justify-center gap-2 md:gap-4 pointer-events-auto">
          <div className="flex flex-col items-center text-center justify-center h-[100px] md:h-[120px] w-full">
            <AnimatePresence mode="popLayout">
              <motion.div
                key={active}
                initial={{ opacity: 0, y: 10, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: -10, filter: "blur(4px)" }}
                transition={{ duration: 0.2 }}
                className="space-y-3 flex flex-col items-center"
              >
                {activeItem.meta && (
                  <span className="text-xs font-semibold uppercase tracking-widest text-pink-500">
                    {activeItem.meta}
                  </span>
                )}
                <h2 
                  className="text-3xl font-bold tracking-tight md:text-4xl text-[color:var(--text-primary)] line-clamp-2 text-center w-full px-4 cursor-pointer hover:opacity-75 transition-opacity"
                  onClick={() => onItemClick && onItemClick(activeItem)}
                >
                  {activeItem.title}
                </h2>
                {activeItem.description && (
                  <p className="max-w-md text-[color:var(--text-secondary)] text-sm">
                    {activeItem.description}
                  </p>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="flex items-center justify-center pb-4 md:pb-0">
            <button
              onClick={() => onAddClick && onAddClick(activeItem)}
              className="flex items-center justify-center rounded-full bg-[color:var(--surface-cream)] px-8 py-2.5 text-sm font-semibold text-[color:var(--bg-main)] transition-transform hover:scale-105 active:scale-95"
            >
              + New Media
            </button>
          </div>
        </div>
        {/* End of Centered Content Wrapper */}
        </div>
      </div>
    </div>
  );
}
