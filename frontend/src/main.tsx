import { createRoot } from 'react-dom/client';
import { needsSignIn, SIGN_IN_ADDRESS } from './api';
import { App } from './App';
import './cockpit.css';

const root = document.getElementById('root');
if (root === null) throw new Error('the page has no element with the id root');
void needsSignIn(globalThis.fetch, globalThis.location.pathname).then((signIn) => {
  if (signIn) {
    globalThis.location.assign(SIGN_IN_ADDRESS);
  } else {
    createRoot(root).render(<App />);
  }
});
