import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="wrap" style={{ paddingTop: 80, paddingBottom: 80 }}>
      <div className="stack" style={{ maxWidth: 560 }}>
        <span className="kicker plain">404</span>
        <h1>Nothing here</h1>
        <p className="lede">The page does not exist, or you do not have access to it.</p>
        <div className="row">
          <Link className="btn btn-primary" href="/">
            Home
          </Link>
          <Link className="btn" href="/dashboard">
            My Praxis
          </Link>
        </div>
      </div>
    </div>
  );
}
