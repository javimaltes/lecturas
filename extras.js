/* Mis Libros: apartados extra.
   - Ulysses: exportar un libro a Markdown.
   - Diario de lectura: ritmo y fecha estimada de fin.
   - Una cita al día.
   - Buscar en todo.
   - Personajes, notas por capítulo y relecturas.
   - Avance con Siri (?avance=120).
   - Cita como imagen.
   - Buscar en bibliotecas y librerías.
   - Libros parecidos y sagas. */
const Extras = (() => {
  const sinAcentos = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const hoyClave = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const deClave = k => { const [a, m, d] = k.split('-').map(Number); return new Date(a, m - 1, d); };
  const diasEntre = (a, b) => Math.round((deClave(b) - deClave(a)) / 86400000);
  const sumarDias = (k, n) => { const d = deClave(k); d.setDate(d.getDate() + n); return hoyClave(d); };
  const fechaLarga = d => d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
  const nCampos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

  // =====================================================================
  //   Diario de lectura
  // =====================================================================
  /** Se llama cada vez que cambias la página o el porcentaje. Guarda cómo acabó cada día. */
  function anotarAvance(l, campo, anterior) {
    const conPaginas = l.paginas > 0;
    const p = l.avanceEn === 'porcentaje' ? (conPaginas ? Math.round((l.porcentajeActual || 0) / 100 * l.paginas) : null) : (l.paginaActual || 0);
    const c = l.avanceEn === 'porcentaje' ? (l.porcentajeActual || 0) : (conPaginas ? Math.round((l.paginaActual || 0) / l.paginas * 1000) / 10 : null);
    const hoy = hoyClave();
    l.diario ||= [];
    if (!l.diario.length && anterior > 0) {
      // punto de partida: dónde ibas antes de empezar a apuntar
      const pa = campo === 'paginaActual' ? anterior : (conPaginas ? Math.round(anterior / 100 * l.paginas) : null);
      const ca = campo === 'porcentajeActual' ? anterior : (conPaginas ? Math.round(anterior / l.paginas * 1000) / 10 : null);
      l.diario.push({ d: sumarDias(hoy, -1), p: pa, c: ca, base: true });
    }
    const ultimo = l.diario[l.diario.length - 1];
    if (ultimo && ultimo.d === hoy) Object.assign(ultimo, { p, c });
    else l.diario.push({ d: hoy, p, c });
    if (l.diario.length > 500) l.diario = l.diario.slice(-500);
  }

  /** Ritmo de los últimos 14 días y cuándo lo acabarías. */
  function ritmo(l) {
    const dia = l.diario || [];
    if (dia.length < 2) return null;
    const usarPaginas = l.avanceEn !== 'porcentaje' || l.paginas > 0;
    const val = e => (usarPaginas ? e.p : e.c);
    const hoy = hoyClave();
    const inicio = sumarDias(hoy, -14);
    const previas = dia.filter(e => e.d < inicio);
    const base = previas.length ? previas[previas.length - 1] : dia[0];
    const ultimo = dia[dia.length - 1];
    if (val(base) == null || val(ultimo) == null) return null;
    const avance = val(ultimo) - val(base);
    const dias = Math.max(1, diasEntre(base.d, hoy));
    const porDia = avance / dias;
    // barras: lo leído cada uno de los últimos 14 días
    const barras = [];
    for (let i = 13; i >= 0; i--) {
      const d = sumarDias(hoy, -i);
      const e = dia.find(x => x.d === d);
      const antes = [...dia].reverse().find(x => x.d < d);
      barras.push({ d, n: e && antes && val(e) != null && val(antes) != null ? Math.max(0, val(e) - val(antes)) : 0 });
    }
    const total = usarPaginas ? l.paginas : 100;
    let fin = null;
    if (porDia > 0 && total && val(ultimo) < total && l.estado === 'Leyendo') {
      const faltan = Math.ceil((total - val(ultimo)) / porDia);
      if (faltan < 3650) fin = sumarDias(hoy, faltan);
    }
    return { porDia, unidad: usarPaginas ? 'páginas' : '%', barras, fin, dias };
  }

  function lineaSesiones(l) {
    const d = datosSesiones(l);
    if (!d) return '';
    const vel = d.porHora ? (d.unidad === 'p' ? `unas ${Math.round(d.porHora)} páginas por hora` : `un ${String(Math.round(d.porHora * 10) / 10).replace('.', ',')} % por hora`) : '';
    return `<p class="linea-sesiones">${[
      d.quincena ? `<b>${textoMin(d.quincena)}</b> leyendo en las últimas dos semanas` : `<b>${textoMin(d.total)}</b> leyendo en total`,
      vel, d.falta ? `te quedan unas <b>${textoMin(d.falta)}</b>` : '',
    ].filter(Boolean).join(' · ')}</p>`;
  }
  function ritmoHTML(l) {
    return `${sesionHTML(l)}${ritmoSinSesion(l)}${lineaSesiones(l)}`;
  }
  function ritmoSinSesion(l) {
    const r = ritmo(l);
    if (!r) return l.estado === 'Leyendo' && !(l.sesiones || []).length ? `<p class="nota-pequena">Cada vez que cambies por dónde vas, la app apunta lo que has leído ese día y te dirá tu ritmo y cuándo lo acabarás. Con «Empiezo a leer» sabrá también cuánto tiempo lees.</p>` : '';
    const max = Math.max(1, ...r.barras.map(b => b.n));
    const cifra = r.unidad === '%' ? String(Math.round(r.porDia * 10) / 10).replace('.', ',') + ' % al día' : (r.porDia >= 1 ? `${Math.round(r.porDia)} páginas al día` : 'menos de una página al día');
    return `<div class="ritmo">
      <div class="barras-ritmo" aria-hidden="true">${r.barras.map(b => `<i style="height:${Math.max(2, Math.round(b.n / max * 100))}%" class="${b.n ? 'con' : ''}" title="${b.d}: ${b.n}"></i>`).join('')}</div>
      <p><b>${cifra}</b> <span class="nota-pequena">${Math.min(r.dias, 14) === 1 ? 'en el último día' : `de media en los últimos ${Math.min(r.dias, 14)} días`}</span>${r.fin ? `<br>A este ritmo lo acabas hacia el <b>${fechaLarga(deClave(r.fin))}</b>.` : ''}</p>
    </div>`;
  }

  // =====================================================================
  //   Sesiones de lectura (cronómetro)
  // =====================================================================
  const minutosDesde = iso => Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  const textoMin = m => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}`);
  const valorActual = l => (l.avanceEn === 'porcentaje' ? (l.porcentajeActual || 0) : (l.paginaActual || 0));
  const sesionAbierta = () => E.libros.find(l => l.sesion?.inicio);

  async function empezarSesion(l) {
    const otra = sesionAbierta();
    if (otra && otra.id !== l.id) { avisar(`Ya estás leyendo «${otra.titulo}»: termina esa sesión antes`); return; }
    l.sesion = { inicio: ahora(), desde: valorActual(l), unidad: l.avanceEn === 'porcentaje' ? '%' : 'p' };
    if (l.estado !== 'Leyendo') { l.estado = 'Leyendo'; l.fechaInicio ||= ahora(); }
    await guardarLibro(l, true);
    pintarTodo();
  }
  function ventanaFinSesion(l) {
    const s = l.sesion;
    if (!s) return;
    const min = minutosDesde(s.inicio);
    const pct = l.avanceEn === 'porcentaje';
    abrirVentana({
      titulo: 'Fin de la sesión',
      cuerpo: `<p class="ayuda" style="margin:0">«${esc(l.titulo)}», desde las ${new Date(s.inicio).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</p>
        ${min > 240 ? '<div class="consejo"><p>Son más de 4 horas: ¿se te olvidó pararla? Corrige los minutos si hace falta.</p></div>' : ''}
        <div class="etiqueta-campo" style="flex-direction:row;align-items:center;gap:10px;flex-wrap:wrap">${pct ? 'Voy por el' : 'Voy por la página'}${campoPagina({ id: 'fin-valor', valor: valorActual(l), decimal: pct, attrs: pct ? 'max="100"' : (l.paginas ? `max="${l.paginas}"` : ''), etiqueta: pct ? 'Porcentaje' : 'Página' })}${pct ? '<span>%</span>' : ''}</div>
        <label class="etiqueta-campo" style="flex-direction:row;align-items:center;gap:10px">Minutos leyendo<input class="campo" id="fin-min" type="number" min="1" inputmode="numeric" value="${Math.max(1, min)}" style="width:96px"></label>`,
      pie: `<button type="button" class="boton plano peligro" data-accion="descartar-sesion" data-libro="${l.id}">Descartar</button><span class="espacio"></span>
        <button type="button" class="boton principal" data-accion="guardar-sesion" data-libro="${l.id}">Guardar</button>`,
    });
    setTimeout(() => { const i = $('#fin-valor'); i?.focus(); i?.select?.(); }, 80);
  }
  async function guardarSesion(l) {
    const s = l.sesion;
    if (!s) { cerrarVentana(); return; }
    const pct = l.avanceEn === 'porcentaje';
    let v = parseFloat(String($('#fin-valor').value).replace(',', '.'));
    if (!isFinite(v)) v = valorActual(l);
    v = pct ? Math.min(100, Math.max(0, Math.round(v * 10) / 10)) : Math.max(0, Math.round(l.paginas ? Math.min(v, l.paginas) : v));
    const min = Math.max(1, parseInt($('#fin-min').value, 10) || minutosDesde(s.inicio));
    const campo = pct ? 'porcentajeActual' : 'paginaActual';
    const anterior = l[campo] || 0;
    l[campo] = v;
    anotarAvance(l, campo, anterior);
    l.fechaProgreso = ahora();
    l.sesiones ||= [];
    l.sesiones.push({ id: uid(), inicio: s.inicio, fin: ahora(), min, desde: s.desde, hasta: v, unidad: pct ? '%' : 'p' });
    if (l.sesiones.length > 1000) l.sesiones = l.sesiones.slice(-1000);
    delete l.sesion;
    await guardarLibro(l, true);
    cerrarVentana();
    const avance = v - (s.desde || 0);
    avisar(`${textoMin(min)}${avance > 0 ? (pct ? `, ${String(Math.round(avance * 10) / 10).replace('.', ',')} %` : `, ${avance} páginas`) : ''}. Apuntado.`);
  }
  /** Botón para empezar o, si estás leyendo, el cronómetro y «Termino». */
  function sesionHTML(l) {
    if (l.sesion?.inicio) {
      return `<div class="sesion-activa"><span class="crono" data-crono="${esc(l.sesion.inicio)}">⏱ ${textoMin(minutosDesde(l.sesion.inicio))}</span>
        <span class="nota-pequena">leyendo ahora</span><span class="espacio"></span>
        <button type="button" class="boton principal" data-accion="terminar-sesion" data-libro="${l.id}">Termino</button></div>`;
    }
    if (l.estado !== 'Leyendo' && l.estado !== 'Quiero leerlo') return '';
    return `<button type="button" class="boton" data-accion="empezar-sesion" data-libro="${l.id}" style="align-self:flex-start">▶ Empiezo a leer</button>`;
  }
  /** Banda arriba de la lista mientras hay una sesión en marcha. */
  function bandaSesion() {
    const l = sesionAbierta();
    if (!l) return '';
    return `<div class="sesion-activa banda"><span class="crono" data-crono="${esc(l.sesion.inicio)}">⏱ ${textoMin(minutosDesde(l.sesion.inicio))}</span>
      <button type="button" class="enlace-libro" data-accion="ir-a-libro" data-id="${l.id}">${esc(l.titulo)}</button><span class="espacio"></span>
      <button type="button" class="boton principal" data-accion="terminar-sesion" data-libro="${l.id}">Termino</button></div>`;
  }
  /** Tiempo leído, velocidad y lo que falta, con las sesiones. */
  function datosSesiones(l) {
    const ss = l.sesiones || [];
    if (!ss.length) return null;
    const hace14 = Date.now() - 14 * 86400000;
    const recientes = ss.filter(x => new Date(x.fin) > hace14);
    const total = ss.reduce((n, x) => n + x.min, 0);
    const conAvance = ss.filter(x => x.hasta > x.desde && x.min >= 3);
    const enPaginas = conAvance.filter(x => x.unidad === 'p');
    const enPct = conAvance.filter(x => x.unidad === '%');
    let porHora = null, unidad = 'p';
    if (enPaginas.length) porHora = enPaginas.reduce((n, x) => n + x.hasta - x.desde, 0) / (enPaginas.reduce((n, x) => n + x.min, 0) / 60);
    else if (enPct.length) { porHora = enPct.reduce((n, x) => n + x.hasta - x.desde, 0) / (enPct.reduce((n, x) => n + x.min, 0) / 60); unidad = '%'; }
    let falta = null;
    if (porHora > 0 && l.estado === 'Leyendo') {
      const quedan = unidad === 'p' ? (l.paginas ? l.paginas - (l.avanceEn === 'porcentaje' ? (l.porcentajeActual || 0) / 100 * l.paginas : (l.paginaActual || 0)) : null)
        : 100 - (l.avanceEn === 'porcentaje' ? (l.porcentajeActual || 0) : (l.paginas ? (l.paginaActual || 0) / l.paginas * 100 : 0));
      if (quedan > 0) falta = Math.round(quedan / porHora * 60);
    }
    return { total, quincena: recientes.reduce((n, x) => n + x.min, 0), porHora, unidad, falta, n: ss.length };
  }
  setInterval(() => { document.querySelectorAll('[data-crono]').forEach(e => { e.textContent = '⏱ ' + textoMin(minutosDesde(e.dataset.crono)); }); }, 20000);

  // =====================================================================
  //   Recordatorio de devolución (calendario)
  // =====================================================================
  function icsDevolucion(l) {
    const d = deClave(aFechaInput(l.fechaDevolucion)); // el día que pusiste, sin líos de husos horarios
    const f = x => `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, '0')}${String(x.getDate()).padStart(2, '0')}`;
    const sig = new Date(d); sig.setDate(sig.getDate() + 1);
    const de = l.procedencia === 'Biblioteca' ? (l.lugar ? ' a ' + l.lugar : ' a la biblioteca') : (l.lugar ? ' a ' + l.lugar : '');
    const escIcs = t => String(t).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mis Libros//ES', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
      `UID:${l.id}-devolver@mislibros`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')}`,
      `DTSTART;VALUE=DATE:${f(d)}`, `DTEND;VALUE=DATE:${f(sig)}`,
      `SUMMARY:${escIcs('Devolver «' + l.titulo + '»' + de)}`,
      `DESCRIPTION:${escIcs([l.autores, 'Recordatorio de Mis Libros'].filter(Boolean).join('. '))}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escIcs('Mañana: devolver «' + l.titulo + '»')}`, 'TRIGGER:-PT15H', 'END:VALARM',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escIcs('Hoy: devolver «' + l.titulo + '»')}`, 'TRIGGER:PT9H', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n';
  }
  function botonCalendario(l) {
    if (l.procedencia === 'Mío' || !l.fechaDevolucion) return '';
    return `<div class="mas-apartados"><button type="button" class="boton" data-accion="calendario-devolver" data-libro="${l.id}">📅 Añadir al calendario</button>
      <span class="nota-pequena">Aviso el día antes por la tarde y el mismo día por la mañana.</span></div>`;
  }
  async function anadirCalendario(l) {
    const ics = icsDevolucion(l);
    const nombre = `Devolver ${nombreArchivo(l)}.ics`;
    if (/iPhone|iPad/i.test(navigator.userAgent)) {
      // En el iPhone, abrir el evento directamente hace que Calendario ofrezca «Añadir»
      location.href = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(ics);
      return;
    }
    await entregarArchivo(nombre, ics, 'text/calendar');
    avisar('Abre el archivo descargado para añadirlo a tu calendario');
  }

  // =====================================================================
  //   Una cita al día
  // =====================================================================
  function hash(t) { let h = 2166136261; for (const ch of t) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function citaDelDia() {
    const hoy = hoyClave();
    if (ajuste.leer('citaDiaOculta') === hoy) return '';
    const todas = E.citas.filter(c => (c.texto || '').trim().length > 15);
    if (!todas.length) return '';
    const viejas = todas.filter(c => (Date.now() - new Date(c.fecha)) > 3 * 86400000);
    const grupo = viejas.length ? viejas : todas;
    const salto = ajuste.leer('citaDiaDia') === hoy ? +ajuste.leer('citaDiaSalto') || 0 : 0;
    const c = [...grupo].sort((a, b) => a.id.localeCompare(b.id))[(hash(hoy) + salto) % grupo.length];
    const l = libroPorId(c.libroId);
    return `<div class="cita-dia">
      <p class="cita-dia-cab">De tus subrayados<span class="espacio"></span>
        ${grupo.length > 1 ? `<button type="button" class="boton plano" data-accion="otra-cita-dia">Otra</button>` : ''}
        <button type="button" class="boton plano icono-solo" data-accion="ocultar-cita-dia" aria-label="Ocultar hasta mañana" title="Ocultar hasta mañana">${icono('x')}</button></p>
      <button type="button" class="cita-dia-texto" data-accion="abrir-cita" data-id="${c.id}"><blockquote>${esc(c.texto.length > 320 ? c.texto.slice(0, 320) + '…' : c.texto)}</blockquote>
        <span class="pie">${esc(origenCita(c, { conAutor: true }))}</span></button>
    </div>`;
  }

  // =====================================================================
  //   Buscar en todo
  // =====================================================================
  function ventanaBuscarTodo() {
    abrirVentana({
      titulo: 'Buscar en todo',
      cuerpo: `<div class="caja-busqueda">${icono('buscar')}<input id="buscar-todo" class="campo" type="search" placeholder="Libros, citas, notas, palabras, personajes…" autocomplete="off" enterkeyhint="search"></div>
        <div id="resultados-todo"><p class="ayuda">Busca a la vez en tus libros, citas, notas (también por página y capítulo), personajes, palabras y lo que te sugieren.</p></div>`,
    });
    const i = $('#buscar-todo');
    let t;
    i.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => pintarBuscarTodo(i.value), 150); });
    setTimeout(() => i.focus(), 60);
  }
  function resaltar(texto, q, largo = 160) {
    const s = String(texto || '');
    const n = sinAcentos(s);
    const pos = n.indexOf(q);
    if (pos < 0) return esc(s.length > largo ? s.slice(0, largo) + '…' : s);
    const ini = Math.max(0, pos - 60);
    const fin = Math.min(s.length, pos + q.length + 90);
    return (ini ? '…' : '') + esc(s.slice(ini, pos)) + '<mark>' + esc(s.slice(pos, pos + q.length)) + '</mark>' + esc(s.slice(pos + q.length, fin)) + (fin < s.length ? '…' : '');
  }
  function pintarBuscarTodo(bruto) {
    const c = $('#resultados-todo');
    if (!c) return;
    const q = sinAcentos(bruto.trim());
    if (q.length < 2) { c.innerHTML = '<p class="ayuda">Escribe al menos dos letras.</p>'; return; }
    const tiene = v => sinAcentos(v).includes(q);
    const grupos = [];
    const fila = (accion, attrs, titulo, texto, pie) => `<button type="button" class="resultado-todo" data-accion="${accion}" ${attrs}><b>${titulo}</b>${texto ? `<span>${texto}</span>` : ''}${pie ? `<small>${esc(pie)}</small>` : ''}</button>`;
    const libros = E.libros.filter(l => [l.titulo, l.autores, l.editorial, (l.etiquetas || []).join(' '), l.serie].some(tiene));
    if (libros.length) grupos.push(['Libros', libros.map(l => fila('ir-a-libro', `data-id="${l.id}"`, resaltar(l.titulo, q), resaltar(l.autores, q), l.estado))]);
    const citas = E.citas.filter(x => [x.texto, x.comentario, x.fuente?.titulo, x.fuente?.autor, ...(x.hilo || []).map(h => h.texto)].some(tiene));
    if (citas.length) grupos.push(['Citas', citas.map(x => { const enHilo = (x.hilo || []).find(h => tiene(h.texto)); const t = tiene(x.texto) ? x.texto : tiene(x.comentario) ? x.comentario : enHilo ? enHilo.texto : x.texto; return fila('abrir-cita', `data-id="${x.id}"`, '“' + resaltar(t, q) + '”', '', origenCita(x)); })]);
    const notas = [];
    for (const l of E.libros) {
      if (tiene(l.notas)) notas.push(fila('ir-a-libro', `data-id="${l.id}"`, resaltar(l.notas, q), '', l.titulo + ', mis notas'));
      for (const n of l.notasPagina || []) if (tiene(n.texto)) notas.push(fila('ir-a-libro', `data-id="${l.id}"`, resaltar(n.texto, q), '', l.titulo + (n.pagina ? ', p. ' + n.pagina : '')));
      for (const n of l.capitulos || []) if (tiene(n.texto) || tiene(n.capitulo)) notas.push(fila('abrir-elemento', `data-lista="capitulos" data-libro="${l.id}" data-id="${n.id}"`, resaltar(n.texto || n.capitulo, q), '', l.titulo + ', capítulo ' + n.capitulo));
      for (const n of l.lecturas || []) if (tiene(n.nota)) notas.push(fila('abrir-elemento', `data-lista="lecturas" data-libro="${l.id}" data-id="${n.id}"`, resaltar(n.nota, q), '', l.titulo + ', lectura anterior'));
    }
    if (notas.length) grupos.push(['Notas', notas]);
    const personajes = E.libros.flatMap(l => (l.personajes || []).filter(x => tiene(x.nombre) || tiene(x.quien)).map(x => fila('abrir-elemento', `data-lista="personajes" data-libro="${l.id}" data-id="${x.id}"`, resaltar(x.nombre, q), resaltar(x.quien, q), l.titulo)));
    if (personajes.length) grupos.push(['Personajes', personajes]);
    const palabras = E.palabras.filter(p => [p.palabra, (p.traducciones || []).join(' '), p.miDefinicion, p.frase, p.nota].some(tiene));
    if (palabras.length) grupos.push(['Palabras', palabras.map(p => fila('ver-palabra', `data-id="${p.id}"`, resaltar(p.palabra, q), resaltar((p.traducciones || []).join(', ') || p.miDefinicion || p.definiciones?.[0]?.texto || '', q), libroPorId(p.libroId)?.titulo || ''))]);
    const sug = E.libros.flatMap(l => (l.sugerencias || []).filter(x => [x.titulo, x.autor, x.nota].some(tiene)).map(x => fila('abrir-sugerencia', `data-libro="${l.id}" data-id="${x.id}"`, tipoSugerencia(x.tipo).e + ' ' + resaltar(x.titulo, q), resaltar(x.autor || x.nota, q), l.titulo)));
    if (sug.length) grupos.push(['Me sugiere', sug]);
    c.innerHTML = grupos.length
      ? grupos.map(([g, filas]) => `<h4 class="grupo-todo">${g} <span class="nota-pequena">${filas.length}</span></h4><div class="resultados">${filas.slice(0, 12).join('')}</div>${filas.length > 12 ? `<p class="nota-pequena">y ${filas.length - 12} más; afina la búsqueda.</p>` : ''}`).join('')
      : `<p class="ayuda">Nada contiene «${esc(bruto.trim())}».</p>`;
  }

  // =====================================================================
  //   Personajes, notas por capítulo y lecturas anteriores (listas editables)
  // =====================================================================
  const numCap = t => { const m = String(t || '').match(/\d+/); return m ? +m[0] : 1e6; };
  const LISTAS = {
    personajes: {
      titulo: 'Personajes', nuevo: 'Nuevo personaje', boton: 'Personajes', icono: '👤',
      campos: [
        { k: 'nombre', etq: 'Nombre', tipo: 'texto', req: true, ph: 'Hans Castorp' },
        { k: 'quien', etq: 'Quién es', tipo: 'area', ph: 'Joven ingeniero de Hamburgo que va a visitar a su primo…' },
        { k: 'pagina', etq: 'Aparece por primera vez en la página', tipo: 'pagina' },
      ],
      orden: (a, b) => (a.pagina || 1e9) - (b.pagina || 1e9) || sinAcentos(a.nombre).localeCompare(sinAcentos(b.nombre)),
      fila: x => `<span class="pag">${x.pagina ? 'p. ' + x.pagina : ''}</span><span><b>${esc(x.nombre)}</b>${x.quien ? `<br>${esc(x.quien)}` : ''}</span>`,
    },
    capitulos: {
      titulo: 'Notas por capítulo', nuevo: 'Nota de capítulo', boton: 'Notas por capítulo', icono: '📑',
      campos: [
        { k: 'capitulo', etq: 'Capítulo', tipo: 'texto', req: true, ph: '3, o su título' },
        { k: 'texto', etq: 'Qué pasa, qué te ha parecido', tipo: 'area', ph: 'Un resumen corto para retomarlo si lo dejas' },
      ],
      orden: (a, b) => numCap(a.capitulo) - numCap(b.capitulo) || String(a.fecha).localeCompare(String(b.fecha)),
      fila: x => `<span class="pag">${esc(/^\d+$/.test(String(x.capitulo).trim()) ? 'cap. ' + x.capitulo : '')}</span><span>${/^\d+$/.test(String(x.capitulo).trim()) ? '' : `<b>${esc(x.capitulo)}</b><br>`}${esc(x.texto)}</span>`,
    },
    lecturas: {
      titulo: 'Lecturas anteriores', nuevo: 'Lectura anterior', boton: 'Lecturas anteriores', icono: '🔁',
      campos: [
        { k: 'inicio', etq: 'Empezado', tipo: 'fecha' },
        { k: 'fin', etq: 'Terminado', tipo: 'fecha' },
        { k: 'nota', etq: 'Cómo fue esa lectura', tipo: 'area', ph: 'Lo leí en el instituto; me pareció…' },
      ],
      orden: (a, b) => String(a.inicio || a.fin || '').localeCompare(String(b.inicio || b.fin || '')),
      fila: x => `<span class="pag">${x.fin ? new Date(x.fin).getFullYear() : x.inicio ? new Date(x.inicio).getFullYear() : ''}</span><span>${esc([x.inicio ? fechaCorta(x.inicio) : '', x.fin ? fechaCorta(x.fin) : ''].filter(Boolean).join(' – ') || 'Sin fechas')}${x.nota ? `<br>${esc(x.nota)}` : ''}</span>`,
    },
  };
  function seccionLista(l, k) {
    const cfg = LISTAS[k];
    const lista = [...(l[k] || [])].sort(cfg.orden);
    if (!lista.length) return '';
    return `<section class="seccion">
      <h2>${cfg.titulo} <span class="espacio"></span><span style="text-transform:none;letter-spacing:0;font-weight:400">${lista.length}</span></h2>
      <div class="notas-pagina">${lista.map(x => `<button type="button" class="nota-pagina" data-accion="abrir-elemento" data-lista="${k}" data-libro="${l.id}" data-id="${x.id}">${cfg.fila(x)}</button>`).join('')}</div>
      <button type="button" class="boton" data-accion="nuevo-elemento" data-lista="${k}" data-libro="${l.id}" style="align-self:flex-start">${icono('mas')} Añadir</button>
    </section>`;
  }
  /** Personajes y capítulos (si los hay) y una fila para añadir los apartados vacíos. */
  function seccionesExtra(l) {
    const vacias = ['personajes', 'capitulos'].filter(k => !(l[k] || []).length);
    return `${seccionLista(l, 'personajes')}${seccionLista(l, 'capitulos')}
      ${vacias.length ? `<div class="mas-apartados"><span class="nota-pequena">Añadir a este libro:</span>${vacias.map(k => `<button type="button" class="boton" data-accion="nuevo-elemento" data-lista="${k}" data-libro="${l.id}">${LISTAS[k].icono} ${LISTAS[k].boton}</button>`).join('')}</div>` : ''}`;
  }
  /** Debajo del estado: lecturas anteriores y el botón para releer. */
  function relecturasHTML(l) {
    const n = (l.lecturas || []).length;
    const puedeReleer = l.estado === 'Leído' || l.estado === 'Abandonado';
    if (!n && !puedeReleer) return '';
    return `${seccionLista(l, 'lecturas')}
      ${puedeReleer || !n ? `<div class="mas-apartados">
        ${puedeReleer ? `<button type="button" class="boton" data-accion="releer" data-libro="${l.id}">🔁 Volver a leerlo</button>` : ''}
        ${!n ? `<button type="button" class="boton plano" data-accion="nuevo-elemento" data-lista="lecturas" data-libro="${l.id}">Apuntar una lectura anterior</button>` : ''}
        ${n ? `<span class="nota-pequena">Lo has leído ${n + (l.estado === 'Leído' ? 1 : 0)} veces.</span>` : ''}
      </div>` : ''}`;
  }

  let elementoEditado = null;
  function ventanaElemento(k, libroId, id) {
    const cfg = LISTAS[k];
    const l = libroPorId(libroId);
    if (!cfg || !l) return;
    const existente = (l[k] || []).find(x => x.id === id);
    const x = existente ? { ...existente } : { id: uid(), fecha: ahora(), ...(k === 'personajes' ? { pagina: l.avanceEn === 'porcentaje' ? 0 : (l.paginaActual || 0) } : {}) };
    elementoEditado = { k, libroId, x, nuevo: !existente };
    abrirVentana({
      titulo: existente ? cfg.titulo : cfg.nuevo,
      alCerrar: () => { elementoEditado = null; },
      cuerpo: `<p class="ayuda" style="margin:0">En «${esc(l.titulo || 'Sin título')}»</p>
        ${cfg.campos.map(c => {
          const v = x[c.k];
          if (c.tipo === 'area') return `<label class="etiqueta-campo">${c.etq}<textarea class="campo" id="el-${c.k}" rows="4" placeholder="${esc(c.ph || '')}">${esc(v || '')}</textarea></label>`;
          if (c.tipo === 'pagina') return `<div class="etiqueta-campo" style="flex-direction:row;align-items:center;gap:10px;flex-wrap:wrap">${c.etq}${campoPagina({ id: 'el-' + c.k, valor: v, attrs: l.paginas ? `max="${l.paginas}"` : '' })}</div>`;
          if (c.tipo === 'fecha') return `<label class="etiqueta-campo">${c.etq}<input class="campo" type="date" id="el-${c.k}" value="${aFechaInput(v)}"></label>`;
          return `<label class="etiqueta-campo">${c.etq}<input class="campo" id="el-${c.k}" value="${esc(v || '')}" placeholder="${esc(c.ph || '')}" autocomplete="off"></label>`;
        }).join('')}`,
      pie: `${existente ? `<button type="button" class="boton plano peligro" data-accion="borrar-elemento">${icono('papelera')} Borrar</button>` : ''}<span class="espacio"></span>
        <button type="button" class="boton principal" data-accion="guardar-elemento">Guardar</button>`,
    });
    if (!existente) setTimeout(() => $('#el-' + cfg.campos[0].k)?.focus(), 80);
  }
  async function guardarElemento() {
    const e = elementoEditado;
    if (!e) return;
    const cfg = LISTAS[e.k];
    for (const c of cfg.campos) {
      const el = $('#el-' + c.k);
      if (!el) continue;
      if (c.tipo === 'pagina') e.x[c.k] = Math.max(0, parseInt(el.value, 10) || 0);
      else if (c.tipo === 'fecha') e.x[c.k] = deFechaInput(el.value);
      else e.x[c.k] = el.value.trim();
    }
    const falta = cfg.campos.find(c => c.req && !e.x[c.k]);
    if (falta) { $('#el-' + falta.k).focus(); avisar('Falta: ' + falta.etq.toLowerCase()); return; }
    const l = libroPorId(e.libroId);
    l[e.k] ||= [];
    const i = l[e.k].findIndex(y => y.id === e.x.id);
    if (i >= 0) l[e.k][i] = e.x; else l[e.k].push(e.x);
    await guardarLibro(l, true);
    cerrarVentana();
    pintarTodo();
    avisar('Guardado');
  }
  async function borrarElemento() {
    const e = elementoEditado;
    const l = e && libroPorId(e.libroId);
    if (!l) return;
    l[e.k] = (l[e.k] || []).filter(y => y.id !== e.x.id);
    await guardarLibro(l, true);
    cerrarVentana();
    pintarTodo();
    avisar('Borrado');
  }
  async function releer(l) {
    l.lecturas ||= [];
    l.lecturas.push({ id: uid(), inicio: l.fechaInicio || null, fin: l.fechaFin || null, nota: '', fecha: ahora() });
    l.estado = 'Leyendo';
    l.fechaInicio = ahora();
    l.fechaFin = null;
    l.paginaActual = 0;
    l.porcentajeActual = 0;
    l.fechaProgreso = ahora();
    await guardarLibro(l, true);
    pintarTodo();
    avisar('A por otra lectura. La anterior queda apuntada.');
  }

  // =====================================================================
  //   Exportar a Ulysses (Markdown)
  // =====================================================================
  function markdownLibro(l) {
    const md = [];
    const linea = (...p) => md.push(p.join(''));
    linea('# ', l.titulo || 'Sin título');
    const datos = [l.autores, l.editorial, String(l.fechaPublicacion || '').slice(0, 4)].filter(Boolean);
    if (datos.length) linea('*', datos.join(', '), '*');
    const estado = [l.estado, l.fechaInicio ? 'empezado el ' + fechaCorta(l.fechaInicio) : '', l.fechaFin ? 'terminado el ' + fechaCorta(l.fechaFin) : ''].filter(Boolean).join(', ');
    md.push('', estado);
    if ((l.etiquetas || []).length) md.push('', l.etiquetas.map(t => '#' + t.replace(/\s+/g, '_')).join(' '));
    if (l.notas) md.push('', '## Mis notas', '', l.notas);
    const capitulos = [...(l.capitulos || [])].sort(LISTAS.capitulos.orden);
    if (capitulos.length) {
      md.push('', '## Por capítulos');
      for (const c of capitulos) md.push('', `### ${/^\d+$/.test(String(c.capitulo).trim()) ? 'Capítulo ' + c.capitulo : c.capitulo}`, '', c.texto || '');
    }
    const notasP = [...(l.notasPagina || [])].sort((a, b) => a.pagina - b.pagina);
    if (notasP.length) {
      md.push('', '## Notas por página', '');
      for (const n of notasP) md.push(`- **${n.pagina ? 'p. ' + n.pagina : 's/p'}**: ${n.texto.replace(/\n+/g, ' ')}`);
    }
    const citas = citasDe(l.id).filter(c => c.texto || c.comentario);
    if (citas.length) {
      md.push('', '## Citas');
      for (const c of citas) {
        md.push('');
        if (c.texto) md.push(...c.texto.split('\n').map(t => '> ' + t));
        const pie = [dondeCita(c), categoria(c.categoria)?.nombre].filter(Boolean).join(', ');
        if (pie) md.push('>', '> *' + pie + '*');
        if (c.comentario) md.push('', c.comentario);
        for (const h of c.hilo || []) md.push('', `*${fechaCorta(h.fecha)}:* ${h.texto}`);
      }
    }
    const personajes = [...(l.personajes || [])].sort(LISTAS.personajes.orden);
    if (personajes.length) {
      md.push('', '## Personajes', '');
      for (const p of personajes) md.push(`- **${p.nombre}**${p.quien ? ': ' + p.quien.replace(/\n+/g, ' ') : ''}${p.pagina ? ` (p. ${p.pagina})` : ''}`);
    }
    if ((l.sugerencias || []).length) {
      md.push('', '## Me sugiere', '');
      for (const s of l.sugerencias) md.push(`- ${tipoSugerencia(s.tipo).e} **${s.titulo}**${s.autor ? ', ' + s.autor : ''}${s.pagina ? ` (p. ${s.pagina})` : ''}${s.nota ? ': ' + s.nota.replace(/\n+/g, ' ') : ''}`);
    }
    const palabras = E.palabras.filter(p => p.libroId === l.id);
    if (palabras.length) {
      md.push('', '## Palabras', '');
      const ART = { m: 'der ', f: 'die ', n: 'das ' };
      for (const p of palabras) {
        const def = window.Palabras ? Palabras.defPrincipal(p) : (p.miDefinicion || p.definiciones?.[0]?.texto || '');
        const sig = [(p.traducciones || []).join(', '), p.acepcion !== undefined || p.miDefinicion ? def : ''].filter(Boolean).join(' — ') || def;
        md.push(`- **${p.idioma === 'de' ? (ART[p.genero] || '') : ''}${p.palabra}** (${p.idioma.toUpperCase()})${sig ? ': ' + sig : ''}${p.frase ? ` *«${p.frase.replace(/\n+/g, ' ')}»*` : ''}`);
        if (/^https?:/.test(p.imagen?.url || '')) md.push(`  ![${p.palabra}](${p.imagen.url})`);
      }
    }
    if ((l.lecturas || []).length) {
      md.push('', '## Lecturas anteriores', '');
      for (const x of [...l.lecturas].sort(LISTAS.lecturas.orden)) md.push(`- ${[x.inicio ? fechaCorta(x.inicio) : '', x.fin ? fechaCorta(x.fin) : ''].filter(Boolean).join(' – ') || 'Sin fechas'}${x.nota ? ': ' + x.nota.replace(/\n+/g, ' ') : ''}`);
    }
    return md.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
  }
  const nombreArchivo = l => (l.titulo || 'libro').replace(/[\\/:*?"<>|]+/g, '').slice(0, 60).trim() || 'libro';
  function ventanaUlysses(l) {
    const md = markdownLibro(l);
    const enlace = 'ulysses://x-callback-url/new-sheet?text=' + encodeURIComponent(md);
    abrirVentana({
      titulo: 'Llevar a Ulysses',
      cuerpo: `<p class="ayuda">Todo lo apuntado de «${esc(l.titulo)}» en Markdown: notas, capítulos, notas por página, citas, personajes, «Me sugiere» y palabras.</p>
        <pre class="vista-md">${esc(md.length > 1800 ? md.slice(0, 1800) + '\n…' : md)}</pre>
        <p class="nota-pequena">Si «Abrir en Ulysses» no hace nada (pasa con libros con muchísimas citas), usa «Compartir archivo» y elige Ulysses, o copia y pega en una hoja nueva.</p>`,
      pie: `<button type="button" class="boton" data-accion="md-copiar" data-libro="${l.id}">${icono('copiar')} Copiar</button>
        <button type="button" class="boton" data-accion="md-archivo" data-libro="${l.id}">${icono('descargar')} ${/iPhone|iPad|Android/i.test(navigator.userAgent) ? 'Compartir archivo' : 'Descargar .md'}</button>
        <span class="espacio"></span>
        <a class="boton principal" href="${esc(enlace)}">Abrir en Ulysses</a>`,
    });
  }

  // =====================================================================
  //   Cita como imagen
  // =====================================================================
  function partirLineas(ctx, texto, ancho) {
    const lineas = [];
    for (const parrafo of texto.split('\n')) {
      let actual = '';
      for (const palabra of parrafo.split(/\s+/)) {
        const prueba = actual ? actual + ' ' + palabra : palabra;
        if (ctx.measureText(prueba).width > ancho && actual) { lineas.push(actual); actual = palabra; } else actual = prueba;
      }
      lineas.push(actual);
    }
    return lineas;
  }
  async function imagenCita(c, oscuro = false) {
    const l = libroPorId(c.libroId);
    const W = 1080, H = 1350, M = 110;
    const col = oscuro ? { fondo: '#1a1a1c', tinta: '#ececee', tinta2: '#a3a3a8', amarillo: '#f2c744' } : { fondo: '#f3f3f1', tinta: '#232326', tinta2: '#6b6b70', amarillo: '#ffcd2e' };
    try { await Promise.all([document.fonts.load('400 56px Literata'), document.fonts.load('italic 400 34px Literata')]); } catch { /* sin la letra, Georgia */ }
    const serif = '"Literata", Georgia, serif';
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = col.fondo; ctx.fillRect(0, 0, W, H);
    // tamaño de letra según lo larga que sea la cita
    const texto = '“' + c.texto.trim() + '”';
    let t = 62, lineas;
    for (; t >= 30; t -= 2) {
      ctx.font = `400 ${t}px ${serif}`;
      lineas = partirLineas(ctx, texto, W - 2 * M);
      if (lineas.length * t * 1.45 < H - 520) break;
    }
    const alto = lineas.length * t * 1.45;
    let y = Math.max(M + 120, (H - alto) / 2 - 40);
    // el rotulador
    ctx.fillStyle = col.amarillo;
    ctx.fillRect(M, y - 70, 120, 14);
    ctx.fillStyle = col.tinta;
    ctx.textBaseline = 'alphabetic';
    for (const ln of lineas) { y += t * 1.45; ctx.fillText(ln, M, y - t * 0.35); }
    // libro y autor
    y += 70;
    ctx.font = `italic 400 34px ${serif}`;
    ctx.fillStyle = col.tinta2;
    const origen = l ? [l.titulo, l.autores].filter(Boolean).join(', ') : [c.fuente?.titulo, c.fuente?.autor].filter(Boolean).join(', ');
    for (const ln of partirLineas(ctx, origen, W - 2 * M).slice(0, 2)) { ctx.fillText(ln, M, y); y += 46; }
    const donde = l ? dondeCita(c) : (c.fuente?.donde || '');
    if (donde) { ctx.font = `400 28px -apple-system, "Helvetica Neue", Arial, sans-serif`; ctx.fillText(donde, M, y + 6); }
    ctx.font = `600 26px -apple-system, "Helvetica Neue", Arial, sans-serif`;
    ctx.fillStyle = col.tinta2;
    ctx.fillText('Mis Libros', M, H - M + 20);
    return new Promise(si => cv.toBlob(si, 'image/png'));
  }
  async function compartirImagenCita(id, oscuro) {
    const c = E.citas.find(x => x.id === id);
    if (!c?.texto?.trim()) { avisar('La cita no tiene texto todavía'); return; }
    const blob = await imagenCita(c, oscuro);
    const l = libroPorId(c.libroId);
    await entregarArchivo(`Cita - ${nombreArchivo(l || {})}.png`, blob, 'image/png');
  }

  // =====================================================================
  //   Buscar en bibliotecas y librerías
  // =====================================================================
  const TIENDAS = [
    { n: 'WorldCat (bibliotecas)', u: q => 'https://search.worldcat.org/search?q=' + q },
    { n: 'Todostuslibros', u: q => 'https://www.todostuslibros.com/busquedas?keyword=' + q },
    { n: 'Iberlibro (segunda mano)', u: q => 'https://www.iberlibro.com/servlet/SearchResults?kn=' + q },
    { n: 'Amazon', u: q => 'https://www.amazon.es/s?i=stripbooks&k=' + q },
  ];
  function enlacesTiendas(l) {
    const q = encodeURIComponent(l.isbn || [l.titulo, l.autores].filter(Boolean).join(' '));
    const qt = encodeURIComponent([l.titulo, l.autores].filter(Boolean).join(' '));
    const mia = ajuste.leer('miBiblioteca').trim();
    const nombreMia = ajuste.leer('miBibliotecaNombre').trim() || 'Mi biblioteca';
    return `<div class="enlaces-tiendas">
      ${mia ? `<a class="boton" href="${esc(mia.replace('{q}', qt))}" target="_blank" rel="noopener">🏛 ${esc(nombreMia)}</a>` : ''}
      ${TIENDAS.map(t => `<a class="boton" href="${esc(t.u(t.n.startsWith('Amazon') || t.n.startsWith('Todos') ? q : qt))}" target="_blank" rel="noopener">${esc(t.n)}</a>`).join('')}
      <button type="button" class="boton plano" data-accion="config-biblioteca">${mia ? 'Cambiar mi biblioteca' : '+ Tu biblioteca o eBiblio'}</button>
    </div>`;
  }
  function ventanaBiblioteca() {
    abrirVentana({
      titulo: 'Tu biblioteca',
      cuerpo: `<p class="ayuda">Para buscar los libros en el catálogo de tu biblioteca (o en eBiblio) con un toque:</p>
        <ol class="pasos-atajo">
          <li>Abre el catálogo de tu biblioteca en el navegador y busca cualquier título, por ejemplo <b>stoner</b>.</li>
          <li>Copia la dirección de la página de resultados y pégala aquí.</li>
        </ol>
        <label class="etiqueta-campo">Dirección de la búsqueda<input class="campo" id="bib-url" value="${esc(ajuste.leer('miBiblioteca'))}" placeholder="https://…stoner…" autocapitalize="off" spellcheck="false" autocomplete="off"></label>
        <label class="etiqueta-campo">Nombre<input class="campo" id="bib-nombre" value="${esc(ajuste.leer('miBibliotecaNombre'))}" placeholder="Bibliotecas de Madrid, eBiblio…" autocomplete="off"></label>
        <p class="nota-pequena">Cambiaré la palabra que buscaste por el título de cada libro.</p>`,
      pie: `${ajuste.leer('miBiblioteca') ? `<button type="button" class="boton plano peligro" data-accion="quitar-biblioteca">Quitar</button>` : ''}<span class="espacio"></span><button type="button" class="boton principal" data-accion="guardar-biblioteca">Guardar</button>`,
    });
  }
  function guardarBiblioteca() {
    let u = $('#bib-url').value.trim();
    if (u && !/^https?:\/\//i.test(u)) { avisar('Pega una dirección que empiece por https://'); return; }
    if (u && !u.includes('{q}')) {
      // la palabra de prueba que buscaste pasa a ser el hueco del título
      const m = u.match(/[?&][^=&]*(?:q|query|keyword|search|text|term|title|lookfor|termino|busqueda|kw)[^=&]*=([^&#]+)/i) || u.match(/[?&][^=&]+=([^&#]+)/);
      if (!m) { avisar('No veo dónde va lo buscado: busca algo en el catálogo y copia esa dirección'); return; }
      u = u.replace(m[1], '{q}');
    }
    ajuste.guardar('miBiblioteca', u);
    ajuste.guardar('miBibliotecaNombre', $('#bib-nombre').value.trim());
    cerrarVentana();
    pintarFicha();
    avisar(u ? 'Biblioteca guardada' : 'Quitada');
  }

  // =====================================================================
  //   Libros parecidos (Open Library)
  // =====================================================================
  const TEMAS_VACIOS = /fiction|general|ficci|literature|literatura|novel|nyt|accessible|large type|in library|protected daisy|open library|staff picks|long now|reading level|textbooks|translations|history and criticism|juvenile|\d{4}/i;
  let parecidosVistos = [];
  async function ventanaParecidos(l) {
    abrirVentana({ titulo: 'Libros parecidos', cuerpo: `<p class="ayuda">A «${esc(l.titulo)}», según los temas y el autor que tiene en Open Library.</p><div id="lista-parecidos"><p class="ayuda"><span class="cargando"></span> Buscando…</p></div>` });
    const c = () => $('#lista-parecidos');
    if (sinConexion()) { c().innerHTML = '<p class="ayuda">Necesita conexión.</p>'; return; }
    const campos = 'fields=key,title,author_name,author_key,cover_i,first_publish_year,subject';
    const base = await pedirJSON(`https://openlibrary.org/search.json?limit=3&${campos}&q=${encodeURIComponent([l.titulo, l.autores].filter(Boolean).join(' '))}`);
    const obra = base.datos?.docs?.[0];
    if (!c()) return;
    if (!obra) { c().innerHTML = '<p class="ayuda">Open Library no tiene este libro, así que no sé a qué se parece. Prueba con el título original.</p>'; return; }
    const temas = (obra.subject || []).filter(s => !TEMAS_VACIOS.test(s) && s.length < 40).slice(0, 3);
    const autorK = obra.author_key?.[0];
    const mismos = new Set([sinAcentos(obra.title), sinAcentos(l.titulo)]);
    const [delAutor, ...porTema] = await Promise.all([
      autorK ? pedirJSON(`https://openlibrary.org/search.json?limit=14&sort=editions&${campos}&author_key=${autorK}`) : { datos: null },
      ...temas.map(t => pedirJSON(`https://openlibrary.org/search.json?limit=12&sort=editions&${campos}&subject=${encodeURIComponent(t)}`)),
    ]);
    const tengo = d => E.libros.some(x => sinAcentos(x.titulo).startsWith(sinAcentos(d.title).slice(0, 18)));
    const vistos = new Set();
    const limpiar = docs => (docs || []).filter(d => d.title && !mismos.has(sinAcentos(d.title)) && !vistos.has(d.key) && vistos.add(d.key));
    const autor = limpiar(delAutor.datos?.docs).slice(0, 8);
    const tema = limpiar(porTema.flatMap(r => r.datos?.docs || []).filter(d => !(d.author_key || []).includes(autorK))).slice(0, 12);
    parecidosVistos = [...autor, ...tema];
    if (!c()) return;
    const fila = d => {
      const i = parecidosVistos.indexOf(d);
      const ya = tengo(d);
      return `<div class="resultado">${portadaHTML({ portada: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : '', titulo: d.title }, 'media')}
        <span style="min-width:0;flex:1"><b>${esc(d.title)}</b><small>${esc((d.author_name || []).slice(0, 2).join(', '))}${d.first_publish_year ? ', ' + d.first_publish_year : ''}</small></span>
        ${ya ? '<span class="nota-pequena">Ya lo tienes</span>' : `<button type="button" class="boton" data-accion="parecido-a-lista" data-i="${i}" data-libro="${l.id}" title="Apuntar en Quiero leerlo">🐘</button>`}</div>`;
    };
    c().innerHTML = (autor.length ? `<h4 class="grupo-todo">Más de ${esc(obra.author_name?.[0] || 'este autor')}</h4><div class="resultados">${autor.map(fila).join('')}</div>` : '')
      + (tema.length ? `<h4 class="grupo-todo">Sobre ${esc(temas.join(', '))}</h4><div class="resultados">${tema.map(fila).join('')}</div>` : '')
      || '<p class="ayuda">No he encontrado libros parecidos.</p>';
  }
  async function parecidoALista(b) {
    const d = parecidosVistos[+b.dataset.i];
    const origen = libroPorId(b.dataset.libro);
    if (!d) return;
    b.disabled = true;
    b.innerHTML = '<span class="cargando"></span>';
    const datos = await Buscador.completar({ titulo: d.title, autores: (d.author_name || []).join(', '), portada: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : '', fechaPublicacion: d.first_publish_year ? String(d.first_publish_year) : '' });
    const l = nuevoLibro(datos, 'Quiero leerlo');
    l.notas = origen ? `Parecido a «${origen.titulo}»` : '';
    await anadirLibro(l);
    b.outerHTML = '<span class="nota-pequena">Apuntado 🐘</span>';
    pintarColumna();
  }

  // =====================================================================
  //   Sagas
  // =====================================================================
  /** «Título (Saga X, 2)» o «Título (Saga X nº 2)» → serie y número. */
  function serieDelTitulo(t) {
    const m = String(t || '').match(/\(([^()]{3,60}?)[,:;]?\s*(?:#|n\.?\s?º|nº|núm\.?|vol\.?|volumen|libro|tomo|book|band|bd\.)?\s*(\d{1,2})\)\s*$/i);
    return m ? { serie: m[1].replace(/\s*[-–]\s*$/, '').trim(), numero: +m[2] } : null;
  }
  function sagaHTML(l) {
    if (!l.serie) return '';
    const otros = E.libros.filter(x => x.serie && sinAcentos(x.serie) === sinAcentos(l.serie)).sort((a, b) => (a.numeroSerie || 99) - (b.numeroSerie || 99));
    const max = Math.max(0, ...otros.map(x => x.numeroSerie || 0));
    return `<section class="seccion">
      <h2>Saga: ${esc(l.serie)}</h2>
      <div class="notas-pagina">${otros.map(x => `<button type="button" class="nota-pagina" data-accion="ir-a-libro" data-id="${x.id}" ${x.id === l.id ? 'aria-current="true"' : ''}><span class="pag">${x.numeroSerie ? 'nº ' + x.numeroSerie : ''}</span><span><b>${esc(x.titulo)}</b><br>${simboloEstado(estadoDe(x.estado))} ${esc(x.estado)}</span></button>`).join('')}</div>
      ${max ? `<button type="button" class="boton" data-accion="buscar-siguiente-saga" data-serie="${esc(l.serie)}" data-n="${max + 1}" style="align-self:flex-start">${icono('buscar')} Buscar el nº ${max + 1}</button>` : ''}
    </section>`;
  }

  // =====================================================================
  //   «Más»: exportar, parecidos, dónde conseguirlo
  // =====================================================================
  function seccionMas(l) {
    return `<section class="seccion">
      <h2>Más</h2>
      <div class="mas-apartados">
        <button type="button" class="boton" data-accion="a-ulysses" data-libro="${l.id}">${icono('texto')} Llevar a Ulysses</button>
        <button type="button" class="boton" data-accion="parecidos" data-libro="${l.id}">${icono('libro')} Libros parecidos</button>
      </div>
      <p class="nota-pequena" style="margin-top:4px">Buscarlo en:</p>
      ${enlacesTiendas(l)}
    </section>`;
  }

  // =====================================================================
  //   Avance con Siri: ?avance=120 o ?avance=45% (&libro=título)
  // =====================================================================
  async function aplicarAvanceURL() {
    const ps = new URLSearchParams(location.search);
    const bruto = ps.get('avance');
    if (bruto == null) return;
    history.replaceState(null, '', location.pathname);
    const nombre = sinAcentos(ps.get('libro') || '');
    const candidatos = E.libros.filter(l => (nombre ? sinAcentos(l.titulo).includes(nombre) : l.estado === 'Leyendo'))
      .sort((a, b) => String(b.fechaProgreso || b.fechaInicio || '').localeCompare(String(a.fechaProgreso || a.fechaInicio || '')));
    const l = candidatos[0];
    if (!l) { avisar(nombre ? 'No encuentro ese libro' : 'No tienes ningún libro en «Leyendo»'); return; }
    const pct = /%/.test(bruto) || l.avanceEn === 'porcentaje';
    const n = parseFloat(String(bruto).replace(',', '.').replace(/[^\d.]/g, ''));
    if (!isFinite(n)) { avisar('No entiendo «' + bruto + '»'); return; }
    if (pct) {
      const ant = l.porcentajeActual || 0;
      if (l.avanceEn !== 'porcentaje') { l.avanceEn = 'porcentaje'; }
      l.porcentajeActual = Math.min(100, Math.max(0, Math.round(n * 10) / 10));
      anotarAvance(l, 'porcentajeActual', ant);
    } else {
      const ant = l.paginaActual || 0;
      l.paginaActual = Math.max(0, Math.round(l.paginas ? Math.min(n, l.paginas) : n));
      anotarAvance(l, 'paginaActual', ant);
    }
    l.fechaProgreso = ahora();
    await guardarLibro(l, true);
    E.sel = l.id;
    E.vista = 'libros';
    pintarTodo();
    avisar(`«${l.titulo}»: ${pct ? textoPct(l.porcentajeActual) : 'página ' + l.paginaActual}`);
  }
  function ventanaSiri() {
    const app = location.origin + location.pathname;
    abrirVentana({
      titulo: 'Tu avance con Siri',
      cuerpo: `<p class="ayuda">Di «Oye Siri, voy por…», dile la página y se apunta en el libro que estás leyendo.</p>
        <ol class="pasos-atajo">
          <li>Abre la app <b>Atajos</b> y crea un atajo nuevo con el nombre <b>Voy por</b>.</li>
          <li>Añade la acción <b>Solicitar entrada</b>: tipo <b>Número</b>, pregunta «¿Por qué página vas?».</li>
          <li>Añade la acción <b>Abrir URL</b> y escribe:<br><code class="codigo-url">${esc(app)}?avance=</code> y, justo detrás, la variable <b>Entrada proporcionada</b>.</li>
          <li>Listo: «Oye Siri, voy por» → dices «ciento veinte».</li>
        </ol>
        <p class="ayuda">Para un libro en porcentaje vale igual: se guarda como %. Si lees varios a la vez, se apunta en el último que tocaste; o añade <code>&amp;libro=zauberberg</code> al final.</p>
        <div class="consejo">${icono('nube')}<p><b>Importante en el iPhone:</b> el atajo abre la web en Safari, y Safari guarda sus datos aparte de la app de la pantalla de inicio. Para que el avance llegue a tu app, activa la sincronización también en Safari (mismo repositorio y clave). En el ordenador funciona sin más.</p></div>`,
      pie: `<button type="button" class="boton" data-accion="copiar-url-siri">${icono('copiar')} Copiar la dirección</button><span class="espacio"></span><button type="button" class="boton principal" data-accion="cerrar-ventana">Hecho</button>`,
    });
  }

  // =====================================================================
  //   Leer fotos de páginas con IA (Gemini, con tu propia clave gratuita)
  // =====================================================================
  const API_GEMINI = 'https://generativelanguage.googleapis.com/v1beta/';
  const claveIA = () => ajuste.leer('claveGemini').trim();
  const iaActiva = () => !!claveIA();
  const IDIOMA_NOMBRE = { es: 'español', en: 'inglés', de: 'alemán', fr: 'francés', it: 'italiano', pt: 'portugués' };

  async function pedirGemini(ruta, cuerpo, clave = claveIA(), ms = 60000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const r = await fetch(API_GEMINI + ruta, {
        method: cuerpo ? 'POST' : 'GET', signal: ctrl.signal,
        headers: { 'x-goog-api-key': clave, ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      });
      const datos = await r.json().catch(() => ({}));
      if (!r.ok) {
        const msg = datos?.error?.message || '';
        const e = new Error(r.status === 429 ? 'Has llegado al límite gratuito de hoy (o de este minuto). Prueba más tarde.'
          : r.status === 400 && /API key/i.test(msg) ? 'La clave no es válida. Revísala en Ajustes.'
          : r.status === 403 ? 'La clave no tiene permiso para usar Gemini.'
          : `Gemini respondió ${r.status}${msg ? ': ' + msg : ''}`);
        e.estado = r.status;
        throw e;
      }
      return datos;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('Gemini tarda demasiado. Prueba otra vez.');
      if (e instanceof TypeError) throw new Error(navigator.onLine === false ? 'Necesita conexión.' : 'No se puede conectar con Gemini.');
      throw e;
    } finally { clearTimeout(t); }
  }
  /** Elige el modelo «Flash» más nuevo que tenga tu clave (los nombres cambian cada pocos meses). */
  async function modeloIA(forzar = false) {
    const guardado = ajuste.leer('modeloGemini');
    if (guardado && !forzar) return guardado;
    const r = await pedirGemini('models?pageSize=200');
    const vale = (r.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => m.name.replace(/^models\//, ''))
      .filter(n => /^gemini-/.test(n) && /flash/.test(n) && !/image|tts|audio|live|embedding|thinking|exp|learnlm|robotics|computer/.test(n));
    const version = n => { const m = n.match(/gemini-(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : 0; };
    const nota = n => (n === 'gemini-flash-latest' ? 1000 : version(n) * 10) - (/lite/.test(n) ? 3 : 0) - (/preview/.test(n) ? 5 : 0) - (/\d{3}$|-\d{2}-\d{2}/.test(n) ? 1 : 0);
    const mejor = vale.sort((a, b) => nota(b) - nota(a))[0];
    if (!mejor) throw new Error('Tu clave no tiene ningún modelo Gemini Flash disponible.');
    ajuste.guardar('modeloGemini', mejor);
    return mejor;
  }
  async function generar(partes, json = true, { buscar = false } = {}) {
    // con la búsqueda de Google no se puede pedir JSON estricto: se pide en el texto y se extrae
    const cuerpo = { contents: [{ role: 'user', parts: partes }], generationConfig: { temperature: 0, ...(json && !buscar ? { responseMimeType: 'application/json' } : {}) }, ...(buscar ? { tools: [{ google_search: {} }] } : {}) };
    let modelo = await modeloIA();
    let r;
    try { r = await pedirGemini(`models/${modelo}:generateContent`, cuerpo); } catch (e) {
      if (e.estado !== 404 && e.estado !== 400) throw e;
      modelo = await modeloIA(true); // el modelo guardado ya no existe: se elige otro
      r = await pedirGemini(`models/${modelo}:generateContent`, cuerpo);
    }
    const texto = (r.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
    if (!texto) throw new Error(r.promptFeedback?.blockReason ? 'Gemini no ha querido leer esta foto.' : 'Gemini no ha devuelto nada.');
    if (!json) return texto;
    try { return JSON.parse(texto.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { /* sigue */ }
    const m = texto.match(/\{[\s\S]*\}/);
    try { if (m) return JSON.parse(m[0]); } catch { /* sigue */ }
    throw new Error('Gemini ha respondido algo que no entiendo. Prueba otra vez.');
  }
  /** Busca en internet (Google) los datos de un ISBN que no está en las bases de datos de libros. */
  async function libroPorIsbnIA(isbn) {
    const r = await generar([{ text: `Busca en internet el libro con ISBN ${isbn} (puede ser muy reciente; mira la editorial, librerías como Casa del Libro, Todostuslibros, Amazon o la Agencia del ISBN).
Responde SOLO con un objeto JSON, sin nada más:
{"encontrado": true o false, "titulo": "", "subtitulo": "", "autores": ["…"], "editorial": "", "fecha": "AAAA o AAAA-MM-DD", "paginas": número o null, "idioma": "código de dos letras", "sinopsis": "2 a 4 frases"}
Si no encuentras una fuente que dé exactamente ese ISBN, responde {"encontrado": false}. No inventes nada.` }], true, { buscar: true });
    if (!r?.encontrado || !r.titulo) return null;
    return {
      titulo: [r.titulo, r.subtitulo].filter(Boolean).join(': ').trim(),
      autores: (Array.isArray(r.autores) ? r.autores : [r.autores]).filter(Boolean).join(', '),
      editorial: r.editorial || '', fechaPublicacion: String(r.fecha || '').slice(0, 10), paginas: +r.paginas || 0,
      descripcion: r.sinopsis || '', idioma: String(r.idioma || '').slice(0, 2).toLowerCase(), portada: '', fuente: 'IA',
    };
  }
  async function leerPaginaIA(dataURL, idioma) {
    const nombreIdioma = IDIOMA_NOMBRE[idioma] || 'el idioma que veas';
    const instrucciones = `Esta es la foto de una página de un libro en ${nombreIdioma}. El lector ha marcado algunos fragmentos: subrayados a lápiz o bolígrafo, resaltados con rotulador, rodeados o señalados con una raya en el margen.
Transcribe EXACTAMENTE cada fragmento marcado: misma ortografía, mayúsculas, puntuación, acentos y diéresis (ä, ö, ü, ß). No corrijas, no traduzcas, no resumas. Une las palabras partidas con guion al final de línea. Si una marca sigue varias líneas, es un solo fragmento. Si solo está marcada parte de una frase, transcribe solo esa parte (completa la palabra si la marca la corta). Para una raya en el margen, transcribe las líneas que abarca. Ignora cabeceras, pies y números de página salvo para el campo "pagina".
Responde solo con JSON:
{"pagina": número impreso en la página o null,
 "marcas": [{"texto": "…", "tipo": "subrayado" | "resaltado" | "margen" | "rodeado", "color": "amarillo" | "rosa" | "verde" | "azul" | "naranja" | "morado" | "rojo" | "lapiz" | "negro" | "otro"}],
 "texto": "solo si no hay NINGUNA marca: todo el texto de la página, con los párrafos separados por una línea en blanco; si hay marcas, cadena vacía"}`;
    const [cab, b64] = dataURL.split(',');
    const mime = (cab.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
    const r = await generar([{ text: instrucciones }, { inline_data: { mime_type: mime, data: b64 } }]);
    return {
      pagina: Number.isFinite(+r.pagina) && +r.pagina > 0 ? Math.round(+r.pagina) : null,
      marcas: (Array.isArray(r.marcas) ? r.marcas : []).map(m => ({ texto: String(m.texto || '').trim(), tipo: m.tipo || '', color: m.color || '' })).filter(m => m.texto),
      texto: String(r.texto || '').trim(),
    };
  }

  // Color del rotulador → la categoría de color más parecido
  const COLOR_HEX = { amarillo: '#F5C518', rosa: '#FF6FA8', verde: '#34C759', azul: '#4A90E2', naranja: '#FF9500', morado: '#AF52DE', rojo: '#FF3B30' };
  function categoriaPorColor(color) {
    const hex = COLOR_HEX[sinAcentos(color)];
    if (!hex) return -1;
    const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const [r, g, b] = rgb(hex);
    let mejor = -1, dist = 140;
    for (const k of categoriasVisibles()) {
      const [r2, g2, b2] = rgb(k.colorHex.length === 7 ? k.colorHex : '#000000');
      const d = Math.hypot(r - r2, g - g2, b - b2);
      if (d < dist) { dist = d; mejor = k.orden; }
    }
    return mejor;
  }

  let lecturaIA = null;
  /** Fotos de páginas → la IA saca lo marcado → eliges y se guardan como citas. */
  async function citasDesdeFotos(l, archivos) {
    lecturaIA = { libroId: l.id, fotos: [], guardarFoto: ajuste.leer('iaGuardarFoto', '1') === '1' };
    abrirVentana({
      titulo: archivos.length > 1 ? `Leyendo ${archivos.length} fotos` : 'Leyendo la foto',
      alCerrar: () => { lecturaIA = null; },
      cuerpo: `<div id="ia-citas"><p class="ayuda"><span class="cargando"></span> Gemini está leyendo lo que has marcado…</p></div>`,
      pie: '<span class="espacio"></span>',
    });
    const idioma = l.idioma || ajuste.leer('ocrIdioma') || 'es';
    for (const a of archivos) {
      const foto = { imagen: '', estado: 'leyendo', marcas: [], pagina: null, error: '' };
      lecturaIA?.fotos.push(foto);
      try {
        foto.imagen = await comprimirImagen(a, 2000, 0.85);
        const r = await leerPaginaIA(foto.imagen, idioma);
        foto.pagina = r.pagina;
        foto.sinMarcas = !r.marcas.length;
        foto.marcas = r.marcas.length
          ? r.marcas.map(m => ({ ...m, elegida: true, categoria: categoriaPorColor(m.color) }))
          : r.texto.split(/\n\s*\n/).map(t => t.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean).map(t => ({ texto: t, elegida: false, categoria: -1 }));
        foto.estado = 'hecha';
      } catch (e) {
        foto.estado = 'error';
        foto.error = e.message || String(e);
      }
      if (!lecturaIA) return;
      pintarLecturaIA();
    }
  }
  function pintarLecturaIA() {
    const c = $('#ia-citas');
    const e = lecturaIA;
    if (!c || !e) return;
    const l = libroPorId(e.libroId);
    const h = $('.ventana-cabeza h2');
    if (h && e.fotos.every(f => f.estado !== 'leyendo')) h.textContent = e.fotos.length > 1 ? 'Citas de las fotos' : 'Citas de la foto';
    const COLOR_TXT = { lapiz: 'lápiz' };
    c.innerHTML = e.fotos.map((f, fi) => {
      if (f.estado === 'leyendo') return `<p class="ayuda"><span class="cargando"></span> Leyendo la foto ${fi + 1}…</p>`;
      if (f.estado === 'error') return `<div class="consejo">${icono('x')}<p><b>Foto ${fi + 1}:</b> ${esc(f.error)}</p></div>
        <button type="button" class="boton" data-accion="ia-a-mano" data-foto="${fi}" style="align-self:flex-start">Seleccionar el texto a mano en esta foto</button>`;
      return `<div class="foto-ia">
        <div class="cab-foto-ia"><img src="${f.imagen}" alt="" class="mini-foto-ia">
          <div><p style="margin:0">${f.sinMarcas ? 'No veo marcas en esta página. Elige los párrafos que quieres guardar:' : `${f.marcas.length === 1 ? 'He encontrado 1 fragmento marcado' : `He encontrado ${f.marcas.length} fragmentos marcados`}. Corrige lo que haga falta:`}</p>
          <div class="etiqueta-campo" style="flex-direction:row;align-items:center;gap:8px;margin-top:6px">${l?.avanceEn === 'porcentaje' ? 'Página (si la sabes)' : 'Página'}${campoPagina({ id: 'ia-pag-' + fi, valor: f.pagina || (l?.avanceEn === 'porcentaje' ? 0 : l?.paginaActual || 0) })}</div></div></div>
        ${f.marcas.map((m, mi) => `<div class="marca-ia ${m.elegida ? 'elegida' : ''}">
          <label class="check-ia"><input type="checkbox" data-ia-check="${fi}-${mi}" ${m.elegida ? 'checked' : ''}><span>${m.tipo ? esc(m.tipo) + (m.color && m.color !== 'otro' ? ', ' + esc(COLOR_TXT[m.color] || m.color) : '') : 'Párrafo ' + (mi + 1)}</span></label>
          <textarea class="campo" rows="${Math.min(6, Math.max(2, Math.ceil(m.texto.length / 42)))}" data-ia-texto="${fi}-${mi}" lang="${esc(l?.idioma || '')}">${esc(m.texto)}</textarea>
          <div class="chips-categoria">${categoriasVisibles().map(k => `<button type="button" data-accion="ia-cat" data-ia="${fi}-${mi}" data-cat="${k.orden}" aria-pressed="${m.categoria === k.orden}" style="--c:${esc(k.colorHex)}"><span class="punto" style="background:${esc(k.colorHex)}"></span>${esc(k.nombre || 'Sin nombre')}</button>`).join('')}</div>
        </div>`).join('')}
      </div>`;
    }).join('');
    const n = e.fotos.reduce((s, f) => s + f.marcas.filter(m => m.elegida).length, 0);
    const pie = $('#ventana-pie');
    if (pie) {
      pie.hidden = false;
      pie.innerHTML = `<label class="interruptor-ia"><input type="checkbox" id="ia-guardar-foto" ${e.guardarFoto ? 'checked' : ''}> Guardar la foto</label><span class="espacio"></span>
        <button type="button" class="boton principal" data-accion="ia-guardar" ${n ? '' : 'disabled'}>${n === 1 ? 'Guardar 1 cita' : n ? `Guardar ${n} citas` : 'Elige alguna'}</button>`;
    }
  }
  function recogerTextosIA() {
    const e = lecturaIA;
    if (!e) return;
    $$('[data-ia-texto]').forEach(t => { const [fi, mi] = t.dataset.iaTexto.split('-').map(Number); const m = e.fotos[fi]?.marcas[mi]; if (m) m.texto = t.value; });
    e.fotos.forEach((f, fi) => { const i = $('#ia-pag-' + fi); if (i) f.pagina = Math.max(0, parseInt(i.value, 10) || 0); });
    const g = $('#ia-guardar-foto');
    if (g) { e.guardarFoto = g.checked; ajuste.guardar('iaGuardarFoto', g.checked ? '1' : '0'); }
  }
  async function guardarCitasIA() {
    recogerTextosIA();
    const e = lecturaIA;
    const l = e && libroPorId(e.libroId);
    if (!l) return;
    let n = 0;
    for (const f of e.fotos) {
      for (const m of f.marcas.filter(x => x.elegida && x.texto.trim())) {
        const c = citaNueva(l, e.guardarFoto ? f.imagen : '');
        c.texto = m.texto.trim();
        c.categoria = m.categoria;
        if (f.pagina) { c.pagina = f.pagina; if (c.ubicacion === 'porcentaje') { delete c.ubicacion; c.porcentaje = 0; } }
        E.citas.push(c);
        await BD.poner('citas', c);
        n++;
      }
    }
    lecturaIA = null;
    cerrarVentana();
    pintarTodo();
    avisar(n === 1 ? '1 cita guardada' : `${n} citas guardadas`);
  }

  function ventanaIA() {
    const clave = claveIA();
    abrirVentana({
      titulo: 'Leer fotos con IA',
      cuerpo: `<p class="ayuda">Con una clave gratuita de Google, cuando añadas una cita con foto, la IA (Gemini) lee sola los fragmentos subrayados o resaltados, también en alemán o inglés, y te los deja listos para guardar.</p>
        <ol class="pasos-atajo">
          <li>Entra en <a class="enlace-externo" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey ↗</a> con tu cuenta de Google.</li>
          <li>Pulsa <b>Create API key</b> (Crear clave). Si te pide un proyecto, acepta el que propone.</li>
          <li>Copia la clave (empieza por <code>AIza</code>) y pégala aquí.</li>
        </ol>
        <label class="etiqueta-campo">Clave de Gemini<input class="campo" id="clave-ia" type="password" value="${esc(clave)}" placeholder="AIza…" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <div id="estado-ia">${clave ? `<p class="nota-pequena">Activada${ajuste.leer('modeloGemini') ? ', con el modelo ' + esc(ajuste.leer('modeloGemini')) : ''}.</p>` : ''}</div>
        <div class="consejo"><p><b>Ten en cuenta:</b> las fotos se envían a Google. En el plan gratuito Google puede revisarlas y usarlas para mejorar sus productos, así que no fotografíes nada privado. Hay un límite diario de uso, de sobra para unas cuantas páginas al día. La clave se guarda solo en este dispositivo: ponla también en el ordenador si lo usas.</p></div>`,
      pie: `${clave ? '<button type="button" class="boton plano peligro" data-accion="ia-quitar">Quitar</button>' : ''}<span class="espacio"></span>
        <button type="button" class="boton principal" data-accion="ia-probar">${clave ? 'Guardar y probar' : 'Probar y activar'}</button>`,
    });
  }
  async function probarIA() {
    const clave = $('#clave-ia').value.trim();
    const est = $('#estado-ia');
    if (!clave) { avisar('Pega antes la clave'); return; }
    est.innerHTML = '<p class="ayuda"><span class="cargando"></span> Probando…</p>';
    const antes = claveIA();
    ajuste.guardar('claveGemini', clave);
    ajuste.guardar('modeloGemini', '');
    try {
      const modelo = await modeloIA(true);
      const r = await generar([{ text: 'Responde solo con la palabra: listo' }], false);
      est.innerHTML = `<p class="ok" style="margin:0">✓ Funciona (${esc(modelo)}: «${esc(r.trim().slice(0, 20))}»). Ya puedes añadir citas con foto.</p>`;
      pintarFicha();
    } catch (e) {
      ajuste.guardar('claveGemini', antes);
      est.innerHTML = `<p class="mal" style="margin:0">✗ ${esc(e.message)}</p>`;
    }
  }
  /** Para «Comprobar servicios». */
  async function comprobarIA() {
    if (!iaActiva()) return { aviso: 'sin activar (Copia y ajustes > Leer fotos con IA)' };
    const r = await generar([{ text: 'Responde solo con la palabra: listo' }], false);
    return `${ajuste.leer('modeloGemini')}: «${r.trim().slice(0, 20)}»`;
  }

  // =====================================================================
  //   Acciones
  // =====================================================================
  Object.assign(acciones, {
    'config-ia': () => ventanaIA(),
    'ia-probar': () => probarIA(),
    'ia-quitar': () => { ajuste.guardar('claveGemini', ''); ajuste.guardar('modeloGemini', ''); cerrarVentana(); avisar('Lectura con IA desactivada'); pintarFicha(); },
    'ia-guardar': () => guardarCitasIA(),
    'ia-cat': b => {
      recogerTextosIA();
      const [fi, mi] = b.dataset.ia.split('-').map(Number);
      const m = lecturaIA?.fotos[fi]?.marcas[mi];
      if (!m) return;
      m.categoria = m.categoria === +b.dataset.cat ? -1 : +b.dataset.cat;
      pintarLecturaIA();
    },
    'ia-a-mano': async b => {
      const f = lecturaIA?.fotos[+b.dataset.foto];
      const l = lecturaIA && libroPorId(lecturaIA.libroId);
      if (!f?.imagen || !l) return;
      const c = citaNueva(l, f.imagen);
      E.citas.push(c);
      await BD.poner('citas', c);
      lecturaIA = null;
      ventanaCita(c.id, true);
    },
    'buscar-todo': () => ventanaBuscarTodo(),
    'otra-cita-dia': () => {
      const hoy = hoyClave();
      const s = ajuste.leer('citaDiaDia') === hoy ? (+ajuste.leer('citaDiaSalto') || 0) + 1 : 1;
      ajuste.guardar('citaDiaDia', hoy);
      ajuste.guardar('citaDiaSalto', String(s));
      pintarColumna();
    },
    'ocultar-cita-dia': () => { ajuste.guardar('citaDiaOculta', hoyClave()); pintarColumna(); },
    'nuevo-elemento': b => ventanaElemento(b.dataset.lista, b.dataset.libro),
    'abrir-elemento': b => ventanaElemento(b.dataset.lista, b.dataset.libro, b.dataset.id),
    'guardar-elemento': () => guardarElemento(),
    'borrar-elemento': () => borrarElemento(),
    releer: b => { const l = libroPorId(b.dataset.libro); if (l) releer(l); },
    'a-ulysses': b => { const l = libroPorId(b.dataset.libro); if (l) ventanaUlysses(l); },
    'md-copiar': async b => { try { await navigator.clipboard.writeText(markdownLibro(libroPorId(b.dataset.libro))); avisar('Copiado: pégalo en una hoja de Ulysses'); } catch { avisar('No he podido copiarlo'); } },
    'md-archivo': async b => { const l = libroPorId(b.dataset.libro); await entregarArchivo(nombreArchivo(l) + '.md', markdownLibro(l), 'text/markdown'); },
    'cita-imagen': b => compartirImagenCita(b.dataset.id, false),
    'cita-imagen-oscura': b => compartirImagenCita(b.dataset.id, true),
    'config-biblioteca': () => ventanaBiblioteca(),
    'guardar-biblioteca': () => guardarBiblioteca(),
    'quitar-biblioteca': () => { ajuste.guardar('miBiblioteca', ''); ajuste.guardar('miBibliotecaNombre', ''); cerrarVentana(); pintarFicha(); },
    parecidos: b => { const l = libroPorId(b.dataset.libro); if (l) ventanaParecidos(l); },
    'parecido-a-lista': b => parecidoALista(b),
    'buscar-siguiente-saga': b => {
      ventanaAnadir('buscar');
      setTimeout(() => { const i = $('#consulta'); if (i) { i.value = `${b.dataset.serie} ${b.dataset.n}`; buscarPorTitulo(i.value); } }, 120);
    },
    'avance-siri': () => ventanaSiri(),
    'empezar-sesion': b => { const l = libroPorId(b.dataset.libro); if (l) empezarSesion(l); },
    'terminar-sesion': b => { const l = libroPorId(b.dataset.libro); if (l) ventanaFinSesion(l); },
    'guardar-sesion': b => { const l = libroPorId(b.dataset.libro); if (l) guardarSesion(l); },
    'descartar-sesion': async b => { const l = libroPorId(b.dataset.libro); if (!l) return; delete l.sesion; await guardarLibro(l, true); cerrarVentana(); avisar('Sesión descartada'); },
    'calendario-devolver': b => { const l = libroPorId(b.dataset.libro); if (l) anadirCalendario(l); },
    'copiar-url-siri': async () => { try { await navigator.clipboard.writeText(location.origin + location.pathname + '?avance='); avisar('Copiada'); } catch { avisar('No he podido copiarla'); } },
  });

  // marcar o desmarcar un fragmento
  document.addEventListener('change', ev => {
    const t = ev.target;
    if (!t.dataset?.iaCheck || !lecturaIA) return;
    recogerTextosIA();
    const [fi, mi] = t.dataset.iaCheck.split('-').map(Number);
    const m = lecturaIA.fotos[fi]?.marcas[mi];
    if (m) m.elegida = t.checked;
    pintarLecturaIA();
  });

  return {
    iaActiva, citasDesdeFotos, libroPorIsbnIA, comprobarIA, leerPaginaIA,
    anotarAvance, ritmoHTML, bandaSesion, botonCalendario, icsDevolucion, citaDelDia, seccionesExtra, relecturasHTML, sagaHTML, seccionMas, serieDelTitulo,
    markdownLibro, imagenCita, aplicarAvanceURL, ritmo,
  };
})();
window.Extras = Extras;
