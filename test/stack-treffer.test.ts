import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kommtVor, treffer, trefferZuerst } from '../lib/stack-treffer.ts';

test('kommtVor: Java trifft nicht in JavaScript, SQL nicht in MySQL', () => {
  assert.equal(kommtVor('Java', 'Wir nutzen JavaScript'), false);
  assert.equal(kommtVor('SQL', 'Erfahrung mit MySQL'), false);
  assert.equal(kommtVor('Java', 'Java, Spring'), true);
  assert.equal(kommtVor('SQL', 'gute SQL-Kenntnisse'), true);
});

test('kommtVor: Node.js trifft NodeJS und Node js, Groß/klein egal', () => {
  assert.equal(kommtVor('Node.js', 'Backend mit NodeJS'), true);
  assert.equal(kommtVor('Node.js', 'node js'), true);
  assert.equal(kommtVor('Next.js', 'nextjs'), true);
});

test('kommtVor: Klammerzusatz zählt nicht mit, Sonderzeichen sind escaped', () => {
  assert.equal(kommtVor('Lokale LLMs (llama.cpp)', 'Erfahrung mit lokale LLMs'), true);
  assert.equal(kommtVor('C++', 'C++ und Qt'), true);
  assert.equal(kommtVor('C++', 'C und Qt'), false);
});

test('treffer: HTML wird entfernt, Reihenfolge wie Eingabe, ohne Dubletten', () => {
  assert.deepEqual(treffer(['React', 'Docker', 'React', 'PHP'], '<li>Docker</li><li>React</li>'), ['React', 'Docker']);
});

test('trefferZuerst: stabil, Treffer nach vorne', () => {
  assert.deepEqual(trefferZuerst(['a', 'b', 'c', 'd'], x => (x === 'c' ? 2 : x === 'd' ? 1 : 0)), ['c', 'd', 'a', 'b']);
});
