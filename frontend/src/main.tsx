import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styling/tokens.css';
import './styling/base.css';
import './styling/login.css';
import './styling/home.css';
import './styling/academics.css';
import './styling/campus.css';
import './styling/omen.css';
import './styling/predict.css';
import './styling/assignmentQuestions.css';
import './styling/codePlayground.css';
import './styling/quizOverlay.css';
import './styling/supportRequests.css';
import './styling/portalAtmosphere.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
