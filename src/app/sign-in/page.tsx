import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/AuthForm';
import { currentActor } from '@/server/actor';
import { databaseConfigured } from '@/server/db';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Sign in' };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await currentActor()) redirect(next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard');
  return (
    <div className="wrap" style={{ paddingTop: 56, paddingBottom: 80 }}>
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="stack" style={{ maxWidth: 460 }}>
          <span className="kicker">PRAXIS account</span>
          <h1>Sign in</h1>
          <p className="lede">Continue your runs, join a cohort with a code from your instructor, or open your teaching workspace.</p>
          <AuthForm mode="sign-in" next={next} available={databaseConfigured()} />
        </div>
        <aside className="panel stack small" aria-label="What we store">
          <h2 style={{ fontSize: 18 }}>What an account stores</h2>
          <ul>
            <li>Your name, email and a salted password hash (bcrypt). Passwords are never stored or logged in plain text.</li>
            <li>The runs you start, every decision you commit and the reasoning you record in the decision register.</li>
            <li>One session cookie, used only to keep you signed in. No advertising or analytics cookies.</li>
          </ul>
          <p>
            Details are on the <a href="/privacy">privacy page</a>.
          </p>
        </aside>
      </div>
    </div>
  );
}
