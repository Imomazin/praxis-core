import Link from 'next/link';
import { ThemeToggle } from './ThemeToggle';

export function SiteFooter() {
  return (
    <footer className="site-footer cmd">
      <div className="wrap">
        <div className="cols">
          <div className="stack">
            <div className="wordmark">
              <b>PRAXIS</b>
            </div>
            <p className="measure">
              PRAXIS is an Ambidexters product. Scenario organisations are fictional unless a scenario states otherwise; every scenario page records what is
              simulated and what is informed by documented evidence.
            </p>
            <ThemeToggle />
          </div>
          <div>
            <h4>Laboratories</h4>
            <ul>
              <li>
                <Link href="/scenarios/capstone-kestrel">PRAXIS CAPSTONE</Link>
              </li>
              <li><Link href="/labs/core">PRAXIS CORE</Link></li>
              <li><Link href="/labs/pi">PRAXIS PI</Link></li>
              <li><Link href="/labs/operations">PRAXIS OPERATIONS</Link></li>
              <li><Link href="/status#labs">Laboratories in development</Link></li>
            </ul>
          </div>
          <div>
            <h4>Use</h4>
            <ul>
              <li><Link href="/scenarios">Scenario library</Link></li>
              <li><Link href="/teaching">For instructors</Link></li>
              <li><Link href="/dashboard">My Praxis</Link></li>
            </ul>
          </div>
          <div>
            <h4>Transparency</h4>
            <ul>
              <li><Link href="/method">How the simulations work</Link></li>
              <li><Link href="/status">Implementation and integration status</Link></li>
              <li><Link href="/privacy">Privacy and data</Link></li>
            </ul>
          </div>
        </div>
      </div>
    </footer>
  );
}
