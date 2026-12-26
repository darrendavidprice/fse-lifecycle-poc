import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
// Fonts are served with the site, never from a third party. The licence
// texts ship in public/licences/. latin-ext covers accented names.
import '@fontsource/hepta-slab/latin-600.css';
import '@fontsource/hepta-slab/latin-ext-600.css';
import '@fontsource/hepta-slab/latin-700.css';
import '@fontsource/hepta-slab/latin-ext-700.css';
import '@fontsource/libre-franklin/latin-400.css';
import '@fontsource/libre-franklin/latin-ext-400.css';
import '@fontsource/libre-franklin/latin-500.css';
import '@fontsource/libre-franklin/latin-ext-500.css';
import '@fontsource/libre-franklin/latin-600.css';
import '@fontsource/libre-franklin/latin-ext-600.css';
import '@fontsource/libre-franklin/latin-700.css';
import '@fontsource/libre-franklin/latin-ext-700.css';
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
