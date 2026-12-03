import { createServer } from 'vite';
import { start } from './server/index.js';

const vite = await createServer({ server: { middlewareMode: true } });
start(vite.middlewares);
