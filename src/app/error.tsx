'use client';
import Link from 'next/link';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="wrap" style={{ paddingTop: 80, paddingBottom: 80 }}>
      <div className="stack" style={{ maxWidth: 560 }}>
        <span className="kicker plain">Something went wrong</span>
        <h1>We could not load this page</h1>
        <p className="lede">Your runs are stored on the server, so nothing you committed has been lost.{error.digest ? ` Reference: ${error.digest}.` : ''}</p>
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={reset}>
            Try again
          </button>
          <Link className="btn" href="/">
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
