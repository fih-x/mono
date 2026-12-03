import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Answer } from '../src/components/Answer.tsx';
import { PinCard } from '../src/components/PinCard.tsx';
import { boundsView, placesOf } from '../src/globe-data.ts';

const PINS = { type: 'map_pins', schema: ['Name', 'Latitude', 'Longitude'], list: [{ Name: 'Gelati am See', Latitude: 47.355, Longitude: 8.556 }, { Name: 'Dieci', Latitude: 47.374, Longitude: 8.544 }, { Name: 'No place', Latitude: '47', Longitude: 8.5 }, { Name: 'Off the map', Latitude: 95, Longitude: 8.5 }] };
const CANDIDATES = { type: 'candidates_list', schema: ['Name', 'Latitude', 'Longitude', 'Source'], list: [{ Name: 'Eisvogel', Latitude: 47.379, Longitude: 8.527, Source: 'https://zentrale.ch' }] };

test('map_pins and located candidates become places; items without numeric coordinates in range do not', () => {
	assert.deepEqual(placesOf([PINS, CANDIDATES, { type: 'info', msg: 'x' }]).map((place) => [place.fields.Name, place.lon, place.lat]), [['Gelati am See', 8.556, 47.355], ['Dieci', 8.544, 47.374], ['Eisvogel', 8.527, 47.379]]);
	assert.deepEqual(boundsView(placesOf([PINS, CANDIDATES])), { lon: (8.556 + 8.527) / 2, lat: (47.355 + 47.379) / 2, scale: 'city' });
	assert.equal(boundsView([{ lon: -74, lat: 40.7, fields: {} }, { lon: 8.5, lat: 47.4, fields: {} }]).scale, 'continent');
});

test('the thread notes map_pins instead of printing their JSON', () => {
	const html = renderToStaticMarkup(createElement(Answer, { text: JSON.stringify([PINS]) }));
	assert.equal(html, '<p class="small muted">2 places shown on the globe.</p>');
});

test('a pin card shows every field as text, links only https URLs, and renders hostile text inert', () => {
	const fields = { Name: '<img src=x onerror=alert(1)>', Source: 'https://zentrale.ch', Other: 'javascript:alert(1)', Rating: { stars: 4 }, Latitude: 47.379 };
	const html = renderToStaticMarkup(createElement(PinCard, { fields, x: 100, y: 50, onClose() {} }));
	assert.ok(!html.includes('<img') && html.includes('&lt;img src=x onerror=alert(1)&gt;'));
	assert.ok(html.includes('<a href="https://zentrale.ch" target="_blank" rel="noreferrer">https://zentrale.ch</a>'));
	assert.ok(!html.includes('href="javascript') && html.includes('<dd>javascript:alert(1)</dd>'));
	assert.ok(html.includes('<dd>{&quot;stars&quot;:4}</dd>') && html.includes('<dd>47.379</dd>'));
});
