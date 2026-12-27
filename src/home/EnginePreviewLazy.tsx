'use client';
import dynamic from 'next/dynamic';

/** The engine is only downloaded once the preview is on screen. */
export const EnginePreviewLazy = dynamic(() => import('./EnginePreview'), {
  ssr: false,
  loading: () => (
    <div className="panel" style={{ minHeight: 260 }}>
      <p className="row small muted">
        <span className="spinner" aria-hidden="true" /> Loading the simulation engine…
      </p>
    </div>
  ),
});
