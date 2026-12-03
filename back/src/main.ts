import { trustedProxies } from './proxy.ts';
import { createBack } from './server.ts';
import { createTileProxy } from './tile-proxy.ts';

const PRODUCT_NAME = process.env.PRODUCT_NAME;
if (!PRODUCT_NAME) throw new Error('PRODUCT_NAME is required');
// The reverse proxies in front of back whose X-Forwarded-For counts; set explicitly, empty when back is the edge (dev).
const TRUST_PROXY = process.env.TRUST_PROXY;
if (TRUST_PROXY === undefined) throw new Error('TRUST_PROXY is required (empty when back is the edge)');

// Globe tiles: up to 64 MB cached, and an upstream that takes over 10 s fails the tile.
const tiles = createTileProxy(64 * 1024 * 1024, 10_000);
createBack(PRODUCT_NAME, new URL(process.env.API_URL!), tiles, trustedProxies(TRUST_PROXY)).listen(Number(process.env.PORT));
