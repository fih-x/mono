import { test } from 'node:test';
import assert from 'node:assert/strict';
import { styleOf } from '../src/style.ts';

test('the style keeps water, borders and roads and drops the rest, buildings included (they are extruded)', () => {
	const style = (layer: string, properties: Record<string, string | number> = {}) => styleOf(layer, properties);
	assert.deepEqual([style('water'), style('boundary', { admin_level: 2 }), style('boundary', { admin_level: 4 }), style('boundary', { admin_level: 6 })], [0, 1, 2, undefined]);
	assert.equal(style('boundary', { admin_level: 2, maritime: 1 }), undefined);
	assert.deepEqual([style('transportation', { class: 'motorway' }), style('transportation', { class: 'minor' }), style('building'), style('poi')], [3, 4, undefined, undefined]);
	assert.deepEqual(['path', 'track', 'ferry', 'service'].map((name) => style('transportation', { class: name })), [undefined, undefined, undefined, undefined]);
});
