'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/workspace/api';

type Staff = { organisation_id: string; user_id: string; email: string; full_name: string | null; administrator: boolean };
export function StaffAccess({ organisations, staff }: { organisations: { id: string; name: string }[]; staff: Staff[] }) {
  const router = useRouter();
  const [organisationId, setOrg] = useState(organisations[0]?.id ?? '');
  const [email, setEmail] = useState('');
  const [userId, setUserId] = useState('');
  const [pending, setPending] = useState<{ action: 'grant' | 'revoke'; userId: string; email: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  async function confirm() {
    if (!pending || busy) return;
    setBusy(true); setNotice(null);
    try {
      await api(`/api/institutions/${organisationId}/staff`, { method: 'POST', json: pending });
      setNotice({ error: false, text: pending.action === 'grant' ? 'Facilitator access granted.' : 'Facilitator access removed.' });
      setPending(null); setEmail(''); setUserId(''); router.refresh();
    } catch (e) {
      setNotice({ error: true, text: e instanceof Error ? e.message : 'Access could not be changed.' });
    } finally { setBusy(false); }
  }
  return (
    <section className="panel stack">
      <h2 style={{ fontSize: 20 }}>Workspace facilitators</h2>
      <p className="small muted">Appoint a colleague to teach and independently mark. Facilitators can inspect all cohorts, runs and marking evidence in the selected workspace, but cannot release marks or change marking policy.</p>
      <label htmlFor="staff-workspace">Workspace</label>
      <select id="staff-workspace" className="select" disabled={busy || Boolean(pending)} value={organisationId} onChange={(e) => { setOrg(e.target.value); setNotice(null); }}>
        {organisations.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      <ul className="list-ruled">
        {staff.filter(m => m.organisation_id === organisationId).map(m => <li key={m.user_id} className="row-between">
          <span>{m.full_name ?? m.email}<br/><span className="tiny muted">{m.email} · {m.administrator ? 'Administrator' : 'Facilitator'}</span></span>
          {!m.administrator ? <button className="btn btn-sm" type="button" disabled={busy || Boolean(pending)} onClick={() => setPending({ action: 'revoke', userId: m.user_id, email: m.email })}>Remove access</button> : null}
        </li>)}
      </ul>
      <form className="stack" onSubmit={e => { e.preventDefault(); setPending({ action: 'grant', userId, email }); }}>
        <p className="tiny muted">Ask the colleague to register and share their account ID from My Praxis and their registered email directly with you.</p>
        <label htmlFor="staff-email">Colleague's registered email</label>
        <input id="staff-email" className="input" type="email" required maxLength={254} disabled={busy || Boolean(pending)} value={email} onChange={e => setEmail(e.target.value)} />
        <label htmlFor="staff-id">Colleague's account ID</label>
        <input id="staff-id" className="input mono" required pattern="[0-9a-fA-F-]{36}" minLength={36} maxLength={36} disabled={busy || Boolean(pending)} value={userId} onChange={e => setUserId(e.target.value.trim())} />
        <button type="submit" className="btn btn-sm" disabled={busy || Boolean(pending)}>Review appointment</button>
      </form>
      {pending ? <div className="panel stack" role="group" aria-label="Confirm facilitator access change">
        <p className="small">{pending.action === 'grant' ? 'Grant facilitator access to' : 'Remove facilitator access from'} {pending.email} in {organisations.find(o => o.id === organisationId)?.name}?</p>
        <div className="row">
          <button type="button" className="btn btn-danger" disabled={busy} onClick={confirm}>{pending.action === 'grant' ? 'Confirm appointment' : 'Confirm removal'}</button>
          <button type="button" className="btn" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
        </div>
      </div> : null}
      {notice ? <p className={`small notice ${notice.error ? 'notice-critical' : 'notice-positive'}`} role={notice.error ? 'alert' : 'status'}>{notice.text}</p> : null}
    </section>
  );
}
