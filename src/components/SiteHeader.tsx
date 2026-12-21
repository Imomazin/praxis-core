import Link from 'next/link';
import { currentActor } from '@/server/actor';
import { NavLinks } from './NavLinks';
import { SignOut } from './SignOut';

export async function SiteHeader() {
  const actor = await currentActor();
  const teaches = actor?.memberships.some((m) => !m.isPersonal && (m.role === 'facilitator' || m.role === 'admin'));
  const links = [
    { href: '/labs/core', label: 'Core' },
    { href: '/labs/pi', label: 'Project Intelligence' },
    { href: '/scenarios', label: 'Scenarios' },
    { href: '/teaching', label: 'Teaching' },
    { href: '/method', label: 'Method' },
    { href: '/status', label: 'Status' },
  ];
  return (
    <header className={`site-header cmd${actor ? ' signed-in' : ''}`}>
      <div className="wrap bar">
        <Link href="/" className="wordmark">
          <b>PRAXIS</b>
          <span>Experiential management laboratory</span>
        </Link>
        <NavLinks links={links} />
        <div className="account">
          {actor ? (
            <>
              {teaches ? (
                <Link className="btn btn-sm btn-ghost" href="/teach">
                  Command centre
                </Link>
              ) : null}
              <Link className="btn btn-sm" href="/dashboard">
                My Praxis
              </Link>
              <SignOut />
            </>
          ) : (
            <>
              <Link className="btn btn-sm btn-ghost" href="/sign-in">
                Sign in
              </Link>
              <Link className="btn btn-sm btn-primary" href="/register">
                Create account
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
