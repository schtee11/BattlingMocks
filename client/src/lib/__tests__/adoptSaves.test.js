// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

const created = [];
vi.mock('../api.js', () => ({
  api: {
    createOffseason: vi.fn(async (body) => {
      if (body.name === 'Full') { const e = new Error('you can keep up to 30 offseasons'); e.status = 409; throw e; }
      const save = { id: 900 + created.length, ...body };
      created.push(save);
      return save;
    }),
  },
}));

describe('adoptDeviceSaves', () => {
  beforeEach(() => { localStorage.clear(); created.length = 0; vi.resetModules(); });

  it('moves device offseasons into the account and follows the open one', async () => {
    const { createSave, readActive, writeActive, adoptDeviceSaves, listSaves } = await import('../offseasonSaves.js');
    const a = await createSave({ team: 'NYJ', name: 'Jets plan', moves: [{ type: 'release', player: '1' }] }, false);
    await createSave({ team: 'BUF', name: 'Bills plan' }, false);
    writeActive('NYJ', a.id);
    const r = await adoptDeviceSaves();
    expect(r).toEqual({ moved: 2, kept: 0 });
    expect(created.map((s) => s.name).sort()).toEqual(['Bills plan', 'Jets plan']);
    expect(created.find((s) => s.name === 'Jets plan').moves).toEqual([{ type: 'release', player: '1' }]);
    expect(readActive('NYJ')).toBe(String(created.find((s) => s.name === 'Jets plan').id));
    expect(await listSaves('NYJ', false)).toEqual([]);
  });

  it('keeps on the device any it could not move', async () => {
    const { createSave, adoptDeviceSaves, listSaves } = await import('../offseasonSaves.js');
    await createSave({ team: 'NYJ', name: 'Full' }, false);
    await createSave({ team: 'NYJ', name: 'Fine' }, false);
    const r = await adoptDeviceSaves();
    expect(r).toEqual({ moved: 1, kept: 1 });
    expect((await listSaves('NYJ', false)).map((s) => s.name)).toEqual(['Full']);
  });

  it('runs once per page load', async () => {
    const { createSave, adoptDeviceSaves } = await import('../offseasonSaves.js');
    await createSave({ team: 'NYJ', name: 'Once' }, false);
    await Promise.all([adoptDeviceSaves(), adoptDeviceSaves()]);
    expect(created.length).toBe(1);
  });
});
