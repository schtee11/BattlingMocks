import { describe, it, expect } from 'vitest';
import { marketApy, playerAge } from '../contractOffers.js';
import { buildMarket } from '../freeAgency.js';

describe('market value from comparable contracts', () => {
  const p = { id: 1, name: 'X', pos: 'ED', team: 'LAR', apy: 1.9e6, signed: 2023, draft: { year: 2023, round: 3 }, valuation: { apy: 28.6e6, years: 2, age: 29 } };
  it('uses the valuation over the age-factor estimate', () => {
    expect(marketApy(p, 2027)).toBe(28.6e6);
    expect(playerAge(p, 2027)).toBe(29);
    const [e] = buildMarket([p], { season: 2027, team: 'NYJ', seed: 's' });
    expect(e.market).toBe(28.6e6);
    expect(e.ideal).toBe(2);
  });
  it('falls back to the estimate without one', () => {
    const q = { ...p, valuation: undefined };
    expect(marketApy(q, 2027)).toBe(Math.round((1.9e6 * 1.35) / 1e5) * 1e5);
  });
});
