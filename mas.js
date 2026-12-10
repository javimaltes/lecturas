/* Mis Libros: más apartados.
   - Colecciones: filtros guardados con nombre.
   - Conexiones entre citas y «Sorpréndeme».
   - Hilo de una cita: lo que piensas cada vez que vuelves a ella.
   - Calendario de lectura con portadas (dentro del diario de lectura).
   - Termómetro de idioma: cuántas palabras buscas por página.
   - Modo mesilla: pantalla oscura para leer en papel con el móvil al lado. */
const Mas = (() => {
  const sinAcentos = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const clave = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const claveDe = iso => (iso ? clave(new Date(iso)) : '');
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

  // =====================================================================
  //   Colecciones
  // =====================================================================
  const normal = f => ({ estado: f?.estado || null, etiqueta: String(f?.etiqueta || '').trim().toLowerCase(), prestados: !!f?.prestados, texto: String(f?.texto || '').trim().toLowerCase() });
  const igualFiltro = (a, b) => JSON.stringify(normal(a)) === JSON.stringify(normal(b));
  const hayFiltro = f => !!(f.estado || f.etiqueta || f.prestados || String(f.texto || '').trim());
  const colecciones = () => (E.colecciones || []).slice().sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const activa = () => (hayFiltro(E.filtro) ? colecciones().find(c => igualFiltro(c.filtro, E.filtro)) : null);
  const cuantos = c => E.libros.filter(l => pasaFiltrosCon(l, c.filtro)).length;

  function nombreSugerido(f) {
    const partes = [];
    if (f.estado) partes.push(f.estado);
    if (f.etiqueta) partes.push('#' + f.etiqueta);
    if (f.prestados) partes.push('Biblioteca y prestados');
    if (String(f.texto || '').trim()) partes.push('«' + f.texto.trim() + '»');
    return partes.join(' · ');
  }
  function chipsColecciones() {
    const cs = colecciones();
    if (!cs.length) return '';
    const a = activa();
    return `<div class="colecciones-chips" role="group" aria-label="Colecciones">${cs.map(c => `<button type="button" class="chip-coleccion" data-accion="abrir-coleccion" data-id="${c.id}" aria-pressed="${a?.id === c.id}">☆ ${esc(c.nombre)} <small>${cuantos(c)}</small></button>`).join('')}
      ${a ? `<button type="button" class="boton plano" data-accion="editar-coleccion" data-id="${a.id}">Editar</button>` : ''}</div>`;
  }
  function botonGuardarColeccion() {
    if (!hayFiltro(E.filtro) || activa()) return '';
    return `<button type="button" class="boton plano boton-guardar-col" data-accion="guardar-coleccion">☆ Guardar como colección</button>`;
  }
  function grupoColecciones(item, enLibros) {
    const cs = colecciones();
    if (!cs.length) return '';
    const a = enLibros && activa();
    return `<p class="titulo-grupos">Colecciones</p>${cs.map(c => item(a?.id === c.id, 'abrir-coleccion', `data-id="${c.id}"`, '<span class="icono-grupo">☆</span>', c.nombre, cuantos(c))).join('')}`;
  }
  function ventanaNombreColeccion(c) {
    const nueva = !c;
    abrirVentana({
      titulo: nueva ? 'Guardar como colección' : 'Editar colección',
      cuerpo: `<p class="ayuda" style="margin:0">${nueva ? 'Guarda los filtros que tienes puestos con un nombre. La colección se actualiza sola cuando añades o cambias libros.' : 'Filtros: ' + esc(nombreSugerido(c.filtro))}</p>
        <label class="etiqueta-campo">Nombre<input class="campo" id="nombre-coleccion" value="${esc(nueva ? nombreSugerido(E.filtro) : c.nombre)}" autocomplete="off" enterkeyhint="done"></label>`,
      pie: `${nueva ? '' : `<button type="button" class="boton plano peligro" data-accion="borrar-coleccion" data-id="${c.id}">Borrar colección</button>`}<span class="espacio"></span>
        <button type="button" class="boton principal" data-accion="guardar-nombre-coleccion" data-id="${nueva ? '' : c.id}">Guardar</button>`,
    });
    const i = $('#nombre-coleccion');
    i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('[data-accion="guardar-nombre-coleccion"]').click(); } });
    setTimeout(() => { i.focus(); i.select(); }, 60);
  }
  async function guardarNombreColeccion(id) {
    const nombre = $('#nombre-coleccion').value.trim();
    if (!nombre) { avisar('Ponle un nombre'); return; }
    let c = id && E.colecciones.find(x => x.id === id);
    if (c) c.nombre = nombre;
    else {
      c = { id: uid(), nombre, filtro: { ...normal(E.filtro), etiqueta: E.filtro.etiqueta || '', texto: E.filtro.texto || '' }, fecha: ahora() };
      E.colecciones.push(c);
    }
    await BD.poner('colecciones', c);
    cerrarVentana();
    avisar(id ? 'Colección cambiada' : `Colección «${nombre}» guardada`);
    pintarTodo();
  }
  function abrirColeccion(id) {
    const c = E.colecciones.find(x => x.id === id);
    if (!c) return;
    const yaEstaba = E.vista === 'libros' && activa()?.id === id;
    E.vista = 'libros';
    E.filtro = yaEstaba ? { estado: null, etiqueta: '', prestados: false, texto: '' } : { estado: c.filtro.estado || null, etiqueta: c.filtro.etiqueta || '', prestados: !!c.filtro.prestados, texto: c.filtro.texto || '' };
    if (innerWidth < 920) E.sel = null;
    pintarTodo();
  }

  // =====================================================================
  //   Conexiones entre citas
  // =====================================================================
  const VACIAS = new Set(`para como pero porque cuando donde este esta estos estas aquel aquella sobre entre hasta desde tambien solo todo toda todos todas otro otra otros otras mismo misma cada nada algo alguien nunca siempre ahora antes despues luego mucho muchos mucha muchas poco tanto tanta menos sino aunque mientras segun habia habian hubo sido estar estaba estaban tiene tienen tenia hace hacia puede pueden podia debe ella ellos ellas usted nosotros vosotros suyo suya nuestro cual cuales quien quienes esos esas esto aqui alli bien entonces cosa cosas veces dijo decir hacer mismo sera seria eran fueron tener
    dass sich nicht auch eine einer einen einem eines oder aber wenn dann noch schon sein seine seiner seinen seinem ihre ihren ihrer ihrem ihnen diese dieser dieses diesem diesen jene wird werden wurde wurden hatte hatten haben habe kann konnte muss sind waren nach unter uber durch gegen ohne zwischen immer wieder sehr mehr doch weil denn also selbst etwas nichts alles allem allen jetzt hier dort dabei damit dafur davon einmal ganz ganze einem welche welcher sagte
    that this with from have were they them their there which would could should about into than then when what where while been being also just only very more most much such some your will shall upon those these other over after before because said every never always even still`.split(/\s+/));
  const raiz = w => (w.length > 5 ? w.slice(0, 5) : w);
  const cacheRaices = new Map();
  function raices(c) {
    const t = `${c.texto || ''}`;
    const k = c.id + ':' + t.length;
    if (cacheRaices.has(k)) return cacheRaices.get(k);
    const mapa = new Map(); // raíz -> primera palabra tal cual
    for (const m of t.matchAll(/[\p{L}]{4,}/gu)) {
      const w = sinAcentos(m[0]).replace(/ß/g, 'ss');
      if (VACIAS.has(w)) continue;
      const r = raiz(w);
      if (!mapa.has(r)) mapa.set(r, m[0].toLowerCase());
    }
    cacheRaices.set(k, mapa);
    return mapa;
  }
  const mismaFuente = (a, b) => (a.libroId ? a.libroId === b.libroId : !b.libroId && sinAcentos(a.fuente?.titulo) && sinAcentos(a.fuente?.titulo) === sinAcentos(b.fuente?.titulo));
  function conexiones(c, n = 4) {
    const conTexto = E.citas.filter(x => (x.texto || '').trim().length > 10);
    if (conTexto.length < 2 || !(c.texto || '').trim()) return [];
    const df = new Map();
    for (const x of conTexto) for (const r of raices(x).keys()) df.set(r, (df.get(r) || 0) + 1);
    const N = conTexto.length;
    const mias = raices(c);
    const etiquetasDe = x => new Set((libroPorId(x.libroId)?.etiquetas || []).map(e => e.toLowerCase()));
    const mEtiq = etiquetasDe(c);
    const res = [];
    for (const x of conTexto) {
      if (x.id === c.id || mismaFuente(c, x)) continue;
      let score = 0;
      const comunes = [];
      for (const [r, w] of raices(x)) {
        if (!mias.has(r)) continue;
        const d = df.get(r) || 1;
        if (d > N * 0.5 && N > 6) continue; // palabra demasiado corriente en tus citas
        score += Math.log(1 + N / d);
        comunes.push(mias.get(r));
      }
      if (c.categoria >= 0 && c.categoria === x.categoria) score += 1.2;
      let et = 0;
      for (const e of etiquetasDe(x)) if (mEtiq.has(e) && et < 2) { score += 0.8; et++; }
      if (score >= 1.4) res.push({ x, score, comunes });
    }
    return res.sort((a, b) => b.score - a.score).slice(0, n);
  }
  function seccionConexiones(c) {
    const cs = conexiones(c);
    if (!cs.length) return '';
    return `<div class="seccion conexiones"><h2>Se relaciona con</h2>
      ${cs.map(({ x, comunes }) => `<button type="button" class="conexion" data-accion="abrir-cita" data-id="${x.id}">
        <blockquote>“${esc(x.texto.length > 170 ? x.texto.slice(0, 170).trim() + '…' : x.texto)}”</blockquote>
        <small>${esc(origenCita(x))}${comunes.length ? ` · <span class="por">${esc(comunes.slice(0, 3).join(', '))}</span>` : (categoria(x.categoria) && x.categoria === c.categoria ? ` · <span class="por">${esc(categoria(x.categoria).nombre)}</span>` : '')}</small></button>`).join('')}
    </div>`;
  }
  function sorprendeme() {
    const todas = E.citas.filter(x => (x.texto || '').trim().length > 10);
    if (!todas.length) { avisar('Aún no tienes citas con texto'); return; }
    // mejor una que tenga conexiones, para poder ir saltando
    const barajadas = todas.slice().sort(() => Math.random() - 0.5);
    const c = barajadas.find(x => conexiones(x, 1).length) || barajadas[0];
    ventanaCita(c.id);
  }

  // =====================================================================
  //   Hilo de una cita
  // =====================================================================
  const fechaHilo = iso => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
  function entradasHilo(c) {
    const h = c.hilo || [];
    const guardada = `<p class="nota-pequena hilo-origen">La guardaste el ${fechaHilo(c.fecha)}</p>`;
    return guardada + h.map(e => `<div class="entrada-hilo"><span class="fecha-hilo">${fechaHilo(e.fecha)}</span><p>${esc(e.texto)}</p>
      <button type="button" class="boton plano icono-solo" data-accion="hilo-borrar" data-id="${c.id}" data-entrada="${e.id}" aria-label="Borrar este comentario">${icono('x')}</button></div>`).join('');
  }
  function seccionHilo(c) {
    return `<div class="seccion seccion-hilo"><h2>Hilo</h2>
      <div class="hilo" id="hilo-cita">${entradasHilo(c)}</div>
      <div class="fila-campo hilo-nuevo"><textarea class="campo" id="hilo-texto" rows="2" placeholder="${(c.hilo || []).length ? 'Lo que piensas hoy…' : 'Cuando vuelvas a esta cita, apunta aquí lo que piensas ahora'}"></textarea>
        <button type="button" class="boton" data-accion="hilo-anadir" data-id="${c.id}">Añadir</button></div>
    </div>`;
  }
  async function hiloAnadir(id) {
    const c = E.citas.find(x => x.id === id);
    const t = $('#hilo-texto')?.value.trim();
    if (!c || !t) return;
    (c.hilo ||= []).push({ id: uid(), fecha: ahora(), texto: t });
    await BD.poner('citas', c);
    $('#hilo-texto').value = '';
    $('#hilo-cita').innerHTML = entradasHilo(c);
  }
  async function hiloBorrar(id, entrada) {
    const c = E.citas.find(x => x.id === id);
    if (!c) return;
    c.hilo = (c.hilo || []).filter(e => e.id !== entrada);
    await BD.poner('citas', c);
    $('#hilo-cita').innerHTML = entradasHilo(c);
  }

  // =====================================================================
  //   Calendario de lectura
  // =====================================================================
  /** Qué hiciste cada día: páginas, minutos, citas, palabras y libros terminados. */
  function datosDias() {
    const dias = new Map();
    const dia = k => { if (!dias.has(k)) dias.set(k, { libros: new Map(), fuera: 0 }); return dias.get(k); };
    const enLibro = (k, l) => { const d = dia(k); if (!d.libros.has(l.id)) d.libros.set(l.id, { pag: 0, pct: 0, min: 0, citas: 0, palabras: 0, fin: false }); return d.libros.get(l.id); };
    for (const l of E.libros) {
      const diario = (l.diario || []).slice().sort((a, b) => a.d.localeCompare(b.d));
      for (let i = 0; i < diario.length; i++) {
        const e = diario[i];
        if (e.base) continue;
        const ant = diario[i - 1];
        const dp = e.p != null && ant?.p != null ? e.p - ant.p : (e.p != null && !ant ? 0 : 0);
        const dc = e.c != null && ant?.c != null ? e.c - ant.c : 0;
        if (dp > 0 || dc > 0 || !ant) {
          const x = enLibro(e.d, l);
          if (dp > 0) x.pag += dp;
          else if (dc > 0) x.pct += dc;
        }
      }
      for (const s of l.sesiones || []) enLibro(claveDe(s.inicio), l).min += s.min || 0;
      if (l.fechaFin) enLibro(claveDe(l.fechaFin), l).fin = true;
    }
    for (const c of E.citas) {
      const l = libroPorId(c.libroId);
      if (l) enLibro(claveDe(c.fecha), l).citas++;
      else dia(claveDe(c.fecha)).fuera++;
    }
    for (const p of E.palabras) {
      const l = libroPorId(p.libroId);
      if (l && p.fecha) enLibro(claveDe(p.fecha), l).palabras++;
    }
    return dias;
  }
  let cal = null;
  function ventanaCalendario() {
    const hoy = new Date();
    cal = { a: hoy.getFullYear(), m: hoy.getMonth(), sel: clave(hoy), dias: datosDias() };
    abrirVentana({ titulo: 'Calendario de lectura', ancha: true, cuerpo: '<div id="calendario"></div>' });
    pintarCalendario();
    const z = $('#calendario');
    let x0 = null;
    z.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
    z.addEventListener('touchend', e => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 60) moverMes(dx < 0 ? 1 : -1);
    });
  }
  function moverMes(d) {
    if (!cal) return;
    cal.m += d;
    if (cal.m < 0) { cal.m = 11; cal.a--; }
    if (cal.m > 11) { cal.m = 0; cal.a++; }
    const hoy = new Date();
    cal.sel = cal.a === hoy.getFullYear() && cal.m === hoy.getMonth() ? clave(hoy) : null;
    pintarCalendario();
  }
  function pintarCalendario() {
    const z = $('#calendario');
    if (!z || !cal) return;
    const { a, m, dias } = cal;
    const primero = new Date(a, m, 1);
    const huecos = (primero.getDay() + 6) % 7; // lunes primero
    const nDias = new Date(a, m + 1, 0).getDate();
    const hoyK = clave();
    let celdas = '';
    for (let i = 0; i < huecos; i++) celdas += '<span class="cal-vacio" aria-hidden="true"></span>';
    let conLectura = 0;
    const librosMes = new Set();
    let terminadosMes = 0;
    for (let d = 1; d <= nDias; d++) {
      const k = clave(new Date(a, m, d));
      const info = dias.get(k);
      const libros = info ? [...info.libros.keys()].map(libroPorId).filter(Boolean) : [];
      const fin = info && [...info.libros.values()].some(x => x.fin);
      if (libros.length) { conLectura++; libros.forEach(l => librosMes.add(l.id)); }
      if (info) terminadosMes += [...info.libros.values()].filter(x => x.fin).length;
      const etiqueta = `${d} de ${MESES[m]}${libros.length ? ': ' + libros.map(l => l.titulo).join(', ') : ''}`;
      celdas += `<button type="button" class="cal-dia${libros.length ? ' con' : ''}${k === hoyK ? ' hoy' : ''}${k === cal.sel ? ' elegido' : ''}${libros.length > 1 ? ' dos' : ''}" data-accion="cal-dia" data-k="${k}" aria-label="${esc(etiqueta)}">
        ${libros.length ? `<span class="cal-portadas">${libros.slice(0, 2).map(l => portadaHTML(l)).join('')}</span>` : ''}
        <span class="cal-num">${d}</span>${fin ? '<span class="cal-fin" title="Terminaste un libro">✓</span>' : ''}${!libros.length && info?.fuera ? '<span class="cal-punto"></span>' : ''}</button>`;
    }
    const resumen = conLectura ? `${plural(conLectura, 'día', 'días')} con lectura · ${plural(librosMes.size, 'libro', 'libros')}${terminadosMes ? ` · ${plural(terminadosMes, 'terminado', 'terminados')}` : ''}` : 'Ningún día con lectura apuntada este mes';
    z.innerHTML = `<div class="cal-cab"><button type="button" class="boton plano icono-solo" data-accion="cal-mes" data-d="-1" aria-label="Mes anterior">‹</button>
        <h3>${MESES[m]} de ${a}</h3><button type="button" class="boton plano icono-solo" data-accion="cal-mes" data-d="1" aria-label="Mes siguiente">›</button></div>
      <div class="cal-semana" aria-hidden="true"><span>L</span><span>M</span><span>X</span><span>J</span><span>V</span><span>S</span><span>D</span></div>
      <div class="cal-rejilla">${celdas}</div>
      <p class="nota-pequena cal-resumen">${resumen}</p>
      <div id="cal-detalle">${detalleDia(cal.sel)}</div>
      <p class="nota-pequena">Se apunta solo: cada vez que cambias por dónde vas, usas «Empiezo a leer», guardas una cita o una palabra, o terminas un libro.</p>`;
  }
  function detalleDia(k) {
    if (!k) return '';
    const info = cal.dias.get(k);
    const [a, m, d] = k.split('-').map(Number);
    const titulo = new Date(a, m - 1, d).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    if (!info || (!info.libros.size && !info.fuera)) return `<div class="cal-detalle"><h4>${titulo}</h4><p class="ayuda">Nada apuntado este día.</p></div>`;
    const filas = [...info.libros.entries()].map(([id, x]) => {
      const l = libroPorId(id);
      if (!l) return '';
      const partes = [x.pag ? plural(x.pag, 'página', 'páginas') : '', x.pct ? `${String(Math.round(x.pct * 10) / 10).replace('.', ',')} %` : '', x.min ? (x.min < 60 ? `${x.min} min` : `${Math.floor(x.min / 60)} h ${x.min % 60 ? (x.min % 60) + ' min' : ''}`) : '', x.citas ? plural(x.citas, 'cita', 'citas') : '', x.palabras ? plural(x.palabras, 'palabra', 'palabras') : ''].filter(Boolean);
      return `<button type="button" class="cal-libro" data-accion="ir-a-libro" data-id="${l.id}">${portadaHTML(l)}<span><b>${esc(l.titulo)}</b><small>${esc(partes.join(' · ') || 'Leído')}</small>${x.fin ? '<small class="cal-terminado">✓ Lo terminaste</small>' : ''}</span></button>`;
    }).join('');
    return `<div class="cal-detalle"><h4>${titulo}</h4>${filas}${info.fuera ? `<p class="nota-pequena">${plural(info.fuera, 'cita', 'citas')} de fuera de los libros</p>` : ''}</div>`;
  }

  // =====================================================================
  //   Termómetro de idioma
  // =====================================================================
  const NOMBRE_IDIOMA = { de: 'alemán', en: 'inglés', es: 'español' };
  const cadaTexto = r => (r >= 1.5 ? `una cada ${Math.round(r)} páginas` : r >= 0.75 ? 'una por página' : `${Math.round(1 / r)} por página`);
  /** Páginas por palabra buscada en un libro, al principio y al final de lo leído. */
  function medidaLibro(l) {
    const ws = E.palabras.filter(p => p.libroId === l.id && p.pagina > 0).sort((a, b) => a.pagina - b.pagina);
    if (ws.length < 5) return null;
    const idiomas = {};
    for (const p of ws) idiomas[p.idioma] = (idiomas[p.idioma] || 0) + 1;
    const idioma = Object.entries(idiomas).sort((a, b) => b[1] - a[1])[0][0];
    const desde = Math.max(1, ws[0].pagina - 1);
    const hasta = Math.max(ws[ws.length - 1].pagina, l.avanceEn === 'porcentaje' ? 0 : (l.paginaActual || 0), l.estado === 'Leído' && l.paginas ? l.paginas : 0);
    const span = Math.max(1, hasta - desde);
    const media = span / ws.length;
    // tramos: el primer y el último 40 % de las palabras
    const k = Math.max(2, Math.round(ws.length * 0.4));
    const inicio = Math.max(1, ws[k - 1].pagina - desde) / k;
    const fin = Math.max(1, hasta - ws[ws.length - k].pagina) / k;
    // barras: palabras en 8 tramos de páginas
    const tramos = Array(8).fill(0);
    for (const p of ws) tramos[Math.min(7, Math.floor((p.pagina - desde) / span * 8))]++;
    return { idioma, n: ws.length, media, inicio, fin, tramos, desde, hasta };
  }
  function veredicto(x) {
    if (x.fin > x.inicio * 1.25) return `Al principio buscabas ${cadaTexto(x.inicio)}; últimamente, ${cadaTexto(x.fin)}. Vas mejor.`;
    if (x.fin < x.inicio * 0.8) return `Al principio buscabas ${cadaTexto(x.inicio)}; últimamente, ${cadaTexto(x.fin)}. Este tramo se te está haciendo más difícil.`;
    return `Vas a un ritmo parecido de principio a fin: ${cadaTexto(x.media)}.`;
  }
  function termometroLibro(l) {
    const x = medidaLibro(l);
    if (!x) return '';
    const max = Math.max(1, ...x.tramos);
    return `<div class="termometro">
      <p><b>Buscas ${cadaTexto(x.media)}</b> <span class="nota-pequena">(${plural(x.n, 'palabra', 'palabras')} entre las páginas ${x.desde} y ${x.hasta})</span></p>
      <div class="barras-termo" aria-hidden="true">${x.tramos.map(n => `<i style="height:${Math.max(4, Math.round(n / max * 100))}%" title="${n}"></i>`).join('')}</div>
      <p class="nota-pequena">${veredicto(x)}</p>
    </div>`;
  }
  /** En la pestaña Palabras: cómo cambia, libro a libro, en cada idioma. */
  function termometroIdiomas(idioma = '', libroFiltro = '') {
    if (libroFiltro) { const l = libroPorId(libroFiltro); return l ? termometroLibro(l) : ''; }
    const medidas = E.libros.map(l => ({ l, x: medidaLibro(l) })).filter(m => m.x && (!idioma || m.x.idioma === idioma));
    if (!medidas.length) return '';
    const porIdioma = {};
    for (const m of medidas) (porIdioma[m.x.idioma] ||= []).push(m);
    const inicioDe = ({ l }) => l.fechaInicio || E.palabras.filter(p => p.libroId === l.id).map(p => p.fecha).sort()[0] || l.fechaAlta;
    const bloques = Object.entries(porIdioma).map(([k, ms]) => {
      ms.sort((a, b) => String(inicioDe(a)).localeCompare(String(inicioDe(b))));
      const ultimo = ms[ms.length - 1];
      const primero = ms[0];
      let frase = '';
      if (ms.length > 1) frase = ultimo.x.media > primero.x.media * 1.2 ? 'Cada libro buscas menos: vas mejorando.' : ultimo.x.media < primero.x.media * 0.8 ? 'El último libro te está costando más que los primeros.' : 'Más o menos igual de libro a libro.';
      else frase = veredicto(ultimo.x);
      return `<div class="termo-idioma"><p><b>En ${NOMBRE_IDIOMA[k] || k}</b></p>
        <ul>${ms.map(({ l, x }) => `<li><button type="button" class="enlace-libro" data-accion="ir-a-libro" data-id="${l.id}">${esc(l.titulo)}</button> <span class="nota-pequena">${cadaTexto(x.media)}</span></li>`).join('')}</ul>
        <p class="nota-pequena">${frase}</p></div>`;
    }).join('');
    return `<details class="termometro termo-general"${ajuste.leer('termoAbierto', '1') === '1' ? ' open' : ''}><summary>Termómetro de idioma</summary>${bloques}
      <p class="nota-pequena">Cuantas más páginas pasan entre palabra y palabra, mejor lees en ese idioma. Necesita al menos 5 palabras con su página en un libro.</p></details>`;
  }
  document.addEventListener('toggle', e => { if (e.target.classList?.contains('termo-general')) ajuste.guardar('termoAbierto', e.target.open ? '1' : '0'); }, true);

  // =====================================================================
  //   Modo mesilla
  // =====================================================================
  let mesilla = null; // { libroId, valor, reloj, candado }
  const valorDe = l => (l.avanceEn === 'porcentaje' ? (l.porcentajeActual || 0) : (l.paginaActual || 0));
  async function pedirCandado() {
    try { if (mesilla && navigator.wakeLock && document.visibilityState === 'visible') mesilla.candado = await navigator.wakeLock.request('screen'); } catch { /* sin candado: la pantalla se apagará como siempre */ }
  }
  document.addEventListener('visibilitychange', () => { if (mesilla && document.visibilityState === 'visible') pedirCandado(); });
  async function abrirMesilla(l) {
    const otra = E.libros.find(x => x.sesion?.inicio && x.id !== l.id);
    if (otra) { avisar(`Ya estás leyendo «${otra.titulo}»: termina esa sesión antes`); return; }
    if (!l.sesion?.inicio) {
      l.sesion = { inicio: ahora(), desde: valorDe(l), unidad: l.avanceEn === 'porcentaje' ? '%' : 'p' };
      if (l.estado !== 'Leyendo') { l.estado = 'Leyendo'; l.fechaInicio ||= ahora(); }
      await guardarLibro(l, true);
    }
    mesilla = { libroId: l.id, valor: valorDe(l) };
    const pct = l.avanceEn === 'porcentaje';
    const d = document.createElement('div');
    d.id = 'mesilla';
    d.className = 'mesilla';
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-label', 'Modo mesilla');
    d.innerHTML = `<div class="mesilla-cab"><span class="mesilla-titulo">${esc(l.titulo)}</span><span class="espacio"></span>
        <button type="button" class="mesilla-salir" data-accion="mesilla-salir">Salir</button></div>
      <div class="mesilla-crono" id="mesilla-crono" aria-live="off">0:00</div>
      <div class="mesilla-pagina">
        <button type="button" data-accion="mesilla-pag" data-d="-1" aria-label="Menos">▼</button>
        <div><span id="mesilla-num">${pct ? textoPct(mesilla.valor) : mesilla.valor}</span><small>${pct ? 'leído' : 'página'}</small></div>
        <button type="button" data-accion="mesilla-pag" data-d="1" aria-label="Más">▲</button>
      </div>
      <div class="mesilla-botones">
        <button type="button" data-accion="mesilla-cita">Cita</button>
        <button type="button" data-accion="mesilla-palabra">Palabra</button>
      </div>
      <button type="button" class="mesilla-fin" data-accion="mesilla-terminar">Termino</button>
      <p class="mesilla-nota">${navigator.wakeLock ? 'La pantalla no se apagará mientras estés aquí.' : 'Este iPhone puede apagar la pantalla: súbele el tiempo de bloqueo en Ajustes si te molesta.'}</p>`;
    document.body.appendChild(d);
    document.body.classList.add('con-mesilla');
    const tic = () => {
      const lb = libroPorId(mesilla?.libroId);
      if (!lb?.sesion) return;
      const s = Math.max(0, Math.floor((Date.now() - new Date(lb.sesion.inicio)) / 1000));
      const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60;
      $('#mesilla-crono').textContent = (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(ss).padStart(2, '0');
    };
    tic();
    mesilla.reloj = setInterval(tic, 1000);
    pedirCandado();
  }
  function cerrarMesilla() {
    if (!mesilla) return;
    clearInterval(mesilla.reloj);
    try { mesilla.candado?.release(); } catch { /* ya estaba suelto */ }
    mesilla = null;
    $('#mesilla')?.remove();
    document.body.classList.remove('con-mesilla');
    pintarTodo();
  }
  function moverPagina(d) {
    const l = libroPorId(mesilla?.libroId);
    if (!l) return;
    const pct = l.avanceEn === 'porcentaje';
    let v = mesilla.valor + d;
    v = Math.max(0, pct ? Math.min(100, v) : (l.paginas ? Math.min(l.paginas, v) : v));
    mesilla.valor = v;
    $('#mesilla-num').textContent = pct ? textoPct(v) : v;
  }
  async function apuntarPagina(l) {
    const pct = l.avanceEn === 'porcentaje';
    await avanzarHasta(l, pct ? { porcentaje: mesilla.valor } : { pagina: mesilla.valor });
  }

  // =====================================================================
  //   Botones en «Mi avance»
  // =====================================================================
  function botonesAvance(l) {
    const mesillaOk = ['Leyendo', 'Quiero leerlo', 'Cajón de sastre'].includes(l.estado);
    return `<div class="fila-campo botones-avance">
      ${mesillaOk ? `<button type="button" class="boton" data-accion="mesilla" data-libro="${l.id}">☾ Modo mesilla</button>` : ''}
      <button type="button" class="boton plano" data-accion="calendario-lectura">▦ Calendario de lectura</button></div>`;
  }

  Object.assign(acciones, {
    'guardar-coleccion': () => ventanaNombreColeccion(null),
    'editar-coleccion': b => { const c = E.colecciones.find(x => x.id === b.dataset.id); if (c) ventanaNombreColeccion(c); },
    'guardar-nombre-coleccion': b => guardarNombreColeccion(b.dataset.id),
    'borrar-coleccion': async b => {
      E.colecciones = E.colecciones.filter(x => x.id !== b.dataset.id);
      await BD.borrar('colecciones', b.dataset.id);
      cerrarVentana();
      avisar('Colección borrada; los libros siguen igual');
      pintarTodo();
    },
    'abrir-coleccion': b => abrirColeccion(b.dataset.id),
    sorprendeme: () => sorprendeme(),
    'hilo-anadir': b => hiloAnadir(b.dataset.id),
    'hilo-borrar': b => hiloBorrar(b.dataset.id, b.dataset.entrada),
    'calendario-lectura': () => ventanaCalendario(),
    'cal-mes': b => moverMes(+b.dataset.d),
    'cal-dia': b => {
      cal.sel = b.dataset.k;
      $$('.cal-dia.elegido').forEach(x => x.classList.remove('elegido'));
      b.classList.add('elegido');
      $('#cal-detalle').innerHTML = detalleDia(cal.sel);
    },
    mesilla: b => { const l = libroPorId(b.dataset.libro); if (l) abrirMesilla(l); },
    'mesilla-pag': b => moverPagina(+b.dataset.d),
    'mesilla-salir': () => cerrarMesilla(),
    'mesilla-cita': async () => {
      const l = libroPorId(mesilla?.libroId);
      if (!l) return;
      await apuntarPagina(l);
      const c = citaNueva(l);
      if (l.avanceEn !== 'porcentaje') c.pagina = mesilla.valor;
      E.citas.push(c);
      await BD.poner('citas', c);
      ventanaCita(c.id, false, true);
    },
    'mesilla-palabra': async () => {
      const l = libroPorId(mesilla?.libroId);
      if (!l || !window.Palabras) return;
      await apuntarPagina(l);
      Palabras.ventanaBuscar(l.id, l.avanceEn === 'porcentaje' ? null : { pagina: mesilla.valor });
    },
    'mesilla-terminar': async () => {
      const l = libroPorId(mesilla?.libroId);
      if (!l) return;
      const v = mesilla.valor;
      cerrarMesilla();
      acciones['terminar-sesion']({ dataset: { libro: l.id } });
      setTimeout(() => { const i = $('#fin-valor'); if (i) i.value = v; }, 30);
    },
    'fuera-ulysses': async () => {
      const k = E.filtroCitas.fuente;
      const t = tipoFuente(k);
      const cs = E.citas.filter(c => !libroPorId(c.libroId) && (c.fuente?.tipo || 'otro') === k && (c.texto || c.comentario));
      const md = [`# Citas: ${t.n}`];
      for (const c of cs) {
        md.push('');
        if (c.texto) md.push(...c.texto.split('\n').map(x => '> ' + x));
        md.push('>', `> *${[c.fuente?.titulo, c.fuente?.autor, c.fuente?.donde].filter(Boolean).join(', ')}*`);
        if (c.comentario) md.push('', c.comentario);
        for (const h of c.hilo || []) md.push('', `*${fechaCorta(h.fecha)}:* ${h.texto}`);
      }
      const texto = md.join('\n') + '\n';
      try { await navigator.clipboard.writeText(texto); } catch { /* sin portapapeles */ }
      location.href = 'ulysses://x-callback-url/new-sheet?text=' + encodeURIComponent(texto);
      avisar('Copiado. Si no se abre Ulysses, pégalo en una hoja nueva');
    },
  });

  // El hilo se añade también con Intro (Mayús+Intro para saltar de línea)
  document.addEventListener('keydown', e => {
    if (e.target?.id === 'hilo-texto' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('[data-accion="hilo-anadir"]')?.click(); }
  });

  return {
    chipsColecciones, botonGuardarColeccion, grupoColecciones, activa,
    seccionConexiones, conexiones, seccionHilo,
    ventanaCalendario, datosDias, termometroLibro, termometroIdiomas, medidaLibro, botonesAvance,
  };
})();
window.Mas = Mas;
