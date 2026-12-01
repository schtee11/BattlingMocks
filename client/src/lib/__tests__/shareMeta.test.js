import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { injectMeta, shareMetaFor } from '../../../netlify/shared/shareMeta.js';

const html = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
const share = {
  slug: 'LqEvHTJd', team: 'NYJ', updated_at: '2026-12-01T02:50:40.710Z',
  summary: { name: 'Win "now" <plan> $1', season: 2027, team: 'NYJ', before: { space: 94.3e6 }, after: { space: -2e6 },
    items: [{ type: 'resign' }, { type: 'trade' }], draft: { count: 9 } },
};

describe('shared link meta', () => {
  const m = shareMetaFor(share, { origin: 'https://gmdesk.net', api: 'https://api.example' });
  it('describes the plan', () => {
    expect(m.description).toBe('Cap space $94.3M → $2.0M over. 1 kept, 1 trade, 9 rookies. Built on GM Desk, the NFL offseason simulator.');
    expect(m.image).toBe(`https://api.example/api/offseasons/shared/LqEvHTJd/card.png?v=${Date.parse(share.updated_at)}`);
  });
  it('replaces every default tag, escaped', () => {
    const out = injectMeta(html, m);
    expect(out).toContain('<title>Win &quot;now&quot; &lt;plan&gt; $1 · 2027 NYJ offseason · GM Desk</title>');
    expect(out).toContain('<meta property="og:url" content="https://gmdesk.net/o/LqEvHTJd"');
    expect(out).toContain('<link rel="canonical" href="https://gmdesk.net/o/LqEvHTJd"');
    expect(out.match(/card\.png\?v=/g)).toHaveLength(2); // og:image + twitter:image
    expect(out).not.toContain('og-image.png');
    expect(out).not.toMatch(/content="[^"]*<plan>/);
  });
});
