export function getCanonicalUrlForPath(pathname: string): string {
  const BASE_URL = 'https://protoolbox.in';
  if (!pathname || pathname === '/') return `${BASE_URL}/`;
  const cleanPath = pathname.replace(/\/+$/, '');
  return `${BASE_URL}${cleanPath}`;
}

function setMetaTag(attrName: 'name' | 'property', attrValue: string, content: string) {
  let element = document.querySelector(`meta[${attrName}="${attrValue}"]`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attrName, attrValue);
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
}

export function setCanonicalUrl(url: string) {
  if (typeof document === 'undefined') return;
  let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);

  setMetaTag('property', 'og:url', url);
  setMetaTag('property', 'twitter:url', url);
}

export function applyDocumentSeo(
  title: string,
  description: string,
  keywords?: string,
  canonicalUrl?: string,
  imageUrl?: string
) {
  if (title) {
    document.title = title;
    setMetaTag('name', 'title', title);
    setMetaTag('property', 'og:title', title);
    setMetaTag('property', 'twitter:title', title);
  }
  if (description) {
    setMetaTag('name', 'description', description);
    setMetaTag('property', 'og:description', description);
    setMetaTag('property', 'twitter:description', description);
  }
  if (keywords) {
    setMetaTag('name', 'keywords', keywords);
  }
  if (canonicalUrl) {
    setCanonicalUrl(canonicalUrl);
  }
  if (imageUrl && !imageUrl.startsWith('data:')) {
    setMetaTag('property', 'og:image', imageUrl);
    setMetaTag('property', 'twitter:image', imageUrl);
  }
}
