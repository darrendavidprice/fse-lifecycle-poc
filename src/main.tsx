import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import './styles/tokens.css';
import './styles/global.css';
import './styles/components.css';
import { RoleProvider } from './context/RoleContext';
import { App } from './App';

/* HashRouter: no server rewrites needed, so it works as-is on GitHub
   Pages and inside any subpath. Swap to BrowserRouter at Stage 3 if a
   custom domain with proper rewrites is set up. */

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <RoleProvider>
        <App />
      </RoleProvider>
    </HashRouter>
  </StrictMode>,
);
