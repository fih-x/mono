import { createBack } from './server.ts';

createBack(process.env.PRODUCT_NAME ?? 'fih').listen(Number(process.env.PORT));
