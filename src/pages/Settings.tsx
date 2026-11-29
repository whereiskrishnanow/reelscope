import { useId, useState } from 'react';
import { store, usePrefs, useReports } from '../lib/store';
import { videoStore } from '../lib/idb';
import { seedIfNeeded } from '../lib/jobs';
import { defaultOptions } from '../lib/options';
import { Segmented, Switch, useToast } from '../components/ui';
import { OptionsForm } from '../components/OptionsForm';
import { download } from '../lib/subtitles';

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
          <h2 id="def-h" style={{ marginBottom: 4 }}>Default analysis preferences</h2>
          <p className="muted small" style={{ marginBottom: 12 }}>Used for every new analysis. You can still change them per Reel.</p>
          <OptionsForm value={defaults} onChange={setDefaults} idBase="settings-opts" />
          <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost btn-sm" onClick={() => setDefaults(defaultOptions())}>Reset to recommended</button>
            <button className="btn btn-primary btn-sm" disabled={!dirty} onClick={() => (store.setPrefs({ defaults }), toast('Defaults saved'))}>
              Save defaults
            </button>
          </div>
        </section>

        <section className="card card-pad" aria-labelledby="links-h">
          <h2 id="links-h" style={{ marginBottom: 8 }}>Platform links</h2>
          <Switch
            checked={prefs.demoMode}
            onChange={(demoMode) => store.setPrefs({ demoMode })}
            label="Demo mode for platform links"
            hint="Downloading from Instagram, TikTok or YouTube needs a server connector. With demo mode on, pasted links run on a bundled sample clip and are labelled “Demo clip”."
          />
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
