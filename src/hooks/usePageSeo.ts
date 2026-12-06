import { useEffect } from 'react';
import { applyDocumentSeo, getCanonicalUrlForPath } from '../utils/seoHelpers';

export function usePageSeo(
  pageId: string,
  defaultTitle: string,
  defaultDescription: string,
  defaultKeywords?: string,
  customCanonical?: string
) {
  useEffect(() => {
    // 1. Immediately apply default SEO & Canonical URL without pulling Firebase into the main bundle
    const canonical = customCanonical || (typeof window !== 'undefined' ? getCanonicalUrlForPath(window.location.pathname) : undefined);
    applyDocumentSeo(defaultTitle, defaultDescription, defaultKeywords, canonical);

    // 2. Defer optional Firestore SEO override lookup until after initial paint
    let isMounted = true;
    const timer = window.setTimeout(() => {
      import('../data/seoRegistry')
        .then(({ getSeoForPage }) => getSeoForPage(pageId))
        .then((custom) => {
          if (isMounted && custom) {
            applyDocumentSeo(
              custom.title || defaultTitle,
              custom.description || defaultDescription,
              custom.keywords || defaultKeywords,
              custom.canonicalUrl || canonical
            );
          }
        })
        .catch(() => {});
    }, 150);

    return () => {
      isMounted = false;
      window.clearTimeout(timer);
    };
  }, [pageId, defaultTitle, defaultDescription, defaultKeywords, customCanonical]);
}

