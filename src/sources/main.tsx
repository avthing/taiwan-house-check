import { createRoot, hydrateRoot } from 'react-dom/client';
import '../styles/tokens.css';
import { SourcesPage } from './SourcesPage';

const rootEl = document.getElementById('root')!;
if (rootEl.hasChildNodes()) {
  hydrateRoot(rootEl, <SourcesPage />);
} else {
  createRoot(rootEl).render(<SourcesPage />);
}
