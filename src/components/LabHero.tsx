'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Laboratory entrance with an optional ambient video. The poster image is the
 * first paint (and the LCP element); the video only plays when motion is
 * allowed, and it can always be paused (WCAG 2.2.2).
 */
export function LabHero({ lab, video, poster, kicker, title, lede, children }: { lab: string; video?: string; poster: string; kicker: string; title: ReactNode; lede: ReactNode; children?: ReactNode }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [motionOk, setMotionOk] = useState(false);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setMotionOk(!mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (paused) v.pause();
    else v.play().catch(() => setPaused(true));
  }, [paused, motionOk]);
  return (
    <section className={`lab-hero lab-${lab}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="poster" src={poster} alt="" fetchPriority="high" decoding="async" />
      {video && motionOk ? <video ref={ref} src={video} poster={poster} muted loop playsInline autoPlay preload="none" aria-hidden="true" /> : null}
      <div className="wrap">
        <div className="inner stack-lg">
          <div className="stack">
            <span className="kicker">{kicker}</span>
            <h1>{title}</h1>
            <p className="lede">{lede}</p>
          </div>
          {children}
        </div>
      </div>
      {video && motionOk ? (
        <button type="button" className="hero-pause btn btn-sm" onClick={() => setPaused((p) => !p)} aria-pressed={paused}>
          {paused ? 'Play background video' : 'Pause background video'}
        </button>
      ) : null}
    </section>
  );
}

