import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowRight, Check, ChevronLeft, ChevronRight, Eye, EyeOff, Heart, KeyRound, LayoutGrid, LockKeyhole, LogOut, Mail,
  Minus, Pause, Play, Plus, Search, ShoppingBag, Sparkles, Store, UserRound, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import products from '../catalogo.json';
import GestionPedidos from './gestion-pedidos.jsx';
import Personalizar from './personalizar.jsx';
import { christmasPhotos, featured, focalPoints } from './seleccion.js';
import './style.css';

const categories = [
  ['todos', 'Todas las piezas'],
  ['servilletas', 'Servilletas'],
  ['manteles', 'Manteles'],
  ['carpetas', 'Carpetas'],
];
const categoryName = Object.fromEntries(categories);
const productMap = new Map(products.map(product => [product.id, product]));
const hasTheme = (item, id) => item.themes.some(theme => theme.id === id);
const christmasItems = products.filter(item => item.category === 'servilletas' && hasTheme(item, 'navidad'));
const mainPhotos = christmasPhotos.map(id => productMap.get(id)).filter(item => item?.category === 'servilletas' && hasTheme(item, 'navidad'));
const heroItems = [...new Set([...mainPhotos, ...christmasItems, ...products])].slice(0, 3);
const orderedProducts = [...new Set([...mainPhotos, ...featured.map(id => productMap.get(id)).filter(Boolean), ...products])];
const pagePath = location.pathname.replace(/\/$/, '');
const catalogView = new URLSearchParams(location.search).get('vista');
const isCustomPage = pagePath === '/pedidos-personalizados';
const isWelcome = !pagePath && location.hash !== '#coleccion' && catalogView !== 'favoritos';
const catalogPage = '/coleccion#coleccion';
if (isCustomPage) document.title = 'Pedidos personalizados | ServimaG';
if (pagePath === '/coleccion') document.title = 'Colección | ServimaG';
const formatPrice = cents => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(cents / 100);
const normalize = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const pageSize = 12;

function storedBag() {
  try {
    const value = JSON.parse(localStorage.getItem('trama.bolsa') || '{}');
    return Object.fromEntries(Object.entries(value).filter(([id, qty]) => productMap.has(id) && Number.isInteger(qty) && qty > 0 && qty <= 20));
  } catch { return {}; }
}

async function api(path, method = 'GET', body) {
  const response = await fetch('/api/' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { code: result.code, status: response.status });
  return result;
}

function Stitch({ className = '' }) {
  return <svg className={className} viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.45">
    <path d="M24 4c5.7 7 6.2 12.8 0 20-6.2-7.2-5.7-13 0-20Zm20 20c-7 5.7-12.8 6.2-20 0 7.2-6.2 13-5.7 20 0ZM24 44c-5.7-7-6.2-12.8 0-20 6.2 7.2 5.7 13 0 20ZM4 24c7-5.7 12.8-6.2 20 0-7.2 6.2-13 5.7-20 0Z" />
    <path d="m11 11 6 6m14 14 6 6m0-26-6 6M17 31l-6 6" strokeLinecap="round" />
  </svg>;
}

function ThreadSpool() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none"
    stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3.5" y="3" width="13" height="3" rx="1" />
    <rect x="3.5" y="17" width="13" height="3" rx="1" />
    <path d="M6 6v11m8-11v11M6 9l8-2m-8 5 8-2m-8 5 8-2m0 2c2.5-2 6.5-.5 6.5 2.5 0 2-2 3-3.5 2.5" />
  </svg>;
}

function Dialog({ title, close, children, drawer = false, className = '', headingMark }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    const focused = document.activeElement;
    dialog.showModal();
    document.body.classList.add('dialog-open');
    return () => {
      dialog.close();
      document.body.classList.remove('dialog-open');
      if (focused instanceof HTMLElement) focused.focus();
    };
  }, []);
  return <dialog ref={ref} className={['dialog', drawer && 'drawer', className].filter(Boolean).join(' ')}
    aria-labelledby="dialog-title" onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="dialog-inner">
      <div className="dialog-heading">
        {headingMark}
        <h2 id="dialog-title" aria-live="polite">{title}</h2>
        <button type="button" className="icon-button" onClick={close} aria-label="Cerrar"><X size={22} /></button>
      </div>
      {children}
    </div>
  </dialog>;
}

function AccountField({ name, label, icon: Icon, action, ...input }) {
  return <div className="account-field">
    <label htmlFor={`account-${name}`}>{label}</label>
    <div className="account-input">
      <Icon size={18} aria-hidden="true" />
      <input id={`account-${name}`} name={name} {...input} />
      {action}
    </div>
  </div>;
}

function AccountForm({ onLogin }) {
  const [mode, setMode] = useState('entrar');
  const [email, setEmail] = useState('');
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function changeMode(value) {
    if (mode === 'verificar' && value !== 'verificar') {
      setEmail('');
      setChallenge('');
    }
    setMode(value);
    setCode('');
    setShowPassword(false);
    setError('');
    setMessage('');
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api(mode, 'POST', { ...fields, email, challenge });
      form.reset();
      if (mode === 'entrar') {
        setEmail('');
        setChallenge('');
        await onLogin(result.user);
      }
      if (mode === 'registro') {
        setChallenge(result.challenge ?? '');
        changeMode('verificar');
      }
      if (mode === 'verificar') {
        changeMode('entrar');
        setMessage('Correo verificado. Ya puedes iniciar sesión.');
      }
    } catch (failure) {
      if (mode === 'entrar' && failure.code === 'email_not_confirmed') {
        changeMode('verificar');
      }
      setError(failure.message);
    }
    finally { setBusy(false); }
  }

  async function resend() {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api('reenviar', 'POST', { email, challenge });
      setCode('');
      setMessage('Si tu cuenta está pendiente de verificar, usa el código del correo más reciente.');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  const title = { entrar: 'Iniciar sesión', registro: 'Crear una cuenta', verificar: 'Verifica tu correo' }[mode];
  return <div className="account-content">
    <h3>{title}</h3>
    {mode !== 'verificar' && <div className="account-tabs" role="group" aria-label="Opciones de cuenta">
      <button type="button" aria-pressed={mode === 'entrar'} disabled={busy} onClick={() => changeMode('entrar')}>Iniciar sesión</button>
      <button type="button" aria-pressed={mode === 'registro'} disabled={busy} onClick={() => changeMode('registro')}>Registrarme</button>
    </div>}
    <form key={mode} onSubmit={submit} className="form-stack account-form" aria-busy={busy}>
      {mode === 'verificar' ? <>
        <p className="account-instructions">Escribe el código de seis dígitos del correo más reciente enviado a <strong>{email}</strong>.</p>
        <AccountField name="code" label="Código de verificación" icon={KeyRound} required inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9]{6}" value={code} readOnly={busy} autoFocus onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} />
      </> : <>
        {mode === 'registro' && <AccountField name="name" label="Nombre" icon={UserRound} required minLength={2} maxLength={80} autoComplete="name" autoFocus />}
        <AccountField name="email" label="Correo electrónico" icon={Mail} type="email" value={email} onChange={event => setEmail(event.target.value)}
          required maxLength={254} autoComplete="email" autoFocus={mode === 'entrar'} />
        <AccountField name="password" label="Contraseña" icon={LockKeyhole} type={showPassword ? 'text' : 'password'} required
          minLength={mode === 'registro' ? 8 : undefined} maxLength={128} autoComplete={mode === 'registro' ? 'new-password' : 'current-password'}
          aria-describedby={mode === 'registro' ? 'account-password-help' : undefined}
          action={<button type="button" className="icon-button" onClick={() => setShowPassword(value => !value)}
            aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
            {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>} />
        {mode === 'registro' && <small id="account-password-help">Usa al menos 8 caracteres. Te enviaremos un código para verificar tu correo.</small>}
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p className="success" role="status">{message}</p>}
      <button className="primary account-submit" disabled={busy}>
        {busy ? 'Un momento…' : { entrar: 'Iniciar sesión', registro: 'Enviar código', verificar: 'Verificar correo' }[mode]}
        {!busy && <ArrowRight size={17} aria-hidden="true" />}
      </button>
      {mode === 'verificar' && <div className="form-actions">
        <button type="button" className="text-button" onClick={() => changeMode('entrar')} disabled={busy}>Volver a iniciar sesión</button>
        <button type="button" className="text-button" onClick={resend} disabled={busy}>Reenviar código</button>
      </div>}
    </form>
  </div>;
}

function ProductCard({ item, saved, unavailable, onDetail, onFavorite, onAdd }) {
  return <article className="product-card">
    <div className="product-photo">
      <button type="button" className="photo-button" onClick={onDetail} aria-label={`Ver ${item.name}`}>
        <img src={item.thumbnail} style={{ objectPosition: focalPoints[item.id] }} alt={item.name} loading="lazy" width="500" height="500" />
        <span className="photo-action"><ZoomIn size={17} /> Ver pieza</span>
      </button>
      <button type="button" className={`icon-button save ${saved ? 'saved' : ''}`} aria-pressed={saved} aria-label={`Favorito: ${item.name}`} onClick={onFavorite}><Heart size={19} /></button>
    </div>
    <div className="product-info">
      <div>
        <span className="product-category">{categoryName[item.category]}</span>
        <h3><button type="button" className="plain" onClick={onDetail}>{item.name}</button></h3>
        <p>{formatPrice(item.price)} <span>MXN</span></p>
        {unavailable && <span className="stock-status">No disponible</span>}
      </div>
      <button type="button" className="icon-button quick-add" onClick={onAdd} disabled={unavailable} aria-label={`Agregar ${item.name} a la bolsa`}><Plus size={20} /></button>
    </div>
  </article>;
}

function HeroGallery({ openDetail }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(() => !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const item = heroItems[index];

  useEffect(() => {
    if (!playing || heroItems.length < 2) return;
    const timer = setTimeout(() => setIndex((index + 1) % heroItems.length), 3000);
    return () => clearTimeout(timer);
  }, [playing, index]);

  function move(direction) {
    setIndex(current => (current + direction + heroItems.length) % heroItems.length);
  }

  function handleKeys(event) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    move(event.key === 'ArrowLeft' ? -1 : 1);
  }

  if (!item) return null;
  return <figure className="hero-image" aria-label="Galería de portada" onKeyDown={handleKeys}>
    <img className="hero-photo" key={item.id} src={item.image} style={{ objectPosition: focalPoints[item.id] }}
      alt={item.name} fetchPriority={index === 0 ? 'high' : 'auto'} />
    <figcaption className="hero-image-caption">
      <button type="button" className="hero-caption" onClick={() => openDetail(item, heroItems)}>
        <span aria-live={playing ? 'off' : 'polite'}>{item.name}</span><ZoomIn size={17} aria-hidden="true" />
      </button>
      {heroItems.length > 1 && <button type="button" className="hero-playback"
        aria-label={playing ? 'Pausar rotación' : 'Reanudar rotación'} onClick={() => setPlaying(value => !value)}>
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>}
    </figcaption>
  </figure>;
}

function Bienvenida({ openDetail }) {
  return <main className="shell hero" id="bienvenida" aria-labelledby="hero-title">
    <div className="hero-copy">
      <span className="hero-kicker">{christmasItems.length ? 'Colección de temporada' : 'Bordados y tejidos'}</span>
      <h1 id="hero-title">{christmasItems.length ? <>Navidad <em>en tu mesa.</em></> : <>Una mesa <em>con encanto.</em></>}</h1>
      <p>{christmasItems.length ? 'Servilletas bordadas con nochebuenas, campanas y otros motivos navideños.' : 'Servilletas y manteles elaborados a mano y a máquina.'}</p>
      <a className="primary" href={catalogPage} aria-label="Iniciar y ver la colección">Iniciar</a>
      <Stitch className="hero-stitch" />
    </div>
    <HeroGallery openDetail={openDetail} />
  </main>;
}

function ProductPhoto({ item }) {
  const [zoomed, setZoomed] = useState(false);
  return <button type="button" className={`detail-photo ${zoomed ? 'zoomed' : ''}`}
    aria-label="Ampliar foto" aria-pressed={zoomed} onClick={() => setZoomed(previous => !previous)}>
    <img src={item.image} alt={item.name} />
    <span className="zoom-control" aria-hidden="true">{zoomed ? <ZoomOut size={19} /> : <ZoomIn size={19} />}</span>
  </button>;
}

function App() {
  const [user, setUser] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [favorites, setFavorites] = useState([]);
  const [guestBag, setGuestBag] = useState(storedBag);
  const [accountBag, setAccountBag] = useState(null);
  const [bagPending, setBagPending] = useState(0);
  const bagQueue = useRef(Promise.resolve());
  const bagOwner = useRef(null);
  const guestBagRef = useRef(guestBag);
  const guestImporting = useRef(false);
  const bagStatus = !user ? 'local' : accountBag?.email === user.email ? accountBag.status : 'loading';
  const bag = bagStatus === 'shared' ? accountBag.items : guestBag;
  const [category, setCategory] = useState('todos');
  const [theme, setTheme] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('featured');
  const [favoriteView, setFavoriteView] = useState(false);
  const [modal, setModal] = useState(null);
  const [afterLogin, setAfterLogin] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailItems, setDetailItems] = useState([]);
  const [toast, setToast] = useState('');
  const [sellerEmail, setSellerEmail] = useState(null);
  const [stock, setStock] = useState(null);
  const seller = Boolean(user && sellerEmail === user.email);
  const available = id => stock ? stock[id] ?? 0 : 20;
  const [receipt, setReceipt] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [orderDraft, setOrderDraft] = useState(null);
  const pendingFavorites = useRef(new Set());
  const catalogRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    let active = true;
    api('sesion').then(async ({ user: sessionUser }) => {
      if (!active || !sessionUser) return;
      setUser(sessionUser);
      api('vendedor').then(data => { if (active && data.vendedor) setSellerEmail(sessionUser.email); }).catch(() => {});
      if (catalogView === 'favoritos') setFavoriteView(true);
      const result = await api('favoritos');
      if (active) setFavorites(result.ids);
    }).catch(() => {}).finally(() => { if (active) setSessionLoading(false); });
    return () => { active = false; };
  }, []);
  async function refreshStock() {
    try { setStock((await api('disponibilidad')).stock); } catch { /* La disponibilidad se comprueba al enviar. */ }
  }
  useEffect(() => {
    refreshStock();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refreshStock();
    }, 15000);
    window.addEventListener('focus', refreshStock);
    return () => { clearInterval(timer); window.removeEventListener('focus', refreshStock); };
  }, []);
  useEffect(() => {
    if (location.hash !== '#coleccion' || !catalogRef.current) return;
    const frame = requestAnimationFrame(() => catalogRef.current?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, []);
  function updateGuestBag(items) {
    guestBagRef.current = items;
    setGuestBag(items);
    try { localStorage.setItem('trama.bolsa', JSON.stringify(items)); }
    catch { /* La bolsa sigue disponible durante esta visita. */ }
  }

  function queueBag(email, task) {
    const job = bagQueue.current.then(() => {
      if (bagOwner.current === email) return task();
    });
    bagQueue.current = job.catch(() => {});
    return job;
  }

  function readAccountBag(email) {
    return queueBag(email, async () => {
      try {
        const local = guestBagRef.current;
        let result;
        if (Object.keys(local).length) {
          let requestId = crypto.randomUUID();
          try {
            const snapshot = JSON.stringify(local);
            const saved = JSON.parse(localStorage.getItem('trama.bolsa.importacion') || 'null');
            if (saved?.snapshot === snapshot && saved.email === email) requestId = saved.requestId;
            localStorage.setItem('trama.bolsa.importacion', JSON.stringify({ snapshot, email, requestId }));
          } catch { /* El servidor también evita duplicar las cantidades importadas. */ }
          guestImporting.current = true;
          setBagPending(value => value + 1);
          try {
            result = await api('bolsa', 'POST', { action: 'importar', items: local, requestId });
          } finally {
            guestImporting.current = false;
            setBagPending(value => value - 1);
          }
          if (bagOwner.current !== email) return;
          updateGuestBag({});
          try { localStorage.removeItem('trama.bolsa.importacion'); } catch { /* Almacenamiento no disponible. */ }
        } else result = await api('bolsa');
        if (bagOwner.current === email) setAccountBag({ email, status: 'shared', items: result.items });
      } catch (failure) {
        if (bagOwner.current !== email) return;
        const status = failure.status === 404 ? 'local' : 'unavailable';
        setAccountBag(previous => previous?.email === email && previous.status === 'shared'
          ? { ...previous, offline: true } : { email, status });
      }
    });
  }

  useEffect(() => {
    const email = user?.email;
    bagOwner.current = email ?? null;
    if (!email) return;
    readAccountBag(email);
    return () => { if (bagOwner.current === email) bagOwner.current = null; };
  }, [user?.email]);

  useEffect(() => {
    const email = user?.email;
    if (!email) return;
    function refresh() {
      if (document.visibilityState === 'visible' && modal !== 'checkout') readAccountBag(email);
    }
    if (modal === 'bag') refresh();
    const timer = modal === 'bag' ? setInterval(refresh, 8000) : null;
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [user?.email, modal]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const categoryItems = useMemo(() => orderedProducts.filter(item => category === 'todos' || item.category === category), [category]);
  const themeChoices = useMemo(() => [...new Map(categoryItems.flatMap(item => item.themes).map(item => [item.id, item.name]))]
    .sort((a, b) => a[1].localeCompare(b[1], 'es')), [categoryItems]);
  const results = useMemo(() => {
    const search = normalize(query.trim());
    const list = categoryItems.filter(item => (
      (!theme || hasTheme(item, theme)) &&
      (!favoriteView || favorites.includes(item.id)) &&
      normalize(`${item.name} ${categoryName[item.category]} ${item.themes.map(option => option.name).join(' ')}`).includes(search)
    ));
    if (sort === 'price-up') list.sort((a, b) => a.price - b.price);
    if (sort === 'price-down') list.sort((a, b) => b.price - a.price);
    return list;
  }, [categoryItems, theme, query, sort, favorites, favoriteView]);
  const totalPages = Math.max(1, Math.ceil(results.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const currentItems = results.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const lines = Object.entries(bag).map(([id, quantity]) => ({ item: productMap.get(id), quantity }));
  const stockChanged = lines.some(({ item, quantity }) => quantity > available(item.id));
  const count = lines.reduce((total, line) => total + line.quantity, 0);
  const subtotal = lines.reduce((total, line) => total + line.quantity * line.item.price, 0);
  const hasFilters = category !== 'todos' || Boolean(theme) || Boolean(query.trim()) || sort !== 'featured';
  const detailIndex = detailItems.indexOf(detail);

  function clearFilters() {
    setCategory('todos');
    setTheme('');
    setPage(1);
    setQuery('');
    setSort('featured');
  }

  function goToCatalog({ saved = false } = {}) {
    if (isWelcome || isCustomPage) {
      location.assign(saved ? '/coleccion?vista=favoritos#coleccion' : catalogPage);
      return;
    }
    clearFilters();
    setFavoriteView(saved);
    requestAnimationFrame(() => {
      const catalog = catalogRef.current;
      catalog?.focus({ preventScroll: true });
      catalog?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    });
  }

  function openDetail(item, items = results) {
    setDetail(item);
    setDetailItems(items);
    showModal('detail');
  }

  function showModal(value) {
    setError('');
    setModal(value);
  }

  async function changeQuantity(id, change, remove = false) {
    if (bagStatus === 'loading' || guestImporting.current) return false;
    if (change > 0 && (bag[id] ?? 0) >= available(id)) {
      setToast('No hay más unidades disponibles de esta pieza.');
      return false;
    }
    if (bagStatus === 'shared') {
      const email = user.email;
      setBagPending(value => value + 1);
      try {
        return await queueBag(email, async () => {
          const result = await api('bolsa', 'POST', {
            action: remove ? 'quitar' : 'sumar', items: { [id]: remove ? 0 : change }, requestId: crypto.randomUUID(),
          });
          if (bagOwner.current !== email) return false;
          setAccountBag({ email, status: 'shared', items: result.items });
          return true;
        });
      } catch (failure) {
        setToast(failure.message || 'No se pudo actualizar la bolsa.');
        readAccountBag(email);
        return false;
      } finally { setBagPending(value => value - 1); }
    }
    const next = { ...guestBagRef.current };
    const quantity = Math.min(20, (next[id] ?? 0) + change);
    if (remove || quantity <= 0) delete next[id];
    else next[id] = quantity;
    updateGuestBag(next);
    return true;
  }

  async function add(item) {
    if (bag[item.id] >= 20) {
      setToast('El límite por modelo es de 20 piezas.');
      return;
    }
    if (Object.keys(bag).length >= 100 && !bag[item.id]) {
      setToast('Tu bolsa admite hasta 100 modelos.');
      return;
    }
    if (await changeQuantity(item.id, 1)) setToast(`${item.name} se añadió a tu bolsa.`);
  }

  function askToLogin(next) {
    setAfterLogin(next);
    showModal('account');
  }

  async function favorite(item, saved = !favorites.includes(item.id)) {
    if (!user) { askToLogin({ favorite: item }); return; }
    if (pendingFavorites.current.has(item.id)) return;
    pendingFavorites.current.add(item.id);
    try {
      await api('favoritos', 'PUT', { id: item.id, saved });
      setFavorites(previous => saved ? [...new Set([...previous, item.id])] : previous.filter(id => id !== item.id));
      setToast(saved ? 'Pieza guardada en favoritos.' : 'Pieza eliminada de favoritos.');
    } catch (failure) { setToast(failure.message); }
    finally { pendingFavorites.current.delete(item.id); }
  }

  async function login(account) {
    setUser(account);
    showModal(afterLogin?.checkout ? 'checkout' : null);
    api('vendedor').then(data => {
      if (!data.vendedor) return;
      setSellerEmail(account.email);
      if (!afterLogin) setModal(current => current === null ? 'sales' : current);
    }).catch(() => {});
    try {
      const result = await api('favoritos');
      const item = afterLogin?.favorite;
      if (item && !result.ids.includes(item.id)) {
        const added = await api('favoritos', 'PUT', { id: item.id, saved: true });
        setFavorites(added.ids);
        setToast('Pieza guardada en favoritos.');
      } else setFavorites(result.ids);
    } catch (failure) { setToast(failure.message); }
    if (afterLogin?.favorites) goToCatalog({ saved: true });
    else if (isCustomPage && !afterLogin?.checkout) requestAnimationFrame(() => document.getElementById('custom-title')?.focus());
    setAfterLogin(null);
  }

  function openAccount() {
    if (!user) { askToLogin(null); return; }
    showModal('account');
  }

  async function signOut() {
    setBusy(true);
    try {
      await api('salir', 'POST');
      bagOwner.current = null;
      setAccountBag(null);
      setUser(null);
      setFavorites([]);
      setSellerEmail(null);
      setFavoriteView(false);
      showModal(null);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  async function placeOrder(event) {
    event.preventDefault();
    if (bagStatus === 'loading' || bagPending || guestImporting.current || !lines.length || stockChanged) return;
    const delivery = Object.fromEntries(new FormData(event.currentTarget));
    const items = lines.map(({ item, quantity }) => ({ id: item.id, quantity }));
    const signature = JSON.stringify({ items, delivery, email: user.email });
    const requestId = orderDraft?.signature === signature ? orderDraft.requestId : globalThis.crypto.randomUUID();
    setOrderDraft({ signature, requestId });
    setBusy(true);
    setError('');
    try {
      const result = await api('pedidos', 'POST', { items, delivery, requestId, sharedBag: bagStatus === 'shared' });
      if (bagStatus === 'shared') await readAccountBag(user.email);
      else updateGuestBag({});
      setOrderDraft(null);
      setReceipt(result.order);
      refreshStock();
      showModal('receipt');
    } catch (failure) {
      setError(failure.message);
      if (failure.status === 409) {
        refreshStock();
        if (bagStatus === 'shared') readAccountBag(user.email);
      }
    }
    finally { setBusy(false); }
  }

  return <>
    <a className="skip-link" href={isWelcome ? '#bienvenida' : isCustomPage ? '#personalizar' : '#coleccion'}>Saltar al contenido</a>
    <header className="site-header">
      <div className="shell header-inner">
        <a className="brand" href="/" aria-label="ServimaG, inicio"><Stitch /><span>ServimaG</span></a>
        <div className="header-actions">
          {seller && <button type="button" className="header-action" aria-label="Modo vendedor" title="Modo vendedor" onClick={() => showModal('sales')}>
            <Store size={19} /><span className="action-label">Ventas</span>
          </button>}
          <button type="button" className="header-action" aria-label={user ? 'Mi cuenta' : 'Iniciar sesión'} title={user ? 'Mi cuenta' : 'Iniciar sesión'} onClick={openAccount}>
            <UserRound size={19} /><span className="action-label">{user ? 'Mi cuenta' : 'Entrar'}</span>
          </button>
          <button type="button" className={`header-action ${favoriteView ? 'saved' : ''}`} aria-label="Mis favoritos" title="Mis favoritos"
            aria-pressed={!isCustomPage && !isWelcome && favoriteView} onClick={() => user ? goToCatalog({ saved: !favoriteView }) : askToLogin({ favorites: true })}>
            <Heart size={19} /><span className="action-label">Favoritos</span>
          </button>
          <button type="button" className="header-action bag-button" aria-label={`Bolsa, ${count} piezas`} title="Bolsa" onClick={() => showModal('bag')}>
            <ShoppingBag size={19} /><span className="action-label">Bolsa</span>{count > 0 && <span className="bag-count">{count}</span>}
          </button>
        </div>
      </div>
    </header>

    {isWelcome ? <Bienvenida openDetail={openDetail} /> : isCustomPage ? <Personalizar user={user} sessionLoading={sessionLoading} onLogin={() => askToLogin(null)}
      onSend={body => api('pedidos-personalizados', 'POST', body)} /> : <main>
      <section className="shell catalog" ref={catalogRef} id="coleccion" aria-labelledby="collection-title" tabIndex={-1}>
        <div className="catalog-heading">
          <div className="section-mark"><Stitch /></div>
          <h2 id="collection-title">{favoriteView ? 'Mis favoritos' : 'Nuestra colección'}</h2>
          <a className="secondary catalog-custom" href="/pedidos-personalizados"><ThreadSpool /> Personalizar un pedido</a>
        </div>
        <div className="catalog-controls">
          <div className="catalog-toolbar">
            <div className="filters" role="group" aria-label="Filtrar por categoría">
              {categories.map(([id, label]) => <button type="button" key={id} aria-pressed={category === id}
                onClick={() => { setCategory(id); setTheme(''); setPage(1); }}>{id === 'todos' && <LayoutGrid size={15} />}{label}</button>)}
            </div>
            <div className="search">
              <Search size={18} aria-hidden="true" />
              <input ref={searchRef} type="search" value={query} placeholder="Buscar una pieza" aria-label="Buscar una pieza"
                onChange={event => { setQuery(event.target.value); setPage(1); }} />
              {query && <button type="button" className="clear-search" aria-label="Borrar búsqueda"
                onClick={() => { setQuery(''); setPage(1); searchRef.current?.focus(); }}><X size={17} /></button>}
            </div>
          </div>
          {themeChoices.length > 0 && <div className="theme-filters" role="group" aria-label="Filtrar por temática o acabado">
            <button type="button" aria-pressed={!theme} onClick={() => { setTheme(''); setPage(1); }}>Todas las temáticas</button>
            {themeChoices.map(([id, label]) => <button type="button" key={id} aria-pressed={theme === id}
              onClick={() => { setTheme(theme === id ? '' : id); setPage(1); }}>{label}</button>)}
          </div>}
        </div>
        <div className="catalog-meta">
          <div className="result-summary">
            <span role="status">{results.length} {results.length === 1 ? 'pieza' : 'piezas'} · Precios de referencia</span>
            {hasFilters && results.length > 0 && <button type="button" className="text-button" onClick={clearFilters}>Restablecer filtros</button>}
          </div>
          <label><span>Ordenar</span><select value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}>
            <option value="featured">Destacados</option><option value="price-up">Menor precio</option><option value="price-down">Mayor precio</option>
          </select></label>
        </div>
        {!currentItems.length ? <div className="empty">
          {favoriteView ? <Heart /> : <Search />}
          <p>{favoriteView && !favorites.length ? 'Todavía no has guardado ninguna pieza.' : 'No encontramos piezas con estos filtros.'}</p>
          {favoriteView && !favorites.length
            ? <button className="secondary" onClick={() => goToCatalog()}>Ver toda la colección</button>
            : <button className="secondary" onClick={clearFilters}>Restablecer filtros</button>}
        </div> : <div className="product-grid">
          {currentItems.map(item => <ProductCard key={item.id} item={item} unavailable={available(item.id) === 0} saved={favorites.includes(item.id)} onAdd={() => add(item)}
            onFavorite={() => favorite(item)} onDetail={() => openDetail(item)} />)}
        </div>}
        {totalPages > 1 && <nav className="pagination" aria-label="Páginas del catálogo">
          <button type="button" className="icon-button" disabled={currentPage === 1} aria-label="Página anterior" onClick={() => { setPage(currentPage - 1); catalogRef.current.scrollIntoView(); }}><ChevronLeft size={20} /></button>
          <span>Página {currentPage} de {totalPages}</span>
          <button type="button" className="icon-button" disabled={currentPage === totalPages} aria-label="Página siguiente" onClick={() => { setPage(currentPage + 1); catalogRef.current.scrollIntoView(); }}><ChevronRight size={20} /></button>
        </nav>}
      </section>
    </main>}

    {!isWelcome && <footer>
      <div className="shell footer-inner">
        <a className="brand" href="/"><Stitch /><span>ServimaG</span></a>
        <span>Bordados y tejidos para la mesa</span>
        <button type="button" className="text-button" onClick={() => goToCatalog()}>Ver colección</button>
      </div>
    </footer>}

    {modal === 'detail' && detail && <Dialog title={detail.name} close={() => showModal(null)}>
      <ProductPhoto key={detail.id} item={detail} />
      {detailItems.length > 1 && <nav className="detail-navigation" aria-label="Recorrer piezas">
        <button type="button" className="text-button" disabled={detailIndex <= 0} onClick={() => setDetail(detailItems[detailIndex - 1])}>
          <ChevronLeft size={16} aria-hidden="true" /> Anterior
        </button>
        <button type="button" className="text-button" disabled={detailIndex >= detailItems.length - 1} onClick={() => setDetail(detailItems[detailIndex + 1])}>
          Siguiente <ChevronRight size={16} aria-hidden="true" />
        </button>
      </nav>}
      <div className="detail-actions">
        <div><span className="product-category">{categoryName[detail.category]}</span><p>{formatPrice(detail.price)} MXN</p></div>
        <button type="button" className={`icon-button ${favorites.includes(detail.id) ? 'saved' : ''}`} aria-label="Guardar como favorito" aria-pressed={favorites.includes(detail.id)} onClick={() => favorite(detail)}><Heart size={20} /></button>
        <button type="button" className="primary" disabled={available(detail.id) === 0}
          onClick={() => { add(detail); showModal('bag'); }}>{available(detail.id) === 0 ? 'No disponible' : 'Agregar a la bolsa'}</button>
      </div>
    </Dialog>}

    {modal === 'account' && <Dialog title={user ? 'Mi cuenta' : 'Tu cuenta'} close={() => showModal(null)}
      className={user ? 'sales-dialog' : 'account-dialog'}
      headingMark={!user && <div className="account-mark"><Stitch /><span>ServimaG</span></div>}>
      {!user ? <AccountForm onLogin={login} /> : <div className="form-stack">
        <p><strong>{user.name}</strong><br />{user.email}</p>
        {seller && <button type="button" className="secondary" onClick={() => showModal('sales')}><Store size={17} />Modo vendedor</button>}
        <h3>Mis pedidos</h3>
        <GestionPedidos api={api} onInventory={refreshStock} />
        {error && <p role="alert" className="error">{error}</p>}
        <button type="button" className="secondary" disabled={busy} onClick={signOut}><LogOut size={17} /> Cerrar sesión</button>
      </div>}
    </Dialog>}
    {modal === 'sales' && seller && <Dialog title="Modo vendedor" className="sales-dialog" close={() => showModal(null)}>
      <GestionPedidos api={api} seller onInventory={refreshStock} />
    </Dialog>}

    {modal === 'bag' && <Dialog title="Tu bolsa" drawer close={() => showModal(null)}>
      {bagStatus === 'loading' && <p role="status">Sincronizando tu bolsa…</p>}
      {bagStatus === 'unavailable' && <p role="status">La bolsa compartida no está disponible. Estos productos están guardados en este dispositivo.</p>}
      {bagStatus === 'shared' && accountBag.offline && <p role="status">No se pudo actualizar la bolsa. Volveremos a intentarlo.</p>}
      {!lines.length ? <div className="empty"><ShoppingBag /><p>Tu bolsa está vacía.</p><button className="secondary" onClick={() => { showModal(null); goToCatalog(); }}>Ver colección</button></div> : <>
        <ul className="cart-list">
          {lines.map(({ item, quantity }) => <li key={item.id}>
            <img src={item.thumbnail} alt="" />
            <div><strong>{item.name}</strong><p>{formatPrice(item.price)} MXN</p>
              <div className="quantity">
                <button type="button" aria-label={`Quitar una unidad de ${item.name}`} onClick={() => changeQuantity(item.id, -1)}><Minus size={14} /></button>
                <span>{quantity}</span>
                <button type="button" aria-label={`Sumar una unidad de ${item.name}`} disabled={quantity >= Math.min(20, available(item.id))} onClick={() => changeQuantity(item.id, 1)}><Plus size={14} /></button>
              </div>
            </div>
            <button type="button" className="icon-button" aria-label={`Eliminar ${item.name}`} onClick={() => changeQuantity(item.id, 0, true)}><X size={17} /></button>
          </li>)}
        </ul>
        <div className="cart-summary"><div><strong>Subtotal de referencia</strong><strong>{formatPrice(subtotal)} MXN</strong></div>
          {stockChanged && <p role="status">La disponibilidad cambió. Ajusta las cantidades para continuar.</p>}
          <button type="button" className="primary" disabled={stockChanged || bagStatus === 'loading' || bagPending > 0} onClick={() => user ? showModal('checkout') : askToLogin({ checkout: true })}>{user ? 'Continuar al pedido' : 'Iniciar sesión para pedir'}</button>
        </div>
      </>}
    </Dialog>}

    {modal === 'checkout' && user && <Dialog title="Completa tu pedido" drawer close={() => showModal('bag')}>
      <form onSubmit={placeOrder} className="form-stack">
        <p>Ingresa tus datos de entrega. La disponibilidad, el envío y el precio final se confirman antes del pago.</p>
        <label>Nombre de quien recibe<input name="name" autoComplete="name" defaultValue={user.name} required minLength={2} maxLength={100} /></label>
        <label>Teléfono<input name="phone" type="tel" autoComplete="tel" required minLength={7} maxLength={30} /></label>
        <label>Domicilio de entrega<textarea name="address" autoComplete="street-address" placeholder="Calle, número, colonia, ciudad, estado y código postal" required minLength={10} maxLength={300} rows={3} /></label>
        <div className="checkout-total"><strong>Subtotal de referencia</strong><strong>{formatPrice(subtotal)} MXN</strong></div>
        {error && <p role="alert" className="error">{error}</p>}
        {stockChanged && <p>La disponibilidad cambió. <button type="button" className="text-button" onClick={() => showModal('bag')}>Revisar bolsa</button></p>}
        <button type="submit" className="primary" disabled={busy || !lines.length || stockChanged || bagStatus === 'loading' || bagPending > 0}>{busy ? 'Enviando…' : 'Enviar pedido'}</button>
      </form>
    </Dialog>}
    {modal === 'receipt' && receipt && <Dialog title="Pedido recibido" close={() => showModal(null)}>
      <div className="empty"><Check /><p>Tu pedido <strong>{receipt.id}</strong> quedó pendiente de confirmación.</p><button type="button" className="secondary" onClick={openAccount}>Ver mis pedidos</button></div>
    </Dialog>}
    {toast && <div className="toast" role="status"><Check size={18} />{toast}</div>}
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
