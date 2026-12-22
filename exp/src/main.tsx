import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styling/tokens.css';
import './styling/base.css';
import './styling/login.css';
import './styling/home.css';
import './styling/portal.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
