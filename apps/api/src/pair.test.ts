import { expect, test } from 'bun:test';
import { parse, pair } from './pair';

test('parse skips header/blank/invalid lines and keeps names with commas', () => {
  expect(parse('id,name\n6701000001,ก ข\n\n6701000002,Doe, Jr.\n123')).toEqual([
    { id: '6701000001', name: 'ก ข' },
    { id: '6701000002', name: 'Doe, Jr.' },
  ]);
});

test('every junior gets one senior, load is balanced', () => {
  const s = [1, 2, 3].map(i => ({ id: `660000000${i}`, name: '' }));
  const j = Array.from({ length: 10 }, (_, i) => ({ id: `67000000${String(i).padStart(2, '0')}`, name: '' }));
  const rows = pair(s, j);
  expect(new Set(rows.map(r => r.junior.id)).size).toBe(10);
  expect(s.map(x => rows.filter(r => r.senior.id === x.id).length).sort()).toEqual([3, 3, 4]);
});
