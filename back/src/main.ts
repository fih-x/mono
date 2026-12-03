import { createBack } from './server.ts';

createBack(process.env.PRODUCT_NAME ?? 'fih', new URL(process.env.API_URL!)).listen(Number(process.env.PORT));
