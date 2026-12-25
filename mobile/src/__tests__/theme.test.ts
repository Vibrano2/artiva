import {test} from 'node:test';
import assert from 'node:assert';
import {naira,asList,TRADES} from '../lib/theme.ts';
test('naira formats kobo',()=>{ assert.equal(naira(1245000),'₦12,450'); assert.equal(naira('x'),'—'); });
test('asList unwraps',()=>{ assert.deepEqual(asList({items:[1]}),[1]); assert.deepEqual(asList(null),[]); });
test('trades present',()=>{ assert.ok(TRADES.includes('Plumbers')); });
