import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { Page } from './Page.tsx';

const DIST = new URL('../dist/', import.meta.url);

mkdirSync(DIST, { recursive: true });
writeFileSync(new URL('index.html', DIST), `<!doctype html>${renderToStaticMarkup(<Page />)}`);
copyFileSync(new URL('../style.css', import.meta.url), new URL('style.css', DIST));
