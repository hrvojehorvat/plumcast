import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// expo-sqlite doesn't run in Node: the same tables in Node's own SQLite, behind the few async calls live.ts uses.
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`
  CREATE TABLE favorites (playlist_id INTEGER NOT NULL, kind TEXT NOT NULL, item_id TEXT NOT NULL, added_at INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, kind, item_id));
  CREATE TABLE recents (playlist_id INTEGER NOT NULL, kind TEXT NOT NULL, item_id TEXT NOT NULL, watched_at INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, kind, item_id));
`);
type Param = string | number | null;
const fakeDb = {
  runAsync: async (sql: string, ...params: Param[]) => ({ changes: Number(sqlite.prepare(sql).run(...params).changes) }),
  getFirstAsync: async (sql: string, ...params: Param[]) => sqlite.prepare(sql).get(...params) ?? null,
  getAllAsync: async (sql: string, ...params: Param[]) => sqlite.prepare(sql).all(...params),
};
vi.mock('./db', () => ({ getDb: async () => fakeDb }));

const { addRecent, clearList, removeFromList, restoreToList, setFavorite } = await import('./live');

const ids = (table: 'favorites' | 'recents', playlistId = 1) =>
  sqlite.prepare(`SELECT item_id FROM ${table} WHERE playlist_id = ? AND kind = 'live' ORDER BY ${table === 'favorites' ? 'added_at' : 'watched_at'} DESC`)
    .all(playlistId).map((r) => r.item_id);

beforeEach(() => sqlite.exec('DELETE FROM favorites; DELETE FROM recents;'));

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
