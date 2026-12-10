import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './ErrorBoundary';
import { TaipeiMap } from './TaipeiMap';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <TaipeiMap />
  </ErrorBoundary>,
);
