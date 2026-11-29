import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import './styles/global.css';
import { seedIfNeeded } from './lib/jobs';
import { initCloud } from './lib/cloud';

seedIfNeeded();
void initCloud();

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
