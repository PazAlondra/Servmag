export const tipos = {
  servilleta: 'Servilleta',
  mantel: 'Mantel',
  carpeta: 'Carpeta decorativa',
};

export const tecnicas = { mano: 'A mano', maquina: 'A máquina' };

export const temas = {
  flores: { nombre: 'Flores', figuras: ['Rosas', 'Girasoles', 'Lavanda', 'Ramo floral'] },
  frutas: { nombre: 'Frutas', figuras: ['Uvas', 'Fresas', 'Cítricos', 'Canasta de frutas'] },
  navidad: { nombre: 'Navidad', figuras: ['Esferas', 'Nochebuenas', 'Árbol de Navidad', 'Campanas', 'Copos de nieve', 'Nacimiento'] },
  'dia-muertos': { nombre: 'Día de Muertos', figuras: ['Cempasúchil', 'Calaveras', 'Papel picado', 'Ofrenda', 'Velas'] },
  otono: { nombre: 'Otoño', figuras: ['Calabazas', 'Hojas de otoño', 'Bellotas'] },
  animales: { nombre: 'Animales', figuras: ['Aves', 'Mariposas', 'Colibríes'] },
  celebraciones: { nombre: 'Celebraciones', figuras: ['Iniciales', 'Boda', 'Bautizo', 'Primera comunión'] },
  otra: { nombre: 'Otra temática', figuras: [] },
};

export const medidasPorForma = {
  rectangular: [['ancho', 'Ancho'], ['largo', 'Largo']],
  redonda: [['diametro', 'Diámetro']],
};

export function formatoMedidas(forma, medidas) {
  return forma === 'redonda'
    ? `Ø ${medidas.diametro} cm`
    : `${medidas.ancho} × ${medidas.largo} cm`;
}

export function validarPersonalizado(body) {
  const { tipo, forma, medidas, cantidad, bordado, orilla, colores, notas } = body;
  if (!Object.hasOwn(tipos, tipo)) return { error: 'Elige el tipo de pieza.' };
  if (!Object.hasOwn(medidasPorForma, forma)) return { error: 'Elige la forma de la pieza.' };
  const medidasFinales = {};
  for (const [id, nombre] of medidasPorForma[forma]) {
    const valor = medidas?.[id];
    if (!Number.isFinite(valor) || valor <= 0) {
      return { error: `Escribe una medida mayor de 0 cm para ${nombre.toLowerCase()}.` };
    }
    medidasFinales[id] = valor;
  }
  if (!Number.isSafeInteger(cantidad) || cantidad < 1) {
    return { error: 'Escribe una cantidad entera de al menos una pieza.' };
  }
  if (bordado !== null && (!bordado || typeof bordado !== 'object')) {
    return { error: 'Indica si quieres bordado.' };
  }
  let bordadoFinal = null;
  if (bordado) {
    const { tecnica, tema, figura } = bordado;
    if (!Object.hasOwn(tecnicas, tecnica)) return { error: 'Elige la técnica de bordado.' };
    if (!Object.hasOwn(temas, tema)) return { error: 'Elige la temática.' };
    if (typeof figura !== 'string' || figura.trim().length < 2 || figura.trim().length > 100) {
      return { error: 'Elige o describe la figura del bordado.' };
    }
    bordadoFinal = { tecnica, tema, figura: figura.trim() };
  }
  if (tipo !== 'carpeta' && typeof orilla !== 'boolean') return { error: 'Indica si quieres orilla.' };
  if (!Array.isArray(colores) || colores.length !== 3 || colores.some(color => typeof color !== 'string' || !/^#[a-f0-9]{6}$/i.test(color))) {
    return { error: 'Elige tres colores válidos.' };
  }
  const coloresFinales = colores.map(color => color.toLowerCase());
  if (new Set(coloresFinales).size !== 3) return { error: 'Elige tres colores distintos.' };
  if (notas !== undefined && (typeof notas !== 'string' || notas.trim().length > 500)) {
    return { error: 'Las notas pueden tener hasta 500 caracteres.' };
  }
  return {
    pedido: {
      tipo, forma, medidas: medidasFinales, cantidad, bordado: bordadoFinal,
      orilla: tipo === 'carpeta' ? null : orilla, colores: coloresFinales, notas: notas?.trim() ?? '',
    },
  };
}
