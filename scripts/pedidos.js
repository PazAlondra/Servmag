import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { formatoMedidas, tecnicas, temas, tipos } from '../personalizados.js';
import { supabaseConfig, supabaseRequest, tablePath } from '../server/supabase.js';

const folio = process.argv[2]?.toUpperCase();
const print = value => console.log(JSON.stringify(value, null, 2));

function showDetail(row, custom) {
  if (!row) { console.log('No se encontró ese folio.'); return; }
  const common = { folio: row.id, fecha: row.created, correo: row.email };
  if (custom) {
    const details = row.details;
    print({
      ...common, tipo: tipos[details.tipo], medidas: formatoMedidas(details.forma, details.medidas), cantidad: details.cantidad,
      bordado: details.bordado ? {
        tecnica: tecnicas[details.bordado.tecnica], tema: temas[details.bordado.tema].nombre, figura: details.bordado.figura,
      } : null,
      orilla: details.orilla, colores: details.colores, notas: details.notas,
    });
  } else {
    print({
      ...common, subtotalMXN: row.total / 100, entrega: row.delivery,
      piezas: row.items.map(({ name, price, quantity }) => ({ nombre: name, precioMXN: price / 100, cantidad: quantity })),
    });
  }
}

function showList(orders, custom) {
  const rows = [
    ...orders.map(row => ({ folio: row.id, fecha: row.created, tipo: 'Catálogo', subtotalMXN: row.total / 100 })),
    ...custom.map(row => ({ folio: row.id, fecha: row.created, tipo: 'Personalizado', subtotalMXN: null })),
  ].sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha));
  if (rows.length) console.table(rows);
  else console.log('Todavía no hay pedidos.');
}

async function showRemote(config) {
  const request = supabaseRequest(config);
  async function list(table, select) {
    const rows = [];
    for (let offset = 0; ; offset += 100) {
      const page = await request(tablePath(table, { select, order: 'created.desc,id.asc', limit: '100', offset: String(offset) }), { admin: true });
      rows.push(...page);
      if (page.length < 100) return rows;
    }
  }
  if (folio) {
    const custom = folio.startsWith('P-');
    const table = custom ? 'trama_personalizados' : 'trama_pedidos';
    const [row] = await request(tablePath(table, { id: 'eq.' + folio, limit: '1' }), { admin: true });
    if (row) {
      const account = await request('/auth/v1/admin/users/' + encodeURIComponent(row.user_id), { admin: true });
      row.email = (account.user ?? account).email;
    }
    showDetail(row, custom);
    return;
  }
  const [orders, custom] = await Promise.all([list('trama_pedidos', 'id,created,total'), list('trama_personalizados', 'id,created')]);
  showList(orders, custom);
}

function showLocal() {
  const path = process.env.DATABASE_PATH || resolve('data', 'tienda.sqlite');
  if (!existsSync(path)) { console.log('Todavía no hay una base de datos de pedidos.'); return; }
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const hasCustom = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'custom_orders'").get();
    if (folio) {
      const custom = folio.startsWith('P-');
      if (custom && !hasCustom) { showDetail(null, true); return; }
      const table = custom ? 'custom_orders' : 'orders';
      const row = db.prepare(`SELECT pedidos.*, users.email FROM ${table} pedidos JOIN users ON users.id = pedidos.user_id WHERE pedidos.id = ?`).get(folio);
      if (row && custom) row.details = JSON.parse(row.details);
      if (row && !custom) { row.items = JSON.parse(row.items); row.delivery = JSON.parse(row.delivery); }
      showDetail(row, custom);
    } else {
      showList(db.prepare('SELECT id, created, total FROM orders').all(),
        hasCustom ? db.prepare('SELECT id, created FROM custom_orders').all() : []);
    }
  } finally { db.close(); }
}

const remote = supabaseConfig();
if (remote) await showRemote(remote);
else showLocal();
