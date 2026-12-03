import { randomBytes } from 'node:crypto';
import { validarPersonalizado } from '../personalizados.js';
import { requireCondition, text } from './http.js';

export function catalogOrder(body, catalog) {
  const { items, delivery } = body;
  requireCondition(Array.isArray(items) && items.length > 0 && items.length <= 100, 400, 'Agrega entre 1 y 100 modelos a tu bolsa.');
  const shipping = { name: text(delivery?.name, 100), phone: text(delivery?.phone, 30), address: text(delivery?.address, 300) };
  requireCondition(shipping.name.length >= 2 && shipping.phone.replace(/\D/g, '').length >= 7 && shipping.address.length >= 10, 400, 'Completa tu nombre, teléfono y domicilio.');
  const ids = new Set();
  const lines = items.map(line => {
    const item = catalog.get(line?.id);
    requireCondition(item && !ids.has(item.id) && Number.isInteger(line.quantity) && line.quantity >= 1 && line.quantity <= 20, 400, 'Revisa las piezas y cantidades de tu bolsa.');
    ids.add(item.id);
    return { id: item.id, name: item.name, price: item.price, quantity: line.quantity };
  });
  const order = {
    id: randomBytes(6).toString('hex').toUpperCase(),
    created: new Date().toISOString(),
    total: lines.reduce((total, line) => total + line.price * line.quantity, 0),
    items: lines,
  };
  return { order, shipping };
}

export function customOrder(body) {
  const { error, pedido } = validarPersonalizado(body);
  requireCondition(pedido, 400, error);
  return { id: 'P-' + randomBytes(6).toString('hex').toUpperCase(), created: new Date().toISOString(), details: pedido };
}
