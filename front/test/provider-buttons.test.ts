import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProviderButtons } from '../src/components/ProviderButtons.tsx';

test('the Google button passes on the authorize request that sent the user to sign in', () => {
	const search = '?response_type=code&client_id=front&redirect_uri=http%3A%2F%2Fx%2Fapp%2Fregion&state=s';
	Object.assign(globalThis, { location: { search } });
	assert.ok(renderToStaticMarkup(createElement(ProviderButtons)).includes(`href="/api/auth/oauth/google/start${search.replaceAll('&', '&amp;')}"`));
});
