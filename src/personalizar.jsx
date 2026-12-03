import React, { useRef, useState } from 'react';
import { Check, LockKeyhole, Palette, Ruler, Shapes, Sparkles } from 'lucide-react';
import { formatoMedidas, medidasPorForma, tecnicas, temas, tipos, validarPersonalizado } from '../personalizados.js';

const initial = {
  tipo: '', forma: 'rectangular', medidas: {}, cantidad: '1', bordado: '', tecnica: '',
  tema: '', figura: '', otraFigura: '', orilla: '', colores: ['#004182', '#387b82', '#f8f7f3'], notas: '',
};

function Opciones({ name, choices, value, change }) {
  return <div className="custom-options">
    {Object.entries(choices).map(([id, label]) => <label key={id}>
      <input type="radio" name={name} value={id} checked={value === id}
        onChange={() => change(id)} required />
      <span>{label}</span>
    </label>)}
  </div>;
}

function Selector({ label, name, choices, value, change, placeholder }) {
  return <label className="custom-field">{label}
    <select name={name} value={value} onChange={event => change(event.target.value)} required>
      <option value="" disabled>{placeholder}</option>
      {Object.entries(choices).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select>
  </label>;
}

function Resumen({ draft }) {
  const completos = medidasPorForma[draft.forma].every(([id]) => Number(draft.medidas[id]) > 0);
  const figura = draft.figura === 'otra' ? draft.otraFigura.trim() : draft.figura;
  return <aside className="custom-summary" aria-label="Vista previa de tu pedido">
    <div className="custom-swatches" aria-hidden="true">
      {draft.colores.map((color, index) => <span key={index} style={{ backgroundColor: color }} />)}
    </div>
    <h2>Tu diseño</h2>
    <p>{tipos[draft.tipo] || 'Elige una pieza para comenzar'}</p>
    <dl>
      {completos && <div><dt>Medidas</dt><dd>{formatoMedidas(draft.forma, draft.medidas)}</dd></div>}
      {draft.tipo && draft.cantidad && <div><dt>Cantidad</dt><dd>{draft.cantidad}</dd></div>}
      {draft.bordado && <div><dt>Bordado</dt><dd>{draft.bordado === 'no' ? 'Sin bordado' : tecnicas[draft.tecnica] || 'Por definir'}</dd></div>}
      {draft.bordado === 'si' && figura && <div><dt>Figura</dt><dd>{figura}</dd></div>}
      {draft.tipo !== 'carpeta' && draft.orilla && <div><dt>Orilla</dt><dd>{draft.orilla === 'si' ? 'Con orilla' : 'Sin orilla'}</dd></div>}
    </dl>
    <small>Los colores de la vista previa son orientativos.</small>
  </aside>;
}

export default function Personalizar({ user, sessionLoading, onLogin, onSend }) {
  return <main className="shell custom-page" id="personalizar">
    <div className="custom-intro">
      <div>
        <a className="custom-back" href="/coleccion#coleccion">Volver a la colección</a>
        <h1 id="custom-title" tabIndex={-1}>Pedidos <em>personalizados</em></h1>
        {user && <p>Elige las medidas, el bordado y los colores de tu pieza. Revisaremos tu solicitud para cotizarla.</p>}
      </div>
      <Sparkles aria-hidden="true" />
    </div>
    {user ? <SolicitudPersonalizada user={user} onSend={onSend} /> : <section className="custom-confirm" aria-labelledby="custom-access">
      <LockKeyhole aria-hidden="true" size={29} />
      <h2 id="custom-access">Acceso a pedidos personalizados</h2>
      {sessionLoading ? <p role="status">Comprobando tu sesión…</p> : <>
        <p>Inicia sesión con tu correo verificado para empezar tu diseño. Si aún no tienes cuenta, puedes registrarte y verificar tu correo en el mismo paso.</p>
        <button type="button" className="primary" onClick={onLogin}>Iniciar sesión</button>
      </>}
    </section>}
  </main>;
}

function SolicitudPersonalizada({ user, onSend }) {
  const [draft, setDraft] = useState(initial);
  const [sent, setSent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(null);
  const resultHeading = useRef(null);

  function update(field, value) {
    setError('');
    setDraft(current => ({
      ...current,
      [field]: value,
      ...(field === 'tipo' && value === 'carpeta' ? { orilla: '' } : {}),
      ...(field === 'tema' ? { figura: value === 'otra' ? 'otra' : '', otraFigura: '' } : {}),
      ...(field === 'bordado' && value === 'no' ? { tecnica: '', tema: '', figura: '', otraFigura: '' } : {}),
    }));
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    const payload = {
      tipo: draft.tipo,
      forma: draft.forma,
      medidas: Object.fromEntries(medidasPorForma[draft.forma].map(([id]) => [id, Number(draft.medidas[id])])),
      cantidad: Number(draft.cantidad),
      bordado: draft.bordado === 'si' ? {
        tecnica: draft.tecnica,
        tema: draft.tema,
        figura: draft.figura === 'otra' ? draft.otraFigura.trim() : draft.figura,
      } : null,
      orilla: draft.tipo === 'carpeta' || !draft.orilla ? null : draft.orilla === 'si',
      colores: draft.colores,
      notas: draft.notas.trim(),
    };
    const { pedido, error: validationError } = validarPersonalizado(payload);
    if (!pedido) {
      setError(validationError);
      return;
    }
    const signature = JSON.stringify([user.email, pedido]);
    if (request.current?.signature !== signature) request.current = { signature, id: crypto.randomUUID() };
    setBusy(true);
    try {
      const result = await onSend({ ...pedido, requestId: request.current.id });
      setSent(result.order);
      requestAnimationFrame(() => resultHeading.current?.focus());
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  const figuras = temas[draft.tema]?.figuras ?? [];
  return sent ? <section className="custom-confirm" aria-labelledby="custom-sent">
      <Check aria-hidden="true" size={32} />
      <h2 id="custom-sent" tabIndex={-1} ref={resultHeading}>Solicitud recibida</h2>
      <p>Tu folio <strong>{sent.id}</strong> quedó pendiente de cotización.</p>
      <button className="secondary" type="button" onClick={() => { setSent(null); setDraft(initial); request.current = null; }}>Preparar otro pedido</button>
    </section> : <div className="custom-layout">
      <form className="custom-form" onSubmit={submit}>
        <fieldset className="custom-section">
          <legend><Shapes aria-hidden="true" size={19} /> Pieza y tamaño</legend>
          <Opciones name="tipo" choices={tipos} value={draft.tipo} change={value => update('tipo', value)} />
          <div className="custom-fields">
            <Selector label="Forma" name="forma" choices={{ rectangular: 'Rectangular o cuadrada', redonda: 'Redonda' }}
              value={draft.forma} change={value => update('forma', value)} />
            {medidasPorForma[draft.forma].map(([id, label]) => <label className="custom-field" key={id}>{label} en cm
              <input required type="number" name={id} min="0" step="any" inputMode="decimal"
                value={draft.medidas[id] ?? ''} onChange={event => update('medidas', { ...draft.medidas, [id]: event.target.value })} />
            </label>)}
            <label className="custom-field">Cantidad
              <input required type="number" name="cantidad" min="1" inputMode="numeric"
                value={draft.cantidad} onChange={event => update('cantidad', event.target.value)} />
            </label>
          </div>
        </fieldset>

        <fieldset className="custom-section">
          <legend><Sparkles aria-hidden="true" size={19} /> Bordado</legend>
          <Opciones name="bordado" choices={{ si: 'Con bordado', no: 'Sin bordado' }}
            value={draft.bordado} change={value => update('bordado', value)} />
          {draft.bordado === 'si' && <div className="custom-fields">
            <Selector label="Técnica" name="tecnica" choices={tecnicas} value={draft.tecnica}
              placeholder="Elige una técnica" change={value => update('tecnica', value)} />
            <Selector label="Temática" name="tema" choices={Object.fromEntries(Object.entries(temas).map(([id, item]) => [id, item.nombre]))}
              value={draft.tema} placeholder="Elige una temática" change={value => update('tema', value)} />
            {draft.tema && draft.tema !== 'otra' && <Selector label="Figura" name="figura"
              choices={{ ...Object.fromEntries(figuras.map(figura => [figura, figura])), otra: 'Otra figura' }}
              value={draft.figura} placeholder="Elige una figura" change={value => update('figura', value)} />}
            {draft.figura === 'otra' && <label className="custom-field">Describe la figura
              <input required name="otraFigura" maxLength={100} minLength={2} value={draft.otraFigura}
                onChange={event => update('otraFigura', event.target.value)} />
            </label>}
          </div>}
        </fieldset>

        {draft.tipo && draft.tipo !== 'carpeta' && <fieldset className="custom-section">
          <legend><Ruler aria-hidden="true" size={19} /> Orilla</legend>
          <Opciones name="orilla" choices={{ si: 'Con orilla', no: 'Sin orilla' }}
            value={draft.orilla} change={value => update('orilla', value)} />
        </fieldset>}

        <fieldset className="custom-section">
          <legend><Palette aria-hidden="true" size={19} /> Tres colores predominantes</legend>
          <div className="custom-colors">
            {draft.colores.map((color, index) => <label key={index}>
              <span>{['Principal', 'Secundario', 'De acento'][index]}</span>
              <input type="color" value={color} onChange={event => update('colores',
                draft.colores.map((value, position) => position === index ? event.target.value : value))} />
              <code aria-hidden="true">{color}</code>
            </label>)}
          </div>
          <label className="custom-field">Notas adicionales (opcional)
            <textarea name="notas" rows={3} maxLength={500} value={draft.notas}
              onChange={event => update('notas', event.target.value)} />
          </label>
        </fieldset>

        {error && <p className="custom-error" role="alert">{error}</p>}
        <button className="primary custom-submit" type="submit" disabled={busy}>
          {busy ? 'Enviando…' : 'Solicitar cotización'}
        </button>
      </form>
      <Resumen draft={draft} />
    </div>;
}
