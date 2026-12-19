import '../styles/tokens.css';
import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { getGuideBySlug } from './guidesData';
import { GuidePage } from './GuidePage';
import { GuidesIndexPage } from './GuidesIndexPage';

const container = document.getElementById('root');
if (container) {
  const slug = document.body.dataset.guideSlug ?? 'index';
  const guide = slug === 'index' ? undefined : getGuideBySlug(slug);
  const element = (
    <StrictMode>
      {guide ? <GuidePage guide={guide} /> : <GuidesIndexPage />}
    </StrictMode>
  );

  if (container.hasChildNodes()) {
    hydrateRoot(container, element);
  } else {
    createRoot(container).render(element);
  }
}
