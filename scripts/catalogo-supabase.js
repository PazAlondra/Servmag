import { readFileSync } from 'node:fs';
import { supabaseConfig, supabaseRequest, tablePath } from '../server/supabase.js';

const update = supabaseConfig();
if (!update) throw new Error('Configura Supabase en .env antes de subir el catálogo.');
const request = supabaseRequest(update);
const products = JSON.parse(readFileSync(new URL('../catalogo.json', import.meta.url), 'utf8'));
await request(tablePath('trama_productos', { on_conflict: 'id' }), {
  method: 'POST',
  admin: true,
  prefer: 'resolution=merge-duplicates,return=minimal',
  body: products.map(item => ({
    id: item.id, name: item.name, category: item.category, price: item.price,
    image: item.image, thumbnail: item.thumbnail, themes: item.themes,
  })),
});
console.log(`${products.length} piezas sincronizadas en Supabase.`);
