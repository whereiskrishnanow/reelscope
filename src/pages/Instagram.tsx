import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Check, Film, Heart, Loader2, LogOut, MessageCircle, RefreshCw } from 'lucide-react';
import { connectInstagram, disconnectInstagram, listReels, refreshInstagram, useInstagram, type IgReel } from '../lib/instagram';
import { analyzeInstagram } from '../lib/jobs';
import { usePrefs, useReports } from '../lib/store';
import { analyseCached } from '../lib/hooks';
import { fmtNum } from '../lib/format';
import { EmptyState, ScorePill, useToast } from '../components/ui';

export default function InstagramPage() {
  const ig = useInstagram();
  useEffect(() => {
    void refreshInstagram();
  }, []);

  return (
    <div style={{ maxWidth: 920, margin: '0 auto' }}>
      <div className="page-head">
        <div className="titles">
          <h1>Your Instagram Reels</h1>
          <p className="muted">Pick one of your Reels to analyze with its real insights. To analyze someone else’s Reel, paste its link on the home page.</p>
        </div>
        {ig.status === 'connected' && <AccountChip username={ig.username} />}
      </div>
      {ig.status === 'connected' ? <ReelGrid username={ig.username} /> : <ConnectCard />}
    </div>
  );
}

function AccountChip({ username }: { username: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <div className="row" style={{ gap: 6 }}>
      <span className="chip chip-good" style={{ height: 32 }}>
        <Check size={14} aria-hidden="true" /> @{username}
      </span>
      <button
        className="btn btn-ghost btn-sm"
        disabled={busy}
        onClick={async () => {
          if (!confirm(`Disconnect @${username}? Your existing reports stay.`)) return;
          setBusy(true);
          await disconnectInstagram().catch(() => undefined);
          setBusy(false);
          toast('Instagram disconnected');
        }}
      >
        <LogOut size={16} aria-hidden="true" /> Disconnect
      </button>
    </div>
  );
}

export function ConnectCard({ compact }: { compact?: boolean }) {
  const ig = useInstagram();
  const body = (() => {
    switch (ig.status) {
      case 'unavailable':
        return { title: 'Instagram isn’t set up in this build', text: 'Connecting Instagram needs the ReelScope cloud service (Supabase), which isn’t configured here yet. You can still upload videos.' };
      case 'not-configured':
        return { title: 'Instagram connection isn’t ready yet', text: ig.message };
      case 'checking':
      case 'connecting':
        return { title: ig.status === 'connecting' ? 'Connecting to Instagram…' : 'Checking your connection…', text: '' };
      case 'error':
        return { title: 'Couldn’t connect Instagram', text: ig.message };
      default:
        return { title: 'Connect Instagram', text: 'Sign in with Facebook and choose the Page linked to your Instagram Business or Creator account. Then you can analyze your own Reels (with saves and watch time) and any Business or Creator account’s Reel from its link. ReelScope only reads data, and you can disconnect any time.' };
    }
  })();
  const canConnect = ig.status === 'disconnected';
  const spinning = ig.status === 'checking' || ig.status === 'connecting';
  return (
    <div className={compact ? '' : 'card'}>
      <EmptyState
        icon={spinning ? <Loader2 size={24} className="spin" /> : ig.status === 'error' || ig.status === 'not-configured' ? <AlertCircle size={24} /> : <Film size={24} />}
        title={body.title}
        body={body.text || undefined}
        action={
          <div className="row-wrap" style={{ justifyContent: 'center' }}>
            {canConnect && (
              <button className="btn btn-primary" onClick={connectInstagram}>
                Connect Instagram
              </button>
            )}
            {ig.status === 'error' && (
              <button className="btn btn-secondary" onClick={() => void refreshInstagram(true)}>
                <RefreshCw size={16} aria-hidden="true" /> Try again
              </button>
            )}
            {(ig.status === 'unavailable' || ig.status === 'not-configured') && (
              <Link to="/" className="btn btn-secondary">
                Upload a video instead
              </Link>
            )}
          </div>
        }
      />
    </div>
  );
}

function ReelGrid({ username }: { username: string }) {
  const nav = useNavigate();
  const prefs = usePrefs();
  const reports = useReports();
  const [items, setItems] = useState<IgReel[]>([]);
  const [after, setAfter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (cursor: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const page = await listReels(cursor);
      setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setAfter(page.after);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(null);
  }, [load]);

  const reportFor = (id: string) => reports.find((r) => r.source.kind === 'instagram' && r.source.mediaId === id && r.status !== 'error');

  return (
    <>
      {error && (
        <div className="callout warn" role="alert" style={{ marginBottom: 12 }}>
          <AlertCircle size={16} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {!loading && !error && items.length === 0 ? (
        <div className="card">
          <EmptyState icon={<Film size={24} />} title="No Reels yet" body={`We didn’t find any videos on @${username}.`} />
        </div>
      ) : (
        <ul className="ig-grid" aria-busy={loading}>
          {items.map((reel) => {
            const done = reportFor(reel.id);
            const res = done ? analyseCached(done) : null;
            const d = reel.timestamp ? new Date(reel.timestamp) : null;
            const posted = d ? d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) : '';
            return (
              <li key={reel.id}>
                <button
                  type="button"
                  className="ig-card"
                  onClick={() => nav(`/report/${done ? done.id : analyzeInstagram(reel, username, prefs.defaults)}`)}
                  aria-label={`${done ? 'Open report for' : 'Analyze'} Reel from ${posted}${reel.caption ? `: ${reel.caption.slice(0, 80)}` : ''}`}
                >
                  <span className="ig-thumb">
                    {reel.thumbnail ? <img src={reel.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <Film size={22} aria-hidden="true" />}
                    {done && (
                      <span className="ig-score">
                        {done.status === 'processing' ? (
                          <span className="score-pill" aria-label="Analyzing">
                            <Loader2 size={14} className="spin" aria-hidden="true" />
                          </span>
                        ) : (
                          <ScorePill score={res?.overall ?? null} />
                        )}
                      </span>
                    )}
                  </span>
                  <span className="ig-meta">
                    <span className="clamp-2 small" style={{ fontWeight: 560 }}>{reel.caption || 'No caption'}</span>
                    <span className="xsmall subtle row ig-stats">
                      <span style={{ whiteSpace: 'nowrap' }}>{posted}</span>
                      {reel.likes != null && (
                        <span className="row" style={{ gap: 3 }}>
                          <Heart size={12} aria-hidden="true" /> {fmtNum(reel.likes)}
                        </span>
                      )}
                      {reel.comments != null && (
                        <span className="row" style={{ gap: 3 }}>
                          <MessageCircle size={12} aria-hidden="true" /> {fmtNum(reel.comments)}
                        </span>
                      )}
                    </span>
                    <span className="ig-cta">{done ? 'View report' : 'Analyze'}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {loading &&
            Array.from({ length: items.length ? 3 : 6 }).map((_, i) => (
              <li key={`sk-${i}`} aria-hidden="true">
                <span className="ig-card skeleton">
                  <span className="ig-thumb" />
                  <span className="ig-meta">
                    <span className="sk-line" />
                    <span className="sk-line short" />
                  </span>
                </span>
              </li>
            ))}
        </ul>
      )}
      {after && !loading && (
        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <button className="btn btn-secondary" onClick={() => void load(after)}>
            Load more
          </button>
        </div>
      )}
    </>
  );
}
