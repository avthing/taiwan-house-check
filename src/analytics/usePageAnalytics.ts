import { useEffect, useRef } from 'react';
import { useConsent } from '../consent/consent';
import type { AnalyticsPage } from './events';
import { track } from './track';

export function usePageAnalytics(page: AnalyticsPage): void {
  const consent = useConsent();
  const sent = useRef(false);
  useEffect(() => {
    if (consent !== 'granted') {
      sent.current = false;
      return;
    }
    if (sent.current) return;
    sent.current = true;
    track('page_view', { page });
    if (page === 'sources') track('source_view', {});
  }, [page, consent]);
}
