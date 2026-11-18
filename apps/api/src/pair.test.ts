import { expect, test } from 'bun:test';
import { assign, parse, pair } from './pair';
import { imageType } from './image';

test('parse skips header/blank/invalid lines, keeps names with commas, reads capacity', () => {
  expect(parse('id,name\n6701000001,ก ข\n\n6701000002,Doe, Jr.\n6701000003,ค ง,3\n6701000004,2\n123')).toEqual([
    { id: '6701000001', name: 'ก ข', cap: 1 },
    { id: '6701000002', name: 'Doe, Jr.', cap: 1 },
    { id: '6701000003', name: 'ค ง', cap: 3 },
    { id: '6701000004', name: '', cap: 2 },
  ]);
});

const people = (n: number, prefix: string, cap = 1) =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}${String(i).padStart(4, '0')}`, name: '', cap }));
const load = (s: { id: string }[], rows: ReturnType<typeof pair>) => s.map(x => rows.filter(r => r.senior.id === x.id).length);

test('every junior gets one senior, load is balanced', () => {
  const s = people(3, '660000', 4), rows = pair(s, people(10, '670000'));
  expect(new Set(rows.map(r => r.junior.id)).size).toBe(10);
  expect(load(s, rows).sort()).toEqual([3, 3, 4]);
});

test('capacity is respected: everyone gets one before anyone gets a second', () => {
  const s = [...people(2, '660000', 1), ...people(2, '660001', 3)];
  expect(load(s, pair(s, people(4, '670000')))).toEqual([1, 1, 1, 1]);
  const seven = load(s, pair(s, people(7, '670000')));
  expect(seven.slice(0, 2)).toEqual([1, 1]);
  expect(seven.slice(2).sort()).toEqual([2, 3]);
  expect(load(s, pair(s, people(8, '670000')))).toEqual([1, 1, 3, 3]);
  expect(() => pair(s, people(9, '670000'))).toThrow();
});

test('imageType sniffs magic bytes', () => {
  const b = (...x: (number | string)[]) => new Uint8Array(x.flatMap(v => typeof v === 'string' ? [...v].map(c => c.charCodeAt(0)) : [v]));
  expect(imageType(b(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
  expect(imageType(b(0x89, 'PNG\r\n'))).toBe('image/png');
  expect(imageType(b('RIFF', 0, 0, 0, 0, 'WEBP'))).toBe('image/webp');
  expect(imageType(b('<html>'))).toBeNull();
});

test('assign: drops empty slots of seniors with most slots first, keeps everyone\'s last slot', () => {
  const sl = (id: string, senior: string, used = false) => ({ id, senior, used });
  const slots = [sl('R001', 'A'), sl('R002', 'A'), sl('R003', 'A', true), sl('R004', 'B'), sl('R005', 'C', true)];
  const kept = (k: number) => assign(slots, people(k, '680000')).map(r => r.slot).sort();
  expect(kept(3)).toEqual(['R003', 'R004', 'R005']); // A loses empty slots, B keeps its only one
  expect(kept(2)).toEqual(['R003', 'R005']); // unavoidable: B (only slot, no hints) goes
  expect(kept(5)).toEqual(['R001', 'R002', 'R003', 'R004', 'R005']);
  expect(() => assign(slots, people(6, '680000'))).toThrow();
});
