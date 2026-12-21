import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// expo-sqlite doesn't run in Node: the same tables in Node's own SQLite, behind the few async calls live.ts uses.
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`
  CREATE TABLE favorites (playlist_id INTEGER NOT NULL, kind TEXT NOT NULL, item_id TEXT NOT NULL, added_at INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, kind, item_id));
  CREATE TABLE recents (playlist_id INTEGER NOT NULL, kind TEXT NOT NULL, item_id TEXT NOT NULL, watched_at INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, kind, item_id));
  CREATE TABLE live (playlist_id INTEGER NOT NULL, id TEXT NOT NULL, num INTEGER, name TEXT NOT NULL, logo TEXT, category_id TEXT,
    epg_id TEXT, archive INTEGER NOT NULL, archive_days INTEGER NOT NULL, url TEXT, catchup TEXT, sort INTEGER NOT NULL,
    search TEXT NOT NULL DEFAULT '', PRIMARY KEY (playlist_id, id));
  CREATE TABLE category_prefs (playlist_id INTEGER NOT NULL, kind TEXT NOT NULL, category_id TEXT NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0, position INTEGER, PRIMARY KEY (playlist_id, kind, category_id));
  CREATE TABLE channel_order (playlist_id INTEGER NOT NULL, list TEXT NOT NULL, channel_id TEXT NOT NULL, position INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, list, channel_id));
`);
type Param = string | number | null;
const fakeDb = {
  runAsync: async (sql: string, ...params: Param[]) => ({ changes: Number(sqlite.prepare(sql).run(...params).changes) }),
  getFirstAsync: async (sql: string, ...params: Param[]) => sqlite.prepare(sql).get(...params) ?? null,
  getAllAsync: async (sql: string, ...params: Param[]) => sqlite.prepare(sql).all(...params),
  withTransactionAsync: async (task: () => Promise<void>) => {
    sqlite.exec('BEGIN');
    try {
      await task();
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  },
};
vi.mock('./db', () => ({
  getDb: async () => fakeDb,
  insertMany: async (_db: unknown, table: string, columns: readonly string[], rows: readonly Param[][]) => {
    for (const row of rows) sqlite.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`).run(...row);
  },
}));

const { ALL, FAVORITES, RECENT, addRecent, clearList, listChannels, removeFromList, resetChannelOrder, restoreToList, saveChannelOrder, setFavorite } =
  await import('./live');

const ids = (table: 'favorites' | 'recents', playlistId = 1) =>
  sqlite.prepare(`SELECT item_id FROM ${table} WHERE playlist_id = ? AND kind = 'live' ORDER BY ${table === 'favorites' ? 'added_at' : 'watched_at'} DESC`)
    .all(playlistId).map((r) => r.item_id);

beforeEach(() => sqlite.exec('DELETE FROM favorites; DELETE FROM recents; DELETE FROM live; DELETE FROM channel_order;'));

/** Adds channels to a playlist in the provider's order; ids ending in "r" have replays (M3U without catch-up otherwise). */
function addChannels(playlistId: number, category: string, channelIds: string[]) {
  const start = Number(sqlite.prepare('SELECT COUNT(*) AS n FROM live').get()?.n ?? 0);
  channelIds.forEach((id, i) =>
    sqlite.prepare(`INSERT INTO live (playlist_id, id, name, category_id, archive, archive_days, url, sort, search) VALUES (?, ?, ?, ?, ?, 7, ?, ?, ?)`)
      .run(playlistId, id, id, category, id.endsWith('r') ? 1 : 0, 'http://x', start + i, id));
}
const channelIds = async (playlistId: number, list: string, archiveOnly = false) =>
  (await listChannels(playlistId, list, '', archiveOnly)).map((c) => c.id);

describe('removeFromList / restoreToList', () => {
  it('removes a recent and Undo puts it back in the same place', async () => {
    await addRecent(1, 'a', 100);
    await addRecent(1, 'b', 200);
    await addRecent(1, 'c', 300);
    const removed = await removeFromList('recents', 1, 'b');
    expect(removed).toEqual({ list: 'recents', playlistId: 1, channelId: 'b', at: 200 });
    expect(ids('recents')).toEqual(['c', 'a']);
    await restoreToList(removed!);
    expect(ids('recents')).toEqual(['c', 'b', 'a']);
  });

  it('removes a favourite and restores its added time', async () => {
    await setFavorite(1, 'x', true, 10);
    await setFavorite(1, 'y', true, 20);
    const removed = await removeFromList('favorites', 1, 'x');
    expect(removed?.at).toBe(10);
    expect(ids('favorites')).toEqual(['y']);
    await restoreToList(removed!);
    expect(ids('favorites')).toEqual(['y', 'x']);
  });

  it('returns null for a channel that is not in the list', async () => {
    await addRecent(1, 'a', 100);
    expect(await removeFromList('recents', 1, 'zzz')).toBeNull();
    expect(await removeFromList('favorites', 1, 'a')).toBeNull();
    expect(ids('recents')).toEqual(['a']);
  });

  it('touches only the given playlist and list', async () => {
    await addRecent(1, 'a', 100);
    await addRecent(2, 'a', 100);
    await setFavorite(1, 'a', true, 100);
    await removeFromList('recents', 1, 'a');
    expect(ids('recents', 1)).toEqual([]);
    expect(ids('recents', 2)).toEqual(['a']);
    expect(ids('favorites', 1)).toEqual(['a']);
  });

  it('Undo keeps a newer entry that came in after the removal', async () => {
    await addRecent(1, 'a', 100);
    const removed = await removeFromList('recents', 1, 'a');
    await addRecent(1, 'a', 500);
    await restoreToList(removed!);
    expect(sqlite.prepare(`SELECT watched_at FROM recents WHERE item_id = 'a'`).get()?.watched_at).toBe(500);
  });
});

describe('clearList', () => {
  it('empties one list of one playlist and returns the count', async () => {
    await addRecent(1, 'a', 100);
    await addRecent(1, 'b', 200);
    await addRecent(2, 'c', 300);
    await setFavorite(1, 'a', true, 100);
    expect(await clearList('recents', 1)).toBe(2);
    expect(ids('recents', 1)).toEqual([]);
    expect(ids('recents', 2)).toEqual(['c']);
    expect(ids('favorites', 1)).toEqual(['a']);
  });

  it('returns 0 for an empty list', async () => {
    expect(await clearList('favorites', 1)).toBe(0);
  });
});

describe('channel order', () => {
  it('a category keeps the provider order until the user saves one', async () => {
    addChannels(1, 'news', ['a', 'b', 'c']);
    expect(await channelIds(1, 'news')).toEqual(['a', 'b', 'c']);
    await saveChannelOrder(1, 'news', ['c', 'a', 'b']);
    expect(await channelIds(1, 'news')).toEqual(['c', 'a', 'b']);
  });

  it('channels added later go to the end, in the provider order', async () => {
    addChannels(1, 'news', ['a', 'b']);
    await saveChannelOrder(1, 'news', ['b', 'a']);
    addChannels(1, 'news', ['n1', 'n2']);
    expect(await channelIds(1, 'news')).toEqual(['b', 'a', 'n1', 'n2']);
  });

  it('catch-up shows the same order, without the channels that have no replays', async () => {
    addChannels(1, 'news', ['ar', 'b', 'cr', 'dr']);
    await saveChannelOrder(1, 'news', ['dr', 'b', 'ar', 'cr']);
    expect(await channelIds(1, 'news', true)).toEqual(['dr', 'ar', 'cr']);
  });

  it('a search inside the category keeps the order', async () => {
    addChannels(1, 'news', ['xa', 'b', 'xc']);
    await saveChannelOrder(1, 'news', ['xc', 'b', 'xa']);
    expect((await listChannels(1, 'news', 'x')).map((c) => c.id)).toEqual(['xc', 'xa']);
  });

  it('Favorites have their own order, separate from the category', async () => {
    addChannels(1, 'news', ['a', 'b', 'c']);
    await setFavorite(1, 'a', true, 10);
    await setFavorite(1, 'b', true, 20);
    await setFavorite(1, 'c', true, 30);
    expect(await channelIds(1, FAVORITES)).toEqual(['a', 'b', 'c']);
    await saveChannelOrder(1, FAVORITES, ['c', 'b', 'a']);
    await saveChannelOrder(1, 'news', ['b', 'a', 'c']);
    expect(await channelIds(1, FAVORITES)).toEqual(['c', 'b', 'a']);
    expect(await channelIds(1, 'news')).toEqual(['b', 'a', 'c']);
  });

  it('a new favourite goes to the end, also one that was a favourite before', async () => {
    addChannels(1, 'news', ['a', 'b', 'c']);
    await setFavorite(1, 'a', true, 10);
    await setFavorite(1, 'b', true, 20);
    await saveChannelOrder(1, FAVORITES, ['b', 'a']);
    await setFavorite(1, 'b', false);
    await setFavorite(1, 'c', true, 30);
    await setFavorite(1, 'b', true, 40);
    expect(await channelIds(1, FAVORITES)).toEqual(['a', 'c', 'b']);
  });

  it('Undo of a removed favourite puts it back in its place in the user order', async () => {
    addChannels(1, 'news', ['a', 'b', 'c']);
    for (const [id, at] of [['a', 10], ['b', 20], ['c', 30]] as const) await setFavorite(1, id, true, at);
    await saveChannelOrder(1, FAVORITES, ['c', 'a', 'b']);
    const removed = await removeFromList('favorites', 1, 'a');
    expect(await channelIds(1, FAVORITES)).toEqual(['c', 'b']);
    await restoreToList(removed!);
    expect(await channelIds(1, FAVORITES)).toEqual(['c', 'a', 'b']);
  });

  it('Clear favorites also forgets their order', async () => {
    addChannels(1, 'news', ['a', 'b']);
    await setFavorite(1, 'a', true, 10);
    await setFavorite(1, 'b', true, 20);
    await saveChannelOrder(1, FAVORITES, ['b', 'a']);
    await clearList('favorites', 1);
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM channel_order').get()?.n).toBe(0);
  });

  it('reset goes back to the provider order for that list only', async () => {
    addChannels(1, 'news', ['a', 'b']);
    addChannels(1, 'sport', ['s1', 's2']);
    await saveChannelOrder(1, 'news', ['b', 'a']);
    await saveChannelOrder(1, 'sport', ['s2', 's1']);
    await resetChannelOrder(1, 'news');
    expect(await channelIds(1, 'news')).toEqual(['a', 'b']);
    expect(await channelIds(1, 'sport')).toEqual(['s2', 's1']);
  });

  it('a saved order replaces the old one and touches only its playlist', async () => {
    addChannels(1, 'news', ['a', 'b', 'c']);
    addChannels(2, 'news', ['a', 'b', 'c']);
    await saveChannelOrder(1, 'news', ['c', 'b', 'a']);
    await saveChannelOrder(1, 'news', ['b', 'c', 'a']);
    expect(await channelIds(1, 'news')).toEqual(['b', 'c', 'a']);
    expect(await channelIds(2, 'news')).toEqual(['a', 'b', 'c']);
  });

  it('All and Recent have no own order', async () => {
    await expect(saveChannelOrder(1, ALL, ['a'])).rejects.toThrow();
    await expect(saveChannelOrder(1, RECENT, ['a'])).rejects.toThrow();
  });
});
