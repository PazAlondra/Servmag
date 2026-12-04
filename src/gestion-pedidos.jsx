import { useEffect, useRef, useState } from 'react';
import { MessageCircle, PackageCheck, RefreshCw, Truck } from 'lucide-react';
import { formatoMedidas, tecnicas, tipos } from '../personalizados.js';

const date = value => new Date(value).toLocaleDateString('es-MX');
const money = cents => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(cents / 100);
const estados = { pendiente: 'Pendiente', enviado: 'Enviado', recibido: 'Recibido', cancelado: 'Cancelado' };

function DatosPedido({ order, custom }) {
  if (!custom) return <>
    <ul className="sales-lines">{order.items?.map(item => <li key={item.id}>{item.quantity} × {item.name}</li>)}</ul>
    <strong>{money(order.total)}</strong>
    {order.delivery && <address>{order.delivery.name}<br />{order.delivery.phone}<br />{order.delivery.address}</address>}
  </>;
  const details = order.details;
  return <>
    <p>{details.cantidad} × {tipos[details.tipo]} · {formatoMedidas(details.forma, details.medidas)}</p>
    <p>{details.bordado ? `${tecnicas[details.bordado.tecnica]} · ${details.bordado.figura}` : 'Sin bordado'}
      {details.orilla !== null && (details.orilla ? ' · Con orilla' : ' · Sin orilla')}</p>
    <div className="sales-swatches" aria-label="Colores solicitados">
      {details.colores?.map(color => <span key={color}><i style={{ backgroundColor: color }} />{color}</span>)}
    </div>
    {details.notas && <p>{details.notas}</p>}
  </>;
}

function Conversacion({ id, api, close }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const retry = useRef(null);

  async function load() {
    setBusy(true);
    setError('');
    try { setMessages((await api('conversacion', 'POST', { id })).messages); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  useEffect(() => { load(); }, [id]);

  async function send(event) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || busy) return;
    const requestId = retry.current?.message === message ? retry.current.requestId : crypto.randomUUID();
    retry.current = { message, requestId };
    setBusy(true);
    setError('');
    try {
      setMessages((await api('conversacion', 'POST', { id, message, requestId })).messages);
      retry.current = null;
      setDraft('');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  return <section className="sales-conversation">
    <div className="sales-toolbar">
      <h3>Conversación · {id}</h3>
      <button type="button" className="text-button" onClick={close}>Volver a pedidos</button>
    </div>
    <div className="sales-messages" role="log" aria-label="Mensajes del pedido">
      {messages.map(message => <article key={message.origen + message.clave} data-sender={message.origen}>
        <small>{message.origen === 'vendedor' ? 'Vendedor' : 'Cliente'} · {date(message.fecha)}</small>
        <p>{message.cuerpo}</p>
      </article>)}
      {!busy && !messages.length && <p>Aún no hay mensajes.</p>}
    </div>
    <form className="form-stack" onSubmit={send}>
      <label>Mensaje<textarea rows={3} value={draft} onChange={event => setDraft(event.target.value)} maxLength={1000} required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={busy || !draft.trim()}>Enviar mensaje</button>
        <button type="button" className="secondary" disabled={busy} onClick={load}>Actualizar mensajes</button>
      </div>
    </form>
  </section>;
}

export default function GestionPedidos({ api, seller = false, onInventory }) {
  const [tab, setTab] = useState('regular');
  const [orders, setOrders] = useState(null);
  const [contact, setContact] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endpoint = seller ? 'ventas' : 'seguimiento';

  async function load() {
    setBusy(true);
    setError('');
    try { setOrders(await api(endpoint)); }
    catch (failure) {
      if (!seller && failure.status === 404) {
        try {
          const [regular, custom] = await Promise.all([api('pedidos'), api('pedidos-personalizados')]);
          setOrders({ regular: regular.orders, custom: custom.orders, legacy: true });
        } catch (fallback) { setError(fallback.message); }
      } else setError(failure.message);
    } finally { setBusy(false); }
  }
  useEffect(() => { load(); }, [endpoint]);

  async function change(order, status) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api(endpoint, 'POST', { id: order.id, custom: tab === 'custom', status });
      onInventory?.();
      await load();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  if (contact) return <Conversacion key={contact} id={contact} api={api} close={() => setContact(null)} />;
  const custom = tab === 'custom';
  return <section className="sales-panel">
    <div className="sales-toolbar">
      <div className="account-tabs" role="group" aria-label="Tipo de pedido">
        <button type="button" aria-pressed={!custom} onClick={() => setTab('regular')}>Catálogo</button>
        <button type="button" aria-pressed={custom} onClick={() => setTab('custom')}>Personalizados</button>
      </div>
      <button type="button" className="icon-button" aria-label="Actualizar pedidos" disabled={busy} onClick={load}><RefreshCw size={19} /></button>
    </div>
    {error && <p className="error sales-error" role="alert">{error}</p>}
    {busy && !orders && <p role="status">Cargando pedidos…</p>}
    {orders && !orders[tab].length && <p className="sales-empty">Aún no hay pedidos {custom ? 'personalizados' : 'de catálogo'}.</p>}
    {orders?.[tab].map(order => {
      const status = order.estado ?? 'pendiente';
      return <article className="sales-order" key={order.id}>
        <div className="sales-order-heading">
          <div><h3>{order.id}</h3><small>{date(order.created)}</small></div>
          <span className="sales-status" data-status={status}>{custom && status === 'pendiente' ? 'Por cotizar' : estados[status]}</span>
        </div>
        <DatosPedido order={order} custom={custom} />
        <div className="sales-actions">
          {seller && status === 'pendiente' && <>
            <button className="primary" type="button" disabled={busy} onClick={() => change(order, 'enviado')}><Truck size={17} />Aceptar y marcar enviado</button>
            <button className="secondary" type="button" disabled={busy} onClick={() => change(order, 'cancelado')}>Cancelar pedido</button>
          </>}
          {!seller && status === 'enviado' && <button className="primary" type="button" disabled={busy} onClick={() => change(order, 'recibido')}>
            <PackageCheck size={17} />Marcar como recibido
          </button>}
          {custom && !orders.legacy && <button className="secondary" type="button" onClick={() => setContact(order.id)}><MessageCircle size={17} /> Contacto</button>}
        </div>
      </article>;
    })}
  </section>;
}
