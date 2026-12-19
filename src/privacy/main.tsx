import { createRoot, hydrateRoot } from 'react-dom/client';
import { PrivacyPage } from './PrivacyPage';
import '../styles/tokens.css';

const rootEl = document.getElementById('root')!;
if (rootEl.hasChildNodes()) {
  hydrateRoot(rootEl, <PrivacyPage />);
} else {
  createRoot(rootEl).render(<PrivacyPage />);
}
