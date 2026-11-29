import { useId, useState } from 'react';
import { store, usePrefs, useReports } from '../lib/store';
import { videoStore } from '../lib/idb';
import { seedIfNeeded } from '../lib/jobs';
import { defaultOptions } from '../lib/options';
import { Segmented, Switch, useToast } from '../components/ui';
import { OptionsForm } from '../components/OptionsForm';
import { download } from '../lib/subtitles';
import { useCloud, initCloud } from '../lib/cloud';
import { Cloud, CloudOff, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { connectInstagram, disconnectInstagram, refreshInstagram, useInstagram } from '../lib/instagram';

export default function SettingsPage() {
  const prefs = usePrefs();
  const reports = useReports();
  const toast = useToast();
  const nameId = useId();
  const [defaults, setDefaults] = useState(prefs.defaults);
  const dirty = JSON.stringify(defaults) !== JSON.stringify(prefs.defaults);

  return (
    <div style={{ maxWidth: 720 }}>
      <div className="page-head">
        <div className="titles">
          <h1>Settings</h1>
          <p className="muted">Preferences are saved on this device.</p>
        </div>
      </div>

      <div className="stack gap-16">
        <section className="card card-pad" aria-labelledby="appear-h">
          <h2 id="appear-h" style={{ marginBottom: 12 }}>Appearance</h2>
          <div className="stack gap-16">
            <div className="field">
              <span className="field-label">Theme</span>
              <Segmented label="Theme" value={prefs.theme} onChange={(theme) => store.setPrefs({ theme })} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} />
            </div>
            <Switch checked={prefs.motion === 'reduce'} onChange={(v) => store.setPrefs({ motion: v ? 'reduce' : 'system' })} label="Reduce motion" hint="Turns off animations. Your system setting is always respected." />
            <div className="field" style={{ maxWidth: 360 }}>
              <label htmlFor={nameId}>Your name</label>
              <input id={nameId} className="input" value={prefs.name} onChange={(e) => store.setPrefs({ name: e.target.value })} autoComplete="given-name" enterKeyHint="done" placeholder="Shown in the greeting" />
            </div>
          </div>
        </section>

        <section className="card card-pad" aria-labelledby="def-h">
          <h2 id="def-h" style={{ marginBottom: 4 }}>Default options</h2>
          <p className="muted small" style={{ marginBottom: 12 }}>Used for every new analysis. The recommended defaults suit most Reels.</p>
          <details className="details">
            <summary>Change default options</summary>
            <div style={{ paddingTop: 12 }}>
              <OptionsForm value={defaults} onChange={setDefaults} idBase="settings-opts" />
            </div>
          </details>
          <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost btn-sm" onClick={() => setDefaults(defaultOptions())}>Reset to recommended</button>
            <button className="btn btn-primary btn-sm" disabled={!dirty} onClick={() => (store.setPrefs({ defaults }), toast('Defaults saved'))}>
              Save defaults
            </button>
          </div>
        </section>

        <section className="card card-pad" aria-labelledby="ig-h">
          <h2 id="ig-h" style={{ marginBottom: 8 }}>Instagram</h2>
          <InstagramSettings />
        </section>

        <section className="card card-pad" aria-labelledby="sync-h">
          <h2 id="sync-h" style={{ marginBottom: 8 }}>Cloud sync</h2>
          <CloudStatus />
        </section>

        <section className="card card-pad" aria-labelledby="data-h">
          <h2 id="data-h" style={{ marginBottom: 4 }}>Your data</h2>
          <p className="muted small" style={{ marginBottom: 12 }}>
            {reports.length} report{reports.length === 1 ? '' : 's'}. Videos are analyzed in your browser and stored only on this device.
          </p>
          <div className="row-wrap">
            <button className="btn btn-secondary btn-sm" onClick={() => download('reelscope-export.json', JSON.stringify(reports.map(({ signals: _s, ...r }) => r), null, 2), 'application/json')}>
              Export reports (.json)
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => {
                store.resetSeed();
                seedIfNeeded();
                toast('Sample Reels restored');
              }}
            >
              Restore sample Reels
            </button>
            <button
              className="btn btn-ghost btn-danger btn-sm"
              onClick={async () => {
                if (!confirm('Delete all reports and stored videos from this device? This can’t be undone.')) return;
                store.clearAll();
                await videoStore.clear().catch(() => undefined);
                toast('All reports deleted');
              }}
            >
              Delete everything
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

function CloudStatus() {
  const c = useCloud();
  if (c.status === 'off')
    return (
      <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
        <CloudOff size={18} aria-hidden="true" className="subtle" style={{ marginTop: 2 }} />
        <p className="muted small">Not connected. Reports are saved in this browser only.</p>
      </div>
    );
  if (c.status === 'connecting')
    return (
      <p className="row muted small">
        <Loader2 size={16} className="spin" aria-hidden="true" /> Connecting…
      </p>
    );
  if (c.status === 'error')
    return (
      <div className="stack gap-8">
        <p className="error-text">{c.message}</p>
        <button className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => void initCloud()}>
          Try again
        </button>
      </div>
    );
  return (
    <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
      <Cloud size={18} aria-hidden="true" style={{ marginTop: 2, color: 'var(--good-text)' }} />
      <p className="muted small">Reports are backed up to the cloud. Videos stay on this device.</p>
    </div>
  );
}

function InstagramSettings() {
  const ig = useInstagram();
  if (ig.status === 'connected')
    return (
      <div className="stack gap-12">
        <p className="muted small">
          Connected as <strong>@{ig.username}</strong>. Paste any Business or Creator Reel link on the home page to analyze it. The access token stays on the server.
        </p>
        <div className="row-wrap">
          <Link to="/instagram" className="btn btn-secondary btn-sm">Open your Reels</Link>
          <button className="btn btn-ghost btn-danger btn-sm" onClick={() => void disconnectInstagram()}>
            Disconnect
          </button>
        </div>
      </div>
    );
  if (ig.status === 'disconnected')
    return (
      <div className="stack gap-12">
        <p className="muted small">Sign in with Facebook (your Instagram Business or Creator account must be linked to a Facebook Page). You can then analyze any professional account’s Reel from its link, and your own Reels with saves and watch time.</p>
        <button className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={connectInstagram}>
          Connect Instagram
        </button>
      </div>
    );
  if (ig.status === 'checking' || ig.status === 'connecting')
    return (
      <p className="row muted small">
        <Loader2 size={16} className="spin" aria-hidden="true" /> Checking…
      </p>
    );
  if (ig.status === 'error')
    return (
      <div className="stack gap-8">
        <p className="error-text">{ig.message}</p>
        <button className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => void refreshInstagram(true)}>
          Try again
        </button>
      </div>
    );
  return <p className="muted small">{ig.status === 'not-configured' ? ig.message : 'Needs the cloud service (Supabase), which isn’t configured in this build.'}</p>;
}
