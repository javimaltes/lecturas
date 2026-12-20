'use strict';

/* =====================================================================
   Mis Libros (web)
   Todo se guarda en este navegador (IndexedDB). Nada sale de aquí salvo
   las búsquedas de datos de libros (Google Books, Apple Books, Open Library).
   ===================================================================== */

// ---------- Utilidades ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const ahora = () => new Date().toISOString();
const icono = (n, clase = '') => `<svg class="icono ${clase}" aria-hidden="true"><use href="#i-${n}"/></svg>`;

function fechaCorta(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}
function diaMes(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
}
const aFechaInput = iso => (iso ? String(iso).slice(0, 10) : '');
const deFechaInput = v => (v ? new Date(v + 'T12:00:00').toISOString() : null);
function hace(iso) {
  if (!iso) return '';
  const seg = (new Date(iso) - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  const pasos = [[60, 'second'], [60, 'minute'], [24, 'hour'], [30, 'day'], [12, 'month'], [Infinity, 'year']];
  let v = seg;
  for (const [n, u] of pasos) {
    if (Math.abs(v) < n) return rtf.format(Math.round(v), u);
    v /= n;
  }
  return '';
}
function quitarHTML(s) {
  const d = document.createElement('div');
  d.innerHTML = String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n');
  return d.textContent.trim();
}
const ajuste = {
  leer(k, def = '') { try { return localStorage.getItem('ml_' + k) ?? def; } catch { return def; } },
  guardar(k, v) { try { localStorage.setItem('ml_' + k, v); } catch { /* sin almacenamiento */ } },
};
let temporizadorAviso;
function avisar(texto) {
  $('.aviso-flotante')?.remove();
  const d = document.createElement('div');
  d.className = 'aviso-flotante';
  d.setAttribute('role', 'status');
  d.textContent = texto;
  const ub = window.ultimoBorrado;
  if (ub && Date.now() - ub.t < 2500 && window.Mas) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'deshacer';
    b.textContent = 'Deshacer';
    b.addEventListener('click', () => { d.remove(); Mas.recuperarGrupo(ub.grupo); });
    d.appendChild(b);
    window.ultimoBorrado = null;
  }
  document.body.appendChild(d);
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => d.remove(), ub ? 5500 : 3200);
}

// ---------- Datos ----------
const ESTADOS = [
  { id: 'Cajón de sastre', icono: 'cajon', nota: 'Me suena interesante, ya veré si lo leo', corto: 'Cajón de sastre' },
  { id: 'Quiero leerlo', emoji: '🐘', nota: 'Lo tengo en la lista', corto: 'Quiero leer' },
  { id: 'Leyendo', icono: 'libro', nota: 'Lo estoy leyendo ahora', corto: 'Leyendo' },
  { id: 'Leído', icono: 'leido', nota: 'Terminado', corto: 'Leídos' },
  { id: 'Abandonado', icono: 'abandonado', nota: 'Lo dejé a medias', corto: 'Abandonados' },
];
const estadoDe = id => ESTADOS.find(e => e.id === id) || ESTADOS[0];
const simboloEstado = e => (e.emoji ? `<span aria-hidden="true">${e.emoji}</span>` : icono(e.icono));
const PROCEDENCIAS = [
  { id: 'Mío', icono: 'casa' },
  { id: 'Biblioteca', icono: 'biblioteca' },
  { id: 'Prestado', icono: 'personas' },
];
const CATEGORIAS_INICIALES = [
  { orden: 0, nombre: 'Idea clave', colorHex: '#F5C518' },
  { orden: 1, nombre: 'Cita bonita', colorHex: '#34C759' },
  { orden: 2, nombre: 'Me emocionó', colorHex: '#FF6FA8' },
  { orden: 3, nombre: 'Para pensar', colorHex: '#4A90E2' },
  { orden: 4, nombre: 'Para investigar', colorHex: '#FF9500' },
];

// Cada cambio queda fechado (campo "modificado") y cada borrado se apunta en "borrados":
// así la sincronización sabe qué versión es la más reciente en cada dispositivo.
const ALMACENES_SYNC = ['libros', 'citas', 'categorias', 'palabras', 'colecciones'];
const BD = {
  db: null,
  memoria: null, // si el navegador no deja guardar, se trabaja en memoria
  abrir() {
    const vacia = () => ({ libros: {}, citas: {}, categorias: {}, borrados: {}, palabras: {}, colecciones: {}, papelera: {} });
    return new Promise(ok => {
      let r;
      try { r = indexedDB.open('mislibros', 5); } catch { this.memoria = vacia(); return ok(false); }
      r.onupgradeneeded = () => {
        const db = r.result;
        for (const [n, k] of [['libros', 'id'], ['citas', 'id'], ['categorias', 'orden'], ['borrados', 'id'], ['palabras', 'id'], ['colecciones', 'id'], ['papelera', 'id']]) {
          if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: k });
        }
      };
      r.onsuccess = () => { this.db = r.result; ok(true); };
      r.onerror = () => { this.memoria = vacia(); ok(false); };
    });
  },
  _marcar(a, o) {
    if (ALMACENES_SYNC.includes(a)) o.modificado = ahora();
  },
  _avisar(a) {
    if (ALMACENES_SYNC.includes(a)) window.alCambiarDatos?.();
  },
  _tx(almacen, modo, fn) {
    return new Promise((ok, mal) => {
      const t = this.db.transaction(almacen, modo);
      const s = t.objectStore(almacen);
      let res;
      const q = fn(s);
      if (q) q.onsuccess = () => { res = q.result; };
      t.oncomplete = () => ok(res);
      t.onerror = () => mal(t.error);
      t.onabort = () => mal(t.error);
    });
  },
  async todos(a) { return this.memoria ? Object.values(this.memoria[a]) : this._tx(a, 'readonly', s => s.getAll()); },
  async poner(a, o) {
    this._marcar(a, o);
    await this.ponerCrudo(a, o);
    this._avisar(a);
  },
  async ponerVarios(a, lista) {
    for (const o of lista) this._marcar(a, o);
    await this.ponerVariosCrudo(a, lista);
    this._avisar(a);
  },
  grupo: null, // al borrar un libro, el libro y sus citas van juntos a la papelera
  async borrar(a, id) {
    if (['libros', 'citas', 'palabras', 'colecciones'].includes(a)) {
      const o = (E[a] || []).find(x => x.id === id);
      if (o && !(a === 'citas' && citaVacia(o))) {
        const p = { id: uid(), a, obj: JSON.parse(JSON.stringify(o)), fecha: ahora(), grupo: this.grupo || uid() };
        try { await this.ponerCrudo('papelera', p); (E.papelera ||= []).push(p); window.ultimoBorrado = { grupo: p.grupo, t: Date.now() }; } catch { /* sin papelera, se borra igual */ }
      }
    }
    await this.borrarCrudo(a, id);
    if (a === 'libros' || a === 'citas' || a === 'palabras' || a === 'colecciones') await this.ponerCrudo('borrados', { id, fecha: ahora() });
    this._avisar(a);
  },
  // Versiones "crudas": sin fechar ni avisar (las usa la sincronización al traer datos).
  async ponerCrudo(a, o) {
    if (this.memoria) { this.memoria[a][o.id ?? o.orden] = o; return; }
    return this._tx(a, 'readwrite', s => s.put(o));
  },
  async ponerVariosCrudo(a, lista) {
    if (this.memoria) { for (const o of lista) this.memoria[a][o.id ?? o.orden] = o; return; }
    return this._tx(a, 'readwrite', s => { for (const o of lista) s.put(o); });
  },
  async borrarCrudo(a, id) {
    if (this.memoria) { delete this.memoria[a][id]; return; }
    return this._tx(a, 'readwrite', s => s.delete(id));
  },
};

const E = {
  libros: [],
  citas: [],
  palabras: [],
  categorias: [],
  vista: 'libros',
  sel: null,
  colecciones: [],
  filtro: { estado: null, etiqueta: '', prestados: false, texto: '' },
  filtroCitas: { cat: -1, texto: '', fuente: '' },
};

function nuevoLibro(d = {}, estado = 'Cajón de sastre') {
  return {
    id: uid(), isbn: d.isbn || '', titulo: d.titulo || '', autores: d.autores || '', editorial: d.editorial || '',
    fechaPublicacion: d.fechaPublicacion || '', paginas: d.paginas || 0, descripcion: d.descripcion || '',
    portada: d.portada || '', estado, procedencia: 'Mío', lugar: '', fechaDevolucion: null,
    paginaActual: 0, fechaProgreso: null, notas: d.notas || '', fechaInicio: estado === 'Leyendo' ? ahora() : null,
    fechaFin: estado === 'Leído' ? ahora() : null, fechaAlta: ahora(), etiquetas: [],
    ...(window.Extras?.serieDelTitulo(d.titulo) ? (({ serie, numero }) => ({ serie, numeroSerie: numero }))(Extras.serieDelTitulo(d.titulo)) : {}),
  };
}
const libroPorId = id => E.libros.find(l => l.id === id);
const citasDe = id => {
  const l = libroPorId(id);
  return E.citas.filter(c => c.libroId === id).sort((a, b) => (posicionCita(a, l) - posicionCita(b, l)) || a.fecha.localeCompare(b.fecha));
};
/** Dónde está la cita en el libro, para ordenarlas: la página, o el porcentaje pasado a páginas si se sabe cuántas tiene. */
function posicionCita(c, l) {
  if (c.ubicacion === 'porcentaje') return l?.paginas ? (c.porcentaje || 0) / 100 * l.paginas : (c.porcentaje || 0);
  return c.pagina || 0;
}
/** «p. 12», «37 %», con el capítulo si lo hay: «37 % · cap. 4». */
function dondeCita(c, { capitulo = true, corto = false } = {}) {
  const pos = c.ubicacion === 'porcentaje' ? (c.porcentaje ? String(c.porcentaje).replace('.', ',') + ' %' : '') : (c.pagina ? (c.paginaHasta > c.pagina ? `pp. ${c.pagina}–${c.paginaHasta}` : 'p. ' + c.pagina) : '');
  const cap = capitulo && c.capitulo ? (/^[\dIVXLCivxlc]+$/.test(c.capitulo.trim()) ? 'cap. ' : '') + c.capitulo.trim() : '';
  if (corto) return pos || cap;
  return [pos, cap].filter(Boolean).join(' · ');
}
/** Si apuntas citas o buscas palabras de un libro del cajón o de «Quiero leerlo», es que lo estás leyendo. */
async function marcarLeyendo(l) {
  if (!l || !['Cajón de sastre', 'Quiero leerlo'].includes(l.estado)) return false;
  l.estado = 'Leyendo';
  l.fechaInicio ||= ahora();
  await guardarLibro(l, true);
  avisar(`«${l.titulo}» pasa a Leyendo`);
  return true;
}
/** Una página (o %) apuntada en una cita o una palabra: si vas más adelante, pasa a ser «Voy por». */
async function avanzarHasta(l, { pagina = 0, porcentaje = 0 } = {}) {
  if (!l) return false;
  const enPct = l.avanceEn === 'porcentaje';
  let campo, v;
  if (enPct && porcentaje > 0) { campo = 'porcentajeActual'; v = Math.min(100, porcentaje); }
  else if (!enPct && pagina > 0 && (!l.paginas || pagina <= l.paginas)) { campo = 'paginaActual'; v = pagina; }
  else if (enPct && pagina > 0 && l.paginas && pagina <= l.paginas) { campo = 'porcentajeActual'; v = Math.round(pagina / l.paginas * 1000) / 10; }
  else return false;
  const anterior = l[campo] || 0;
  if (v <= anterior) return false;
  l[campo] = v;
  window.Extras?.anotarAvance(l, campo, anterior);
  l.fechaProgreso = ahora();
  await guardarLibro(l, true);
  return true;
}

/** Una cita nueva empieza como la última del libro: con página o con porcentaje (ebook). */
// ----- Buscar una palabra tocándola en la cita -----
const RE_PALABRA = /[A-Za-zÀ-ÖØ-öø-ÿĀ-žẞß][A-Za-zÀ-ÖØ-öø-ÿĀ-žẞß'’-]*/g;
function pintarPalabrasCita(c) {
  const cont = $('#palabras-cita');
  if (!cont) return;
  const texto = $('#cita-texto')?.value || c.texto || '';
  if (!texto.trim()) { cont.innerHTML = '<p class="nota-pequena">Escribe antes la cita.</p>'; return; }
  const guardadas = new Set(E.palabras.filter(p => p.libroId === c.libroId).map(p => p.palabra.toLowerCase()));
  let html = '', i = 0, m;
  RE_PALABRA.lastIndex = 0;
  while ((m = RE_PALABRA.exec(texto))) {
    html += esc(texto.slice(i, m.index));
    const w = m[0].replace(/[-'’]+$/, '');
    html += `<button type="button" class="palabra-cita${guardadas.has(w.toLowerCase()) ? ' guardada' : ''}" data-accion="palabra-de-cita" data-pos="${m.index}" data-palabra="${esc(w)}">${esc(m[0])}</button>`;
    i = m.index + m[0].length;
  }
  html += esc(texto.slice(i));
  cont.innerHTML = `<p class="nota-pequena" style="margin:0 0 6px">Toca la palabra que quieras buscar.</p><div class="texto-palabras">${html}</div>`;
}
/** La frase de la cita en la que está la palabra (para la tarjeta). */
function fraseDe(texto, pos) {
  const fin = /[.!?…;]/;
  let a = pos, b = pos;
  while (a > 0 && !fin.test(texto[a - 1])) a--;
  while (b < texto.length && !fin.test(texto[b])) b++;
  const f = texto.slice(a, Math.min(texto.length, b + 1)).replace(/\s+/g, ' ').trim();
  return f.length > 300 ? f.slice(0, 300) + '…' : f;
}

function citaNueva(l, imagen = '') {
  marcarLeyendo(l);
  const ultima = E.citas.filter(x => x.libroId === l.id).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0];
  const ebook = ultima ? ultima.ubicacion === 'porcentaje' : l.avanceEn === 'porcentaje';
  const c = { id: uid(), libroId: l.id, imagen, pagina: ebook ? 0 : (l.paginaActual || 0), comentario: '', texto: '', categoria: -1, fecha: ahora() };
  if (ebook) { c.ubicacion = 'porcentaje'; c.porcentaje = l.avanceEn === 'porcentaje' ? (l.porcentajeActual || 0) : 0; }
  if (ultima?.capitulo) c.capitulo = ultima.capitulo;
  return c;
}
/** Citas que no vienen de un libro: películas, canciones, artículos… */
const TIPOS_FUENTE = [
  { k: 'pelicula', n: 'Película o serie', e: '🎬', titulo: 'Título de la película o serie', autor: 'Quién lo dice (personaje, director…)', donde: 'Minuto o capítulo', sug: 'pelicula' },
  { k: 'cancion', n: 'Canción', e: '🎵', titulo: 'Título de la canción', autor: 'Artista o grupo', donde: 'Disco', sug: 'cancion' },
  { k: 'articulo', n: 'Artículo', e: '📰', titulo: 'Título del artículo', autor: 'Autor/a', donde: 'Periódico o revista, fecha' },
  { k: 'podcast', n: 'Podcast', e: '🎙️', titulo: 'Podcast o episodio', autor: 'Quién lo dice', donde: 'Minuto' },
  { k: 'conversacion', n: 'Conversación', e: '💬', titulo: 'De qué hablabais (opcional)', autor: 'Quién lo dijo', donde: 'Dónde y cuándo' },
  { k: 'otro', n: 'Otro', e: '✳️', titulo: 'De dónde es', autor: 'Autor/a', donde: 'Dónde', sug: 'otro' },
];
function tipoFuente(k) { return TIPOS_FUENTE.find(t => t.k === k) || TIPOS_FUENTE[5]; }
/** De dónde es una cita, en una línea: «Stoner, p. 12» o «🎬 Perfect Days, Hirayama». */
function origenCita(c, { conDonde = true, conAutor = false } = {}) {
  const l = libroPorId(c.libroId);
  if (l) return [l.titulo, conAutor ? l.autores : '', conDonde ? dondeCita(c) : ''].filter(Boolean).join(', ');
  const f = c.fuente || {};
  const t = tipoFuente(f.tipo);
  return [`${t.e} ${f.titulo || t.n}`, f.autor, conDonde ? f.donde : ''].filter(Boolean).join(', ');
}
const categoria = n => E.categorias.find(c => c.orden === n && !c.borrada);
const categoriasVisibles = () => E.categorias.filter(c => !c.borrada).sort((a, b) => a.orden - b.orden);
const COLORES_NUEVAS = ['#AF52DE', '#5AC8FA', '#A2845E', '#FF3B30', '#30B0C7', '#8E8E93', '#FFCC00', '#00C7BE'];

const pendientesGuardar = new Map();
function guardarLibro(l, inmediato = false) {
  clearTimeout(pendientesGuardar.get(l.id));
  if (inmediato) return BD.poner('libros', l);
  pendientesGuardar.set(l.id, setTimeout(() => BD.poner('libros', l), 400));
}
async function anadirLibro(l) {
  E.libros.unshift(l);
  await BD.poner('libros', l);
  // sin portada (p. ej. encontrado por la IA o creado a mano): se busca sola por el título
  if (!l.portada && l.titulo && !l.pendiente) setTimeout(() => portadaAutomatica(l), 50);
}
async function borrarLibro(l) {
  BD.grupo = uid();
  try {
    await BD.borrar('libros', l.id);
    for (const c of citasDe(l.id)) await BD.borrar('citas', c.id);
  } finally { BD.grupo = null; }
  E.libros = E.libros.filter(x => x.id !== l.id);
  E.citas = E.citas.filter(c => c.libroId !== l.id);
}
/** Porcentaje leído: el que has puesto tú (ebooks) o el que sale de las páginas. null si no se sabe. */
function porcentajeLibro(l) {
  if (l.avanceEn === 'porcentaje') return Math.min(100, Math.max(0, l.porcentajeActual || 0));
  return l.paginas > 0 ? Math.min(100, Math.round((l.paginaActual || 0) / l.paginas * 100)) : null;
}
const textoPct = n => String(Math.round(n * 10) / 10).replace('.', ',') + ' %';

function cambiarEstado(l, nuevo) {
  l.estado = nuevo;
  if (nuevo === 'Leyendo' && !l.fechaInicio) l.fechaInicio = ahora();
  if (nuevo === 'Leído') {
    if (!l.fechaFin) l.fechaFin = ahora();
    if (l.paginas > 0) l.paginaActual = l.paginas;
    if (l.avanceEn === 'porcentaje') l.porcentajeActual = 100;
  }
}
function libroExiste(d) {
  const vars = d.isbn ? Buscador.variantes(d.isbn) : [];
  const clave = (d.titulo + '|' + d.autores).toLowerCase();
  return E.libros.find(l => (l.isbn && vars.includes(l.isbn)) || (l.titulo + '|' + l.autores).toLowerCase() === clave);
}
const limpiarEtiqueta = t => String(t || '').replace(/#/g, '').replace(/\s+/g, ' ').trim();
function todasLasEtiquetas() {
  const m = new Map();
  for (const l of E.libros) for (const e of l.etiquetas || []) {
    const k = e.toLowerCase();
    if (!m.has(k)) m.set(k, { nombre: e, n: 0 });
    m.get(k).n++;
  }
  return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

// ---------- Búsqueda de datos de libros ----------
const ERRORES_RED = ['no responde', 'tardó demasiado', 'sin internet'];
const sinConexion = () => navigator.onLine === false;

async function pedirJSON(url, ms = 12000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) return { error: r.status === 429 ? 'demasiadas consultas (429)' : 'error ' + r.status };
    return { datos: await r.json() };
  } catch (e) {
    if (e.name === 'AbortError') return { error: 'tardó demasiado' };
    return { error: navigator.onLine === false ? 'sin internet' : 'no responde' };
  } finally {
    clearTimeout(t);
  }
}
function jsonp(url, ms = 12000) {
  return new Promise(ok => {
    const nombre = 'ml_cb_' + uid();
    const s = document.createElement('script');
    const t = setTimeout(() => { fin(); ok({ error: 'tardó demasiado' }); }, ms);
    function fin() { clearTimeout(t); window[nombre] = () => {}; s.remove(); }
    window[nombre] = d => { fin(); ok({ datos: d }); };
    s.onerror = () => { fin(); ok({ error: 'no responde' }); };
    s.src = url + (url.includes('?') ? '&' : '?') + 'callback=' + nombre;
    document.head.appendChild(s);
  });
}

const Buscador = {
  limpiar: t => String(t || '').toUpperCase().replace(/[^0-9X]/g, ''),

  valido13(s) {
    if (!/^\d{13}$/.test(s)) return false;
    let suma = 0;
    for (let i = 0; i < 12; i++) suma += +s[i] * (i % 2 ? 3 : 1);
    return (10 - (suma % 10)) % 10 === +s[12];
  },

  /** Las dos formas de un ISBN (13 y 10 cifras). La de 13 va primero. */
  variantes(isbn) {
    const l = [isbn];
    if (isbn.length === 13 && isbn.startsWith('978')) {
      const c = isbn.slice(3, 12);
      let s = 0;
      for (let i = 0; i < 9; i++) s += +c[i] * (10 - i);
      const k = (11 - (s % 11)) % 11;
      l.push(c + (k === 10 ? 'X' : k));
    } else if (isbn.length === 10) {
      const c = '978' + isbn.slice(0, 9);
      let s = 0;
      for (let i = 0; i < 12; i++) s += +c[i] * (i % 2 ? 3 : 1);
      l.unshift(c + ((10 - (s % 10)) % 10));
    }
    return l;
  },

  /** Saca un ISBN de un texto o una dirección (Amazon: /dp/ISBN-10). */
  isbnEn(texto) {
    const sin = String(texto).replace(/-/g, '');
    const re = /(^|\D)(97[89]\d{10})(?!\d)/g;
    let m;
    while ((m = re.exec(sin))) if (this.valido13(m[2])) return m[2];
    const a = String(texto).match(/\/(?:dp|gp\/product|ASIN)\/(\d{9}[\dXx])(?![0-9A-Za-z])/);
    return a ? a[1].toUpperCase() : null;
  },

  // Google Books
  async google(q, max = 10) {
    const u = new URL('https://www.googleapis.com/books/v1/volumes');
    u.searchParams.set('q', q);
    u.searchParams.set('maxResults', max);
    const clave = ajuste.leer('claveGoogle').trim();
    if (clave) u.searchParams.set('key', clave);
    const r = await pedirJSON(u);
    return { vols: (r.datos?.items || []).map(i => i.volumeInfo).filter(Boolean), error: r.error };
  },
  deGoogle(v, isbn) {
    const img = v.imageLinks?.thumbnail || v.imageLinks?.smallThumbnail || '';
    return {
      isbn, titulo: [v.title, v.subtitle].filter(Boolean).join(': '), autores: (v.authors || []).join(', '),
      editorial: v.publisher || '', fechaPublicacion: v.publishedDate || '', paginas: v.pageCount || 0,
      descripcion: v.description || '', portada: img.replace('http://', 'https://').replace('&edge=curl', ''),
    };
  },
  isbnDe(v) {
    const ids = v.industryIdentifiers || [];
    const i = ids.find(x => x.type === 'ISBN_13') || ids.find(x => x.type === 'ISBN_10');
    return i ? this.limpiar(i.identifier) : '';
  },
  async fuenteGoogle(isbns) {
    const buscados = new Set(isbns);
    // También con el ISBN-10: algunos libros antiguos solo están registrados así
    const [a, b, c] = await Promise.all([this.google(isbns[0]), this.google('isbn:' + isbns[0]), isbns[1] ? this.google('isbn:' + isbns[1]) : { vols: [] }]);
    const v = [...a.vols, ...b.vols, ...c.vols].find(x => (x.industryIdentifiers || []).some(i => buscados.has(this.limpiar(i.identifier)))) || b.vols[0];
    if (v) {
      const d = this.deGoogle(v, isbns[0]);
      return d.titulo ? { d, estado: 'encontrado' } : { estado: 'lo tiene, pero sin título' };
    }
    if (a.error) return { estado: a.error };
    if (b.error) return { estado: b.error };
    return { estado: a.vols.length ? a.vols.length + ' resultados, ninguno con ese ISBN' : '0 resultados' };
  },

  // Apple Books (tienda española)
  deApple(l, isbn = '') {
    return {
      isbn, titulo: l.trackName || '', autores: (l.artistName || '').replace(/ & /g, ', '), editorial: '',
      fechaPublicacion: (l.releaseDate || '').slice(0, 4), paginas: 0, descripcion: quitarHTML(l.description || ''),
      portada: (l.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
    };
  },
  async fuenteApple(isbns) {
    const r = await jsonp('https://itunes.apple.com/lookup?country=ES&isbn=' + isbns.join(','));
    if (r.error) return { estado: r.error };
    const l = (r.datos?.results || []).find(x => x.trackName);
    return l ? { d: this.deApple(l, isbns[0]), estado: 'encontrado' } : { estado: 'no lo tiene' };
  },

  // Open Library
  async fuenteOL(isbns) {
    const r = await pedirJSON('https://openlibrary.org/api/books?format=json&jscmd=data&bibkeys=' + isbns.map(i => 'ISBN:' + i).join(','));
    if (r.error) return { estado: r.error };
    const l = Object.values(r.datos || {}).find(x => x.title);
    if (!l) return { estado: 'no lo tiene' };
    return {
      estado: 'encontrado',
      d: {
        isbn: isbns[0], titulo: [l.title, l.subtitle].filter(Boolean).join(': '),
        autores: (l.authors || []).map(a => a.name).join(', '), editorial: (l.publishers || []).map(p => p.name).join(', '),
        fechaPublicacion: l.publish_date || '', paginas: l.number_of_pages || 0, descripcion: '',
        portada: l.cover?.large || l.cover?.medium || '',
      },
    };
  },
  async fuenteOLBusqueda(isbn) {
    const r = await pedirJSON('https://openlibrary.org/search.json?limit=1&fields=title,subtitle,author_name,publisher,first_publish_year,number_of_pages_median,cover_i&isbn=' + isbn);
    if (r.error) return { estado: r.error };
    const doc = r.datos?.docs?.[0];
    if (!doc?.title) return { estado: 'no lo tiene' };
    return {
      estado: 'encontrado',
      d: {
        isbn, titulo: [doc.title, doc.subtitle].filter(Boolean).join(': '), autores: (doc.author_name || []).join(', '),
        editorial: (doc.publisher || [])[0] || '', fechaPublicacion: doc.first_publish_year ? String(doc.first_publish_year) : '',
        paginas: doc.number_of_pages_median || 0, descripcion: '',
        portada: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : '',
      },
    };
  },

  /** Pregunta a todas las fuentes a la vez y junta lo que encuentran. */
  async buscarIsbn(bruto) {
    const isbns = this.variantes(this.limpiar(bruto));
    if (sinConexion()) return { d: null, sinRed: true, informe: ['Sin conexión'] };
    const nombres = [ajuste.leer('claveGoogle').trim() ? 'Google (con clave)' : 'Google', 'Apple Books', 'Open Library', 'Open Library (buscador)'];
    const rs = await Promise.all([this.fuenteGoogle(isbns), this.fuenteApple(isbns), this.fuenteOL(isbns), this.fuenteOLBusqueda(isbns[0])]);
    const d = { isbn: isbns[0], titulo: '', autores: '', editorial: '', fechaPublicacion: '', paginas: 0, descripcion: '', portada: '' };
    for (const r of rs) {
      if (!r.d) continue;
      for (const k of ['titulo', 'autores', 'editorial', 'fechaPublicacion', 'descripcion']) if (!d[k] && r.d[k]) d[k] = r.d[k];
      if (!d.paginas && r.d.paginas) d.paginas = r.d.paginas;
    }
    for (const i of [1, 2, 3, 0]) if (rs[i].d?.portada) { d.portada = rs[i].d.portada; break; }
    if (!d.portada && d.titulo) d.portada = `https://covers.openlibrary.org/b/isbn/${isbns[0]}-L.jpg?default=false`;
    const sinRed = !d.titulo && rs.every(r => ERRORES_RED.includes(r.estado));
    const informe = rs.map((r, i) => nombres[i] + ': ' + r.estado);
    // Más fuentes solo si las anteriores no lo tienen
    if (!d.titulo && !sinRed && /^9783/.test(isbns[0])) {
      const dnb = await this.fuenteDNB(isbns[0]);
      informe.push('Biblioteca Nacional Alemana: ' + dnb.estado);
      if (dnb.d) Object.assign(d, dnb.d);
    }
    if (!d.titulo && !sinRed && window.Extras?.iaActiva()) {
      try {
        const ia = await Extras.libroPorIsbnIA(isbns[0]);
        informe.push('Búsqueda en internet con IA: ' + (ia ? 'encontrado' : 'no lo encuentra'));
        if (ia) Object.assign(d, ia, { isbn: isbns[0] });
      } catch (e) { informe.push('Búsqueda en internet con IA: ' + e.message); }
    }
    return { d: d.titulo ? d : null, sinRed, informe };
  },

  /** Deutsche Nationalbibliothek: muy completa para libros alemanes, también los recién salidos. */
  async fuenteDNB(isbn) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 9000);
      const r = await fetch(`https://services.dnb.de/sru/dnb?version=1.1&operation=searchRetrieve&recordSchema=oai_dc&maximumRecords=1&query=num%3D${isbn}`, { signal: ctrl.signal });
      clearTimeout(t);
      if (!r.ok) return { d: null, estado: 'error ' + r.status };
      const xml = new DOMParser().parseFromString(await r.text(), 'application/xml');
      const uno = n => xml.getElementsByTagNameNS('*', n)[0]?.textContent?.trim() || '';
      const titulo = uno('title');
      if (!titulo) return { d: null, estado: 'no lo tiene' };
      const [tit, resp] = titulo.split(' / ');
      const autores = [...xml.getElementsByTagNameNS('*', 'creator')].map(x => x.textContent.replace(/\s*\[.*?\]\s*/g, '').trim())
        .map(a => (/^([^,]+),\s*(.+)$/.test(a) ? a.replace(/^([^,]+),\s*(.+)$/, '$2 $1') : a)).filter(Boolean);
      const ext = xml.getElementsByTagNameNS('*', 'format')[0]?.textContent || '';
      return { d: { titulo: tit.replace(/\s*:\s*/, ': ').trim(), autores: autores.join(', ') || (resp || '').trim(), editorial: uno('publisher').replace(/^.*?:\s*/, ''), fechaPublicacion: (uno('date').match(/\d{4}/) || [''])[0], paginas: +((ext.match(/(\d+)\s*Seiten/) || [])[1] || 0), idioma: 'de' }, estado: 'encontrado' };
    } catch (e) {
      return { d: null, estado: e.name === 'AbortError' ? 'no responde' : 'no deja consultarse desde aquí' };
    }
  },

  /** Por título, autor o lo que escribas. Junta Google y Apple Books. */
  ultimaSinRed: false,
  async buscarTexto(q) {
    q = q.trim();
    this.ultimaSinRed = false;
    if (!q) return [];
    if (sinConexion()) { this.ultimaSinRed = true; return []; }
    const [g, a] = await Promise.all([
      this.google(q, 25),
      jsonp('https://itunes.apple.com/search?media=ebook&country=ES&limit=25&term=' + encodeURIComponent(q)),
    ]);
    const lista = [
      ...g.vols.map(v => this.deGoogle(v, this.isbnDe(v))),
      ...((a.datos?.results) || []).map(x => this.deApple(x)),
    ].filter(d => d.titulo);
    this.ultimaSinRed = !lista.length && ERRORES_RED.includes(g.error) && ERRORES_RED.includes(a.error);
    const vistos = new Set();
    return lista.filter(d => {
      const k = (d.titulo + '|' + d.autores).toLowerCase();
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });
  },

  /** Completa un resultado de búsqueda con todas las fuentes, si tiene ISBN. */
  async completar(d) {
    if (d.isbn) {
      const r = await this.buscarIsbn(d.isbn);
      if (r.d) {
        const portadaBuena = r.d.portada && !r.d.portada.includes('default=false') ? r.d.portada : (d.portada || r.d.portada);
        return { ...r.d, descripcion: r.d.descripcion || d.descripcion, portada: portadaBuena };
      }
    }
    return d;
  },

  /** Intenta adivinar el título a partir de una dirección (p. ej. goodreads.com/book/show/123-los-asquerosos). */
  tituloDeEnlace(url) {
    let u;
    try { u = new URL(url); } catch { return ''; }
    const genericas = new Set(['libro', 'libros', 'book', 'books', 'show', 'dp', 'es', 'en', 'products', 'product', 'p', 'item', 'gp', 'ebook', 'ebooks', 'isbn', 'search', 'work', 'works', 'edition', 'tienda']);
    let mejor = '';
    for (let p of u.pathname.split('/')) {
      try { p = decodeURIComponent(p); } catch { /* deja el trozo tal cual */ }
      p = p.replace(/\.(html?|php|aspx?)$/i, '').replace(/^\d+[-.]/, '').replace(/[-_+.]+/g, ' ').replace(/\b\d{5,}\b/g, ' ').replace(/\s+/g, ' ').trim();
      if (!/[a-záéíóúñü]{3,}/i.test(p) || genericas.has(p.toLowerCase())) continue;
      if (p.length > mejor.length) mejor = p;
    }
    return mejor.replace(/^(libro|book)\s+/i, '').slice(0, 120);
  },

  /** Convierte lo pegado (enlace, ISBN o título) en datos de un libro. */
  async resolver(entrada) {
    if (sinConexion()) return { sinRed: true };
    if (/^https?:\/\//i.test(entrada)) {
      const isbn = this.isbnEn(entrada);
      if (isbn) {
        const r = await this.buscarIsbn(isbn);
        if (r.d) return { d: r.d };
        if (r.sinRed) return { sinRed: true };
      }
      const titulo = this.tituloDeEnlace(entrada);
      if (titulo) {
        const lista = await this.buscarTexto(titulo);
        if (lista[0]) return { d: await this.completar(lista[0]), dudoso: true };
        if (this.ultimaSinRed) return { sinRed: true };
      }
      return null;
    }
    let isbn = this.isbnEn(entrada);
    const solo = this.limpiar(entrada);
    if (!isbn && solo.length === 10 && solo.length === entrada.replace(/[\s-]/g, '').length) isbn = solo;
    if (isbn) {
      const r = await this.buscarIsbn(isbn);
      if (r.d) return { d: r.d };
      if (r.sinRed) return { sinRed: true };
    }
    const lista = await this.buscarTexto(entrada);
    if (lista[0]) return { d: await this.completar(lista[0]), dudoso: true };
    return this.ultimaSinRed ? { sinRed: true } : null;
  },

  /** Qué tipo de entrada es: enlace, ISBN o título. */
  tipoDe(entrada) {
    if (/^https?:\/\//i.test(entrada)) return { tipo: 'enlace', valor: entrada };
    const isbn = this.isbnEn(entrada);
    if (isbn) return { tipo: 'isbn', valor: isbn };
    const solo = this.limpiar(entrada);
    if (solo.length === 10 && solo.length === entrada.replace(/[\s-]/g, '').length) return { tipo: 'isbn', valor: solo };
    return { tipo: 'texto', valor: entrada.trim() };
  },
};

function entradasPegadas(texto) {
  const lista = [];
  for (const bruta of String(texto).split(/\r?\n/)) {
    const linea = bruta.trim();
    if (!linea) continue;
    const enlaces = linea.match(/https?:\/\/[^\s<>"']+/gi);
    if (enlaces) lista.push(...enlaces.map(e => e.replace(/[),.;]+$/, '')));
    else lista.push(linea);
  }
  return [...new Set(lista)];
}

// ---------- Imágenes y texto de las fotos ----------
function comprimirImagen(archivo, max = 1800, calidad = 0.82) {
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      const e = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * e);
      c.height = Math.round(img.naturalHeight * e);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', calidad));
    };
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error('No se pudo leer la imagen')); };
    img.src = url;
  });
}

let trabajadorOCR = null;
let alProgresoOCR = null;
// El lector necesita saber el idioma del texto (ä, ö, ü, ß, ñ, acentos y su diccionario).
const IDIOMAS_OCR = { es: { codigo: 'spa', nombre: 'Español' }, en: { codigo: 'eng', nombre: 'Inglés' }, de: { codigo: 'deu', nombre: 'Alemán' } };
let idiomaTrabajador = null;
async function trabajador(idioma = 'es') {
  if (!window.Tesseract) throw new Error('sin-libreria');
  const codigo = (IDIOMAS_OCR[idioma] || IDIOMAS_OCR.es).codigo;
  if (trabajadorOCR && idiomaTrabajador !== codigo) {
    try { await trabajadorOCR.terminate(); } catch { /* ya estaba cerrado */ }
    trabajadorOCR = null;
  }
  if (!trabajadorOCR) {
    trabajadorOCR = await Tesseract.createWorker(codigo, 1, { logger: m => alProgresoOCR?.(m) });
    idiomaTrabajador = codigo;
    await trabajadorOCR.setParameters({ preserve_interword_spaces: '1' });
  }
  return trabajadorOCR;
}
function cargarImagen(src) {
  return new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = src; });
}

/** Pasa a grises y quita sombras y luz desigual: divide cada punto por el "fondo" (la foto muy
 *  desenfocada), así el papel queda blanco y la tinta oscura aunque haya una sombra. */
function limpiarParaLeer(lienzo) {
  const w = lienzo.width;
  const h = lienzo.height;
  const ctx = lienzo.getContext('2d', { willReadFrequently: true });
  const datos = ctx.getImageData(0, 0, w, h);
  const d = datos.data;
  // fondo: reducir mucho y volver a ampliar = desenfoque barato
  const pw = Math.max(8, Math.round(w / 24));
  const ph = Math.max(8, Math.round(h / 24));
  const peq = document.createElement('canvas');
  peq.width = pw; peq.height = ph;
  const pctx = peq.getContext('2d');
  pctx.imageSmoothingQuality = 'high';
  pctx.drawImage(lienzo, 0, 0, pw, ph);
  const fondoC = document.createElement('canvas');
  fondoC.width = w; fondoC.height = h;
  const fctx = fondoC.getContext('2d', { willReadFrequently: true });
  fctx.imageSmoothingQuality = 'high';
  fctx.drawImage(peq, 0, 0, w, h);
  const f = fctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < d.length; i += 4) {
    const gris = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    const fondo = Math.max(1, f[i] * 0.299 + f[i + 1] * 0.587 + f[i + 2] * 0.114);
    // 0 = tinta, 255 = papel, con algo más de contraste
    let v = (gris / fondo) * 255;
    v = (v - 80) * 1.55;
    v = v < 0 ? 0 : v > 255 ? 255 : v;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(datos, 0, 0);
  return lienzo;
}

/** Borra líneas finas y largas (subrayados a lápiz o boli) que confunden al lector. */
function quitarSubrayados(lienzo, altoLinea) {
  const w = lienzo.width;
  const h = lienzo.height;
  const ctx = lienzo.getContext('2d', { willReadFrequently: true });
  const datos = ctx.getImageData(0, 0, w, h);
  const d = datos.data;
  const oscuro = (x, y) => d[(y * w + x) * 4] < 150;
  const largoMin = Math.max(30, Math.round(altoLinea * 1.6));
  const grosor = Math.max(2, Math.round(altoLinea * 0.12));
  const borrar = [];
  for (let y = grosor + 1; y < h - grosor - 1; y++) {
    let ini = -1;
    for (let x = 0; x <= w; x++) {
      const o = x < w && oscuro(x, y);
      if (o && ini < 0) ini = x;
      if (!o && ini >= 0) {
        if (x - ini >= largoMin) {
          for (let k = ini; k < x; k++) {
            // es una raya si por encima y por debajo, a poca distancia, hay papel
            if (!oscuro(k, y - grosor - 1) && !oscuro(k, y + grosor + 1)) borrar.push(y * w + k);
          }
        }
        ini = -1;
      }
    }
  }
  for (const p of borrar) {
    for (let dy = -grosor; dy <= grosor; dy++) {
      const q = (p + dy * w) * 4;
      if (q >= 0 && q < d.length) d[q] = d[q + 1] = d[q + 2] = 255;
    }
  }
  ctx.putImageData(datos, 0, 0);
}

/** Primera lectura: toda la página, para poder marcar las líneas con el dedo. */
async function leerTextoDeFoto(dataURL, idioma = 'es') {
  const t = await trabajador(idioma);
  const img = await cargarImagen(dataURL);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  c.getContext('2d').drawImage(img, 0, 0);
  limpiarParaLeer(c);
  await t.setParameters({ tessedit_pageseg_mode: '3' });
  const { data } = await t.recognize(c);
  return (data.lines || [])
    .map((l, i) => ({ id: i, texto: (l.text || '').trim(), caja: l.bbox }))
    .filter(l => l.texto && l.caja);
}

/** Segunda lectura, solo de las líneas marcadas: recortadas, ampliadas y sin subrayados. */
async function releerLineas(dataURL, lineas, idioma = 'es') {
  if (!lineas.length) return '';
  const t = await trabajador(idioma);
  const img = await cargarImagen(dataURL);
  const altos = lineas.map(l => l.caja.y1 - l.caja.y0).sort((a, b) => a - b);
  const alto = Math.max(8, altos[Math.floor(altos.length / 2)]);
  const margen = Math.round(alto * 0.8);
  const x0 = Math.max(0, Math.min(...lineas.map(l => l.caja.x0)) - margen);
  const y0 = Math.max(0, Math.min(...lineas.map(l => l.caja.y0)) - margen);
  const x1 = Math.min(img.naturalWidth, Math.max(...lineas.map(l => l.caja.x1)) + margen);
  const y1 = Math.min(img.naturalHeight, Math.max(...lineas.map(l => l.caja.y1)) + margen);
  // Tesseract lee mejor con renglones de unos 40-50 píxeles de alto
  const escala = Math.min(3, Math.max(1, 46 / alto));
  const c = document.createElement('canvas');
  c.width = Math.round((x1 - x0) * escala);
  c.height = Math.round((y1 - y0) * escala);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
  limpiarParaLeer(c);
  quitarSubrayados(c, alto * escala);
  await t.setParameters({ tessedit_pageseg_mode: '6' });
  try {
    const { data } = await t.recognize(c);
    const nuevas = (data.lines || []).map((l, i) => ({ id: i, texto: (l.text || '').trim() })).filter(l => l.texto);
    return unirLineas(nuevas);
  } finally {
    await t.setParameters({ tessedit_pageseg_mode: '3' });
  }
}
function unirLineas(lineas) {
  let r = '';
  for (const l of lineas) {
    const t = l.texto.trim();
    if (!t) continue;
    if (!r) r = t;
    else if (/[-‐]$/.test(r) && /^[a-záéíóúñü]/.test(t)) r = r.slice(0, -1) + t;
    else r += ' ' + t;
  }
  return r;
}

// ---------- Archivos (exportar e importar) ----------
async function entregarArchivo(nombre, contenido, tipo) {
  const blob = new Blob([contenido], { type: tipo });
  const archivo = new File([blob], nombre, { type: tipo });
  if (navigator.canShare && navigator.canShare({ files: [archivo] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
    try { await navigator.share({ files: [archivo], title: nombre }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
const base64De = dataURL => (String(dataURL || '').startsWith('data:') ? String(dataURL).split(',')[1] : null);
function dataURLDe(b64) {
  if (!b64) return '';
  const tipo = b64.startsWith('iVBOR') ? 'image/png' : 'image/jpeg';
  return `data:${tipo};base64,${b64}`;
}
function hoyArchivo() { return new Date().toISOString().slice(0, 10); }

function crearCopia() {
  return {
    app: 'MisLibros', version: 3, fecha: ahora(),
    categorias: E.categorias.map(c => ({ orden: c.orden, nombre: c.nombre, colorHex: c.colorHex, borrada: c.borrada || undefined })),
    palabras: E.palabras.map(p => ({ ...p })),
    colecciones: (E.colecciones || []).map(c => ({ ...c })),
    citasSueltas: E.citas.filter(c => !libroPorId(c.libroId)).map(c => ({ ...c, imagen: base64De(c.imagen) })),
    libros: E.libros.map(l => ({
      id: l.id, isbn: l.isbn, titulo: l.titulo, autores: l.autores, editorial: l.editorial, fechaPublicacion: l.fechaPublicacion,
      paginas: l.paginas || 0, descripcion: l.descripcion, portada: base64De(l.portada),
      portadaURL: l.portada && !l.portada.startsWith('data:') ? l.portada : undefined,
      estado: l.estado, procedencia: l.procedencia, lugar: l.lugar, fechaDevolucion: l.fechaDevolucion || undefined,
      paginaActual: l.paginaActual || 0, avanceEn: l.avanceEn || undefined, porcentajeActual: l.porcentajeActual || undefined,
      notas: l.notas, fechaInicio: l.fechaInicio || undefined,
      fechaFin: l.fechaFin || undefined, fechaAlta: l.fechaAlta, etiquetas: l.etiquetas || [],
      notasPagina: (l.notasPagina || []).length ? l.notasPagina : undefined,
      sugerencias: (l.sugerencias || []).length ? l.sugerencias : undefined,
      personajes: (l.personajes || []).length ? l.personajes : undefined,
      capitulos: (l.capitulos || []).length ? l.capitulos : undefined,
      lecturas: (l.lecturas || []).length ? l.lecturas : undefined,
      sesiones: (l.sesiones || []).length ? l.sesiones : undefined,
      diario: (l.diario || []).length ? l.diario : undefined,
      serie: l.serie || undefined, numeroSerie: l.numeroSerie || undefined,
      subrayados: citasDe(l.id).map(c => ({
        imagen: base64De(c.imagen), pagina: c.pagina || 0, comentario: c.comentario, fecha: c.fecha,
        texto: c.texto, categoria: c.categoria,
        ubicacion: c.ubicacion || undefined, porcentaje: c.porcentaje || undefined, capitulo: c.capitulo || undefined,
        hilo: (c.hilo || []).length ? c.hilo : undefined,
        paginaHasta: c.paginaHasta || undefined,
      })),
    })),
  };
}
async function restaurarCopia(json) {
  const copia = typeof json === 'string' ? JSON.parse(json) : json;
  if (!copia || !Array.isArray(copia.libros)) throw new Error('no es una copia');
  for (const ce of copia.categorias || []) {
    const c = { orden: ce.orden, nombre: ce.nombre, colorHex: ce.colorHex };
    if (ce.borrada) c.borrada = true;
    const i = E.categorias.findIndex(x => x.orden === c.orden);
    if (i >= 0) E.categorias[i] = c; else E.categorias.push(c);
    await BD.poner('categorias', c);
  }
  let nuevos = 0;
  const librosNuevos = [];
  const citasNuevas = [];
  const equivalencias = {}; // id del libro en la copia -> id aquí
  for (const e of copia.libros) {
    const ya = libroExiste({ isbn: e.isbn || '', titulo: e.titulo || '', autores: e.autores || '' });
    if (ya) { if (e.id) equivalencias[e.id] = ya.id; continue; }
    const l = nuevoLibro({
      isbn: e.isbn, titulo: e.titulo, autores: e.autores, editorial: e.editorial, fechaPublicacion: e.fechaPublicacion,
      paginas: e.paginas, descripcion: e.descripcion, portada: e.portada ? dataURLDe(e.portada) : (e.portadaURL || ''),
    }, e.estado && e.estado !== 'Por revisar' ? e.estado : 'Cajón de sastre');
    Object.assign(l, {
      procedencia: e.procedencia || 'Mío', lugar: e.lugar || '', fechaDevolucion: e.fechaDevolucion || null,
      paginaActual: e.paginaActual || 0, notas: e.notas || '',
      ...(e.avanceEn === 'porcentaje' ? { avanceEn: 'porcentaje' } : {}), porcentajeActual: e.porcentajeActual || 0, fechaInicio: e.fechaInicio || null, fechaFin: e.fechaFin || null,
      fechaAlta: e.fechaAlta || ahora(), etiquetas: e.etiquetas || [],
      notasPagina: Array.isArray(e.notasPagina) ? e.notasPagina : [],
      sugerencias: Array.isArray(e.sugerencias) ? e.sugerencias : [],
      ...Object.fromEntries(['personajes', 'capitulos', 'lecturas', 'diario', 'sesiones'].filter(k => Array.isArray(e[k])).map(k => [k, e[k]])),
      ...(e.serie ? { serie: e.serie, numeroSerie: e.numeroSerie || 0 } : {}),
    });
    if (e.id && !libroPorId(e.id)) l.id = e.id;
    if (e.id) equivalencias[e.id] = l.id;
    librosNuevos.push(l);
    E.libros.push(l);
    for (const s of e.subrayados || []) {
      citasNuevas.push({
        id: uid(), libroId: l.id, imagen: dataURLDe(s.imagen), pagina: s.pagina || 0, comentario: s.comentario || '',
        texto: s.texto || '', categoria: s.categoria ?? -1, fecha: s.fecha || ahora(),
        ...(s.ubicacion === 'porcentaje' ? { ubicacion: 'porcentaje', porcentaje: s.porcentaje || 0 } : {}),
        ...(s.capitulo ? { capitulo: s.capitulo } : {}),
        ...(Array.isArray(s.hilo) ? { hilo: s.hilo } : {}),
        ...(s.paginaHasta ? { paginaHasta: s.paginaHasta } : {}),
      });
    }
    nuevos++;
  }
  await BD.ponerVarios('libros', librosNuevos);
  await BD.ponerVarios('citas', citasNuevas);
  E.citas.push(...citasNuevas);
  const palabrasNuevas = [];
  for (const p of copia.palabras || []) {
    if (!p?.id || E.palabras.some(x => x.id === p.id)) continue;
    palabrasNuevas.push({ ...p, libroId: equivalencias[p.libroId] || p.libroId });
  }
  if (palabrasNuevas.length) {
    await BD.ponerVarios('palabras', palabrasNuevas);
    E.palabras.push(...palabrasNuevas);
  }
  const sueltas = (copia.citasSueltas || []).filter(c => c?.id && !E.citas.some(x => x.id === c.id)).map(c => ({ ...c, libroId: '', imagen: dataURLDe(c.imagen) }));
  if (sueltas.length) { await BD.ponerVarios('citas', sueltas); E.citas.push(...sueltas); }
  const cols = (copia.colecciones || []).filter(c => c?.id && !(E.colecciones || []).some(x => x.id === c.id));
  if (cols.length) { await BD.ponerVarios('colecciones', cols); (E.colecciones ||= []).push(...cols); }
  E.libros.sort((a, b) => b.fechaAlta.localeCompare(a.fechaAlta));
  return nuevos;
}
function csv(filas) {
  const campo = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  return '﻿' + filas.map(f => f.map(campo).join(';')).join('\r\n');
}
function csvLibros() {
  return csv([
    ['Título', 'Autor', 'ISBN', 'Editorial', 'Publicación', 'Páginas', 'Estado', 'De quién es', 'Biblioteca o persona', 'Devolver antes de', 'Página actual', 'Empezado', 'Terminado', 'Etiquetas', 'Notas', 'Citas'],
    ...E.libros.map(l => [l.titulo, l.autores, l.isbn, l.editorial, l.fechaPublicacion, l.paginas || '', l.estado, l.procedencia, l.lugar,
      fechaCorta(l.fechaDevolucion), l.avanceEn === 'porcentaje' ? (l.porcentajeActual ? textoPct(l.porcentajeActual) : '') : (l.paginaActual || ''), fechaCorta(l.fechaInicio), fechaCorta(l.fechaFin),
      (l.etiquetas || []).join(', '), l.notas, citasDe(l.id).length]),
  ]);
}
function csvCitas() {
  const filas = [['Cita', 'Categoría', 'Libro', 'Autor', 'Dónde (página o %, capítulo)', 'Comentario', 'Fecha']];
  for (const c of E.citas) {
    const l = libroPorId(c.libroId);
    const f = !l && c.fuente;
    filas.push([c.texto, categoria(c.categoria)?.nombre || '', l?.titulo || (f ? `${tipoFuente(f.tipo).n}: ${f.titulo || ''}` : ''), l?.autores || f?.autor || '', l ? dondeCita(c) : (f?.donde || ''), [c.comentario, ...(c.hilo || []).map(h => h.texto)].filter(Boolean).join(' / '), fechaCorta(c.fecha)]);
  }
  return csv(filas);
}
function htmlLegible() {
  const bloques = E.libros.map(l => {
    const datos = [l.estado, l.procedencia + (l.lugar ? ` (${l.lugar})` : '')];
    if (l.paginas) datos.push(l.paginas + ' págs.');
    if (l.avanceEn === 'porcentaje' && l.porcentajeActual) datos.push(`Voy por el ${textoPct(l.porcentajeActual)}`);
    else if (l.paginaActual) datos.push(`Voy por la ${l.paginaActual}` + (l.paginas ? ` de ${l.paginas}` : ''));
    if (l.fechaInicio) datos.push('Empezado: ' + fechaCorta(l.fechaInicio));
    if (l.fechaFin) datos.push('Terminado: ' + fechaCorta(l.fechaFin));
    const citas = citasDe(l.id).map(c => {
      const cat = categoria(c.categoria);
      return `<div class="cita" style="border-left-color:${esc(cat?.colorHex || '#ccc')}">
        <div class="etq">${cat ? `<span class="cat" style="border-color:${esc(cat.colorHex)}">${esc(cat.nombre)}</span>` : ''}${dondeCita(c) ? `<span class="pag">${esc(dondeCita(c))}</span>` : ''}</div>
        ${c.texto ? `<blockquote>“${esc(c.texto)}”</blockquote>` : ''}
        ${c.comentario ? `<p class="coment">${esc(c.comentario)}</p>` : ''}
        ${c.imagen ? `<details><summary>Ver foto de la página</summary><img class="sub" src="${c.imagen}" alt=""></details>` : ''}
      </div>`;
    }).join('');
    return `<article><div class="cab">${l.portada ? `<img class="portada" src="${esc(l.portada)}" alt="">` : ''}<div>
      <h2>${esc(l.titulo)}</h2><p class="autor">${esc(l.autores)}</p><p class="meta">${esc(datos.join(' · '))}</p>
      <p class="meta">${esc([l.editorial, l.fechaPublicacion, l.isbn && 'ISBN ' + l.isbn].filter(Boolean).join(' · '))}</p>
      ${(l.etiquetas || []).length ? `<p class="tags">${l.etiquetas.map(e => '#' + esc(e)).join(' ')}</p>` : ''}</div></div>
      ${l.notas ? `<h3>Mis notas</h3><p class="notas">${esc(l.notas).replace(/\n/g, '<br>')}</p>` : ''}
      ${(l.sugerencias || []).length ? `<h3>Me sugiere</h3>${l.sugerencias.map(sg => `<p class="notas">${tipoSugerencia(sg.tipo).e} <b>${esc(sg.titulo)}</b>${sg.autor ? ' · ' + esc(sg.autor) : ''}${sg.pagina ? ' (p. ' + sg.pagina + ')' : ''}${sg.nota ? '<br>' + esc(sg.nota) : ''}</p>`).join('')}` : ''}
      ${(l.notasPagina || []).length ? `<h3>Notas por página</h3>${[...l.notasPagina].sort((a, b) => a.pagina - b.pagina).map(n => `<p class="notas"><b>${n.pagina ? 'p. ' + n.pagina : 's/p'}</b> · ${esc(n.texto).replace(/\n/g, '<br>')}</p>`).join('')}` : ''}
      ${citas ? `<h3>Citas y subrayados</h3>${citas}` : ''}</article>`;
  }).join('\n');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mis Libros</title>
<style>body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:820px;margin:0 auto;padding:16px;color:#222;background:#f6f7f9}
h1{font-size:26px;margin:8px 0 4px}.fecha{color:#777;margin:0 0 24px}article{background:#fff;border:1px solid #e3e6eb;border-radius:12px;padding:16px;margin:0 0 16px}
.cab{display:flex;gap:16px}.portada{width:90px;height:135px;object-fit:cover;border-radius:6px;flex-shrink:0}h2{font-size:19px;margin:0 0 4px}
h3{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#59636f;margin:18px 0 6px}.autor{margin:0 0 6px;color:#555}.meta{margin:0 0 4px;color:#777;font-size:13px}
.tags{margin:4px 0 0;color:#1f4f8c;font-size:13px}.notas{background:#f3f5f8;padding:10px 12px;border-radius:8px;margin:0}
.cita{border-left:4px solid #ccc;padding:6px 0 6px 12px;margin:0 0 12px}.etq{display:flex;gap:6px;align-items:center;margin-bottom:4px}
.cat{font-size:12px;border:1px solid;border-radius:10px;padding:1px 8px}.pag{font-size:12px;color:#888}
blockquote{font-family:Georgia,serif;font-size:16px;line-height:1.5;margin:4px 0}.coment{font-size:14px;color:#555;margin:4px 0}
summary{font-size:13px;color:#1f4f8c;cursor:pointer}.sub{width:100%;max-width:520px;border-radius:8px;margin-top:6px}</style></head>
<body><h1>Mis Libros</h1><p class="fecha">Copia del ${fechaCorta(ahora())} · ${E.libros.length} libros</p>${bloques}</body></html>`;
}

// ---------- Libros guardados sin conexión ----------
function tituloVisible(l) {
  if (l.titulo) return l.titulo;
  if (l.isbn) return 'ISBN ' + l.isbn;
  return 'Sin título';
}

/** Crea un libro con lo poco que se sabe; sus datos se buscarán cuando haya red. */
function libroPendiente(t, estado) {
  const d = {};
  if (t.tipo === 'isbn') d.isbn = t.valor;
  if (t.tipo === 'texto') d.titulo = t.valor;
  if (t.tipo === 'enlace') {
    d.titulo = Buscador.tituloDeEnlace(t.valor);
    d.notas = 'Enlace: ' + t.valor;
    const isbn = Buscador.isbnEn(t.valor);
    if (isbn) d.isbn = Buscador.variantes(isbn)[0];
  }
  const l = nuevoLibro(d, estado);
  l.pendiente = { tipo: t.tipo, valor: t.valor, tituloProvisional: d.titulo || '' };
  return l;
}

/** Rellena solo lo que falta: lo que hayas escrito tú no se toca. */
function fusionarDatos(l, d) {
  const provisional = !l.titulo || l.titulo === l.pendiente?.tituloProvisional;
  if (provisional && d.titulo) l.titulo = d.titulo;
  for (const k of ['autores', 'editorial', 'fechaPublicacion', 'descripcion', 'portada', 'isbn']) {
    if (!l[k] && d[k]) l[k] = d[k];
  }
  if (!l.paginas && d.paginas) l.paginas = d.paginas;
}

// ----- Portada automática para los libros creados a mano -----
const normal = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ß]+/g, ' ').trim();

/** Portadas posibles para un título (Apple Books, Google Books y Open Library), las más parecidas primero. */
async function buscarPortadas(titulo, autores = '') {
  const q = [titulo, autores].filter(Boolean).join(' ');
  const [g, ap, ol] = await Promise.all([
    Buscador.google(q, 20),
    jsonp('https://itunes.apple.com/search?media=ebook&country=ES&limit=20&term=' + encodeURIComponent(q)),
    pedirJSON('https://openlibrary.org/search.json?limit=10&fields=title,author_name,cover_i&q=' + encodeURIComponent(q)),
  ]);
  Buscador.ultimaSinRed = [g.error, ap.error, ol.error].every(e => ERRORES_RED.includes(e));
  const todas = [
    ...((ap.datos?.results) || []).map(x => Buscador.deApple(x)),
    ...g.vols.map(v => Buscador.deGoogle(v, '')),
    ...((ol.datos?.docs) || []).filter(d => d.cover_i).map(d => ({ titulo: d.title, autores: (d.author_name || []).join(', '), portada: `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` })),
  ].filter(d => d.portada);
  const t = normal(titulo);
  const a = normal(autores).split(' ').filter(x => x.length > 2);
  const nota = d => {
    const dt = normal(d.titulo);
    let n = dt === t ? 4 : (dt.startsWith(t) || t.startsWith(dt)) ? 3 : t.split(' ').every(w => dt.includes(w)) ? 1 : 0;
    if (a.length && a.some(w => normal(d.autores).includes(w))) n += 2;
    if (/mzstatic/.test(d.portada)) n += 0.5; // las de Apple y Open Library son grandes; las de Google, pequeñas
    else if (/openlibrary/.test(d.portada)) n += 0.3;
    return n;
  };
  const vistas = new Set();
  return todas.map(d => ({ ...d, nota: nota(d) }))
    .filter(d => !vistas.has(d.portada) && vistas.add(d.portada))
    .sort((x, y) => y.nota - x.nota);
}

/** Pone sola la portada de un libro sin portada (o con una puesta sola antes). Sin red, lo deja para luego. */
async function portadaAutomatica(l) {
  if (!l?.titulo || (l.portada && !l.portadaAuto)) return;
  if (sinConexion()) { l.buscarPortada = true; guardarLibro(l, true); return; }
  const titulo = l.titulo;
  const lista = await buscarPortadas(l.titulo, l.autores);
  if (l.titulo !== titulo || (l.portada && !l.portadaAuto)) return; // mientras tanto lo has cambiado tú
  const mejor = lista.find(d => d.nota >= 3) || (lista[0]?.nota >= 1 ? lista[0] : null);
  delete l.buscarPortada;
  if (mejor) {
    l.portada = mejor.portada;
    l.portadaAuto = true;
  } else if (Buscador.ultimaSinRed) {
    l.buscarPortada = true;
  }
  guardarLibro(l, true);
  pintarTodo();
}

let portadasOfrecidas = [];
async function ventanaPortadas(id) {
  const l = libroPorId(id);
  if (!l) return;
  abrirVentana({
    titulo: 'Elegir portada',
    cuerpo: `<form class="fila-campo" data-form="portadas"><input class="campo" id="consulta-portada" value="${esc([l.titulo, l.autores].filter(Boolean).join(' '))}" autocomplete="off"><button class="boton" type="submit">Buscar</button></form>
      <div id="lista-portadas"></div>
      <label class="boton" style="align-self:flex-start">${icono('foto')} Usar una foto mía<input type="file" accept="image/*" data-archivo="portada" hidden></label>`,
  });
  pintarPortadas(l.titulo, l.autores);
}
async function pintarPortadas(titulo, autores) {
  const c = $('#lista-portadas');
  if (!c) return;
  if (sinConexion()) { c.innerHTML = '<p class="ayuda">Sin conexión. Prueba cuando vuelva la cobertura.</p>'; return; }
  c.innerHTML = '<p class="ayuda"><span class="cargando"></span> Buscando portadas…</p>';
  portadasOfrecidas = (await buscarPortadas(titulo, autores)).slice(0, 18);
  if (!$('#lista-portadas')) return;
  c.innerHTML = portadasOfrecidas.length
    ? `<p class="ayuda">Toca la que corresponda a tu edición.</p><div class="rejilla-portadas">${portadasOfrecidas.map((d, i) => `<button type="button" data-accion="elegir-portada" data-i="${i}" title="${esc(d.titulo + (d.autores ? ' · ' + d.autores : ''))}"><img src="${esc(d.portada)}" alt="" loading="lazy" onerror="this.parentNode.remove()"><small>${esc(d.titulo)}</small></button>`).join('')}</div>`
    : '<p class="ayuda">No he encontrado portadas. Prueba con otras palabras o con el apellido del autor.</p>';
}

let completando = false;
async function completarPendientes(manual = false, soloId = null) {
  if (completando) return;
  if (!sinConexion()) for (const l of E.libros.filter(x => x.buscarPortada && !x.pendiente)) await portadaAutomatica(l);
  const lista = E.libros.filter(l => l.pendiente && (soloId ? l.id === soloId : (manual || !l.pendiente.fallido)));
  if (!lista.length) return;
  if (sinConexion()) { if (manual) avisar('Sigues sin conexión'); return; }
  completando = true;
  pintarColumna();
  let hechos = 0;
  let sinRed = false;
  for (const l of lista) {
    const p = l.pendiente;
    let r;
    if (p.tipo === 'isbn') {
      const x = await Buscador.buscarIsbn(p.valor);
      r = x.d ? { d: x.d } : (x.sinRed ? { sinRed: true } : null);
    } else {
      r = await Buscador.resolver(p.valor);
    }
    if (r?.sinRed) { sinRed = true; break; }
    if (r?.d) {
      fusionarDatos(l, r.d);
      delete l.pendiente;
      hechos++;
    } else {
      l.pendiente = { ...p, fallido: true };
    }
    await BD.poner('libros', l);
  }
  completando = false;
  pintarTodo();
  if (hechos) avisar(hechos === 1 ? 'Completado 1 libro guardado sin conexión' : `Completados ${hechos} libros guardados sin conexión`);
  else if (manual) avisar(sinRed ? 'La conexión no responde. Lo intento otra vez más tarde.' : 'No he encontrado datos para esos libros.');
}

function bandaPendientes() {
  const n = E.libros.filter(l => l.pendiente && !l.pendiente.fallido).length;
  if (!n) return '';
  return `<div class="consejo">${icono('nube')}<p><b>${n === 1 ? '1 libro espera' : n + ' libros esperan'}</b> a tener conexión para completar sus datos y su portada. Se hará solo.</p>
    ${completando ? '<span class="cargando"></span>' : `<button type="button" class="boton" data-accion="completar-ahora">Completar ahora</button>`}</div>`;
}

function avisoPendienteFicha(l) {
  const p = l.pendiente;
  const que = p.tipo === 'isbn' ? 'el ISBN ' + p.valor : p.tipo === 'enlace' ? 'el enlace' : '«' + p.valor + '»';
  if (p.fallido) {
    return `<div class="consejo">${icono('nube')}<p>No he encontrado datos para ${esc(que)}. Puedes completar la ficha a mano.</p>
      <span class="confirmar"><button type="button" class="boton" data-accion="reintentar-pendiente" data-id="${l.id}">Reintentar</button>
      <button type="button" class="boton plano" data-accion="quitar-pendiente" data-id="${l.id}">Quitar aviso</button></span></div>`;
  }
  return `<div class="consejo">${icono('nube')}<p>Guardado sin conexión. Cuando vuelva la cobertura buscaré los datos de ${esc(que)} y su portada; lo que escribas tú no se toca.</p>
    <button type="button" class="boton" data-accion="reintentar-pendiente" data-id="${l.id}">Completar ahora</button></div>`;
}

function pintarEstadoRed() {
  const b = $('#sin-red');
  if (b) b.hidden = !sinConexion();
}

// =====================================================================
//   PANTALLAS
// =====================================================================

/** Tela de encuadernación para los libros sin portada: siempre la misma para el mismo título. */
const TELAS = [['#6f2a2a', '#f1e4cf'], ['#29473c', '#ecdfbf'], ['#22324f', '#e6cf8f'], ['#b88a2e', '#2a2117'], ['#4c4a5e', '#ece6d8'], ['#5e3350', '#f0dccd'], ['#2f5961', '#f2e8d2'], ['#c9b48d', '#3a2c1d'], ['#7c4a2b', '#f3e2c4']];
function telaDe(texto) {
  let h = 0;
  for (const ch of String(texto || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return TELAS[h % TELAS.length];
}
function inicialTitulo(t) {
  const sin = String(t || '').trim().replace(/^(el|la|los|las|un|una|der|die|das|ein|eine|the|a|an|le|les|il|lo)\s+/i, '');
  return (sin.match(/[\p{L}\p{N}]/u) || ['·'])[0].toUpperCase();
}
function portadaHTML(l, clase = '') {
  const img = l?.portada ? `<img src="${esc(l.portada)}" alt="" loading="lazy" onerror="this.remove()">` : '';
  const titulo = l?.titulo || '';
  const [fondo, letra] = telaDe(titulo + '|' + (l?.autores || ''));
  const larga = Math.max(0, ...titulo.split(/\s+/).map(p => p.length));
  const f = larga > 9 ? Math.max(0.6, 9.5 / larga).toFixed(2) : 1;
  const tela = `<span class="tela" style="--tela:${fondo};--tela-letra:${letra};--tela-f:${f}" aria-hidden="true"><span class="tela-inicial">${esc(inicialTitulo(titulo))}</span><span class="tela-titulo">${esc(titulo)}</span>${l?.autores ? `<span class="tela-autor">${esc(String(l.autores).split(/[,;]/)[0])}</span>` : ''}</span>`;
  return `<span class="portada ${clase}${img ? ' con-imagen' : ''}">${titulo ? tela : icono('libro')}${img}</span>`;
}
function leidosEsteAno() {
  const ano = new Date().getFullYear();
  return E.libros.filter(l => l.estado === 'Leído' && new Date(l.fechaFin || l.fechaAlta).getFullYear() === ano).length;
}
function pasaFiltros(l) { return pasaFiltrosCon(l, E.filtro); }
function pasaFiltrosCon(l, f) {
  if (f.estado && l.estado !== f.estado) return false;
  if (f.prestados && l.procedencia === 'Mío') return false;
  if (f.etiqueta && !(l.etiquetas || []).some(e => e.toLowerCase() === f.etiqueta.toLowerCase())) return false;
  if (!f.texto) return true;
  const t = f.texto.toLowerCase();
  return [l.titulo, l.autores, l.isbn, ...(l.etiquetas || [])].some(x => String(x || '').toLowerCase().includes(t));
}

// ----- Columna de libros -----
function pintarColumna() {
  pintarBiblioteca();
  if (E.vista === 'citas') return pintarCitas();
  if (E.vista === 'palabras' && window.Palabras) return Palabras.pintarColumna();
  const c = $('#columna');
  const cuenta = id => E.libros.filter(l => l.estado === id).length;
  const etiquetas = todasLasEtiquetas();
  const hayFiltro = E.filtro.estado || E.filtro.prestados || E.filtro.etiqueta;
  const resumen = [['Cajón de sastre', cuenta('Cajón de sastre')], ['Quiero leerlo', cuenta('Quiero leerlo')], ['Leyendo', cuenta('Leyendo')], ['Leído', leidosEsteAno(), 'Leídos este año']]
    .map(([id, n, texto]) => `<button type="button" data-accion="filtro-estado" data-estado="${esc(id)}" aria-pressed="${E.filtro.estado === id}">
      <b>${n}</b><small>${esc(texto || estadoDe(id).corto)}</small></button>`).join('');

  if (!E.libros.length) {
    c.innerHTML = `${consejoInstalar()}<div class="lista"><div class="vacio">
      <svg class="icono grande-icono" aria-hidden="true"><use href="#i-libro"/></svg>
      <h2>Empieza tu biblioteca</h2>
      <p>Escanea el código de barras de un libro, búscalo por el título o pega un enlace de una librería.</p>
      <button type="button" class="boton principal grande" data-accion="anadir">${icono('mas')} Añadir el primer libro</button>
      <button type="button" class="boton plano" data-accion="copia">Recuperar una copia de seguridad</button>
    </div></div>`;
    return;
  }

  const texto = E.filtro.texto;
  const enFoco = document.activeElement?.id === 'buscar-libros';
  c.innerHTML = `${consejoInstalar()}${window.Extras ? Extras.bandaSesion() + Extras.citaDelDia() : ''}${bandaPendientes()}
    <div class="caja-busqueda">${icono('buscar')}<input id="buscar-libros" class="campo" type="search" placeholder="Título, autor o etiqueta" value="${esc(texto)}" autocomplete="off"></div>
    ${window.Mas ? Mas.chipsColecciones() : ''}
    <div class="resumen">${resumen}</div>
    <div class="filtros">
      <select class="chip ${E.filtro.estado && !['Cajón de sastre', 'Quiero leerlo', 'Leyendo', 'Leído'].includes(E.filtro.estado) ? 'activo' : ''}" id="filtro-estado" aria-label="Filtrar por estado">
        <option value="">Todos los estados</option>
        ${ESTADOS.map(e => `<option value="${esc(e.id)}" ${E.filtro.estado === e.id ? 'selected' : ''}>${e.emoji ? e.emoji + ' ' : ''}${esc(e.id)}</option>`).join('')}
      </select>
      ${etiquetas.length ? `<select class="chip ${E.filtro.etiqueta ? 'activo' : ''}" id="filtro-etiqueta" aria-label="Filtrar por etiqueta">
        <option value="">Todas las etiquetas</option>
        ${etiquetas.map(e => `<option value="${esc(e.nombre)}" ${E.filtro.etiqueta.toLowerCase() === e.nombre.toLowerCase() ? 'selected' : ''}>#${esc(e.nombre)} (${e.n})</option>`).join('')}
      </select>` : ''}
      <button type="button" class="chip ${E.filtro.prestados ? 'activo' : ''}" data-accion="filtro-prestados" aria-pressed="${E.filtro.prestados}">${icono('biblioteca')} Biblioteca y prestados</button>
      ${hayFiltro ? `<button type="button" class="boton plano" data-accion="quitar-filtros">Quitar filtros</button>` : ''}
    </div>
    <div class="linea-contador"><p class="contador" id="contador"></p>${window.Mas ? Mas.botonGuardarColeccion() : ''}<span class="espacio"></span>
      <button type="button" class="boton plano boton-orden" data-accion="ventana-orden">↕ ${esc(ORDENES[ordenLibros()].nombre)}${agruparLibros() !== 'nada' ? ', por ' + esc(AGRUPACIONES[agruparLibros()].nombre) : ''}</button></div>
    <div class="lista" role="list" id="lista-libros"></div>`;
  pintarListaLibros();
  if (enFoco) {
    const i = $('#buscar-libros');
    i.focus();
    i.setSelectionRange(i.value.length, i.value.length);
  }
}

/** Solo la lista (al escribir en el buscador no se toca el campo, así no se cierra el teclado). */
function pintarListaLibros() {
  const lista = $('#lista-libros');
  if (!lista) return;
  const libros = ordenar(E.libros.filter(pasaFiltros));
  $('#contador').textContent = libros.length === E.libros.length ? `${libros.length} ${libros.length === 1 ? 'libro' : 'libros'}` : `${libros.length} de ${E.libros.length} ${E.libros.length === 1 ? 'libro' : 'libros'}`;
  if (!libros.length) { lista.innerHTML = `<div class="vacio"><p>Ningún libro coincide con lo que buscas.</p></div>`; return; }
  const g = AGRUPACIONES[agruparLibros()];
  if (!g.clave) { lista.innerHTML = libros.map(filaLibro).join(''); return; }
  // grupos en el orden en que aparece su primer libro (o en su propio orden, si lo tiene)
  const grupos = new Map();
  for (const l of libros) { const k = g.clave(l); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(l); }
  let claves = [...grupos.keys()];
  if (g.ordenGrupos) claves = g.ordenGrupos(claves);
  lista.innerHTML = claves.map(k => `<h3 class="grupo-lista">${esc(k)} <small>${grupos.get(k).length}</small></h3>${grupos.get(k).map(filaLibro).join('')}`).join('');
}

// ----- Ordenar y agrupar la lista -----
const ARTICULOS_TITULO = /^(el|la|los|las|lo|un|una|unos|unas|the|a|an|der|die|das|ein|eine|le|les|l'|il|lo|gli|i)\s+|^l'/i;
const claveTitulo = l => tituloVisible(l).replace(/^[«"“¿¡(\[]+/, '').replace(ARTICULOS_TITULO, '').trim();
/** Apellido del primer autor: «Apellido, Nombre» o la última palabra. */
function apellido(l) {
  const a = String(l.autores || '').split(/;|,(?=\s*[A-ZÁÉÍÓÚ][^,]*\s[A-ZÁÉÍÓÚ])|\s+y\s+|\s+&\s+/)[0].trim();
  if (!a) return '~';
  if (a.includes(',')) return a.split(',')[0].trim();
  const p = a.split(/\s+/);
  return p[p.length - 1];
}
const fechaDe = (...fs) => fs.map(f => (f ? new Date(f).getTime() : 0)).find(Boolean) || 0;
const comparar = (a, b) => String(a).localeCompare(String(b), 'es', { sensitivity: 'base', numeric: true });
const ORDENES = {
  recientes: { nombre: 'añadidos', desc: true, valor: l => fechaDe(l.fechaAlta) },
  actividad: { nombre: 'últimos leídos', desc: true, valor: l => fechaDe(l.fechaProgreso, l.fechaFin, l.fechaInicio, l.fechaAlta) },
  titulo: { nombre: 'título', texto: true, valor: claveTitulo },
  autor: { nombre: 'autor', texto: true, valor: l => apellido(l) + ' ' + claveTitulo(l) },
  terminado: { nombre: 'fecha en que lo acabé', desc: true, valor: l => fechaDe(l.fechaFin) },
  publicacion: { nombre: 'año de publicación', desc: true, valor: l => parseInt(String(l.fechaPublicacion || '').slice(0, 4), 10) || 0 },
};
const AGRUPACIONES = {
  nada: { nombre: '' },
  estado: { nombre: 'estado', clave: l => l.estado, ordenGrupos: ks => ESTADOS.map(e => e.id).filter(id => ks.includes(id)) },
  autor: { nombre: 'autor', clave: l => (String(l.autores || '').split(/;|\s+y\s+|\s+&\s+/)[0].split(/,(?=\s*[A-ZÁÉÍÓÚ][^,]*\s)/)[0].trim() || 'Sin autor') },
  anio: { nombre: 'año en que lo leí', clave: l => (l.fechaFin ? String(new Date(l.fechaFin).getFullYear()) : l.estado === 'Leyendo' ? 'Leyendo ahora' : 'Sin terminar'),
    ordenGrupos: ks => [...ks.filter(k => k === 'Leyendo ahora'), ...ks.filter(k => /^\d+$/.test(k)).sort((a, b) => b - a), ...ks.filter(k => k === 'Sin terminar')] },
  saga: { nombre: 'saga', clave: l => l.serie || 'Sin saga', ordenGrupos: ks => [...ks.filter(k => k !== 'Sin saga').sort(comparar), ...ks.filter(k => k === 'Sin saga')] },
};
const ordenLibros = () => (ORDENES[ajuste.leer('ordenLibros', 'recientes')] ? ajuste.leer('ordenLibros', 'recientes') : 'recientes');
const agruparLibros = () => (AGRUPACIONES[ajuste.leer('agruparLibros', 'nada')] ? ajuste.leer('agruparLibros', 'nada') : 'nada');
const ordenInvertido = () => ajuste.leer('ordenInvertido') === '1';
function ventanaOrden() {
  const o = ORDENES[ordenLibros()];
  const sentido = o.texto ? (ordenInvertido() ? 'De la Z a la A' : 'De la A a la Z') : (o.desc !== ordenInvertido() ? 'Lo más reciente primero' : 'Lo más antiguo primero');
  const cuerpo = `<div class="opciones-orden"><p class="titulo-grupos" style="margin-left:0">Ordenar por</p>
      ${Object.entries(ORDENES).map(([k, x]) => `<button type="button" class="grupo ${ordenLibros() === k ? 'activo' : ''}" data-accion="elegir-orden" data-valor="${k}"><span>${esc(x.nombre[0].toUpperCase() + x.nombre.slice(1))}</span>${ordenLibros() === k ? '<small>✓</small>' : ''}</button>`).join('')}
      <button type="button" class="boton" data-accion="invertir-orden" style="align-self:flex-start;margin:6px 0 4px">↕ ${sentido}</button>
      <p class="titulo-grupos" style="margin-left:0">Agrupar</p>
      ${Object.entries(AGRUPACIONES).map(([k, x]) => `<button type="button" class="grupo ${agruparLibros() === k ? 'activo' : ''}" data-accion="elegir-agrupar" data-valor="${k}"><span>${k === 'nada' ? 'Sin agrupar' : 'Por ' + esc(x.nombre)}</span>${agruparLibros() === k ? '<small>✓</small>' : ''}</button>`).join('')}</div>`;
  if ($('.opciones-orden')) { $('.opciones-orden').outerHTML = cuerpo; return; }
  abrirVentana({ titulo: 'Ordenar la lista', cuerpo, pie: `<span class="espacio"></span><button type="button" class="boton principal" data-accion="cerrar-ventana">Hecho</button>` });
}
function ordenar(libros) {
  const o = ORDENES[ordenLibros()];
  const sentido = (o.desc ? -1 : 1) * (ordenInvertido() ? -1 : 1);
  return libros.map((l, i) => ({ l, i, v: o.valor(l) }))
    .sort((a, b) => {
      // los que no tienen el dato (sin fecha, sin año) van al final siempre
      const va = o.texto ? a.v : a.v || null, vb = o.texto ? b.v : b.v || null;
      if (va == null && vb != null) return 1;
      if (vb == null && va != null) return -1;
      const r = o.texto ? comparar(va, vb) : (va || 0) - (vb || 0);
      return r * sentido || a.i - b.i;
    }).map(x => x.l);
}

/** En el iPhone, Safari y el icono de la pantalla de inicio guardan los datos por separado. */
function consejoInstalar() {
  const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const instalada = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (!esIOS || instalada || ajuste.leer('consejoVisto')) return '';
  return `<div class="consejo">${icono('descargar')}<p><b>Añádela a tu pantalla de inicio:</b> botón Compartir de Safari → «Añadir a pantalla de inicio». Úsala siempre desde ese icono: así funciona como una app y tus libros quedan guardados ahí.</p>
    <button type="button" class="boton icono-solo plano" data-accion="cerrar-consejo" aria-label="Cerrar">${icono('x')}</button></div>`;
}

function filaLibro(l) {
  const e = estadoDe(l.estado);
  const n = E.citas.filter(c => c.libroId === l.id).length;
  const meta = [`<span>${simboloEstado(e)} ${esc(l.estado)}</span>`];
  if (l.pendiente) meta.unshift(`<span class="pendiente">${icono('nube')} ${l.pendiente.fallido ? 'Sin datos encontrados' : 'Pendiente de completar'}</span>`);
  if (l.procedencia !== 'Mío') meta.push(`<span>${icono(PROCEDENCIAS.find(p => p.id === l.procedencia)?.icono || 'casa')} ${esc(l.procedencia)}</span>`);
  if (l.notas) meta.push(`<span title="Tiene notas">${icono('nota')}</span>`);
  if (n) meta.push(`<span title="Citas">${icono('marcador')} ${n}</span>`);
  let extra = '';
  const pctLista = porcentajeLibro(l);
  if (l.estado === 'Leyendo' && pctLista != null) meta.splice(l.pendiente ? 2 : 1, 0, `<span class="anillo-meta">${anillo(pctLista)}${textoPct(pctLista)}</span>`);
  if ((l.etiquetas || []).length) extra += `<span class="fila-etiquetas">${l.etiquetas.map(t => '#' + esc(t)).join(' ')}</span>`;
  if (l.procedencia !== 'Mío' && l.fechaDevolucion && !['Leído', 'Abandonado'].includes(l.estado)) {
    const tarde = new Date(l.fechaDevolucion) < new Date(new Date().toDateString());
    extra += `<span class="devolver ${tarde ? 'tarde' : ''}">${tarde ? 'Tenías que devolverlo el ' : 'Devolver antes del '}${diaMes(l.fechaDevolucion)}</span>`;
  }
  const vista = vistaPrevia(l);
  return `<button type="button" class="fila" role="listitem" data-accion="abrir" data-id="${l.id}" aria-current="${E.sel === l.id}">
    <span class="fila-texto">
      <span class="fila-titulo">${esc(tituloVisible(l))}</span>
      ${l.autores ? `<span class="fila-autor">${esc(l.autores)}</span>` : ''}
      ${vista ? `<span class="fila-vista">${esc(vista)}</span>` : ''}
      <span class="fila-meta">${meta.join('')}</span>${extra}
    </span>
    ${portadaHTML(l)}</button>`;
}
/** Como en Ulysses, unas líneas de lo que hay dentro: tus notas, tu última cita o la sinopsis. */
function vistaPrevia(l) {
  if (l.notas?.trim()) return l.notas.trim().replace(/\s+/g, ' ').slice(0, 180);
  const c = E.citas.filter(x => x.libroId === l.id && x.texto).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0];
  if (c) return '“' + c.texto.replace(/\s+/g, ' ').slice(0, 170) + '”';
  return (l.descripcion || '').replace(/\s+/g, ' ').slice(0, 180);
}
/** Anillo de progreso pequeño, como los objetivos de Ulysses. */
function anillo(pct, tam = 14) {
  const r = 5.5, cir = 2 * Math.PI * r;
  return `<svg class="anillo" width="${tam}" height="${tam}" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="${r}" fill="none" stroke="var(--linea)" stroke-width="2.2"/><circle cx="7" cy="7" r="${r}" fill="none" stroke="var(--amarillo)" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="${(cir * Math.min(100, pct) / 100).toFixed(2)} ${cir.toFixed(2)}" transform="rotate(-90 7 7)"/></svg>`;
}

/** Barra lateral de la biblioteca (pantallas anchas), como los grupos de Ulysses. */
function pintarBiblioteca() {
  const nav = $('#biblioteca');
  if (!nav) return;
  const n = id => E.libros.filter(l => l.estado === id).length;
  const item = (activo, accion, attrs, icon, nombre, cuenta) => `<button type="button" class="grupo ${activo ? 'activo' : ''}" data-accion="${accion}" ${attrs}>${icon}<span>${esc(nombre)}</span><small>${cuenta || ''}</small></button>`;
  const enLibros = E.vista === 'libros';
  const etiquetas = todasLasEtiquetas();
  nav.innerHTML = `<p class="titulo-grupos">Biblioteca</p>
    ${item(enLibros && !E.filtro.estado && !E.filtro.prestados && !E.filtro.etiqueta, 'grupo-todos', '', icono('libro'), 'Todos los libros', E.libros.length)}
    ${ESTADOS.map(e => item(enLibros && E.filtro.estado === e.id, 'grupo-estado', `data-estado="${esc(e.id)}"`, `<span class="icono-grupo">${simboloEstado(e)}</span>`, e.id, n(e.id))).join('')}
    ${item(enLibros && E.filtro.prestados, 'grupo-prestados', '', icono('biblioteca'), 'Biblioteca y prestados', E.libros.filter(l => l.procedencia !== 'Mío').length)}
    ${window.Mas ? Mas.grupoColecciones(item, enLibros) : ''}
    <p class="titulo-grupos">Apuntes</p>
    ${item(E.vista === 'citas' && E.filtroCitas?.modo !== 'sugerencias', 'grupo-vista', 'data-vista="citas"', icono('cita'), 'Citas', E.citas.length)}
    ${item(E.vista === 'citas' && E.filtroCitas?.modo === 'sugerencias', 'grupo-vista', 'data-vista="sugerencias"', '<span class="icono-grupo">✳︎</span>', 'Me sugiere', E.libros.reduce((s, l) => s + (l.sugerencias?.length || 0), 0))}
    ${item(E.vista === 'palabras', 'grupo-vista', 'data-vista="palabras"', icono('texto'), 'Palabras', E.palabras.length)}
    ${window.Mas ? item(false, 'calendario-lectura', '', '<span class="icono-grupo">▦</span>', 'Calendario de lectura', '') : ''}
    ${etiquetas.length ? `<p class="titulo-grupos">Etiquetas</p>${etiquetas.slice(0, 30).map(t => item(enLibros && E.filtro.etiqueta.toLowerCase() === t.nombre.toLowerCase(), 'grupo-etiqueta', `data-etiqueta="${esc(t.nombre)}"`, '<span class="icono-grupo">#</span>', t.nombre, t.n)).join('')}` : ''}`;
}

// ----- Ficha del libro -----
function pintarFicha() {
  const panel = $('#ficha');
  const l = libroPorId(E.sel);
  document.body.classList.toggle('ficha-abierta', !!l);
  if (!l) {
    panel.classList.add('sin-libro');
    panel.innerHTML = `<div class="vacio">${icono('libro', 'grande-icono')}<h2>Elige un libro</h2><p>Su ficha aparecerá aquí: estado, notas, avance y citas.</p></div>`;
    return;
  }
  panel.classList.remove('sin-libro');
  const sugerencias = todasLasEtiquetas().filter(e => !(l.etiquetas || []).some(x => x.toLowerCase() === e.nombre.toLowerCase())).slice(0, 24);
  const citas = citasDe(l.id);
  const pct = porcentajeLibro(l);
  const enPct = l.avanceEn === 'porcentaje';
  const goodreads = l.isbn ? `https://www.goodreads.com/book/isbn/${encodeURIComponent(l.isbn)}` : `https://www.goodreads.com/search?q=${encodeURIComponent((l.titulo + ' ' + l.autores).trim())}`;
  const mostrarAvance = l.estado === 'Leyendo' || l.paginaActual > 0 || l.porcentajeActual > 0;

  panel.innerHTML = `
  <div class="ficha-barra">
    <button type="button" class="boton plano solo-movil" data-accion="cerrar-ficha">${icono('atras')} Libros</button>
    <span class="espacio"></span>
    <a class="boton plano" href="${esc(goodreads)}" target="_blank" rel="noopener">Reseñas en Goodreads ${icono('externo')}</a>
  </div>
  <div class="ficha">
    ${l.pendiente ? avisoPendienteFicha(l) : ''}
    <div class="ficha-cabeza${l.portada ? ' con-fondo' : ''}" style="--tela:${telaDe(l.titulo + '|' + (l.autores || ''))[0]}">
      <span class="fondo-cabeza" aria-hidden="true"></span>
      ${portadaHTML(l, 'grande')}
      <div style="min-width:0">
        <h1>${esc(tituloVisible(l))}</h1>
        ${l.autores ? `<p class="autor">${esc(l.autores)}</p>` : ''}
        <div class="acciones">
          <button type="button" class="boton plano boton-portada" data-accion="buscar-portada" data-id="${l.id}">${icono('foto')} ${l.portada ? 'Cambiar portada' : 'Buscar portada'}</button>
          ${l.portadaAuto ? '<span class="ayuda">Portada puesta sola: si no es tu edición, cámbiala.</span>' : ''}
        </div>
      </div>
    </div>

    <section class="seccion">
      <h2>Estado</h2>
      <div class="estados">${ESTADOS.map(e => `<button type="button" class="estado" data-accion="estado" data-estado="${esc(e.id)}" aria-pressed="${l.estado === e.id}" title="${esc(e.nota)}">
        <span class="simbolo">${simboloEstado(e)}</span><span><b>${esc(e.id)}</b><small>${esc(e.nota)}</small></span></button>`).join('')}</div>
      ${l.estado === 'Leyendo' || l.estado === 'Leído' || l.fechaInicio ? `<div class="dos">
        <label class="etiqueta-campo">Empezado<input class="campo" type="date" data-campo="fechaInicio" data-tipo="fecha" value="${aFechaInput(l.fechaInicio)}"></label>
        ${l.estado === 'Leído' || l.fechaFin ? `<label class="etiqueta-campo">Terminado<input class="campo" type="date" data-campo="fechaFin" data-tipo="fecha" value="${aFechaInput(l.fechaFin)}"></label>` : ''}
      </div>` : ''}
    </section>

    ${window.Extras ? Extras.relecturasHTML(l) : ''}

    <section class="seccion">
      <h2>Etiquetas</h2>
      ${(l.etiquetas || []).length ? `<div class="etiquetas-libro">${l.etiquetas.map(t => `<button type="button" class="chip" data-accion="quitar-etiqueta" data-etiqueta="${esc(t)}" title="Quitar">#${esc(t)} ${icono('x')}</button>`).join('')}</div>` : ''}
      <form class="fila-campo" data-form="etiqueta"><input class="campo" id="nueva-etiqueta" placeholder="Añadir etiqueta (separa varias con comas)" autocomplete="off" enterkeyhint="done"><button class="boton" type="submit">Añadir</button></form>
      ${sugerencias.length ? `<div class="sugerencias">${sugerencias.map(e => `<button type="button" data-accion="poner-etiqueta" data-etiqueta="${esc(e.nombre)}">#${esc(e.nombre)}</button>`).join('')}</div>` : ''}
      <p class="ayuda">Lo que quieras: un tema, quién te lo recomendó, «para regalar»…</p>
    </section>

    ${mostrarAvance ? `<section class="seccion">
      <h2>Mi avance</h2>
      <div class="segmentos" style="max-width:300px;margin-bottom:12px">
        <button type="button" data-accion="avance-en" data-modo="paginas" aria-pressed="${!enPct}">Página</button>
        <button type="button" data-accion="avance-en" data-modo="porcentaje" aria-pressed="${enPct}">Porcentaje</button>
      </div>
      ${enPct ? `<div class="avance-control">
        <span>Voy por el</span>
        ${campoPagina({ attrs: 'data-campo="porcentajeActual" data-tipo="decimal" max="100"', valor: l.porcentajeActual || 0, etiqueta: 'Porcentaje', decimal: true })}
        <span class="ayuda" style="font-size:15px">%</span>
        ${l.paginas ? `<span class="espacio"></span><span class="ayuda" id="pagina-aprox">≈ pág. ${Math.round((l.porcentajeActual || 0) / 100 * l.paginas)} de ${l.paginas}</span>` : ''}
      </div>
      <input type="range" min="0" max="100" step="1" value="${Math.round(l.porcentajeActual || 0)}" data-campo="porcentajeActual" data-tipo="decimal" aria-label="Porcentaje leído">
      <p class="ayuda">Para ebooks o cuando no sabes las páginas: Kindle, Kobo y Libros lo enseñan abajo en la pantalla.</p>` : `<div class="avance-control">
        <span>Voy por la página</span>
        ${campoPagina({ attrs: `data-campo="paginaActual" data-tipo="numero"${l.paginas ? ` max="${l.paginas}"` : ''}`, valor: l.paginaActual || 0 })}
        ${l.paginas ? `<span class="ayuda" style="font-size:15px">de ${l.paginas}</span><span class="espacio"></span><span class="porcentaje" id="porcentaje">${pct} %</span>` : ''}
      </div>
      ${l.paginas ? `<input type="range" min="0" max="${l.paginas}" step="1" value="${Math.min(l.paginaActual || 0, l.paginas)}" data-campo="paginaActual" data-tipo="numero" aria-label="Página actual">` : `<p class="ayuda">Pon el número de páginas en «Datos del libro» para ver el porcentaje, o elige «Porcentaje» si solo lo sabes así.</p>`}`}
      ${l.fechaProgreso ? `<p class="ayuda" id="actualizado">Actualizado ${hace(l.fechaProgreso)}</p>` : ''}
      ${window.Extras ? Extras.ritmoHTML(l) : ''}
      ${window.Mas ? Mas.botonesAvance(l) : ''}
      ${l.estado === 'Leyendo' && window.Extras ? `<button type="button" class="boton plano" data-accion="avance-siri" style="align-self:flex-start;padding-left:0">«Oye Siri, voy por…»</button>` : ''}
    </section>` : ''}

    <section class="seccion">
      <h2>¿De quién es?</h2>
      <div class="segmentos">${PROCEDENCIAS.map(p => `<button type="button" data-accion="procedencia" data-valor="${p.id}" aria-pressed="${l.procedencia === p.id}">${icono(p.icono)} ${p.id}</button>`).join('')}</div>
      ${l.procedencia !== 'Mío' ? `<div class="dos">
        <label class="etiqueta-campo">${l.procedencia === 'Biblioteca' ? 'Biblioteca' : 'Quién te lo ha prestado'}<input class="campo" data-campo="lugar" value="${esc(l.lugar)}" placeholder="${l.procedencia === 'Biblioteca' ? 'Biblioteca municipal…' : 'Nombre'}"></label>
        <label class="etiqueta-campo">Devolver antes de<input class="campo" type="date" data-campo="fechaDevolucion" data-tipo="fecha" data-repintar="1" value="${aFechaInput(l.fechaDevolucion)}"></label>
      </div>${window.Extras ? Extras.botonCalendario(l) : ''}` : ''}
    </section>

    <section class="seccion">
      <h2>Mis notas<span class="espacio"></span>${window.Mas ? `<button type="button" class="boton plano boton-escritorio" data-accion="escritorio" data-libro="${l.id}" title="Escribir a pantalla completa">⤢ Pantalla completa</button>` : ''}</h2>
      <textarea class="campo" data-campo="notas" rows="4" placeholder="Lo que me ha parecido, quién me lo recomendó, frases sueltas…">${esc(l.notas)}</textarea>
    </section>

    ${seccionNotasPagina(l)}

    ${seccionSugerencias(l)}

    ${window.Extras ? Extras.seccionesExtra(l) : ''}

    <section class="seccion">
      <h2>Citas y subrayados <span class="espacio"></span><span style="text-transform:none;letter-spacing:0;font-weight:400">${citas.length || ''}</span></h2>
      ${citas.length ? `<div class="miniaturas">${citas.map(miniaturaCita).join('')}</div>` : ''}
      <div class="fila-campo" style="flex-wrap:wrap">
        <button type="button" class="boton principal" data-accion="nueva-cita">${icono('cita')} Añadir cita</button>
        <label class="boton${window.Extras?.iaActiva() ? ' principal' : ''}">${icono('camara')} ${window.Extras?.iaActiva() ? 'Foto de la página' : 'Con foto de la página'}<input type="file" accept="image/*" data-archivo="cita" multiple hidden></label>
      </div>
      <p class="ayuda">${window.Extras?.iaActiva() ? 'Haz una foto de la página (o elige varias): la IA saca sola lo que tengas subrayado o resaltado.' : esIPhone()
        ? 'Lo mejor: pulsa «Añadir cita», toca el cuadro de texto y elige «Escanear texto». El iPhone lee la página con la cámara y solo tienes que seleccionar las líneas subrayadas.'
        : 'Escríbela o pégala. También puedes añadir una foto de la página y pasar el ratón por las líneas para sacar el texto.'}
        ${window.Extras && !Extras.iaActiva() ? ' <button type="button" class="boton plano" data-accion="config-ia" style="padding:0;min-height:0">¿Quieres que las fotos se lean solas?</button>' : ''}</p>
    </section>

    ${window.Palabras ? Palabras.seccionFicha(l) : ''}

    ${l.descripcion ? `<section class="seccion"><h2>Sinopsis</h2><textarea class="campo" data-campo="descripcion" rows="6">${esc(l.descripcion)}</textarea></section>` : ''}

    <section class="seccion">
      <h2>Datos del libro</h2>
      <div class="dos">
        <label class="etiqueta-campo">Título<input class="campo" data-campo="titulo" value="${esc(l.titulo)}"></label>
        <label class="etiqueta-campo">Autor<input class="campo" data-campo="autores" value="${esc(l.autores)}"></label>
        <label class="etiqueta-campo">Editorial<input class="campo" data-campo="editorial" value="${esc(l.editorial)}"></label>
        <label class="etiqueta-campo">Publicación<input class="campo" data-campo="fechaPublicacion" value="${esc(l.fechaPublicacion)}"></label>
        <label class="etiqueta-campo">Páginas<input class="campo" type="number" min="0" inputmode="numeric" data-campo="paginas" data-tipo="numero" data-repintar="1" value="${l.paginas || ''}"></label>
        <label class="etiqueta-campo">ISBN<input class="campo" data-campo="isbn" inputmode="numeric" value="${esc(l.isbn)}"></label>
        <label class="etiqueta-campo">Saga o serie<input class="campo" data-campo="serie" data-repintar="1" value="${esc(l.serie || '')}" placeholder="Si es parte de una"></label>
        <label class="etiqueta-campo">Número en la saga<input class="campo" type="number" min="0" inputmode="numeric" data-campo="numeroSerie" data-tipo="numero" data-repintar="1" value="${l.numeroSerie || ''}"></label>
      </div>
      ${l.descripcion ? '' : `<button type="button" class="boton plano" data-accion="anadir-sinopsis" style="align-self:flex-start">${icono('mas')} Añadir sinopsis</button>`}
    </section>

    ${window.Extras ? Extras.sagaHTML(l) + Extras.seccionMas(l) : ''}

    <section class="seccion">
      <div class="confirmar" id="zona-borrar">
        <button type="button" class="boton peligro" data-accion="pedir-borrar">${icono('papelera')} Borrar este libro</button>
      </div>
      <p class="nota-pequena">Añadido el ${fechaCorta(l.fechaAlta)}</p>
    </section>
  </div>`;
  const fondo = panel.querySelector('.fondo-cabeza');
  if (fondo && l.portada) fondo.style.backgroundImage = `url("${String(l.portada).replace(/["\\\n]/g, encodeURIComponent)}")`;
}

function miniaturaCita(c) {
  const cat = categoria(c.categoria);
  const dentro = c.texto
    ? `<span class="cita-corta">${esc(c.texto)}</span>`
    : c.imagen ? `<img src="${c.imagen}" alt="">` : '';
  return `<button type="button" class="miniatura" data-accion="abrir-cita" data-id="${c.id}" style="border-color:${esc(cat?.colorHex || 'var(--linea)')}" title="${esc(cat?.nombre || 'Sin categoría')}">
    ${dentro}${dondeCita(c, { corto: true }) ? `<span class="pag">${esc(dondeCita(c, { corto: true }))}</span>` : ''}</button>`;
}

// ----- Columna de citas -----
function pintarCitas() {
  const c = $('#columna');
  const f = E.filtroCitas;
  const enFoco = document.activeElement?.id === 'buscar-citas';
  const nSug = E.libros.reduce((n, l) => n + (l.sugerencias?.length || 0), 0);
  const modoSug = f.modo === 'sugerencias';
  const cambio = `<div class="segmentos" style="margin-bottom:10px;display:grid;grid-template-columns:1fr 1fr">
      <button type="button" data-accion="modo-citas" data-modo="citas" aria-pressed="${!modoSug}">Citas</button>
      <button type="button" data-accion="modo-citas" data-modo="sugerencias" aria-pressed="${modoSug}">Me sugiere${nSug ? ` (${nSug})` : ''}</button>
    </div>`;
  if (modoSug) {
    f.tipo ||= 'todos';
    c.innerHTML = `${cambio}
      <div class="caja-busqueda">${icono('buscar')}<input id="buscar-citas" class="campo" type="search" placeholder="Buscar lecturas, canciones, películas…" value="${esc(f.texto)}" autocomplete="off"></div>
      <div class="chips-categoria">
        <button type="button" data-accion="filtro-tipo-sug" data-tipo="todos" aria-pressed="${f.tipo === 'todos'}">Todo</button>
        ${TIPOS_SUGERENCIA.map(t => `<button type="button" data-accion="filtro-tipo-sug" data-tipo="${t.k}" aria-pressed="${f.tipo === t.k}">${t.e} ${t.n}</button>`).join('')}
      </div>
      <div class="lista" id="lista-citas"></div>`;
    pintarListaCitas();
    if (enFoco) { const i = $('#buscar-citas'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
    return;
  }
  const tiposFuera = TIPOS_FUENTE.filter(t => E.citas.some(x => !libroPorId(x.libroId) && (x.fuente?.tipo || 'otro') === t.k));
  c.innerHTML = `${cambio}
    <div class="caja-busqueda">${icono('buscar')}<input id="buscar-citas" class="campo" type="search" placeholder="Buscar en tus citas" value="${esc(f.texto)}" autocomplete="off"></div>
    <div class="fila-campo acciones-citas"><button type="button" class="boton" data-accion="cita-fuera">${icono('mas')} Cita de otra fuente</button>
      ${E.citas.some(x => (x.texto || '').trim()) ? `<button type="button" class="boton plano" data-accion="sorprendeme">🎲 Sorpréndeme</button>` : ''}</div>
    ${tiposFuera.length ? `<div class="chips-categoria chips-fuente">
      <button type="button" data-accion="filtro-fuente" data-fuente="" aria-pressed="${!f.fuente}">Todas</button>
      <button type="button" data-accion="filtro-fuente" data-fuente="libros" aria-pressed="${f.fuente === 'libros'}">📚 Libros</button>
      ${tiposFuera.map(t => `<button type="button" data-accion="filtro-fuente" data-fuente="${t.k}" aria-pressed="${f.fuente === t.k}">${t.e} ${esc(t.n)}</button>`).join('')}
      ${f.fuente && f.fuente !== 'libros' ? `<button type="button" class="boton plano" data-accion="fuera-ulysses">Llevar a Ulysses</button>` : ''}
    </div>` : ''}
    <div class="chips-categoria">
      <button type="button" data-accion="filtro-cat" data-cat="-1" aria-pressed="${f.cat === -1}">Todas</button>
      ${categoriasVisibles().map(k => `<button type="button" data-accion="filtro-cat" data-cat="${k.orden}" aria-pressed="${f.cat === k.orden}" style="--c:${esc(k.colorHex)}"><span class="punto" style="background:${esc(k.colorHex)}"></span>${esc(k.nombre || 'Sin nombre')}</button>`).join('')}
      <button type="button" class="boton plano" data-accion="categorias">${icono('paleta')} Editar</button>
    </div>
    <div class="lista" id="lista-citas"></div>`;
  pintarListaCitas();
  if (enFoco) {
    const i = $('#buscar-citas');
    i.focus();
    i.setSelectionRange(i.value.length, i.value.length);
  }
}

function pintarListaCitas() {
  const cont = $('#lista-citas');
  if (!cont) return;
  const f = E.filtroCitas;
  const t = f.texto.toLowerCase();
  if (f.modo === 'sugerencias') {
    const todas = E.libros.flatMap(l => (l.sugerencias || []).map(sg => ({ sg, l })));
    const lista = todas
      .filter(({ sg }) => f.tipo === 'todos' || !f.tipo || sg.tipo === f.tipo)
      .filter(({ sg, l }) => !t || [sg.titulo, sg.autor, sg.nota, l.titulo, l.autores].some(v => String(v || '').toLowerCase().includes(t)))
      .sort((a, b) => String(b.sg.fecha).localeCompare(String(a.sg.fecha)));
    cont.innerHTML = lista.length
      ? `<div class="lista-sugerencias suelta">${lista.map(({ sg, l }) => filaSugerencia(sg, l, true)).join('')}</div>`
      : `<div class="vacio"><span style="font-size:40px">🎨</span><h2>${todas.length ? 'Nada coincide' : 'Aún no has apuntado nada'}</h2><p>${todas.length ? 'Prueba con otro tipo o palabra.' : 'En la ficha de un libro, «Me sugiere» guarda las lecturas, canciones, películas u obras de arte que te trae a la cabeza.'}</p></div>`;
    return;
  }
  const lista = E.citas
    .filter(x => (f.cat === -1 || x.categoria === f.cat))
    .filter(x => {
      if (!f.fuente) return true;
      const deLibro = !!libroPorId(x.libroId);
      return f.fuente === 'libros' ? deLibro : !deLibro && (x.fuente?.tipo || 'otro') === f.fuente;
    })
    .filter(x => {
      if (!t) return true;
      const l = libroPorId(x.libroId);
      return [x.texto, x.comentario, l?.titulo, l?.autores, x.fuente?.titulo, x.fuente?.autor, ...(x.hilo || []).map(h => h.texto)].some(v => String(v || '').toLowerCase().includes(t));
    })
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  cont.innerHTML = lista.length ? lista.map(tarjetaCita).join('') : `<div class="vacio">${icono('cita', 'grande-icono')}<h2>${E.citas.length ? 'Ninguna cita coincide' : 'Aún no hay citas'}</h2><p>${E.citas.length ? 'Prueba con otra categoría o palabra.' : 'Abre un libro y añade una foto de una página que hayas subrayado.'}</p></div>`;
}
function tarjetaCita(c) {
  const l = libroPorId(c.libroId);
  const cat = categoria(c.categoria);
  const pie = [origenCita(c), cat?.nombre, (c.hilo || []).length ? `💬 ${c.hilo.length}` : ''].filter(Boolean).join(' · ');
  return `<button type="button" class="tarjeta-cita" data-accion="abrir-cita" data-id="${c.id}">
    <span class="raya" style="background:${esc(cat?.colorHex || 'var(--linea)')}"></span>
    ${!c.texto && c.imagen ? `<img src="${c.imagen}" alt="">` : ''}
    <span style="min-width:0;flex:1">
      ${c.texto ? `<blockquote>“${esc(c.texto)}”</blockquote>` : `<p class="comentario"><i>Sin texto todavía</i></p>`}
      ${c.comentario ? `<p class="comentario">${esc(c.comentario)}</p>` : ''}
      <span class="pie">${esc(pie)}</span>
    </span></button>`;
}

function pintarTodo() {
  $$('.pestanas button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.vista === E.vista)));
  ['libros', 'citas', 'palabras'].forEach(v => document.body.classList.toggle('vista-' + v, E.vista === v));
  const barra = $('.barra');
  if (barra) document.documentElement.style.setProperty('--alto-barra', barra.offsetHeight + 'px');
  pintarColumna();
  pintarFicha();
}

// =====================================================================
//   VENTANAS
// =====================================================================
let alCerrarVentana = null;
function abrirVentana({ titulo, cuerpo, pie = '', ancha = false, alCerrar = null, izquierda = '' }) {
  const yaHabia = !!$('[data-velo]');
  cerrarVentana(true);
  alCerrarVentana = alCerrar;
  $('#ventanas').innerHTML = `<div class="velo ${yaHabia ? 'quieto' : ''}" data-velo>
    <div class="ventana ${ancha ? 'ancha' : ''}" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
      <div class="ventana-cabeza">${izquierda || '<span style="width:38px"></span>'}<h2>${esc(titulo)}</h2>
        <button type="button" class="boton icono-solo plano" data-accion="cerrar-ventana" aria-label="Cerrar">${icono('x')}</button></div>
      <div class="ventana-cuerpo" id="ventana-cuerpo">${cuerpo}</div>
      ${pie ? `<div class="ventana-pie" id="ventana-pie">${pie}</div>` : ''}
    </div></div>`;
}
function cerrarVentana(silencio = false) {
  const f = alCerrarVentana;
  alCerrarVentana = null;
  if (f) f();
  $('#ventanas').innerHTML = '';
  if (!silencio) pintarTodo();
}

// ----- Añadir libro -----
let pestanaAnadir = 'escanear';
let buscandoCodigo = false;
let escaner = null;

function ventanaAnadir(pestana) {
  if (pestana) pestanaAnadir = pestana;
  abrirVentana({
    titulo: 'Añadir libro',
    alCerrar: pararEscaner,
    cuerpo: `
      <div class="segmentos" style="grid-template-columns:repeat(4,1fr)">
        ${[['escanear', 'Escanear'], ['buscar', 'Buscar'], ['pegar', 'Pegar'], ['mano', 'A mano']].map(([k, t]) => `<button type="button" data-accion="pestana-anadir" data-pestana="${k}" aria-pressed="${pestanaAnadir === k}">${t}</button>`).join('')}
      </div>
      <div id="contenido-anadir"></div>`,
  });
  pintarPestanaAnadir();
}

async function pintarPestanaAnadir() {
  await pararEscaner();
  $$('[data-accion="pestana-anadir"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pestana === pestanaAnadir)));
  const c = $('#contenido-anadir');
  if (!c) return;
  if (pestanaAnadir === 'escanear') {
    c.innerHTML = `
      <div id="lector"></div>
      <p class="estado-escaner" id="estado-escaner"><span class="cargando"></span> Abriendo la cámara…</p>
      <div id="resultado-codigo"></div>
      <form class="fila-campo" data-form="isbn"><input class="campo" id="isbn-manual" inputmode="numeric" placeholder="O escribe el ISBN (13 cifras bajo el código)" autocomplete="off"><button class="boton principal" type="submit">Buscar</button></form>
      <label class="boton" style="align-self:flex-start">${icono('camara')} Hacer una foto al código<input type="file" accept="image/*" capture="environment" data-archivo="codigo" hidden></label>`;
    iniciarEscaner();
  } else if (pestanaAnadir === 'buscar') {
    c.innerHTML = `
      <form class="fila-campo" data-form="titulo"><input class="campo" id="consulta" type="search" placeholder="Título, autor o los dos" autocomplete="off" enterkeyhint="search"><button class="boton principal" type="submit">Buscar</button></form>
      <div id="resultados"><p class="ayuda">Para los libros que te recomiendan y no tienes delante. Se guardan en el Cajón de sastre.</p></div>`;
    setTimeout(() => $('#consulta')?.focus(), 50);
  } else if (pestanaAnadir === 'pegar') {
    c.innerHTML = `
      <textarea class="campo" id="pegado" rows="6" placeholder="Pega aquí enlaces de Amazon, Casa del Libro, Goodreads, Fnac… o de un tuit.&#10;También vale un ISBN o un título por línea, o el texto copiado de un tuit."></textarea>
      <div class="fila-campo" style="flex-wrap:wrap;align-items:center">
        <button type="button" class="boton" data-accion="pegar-portapapeles">${icono('pegar')} Pegar</button>
        <span class="espacio"></span>
        <label class="etiqueta-campo" style="flex-direction:row;align-items:center;gap:8px">Guardar en
          <select class="campo" id="destino" style="width:auto;min-height:38px">
            ${['Cajón de sastre', 'Quiero leerlo'].map(e => `<option ${e === 'Cajón de sastre' ? 'selected' : ''}>${esc(e)}</option>`).join('')}
          </select></label>
      </div>
      <button type="button" class="boton principal grande" data-accion="procesar-pegado">Añadir libros</button>
      <div id="progreso-pegado" class="progreso-lista"></div>
      <details class="ayuda-x">
        <summary><b>Libros que ves en X (Twitter)</b></summary>
        <ol class="pasos-atajo">
          <li>En el tuit, pulsa ${esIPhone() ? 'el botón de compartir' : 'compartir'} y elige <b>Copiar enlace</b>.</li>
          <li>Vuelve aquí, pulsa <b>Pegar</b> y <b>Añadir libros</b>. Leo el tuit, busco los títulos que menciona y te enseño una lista para que marques los que quieres.</li>
          <li>Se guardan con la etiqueta <b>tuiter</b> y el enlace al tuit en las notas.</li>
        </ol>
        <p class="ayuda">¿El libro solo sale en la foto? Haz una captura de pantalla y súbela: leo el texto que tenga.${esIPhone() ? ' Suele ir mejor abrir la captura en Fotos, mantener pulsado el texto, «Copiar», y pegarlo aquí.' : ''}</p>
        <label class="boton" style="align-self:flex-start">${icono('foto')} Subir una captura<input type="file" accept="image/*" data-archivo="captura" hidden></label>
        ${esIPhone() ? '' : `<p class="ayuda">En el ordenador: arrastra este botón a la barra de marcadores. Cuando estés viendo un tuit, púlsalo y se abre aquí con el tuit listo.</p>
        <a class="marcador" href="${esc(marcadorOrdenador())}" onclick="event.preventDefault();avisar('Arrástralo a la barra de marcadores')">+ Mis Libros</a>`}
      </details>`;
  } else {
    c.innerHTML = `
      <p class="ayuda">Crea la ficha vacía y rellénala tú.</p>
      <form class="fila-campo" data-form="mano"><input class="campo" id="titulo-mano" placeholder="Título del libro" autocomplete="off" required><button class="boton principal" type="submit">Crear</button></form>`;
    setTimeout(() => $('#titulo-mano')?.focus(), 50);
  }
}

function estadoEscaner(html) { const e = $('#estado-escaner'); if (e) e.innerHTML = html; }
// ----- Lector de códigos de barras -----
// Lee la franja central de la cámara a buena resolución con ZXing (más fiable con los
// códigos de los libros). Si ZXing no carga, se usa el lector anterior (html5-qrcode).
let pistasZX = null;
let lectorZX = null;
function lectorCodigos() {
  const ZX = window.ZXing;
  if (!ZX?.MultiFormatReader) return null;
  if (!lectorZX) {
    pistasZX = new Map();
    const formatos = [ZX.BarcodeFormat.EAN_13, ZX.BarcodeFormat.EAN_8, ZX.BarcodeFormat.UPC_A, ZX.BarcodeFormat.UPC_E].filter(f => f !== undefined);
    pistasZX.set(ZX.DecodeHintType.POSSIBLE_FORMATS, formatos);
    pistasZX.set(ZX.DecodeHintType.TRY_HARDER, true);
    lectorZX = new ZX.MultiFormatReader();
    lectorZX.setHints(pistasZX);
  }
  return lectorZX;
}

/** Busca un código de barras en una zona de un lienzo. Devuelve el texto o null. */
function leerCodigoDeLienzo(ctx, x, y, w, h) {
  const lector = lectorCodigos();
  if (!lector || w < 20 || h < 20) return null;
  const ZX = window.ZXing;
  const d = ctx.getImageData(x, y, w, h).data;
  const gris = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < gris.length; i++, j += 4) gris[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  const fuente = new ZX.RGBLuminanceSource(gris, w, h);
  for (const Binarizador of [ZX.HybridBinarizer, ZX.GlobalHistogramBinarizer]) {
    try {
      return lector.decodeWithState(new ZX.BinaryBitmap(new Binarizador(fuente))).getText();
    } catch { /* no hay código en esta pasada */ }
  }
  return null;
}

async function leerCodigoDeFoto(archivo) {
  if (lectorCodigos()) {
    const url = URL.createObjectURL(archivo);
    try {
      const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
      const c = document.createElement('canvas');
      const ctx = c.getContext('2d', { willReadFrequently: true });
      for (const maximo of [1600, 2400, 1000]) {
        const e = Math.min(1, maximo / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.round(img.naturalWidth * e);
        const h = Math.round(img.naturalHeight * e);
        for (const girada of [false, true]) {
          if (girada) {
            c.width = h; c.height = w;
            ctx.save(); ctx.translate(h, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(img, 0, 0, w, h); ctx.restore();
          } else {
            c.width = w; c.height = h;
            ctx.drawImage(img, 0, 0, w, h);
          }
          let r = leerCodigoDeLienzo(ctx, 0, 0, c.width, c.height);
          if (r) return r;
          const alto = Math.round(c.height / 3);
          for (let y = 0; y + alto <= c.height; y += Math.round(alto / 2)) {
            r = leerCodigoDeLienzo(ctx, 0, y, c.width, alto);
            if (r) return r;
          }
        }
      }
      return null;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (window.Html5Qrcode) {
    const h = new Html5Qrcode('lector-oculto', { verbose: false });
    try { return await h.scanFile(archivo, false); } catch { return null; }
  }
  throw new Error('sin-libreria');
}

function mensajeErrorCamara(err) {
  const nombre = String(err?.name || err);
  if (/NotAllowed|Permission|Security/i.test(nombre)) {
    return 'No hay permiso para usar la cámara. En el iPhone: Ajustes → Safari → Cámara → «Preguntar» o «Permitir», y vuelve a abrir la app. También puedes escribir el ISBN o hacer una foto al código.';
  }
  if (/NotReadable|TrackStart/i.test(nombre)) return 'Otra app está usando la cámara. Ciérrala y vuelve a intentarlo.';
  return 'No encuentro ninguna cámara. Escribe el ISBN o haz una foto al código.';
}

async function iniciarEscaner() {
  const zona = $('#lector');
  if (!zona) return;
  if (!navigator.mediaDevices?.getUserMedia) {
    zona.hidden = true;
    estadoEscaner('Este navegador no deja usar la cámara en directo. Escribe el ISBN o haz una foto al código.');
    return;
  }
  if (!lectorCodigos()) return iniciarEscanerAlternativo();

  zona.innerHTML = `<video playsinline muted autoplay></video><div class="guia" aria-hidden="true"><span></span></div>`;
  const video = $('video', zona);
  const sesion = { activa: true, stream: null, t: null };
  escaner = sesion;
  try {
    sesion.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
  } catch (err) {
    if (escaner !== sesion) return;
    escaner = null;
    zona.hidden = true;
    estadoEscaner(mensajeErrorCamara(err));
    return;
  }
  if (escaner !== sesion || !document.body.contains(zona)) {
    sesion.stream.getTracks().forEach(t => t.stop());
    return;
  }
  video.srcObject = sesion.stream;
  try { await video.play(); } catch { /* en iOS arranca solo al estar silenciado */ }

  // Enfoque continuo y algo de zoom: así se lee sin acercar tanto el libro
  // (los iPhone Pro no enfocan bien muy de cerca).
  const pista = sesion.stream.getVideoTracks()[0];
  try {
    const cap = pista.getCapabilities?.() || {};
    const extra = {};
    if (Array.isArray(cap.focusMode) && cap.focusMode.includes('continuous')) extra.focusMode = 'continuous';
    if (cap.zoom && cap.zoom.max >= 1.5) extra.zoom = Math.min(2, cap.zoom.max);
    if (Object.keys(extra).length) await pista.applyConstraints({ advanced: [extra] });
  } catch { /* no todas las cámaras lo permiten */ }

  estadoEscaner('Pon el código de barras dentro del recuadro. Si se ve borroso, aleja un poco el libro.');
  const lienzo = document.createElement('canvas');
  const ctx = lienzo.getContext('2d', { willReadFrequently: true });
  const vuelta = () => {
    if (escaner !== sesion || !sesion.activa) return;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw && vh) {
      const sw = Math.round(vw * 0.9);
      const sh = Math.round(vh * (vh > vw ? 0.3 : 0.45));
      const sx = Math.round((vw - sw) / 2);
      const sy = Math.round((vh - sh) / 2);
      const e = Math.min(1, 1280 / sw);
      lienzo.width = Math.round(sw * e);
      lienzo.height = Math.round(sh * e);
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, lienzo.width, lienzo.height);
      let codigo = null;
      try { codigo = leerCodigoDeLienzo(ctx, 0, 0, lienzo.width, lienzo.height); } catch { /* sigue intentándolo */ }
      if (codigo) {
        sesion.activa = false;
        navigator.vibrate?.(60);
        alLeerCodigo(codigo);
        return;
      }
    }
    sesion.t = setTimeout(vuelta, 90);
  };
  vuelta();
}

async function iniciarEscanerAlternativo() {
  const zona = $('#lector');
  if (!window.Html5Qrcode) {
    zona.hidden = true;
    estadoEscaner('No se ha podido cargar el lector de códigos (la primera vez necesita conexión). Escribe el ISBN aquí debajo.');
    return;
  }
  const h = new Html5Qrcode('lector', { verbose: false, experimentalFeatures: { useBarCodeDetectorIfSupported: true } });
  const sesion = { parar: async () => { try { await h.stop(); } catch { /* nada */ } try { h.clear(); } catch { /* nada */ } } };
  escaner = sesion;
  try {
    await h.start({ facingMode: 'environment' }, { fps: 10, videoConstraints: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } }, codigo => alLeerCodigo(codigo), () => {});
    if (escaner !== sesion) { await sesion.parar(); return; }
    estadoEscaner('Apunta al código de barras de la contraportada.');
  } catch (err) {
    if (escaner !== sesion) return;
    escaner = null;
    zona.hidden = true;
    estadoEscaner(mensajeErrorCamara(err));
  }
}

async function pararEscaner() {
  const s = escaner;
  escaner = null;
  if (!s) return;
  if (s.parar) { await s.parar(); return; }
  s.activa = false;
  clearTimeout(s.t);
  s.stream?.getTracks().forEach(t => t.stop());
}

async function alLeerCodigo(codigo) {
  if (buscandoCodigo) return;
  const isbn = Buscador.limpiar(codigo);
  if (!(isbn.length === 13 && /^97[89]/.test(isbn)) && isbn.length !== 10) {
    estadoEscaner(`He leído ${esc(codigo)}, pero no es un ISBN. Busca el código que empieza por 978 o 979.`);
    return;
  }
  buscandoCodigo = true;
  await pararEscaner();
  if ($('#lector')) $('#lector').hidden = true;
  await buscarYAnadirIsbn(isbn);
  buscandoCodigo = false;
}

async function buscarYAnadirIsbn(isbn) {
  const destino = $('#resultado-codigo');
  estadoEscaner(`<span class="cargando"></span> Leído <b>${esc(isbn)}</b>. Buscando el libro…`);
  const ya = libroExiste({ isbn, titulo: '\u0000', autores: '' });
  if (ya) {
    estadoEscaner(`Ya tienes «${esc(ya.titulo)}».`);
    destino.innerHTML = `<div class="fila-campo"><button type="button" class="boton principal" data-accion="ir-a-libro" data-id="${ya.id}">Abrir su ficha</button><button type="button" class="boton" data-accion="seguir-escaneando">Escanear otro</button></div>`;
    return;
  }
  const r = await Buscador.buscarIsbn(isbn);
  if (!r.d && r.sinRed) {
    const l = libroPendiente({ tipo: 'isbn', valor: isbn }, 'Cajón de sastre');
    await anadirLibro(l);
    estadoEscaner(`${icono('nube')} Sin conexión: he guardado el ISBN <b>${esc(isbn)}</b>. Se completará solo cuando vuelvas a tener cobertura.`);
    destino.innerHTML = `<div class="fila-campo" style="flex-wrap:wrap">
      <button type="button" class="boton principal" data-accion="seguir-escaneando">Escanear otro</button>
      <button type="button" class="boton" data-accion="ir-a-libro" data-id="${l.id}">Ver la ficha</button></div>`;
    pintarColumna();
    return;
  }
  if (r.d) {
    const l = nuevoLibro(r.d, 'Cajón de sastre');
    await anadirLibro(l);
    E.sel = l.id;
    E.vista = 'libros';
    cerrarVentana();
    avisar(`Añadido: ${l.titulo}`);
    return;
  }
  estadoEscaner(`El ISBN <b>${esc(isbn)}</b> no está en las bases de datos que consulto.`);
  destino.innerHTML = `<p class="ayuda">Pasa con libros de editoriales pequeñas, ediciones muy nuevas o antiguas. Escribe el título (y si quieres el autor): lo busco así y se guarda con este ISBN.
    ${window.Extras?.iaActiva() ? '' : ' Si no lo sabes, <a class="enlace-externo" href="https://www.google.com/search?q=' + encodeURIComponent(isbn) + '" target="_blank" rel="noopener">búscalo en Google ↗</a>; o activa la IA (Copia y ajustes) para que lo busque ella sola.'}</p>
    <form class="fila-campo" data-form="titulo-isbn"><input class="campo" id="titulo-isbn" placeholder="Título del libro" autocomplete="off" enterkeyhint="search"><button class="boton principal" type="submit">Buscar</button></form>
    <div id="resultados" data-isbn="${esc(isbn)}"></div>
    <div class="fila-campo" style="flex-wrap:wrap">
      <button type="button" class="boton" data-accion="crear-con-isbn" data-isbn="${esc(isbn)}">Crear la ficha a mano</button>
      <button type="button" class="boton" data-accion="seguir-escaneando">Escanear otro</button>
    </div>
    <details class="nota-pequena"><summary>Detalles</summary><p class="informe">${esc(r.informe.join('\n'))}</p></details>`;
  setTimeout(() => $('#titulo-isbn')?.focus(), 50);
}

let ultimosResultados = [];
async function buscarPorTitulo(q) {
  const cont = $('#resultados');
  if (!q.trim()) return;
  cont.innerHTML = `<p class="ayuda"><span class="cargando"></span> Buscando…</p>`;
  ultimosResultados = await Buscador.buscarTexto(q);
  if (!$('#resultados')) return;
  if (!ultimosResultados.length && Buscador.ultimaSinRed) {
    cont.innerHTML = `<div class="consejo">${icono('nube')}<p>Ahora no hay conexión. Puedo guardar «${esc(q.trim())}» en el Cajón de sastre y buscar sus datos cuando vuelva la cobertura.</p></div>
      <button type="button" class="boton principal" data-accion="guardar-titulo-pendiente" data-texto="${esc(q.trim())}">Guardar para completar luego</button>`;
    return;
  }
  const conIsbn = cont.dataset.isbn
    ? `<button type="button" class="boton" data-accion="crear-titulo-isbn" data-titulo="${esc(q.trim())}" style="align-self:flex-start;margin-top:8px">Ninguno: crearlo como «${esc(q.trim())}»</button>` : '';
  if (!ultimosResultados.length) {
    cont.innerHTML = `<p class="ayuda">No he encontrado nada. Prueba con menos palabras o solo con el apellido del autor.</p>${conIsbn}`;
    return;
  }
  cont.innerHTML = (cont.dataset.isbn ? '<p class="ayuda">Toca el tuyo (se guarda con el ISBN que has escaneado):</p>' : '') + `<div class="resultados">${ultimosResultados.map((d, i) => `<button type="button" class="resultado" data-accion="elegir-resultado" data-i="${i}">
    ${portadaHTML(d, 'media')}<span style="min-width:0"><b>${esc(d.titulo)}</b><small>${esc(d.autores)}</small><small>${esc([d.editorial, String(d.fechaPublicacion || '').slice(0, 4)].filter(Boolean).join(' · '))}</small></span></button>`).join('')}</div>${conIsbn}`;
}

async function elegirResultado(i) {
  const d0 = ultimosResultados[i];
  if (!d0) return;
  const isbnEscaneado = $('#resultados')?.dataset.isbn;
  const ya = libroExiste(d0);
  if (ya && $('#resultados')?.dataset.destino) { avisar(`Ya lo tenías: «${ya.titulo}»`); return; }
  if (ya) {
    if (isbnEscaneado && !ya.isbn) { ya.isbn = isbnEscaneado; await guardarLibro(ya, true); }
    avisar('Ya lo tenías'); E.sel = ya.id; cerrarVentana(); return;
  }
  $('#resultados').innerHTML = `<p class="ayuda"><span class="cargando"></span> Preparando la ficha…</p>`;
  const cont = $('#resultados');
  const destino = cont?.dataset.destino || 'Cajón de sastre';
  const notaInicial = cont?.dataset.nota || '';
  const d = await Buscador.completar(d0);
  if (isbnEscaneado) d.isbn = isbnEscaneado; // tu edición es la del código que has escaneado
  const l = nuevoLibro(d, destino);
  if (notaInicial) l.notas = notaInicial;
  await anadirLibro(l);
  if (destino !== 'Cajón de sastre') {
    // venía de «Me sugiere»: se queda donde estabas
    $('#resultados').innerHTML = `<p class="ayuda">Apuntado en «${esc(destino)}» 🐘: ${esc(l.titulo)}</p>`;
    pintarColumna();
    return;
  }
  E.sel = l.id;
  E.vista = 'libros';
  cerrarVentana();
  avisar(`Al cajón de sastre: ${l.titulo}`);
}

// ----- Libros vistos en X (Twitter) -----
const RE_TUIT = /^https?:\/\/(?:www\.|mobile\.)?(?:twitter|x)\.com\/(?:[^/?#]+\/status(?:es)?|i\/web\/status)\/(\d+)/i;
const esTuit = e => RE_TUIT.test(e);
const RE_EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;

/** Lee el texto de un tuit con el servicio público de X para incrustar tuits (no hace falta cuenta). */
async function leerTuit(url) {
  const limpio = url.split(/[?#]/)[0].replace(/\/\/(?:www\.|mobile\.)?x\.com\//i, '//twitter.com/');
  const r = await jsonp('https://publish.twitter.com/oembed?omit_script=1&dnt=true&hide_thread=true&lang=es&url=' + encodeURIComponent(limpio), 10000);
  const html = r.datos?.html;
  if (!html) return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const p = doc.querySelector('blockquote p');
  if (!p) return null;
  p.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
  const enlaces = [];
  p.querySelectorAll('a').forEach(a => {
    const t = a.textContent.trim();
    if (/^https?:\/\/t\.co\//.test(t) || /^pic\.(twitter|x)\.com/.test(t)) a.remove();
    else if (/^https?:\/\//.test(a.href) && !/(twitter|x)\.com\/(hashtag|search)/.test(a.href) && !t.startsWith('@')) enlaces.push(a.href);
  });
  return { texto: p.textContent.trim(), autor: r.datos.author_name || '', enlaces };
}

/** Busca en el texto de un tuit los posibles títulos: ISBN, títulos entre comillas, listas y «Título, de Autor». */
function candidatosDeTexto(texto) {
  const lista = [];
  const meter = (q, como) => {
    q = q.replace(RE_EMOJI, ' ').replace(/#(\w)/g, '$1').replace(/\s+/g, ' ').replace(/^[\s\-–—:,.;|]+|[\s\-–—:,.;|]+$/g, '').trim();
    if (q.length < 2 || q.length > 120 || !/[a-zà-ÿ]{2}/i.test(q) && como !== 'isbn') return;
    if (lista.some(c => c.q.toLowerCase() === q.toLowerCase())) return;
    lista.push({ q, como });
  };
  const limpio = String(texto).replace(/https?:\/\/\S+/g, ' ').replace(/pic\.(twitter|x)\.com\/\S+/g, ' ');
  // 1. ISBN
  const re13 = /(^|\D)(97[89]\d{10})(?!\d)/g;
  let m;
  const sinGuiones = limpio.replace(/-/g, '');
  while ((m = re13.exec(sinGuiones))) if (Buscador.valido13(m[2])) meter(m[2], 'isbn');
  // 2. Entre comillas, con el autor si viene detrás («Título», de Autor / "Title" by Author)
  const AUTOR = '((?:[A-ZÀ-Ý][\\wÀ-ÿ\'’.-]*\\.?\\s?){1,4})';
  const reComillas = new RegExp('[«“"„‘]([^«»“”"„‘’\\n]{2,90})[»”"“’](?:\\s*,?\\s*\\(?(?:de|by|von|di|of|par|del?)\\s+' + AUTOR + ')?', 'g');
  while ((m = reComillas.exec(limpio))) meter(m[1] + (m[2] ? ' ' + m[2] : ''), 'comillas');
  // 3. Renglones de una lista (viñetas, números o un emoji al principio) y renglones «Título, de Autor»
  for (const bruta of limpio.split(/\n/)) {
    const linea = bruta.replace(/@\w+/g, ' ').trim();
    if (!linea || /[«“"„]/.test(linea)) continue; // lo entrecomillado ya está cogido
    const vineta = linea.match(/^(?:[-–—•·*▪►→✅✔☑️]|\d{1,2}\s*[.)º°-]|[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]️?)\s*(.+)$/u);
    const deAutor = linea.match(new RegExp('^([^,.!?:]{2,70}?)\\s*(?:,|\\s[-–—]|\\()\\s*(?:de|by|von|di|of)\\s+' + AUTOR + '\\)?\\s*$'));
    if (deAutor) meter(deAutor[1] + ' ' + deAutor[2], 'lista');
    else if (vineta && vineta[1].split(/\s+/).length <= 14) meter(vineta[1], 'lista');
    else if (/^[^.!?¿¡]{2,70}\s(by|von)\s[A-ZÀ-Ý]/.test(linea)) meter(linea.replace(/\s(by|von)\s/, ' '), 'lista');
  }
  // 4. Si no hay nada claro, se prueba con el principio del texto
  if (!lista.length) {
    const palabras = limpio.replace(/@\w+/g, ' ').replace(RE_EMOJI, ' ').replace(/#/g, '').split(/\s+/).filter(Boolean);
    if (palabras.length) meter(palabras.slice(0, 10).join(' '), 'texto');
  }
  return lista.slice(0, 12);
}

let estadoTuits = null;
/** Ventana para elegir qué libros del tuit se guardan. */
async function ventanaTuits({ enlaces = [], texto = '', otros = [], extras = [], destino = 'Cajón de sastre', captura = false }) {
  estadoTuits = { enlaces, destino, autor: '', grupos: [], texto: texto.trim(), captura, extras, leyendo: !!enlaces.length };
  pintarVentanaTuits();
  let enlacesDentro = [...otros];
  if (enlaces.length) {
    const partes = [];
    const fallos = [];
    for (const u of enlaces) {
      const t = sinConexion() ? null : await leerTuit(u);
      if (t) { partes.push(t.texto); estadoTuits.autor ||= t.autor; enlacesDentro.push(...t.enlaces); } else fallos.push(u);
    }
    if (!estadoTuits) return;
    estadoTuits.texto = [estadoTuits.texto, ...partes].filter(Boolean).join('\n\n');
    estadoTuits.fallos = fallos;
    estadoTuits.leyendo = false;
  }
  estadoTuits.enlacesDentro = [...new Set(enlacesDentro)].filter(u => !esTuit(u));
  await buscarCandidatos();
}

async function buscarCandidatos(soloNuevo) {
  const et = estadoTuits;
  if (!et) return;
  if (!soloNuevo) {
    et.grupos = candidatosDeTexto(et.texto).map(c => ({ ...c, estado: 'buscando', res: [] }));
    for (const u of et.enlacesDentro || []) et.grupos.unshift({ q: u, como: 'enlace', estado: 'buscando', res: [] });
    for (const q of et.extras || []) if (!et.grupos.some(g => g.q.toLowerCase() === q.toLowerCase())) et.grupos.push({ q, como: Buscador.tipoDe(q).tipo === 'isbn' ? 'isbn' : 'manual', estado: 'buscando', res: [] });
  }
  pintarVentanaTuits();
  if (sinConexion()) { et.sinRed = true; et.grupos.forEach(g => { if (g.estado === 'buscando') { g.estado = 'pend'; g.pendMarcado = g.como !== 'texto'; } }); pintarVentanaTuits(); return; }
  await Promise.all(et.grupos.filter(g => g.estado === 'buscando').map(async g => {
    if (g.como === 'enlace' || g.como === 'isbn') {
      const r = await Buscador.resolver(g.q);
      g.res = r?.d ? [r.d] : [];
    } else {
      g.res = (await Buscador.buscarTexto(g.q)).slice(0, 3);
    }
    g.estado = 'hecho';
    g.res.forEach((d, i) => { d._marcado = i === 0 && g.como !== 'texto' && !libroExiste(d); d._ya = !!libroExiste(d); });
    if (estadoTuits === et) pintarGruposTuits();
  }));
  if (estadoTuits === et) pintarVentanaTuits();
}

function pintarVentanaTuits() {
  const et = estadoTuits;
  if (!$('#ventana-tuits')) {
    abrirVentana({
      titulo: 'Libros del tuit',
      alCerrar: () => { estadoTuits = null; },
      cuerpo: `<div id="ventana-tuits" style="display:flex;flex-direction:column;gap:12px"></div>`,
    });
  }
  const c = $('#ventana-tuits');
  if (!c) return;
  const avisoFallo = et.fallos?.length
    ? `<div class="consejo">${icono('x')}<p>${et.fallos.length === 1 ? 'No he podido leer el tuit' : 'No he podido leer ' + et.fallos.length + ' tuits'} (puede ser privado, estar borrado o X no deja verlo). Copia su texto y pégalo en el cuadro de abajo. ${esIPhone() ? 'Truco: haz una captura de pantalla, ábrela en Fotos, mantén pulsado el texto y elige «Copiar».' : ''}</p></div>` : '';
  c.innerHTML = `
    ${et.leyendo ? `<p class="ayuda"><span class="cargando"></span> Leyendo el tuit…</p>` : ''}
    ${avisoFallo}
    <label class="etiqueta-campo">${et.captura ? 'Texto leído de la captura (borra lo que sobre y pulsa «Buscar otra vez»)' : 'Texto del tuit' + (et.autor ? ' de ' + esc(et.autor) : '')}
      <textarea class="campo tuit-texto" id="tuit-texto" rows="${et.captura ? 6 : 4}" placeholder="Pega aquí el texto del tuit">${esc(et.texto)}</textarea></label>
    <div class="fila-campo" style="flex-wrap:wrap"><button type="button" class="boton" data-accion="tuit-rebuscar">${icono('buscar')} Buscar otra vez</button></div>
    <div id="grupos-tuit" style="display:flex;flex-direction:column;gap:10px"></div>
    <form class="fila-campo" data-form="tuit-titulo"><input class="campo" id="tuit-titulo" placeholder="¿Falta alguno? Escribe su título" autocomplete="off"><button class="boton" type="submit">Buscar</button></form>
    <div class="fila-campo" style="flex-wrap:wrap;align-items:center">
      <label class="etiqueta-campo" style="flex-direction:row;align-items:center;gap:8px">Guardar en
        <select class="campo" id="destino-tuit" style="width:auto;min-height:38px">
          ${['Cajón de sastre', 'Quiero leerlo'].map(e => `<option ${e === et.destino ? 'selected' : ''}>${esc(e)}</option>`).join('')}
        </select></label>
      <span class="espacio"></span>
      <button type="button" class="boton principal" data-accion="tuit-guardar" id="tuit-guardar">Guardar los marcados</button>
    </div>`;
  pintarGruposTuits();
}

function pintarGruposTuits() {
  const et = estadoTuits;
  const c = $('#grupos-tuit');
  if (!c || !et) return;
  // El mismo libro puede salir en dos sitios del tuit: solo se enseña la primera vez
  const vistos = new Set();
  for (const g of et.grupos) for (const d of g.res) {
    const k = (d.titulo + '|' + d.autores).toLowerCase();
    d._dup = vistos.has(k);
    if (d._dup) d._marcado = false;
    vistos.add(k);
  }
  if (!et.grupos.length) {
    c.innerHTML = et.leyendo ? '' : `<p class="ayuda">No he visto ningún título. Escríbelo abajo o corrige el texto.</p>`;
  } else {
    c.innerHTML = et.grupos.map((g, gi) => {
      const cab = { enlace: 'Enlace del tuit', isbn: 'ISBN', comillas: 'Entre comillas', lista: 'En el texto', texto: 'No había títulos claros; busco con el principio del texto', manual: 'Escrito por ti' }[g.como];
      let cuerpo;
      if (g.estado === 'buscando') cuerpo = `<p class="ayuda"><span class="cargando"></span> Buscando…</p>`;
      else if (g.estado === 'pend') cuerpo = `<label class="resultado"><input type="checkbox" data-tuit="${gi}" data-i="-1" ${g.pendMarcado ? 'checked' : ''}><span style="min-width:0"><b>${esc(g.q)}</b><small>Sin conexión: se guarda así y se completa cuando vuelva la cobertura</small></span></label>`;
      else if (!g.res.length) cuerpo = `<p class="ayuda">No he encontrado nada.</p>`;
      else if (g.res.every(d => d._dup)) return '';
      else cuerpo = g.res.map((d, i) => d._dup ? '' : `<label class="resultado"><input type="checkbox" data-tuit="${gi}" data-i="${i}" ${d._marcado ? 'checked' : ''} ${d._ya ? 'disabled' : ''}>
        ${portadaHTML(d, 'media')}<span style="min-width:0"><b>${esc(d.titulo)}</b><small>${esc(d.autores)}</small><small>${d._ya ? 'Ya lo tienes' : esc([d.editorial, String(d.fechaPublicacion || '').slice(0, 4)].filter(Boolean).join(' · '))}</small></span></label>`).join('');
      return `<div class="grupo-candidato"><p>${esc(cab)}: <b>${esc(g.q.length > 70 ? g.q.slice(0, 70) + '…' : g.q)}</b></p><div class="resultados">${cuerpo}</div></div>`;
    }).join('');
  }
  const n = et.grupos.reduce((s, g) => s + g.res.filter(d => d._marcado).length + (g.estado === 'pend' && g.pendMarcado ? 1 : 0), 0);
  const b = $('#tuit-guardar');
  if (b) { b.textContent = n === 1 ? 'Guardar 1 libro' : n ? `Guardar ${n} libros` : 'Guardar los marcados'; b.disabled = !n; }
}

async function guardarLibrosTuit() {
  const et = estadoTuits;
  if (!et) return;
  const destino = $('#destino-tuit')?.value || et.destino;
  const b = $('#tuit-guardar');
  if (b) { b.disabled = true; b.innerHTML = '<span class="cargando"></span> Guardando…'; }
  const origen = (et.enlaces[0] || '').split(/[?#]/)[0];
  const nota = 'Visto en X' + (et.autor ? ' (' + et.autor + ')' : '') + (origen ? ': ' + origen : '');
  let n = 0;
  for (const g of et.grupos) {
    if (g.estado === 'pend') {
      if (!g.pendMarcado) continue;
      const l = libroPendiente(Buscador.tipoDe(g.q), destino);
      l.notas = nota;
      l.etiquetas = ['tuiter'];
      await anadirLibro(l);
      n++;
      continue;
    }
    for (const d0 of g.res) {
      if (!d0._marcado || libroExiste(d0)) continue;
      const { _marcado, _ya, ...d1 } = d0;
      const d = await Buscador.completar(d1);
      if (libroExiste(d)) continue;
      const l = nuevoLibro(d, destino);
      l.notas = nota;
      l.etiquetas = ['tuiter'];
      await anadirLibro(l);
      n++;
    }
  }
  estadoTuits = null;
  E.vista = 'libros';
  cerrarVentana();
  pintarColumna();
  avisar(n === 1 ? `1 libro guardado en «${destino}»` : `${n} libros guardados en «${destino}»`);
}

/** Lee el texto de una captura de pantalla (pantallas claras u oscuras). */
async function leerCaptura(archivo) {
  const dataURL = await comprimirImagen(archivo, 2200, 0.9);
  const t = await trabajador('es');
  const img = await cargarImagen(dataURL);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const datos = ctx.getImageData(0, 0, c.width, c.height);
  const d = datos.data;
  let suma = 0;
  for (let i = 0; i < d.length; i += 16) suma += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
  const oscura = suma / (d.length / 16) < 110;
  for (let i = 0; i < d.length; i += 4) {
    let g = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
    if (oscura) g = 255 - g;
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  ctx.putImageData(datos, 0, 0);
  await t.setParameters({ tessedit_pageseg_mode: '3' });
  const { data } = await t.recognize(c);
  // Fuera lo típico de la interfaz de X: horas, contadores, «Responder», «Traducir»…
  return (data.lines || []).map(l => (l.text || '').trim())
    .filter(l => l && !/^[\d\s.,:·KkMm%]+$/.test(l) && !/^(Responder|Reply|Traducir|Translate|Mostrar|Show|Ver |Repost|Retuit|Me gusta|Like|Seguir|Follow|Anuncio|Ad)\b/i.test(l))
    .join('\n');
}

/** Enlace para arrastrar a la barra de marcadores del ordenador: manda la página que estás viendo a Mis Libros. */
function marcadorOrdenador() {
  const app = location.origin + location.pathname;
  return `javascript:void(open('${app}?pegar='+encodeURIComponent(location.href)))`;
}

async function procesarPegado() {
  const texto = $('#pegado')?.value || '';
  const entradas = entradasPegadas(texto);
  if (!entradas.length) { avisar('Pega antes algún enlace, ISBN o título'); return; }
  const destino = $('#destino').value;
  // Tuits: enlaces de X o un texto largo copiado de un tuit
  const tuits = entradas.filter(esTuit);
  const sinEnlaces = texto.replace(/https?:\/\/\S+/g, ' ').trim();
  const lineasLargas = sinEnlaces.split(/\n/).some(l => l.trim().split(/\s+/).length > 8);
  const pareceTuit = !!sinEnlaces && (/(^|\s)@\w{2,}/.test(sinEnlaces) || (lineasLargas && sinEnlaces.split(/\s+/).length > 12));
  if (tuits.length || pareceTuit) {
    const otros = entradas.filter(e => /^https?:/i.test(e) && !esTuit(e));
    const extras = pareceTuit ? [] : entradas.filter(e => !/^https?:/i.test(e));
    ventanaTuits({ enlaces: tuits, texto: pareceTuit ? sinEnlaces : '', otros, extras, destino });
    return;
  }
  const cont = $('#progreso-pegado');
  $('[data-accion="procesar-pegado"]').disabled = true;
  const filas = entradas.map(e => ({ entrada: e, estado: 'cola', titulo: '' }));
  const pintar = () => {
    cont.innerHTML = filas.map(f => {
      const i = { cola: '<span class="nota-pequena">·</span>', buscando: '<span class="cargando"></span>', ok: icono('check', 'ok'), igual: icono('libro', 'igual'), mal: icono('x', 'mal'), pend: icono('nube', 'igual') }[f.estado];
      const nota = { cola: 'En cola', buscando: 'Buscando…', ok: f.dudoso ? 'Añadido (buscado por el nombre; revisa que sea el que querías)' : 'Añadido', igual: 'Ya lo tenías', mal: 'No lo he encontrado', pend: 'Guardado sin conexión: se completará al volver la cobertura' }[f.estado];
      return `<div>${i}<span style="min-width:0">${esc(f.titulo || f.entrada)}<small>${esc(nota)}${f.titulo ? ' · ' + esc(f.entrada) : ''}</small></span></div>`;
    }).join('');
  };
  pintar();
  let anadidos = 0;
  for (const f of filas) {
    f.estado = 'buscando';
    pintar();
    const r = await Buscador.resolver(f.entrada);
    if (r?.sinRed) {
      const t = Buscador.tipoDe(f.entrada);
      if (t.tipo === 'isbn' && libroExiste({ isbn: t.valor, titulo: '\u0000', autores: '' })) { f.estado = 'igual'; pintar(); continue; }
      await anadirLibro(libroPendiente(t, destino));
      anadidos++;
      f.estado = 'pend';
      pintar();
      pintarColumna();
      continue;
    }
    if (!r?.d) { f.estado = 'mal'; pintar(); continue; }
    f.titulo = r.d.titulo;
    f.dudoso = r.dudoso;
    if (libroExiste(r.d)) { f.estado = 'igual'; pintar(); continue; }
    const l = nuevoLibro(r.d, destino);
    if (/^https?:/i.test(f.entrada)) l.notas = 'Enlace: ' + f.entrada;
    await anadirLibro(l);
    anadidos++;
    f.estado = 'ok';
    pintar();
    pintarColumna();
  }
  cont.insertAdjacentHTML('afterend', `<div class="fila-campo" id="tras-pegado"><span class="ayuda" style="flex:1">${anadidos === 1 ? '1 libro añadido' : anadidos + ' libros añadidos'} a «${esc(destino)}».</span>
    <button type="button" class="boton" data-accion="pestana-anadir" data-pestana="pegar">Pegar más</button>
    <button type="button" class="boton principal" data-accion="cerrar-ventana">Hecho</button></div>`);
}

// ----- Cita -----
const esIPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const NOMBRE_ATAJO = 'Cita Mis Libros';
let citaEsperandoAtajo = null;
let citaProtegida = null; // la cita en blanco no se descarta mientras se explican los pasos del atajo

// Al volver del atajo, se invita a pegar el texto que ha copiado.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !citaEsperandoAtajo) return;
  const id = citaEsperandoAtajo;
  citaEsperandoAtajo = null;
  if ($('[data-accion="copiar-cita"]')?.dataset.id !== id) return;
  const aviso = $('#aviso-atajo');
  if (aviso) aviso.innerHTML = `<div class="consejo">${icono('pegar')}<p><b>¿Ya has elegido las líneas?</b> Pulsa «Pegar» para traer el texto.</p><button type="button" class="boton principal" data-accion="pegar-cita">Pegar</button></div>`;
});

/** Explica cómo crear el atajo de Atajos que hace la foto, lee el texto y lo copia. */
function ventanaAtajo(idCita) {
  citaProtegida = idCita || null;
  abrirVentana({
    titulo: 'Escanear con el iPhone',
    cuerpo: `
      <p class="ayuda">Este botón abre un <b>Atajo</b> del iPhone que hace una foto a la página, lee el texto con el lector de Apple (el mismo de la app Fotos), te deja elegir las líneas subrayadas y las copia. Al volver aquí, pulsas «Pegar». Solo hay que crearlo una vez:</p>
      <ol class="pasos-atajo">
        <li>Abre la app <b>Atajos</b> y pulsa <b>+</b> (arriba a la derecha) para crear uno nuevo.</li>
        <li>Pulsa el nombre de arriba y llámalo exactamente <b>${NOMBRE_ATAJO}</b>.</li>
        <li>Añade estas acciones, en este orden (búscalas con el buscador de abajo):
          <ol>
            <li><b>Hacer foto</b> <span class="nota-pequena">(o «Seleccionar fotos» si prefieres elegir una ya hecha)</span></li>
            <li><b>Extraer texto de la imagen</b></li>
            <li><b>Dividir texto</b> → toca «Espacios» y cámbialo a <b>Saltos de línea</b></li>
            <li><b>Seleccionar de la lista</b> → toca la flecha y activa <b>Seleccionar varios</b></li>
            <li><b>Combinar texto</b> → con <b>Espacios</b></li>
            <li><b>Copiar al portapapeles</b></li>
          </ol></li>
        <li>Pulsa <b>OK</b> para guardarlo.</li>
      </ol>
      <p class="ayuda">Al usarlo: haz la foto, marca las líneas de la cita en la lista, pulsa <b>OK</b> y vuelve a Mis Libros con el enlace «◀» de arriba a la izquierda. La primera vez el iPhone puede pedir permiso para la cámara o el portapapeles: acepta.</p>`,
    pie: `<button type="button" class="boton" data-accion="${idCita ? 'volver-cita' : 'cerrar-ventana'}" data-id="${esc(idCita || '')}">Ahora no</button>
      <button type="button" class="boton principal" data-accion="atajo-listo" data-id="${esc(idCita || '')}">Ya lo he creado${idCita ? ': escanear' : ''}</button>`,
  });
}
const citaVacia = c => !String(c.texto || '').trim() && !String(c.comentario || '').trim() && !c.imagen;

function ventanaCita(id, empezarMarcando = false, enfocar = false) {
  const c = E.citas.find(x => x.id === id);
  if (!c) return;
  const l = libroPorId(c.libroId);
  abrirVentana({
    titulo: 'Cita',
    // Una cita que se abrió y se dejó en blanco no se guarda.
    alCerrar: () => {
      if (citaVacia(c) && E.citas.includes(c) && citaProtegida !== c.id) {
        E.citas = E.citas.filter(x => x !== c);
        BD.borrar('citas', c.id);
        return;
      }
      const lc = libroPorId(c.libroId);
      avanzarHasta(lc, c.ubicacion === 'porcentaje' ? { porcentaje: c.porcentaje } : { pagina: Math.max(c.pagina || 0, c.paginaHasta || 0) }).then(si => { if (si) { pintarTodo(); avisar(`Vas por ${lc.avanceEn === 'porcentaje' ? 'el ' + textoPct(lc.porcentajeActual) : 'la página ' + lc.paginaActual}`); } });
    },
    cuerpo: `
      ${!c.texto && !c.imagen && esIPhone() ? `<div class="consejo">${icono('texto')}<p><b>Escanear texto:</b> toca el cuadro de abajo y, en el menú que aparece, elige «Escanear texto» (o el icono de un recuadro con líneas del teclado). Apunta a la página, selecciona las líneas subrayadas y pulsa «Insertar». O usa el botón «Escanear con el iPhone».</p></div>` : ''}
      <div id="aviso-atajo"></div>
      ${l ? '' : seccionFuente(c)}
      <label class="etiqueta-campo">Texto de la cita
        <textarea class="campo" id="cita-texto" rows="5" style="font-family:var(--f-titulo);font-size:16px" placeholder="Escríbela o sácala de la foto">${esc(c.texto)}</textarea></label>
      <button type="button" class="boton plano" data-accion="ver-palabras-cita" data-id="${c.id}" style="align-self:flex-start;padding-left:0">${icono('texto')} Buscar una palabra de la cita</button>
      <div id="palabras-cita" class="palabras-cita" hidden></div>
      <div class="fila-campo" style="flex-wrap:wrap">
        ${c.imagen ? `<button type="button" class="boton" data-accion="marcar-cita" data-id="${c.id}">${icono('texto')} ${c.texto ? 'Volver a marcar en la foto' : 'Sacar el texto de la foto'}</button>` : ''}
        ${c.imagen && window.Mas ? `<label class="boton">${icono('camara')} Sigue en otra página<input type="file" accept="image/*" id="foto-siguiente" hidden></label>` : ''}
        ${esIPhone() ? `<button type="button" class="boton" data-accion="lanzar-atajo" data-id="${c.id}">${icono('camara')} Escanear con el iPhone</button>` : ''}
        <button type="button" class="boton" data-accion="pegar-cita" id="boton-pegar-cita">${icono('pegar')} Pegar</button>
      </div>
      ${esIPhone() ? `<button type="button" class="boton plano" style="align-self:flex-start" data-accion="como-atajo">¿Cómo funciona «Escanear con el iPhone»?</button>` : ''}
      ${c.imagen && /iPhone|iPad/.test(navigator.userAgent) ? `<p class="nota-pequena">Truco: el iPhone lee el texto de las fotos muy bien. Abre la foto en la app Fotos, mantén el dedo sobre el texto, ajusta la selección, pulsa «Copiar» y luego «Pegar» aquí.</p>` : ''}
      <div class="seccion"><h2>Categoría <span class="espacio"></span><button type="button" class="boton plano" data-accion="categorias" style="text-transform:none;letter-spacing:0">${icono('paleta')} Editar</button></h2>
        <div class="chips-categoria" id="chips-cita">${chipsCategoria(c.categoria)}</div></div>
${l ? `      <div class="seccion"><h2>Dónde está</h2>
        <div class="segmentos" id="cita-ubicacion" style="max-width:340px">
          <button type="button" data-ubicacion="pagina" aria-pressed="${c.ubicacion !== 'porcentaje'}">Página</button>
          <button type="button" data-ubicacion="porcentaje" aria-pressed="${c.ubicacion === 'porcentaje'}">% (ebook)</button>
        </div>
        <div class="fila-ubicacion">
          <div class="etiqueta-campo" id="campo-cita-pagina" ${c.ubicacion === 'porcentaje' ? 'hidden' : ''}>Página${campoPagina({ id: 'cita-pagina', valor: c.pagina, attrs: l?.paginas ? `max="${l.paginas}"` : '' })}</div>
          ${c.paginaHasta ? `<div class="etiqueta-campo" ${c.ubicacion === 'porcentaje' ? 'hidden' : ''}>Hasta la${campoPagina({ id: 'cita-pagina-hasta', valor: c.paginaHasta, attrs: l?.paginas ? `max="${l.paginas}"` : '' })}</div>` : ''}
          <div class="etiqueta-campo" id="campo-cita-porcentaje" ${c.ubicacion === 'porcentaje' ? '' : 'hidden'}>Porcentaje${campoPagina({ id: 'cita-porcentaje', valor: c.porcentaje, attrs: 'max="100"', etiqueta: 'Porcentaje', decimal: true })}</div>
          <label class="etiqueta-campo" style="flex:1;min-width:140px"><span>Capítulo <span class="nota-pequena">(opcional)</span></span><input class="campo" id="cita-capitulo" value="${esc(c.capitulo || '')}" placeholder="4, o su título" autocomplete="off"></label>
        </div>
        <p class="nota-pequena">Kindle, Kobo y Libros enseñan el porcentaje leído abajo en la pantalla (toca abajo si no lo ves). Admite decimales: 37,5.</p>
      </div>` : ''}
      <label class="etiqueta-campo">Comentario<textarea class="campo" id="cita-comentario" rows="3" placeholder="Por qué lo marqué, qué me hizo pensar…">${esc(c.comentario)}</textarea></label>
      ${window.Mas ? Mas.seccionHilo(c) : ''}
      ${c.imagen ? `<img class="foto-cita" src="${c.imagen}" alt="Foto de la página">` : ''}
      ${window.Mas ? `<div id="conexiones-cita">${Mas.seccionConexiones(c)}</div>` : ''}`,
    pie: `<div class="confirmar" id="zona-borrar-cita"><button type="button" class="boton peligro" data-accion="pedir-borrar-cita" data-id="${c.id}">${icono('papelera')} Borrar</button></div>
      <span class="espacio"></span>
      <button type="button" class="boton" data-accion="copiar-cita" data-id="${c.id}">${icono('copiar')} Copiar</button>
      <button type="button" class="boton" data-accion="cita-imagen" data-id="${c.id}">${icono('foto')} Imagen</button>
      <button type="button" class="boton principal" data-accion="cerrar-ventana">Hecho</button>`,
  });
  const guardar = () => {
    c.texto = $('#cita-texto').value;
    c.comentario = $('#cita-comentario').value;
    if (l) {
      c.pagina = parseInt($('#cita-pagina').value, 10) || 0;
      if ($('#cita-pagina-hasta')) { const h = parseInt($('#cita-pagina-hasta').value, 10) || 0; if (h > c.pagina) c.paginaHasta = h; else delete c.paginaHasta; }
      const pct = parseFloat(String($('#cita-porcentaje').value).replace(',', '.'));
      c.porcentaje = isFinite(pct) ? Math.min(100, Math.max(0, Math.round(pct * 10) / 10)) : 0;
      const cap = $('#cita-capitulo').value.trim();
      if (cap) c.capitulo = cap; else delete c.capitulo;
    } else {
      c.fuente ||= { tipo: 'otro' };
      for (const k of ['titulo', 'autor', 'donde', 'enlace']) c.fuente[k] = $('#fuente-' + k).value.trim();
      pintarEnlaceSugerencia(c);
    }
    BD.poner('citas', c);
    clearTimeout(ventanaCita.t);
    ventanaCita.t = setTimeout(() => { const z = $('#conexiones-cita'); if (z && window.Mas) z.innerHTML = Mas.seccionConexiones(c); }, 600);
  };
  ['#cita-texto', '#cita-comentario', '#cita-pagina', '#cita-pagina-hasta', '#cita-porcentaje', '#cita-capitulo', '#fuente-titulo', '#fuente-autor', '#fuente-donde', '#fuente-enlace'].forEach(s => $(s)?.addEventListener('input', guardar));
  $('#fuente-tipo')?.addEventListener('click', e => {
    const b = e.target.closest('[data-fuente-tipo]');
    if (!b) return;
    c.fuente ||= {};
    c.fuente.tipo = b.dataset.fuenteTipo;
    ajuste.guardar('ultimaFuente', c.fuente.tipo);
    const t = tipoFuente(c.fuente.tipo);
    $$('#fuente-tipo [data-fuente-tipo]').forEach(x => x.setAttribute('aria-pressed', x === b));
    $('#fuente-titulo').placeholder = t.titulo;
    $('#fuente-autor').placeholder = t.autor;
    $('#fuente-donde').placeholder = t.donde;
    $('#sug-fuente').innerHTML = opcionesSugerencia(c.fuente.tipo);
    guardar();
  });
  $('#foto-siguiente')?.addEventListener('change', async e => {
    const a = e.target.files?.[0];
    if (a && window.Mas) await Mas.anadirPaginaSiguiente(c, a);
  });
  $('#foto-fuera')?.addEventListener('change', async e => {
    const a = e.target.files?.[0];
    if (!a) return;
    try { c.imagen = await comprimirImagen(a, 2200, 0.85); await BD.poner('citas', c); citaProtegida = c.id; ventanaCita(c.id, true); citaProtegida = null; } catch { avisar('La foto no se ha podido leer'); }
  });
  if (!l) pintarEnlaceSugerencia(c);
  $('#cita-ubicacion')?.addEventListener('click', e => {
    const b = e.target.closest('[data-ubicacion]');
    if (!b) return;
    const pct = b.dataset.ubicacion === 'porcentaje';
    if (pct) c.ubicacion = 'porcentaje'; else delete c.ubicacion;
    $$('#cita-ubicacion [data-ubicacion]').forEach(x => x.setAttribute('aria-pressed', x === b));
    $('#campo-cita-pagina').hidden = pct;
    $('#campo-cita-porcentaje').hidden = !pct;
    guardar();
  });
  if (empezarMarcando && c.imagen) ventanaMarcar(c.id);
  else if (enfocar) $('#cita-texto').focus();
}
/** «De dónde es» para las citas que no son de un libro. */
function seccionFuente(c) {
  const f = c.fuente || {};
  const t = tipoFuente(f.tipo);
  return `<div class="seccion seccion-fuente"><h2>De dónde es</h2>
    <div class="chips-categoria" id="fuente-tipo">${TIPOS_FUENTE.map(x => `<button type="button" data-fuente-tipo="${x.k}" aria-pressed="${t.k === x.k}">${x.e} ${esc(x.n)}</button>`).join('')}</div>
    <input class="campo" id="fuente-titulo" list="sug-fuente" value="${esc(f.titulo || '')}" placeholder="${esc(t.titulo)}" autocomplete="off" aria-label="Título">
    <datalist id="sug-fuente">${opcionesSugerencia(t.k)}</datalist>
    <div class="dos"><input class="campo" id="fuente-autor" value="${esc(f.autor || '')}" placeholder="${esc(t.autor)}" autocomplete="off" aria-label="De quién">
      <input class="campo" id="fuente-donde" value="${esc(f.donde || '')}" placeholder="${esc(t.donde)}" autocomplete="off" aria-label="Momento o lugar"></div>
    <input class="campo" id="fuente-enlace" type="url" value="${esc(f.enlace || '')}" placeholder="Enlace (opcional)" autocomplete="off" autocapitalize="off" aria-label="Enlace">
    <div id="fuente-sugiere"></div>
    ${c.imagen ? '' : `<label class="boton" style="align-self:flex-start">${icono('camara')} Foto<input type="file" accept="image/*" id="foto-fuera" hidden></label>`}
  </div>`;
}
/** Lo que ya tienes en «Me sugiere» del mismo tipo, para no escribirlo dos veces. */
function opcionesSugerencia(tipo) {
  const k = tipoFuente(tipo).sug;
  if (!k) return '';
  const vistos = new Set();
  return E.libros.flatMap(l => (l.sugerencias || []).filter(s => s.tipo === k)).filter(s => s.titulo && !vistos.has(s.titulo.toLowerCase()) && vistos.add(s.titulo.toLowerCase()))
    .map(s => `<option value="${esc(s.titulo)}">${esc(s.autor || '')}</option>`).join('');
}
function sugerenciaDeFuente(c) {
  const f = c.fuente || {};
  const k = tipoFuente(f.tipo).sug;
  const t = String(f.titulo || '').trim().toLowerCase();
  if (!k || !t) return null;
  for (const l of E.libros) for (const s of l.sugerencias || []) if (s.tipo === k && String(s.titulo || '').trim().toLowerCase() === t) return { l, s };
  return null;
}
function pintarEnlaceSugerencia(c) {
  const d = $('#fuente-sugiere');
  if (!d) return;
  const m = sugerenciaDeFuente(c);
  const enlace = c.fuente?.enlace && /^https?:\/\//.test(c.fuente.enlace) ? `<a class="boton plano" href="${esc(c.fuente.enlace)}" target="_blank" rel="noopener" style="padding-left:0">Abrir el enlace ${icono('externo')}</a>` : '';
  d.innerHTML = (m ? `<button type="button" class="boton plano" style="padding-left:0" data-accion="abrir-sugerencia" data-libro="${m.l.id}" data-id="${m.s.id}">✳︎ También en «Me sugiere» de ${esc(m.l.titulo)}</button>` : '') + enlace;
}
function chipsCategoria(sel) {
  return categoriasVisibles().map(k => `<button type="button" data-accion="cat-cita" data-cat="${k.orden}" aria-pressed="${sel === k.orden}" style="--c:${esc(k.colorHex)}"><span class="punto" style="background:${esc(k.colorHex)}"></span>${esc(k.nombre || 'Sin nombre')}</button>`).join('');
}

// ----- Marcar la cita en la foto -----
function ventanaMarcar(id) {
  const c = E.citas.find(x => x.id === id);
  if (!c?.imagen) return;
  let lineas = [];
  const sel = new Set();
  let modo = null;
  let tam = null;
  const libro = libroPorId(c.libroId);
  let idioma = c.idiomaTexto || libro?.idioma || 'es';
  let lectura = 0; // para ignorar una lectura antigua si cambias de idioma a mitad
  abrirVentana({
    titulo: 'Marca la cita',
    ancha: true,
    izquierda: `<button type="button" class="boton plano" data-accion="volver-cita" data-id="${c.id}">${icono('atras')} Cita</button>`,
    cuerpo: `
      <div class="fila-campo" style="align-items:center;flex-wrap:wrap"><span class="ayuda">Idioma del texto</span>
        <div class="segmentos" id="idioma-ocr" style="flex:1;min-width:220px">${Object.entries(IDIOMAS_OCR).map(([k, v]) => `<button type="button" data-ocr-idioma="${k}" aria-pressed="${idioma === k}">${v.nombre}</button>`).join('')}</div></div>
      <p class="ayuda" id="ayuda-ocr"><span class="cargando"></span> Leyendo el texto de la foto… <span id="pct-ocr"></span></p>
      <div class="zona-ocr" id="zona-ocr"><img id="img-ocr" src="${c.imagen}" alt="Foto de la página"></div>
      <p class="texto-elegido" id="texto-elegido" hidden></p>`,
    pie: `<button type="button" class="boton" data-accion="ocr-todo">Todo</button><button type="button" class="boton" data-accion="ocr-nada">Nada</button>
      <span class="espacio"></span><button type="button" class="boton principal" id="usar-texto" disabled>Usar este texto</button>`,
  });
  const zona = $('#zona-ocr');
  const img = $('#img-ocr');
  const actualizar = () => {
    $$('.linea-ocr', zona).forEach(d => d.classList.toggle('marcada', sel.has(+d.dataset.id)));
    const texto = unirLineas(lineas.filter(l => sel.has(l.id)));
    const p = $('#texto-elegido');
    p.hidden = !texto;
    p.textContent = texto;
    $('#usar-texto').disabled = !texto;
  };
  const linea = ev => {
    const r = zona.getBoundingClientRect();
    const x = ((ev.clientX - r.left) / r.width) * tam.w;
    const y = ((ev.clientY - r.top) / r.height) * tam.h;
    return lineas.find(l => x >= l.caja.x0 - 6 && x <= l.caja.x1 + 6 && y >= l.caja.y0 - 4 && y <= l.caja.y1 + 4);
  };
  const tocar = ev => {
    if (!tam) return;
    const l = linea(ev);
    if (!l) return;
    if (modo === null) modo = !sel.has(l.id);
    if (modo) sel.add(l.id); else sel.delete(l.id);
    actualizar();
  };
  zona.addEventListener('pointerdown', ev => { ev.preventDefault(); zona.setPointerCapture?.(ev.pointerId); modo = null; tocar(ev); });
  zona.addEventListener('pointermove', ev => { if (ev.buttons || ev.pointerType === 'touch') { if (modo !== null) tocar(ev); } });
  zona.addEventListener('pointerup', () => { modo = null; });
  zona.addEventListener('pointercancel', () => { modo = null; });
  $('[data-accion="ocr-todo"]').onclick = () => { lineas.forEach(l => sel.add(l.id)); actualizar(); };
  $('[data-accion="ocr-nada"]').onclick = () => { sel.clear(); actualizar(); };
  $('#usar-texto').onclick = async () => {
    const elegidas = lineas.filter(l => sel.has(l.id));
    const primera = unirLineas(elegidas);
    const boton = $('#usar-texto');
    boton.disabled = true;
    boton.innerHTML = '<span class="cargando"></span> Afinando el texto…';
    alProgresoOCR = null;
    let texto = primera;
    try {
      const afinado = await releerLineas(c.imagen, elegidas, idioma);
      // Si la segunda lectura sale muy distinta en longitud, algo ha ido mal: se queda la primera.
      if (afinado && afinado.length > primera.length * 0.6 && afinado.length < primera.length * 1.5) texto = afinado;
    } catch { /* se queda la primera lectura */ }
    c.texto = texto;
    BD.poner('citas', c);
    ventanaCita(c.id);
  };

  const preparar = async () => {
    const esta = ++lectura;
    lineas = [];
    sel.clear();
    $$('.linea-ocr', zona).forEach(d => d.remove());
    actualizar();
    const ayuda0 = $('#ayuda-ocr');
    if (ayuda0) ayuda0.innerHTML = `<span class="cargando"></span> Leyendo el texto en ${IDIOMAS_OCR[idioma].nombre.toLowerCase()}… <span id="pct-ocr"></span>`;
    await (img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; }));
    tam = { w: img.naturalWidth, h: img.naturalHeight };
    alProgresoOCR = m => {
      const p = $('#pct-ocr');
      if (!p) return;
      if (m.status === 'recognizing text') p.textContent = Math.round(m.progress * 100) + ' %';
      else if (/load|initializ/i.test(m.status)) p.textContent = '(preparando el lector la primera vez, puede tardar un poco)';
    };
    let leidas;
    try {
      leidas = await leerTextoDeFoto(c.imagen, idioma);
    } catch (e) {
      if (esta !== lectura) return;
      const ayuda = $('#ayuda-ocr');
      if (ayuda) ayuda.textContent = e.message === 'sin-libreria'
        ? (sinConexion()
          ? 'Sin conexión: el lector de texto necesita internet la primera vez que se usa. La foto queda guardada; vuelve a esta cita cuando tengas cobertura, o escribe la cita a mano.'
          : 'No se ha podido cargar el lector de texto. Puedes escribir la cita a mano.')
        : (sinConexion()
          ? 'Sin conexión no puedo preparar el lector de texto. La foto queda guardada: vuelve a esta cita cuando tengas cobertura.'
          : 'No he podido leer el texto de la foto. Puedes escribir la cita a mano.');
      return;
    }
    if (!$('#zona-ocr') || esta !== lectura) return;
    lineas = leidas;
    zona.insertAdjacentHTML('beforeend', lineas.map(l => `<div class="linea-ocr" data-id="${l.id}" style="left:${(l.caja.x0 / tam.w) * 100}%;top:${(l.caja.y0 / tam.h) * 100}%;width:${((l.caja.x1 - l.caja.x0) / tam.w) * 100}%;height:${((l.caja.y1 - l.caja.y0) / tam.h) * 100}%"></div>`).join(''));
    $('#ayuda-ocr').textContent = lineas.length
      ? 'Pasa el dedo (o el ratón) por las líneas que subrayaste para marcarlas.'
      : 'No he encontrado texto. Prueba con otra foto, con más luz o más cerca.';
  };
  $$('[data-ocr-idioma]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.ocrIdioma === idioma) return;
    idioma = b.dataset.ocrIdioma;
    $$('[data-ocr-idioma]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.ocrIdioma === idioma)));
    c.idiomaTexto = idioma;
    BD.poner('citas', c);
    if (libro && !libro.idioma) { libro.idioma = idioma; guardarLibro(libro, true); }
    preparar();
  }));
  preparar();
}

// ----- Categorías -----
let categoriaABorrar = null;
function ventanaCategorias() {
  abrirVentana({
    titulo: 'Mis categorías',
    alCerrar: () => { categoriaABorrar = null; },
    cuerpo: `<p class="ayuda">Pon el nombre y el color que quieras, añade las que necesites o quita las que no uses. Las citas que ya tienes se actualizan solas.</p>
      <div class="lista-categorias" id="lista-categorias"></div>
      <button type="button" class="boton" data-accion="nueva-categoria" style="align-self:flex-start">${icono('mas')} Añadir categoría</button>`,
    pie: `<button type="button" class="boton principal" data-accion="cerrar-ventana">Hecho</button>`,
  });
  pintarListaCategorias();
}
function pintarListaCategorias(enfocar) {
  const c = $('#lista-categorias');
  if (!c) return;
  c.innerHTML = categoriasVisibles().map(k => {
    if (categoriaABorrar === k.orden) {
      const n = E.citas.filter(x => x.categoria === k.orden).length;
      return `<div class="consejo" style="margin:0"><p>¿Quitar «${esc(k.nombre || 'sin nombre')}»?${n ? ` ${n === 1 ? 'La cita que la tiene se queda' : 'Las ' + n + ' citas que la tienen se quedan'} sin categoría (no se borran).` : ''}</p>
        <span class="confirmar"><button type="button" class="boton peligro" data-accion="borrar-categoria" data-cat="${k.orden}">Quitar</button>
        <button type="button" class="boton plano" data-accion="no-borrar-categoria">Cancelar</button></span></div>`;
    }
    return `<div>
      <input type="color" value="${esc(k.colorHex)}" data-cat-color="${k.orden}" aria-label="Color de ${esc(k.nombre)}">
      <input class="campo" value="${esc(k.nombre)}" data-cat-nombre="${k.orden}" placeholder="Nombre" aria-label="Nombre de la categoría">
      <button type="button" class="boton plano icono" data-accion="preguntar-borrar-categoria" data-cat="${k.orden}" aria-label="Quitar ${esc(k.nombre)}" title="Quitar">${icono('papelera')}</button></div>`;
  }).join('') || '<p class="ayuda">No tienes ninguna categoría.</p>';
  if (enfocar != null) $(`[data-cat-nombre="${enfocar}"]`)?.focus();
}
async function nuevaCategoria() {
  const usados = new Set(categoriasVisibles().map(k => k.colorHex.toUpperCase()));
  const k = { orden: Math.max(Date.now(), ...E.categorias.map(x => x.orden + 1)), nombre: '', colorHex: COLORES_NUEVAS.find(c => !usados.has(c)) || COLORES_NUEVAS[E.categorias.length % COLORES_NUEVAS.length] };
  E.categorias.push(k);
  categoriaABorrar = null;
  pintarListaCategorias(k.orden);
  await BD.poner('categorias', k);
}
async function borrarCategoria(n) {
  const k = E.categorias.find(x => x.orden === n);
  if (!k) return;
  // Se marca como quitada (en vez de borrarla) para que los demás dispositivos también se enteren
  k.borrada = true;
  await BD.poner('categorias', k);
  const afectadas = E.citas.filter(c => c.categoria === n);
  for (const c of afectadas) c.categoria = -1;
  if (afectadas.length) await BD.ponerVarios('citas', afectadas);
  if (E.filtroCitas?.cat === n) E.filtroCitas.cat = -1;
  categoriaABorrar = null;
  pintarListaCategorias();
  refrescarCategoriasFuera();
}
/** Repinta los sitios donde salen las categorías (lista de citas y la cita abierta, si la hay). */
function refrescarCategoriasFuera() {
  if (E.vista === 'citas') pintarColumna();
  const chips = $('#chips-cita');
  const c = chips && E.citas.find(x => x.id === $('[data-accion="copiar-cita"]')?.dataset.id);
  if (c) chips.innerHTML = chipsCategoria(c.categoria);
}

// ----- Campo de página con flechas (mantén pulsado para pasar más deprisa) -----
function campoPagina({ id = '', attrs = '', valor = 0, etiqueta = 'Página', decimal = false } = {}) {
  return `<span class="paso-num"><button type="button" class="paso" data-paso="-1" aria-label="${esc(etiqueta)} anterior" tabindex="-1">${icono('abajo')}</button><input class="campo" ${decimal ? 'type="text" inputmode="decimal"' : 'type="number" min="0" inputmode="numeric"'} ${id ? `id="${id}"` : ''} ${attrs} value="${valor ? (decimal ? String(valor).replace('.', ',') : valor) : ''}" aria-label="${esc(etiqueta)}"><button type="button" class="paso" data-paso="1" aria-label="${esc(etiqueta)} siguiente" tabindex="-1">${icono('arriba')}</button></span>`;
}
let repeticionPaso = null;
function pasoPagina(boton) {
  const input = boton.parentNode.querySelector('input');
  if (!input) return;
  const max = parseFloat(input.getAttribute('max'));
  const decimal = input.inputMode === 'decimal';
  const x = decimal ? (parseFloat(String(input.value).replace(',', '.')) || 0) : (parseInt(input.value, 10) || 0);
  let v = Math.max(0, +boton.dataset.paso > 0 ? Math.floor(x) + 1 : Math.ceil(x) - 1);
  if (max > 0) v = Math.min(v, max);
  input.value = v;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
function pararPaso() { clearTimeout(repeticionPaso?.t); clearInterval(repeticionPaso?.i); repeticionPaso = null; }
document.addEventListener('pointerdown', e => {
  const b = e.target.closest?.('.paso[data-paso]');
  if (!b) return;
  e.preventDefault(); // que no salte el teclado ni se seleccione nada
  pararPaso();
  pasoPagina(b);
  repeticionPaso = { t: setTimeout(() => { repeticionPaso.i = setInterval(() => pasoPagina(b), 70); }, 450) };
});
['pointerup', 'pointercancel', 'pointerleave', 'blur'].forEach(n => (n === 'blur' ? window : document).addEventListener(n, pararPaso, true));
document.addEventListener('click', e => {
  const b = e.target.closest?.('.paso[data-paso]');
  if (b && e.detail === 0) pasoPagina(b); // con teclado
}, true);

// ----- Me sugiere: lecturas, canciones, películas, obras de arte… que te trae el libro -----
const TIPOS_SUGERENCIA = [
  { k: 'libro', n: 'Lectura', e: '📚', autor: 'Autor/a', busca: q => null },
  { k: 'cancion', n: 'Canción', e: '🎵', autor: 'Artista o grupo', busca: q => 'https://open.spotify.com/search/' + encodeURIComponent(q), donde: 'Spotify' },
  { k: 'pelicula', n: 'Película o serie', e: '🎬', autor: 'Director/a', busca: q => 'https://www.filmaffinity.com/es/search.php?stext=' + encodeURIComponent(q), donde: 'FilmAffinity' },
  { k: 'arte', n: 'Obra de arte', e: '🎨', autor: 'Artista', busca: q => 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(q), donde: 'Google Imágenes' },
  { k: 'otro', n: 'Otra cosa', e: '✳️', autor: 'Autor/a', busca: q => 'https://www.google.com/search?q=' + encodeURIComponent(q), donde: 'Google' },
];
const tipoSugerencia = k => TIPOS_SUGERENCIA.find(t => t.k === k) || TIPOS_SUGERENCIA[4];

function filaSugerencia(sg, l, conLibro) {
  const t = tipoSugerencia(sg.tipo);
  const pie = [conLibro ? l?.titulo : '', sg.pagina ? 'p. ' + sg.pagina : ''].filter(Boolean).join(' · ');
  return `<button type="button" class="sugerencia" data-accion="abrir-sugerencia" data-libro="${l?.id || ''}" data-id="${sg.id}">
    <span class="emoji" aria-label="${esc(t.n)}">${t.e}</span>
    <span style="min-width:0;flex:1"><b>${esc(sg.titulo)}</b>${sg.autor ? `<small>${esc(sg.autor)}</small>` : ''}
      ${sg.nota ? `<span class="nota-sug">${esc(sg.nota)}</span>` : ''}${pie ? `<small class="pie">${esc(pie)}</small>` : ''}</span></button>`;
}
function seccionSugerencias(l) {
  const lista = [...(l.sugerencias || [])].sort((a, b) => (a.pagina || 1e9) - (b.pagina || 1e9) || String(a.fecha).localeCompare(String(b.fecha)));
  return `<section class="seccion">
      <h2>Me sugiere <span class="espacio"></span><span style="text-transform:none;letter-spacing:0;font-weight:400">${lista.length || ''}</span></h2>
      <p class="ayuda" style="margin-top:0">Lecturas, canciones, películas, obras de arte… que te vienen a la cabeza con este libro.</p>
      ${lista.length ? `<div class="lista-sugerencias">${lista.map(sg => filaSugerencia(sg, l, false)).join('')}</div>` : ''}
      <button type="button" class="boton" data-accion="nueva-sugerencia" data-libro="${l.id}" style="align-self:flex-start">${icono('mas')} Añadir</button>
    </section>`;
}

let sugerenciaEditada = null;
function ventanaSugerencia(libroId, id) {
  const l = libroPorId(libroId);
  if (!l) return;
  const existente = (l.sugerencias || []).find(x => x.id === id);
  const sg = existente ? { ...existente } : { id: uid(), tipo: 'libro', titulo: '', autor: '', nota: '', pagina: l.avanceEn === 'porcentaje' ? 0 : (l.paginaActual || 0), fecha: ahora() };
  sugerenciaEditada = { libroId, sg, nueva: !existente };
  abrirVentana({
    titulo: existente ? 'Me sugiere' : 'Algo que te sugiere',
    alCerrar: () => { sugerenciaEditada = null; },
    cuerpo: `<p class="ayuda" style="margin:0">En «${esc(l.titulo || 'Sin título')}»</p>
      <div class="chips-categoria" id="tipos-sug">${TIPOS_SUGERENCIA.map(t => `<button type="button" data-accion="tipo-sugerencia" data-tipo="${t.k}" aria-pressed="${t.k === sg.tipo}">${t.e} ${t.n}</button>`).join('')}</div>
      <label class="etiqueta-campo">Título<input class="campo" id="sug-titulo" value="${esc(sg.titulo)}" placeholder="Cuál es" autocomplete="off"></label>
      <label class="etiqueta-campo"><span id="sug-autor-etq">${esc(tipoSugerencia(sg.tipo).autor)}</span> <input class="campo" id="sug-autor" value="${esc(sg.autor)}" placeholder="Opcional" autocomplete="off"></label>
      <label class="etiqueta-campo"><span>Por qué <span class="nota-pequena">(opcional)</span></span><textarea class="campo" id="sug-nota" rows="3" placeholder="Qué te lo ha recordado, en qué escena…">${esc(sg.nota)}</textarea></label>
      <div class="etiqueta-campo" style="flex-direction:row;align-items:center;gap:10px">Página <span class="nota-pequena">(opcional)</span>${campoPagina({ id: 'sug-pagina', valor: sg.pagina, attrs: l.paginas ? `max="${l.paginas}"` : '' })}</div>
      <div id="sug-acciones" class="fila-campo" style="flex-wrap:wrap"></div>
      <div id="resultados" data-destino="Quiero leerlo" data-nota="${esc('Me lo sugirió «' + (l.titulo || '') + '»')}"></div>`,
    pie: `${existente ? `<button type="button" class="boton plano peligro" data-accion="borrar-sugerencia">${icono('papelera')} Borrar</button>` : ''}<span class="espacio"></span>
      <button type="button" class="boton principal" data-accion="guardar-sugerencia">Guardar</button>`,
  });
  pintarAccionesSugerencia();
  ['#sug-titulo', '#sug-autor'].forEach(x => $(x).addEventListener('input', pintarAccionesSugerencia));
  if (!existente) setTimeout(() => $('#sug-titulo')?.focus(), 80);
}
function leerFormSugerencia() {
  const e = sugerenciaEditada;
  if (!e) return null;
  Object.assign(e.sg, {
    titulo: $('#sug-titulo').value.trim(), autor: $('#sug-autor').value.trim(), nota: $('#sug-nota').value.trim(),
    pagina: Math.max(0, parseInt($('#sug-pagina').value, 10) || 0),
  });
  return e;
}
function pintarAccionesSugerencia() {
  const c = $('#sug-acciones');
  const e = sugerenciaEditada;
  if (!c || !e) return;
  const t = tipoSugerencia(e.sg.tipo);
  const q = [$('#sug-titulo').value.trim(), $('#sug-autor').value.trim()].filter(Boolean).join(' ');
  if (!q) { c.innerHTML = ''; return; }
  c.innerHTML = e.sg.tipo === 'libro'
    ? `<button type="button" class="boton" data-accion="sugerencia-a-libros">${icono('buscar')} Buscarlo y apuntarlo en Quiero leerlo 🐘</button>`
    : `<a class="enlace-externo" href="${esc(t.busca(q))}" target="_blank" rel="noopener">Buscar en ${t.donde} ↗</a>`;
}
async function guardarSugerencia() {
  const e = leerFormSugerencia();
  if (!e) return;
  if (!e.sg.titulo) { $('#sug-titulo').focus(); avisar('Escribe el título'); return; }
  const l = libroPorId(e.libroId);
  l.sugerencias ||= [];
  const i = l.sugerencias.findIndex(x => x.id === e.sg.id);
  if (i >= 0) l.sugerencias[i] = e.sg; else l.sugerencias.push(e.sg);
  await guardarLibro(l, true);
  cerrarVentana();
  pintarTodo();
  avisar(e.nueva ? 'Apuntado' : 'Guardado');
}

function seccionNotasPagina(l) {
  const notas = [...(l.notasPagina || [])].sort((a, b) => (a.pagina - b.pagina) || String(a.fecha).localeCompare(String(b.fecha)));
  const ultima = (l.notasPagina || []).reduce((m, n) => (!m || String(n.fecha) > String(m.fecha) ? n : m), null);
  const sugerida = l.paginaActual || ultima?.pagina || '';
  return `<section class="seccion">
      <h2>Notas por página <span class="espacio"></span><span style="text-transform:none;letter-spacing:0;font-weight:400">${notas.length || ''}</span></h2>
      <form class="form-nota-pagina" data-form="nota-pagina">
        <div class="fila"><span>Página</span>${campoPagina({ id: 'nota-pag', valor: sugerida, attrs: l.paginas ? `max="${l.paginas}"` : '' })}</div>
        <textarea class="campo" id="nota-texto" rows="2" placeholder="Lo que quieras apuntar sobre esa página"></textarea>
        <button class="boton" type="submit" style="align-self:flex-start">${icono('mas')} Añadir nota</button>
      </form>
      ${notas.length ? `<div class="notas-pagina">${notas.map(n => `<button type="button" class="nota-pagina" data-accion="abrir-nota-pagina" data-id="${n.id}"><span class="pag">${n.pagina ? 'p. ' + n.pagina : 's/p'}</span><span>${esc(n.texto)}</span></button>`).join('')}</div>` : ''}
    </section>`;
}
async function anadirNotaPagina() {
  const l = libroPorId(E.sel);
  const texto = $('#nota-texto')?.value.trim();
  if (!l) return;
  if (!texto) { $('#nota-texto')?.focus(); avisar('Escribe la nota'); return; }
  const pagina = Math.max(0, parseInt($('#nota-pag').value, 10) || 0);
  (l.notasPagina ||= []).push({ id: uid(), pagina, texto, fecha: ahora() });
  await guardarLibro(l, true);
  pintarFicha();
  setTimeout(() => $('#nota-pag')?.closest('.seccion')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 50);
  avisar(pagina ? `Nota guardada en la página ${pagina}` : 'Nota guardada');
}
function ventanaNotaPagina(id) {
  const l = libroPorId(E.sel);
  const n = l?.notasPagina?.find(x => x.id === id);
  if (!n) return;
  abrirVentana({
    titulo: 'Nota de la página',
    cuerpo: `<div class="form-nota-pagina">
        <div class="fila"><span>Página</span>${campoPagina({ id: 'editar-nota-pag', valor: n.pagina, attrs: l.paginas ? `max="${l.paginas}"` : '' })}</div>
        <textarea class="campo" id="editar-nota-texto" rows="6">${esc(n.texto)}</textarea></div>`,
    pie: `<button type="button" class="boton plano peligro" data-accion="borrar-nota-pagina" data-id="${n.id}">${icono('papelera')} Borrar</button><span class="espacio"></span>
      <button type="button" class="boton principal" data-accion="cerrar-ventana">Hecho</button>`,
    alCerrar: () => pintarFicha(),
  });
  const guardar = () => {
    n.pagina = Math.max(0, parseInt($('#editar-nota-pag').value, 10) || 0);
    n.texto = $('#editar-nota-texto').value;
    guardarLibro(l);
  };
  $('#editar-nota-pag').addEventListener('input', guardar);
  $('#editar-nota-texto').addEventListener('input', guardar);
}

// ----- Copia de seguridad y ajustes -----
function ventanaCopia() {
  const ultima = ajuste.leer('ultimaCopia');
  abrirVentana({
    titulo: 'Copia y ajustes',
    cuerpo: `
      ${window.Sync ? Sync.htmlAjustes() : ''}
      <div class="bloque-copia">
        <h3 class="seccion" style="margin:0;font-size:15px">Copia de seguridad</h3>
        <p class="ayuda">Además de sincronizar, conviene guardar de vez en cuando una copia en iCloud Drive, Google Drive o tu correo. Con la copia también puedes pasar libros de un dispositivo a otro a mano.</p>
        <p class="ayuda">${ultima ? 'Última copia: ' + fechaCorta(ultima) + ' (' + hace(ultima) + ')' : '<b class="mal">Aún no has hecho ninguna copia.</b>'} · ${E.libros.length} libros, ${E.citas.length} citas, ${E.palabras.length} palabras</p>
        <div class="botones">
          <button type="button" class="boton principal" data-accion="exportar" data-que="json">${icono('descargar')} Guardar copia completa</button>
          <button type="button" class="boton" data-accion="exportar" data-que="html">Versión para leer (.html)</button>
          <button type="button" class="boton" data-accion="exportar" data-que="csv">Libros para Excel</button>
          <button type="button" class="boton" data-accion="exportar" data-que="citas">Citas para Excel</button>
          <button type="button" class="boton" data-accion="exportar" data-que="palabras">Palabras para Anki</button>
        </div>
      </div>
      ${window.Mas ? Mas.bloqueMarkdown() : ''}
      ${window.Mas ? Mas.bloquePapelera() : ''}
      <div class="bloque-copia">
        <h3 class="seccion" style="margin:0;font-size:15px">Recuperar o pasar libros</h3>
        <p class="ayuda">Elige un archivo de copia (.json). Los libros que ya tienes no se duplican. También vale una copia de la app de iPhone.</p>
        <div class="botones"><label class="boton">${icono('subir')} Elegir copia…<input type="file" accept=".json,application/json" data-archivo="copia" hidden></label></div>
        <p class="ayuda" id="resultado-importar"></p>
      </div>
      <div class="bloque-copia">
        <h3 class="seccion" style="margin:0;font-size:15px">Letra para leer</h3>
        <p class="ayuda">Para títulos, citas y notas.</p>
        <div class="segmentos" style="max-width:360px">
          <button type="button" data-accion="letra" data-valor="sans" aria-pressed="${ajuste.leer('letra', 'sans') !== 'serif'}">Sin serifa, como Ulysses</button>
          <button type="button" data-accion="letra" data-valor="serif" aria-pressed="${ajuste.leer('letra', 'sans') === 'serif'}" style="font-family:Literata,Georgia,serif">Con serifa</button>
        </div>
      </div>
      <div class="bloque-copia">
        <h3 class="seccion" style="margin:0;font-size:15px">Leer fotos con IA</h3>
        <p class="ayuda">${window.Extras?.iaActiva() ? 'Activada: las fotos de páginas se leen solas con Gemini.' : 'Con una clave gratuita de Google, la IA lee sola lo subrayado en las fotos de páginas.'}</p>
        <div class="botones"><button type="button" class="boton" data-accion="config-ia">${window.Extras?.iaActiva() ? 'Cambiar o quitar la clave' : 'Activar'}</button></div>
      </div>
      <div class="bloque-copia">
        <h3 class="seccion" style="margin:0;font-size:15px">¿Algo no funciona?</h3>
        <p class="ayuda">Prueba desde este dispositivo los servicios que usa la app (búsqueda de libros, diccionarios, tuits, sincronización…) y te dice cuáles responden.</p>
        <div class="botones"><button type="button" class="boton" data-accion="comprobar-servicios">${icono('sync')} Comprobar servicios</button></div>
      </div>
      <div class="bloque-copia">
        <h3 class="seccion" style="margin:0;font-size:15px">Búsqueda de libros</h3>
        <label class="etiqueta-campo">Clave de Google Books (opcional)
          <input class="campo" id="clave-google" value="${esc(ajuste.leer('claveGoogle'))}" placeholder="Solo si muchos libros no aparecen" autocomplete="off" autocapitalize="off" spellcheck="false" style="font-family:ui-monospace,monospace;font-size:13px"></label>
        <p class="nota-pequena">Google la da gratis en console.cloud.google.com: activa «Books API» y crea una clave de API.</p>
      </div>`,
    pie: `<button type="button" class="boton principal" data-accion="cerrar-ventana">Hecho</button>`,
  });
  $('#clave-google').addEventListener('input', e => ajuste.guardar('claveGoogle', e.target.value.trim()));
}

// ----- Comprobar servicios -----
const conTiempo = (promesa, ms) => Promise.race([promesa, new Promise((_, no) => setTimeout(() => no(new Error('no responde (más de ' + Math.round(ms / 1000) + ' s)')), ms))]);
function cargaImagen(url, ms = 10000) {
  return conTiempo(new Promise((si, no) => { const i = new Image(); i.onload = () => si(i); i.onerror = () => no(new Error('no carga')); i.src = url; }), ms);
}
const PRUEBAS = [
  { grupo: 'Libros', nombre: 'Google Books', f: async () => { const r = await Buscador.google('Pérez-Reverte tabla de Flandes', 3); if (r.error) throw new Error(r.error); if (!r.vols.length) throw new Error('responde, pero sin resultados'); return r.vols[0].title; } },
  { grupo: 'Libros', nombre: 'Apple Books', f: async () => { const r = await jsonp('https://itunes.apple.com/search?media=ebook&country=ES&limit=1&term=' + encodeURIComponent('tabla de Flandes')); if (r.error) throw new Error(r.error); const x = r.datos?.results?.[0]; if (!x) throw new Error('responde, pero sin resultados'); return x.trackName; } },
  { grupo: 'Libros', nombre: 'Open Library', f: async () => { const r = await Buscador.fuenteOL(['9780141439518']); if (!r.d) throw new Error(r.estado); return r.d.titulo; } },
  { grupo: 'Libros', nombre: 'Portadas', f: async () => { await cargaImagen('https://covers.openlibrary.org/b/isbn/9780141439518-S.jpg'); return 'cargan'; } },
  { grupo: 'Libros', nombre: 'Leer tuits (X)', f: async () => { const t = await leerTuit('https://twitter.com/Interior/status/507185938620219395'); if (!t) throw new Error('X no deja leer el tuit desde aquí'); return '«' + t.texto.slice(0, 40) + '…»'; } },
  { grupo: 'Palabras', nombre: 'Inglés (Wiktionary + traducción)', f: async () => { const r = await Palabras.buscar('bookshelf', 'en'); if (r.sinRed) throw new Error('sin conexión'); const ok = [r.definiciones.length ? 'definiciones' : '', r.traducciones.length ? 'traducción: ' + r.traducciones[0] : ''].filter(Boolean); if (!ok.length) throw new Error('no devuelve nada'); if (!r.traducciones.length) throw new Error('definiciones sí, traducción (MyMemory) no'); return ok.join(', '); } },
  { grupo: 'Palabras', nombre: 'Alemán: género', f: async () => { const r = await Palabras.buscar('Haus', 'de'); if (r.genero !== 'n') throw new Error('no encuentra el género (debería salir «das Haus»)'); return 'das Haus, plural ' + (r.plural || '?'); } },
  { grupo: 'Palabras', nombre: 'Alemán: conjugaciones', f: async () => { const r = await Palabras.buscar('gehen', 'de'); if (!r.verbo) throw new Error('no encuentra la tabla del verbo'); return ['gehen', r.verbo.prat, r.verbo.part].filter(Boolean).join(' · '); } },
  { grupo: 'Palabras', nombre: 'Español: RAE', f: async () => { const r = await Palabras.buscar('casa', 'es'); if (r.fuente !== 'RAE') throw new Error(r.fuente === 'Wiktionary' ? 'la RAE no responde; se usa Wiktionary' : 'no responde'); return (r.definiciones[0]?.texto || '').slice(0, 50) + '…'; } },
  { grupo: 'Palabras', nombre: 'Español: Wiktionary', f: async () => { const r = await pedirJSON('https://es.wiktionary.org/w/api.php?action=parse&prop=wikitext&format=json&formatversion=2&origin=*&page=casa'); if (r.error) throw new Error(r.error); if (!r.datos?.parse?.wikitext) throw new Error('responde, pero vacío'); return 'responde'; } },
  { grupo: 'Fotos', nombre: 'Leer fotos con IA (Gemini)', f: async () => Extras.comprobarIA() },
  { grupo: 'Fotos', nombre: 'Lector de códigos', f: async () => { if (!window.ZXing && !window.Html5Qrcode) throw new Error('la librería no se ha cargado'); return window.ZXing ? 'ZXing listo' : 'solo el lector alternativo'; } },
  { grupo: 'Fotos', nombre: 'Lector de texto', f: async () => { if (!window.Tesseract) throw new Error('la librería no se ha cargado'); return 'cargado (los idiomas se descargan la primera vez que lo usas)'; } },
  { grupo: 'Datos', nombre: 'Sincronización', f: async () => { if (!window.Sync?.comprobar) throw new Error('no disponible'); const r = await Sync.comprobar(); if (r.estado === 'mal') throw new Error(r.detalle); if (r.estado === 'sin') return { aviso: r.detalle }; return r.detalle; } },
  { grupo: 'Datos', nombre: 'Almacenamiento', f: async () => { const persist = await navigator.storage?.persisted?.(); const est = await navigator.storage?.estimate?.(); const mb = est?.usage ? (est.usage / 1048576).toFixed(1) + ' MB usados' : ''; if (persist === false) return { aviso: 'el sistema podría borrar los datos si falta espacio. ' + mb }; return ['protegido', mb].filter(Boolean).join(', '); } },
];
let informeServicios = [];
async function ventanaServicios() {
  informeServicios = PRUEBAS.map(p => ({ ...p, estado: 'probando', detalle: '' }));
  abrirVentana({
    titulo: 'Comprobar servicios',
    cuerpo: `<p class="ayuda">${sinConexion() ? '<b class="mal">Ahora no hay conexión</b>: casi todo saldrá mal.' : 'Tarda unos segundos.'}</p><div id="lista-servicios" class="lista-servicios"></div>`,
    pie: `<button type="button" class="boton" data-accion="copiar-informe">${icono('copiar')} Copiar informe</button><span class="espacio"></span><button type="button" class="boton principal" data-accion="cerrar-ventana">Hecho</button>`,
  });
  pintarServicios();
  await Promise.all(informeServicios.map(async p => {
    const t0 = performance.now();
    try {
      const r = await conTiempo(p.f(), 20000);
      if (r && typeof r === 'object' && r.aviso) { p.estado = 'aviso'; p.detalle = r.aviso; } else { p.estado = 'ok'; p.detalle = String(r || ''); }
    } catch (e) {
      p.estado = 'mal';
      p.detalle = e?.message || String(e);
    }
    p.ms = Math.round(performance.now() - t0);
    pintarServicios();
  }));
}
function pintarServicios() {
  const c = $('#lista-servicios');
  if (!c) return;
  const marca = { ok: '<span class="ok">✓</span>', mal: '<span class="mal">✗</span>', aviso: '<span class="igual">!</span>', probando: '<span class="cargando"></span>' };
  let grupo = '';
  c.innerHTML = informeServicios.map(p => {
    const cab = p.grupo !== grupo ? `<h4>${esc((grupo = p.grupo))}</h4>` : '';
    return `${cab}<div class="servicio"><span class="marca-servicio">${marca[p.estado]}</span><span style="min-width:0"><b>${esc(p.nombre)}</b>${p.detalle ? `<small>${esc(p.detalle)}${p.ms > 3000 ? ` (${(p.ms / 1000).toFixed(1)} s)` : ''}</small>` : ''}</span></div>`;
  }).join('');
}
function textoInforme() {
  const s = { ok: 'OK', mal: 'FALLA', aviso: 'AVISO', probando: '…' };
  return 'Mis Libros: comprobar servicios (' + new Date().toLocaleString('es-ES') + ')\n' + navigator.userAgent + '\n\n'
    + informeServicios.map(p => `${s[p.estado]} · ${p.grupo} · ${p.nombre}: ${p.detalle}`).join('\n');
}

// =====================================================================
//   ACCIONES
// =====================================================================
function abrirLibro(id) {
  E.sel = id;
  E.vista = 'libros';
  pintarTodo();
  const f = $('#ficha');
  if (f) f.scrollTop = 0;
}

const acciones = {
  vista: b => { E.vista = b.dataset.vista; if (E.vista !== 'libros' && innerWidth < 920) E.sel = null; pintarTodo(); },
  anadir: () => ventanaAnadir(matchMedia('(pointer: coarse)').matches ? 'escanear' : 'buscar'),
  copia: () => ventanaCopia(),
  'comprobar-servicios': () => ventanaServicios(),
  'copiar-informe': async () => {
    try { await navigator.clipboard.writeText(textoInforme()); avisar('Informe copiado: pégamelo en el chat'); } catch { avisar('No he podido copiarlo'); }
  },
  abrir: b => abrirLibro(b.dataset.id),
  'ir-a-libro': b => { E.sel = b.dataset.id; E.vista = 'libros'; cerrarVentana(); },
  'cerrar-ficha': () => { E.sel = null; pintarTodo(); },
  'cerrar-consejo': () => { ajuste.guardar('consejoVisto', '1'); pintarColumna(); },
  'completar-ahora': () => completarPendientes(true),
  'buscar-portada': b => ventanaPortadas(b.dataset.id),
  'avance-en': b => {
    const l = libroPorId(E.sel);
    if (!l) return;
    const modo = b.dataset.modo;
    if ((l.avanceEn || 'paginas') === modo) return;
    // Al cambiar, se traslada lo que ya tenías si se puede calcular
    if (modo === 'porcentaje') {
      l.avanceEn = 'porcentaje';
      if (!l.porcentajeActual && l.paginas > 0 && l.paginaActual) l.porcentajeActual = Math.round(l.paginaActual / l.paginas * 1000) / 10;
    } else {
      delete l.avanceEn;
      if (l.paginas > 0 && l.porcentajeActual) l.paginaActual = Math.round(l.porcentajeActual / 100 * l.paginas);
    }
    guardarLibro(l, true);
    pintarFicha();
    pintarListaLibros();
  },
  'elegir-portada': b => {
    const d = portadasOfrecidas[+b.dataset.i];
    const l = libroPorId(E.sel);
    if (!d || !l) return;
    l.portada = d.portada;
    delete l.portadaAuto;
    delete l.buscarPortada;
    guardarLibro(l, true);
    cerrarVentana();
    pintarTodo();
  },
  'reintentar-pendiente': b => { const l = libroPorId(b.dataset.id); if (l?.pendiente) { l.pendiente.fallido = false; completarPendientes(true, l.id); } },
  'quitar-pendiente': b => { const l = libroPorId(b.dataset.id); delete l.pendiente; guardarLibro(l, true); pintarTodo(); },
  'guardar-titulo-pendiente': async b => {
    const l = libroPendiente({ tipo: 'texto', valor: b.dataset.texto }, 'Cajón de sastre');
    await anadirLibro(l);
    E.sel = l.id;
    E.vista = 'libros';
    cerrarVentana();
    avisar('Guardado. Se completará cuando vuelva la cobertura.');
  },
  'cerrar-ventana': () => cerrarVentana(),
  'invertir-orden': () => { ajuste.guardar('ordenInvertido', ordenInvertido() ? '0' : '1'); pintarColumna(); ventanaOrden(); },
  'ventana-orden': () => ventanaOrden(),
  'elegir-orden': b => { ajuste.guardar('ordenLibros', b.dataset.valor); ajuste.guardar('ordenInvertido', '0'); pintarColumna(); ventanaOrden(); },
  'elegir-agrupar': b => { ajuste.guardar('agruparLibros', b.dataset.valor); pintarColumna(); ventanaOrden(); },
  'grupo-todos': () => { E.vista = 'libros'; E.filtro.estado = null; E.filtro.prestados = false; E.filtro.etiqueta = ''; pintarTodo(); },
  'grupo-estado': b => { E.vista = 'libros'; E.filtro.estado = b.dataset.estado; E.filtro.prestados = false; E.filtro.etiqueta = ''; pintarTodo(); },
  'grupo-prestados': () => { E.vista = 'libros'; E.filtro.estado = null; E.filtro.prestados = true; E.filtro.etiqueta = ''; pintarTodo(); },
  'grupo-etiqueta': b => { E.vista = 'libros'; E.filtro.estado = null; E.filtro.prestados = false; E.filtro.etiqueta = b.dataset.etiqueta; pintarTodo(); },
  'grupo-vista': b => {
    const v = b.dataset.vista;
    E.vista = v === 'sugerencias' ? 'citas' : v;
    if (E.vista === 'citas') E.filtroCitas.modo = v === 'sugerencias' ? 'sugerencias' : 'citas';
    pintarTodo();
  },
  'letra': b => { ajuste.guardar('letra', b.dataset.valor); aplicarLetra(); $$('[data-accion="letra"]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); },
  'filtro-estado': b => { E.filtro.estado = E.filtro.estado === b.dataset.estado ? null : b.dataset.estado; pintarColumna(); },
  'filtro-prestados': () => { E.filtro.prestados = !E.filtro.prestados; pintarColumna(); },
  'quitar-filtros': () => { E.filtro = { estado: null, etiqueta: '', prestados: false, texto: E.filtro.texto }; pintarColumna(); },
  'filtro-cat': b => { E.filtroCitas.cat = +b.dataset.cat; pintarColumna(); },
  estado: b => { const l = libroPorId(E.sel); cambiarEstado(l, b.dataset.estado); guardarLibro(l, true); pintarTodo(); },
  procedencia: b => { const l = libroPorId(E.sel); l.procedencia = b.dataset.valor; guardarLibro(l, true); pintarTodo(); },
  'quitar-etiqueta': b => { const l = libroPorId(E.sel); l.etiquetas = l.etiquetas.filter(t => t !== b.dataset.etiqueta); guardarLibro(l, true); pintarTodo(); },
  'poner-etiqueta': b => ponerEtiquetas(b.dataset.etiqueta),
  'anadir-sinopsis': () => { const l = libroPorId(E.sel); l.descripcion = ' '; pintarFicha(); const t = $('[data-campo="descripcion"]'); t.value = ''; t.focus(); },
  'pedir-borrar': () => {
    $('#zona-borrar').innerHTML = `<span>¿Borrar el libro y sus citas?</span>
      <button type="button" class="boton peligro" data-accion="borrar">Sí, borrar</button><button type="button" class="boton" data-accion="no-borrar">Cancelar</button>`;
  },
  'no-borrar': () => pintarFicha(),
  borrar: async () => { const l = libroPorId(E.sel); await borrarLibro(l); E.sel = null; pintarTodo(); avisar('Libro borrado'); },

  'pestana-anadir': b => { pestanaAnadir = b.dataset.pestana; if (!$('#contenido-anadir')) ventanaAnadir(); else pintarPestanaAnadir(); },
  'seguir-escaneando': () => { buscandoCodigo = false; pintarPestanaAnadir(); },
  'crear-titulo-isbn': async b => {
    const l = nuevoLibro({ titulo: b.dataset.titulo, isbn: $('#resultados')?.dataset.isbn || '' }, 'Cajón de sastre');
    await anadirLibro(l);
    E.sel = l.id;
    E.vista = 'libros';
    cerrarVentana();
    avisar(`Añadido: ${l.titulo}`);
    portadaAutomatica(l);
  },
  'crear-con-isbn': async b => {
    const l = nuevoLibro({ isbn: b.dataset.isbn }, 'Cajón de sastre');
    await anadirLibro(l);
    E.sel = l.id;
    cerrarVentana();
    setTimeout(() => $('[data-campo="titulo"]')?.focus(), 100);
  },
  'elegir-resultado': b => elegirResultado(+b.dataset.i),
  'pegar-portapapeles': async () => {
    try {
      const t = await navigator.clipboard.readText();
      const area = $('#pegado');
      area.value = area.value ? area.value + '\n' + t : t;
    } catch {
      avisar('Mantén pulsado el cuadro de texto y elige «Pegar»');
      $('#pegado')?.focus();
    }
  },
  'procesar-pegado': () => procesarPegado(),
  'tuit-rebuscar': () => {
    if (!estadoTuits) return;
    estadoTuits.texto = $('#tuit-texto')?.value || '';
    estadoTuits.fallos = [];
    buscarCandidatos();
  },
  'tuit-guardar': () => guardarLibrosTuit(),

  'abrir-cita': b => ventanaCita(b.dataset.id),
  'ver-palabras-cita': b => {
    const c = E.citas.find(x => x.id === b.dataset.id);
    const cont = $('#palabras-cita');
    if (!c || !cont) return;
    cont.hidden = !cont.hidden;
    if (!cont.hidden) pintarPalabrasCita(c);
  },
  'palabra-de-cita': b => {
    const id = $('[data-accion="ver-palabras-cita"]')?.dataset.id;
    const c = E.citas.find(x => x.id === id);
    if (!c) return;
    const texto = $('#cita-texto')?.value || c.texto;
    let palabra = b.dataset.palabra;
    const l = libroPorId(c.libroId);
    // en alemán, mayúscula = sustantivo; salvo al empezar frase, donde puede ser cualquier cosa
    const pos = +b.dataset.pos;
    const antes = texto.slice(0, pos).trim();
    const enMedio = antes && !/[.!?…:«»"“„]$/.test(antes);
    if (!((l?.idioma || '') === 'de' && enMedio)) palabra = palabra.toLowerCase();
    Palabras.buscarDesdeCita({ libroId: c.libroId, palabra, frase: fraseDe(texto, pos), pagina: c.ubicacion === 'porcentaje' ? 0 : c.pagina, citaId: c.id });
  },
  'nueva-sugerencia': b => ventanaSugerencia(b.dataset.libro),
  'abrir-sugerencia': b => ventanaSugerencia(b.dataset.libro, b.dataset.id),
  'tipo-sugerencia': b => {
    const e = sugerenciaEditada;
    if (!e) return;
    e.sg.tipo = b.dataset.tipo;
    $$('#tipos-sug button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    $('#sug-autor-etq').textContent = tipoSugerencia(e.sg.tipo).autor;
    pintarAccionesSugerencia();
  },
  'guardar-sugerencia': () => guardarSugerencia(),
  'borrar-sugerencia': async () => {
    const e = sugerenciaEditada;
    const l = e && libroPorId(e.libroId);
    if (!l) return;
    l.sugerencias = (l.sugerencias || []).filter(x => x.id !== e.sg.id);
    await guardarLibro(l, true);
    cerrarVentana();
    pintarTodo();
    avisar('Borrado');
  },
  'sugerencia-a-libros': async () => {
    const e = leerFormSugerencia();
    if (!e) return;
    // se guarda la sugerencia tal cual y se buscan candidatos debajo
    const l = libroPorId(e.libroId);
    l.sugerencias ||= [];
    if (!l.sugerencias.some(x => x.id === e.sg.id)) l.sugerencias.push(e.sg); else l.sugerencias = l.sugerencias.map(x => (x.id === e.sg.id ? e.sg : x));
    e.nueva = false;
    await guardarLibro(l, true);
    buscarPorTitulo([e.sg.titulo, e.sg.autor].filter(Boolean).join(' '));
  },
  'modo-citas': b => { E.filtroCitas.modo = b.dataset.modo; E.filtroCitas.texto = ''; pintarColumna(); },
  'filtro-tipo-sug': b => { E.filtroCitas.tipo = b.dataset.tipo; pintarListaCitas(); $$('[data-accion="filtro-tipo-sug"]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); },
  'lanzar-atajo': b => {
    if (!ajuste.leer('atajoCreado')) { ventanaAtajo(b.dataset.id); return; }
    citaEsperandoAtajo = b.dataset.id;
    location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent(NOMBRE_ATAJO);
  },
  'como-atajo': () => ventanaAtajo($('[data-accion="copiar-cita"]')?.dataset.id || ''),
  'atajo-listo': b => {
    ajuste.guardar('atajoCreado', '1');
    const id = b.dataset.id;
    if (id) {
      ventanaCita(id);
      citaProtegida = null;
      citaEsperandoAtajo = id;
      location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent(NOMBRE_ATAJO);
    } else cerrarVentana();
  },
  'cita-fuera': () => {
    const c = { id: uid(), libroId: '', fuente: { tipo: ajuste.leer('ultimaFuente') || 'pelicula', titulo: '', autor: '', donde: '', enlace: '' }, imagen: '', pagina: 0, comentario: '', texto: '', categoria: -1, fecha: ahora() };
    E.citas.push(c);
    BD.poner('citas', c);
    ventanaCita(c.id);
    setTimeout(() => $('#fuente-titulo')?.focus(), 60);
  },
  'filtro-fuente': b => { E.filtroCitas.fuente = b.dataset.fuente; pintarCitas(); },
  'nueva-cita': () => {
    const l = libroPorId(E.sel);
    if (!l) return;
    const c = citaNueva(l);
    E.citas.push(c);
    BD.poner('citas', c);
    ventanaCita(c.id, false, true);
  },
  'volver-cita': b => { ventanaCita(b.dataset.id); citaProtegida = null; },
  'marcar-cita': b => ventanaMarcar(b.dataset.id),
  'cat-cita': b => {
    const id = $('[data-accion="copiar-cita"]')?.dataset.id;
    const c = E.citas.find(x => x.id === id);
    if (!c) return;
    const n = +b.dataset.cat;
    c.categoria = c.categoria === n ? -1 : n;
    BD.poner('citas', c);
    $('#chips-cita').innerHTML = chipsCategoria(c.categoria);
  },
  'pedir-borrar-cita': b => {
    $('#zona-borrar-cita').innerHTML = `<button type="button" class="boton peligro" data-accion="borrar-cita" data-id="${b.dataset.id}">Sí, borrar</button>`;
  },
  'borrar-cita': async b => {
    await BD.borrar('citas', b.dataset.id);
    E.citas = E.citas.filter(c => c.id !== b.dataset.id);
    cerrarVentana();
    avisar('Cita borrada');
  },
  'pegar-cita': async () => {
    const area = $('#cita-texto');
    try {
      const t = (await navigator.clipboard.readText()).replace(/\s*\n\s*/g, ' ').replace(/(\p{Ll})- (\p{Ll})/gu, '$1$2').trim();
      if (!t) { avisar('No hay texto copiado'); return; }
      area.value = t;
      area.dispatchEvent(new Event('input', { bubbles: true }));
    } catch {
      avisar('Mantén el dedo en el cuadro de texto y elige «Pegar»');
      area.focus();
    }
  },
  'copiar-cita': async b => {
    const c = E.citas.find(x => x.id === b.dataset.id);
    const l = libroPorId(c.libroId);
    const texto = `“${c.texto}”\n— ${l?.titulo || ''}${l?.autores ? ', ' + l.autores : ''}${dondeCita(c) ? ' (' + dondeCita(c) + ')' : ''}`;
    try { await navigator.clipboard.writeText(texto); avisar('Cita copiada'); } catch { avisar('No se ha podido copiar'); }
  },
  categorias: () => ventanaCategorias(),
  'nueva-categoria': () => nuevaCategoria(),
  'preguntar-borrar-categoria': b => { categoriaABorrar = +b.dataset.cat; pintarListaCategorias(); },
  'no-borrar-categoria': () => { categoriaABorrar = null; pintarListaCategorias(); },
  'borrar-categoria': b => borrarCategoria(+b.dataset.cat),
  'abrir-nota-pagina': b => ventanaNotaPagina(b.dataset.id),
  'borrar-nota-pagina': async b => {
    const l = libroPorId(E.sel);
    if (!l) return;
    l.notasPagina = (l.notasPagina || []).filter(n => n.id !== b.dataset.id);
    await guardarLibro(l, true);
    cerrarVentana();
    avisar('Nota borrada');
  },

  exportar: async b => {
    const q = b.dataset.que;
    const base = 'MisLibros-' + hoyArchivo();
    if (q === 'json') {
      await entregarArchivo(base + '.json', JSON.stringify(crearCopia()), 'application/json');
      ajuste.guardar('ultimaCopia', ahora());
    } else if (q === 'html') await entregarArchivo(base + '.html', htmlLegible(), 'text/html');
    else if (q === 'csv') await entregarArchivo(base + '.csv', csvLibros(), 'text/csv');
    else if (q === 'palabras') await entregarArchivo(base + '-palabras.txt', Palabras.txtAnki(E.palabras), 'text/plain');
    else await entregarArchivo(base + '-citas.csv', csvCitas(), 'text/csv');
  },
};

async function ponerEtiquetas(texto) {
  const l = libroPorId(E.sel);
  if (!l) return;
  const existentes = todasLasEtiquetas();
  for (const trozo of String(texto).split(',')) {
    const e = limpiarEtiqueta(trozo);
    if (!e || l.etiquetas.some(t => t.toLowerCase() === e.toLowerCase())) continue;
    l.etiquetas.push(existentes.find(x => x.nombre.toLowerCase() === e.toLowerCase())?.nombre || e);
  }
  guardarLibro(l, true);
  pintarTodo();
  $('#nueva-etiqueta')?.focus();
}

document.addEventListener('click', e => {
  if (e.target.matches('[data-velo]')) { cerrarVentana(); return; }
  const b = e.target.closest('[data-accion]');
  if (!b || b.disabled) return;
  const f = acciones[b.dataset.accion];
  if (f) { e.preventDefault(); f(b, e); }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if ($('#ventanas').innerHTML) cerrarVentana();
    else if (E.sel && innerWidth < 920) { E.sel = null; pintarTodo(); }
  }
});

document.addEventListener('submit', async e => {
  const f = e.target.closest('[data-form]');
  if (!f) return;
  e.preventDefault();
  const tipo = f.dataset.form;
  if (tipo === 'etiqueta') ponerEtiquetas($('#nueva-etiqueta').value);
  if (tipo === 'isbn') {
    const isbn = Buscador.limpiar($('#isbn-manual').value);
    if (isbn.length !== 10 && isbn.length !== 13) { avisar('Un ISBN tiene 10 o 13 cifras'); return; }
    await pararEscaner();
    if ($('#lector')) $('#lector').hidden = true;
    buscarYAnadirIsbn(isbn);
  }
  if (tipo === 'titulo') buscarPorTitulo($('#consulta').value);
  if (tipo === 'titulo-isbn') buscarPorTitulo($('#titulo-isbn').value);
  if (tipo === 'nota-pagina') anadirNotaPagina();
  if (tipo === 'portadas') pintarPortadas($('#consulta-portada').value.trim(), '');
  if (tipo === 'tuit-titulo' && estadoTuits) {
    const q = $('#tuit-titulo').value.trim();
    if (!q) return;
    $('#tuit-titulo').value = '';
    estadoTuits.grupos.push({ q, como: Buscador.tipoDe(q).tipo === 'isbn' ? 'isbn' : 'manual', estado: 'buscando', res: [] });
    buscarCandidatos(true);
  }
  if (tipo === 'mano') {
    const titulo = $('#titulo-mano').value.trim();
    if (!titulo) return;
    const l = nuevoLibro({ titulo }, 'Cajón de sastre');
    await anadirLibro(l);
    E.sel = l.id;
    cerrarVentana();
    portadaAutomatica(l);
  }
});

// Campos de la ficha y buscadores
let temporizadorLista;
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'buscar-libros') { E.filtro.texto = t.value; pintarListaLibros(); return; }
  if (t.id === 'buscar-citas') { E.filtroCitas.texto = t.value; pintarListaCitas(); return; }
  if (t.dataset.catNombre !== undefined) {
    const k = categoria(+t.dataset.catNombre);
    k.nombre = t.value;
    BD.poner('categorias', k);
    clearTimeout(temporizadorLista);
    temporizadorLista = setTimeout(refrescarCategoriasFuera, 300);
    return;
  }
  if (t.dataset.catColor !== undefined) {
    const k = categoria(+t.dataset.catColor);
    k.colorHex = t.value.toUpperCase();
    BD.poner('categorias', k);
    return;
  }
  const campo = t.dataset.campo;
  if (!campo) return;
  const l = libroPorId(E.sel);
  if (!l) return;
  let v = t.value;
  if (t.dataset.tipo === 'numero') v = Math.max(0, parseInt(v, 10) || 0);
  if (t.dataset.tipo === 'decimal') { v = parseFloat(String(v).replace(',', '.')); v = isFinite(v) ? Math.min(100, Math.max(0, Math.round(v * 10) / 10)) : 0; }
  if (t.dataset.tipo === 'fecha') v = deFechaInput(v);
  const anterior = l[campo];
  l[campo] = v;
  if ((campo === 'paginaActual' || campo === 'porcentajeActual') && window.Extras) Extras.anotarAvance(l, campo, anterior);
  if (campo === 'porcentajeActual') {
    l.fechaProgreso = ahora();
    $$('[data-campo="porcentajeActual"]').forEach(x => { if (x !== t) x.value = x.type === 'range' ? Math.round(v) : String(v).replace('.', ','); });
    const ap = $('#pagina-aprox');
    if (ap && l.paginas) ap.textContent = `≈ pág. ${Math.round(v / 100 * l.paginas)} de ${l.paginas}`;
    const a = $('#actualizado');
    if (a) a.textContent = 'Actualizado ahora';
  }
  if (campo === 'paginaActual') {
    l.fechaProgreso = ahora();
    $$('[data-campo="paginaActual"]').forEach(x => { if (x !== t) x.value = v; });
    const p = $('#porcentaje');
    if (p && l.paginas) p.textContent = Math.min(100, Math.round(v / l.paginas * 100)) + ' %';
    const a = $('#actualizado');
    if (a) a.textContent = 'Actualizado ahora';
  }
  guardarLibro(l);
  clearTimeout(temporizadorLista);
  temporizadorLista = setTimeout(pintarListaLibros, 300);
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'filtro-estado') { E.filtro.estado = t.value || null; pintarColumna(); return; }
  if (t.id === 'filtro-etiqueta') { E.filtro.etiqueta = t.value; pintarColumna(); return; }
  if (t.id === 'orden-libros') { ajuste.guardar('ordenLibros', t.value); ajuste.guardar('ordenInvertido', '0'); pintarColumna(); return; }
  if (t.id === 'agrupar-libros') { ajuste.guardar('agruparLibros', t.value); pintarColumna(); return; }
  if (t.dataset.repintar) { pintarFicha(); return; }
  if (t.dataset.catColor !== undefined || t.dataset.catNombre !== undefined) return;
  if ((t.dataset.campo === 'titulo' || t.dataset.campo === 'autores') && E.sel) {
    const l = libroPorId(E.sel);
    if (l && (!l.portada || l.portadaAuto)) portadaAutomatica(l);
    return;
  }
  if (t.dataset.tuit !== undefined && estadoTuits) {
    const g = estadoTuits.grupos[+t.dataset.tuit];
    if (!g) return;
    if (+t.dataset.i < 0) g.pendMarcado = t.checked;
    else if (g.res[+t.dataset.i]) g.res[+t.dataset.i]._marcado = t.checked;
    pintarGruposTuits();
    return;
  }
  const archivo = t.dataset.archivo;
  if (!archivo || !t.files?.length) return;
  const archivos = [...t.files];
  t.value = '';
  if (archivo === 'portada') {
    const l = libroPorId(E.sel);
    l.portada = await comprimirImagen(archivos[0], 700, 0.85);
    delete l.portadaAuto;
    delete l.buscarPortada;
    guardarLibro(l, true);
    if ($('#lista-portadas')) cerrarVentana();
    pintarTodo();
  }
  if (archivo === 'cita' && window.Extras?.iaActiva() && !sinConexion()) {
    const l = libroPorId(E.sel);
    if (l) Extras.citasDesdeFotos(l, [...archivos]);
    return;
  }
  if (archivo === 'cita') {
    const l = libroPorId(E.sel);
    avisar(archivos.length > 1 ? `Preparando ${archivos.length} fotos…` : 'Preparando la foto…');
    let ultima = null;
    for (const a of archivos) {
      try {
        const c = citaNueva(l, await comprimirImagen(a, 2200, 0.85));
        E.citas.push(c);
        await BD.poner('citas', c);
        ultima = c;
      } catch { avisar('Una de las fotos no se ha podido leer'); }
    }
    pintarTodo();
    if (ultima && archivos.length === 1) ventanaCita(ultima.id, true);
  }
  if (archivo === 'captura') {
    const destino = $('#destino')?.value || 'Cajón de sastre';
    const p = $('#progreso-pegado');
    if (p) p.innerHTML = '<div><span class="cargando"></span><span>Leyendo la captura… (la primera vez tarda un poco)</span></div>';
    try {
      const texto = await leerCaptura(archivos[0]);
      if (!texto.trim()) { if (p) p.innerHTML = ''; avisar('No he podido leer texto en la captura'); return; }
      ventanaTuits({ texto, destino, captura: true });
    } catch (err) {
      if (p) p.innerHTML = '';
      avisar(err.message === 'sin-libreria' ? 'El lector de texto necesita conexión la primera vez' : 'No he podido leer la captura');
    }
    return;
  }
  if (archivo === 'codigo') {
    estadoEscaner('<span class="cargando"></span> Buscando el código en la foto…');
    try {
      const codigo = await leerCodigoDeFoto(archivos[0]);
      if (!codigo) {
        estadoEscaner('No he encontrado un código de barras en esa foto. Hazla con el código recto, bien iluminado y ocupando buena parte de la foto.');
        return;
      }
      await pararEscaner();
      if ($('#lector')) $('#lector').hidden = true;
      alLeerCodigo(codigo);
    } catch {
      estadoEscaner('No se ha podido cargar el lector de códigos (la primera vez necesita conexión). Escribe el ISBN aquí debajo.');
    }
  }
  if (archivo === 'copia') {
    const salida = $('#resultado-importar');
    try {
      const n = await restaurarCopia(await archivos[0].text());
      salida.textContent = n ? (n === 1 ? 'Recuperado 1 libro.' : `Recuperados ${n} libros.`) : 'No había libros nuevos: ya los tenías todos.';
      pintarColumna();
    } catch {
      salida.textContent = 'Ese archivo no es una copia de Mis Libros.';
    }
  }
});

// =====================================================================
//   ARRANQUE
// =====================================================================
function aplicarLetra() { document.documentElement.dataset.letra = ajuste.leer('letra', 'sans') === 'serif' ? 'serif' : 'sans'; }
aplicarLetra();

async function arrancar() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo sin conexión */ });
  }
  const persistente = await BD.abrir();
  try { await navigator.storage?.persist?.(); } catch { /* el navegador decide */ }
  [E.libros, E.citas, E.categorias, E.palabras, E.colecciones] = await Promise.all([BD.todos('libros'), BD.todos('citas'), BD.todos('categorias'), BD.todos('palabras'), BD.todos('colecciones').catch(() => [])]);
  E.papelera = await BD.todos('papelera').catch(() => []);
  window.Mas?.purgarPapelera();
  for (const c of CATEGORIAS_INICIALES) {
    if (!E.categorias.some(k => k.orden === c.orden)) { E.categorias.push({ ...c }); await BD.ponerCrudo('categorias', { ...c }); }
  }
  for (const c of E.citas.filter(citaVacia)) await BD.borrar('citas', c.id); // citas en blanco que quedaron sueltas
  E.citas = E.citas.filter(c => !citaVacia(c));
  const porRevisar = E.libros.filter(l => l.estado === 'Por revisar');
  for (const l of porRevisar) l.estado = 'Cajón de sastre';
  if (porRevisar.length) await BD.ponerVarios('libros', porRevisar);
  E.libros.sort((a, b) => String(b.fechaAlta).localeCompare(String(a.fechaAlta)));
  if (innerWidth >= 920 && E.libros.length) E.sel = E.libros[0].id;
  pintarTodo();
  pintarEstadoRed();
  addEventListener('online', () => { pintarEstadoRed(); setTimeout(() => completarPendientes(), 1500); });
  addEventListener('offline', pintarEstadoRed);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') completarPendientes(); });
  setTimeout(() => completarPendientes(), 2000);
  window.Sync?.arrancar();
  // Llegada desde el marcador del ordenador: ?pegar=<dirección>
  const llegado = new URLSearchParams(location.search).get('pegar');
  if (llegado) {
    history.replaceState(null, '', location.pathname);
    ventanaAnadir('pegar');
    setTimeout(() => {
      const area = $('#pegado');
      if (area) { area.value = llegado; procesarPegado(); }
    }, 150);
  }
  window.Mas?.aplicarDictadoURL();
  window.Extras?.aplicarAvanceURL();
  if (!persistente) avisar('Este navegador no deja guardar datos (¿modo privado?). Lo que añadas se perderá al cerrar.');
}
arrancar();
addEventListener('resize', () => { const b = $('.barra'); if (b) document.documentElement.style.setProperty('--alto-barra', b.offsetHeight + 'px'); });
