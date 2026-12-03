import { createBack } from './server.ts';

createBack().listen(Number(process.env.PORT));
