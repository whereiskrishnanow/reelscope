import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import './styles/global.css';
import { seedIfNeeded } from './lib/jobs';
import { initCloud } from './lib/cloud';
import { handleInstagramCallback, refreshInstagram } from './lib/instagram';

seedIfNeeded();
// Instagram's OAuth redirect lands on …/?code=…#_ — finish it once the session exists.
const igReturn = /[?&](code|error)=/.test(location.search);
void initCloud().then(() => (igReturn ? handleInstagramCallback() : refreshInstagram()));
if (igReturn) history.replaceState(null, '', `${location.pathname}${location.search}#/instagram`);

if (import.meta.env.DEV) {
  void import('./lib/devtools');
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </React.StrictMode>,
);
