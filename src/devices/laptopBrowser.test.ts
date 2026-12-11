import { expect, it } from 'vitest';
import { browserLinkAddress, browserPageDocument, emptyBrowser, parseBrowserPage, withBrowserPage } from './laptopData';

it('takes the HTML document out of a model reply', () => {
  const page = parseBrowserPage('Here you go:\n```html\n<!doctype html><html><head><title>Frog Bank</title></head><body>Hi</body></html>\n```\nEnjoy!', 'frog.bank');
  expect(page).toMatchObject({ title: 'Frog Bank' });
  expect(page?.html?.endsWith('</html>')).toBe(true);
  // A reply cut off by the token limit still shows.
  expect(parseBrowserPage('<html><body><h1>Cut', 'a.b')).toMatchObject({ title: 'a.b', html: '<html><body><h1>Cut' });
  expect(parseBrowserPage('Sorry, I cannot do that.', 'a.b')).toBeNull();
});

it('puts the no-network policy before anything the page brings', () => {
  const doc = browserPageDocument('<!doctype html><html><head><script>evil()</script></head></html>');
  expect(doc.indexOf('Content-Security-Policy')).toBeLessThan(doc.indexOf('evil()'));
  expect(doc).toContain("default-src 'none'");
  expect(doc.match(/<!doctype/gi)).toHaveLength(1);
});

it('turns page links into laptop browser addresses', () => {
  expect(browserLinkAddress('https://news.local/a', 'frog.bank')).toBe('news.local/a');
  expect(browserLinkAddress('/loans', 'frog.bank/home')).toBe('frog.bank/loans');
  expect(browserLinkAddress('?q=fly+soup', 'frog.bank/find')).toBe('frog.bank/find?q=fly+soup');
  expect(browserLinkAddress('mailto:x@y.z', 'frog.bank')).toBeNull();
});

it('keeps only pages that can still be reached', () => {
  let data = { ...emptyBrowser(), bookmarks: [{ url: 'p0', title: 'P0' }] };
  for (let i = 0; i < 30; i += 1) data = withBrowserPage(data, `p${i}`, { title: `P${i}`, body: [], html: '<html></html>' });
  expect(Object.keys(data.pages)).toHaveLength(21);
  expect(data.pages.p0).toBeDefined();
  expect(withBrowserPage(data, 'p29', { title: 'again', body: [] }).history).toEqual(data.history);
});
