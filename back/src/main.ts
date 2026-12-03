import { trustedProxies } from './proxy.ts';
import { createBack } from './server.ts';

const PRODUCT_NAME = process.env.PRODUCT_NAME;
if (!PRODUCT_NAME) throw new Error('PRODUCT_NAME is required');

createBack(PRODUCT_NAME, new URL(process.env.API_URL!), trustedProxies(process.env.TRUST_PROXY ?? '')).listen(Number(process.env.PORT));
