'use strict';

/* =====================================================================
   Palabras y tarjetas
   - Busca palabras en español, inglés o alemán (Wiktionary + traducción de MyMemory).
   - Cada palabra guardada es una tarjeta, unida al libro donde la encontraste.
   - Repaso por cajas: lo que sabes vuelve cada vez más tarde; lo que fallas, enseguida.
   ===================================================================== */

const Palabras = (() => {
  const paginaElegida = {}; // por libro: la última página elegida al buscar palabras
  const IDIOMAS = {
    en: { nombre: 'Inglés', corto: 'EN', voz: 'en-GB' },
    de: { nombre: 'Alemán', corto: 'DE', voz: 'de-DE' },
    es: { nombre: 'Español', corto: 'ES', voz: 'es-ES' },
  };
  const INTERVALOS = [0, 1, 3, 7, 16, 35, 90]; // días hasta el próximo repaso, según la caja
  const filtro = { idioma: '', libro: '', texto: '' };
  const DIA = 24 * 3600 * 1000;

  const ahoraMs = () => Date.now();
  const pendientesDeRepaso = lista => lista.filter(p => !p.proxima || new Date(p.proxima).getTime() <= ahoraMs());
  const palabrasDe = libroId => E.palabras.filter(p => p.libroId === libroId);
  const idiomaPorDefecto = l => l?.idioma || ajuste.leer('ultimoIdioma') || 'en';
  const puedeHablar = () => 'speechSynthesis' in window;

  // ---------- Búsqueda en diccionarios ----------
  function variantes(palabra, idioma) {
    const p = palabra.trim();
    const lista = [p, p.toLowerCase()];
    if (idioma === 'de') lista.push(p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()); // sustantivos alemanes
    return [...new Set(lista)].filter(Boolean);
  }

  const TIPOS = {
    noun: 'sustantivo', verb: 'verbo', adjective: 'adjetivo', adverb: 'adverbio', pronoun: 'pronombre',
    preposition: 'preposición', conjunction: 'conjunción', interjection: 'interjección', article: 'artículo',
    determiner: 'determinante', numeral: 'numeral', particle: 'partícula', phrase: 'expresión',
    'proper noun': 'nombre propio', idiom: 'modismo', 'prepositional phrase': 'locución', contraction: 'contracción',
  };
  const traducirTipo = t => TIPOS[String(t || '').toLowerCase()] || String(t || '').toLowerCase();

  /** en.wiktionary.org: definiciones (en inglés) de palabras en inglés, alemán o español. */
  async function wiktionaryIngles(palabra, idioma) {
    let ultimoError = null;
    for (const forma of variantes(palabra, idioma)) {
      const r = await pedirJSON('https://en.wiktionary.org/api/rest_v1/page/definition/' + encodeURIComponent(forma.replace(/ /g, '_')) + '?redirect=true');
      if (r.error) {
        if (/404/.test(r.error)) continue;
        ultimoError = r.error;
        continue;
      }
      const defs = [];
      for (const s of r.datos?.[idioma] || []) {
        for (const d of s.definitions || []) {
          const texto = quitarHTML(d.definition || '').replace(/\s+/g, ' ').trim();
          const ejemplo = quitarHTML((d.examples || [])[0] || '').replace(/\s+/g, ' ').trim();
          if (texto) defs.push({ tipo: traducirTipo(s.partOfSpeech), texto, ejemplo });
        }
      }
      if (defs.length) return { forma, defs: defs.slice(0, 6) };
    }
    return { defs: [], error: ultimoError };
  }

  /** es.wiktionary.org: definiciones en español de palabras en español. */
  // Diccionario de la lengua española (RAE), a través de rae-api.com (servicio gratuito no oficial)
  const CATEGORIAS_RAE = { noun: 'sust.', adjective: 'adj.', verb: 'verbo', adverb: 'adv.', interjection: 'interj.', pronoun: 'pron.', preposition: 'prep.', conjunction: 'conj.', article: 'art.' };
  async function rae(palabra) {
    const r = await pedirJSON('https://rae-api.com/api/words/' + encodeURIComponent(palabra.trim().toLowerCase()), 8000);
    if (r.error) return { defs: [], error: r.error };
    const datos = r.datos?.data || r.datos;
    const defs = [];
    for (const m of datos?.meanings || []) {
      for (const se of m.senses || []) {
        const texto = String(se.description || se.raw || '').replace(/^\s*\d+\.\s*/, '').trim();
        if (texto) defs.push({ tipo: CATEGORIAS_RAE[se.category] || '', texto });
      }
    }
    return { forma: datos?.word || palabra, defs: defs.slice(0, 6) };
  }
  const enlaceRAE = palabra => `<a class="enlace-externo" href="https://dle.rae.es/${encodeURIComponent(palabra.trim().toLowerCase())}" target="_blank" rel="noopener">Ver en el diccionario de la RAE ↗</a>`;

  async function wiktionaryEspanol(palabra) {
    let ultimoError = null;
    for (const forma of variantes(palabra, 'es')) {
      const r = await pedirJSON('https://es.wiktionary.org/w/api.php?action=parse&prop=wikitext&format=json&formatversion=2&origin=*&redirects=1&page=' + encodeURIComponent(forma));
      if (r.error) { ultimoError = r.error; continue; }
      const wt = r.datos?.parse?.wikitext;
      if (!wt) continue;
      const defs = definicionesWikitext(wt);
      if (defs.length) return { forma, defs: defs.slice(0, 6) };
    }
    return { defs: [], error: ultimoError };
  }

  function definicionesWikitext(wt) {
    const ini = wt.search(/==\s*\{\{lengua\|es\}\}\s*==/);
    if (ini < 0) return [];
    let seccion = wt.slice(ini + 5);
    const fin = seccion.search(/\n==\s*\{\{lengua\|/);
    if (fin >= 0) seccion = seccion.slice(0, fin);
    const defs = [];
    let tipo = '';
    for (const linea of seccion.split('\n')) {
      const t = linea.match(/^===+\s*\{\{([^|}]+)/);
      if (t) { tipo = t[1].trim(); continue; }
      const m = linea.match(/^;\s*\d+[^:]*:\s*(.+)$/);
      if (m) {
        const texto = limpiarWiki(m[1]);
        if (texto && texto.length > 2) defs.push({ tipo, texto, ejemplo: '' });
      }
    }
    return defs;
  }

  function limpiarWiki(t) {
    let s = String(t);
    s = s.replace(/<ref[^>]*\/>/gi, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
    // plantillas que muestran una palabra: {{plm|casa}}, {{l|es|casa}}, {{l+|es|casa}}
    s = s.replace(/\{\{(?:plm|l\+?|ll)\|(?:[a-z]{2,3}\|)?([^|{}]+)[^{}]*\}\}/gi, '$1');
    // el resto de plantillas se quitan (pueden ir unas dentro de otras)
    for (let i = 0; i < 6 && /\{\{[^{}]*\}\}/.test(s); i++) s = s.replace(/\{\{[^{}]*\}\}/g, '');
    s = s.replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1').replace(/'{2,}/g, '').replace(/<[^>]+>/g, '');
    return s.replace(/\s+/g, ' ').replace(/^[\s,.;:]+/, '').trim();
  }

  /** Traducción al español con MyMemory (gratis, sin clave). */
  async function traducir(palabra, de) {
    const r = await pedirJSON(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(palabra.trim())}&langpair=${de}|es`);
    if (r.error) return { lista: [], error: r.error };
    const limpia = t => String(t || '').replace(/^[\s"'«»]+|[\s"'«».;:,]+$/g, '').trim();
    const candidatas = [r.datos?.responseData?.translatedText, ...(r.datos?.matches || []).map(m => m.translation)]
      .map(limpia)
      .filter(t => t && !/MYMEMORY|QUOTA|INVALID/i.test(t) && t.toLowerCase() !== palabra.trim().toLowerCase() && t.length < 60);
    const vistas = new Set();
    const lista = [];
    for (const t of candidatas) {
      const k = t.toLowerCase();
      if (vistas.has(k)) continue;
      vistas.add(k);
      lista.push(t);
    }
    return { lista: lista.slice(0, 4) };
  }

  /** de.wiktionary.org: género (der/die/das) y plural de los sustantivos alemanes.
   *  Si es una forma flexionada (p. ej. «Häuser»), devuelve la palabra base («Haus»). */
  async function gramaticaAleman(palabra) {
    const p = palabra.trim();
    // Primero tal cual (gehen = verbo) y luego con mayúscula (das Gehen = sustantivo)
    const formas = [...new Set([p, p.charAt(0).toUpperCase() + p.slice(1)])];
    for (const forma of formas) {
      const r = await pedirJSON('https://de.wiktionary.org/w/api.php?action=parse&prop=wikitext&format=json&formatversion=2&origin=*&redirects=1&page=' + encodeURIComponent(forma));
      if (r.error) return { error: r.error };
      const wt = r.datos?.parse?.wikitext;
      if (!wt) continue;
      const ini = wt.search(/\(\{\{Sprache\|Deutsch\}\}\)/);
      if (ini < 0) continue;
      let seccion = wt.slice(ini);
      const fin = seccion.search(/\n==\s[^=]/);
      if (fin > 0) seccion = seccion.slice(0, fin);
      if (/\{\{Wortart\|Substantiv\|Deutsch\}\}/.test(seccion)) {
        const g = seccion.match(/\|\s*Genus(?:\s*1)?\s*=\s*([mfn])\b/) || seccion.match(/\{\{Wortart\|Substantiv\|Deutsch\}\}[^\n]*?\{\{([mfn])\}\}/);
        const pl = seccion.match(/\|\s*Nominativ Plural(?:\s*1)?\s*=\s*([^\n|}]*)/);
        let plural = pl ? limpiarWiki(pl[1]) : '';
        if (/^[—–\-?]*$/.test(plural)) plural = '';
        return { forma, sustantivo: true, genero: g ? g[1] : '', plural };
      }
      if (/\{\{Wortart\|Verb\|Deutsch\}\}/.test(seccion)) {
        const verbo = verboDeSeccion(seccion);
        if (verbo) return { forma, verbo };
      }
      const base = seccion.match(/\{\{Grundformverweis[^|}]*\|([^|}]+)/);
      if (base) return { forma, base: base[1].trim() };
      return { forma, sustantivo: false };
    }
    return {};
  }

  /** Formas principales de un verbo alemán, sacadas de la tabla «Deutsch Verb Übersicht» de de.wiktionary. */
  function verboDeSeccion(seccion) {
    const t = seccion.match(/\{\{Deutsch Verb Übersicht([\s\S]*?)\n\}\}/);
    if (!t) return null;
    const campo = nombre => {
      const m = t[1].match(new RegExp('\\|\\s*' + nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*=\\s*([^\\n|]*)'));
      const x = m ? limpiarWiki(m[1]) : '';
      return /^[—–\-?]*$/.test(x) ? '' : x;
    };
    const aux = [campo('Hilfsverb'), campo('Hilfsverb2')].filter(Boolean);
    const v = {
      ich: campo('Präsens_ich'), du: campo('Präsens_du'), er: campo('Präsens_er, sie, es'),
      prat: campo('Präteritum_ich'), part: campo('Partizip II'),
      aux: [...new Set(aux.map(a => (/sein/.test(a) ? 'sein' : /haben/.test(a) ? 'haben' : a)))].join('/'),
      konj: campo('Konjunktiv II_ich'), imp: campo('Imperativ Singular'), impPl: campo('Imperativ Plural'),
    };
    return v.er || v.prat || v.part ? v : null;
  }

  async function buscar(palabra, idioma, opciones = {}) {
    palabra = palabra.trim();
    if (sinConexion()) return { palabra, idioma, traducciones: [], definiciones: [], sinRed: true };
    let defs;
    let trad = { lista: [] };
    let gram = {};
    let definicionesEnIngles = false;
    let fuente = '';
    if (idioma === 'es') {
      defs = await rae(palabra);
      if (defs.defs.length) fuente = 'RAE';
      else {
        const w = await wiktionaryEspanol(palabra);
        defs = w;
        if (defs.defs.length) fuente = 'Wiktionary';
      }
      if (!defs.defs.length && !ERRORES_RED.includes(defs.error)) {
        defs = await wiktionaryIngles(palabra, 'es');
        definicionesEnIngles = defs.defs.length > 0;
      }
    } else if (idioma === 'de') {
      [defs, trad, gram] = await Promise.all([wiktionaryIngles(palabra, 'de'), traducir(palabra, 'de'), gramaticaAleman(palabra)]);
      // «Häuser» -> «Haus»: se busca la palabra base y se avisa
      if (gram.base && gram.base.toLowerCase() !== palabra.toLowerCase() && !opciones.sinBase) {
        const r = await buscar(gram.base, 'de', { sinBase: true });
        if (r.definiciones.length || r.traducciones.length) return { ...r, desde: palabra };
      }
    } else {
      [defs, trad] = await Promise.all([wiktionaryIngles(palabra, idioma), traducir(palabra, idioma)]);
    }
    const nada = !defs.defs.length && !trad.lista.length;
    const sinRed = nada && ERRORES_RED.includes(defs.error) && (idioma === 'es' || ERRORES_RED.includes(trad.error));
    let forma = palabra;
    if (idioma === 'de') {
      if (gram.sustantivo && gram.forma) forma = gram.forma;
      else if (defs.forma && defs.forma.toLowerCase() === palabra.toLowerCase()) forma = defs.forma;
    }
    return {
      palabra: forma, idioma, traducciones: trad.lista, definiciones: defs.defs, definicionesEnIngles, sinRed, ...(fuente ? { fuente } : {}),
      ...(idioma === 'de' ? { genero: gram.genero || '', plural: gram.plural || '', verbo: gram.verbo || null, generoBuscado: !gram.error && !sinRed, gram2: !gram.error && !sinRed } : {}),
    };
  }

  // ---------- Guardar y repasar ----------
  function nuevaPalabra(r, libroId, frase, pagina) {
    return {
      id: uid(), libroId: libroId || '', palabra: r.palabra, idioma: r.idioma,
      traducciones: r.traducciones || [], definiciones: r.definiciones || [], definicionesEnIngles: !!r.definicionesEnIngles, ...(r.fuente ? { fuente: r.fuente } : {}),
      ...(r.idioma === 'de' ? { genero: r.genero || '', plural: r.plural || '', generoBuscado: !!r.generoBuscado, gram2: !!r.gram2, ...(r.verbo ? { verbo: r.verbo } : {}) } : {}),
      ...(r.miDefinicion ? { miDefinicion: r.miDefinicion } : {}),
      frase: frase || '', pagina: pagina || 0, nota: '', caja: 0, proxima: ahora(), aciertos: 0, fallos: 0, fecha: ahora(),
      ...(r.sinRed ? { pendiente: true } : {}),
    };
  }
  async function guardar(p) {
    await BD.poner('palabras', p);
  }
  function calificar(p, nota) {
    if (nota === 'otra') {
      p.caja = 0;
      p.proxima = ahora();
      p.fallos = (p.fallos || 0) + 1;
    } else if (nota === 'dificil') {
      p.caja = Math.max(1, p.caja || 0);
      p.proxima = new Date(ahoraMs() + DIA).toISOString();
    } else {
      p.caja = Math.min(INTERVALOS.length - 1, (p.caja || 0) + 1);
      p.proxima = new Date(ahoraMs() + INTERVALOS[p.caja] * DIA).toISOString();
      p.aciertos = (p.aciertos || 0) + 1;
    }
    guardar(p);
  }
  function cuandoToca(p) {
    if (!p.proxima || new Date(p.proxima).getTime() <= ahoraMs()) return 'toca hoy';
    const dias = Math.round((new Date(p.proxima).getTime() - ahoraMs()) / DIA);
    return dias <= 1 ? 'mañana' : `en ${dias} días`;
  }

  function hablar(texto, idioma) {
    if (!puedeHablar()) return;
    try {
      const u = new SpeechSynthesisUtterance(texto);
      u.lang = IDIOMAS[idioma]?.voz || 'es-ES';
      const voz = speechSynthesis.getVoices().find(v => (v.lang || '').toLowerCase().startsWith(idioma));
      if (voz) u.voice = voz;
      u.rate = 0.9;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch { /* sin voz */ }
  }

  /** Completa las palabras guardadas sin conexión. */
  let completando = false;
  async function completarPendientes() {
    if (completando || sinConexion()) return;
    const lista = E.palabras.filter(p => p.pendiente);
    if (!lista.length) return;
    completando = true;
    let hechas = 0;
    for (const p of lista) {
      const r = await buscar(p.palabra, p.idioma);
      if (r.sinRed) break;
      if (!p.traducciones?.length) p.traducciones = r.traducciones;
      if (!p.definiciones?.length) { p.definiciones = r.definiciones; p.definicionesEnIngles = r.definicionesEnIngles; if (r.fuente) p.fuente = r.fuente; }
      if (r.idioma === 'de') Object.assign(p, { palabra: r.palabra, genero: r.genero, plural: r.plural, generoBuscado: r.generoBuscado, gram2: r.gram2 }, r.verbo ? { verbo: r.verbo } : {});
      delete p.pendiente;
      await guardar(p);
      hechas++;
    }
    completando = false;
    if (hechas) {
      avisar(hechas === 1 ? 'Completada 1 palabra guardada sin conexión' : `Completadas ${hechas} palabras guardadas sin conexión`);
      if (E.vista === 'palabras') pintarColumna();
    }
  }



  // ---------- Imagen de una palabra: Wikipedia, pictogramas de ARASAAC o tu foto ----------
  let candidatosImagen = [];
  const WIKI = { de: 'de', en: 'en', es: 'es' };
  async function pedirJSONSimple(url, ms = 8000) {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), ms);
    try { const r = await fetch(url, { signal: c.signal }); return r.ok ? await r.json() : null; } catch { return null; } finally { clearTimeout(t); }
  }
  async function imagenesWikipedia(texto, lang) {
    const u = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1&generator=search&gsrnamespace=0&gsrlimit=8&gsrsearch=${encodeURIComponent(texto)}&prop=pageimages|description&piprop=thumbnail&pithumbsize=480`;
    const j = await pedirJSONSimple(u);
    return Object.values(j?.query?.pages || {}).sort((a, b) => a.index - b.index).filter(x => x.thumbnail?.source)
      .map(x => ({ url: x.thumbnail.source, fuente: 'Wikipedia', titulo: x.title, nota: x.description || '', credito: `Wikipedia (${lang}): ${x.title}`, enlace: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, '_'))}` }));
  }
  async function pictogramasArasaac(texto, lang) {
    const j = await pedirJSONSimple(`https://api.arasaac.org/api/pictograms/${lang}/search/${encodeURIComponent(texto.toLowerCase())}`);
    return (Array.isArray(j) ? j : []).slice(0, 6).map(x => ({ url: `https://static.arasaac.org/pictograms/${x._id}/${x._id}_300.png`, fuente: 'ARASAAC', titulo: x.keywords?.[0]?.keyword || texto, nota: 'pictograma', credito: 'Pictograma de ARASAAC (Sergio Palao, Gobierno de Aragón), CC BY-NC-SA', pictograma: true }));
  }
  async function buscarImagenes(p) {
    const trad = (p.traducciones || [])[0];
    const tareas = [imagenesWikipedia(p.palabra, WIKI[p.idioma] || 'en'), pictogramasArasaac(p.palabra, p.idioma)];
    if (trad && p.idioma !== 'es') tareas.push(imagenesWikipedia(trad, 'es'), pictogramasArasaac(trad, 'es'));
    const res = (await Promise.all(tareas.map(t => t.catch(() => [])))).flat();
    const vistos = new Set();
    return res.filter(x => !vistos.has(x.url) && vistos.add(x.url)).slice(0, 16);
  }
  /** Copia pequeña de la imagen dentro de la palabra: así se ve sin conexión y viaja con la sincronización. */
  async function imagenLocal(src, pictograma) {
    try {
      let bmp;
      if (src instanceof Blob) bmp = await createImageBitmap(src);
      else { const r = await fetch(src, { mode: 'cors' }); if (!r.ok) throw 0; bmp = await createImageBitmap(await r.blob()); }
      const max = 420, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
      const g = cv.getContext('2d');
      if (pictograma) { g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); }
      g.drawImage(bmp, 0, 0, cv.width, cv.height);
      return cv.toDataURL('image/jpeg', 0.8);
    } catch { return src instanceof Blob ? null : src; } // si no se puede copiar, se guarda el enlace
  }
  function bloqueImagen(p) {
    const im = p.imagen;
    return `<div class="etiqueta-campo bloque-imagen" id="bloque-imagen"><span>Imagen</span>
      ${im?.url ? `<figure class="imagen-palabra"><img src="${esc(im.url)}" alt="" referrerpolicy="no-referrer" onerror="this.closest('figure').classList.add('rota')">
          <figcaption>${esc(im.credito || '')}</figcaption></figure>
        <div class="fila-campo"><button type="button" class="boton" data-accion="buscar-imagen" data-id="${p.id}">Cambiar</button>
          <button type="button" class="boton plano peligro" data-accion="quitar-imagen" data-id="${p.id}">Quitar</button></div>`
      : `<div class="fila-campo"><button type="button" class="boton" data-accion="buscar-imagen" data-id="${p.id}">${icono('foto')} Buscar imagen</button>
          <label class="boton plano">${icono('camara')} Mi foto<input type="file" accept="image/*" data-foto-palabra="${p.id}" hidden></label></div>
        <p class="nota-pequena" style="margin:0">Útil para cosas concretas: objetos, plantas, ropa, gestos. Sale en el repaso junto al significado.</p>`}
      <div id="candidatos-imagen"></div></div>`;
  }
  async function mostrarCandidatos(p) {
    const z = $('#candidatos-imagen');
    if (!z) return;
    z.innerHTML = `<p class="ayuda">${icono('buscar')} Buscando en Wikipedia y en los pictogramas de ARASAAC…</p>`;
    if (sinConexion()) { z.innerHTML = '<p class="ayuda">Sin conexión: prueba con tu foto.</p>'; return; }
    candidatosImagen = await buscarImagenes(p);
    if (!$('#candidatos-imagen')) return;
    const google = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(p.palabra + (p.traducciones?.[0] ? ' ' + p.traducciones[0] : ''))}`;
    z.innerHTML = `${candidatosImagen.length ? `<div class="rejilla-imagenes">${candidatosImagen.map((c, i) => `<button type="button" class="candidato-imagen${c.pictograma ? ' picto' : ''}" data-accion="elegir-imagen" data-id="${p.id}" data-i="${i}" title="${esc(c.titulo)}">
          <img src="${esc(c.url)}" alt="${esc(c.titulo)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"><span>${esc(c.titulo)}</span></button>`).join('')}</div>` : '<p class="ayuda">No he encontrado imágenes para esta palabra.</p>'}
      <div class="fila-campo pie-candidatos"><label class="boton plano">${icono('camara')} Mi foto<input type="file" accept="image/*" data-foto-palabra="${p.id}" hidden></label>
        <a class="boton plano" href="${google}" target="_blank" rel="noopener">Ver en Google Imágenes ${icono('externo')}</a>
        <span class="espacio"></span><button type="button" class="boton plano" data-accion="cerrar-candidatos">Cancelar</button></div>
      <p class="nota-pequena">Fotos de Wikipedia; dibujos de ARASAAC (Gobierno de Aragón, CC BY-NC-SA, uso personal).</p>`;
  }
  async function ponerImagen(p, im) {
    p.imagen = im;
    await guardar(p);
    const b = $('#bloque-imagen');
    if (b) b.outerHTML = bloqueImagen(p);
  }
  document.addEventListener('change', async e => {
    const inp = e.target.closest?.('[data-foto-palabra]');
    if (!inp) return;
    const p = E.palabras.find(x => x.id === inp.dataset.fotoPalabra);
    const f = inp.files?.[0];
    if (!p || !f) return;
    const url = await imagenLocal(f, false);
    if (!url) { avisar('No he podido leer la foto'); return; }
    await ponerImagen(p, { url, fuente: 'foto', credito: 'Tu foto' });
  });

  // ---------- Glosario de un libro, para imprimir o guardar en PDF ----------
  const COLOR_ART = { m: '#2f5c9c', f: '#a8342c', n: '#2f7a4c' };
  const escRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function fraseResaltada(frase, palabra) {
    const t = esc(frase);
    const raiz = palabra.length > 5 ? palabra.slice(0, palabra.length - 2) : palabra;
    try { return t.replace(new RegExp(`(${escRe(esc(raiz))}[\\p{L}]*)`, 'iu'), '<u>$1</u>'); } catch { return t; }
  }
  function opcionesGlosario() {
    return {
      orden: ajuste.leer('glosarioOrden', 'pagina'),
      frases: ajuste.leer('glosarioFrases', '1') === '1',
      dic: ajuste.leer('glosarioDic', '0') === '1',
    };
  }
  function glosarioHTML(l, o = opcionesGlosario()) {
    const ws = palabrasDe(l.id).slice();
    const idiomas = [...new Set(ws.map(p => p.idioma))];
    const nombreIdioma = idiomas.length === 1 ? ' en ' + IDIOMAS[idiomas[0]].nombre.toLowerCase() : '';
    const sinArt = p => p.palabra.toLocaleLowerCase('de');
    if (o.orden === 'alfa') ws.sort((a, b) => sinArt(a).localeCompare(sinArt(b), 'es'));
    else ws.sort((a, b) => (a.pagina || 1e9) - (b.pagina || 1e9) || sinArt(a).localeCompare(sinArt(b), 'es'));
    const entrada = p => {
      const art = p.idioma === 'de' && ARTICULOS[p.genero] ? `<span class="art" style="color:${COLOR_ART[p.genero]}">${ARTICULOS[p.genero]}</span> ` : '';
      const pl = p.idioma === 'de' && p.genero ? (p.plural ? `<span class="pl">, ${esc(p.plural)}</span>` : '') : '';
      const verbo = formasVerbo(p);
      const trad = (p.traducciones || []).slice(0, 4).join(', ');
      const elegida = p.acepcion !== undefined || p.miDefinicion ? defPrincipal(p) : '';
      const dic = o.dic || (!trad && !elegida) ? defsVisibles(p).map(d => d.texto).filter(t => t && t !== elegida).slice(0, o.dic ? 2 : 1) : [];
      return `<div class="e${p.imagen?.url ? ' con-img' : ''}"><span class="pag">${o.orden === 'alfa' ? '' : (p.pagina || '')}</span><div class="cuerpo">
        <p class="cab"><b>${art}${esc(p.palabra)}</b>${pl}${o.orden === 'alfa' && p.pagina ? `<span class="pag-d">p. ${p.pagina}</span>` : ''}</p>
        ${verbo && verbo !== p.palabra ? `<p class="verbo">${esc(verbo.split(' · ').slice(1).join(' · '))}</p>` : ''}
        ${trad ? `<p class="tr">${esc(trad)}</p>` : ''}
        ${elegida ? `<p class="mio">${esc(elegida)}</p>` : ''}
        ${dic.map(d => `<p class="dic">${esc(d)}</p>`).join('')}
        ${o.frases && p.frase ? `<p class="fr">«${fraseResaltada(p.frase, p.palabra)}»</p>` : ''}
        ${p.nota ? `<p class="nota">${esc(p.nota)}</p>` : ''}
      </div>${p.imagen?.url ? `<img class="mini" src="${esc(p.imagen.url)}" alt="">` : ''}</div>`;
    };
    let cuerpo = '';
    if (o.orden === 'alfa') {
      let letra = '';
      for (const p of ws) {
        const L = sinArt(p).normalize('NFD').charAt(0).toUpperCase();
        if (L !== letra) { cuerpo += `<h2 class="letra">${esc(L)}</h2>`; letra = L; }
        cuerpo += entrada(p);
      }
    } else {
      const conPag = ws.filter(p => p.pagina), sinPag = ws.filter(p => !p.pagina);
      cuerpo = conPag.map(entrada).join('') + (sinPag.length ? `<h2 class="letra">Sin página</h2>${sinPag.map(entrada).join('')}` : '');
    }
    const fecha = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
    return `<!DOCTYPE html><html lang="${idiomas.length === 1 ? idiomas[0] : 'es'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Glosario · ${esc(l.titulo)}</title>
<style>
  @page { size: A4; margin: 16mm 15mm 18mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 28px 22px 40px; color: #1d1d1b; background: #fff; font: 10.5pt/1.42 "Iowan Old Style", Palatino, "Palatino Linotype", Georgia, serif; -webkit-text-size-adjust: 100%; }
  header { max-width: 72ch; margin-bottom: 18px; padding-bottom: 12px; border-bottom: 0.6pt solid #b9b4a8; }
  h1 { font-size: 22pt; line-height: 1.1; font-weight: 600; margin: 0 0 4px; font-style: italic; }
  .sub { margin: 0; color: #5c5a55; font-size: 10.5pt; }
  .lista { column-count: 2; column-gap: 9mm; column-rule: 0.4pt solid #ddd8cc; }
  @media (max-width: 620px) { .lista { column-count: 1; } body { padding: 20px 16px 32px; } }
  .e { display: grid; grid-template-columns: 2.6em 1fr; gap: 0 .5em; break-inside: avoid; padding: 5px 0 6px; }
  .e.con-img { grid-template-columns: 2.6em 1fr 3.6em; }
  .e .mini { width: 3.6em; height: 3.6em; object-fit: cover; border-radius: 3pt; }
  .pag { color: #8a857a; font-size: 9pt; text-align: right; padding-top: 1.5pt; font-variant-numeric: tabular-nums; }
  .cuerpo p { margin: 0; }
  .cab b { font-size: 11.5pt; font-weight: 600; }
  .pl, .pag-d { color: #6b675f; font-size: 9.5pt; }
  .pag-d { float: right; }
  .verbo { color: #5c5a55; font-size: 9.5pt; }
  .tr { font-style: italic; }
  .mio { border-left: 2pt solid #e2b23a; padding-left: 5pt; margin-top: 1pt !important; }
  .dic { color: #45433f; font-size: 9.5pt; }
  .fr { color: #5c5a55; font-size: 9.5pt; margin-top: 2pt !important; }
  .fr u { text-decoration: none; font-weight: 600; color: #1d1d1b; }
  .nota { color: #6b675f; font-size: 9pt; }
  .nota::before { content: "✎ "; }
  h2.letra { column-span: none; break-after: avoid; font-size: 12pt; font-weight: 600; margin: 10px 0 2px; color: #8a6a1c; }
  footer { margin-top: 22px; color: #9a958a; font-size: 8.5pt; }
  @media print { body { padding: 0; } }
</style></head><body>
<header><h1>${esc(l.titulo)}</h1><p class="sub">${[l.autores, `${ws.length === 1 ? 'Una palabra' : ws.length + ' palabras'}${nombreIdioma}`, o.orden === 'alfa' ? 'por orden alfabético' : 'por página'].filter(Boolean).map(esc).join(' · ')}</p></header>
<main class="lista">${cuerpo}</main>
<footer>Glosario de Mis Libros · ${fecha}</footer>
</body></html>`;
  }
  function nombreArchivoGlosario(l) {
    return 'Glosario - ' + String(l.titulo).replace(/[\\/:*?"<>|]+/g, '').slice(0, 60).trim() + '.html';
  }
  function ventanaGlosario(libroId) {
    const l = libroPorId(libroId);
    if (!l) return;
    const n = palabrasDe(l.id).length;
    if (!n) { avisar('Este libro aún no tiene palabras'); return; }
    const o = opcionesGlosario();
    abrirVentana({
      titulo: 'Glosario',
      ancha: true,
      cuerpo: `<p class="ayuda" style="margin-top:0">Las ${n === 1 ? 'palabra' : n + ' palabras'} de «${esc(tituloVisible(l))}» en una hoja para imprimir, guardar en PDF o dejar dentro del libro.</p>
        <div class="opciones-glosario">
          <div class="segmentos" role="group" aria-label="Orden">
            <button type="button" data-accion="glosario-orden" data-valor="pagina" aria-pressed="${o.orden !== 'alfa'}">Por página</button>
            <button type="button" data-accion="glosario-orden" data-valor="alfa" aria-pressed="${o.orden === 'alfa'}">De la A a la Z</button>
          </div>
          <label class="interruptor"><input type="checkbox" id="glosario-frases" ${o.frases ? 'checked' : ''}> Frases del libro</label>
          <label class="interruptor"><input type="checkbox" id="glosario-dic" ${o.dic ? 'checked' : ''}> Definiciones del diccionario</label>
        </div>
        <iframe class="vista-glosario" id="vista-glosario" title="Vista previa del glosario"></iframe>`,
      pie: `<button type="button" class="boton" data-accion="glosario-compartir" data-libro="${l.id}">${icono('compartir')} Guardar o enviar</button>
        <span class="espacio"></span>
        <button type="button" class="boton principal" data-accion="glosario-imprimir">${icono('imprimir')} Imprimir o PDF</button>`,
    });
    const pintar = () => { const f = $('#vista-glosario'); if (f) f.srcdoc = glosarioHTML(l); };
    $('#glosario-frases').addEventListener('change', e => { ajuste.guardar('glosarioFrases', e.target.checked ? '1' : '0'); pintar(); });
    $('#glosario-dic').addEventListener('change', e => { ajuste.guardar('glosarioDic', e.target.checked ? '1' : '0'); pintar(); });
    ventanaGlosario.pintar = pintar;
    pintar();
  }

  // ---------- Trozos de pantalla ----------
  const ARTICULOS = { m: 'der', f: 'die', n: 'das' };
  const articulo = p => (p.idioma === 'de' && ARTICULOS[p.genero] ? `<span class="art art-${p.genero}">${ARTICULOS[p.genero]}</span> ` : '');
  const articuloTexto = p => (p.idioma === 'de' && ARTICULOS[p.genero] ? ARTICULOS[p.genero] + ' ' : '');
  function lineaPlural(p) {
    if (p.idioma !== 'de' || !p.genero) return '';
    return p.plural ? `Plural: <span class="art art-f">die</span> ${esc(p.plural)}` : 'Sin plural';
  }
  /** «gehen · ging · ist gegangen» */
  function formasVerbo(p) {
    const v = p.verbo;
    if (p.idioma !== 'de' || !v) return '';
    const aux = { sein: 'ist', haben: 'hat', 'haben/sein': 'hat/ist', 'sein/haben': 'ist/hat' }[v.aux] || '';
    return [p.palabra, v.prat, v.part ? (aux ? aux + ' ' : '') + v.part : ''].filter(Boolean).join(' · ');
  }
  function perfektDe(p) {
    const v = p.verbo || {};
    const aux = { sein: 'ist', haben: 'hat', 'haben/sein': 'hat/ist', 'sein/haben': 'ist/hat' }[v.aux] || 'hat';
    return aux + ' ' + (v.part || '');
  }
  /** Tabla corta con las conjugaciones principales. */
  function tablaVerbo(p) {
    const v = p.verbo;
    if (p.idioma !== 'de' || !v) return '';
    const aux = { sein: 'ist', haben: 'hat', 'haben/sein': 'hat/ist', 'sein/haben': 'ist/hat' }[v.aux] || '';
    const filas = [
      ['Presente', [v.ich && 'ich ' + v.ich, v.du && 'du ' + v.du, v.er && 'er ' + v.er].filter(Boolean).join(', ')],
      ['Präteritum', v.prat ? 'er ' + v.prat : ''],
      ['Perfekt', v.part ? 'er ' + (aux ? aux + ' ' : '') + v.part : ''],
      ['Imperativo', [v.imp, v.impPl].filter(Boolean).map(x => x + '!').join(' / ')],
      ['Konjunktiv II', v.konj ? 'ich ' + v.konj : ''],
    ].filter(f => f[1]);
    return `<table class="tabla-verbo">${filas.map(([k, x]) => `<tr><th>${k}</th><td>${esc(x)}</td></tr>`).join('')}</table>`;
  }
  function textoVerbo(p) {
    const v = p.verbo;
    if (p.idioma !== 'de' || !v) return '';
    return [formasVerbo(p), [v.ich && 'ich ' + v.ich, v.du && 'du ' + v.du, v.er && 'er ' + v.er].filter(Boolean).join(', ')].filter(Boolean).join(' — ');
  }
  const insignia = idioma => `<span class="insignia-idioma" title="${esc(IDIOMAS[idioma]?.nombre || '')}">${esc(IDIOMAS[idioma]?.corto || idioma)}</span>`;
  const botonHablar = (texto, idioma) => puedeHablar()
    ? `<button type="button" class="boton icono-solo plano" data-accion="hablar" data-texto="${esc(texto)}" data-idioma="${idioma}" aria-label="Escuchar">${icono('altavoz')}</button>` : '';
  /** La definición que se enseña: la tuya si la has escrito; si no, la primera del diccionario. */
  /** Definiciones del diccionario que no has ocultado, con su posición original. */
  const defsVisibles = p => (p.definiciones || []).map((d, i) => ({ ...d, i })).filter(d => !(p.ocultas || []).includes(d.i));
  /** La acepción de tu libro: la que marcaste, si no tu definición, si no la primera del diccionario. */
  function defPrincipal(p) {
    const mia = (p.miDefinicion || '').trim();
    if (p.acepcion === 'mia' && mia) return mia;
    if (Number.isInteger(p.acepcion) && p.definiciones?.[p.acepcion]?.texto) return p.definiciones[p.acepcion].texto;
    return mia || defsVisibles(p)[0]?.texto || '';
  }
  /** Otra definición para acompañar a la principal en la tarjeta de repaso. */
  const defSegunda = p => { const pr = defPrincipal(p); return [(p.miDefinicion || '').trim(), ...defsVisibles(p).map(d => d.texto)].find(t => t && t !== pr) || ''; };
  /** Lista de definiciones en la que tocas la de tu libro, ocultas las que sobran y escribes la tuya. */
  function listaDefiniciones(p, { idTexto, palabraId = '' }) {
    const defs = (p.definiciones || []).slice(0, 10);
    const ocultas = p.ocultas || [];
    const mia = (p.miDefinicion || '').trim();
    const sel = p.acepcion === 'mia' ? 'mia' : Number.isInteger(p.acepcion) ? p.acepcion : null;
    const hayOcultas = defs.some((_, i) => ocultas.includes(i));
    const li = (d, i) => {
      const oculta = ocultas.includes(i);
      return `<li class="${oculta ? 'oculta' : ''}${sel === i ? ' elegida' : ''}" data-i="${i}">
        <button type="button" class="def-elegir" data-accion="elegir-acepcion" data-i="${i}" aria-pressed="${sel === i}">${d.tipo ? `<i>${esc(d.tipo)}</i> ` : ''}${esc(d.texto)}${d.ejemplo ? `<small>${esc(d.ejemplo)}</small>` : ''}</button>
        <button type="button" class="def-ocultar" data-accion="ocultar-acepcion" data-i="${i}" aria-label="${oculta ? 'Volver a mostrar' : 'Ocultar esta definición'}" title="${oculta ? 'Volver a mostrar' : 'Ocultar'}">${oculta ? '↺' : '×'}</button></li>`;
    };
    const liMia = mia || !defs.length
      ? `<li class="def-propia-li${sel === 'mia' ? ' elegida' : ''}" data-i="mia">
          ${defs.length ? `<button type="button" class="def-marca" data-accion="elegir-acepcion" data-i="mia" aria-pressed="${sel === 'mia'}" aria-label="Esta es la de mi libro"></button>` : ''}
          <textarea class="campo" id="${idTexto}" rows="2" placeholder="${defs.length ? 'Tu definición: el sentido que tiene en tu libro' : 'Con tus palabras, o la que hayas encontrado en otro diccionario'}">${esc(mia)}</textarea></li>`
      : `<li class="def-nueva"><button type="button" class="def-escribir" data-accion="escribir-definicion" data-id-texto="${idTexto}">${icono('mas')} Escribir mi definición</button></li>`;
    return `<ol class="definiciones elegibles" data-palabra="${esc(palabraId)}">${defs.map(li).join('')}${liMia}</ol>
      <div class="pie-definiciones">${defs.length > 1 || mia ? `<span class="nota-pequena">Toca la que corresponde a tu libro: es la que sale en el repaso.</span>` : ''}
        ${hayOcultas ? `<button type="button" class="boton plano" data-accion="ver-ocultas">Ver ocultas</button>` : ''}</div>`;
  }
  /** Lee de la pantalla lo elegido (para una palabra que aún no está guardada). */
  function leerEleccion(ol) {
    if (!ol) return {};
    const elegida = ol.querySelector('li.elegida');
    const ocultas = [...ol.querySelectorAll('li.oculta')].map(li => +li.dataset.i);
    const i = elegida?.dataset.i;
    return { acepcion: i === 'mia' ? 'mia' : i != null ? +i : undefined, ocultas };
  }
  function resumenSignificado(p) {
    if (p.traducciones?.length) return p.traducciones.slice(0, 3).join(', ');
    return defPrincipal(p) || (p.pendiente ? 'Se completará al volver la conexión' : 'Sin traducción');
  }
  /** Campos para escribir tú el género y el plural de un sustantivo alemán. */
  function camposGenero(prefijo, genero = '', plural = '') {
    return `<div class="dos">
      <label class="etiqueta-campo">Género (si es sustantivo)<select class="campo" id="${prefijo}-genero">
        ${[['', '—'], ['m', 'der (masculino)'], ['f', 'die (femenino)'], ['n', 'das (neutro)']].map(([v, t]) => `<option value="${v}" ${v === genero ? 'selected' : ''}>${t}</option>`).join('')}
      </select></label>
      <label class="etiqueta-campo">Plural<input class="campo" id="${prefijo}-plural" value="${esc(plural)}" placeholder="Häuser" autocapitalize="off" spellcheck="false"></label>
    </div>`;
  }
  function fraseMarcada(frase, palabra) {
    if (!frase) return '';
    const seguro = esc(frase);
    const patron = palabra.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { return seguro.replace(new RegExp(`(${patron})`, 'gi'), '<mark>$1</mark>'); } catch { return seguro; }
  }
  function cajitas(p) {
    const n = INTERVALOS.length - 1;
    return `<span class="cajitas" title="Nivel ${p.caja || 0} de ${n}">${Array.from({ length: n }, (_, i) => `<i class="${i < (p.caja || 0) ? 'llena' : ''}"></i>`).join('')}</span>`;
  }

  function seccionFicha(l) {
    const lista = palabrasDe(l.id).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
    const toca = pendientesDeRepaso(lista).length;
    return `<section class="seccion">
      <h2>Palabras <span class="espacio"></span><span style="text-transform:none;letter-spacing:0;font-weight:400">${lista.length || ''}</span></h2>
      ${lista.length ? `<div class="etiquetas-libro">${lista.slice(0, 14).map(p => `<button type="button" class="chip" data-accion="ver-palabra" data-id="${p.id}">${esc(p.palabra)}</button>`).join('')}${lista.length > 14 ? `<button type="button" class="boton plano" data-accion="vista-palabras-libro" data-libro="${l.id}">Ver todas</button>` : ''}</div>` : ''}
      <div class="fila-campo" style="flex-wrap:wrap">
        <button type="button" class="boton principal" data-accion="buscar-palabra" data-libro="${l.id}">${icono('buscar')} Buscar una palabra</button>
        ${lista.length ? `<button type="button" class="boton" data-accion="repasar" data-libro="${l.id}">${icono('tarjetas')} Repasar${toca ? ` (${toca})` : ''}</button>` : ''}
        ${lista.length ? `<button type="button" class="boton plano" data-accion="glosario" data-libro="${l.id}">Glosario para imprimir</button>` : ''}
      </div>
      ${window.Mas ? Mas.termometroLibro(l) : ''}
      <p class="ayuda">En español, inglés o alemán. Cada palabra que guardes se convierte en una tarjeta para repasar.</p>
    </section>`;
  }

  function pintarColumna() {
    const c = $('#columna');
    const librosConPalabras = E.libros.filter(l => E.palabras.some(p => p.libroId === l.id));
    const enFoco = document.activeElement?.id === 'buscar-palabras';
    c.innerHTML = `
      <div class="caja-busqueda">${icono('buscar')}<input id="buscar-palabras" class="campo" type="search" placeholder="Buscar en tus palabras" value="${esc(filtro.texto)}" autocomplete="off"></div>
      <div class="filtros">
        ${[['', 'Todas'], ['en', 'Inglés'], ['de', 'Alemán'], ['es', 'Español']].map(([k, t]) => `<button type="button" class="chip ${filtro.idioma === k ? 'activo' : ''}" data-accion="filtro-idioma" data-idioma="${k}" aria-pressed="${filtro.idioma === k}">${t}</button>`).join('')}
        ${librosConPalabras.length ? `<select class="chip ${filtro.libro ? 'activo' : ''}" id="filtro-libro-palabras" aria-label="Filtrar por libro">
          <option value="">Todos los libros</option>
          ${librosConPalabras.map(l => `<option value="${l.id}" ${filtro.libro === l.id ? 'selected' : ''}>${esc(tituloVisible(l))}</option>`).join('')}
        </select>` : ''}
      </div>
      <div id="banda-repaso"></div>
      ${window.Mas && !filtro.texto ? Mas.termometroIdiomas(filtro.idioma, filtro.libro) : ''}
      <div class="fila-campo" style="flex-wrap:wrap"><button type="button" class="boton" data-accion="buscar-palabra" data-libro="${esc(filtro.libro)}">${icono('mas')} Buscar una palabra</button>
        ${E.palabras.length ? `<button type="button" class="boton" data-accion="abrir-exportar">${icono('descargar')} Llevar a Anki o Quizlet</button>` : ''}
        ${filtro.libro && palabrasDe(filtro.libro).length ? `<button type="button" class="boton plano" data-accion="glosario" data-libro="${esc(filtro.libro)}">Glosario para imprimir</button>` : ''}</div>
      <p class="contador" id="contador-palabras"></p>
      <div class="lista" id="lista-palabras"></div>`;
    pintarLista();
    if (enFoco) { const i = $('#buscar-palabras'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }

  function filtradas() {
    const t = filtro.texto.toLowerCase();
    return E.palabras.filter(p => (!filtro.idioma || p.idioma === filtro.idioma) && (!filtro.libro || p.libroId === filtro.libro))
      .filter(p => !t || [p.palabra, ...(p.traducciones || []), p.frase, p.nota].some(x => String(x || '').toLowerCase().includes(t)))
      .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  }

  function pintarLista() {
    const cont = $('#lista-palabras');
    if (!cont) return;
    const lista = filtradas();
    const toca = pendientesDeRepaso(lista).length;
    $('#banda-repaso').innerHTML = lista.length ? `<div class="consejo banda-repaso">${icono('tarjetas')}<p>${toca ? `<b>${toca === 1 ? '1 tarjeta' : toca + ' tarjetas'}</b> para repasar hoy.` : 'Hoy no te toca repasar ninguna. Puedes practicar igualmente.'}</p>
      <button type="button" class="boton principal" data-accion="repasar" data-libro="${esc(filtro.libro)}" data-idioma="${esc(filtro.idioma)}">${toca ? 'Repasar' : 'Practicar'}</button></div>` : '';
    $('#contador-palabras').textContent = lista.length === E.palabras.length ? `${lista.length} palabras` : `${lista.length} de ${E.palabras.length} palabras`;
    if (!E.palabras.length) {
      cont.innerHTML = `<div class="vacio">${icono('tarjetas', 'grande-icono')}<h2>Tu vocabulario</h2><p>Abre un libro y pulsa «Buscar una palabra». Las que guardes aparecerán aquí como tarjetas para repasar.</p></div>`;
      return;
    }
    cont.innerHTML = lista.length ? lista.map(p => {
      const l = libroPorId(p.libroId);
      return `<button type="button" class="fila fila-palabra" data-accion="ver-palabra" data-id="${p.id}">
        <span class="fila-texto">
          <span class="fila-titulo">${articulo(p)}${esc(p.palabra)} ${insignia(p.idioma)}</span>
          <span class="fila-autor">${esc(resumenSignificado(p))}</span>
          <span class="fila-meta"><span>${esc(l ? tituloVisible(l) : 'Sin libro')}${p.pagina ? ' · p. ' + p.pagina : ''}</span><span>${cajitas(p)} ${esc(cuandoToca(p))}</span></span>
        </span></button>`;
    }).join('') : `<div class="vacio"><p>Ninguna palabra coincide.</p></div>`;
  }

  // ---------- Ventana: buscar una palabra ----------
  let idiomaBusqueda = 'en';
  let libroBusqueda = '';
  let ultimoResultado = null;
  let desdeCita = null; // { citaId, frase, pagina } cuando se busca tocando una palabra de una cita
  /** Desde una cita: busca la palabra tocada, con la frase de la cita y su página ya puestas. */
  function buscarDesdeCita({ libroId, palabra, frase, pagina, citaId }) {
    ventanaBuscar(libroId, { citaId, frase, pagina });
    $('#palabra-buscada').value = palabra;
    hacerBusqueda(libroId);
  }
  function ventanaBuscar(libroId, origen = null) {
    desdeCita = origen;
    if (origen?.pagina) paginaElegida[libroId || ''] = origen.pagina;
    libroBusqueda = libroId || '';
    const l = libroPorId(libroId);
    idiomaBusqueda = idiomaPorDefecto(l);
    abrirVentana({
      titulo: 'Buscar una palabra',
      cuerpo: `
        ${l ? `<p class="ayuda">En «${esc(tituloVisible(l))}»</p>` : ''}
        <div class="segmentos" id="idiomas-busqueda">${Object.entries(IDIOMAS).map(([k, v]) => `<button type="button" data-accion="idioma-busqueda" data-idioma="${k}" aria-pressed="${idiomaBusqueda === k}">${v.nombre}</button>`).join('')}</div>
        <form class="fila-campo" id="form-palabra"><input class="campo" id="palabra-buscada" placeholder="Escribe la palabra" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"><button class="boton principal" type="submit">Buscar</button></form>
        <div id="resultado-palabra"></div>`,
      pie: origen?.citaId
        ? `<button type="button" class="boton" data-accion="volver-a-cita" data-id="${esc(origen.citaId)}">${icono('atras')} Volver a la cita</button><span class="espacio"></span><button type="button" class="boton principal" data-accion="cerrar-ventana">Hecho</button>`
        : `<button type="button" class="boton principal" data-accion="cerrar-ventana">Hecho</button>`,
    });
    $('#form-palabra').addEventListener('submit', e => { e.preventDefault(); hacerBusqueda(libroId); });
    setTimeout(() => $('#palabra-buscada')?.focus(), 60);
  }

  async function hacerBusqueda(libroId) {
    const palabra = $('#palabra-buscada').value.trim();
    const cont = $('#resultado-palabra');
    if (!palabra) return;
    cont.innerHTML = `<p class="ayuda"><span class="cargando"></span> Buscando «${esc(palabra)}»…</p>`;
    const r = await buscar(palabra, idiomaBusqueda);
    if (!$('#resultado-palabra') || $('#palabra-buscada').value.trim() !== palabra) return;
    ultimoResultado = r;
    const ya = E.palabras.find(p => p.palabra.toLowerCase() === r.palabra.toLowerCase() && p.idioma === r.idioma && p.libroId === (libroId || ''));
    const nada = !r.traducciones.length && !r.definiciones.length;
    let html = '';
    if (r.sinRed) {
      html = `<div class="consejo">${icono('nube')}<p>Sin conexión. Puedo guardar «${esc(palabra)}» y buscar su significado cuando vuelva la cobertura.</p></div>`;
    } else if (nada) {
      html = `<div class="consejo">${icono('buscar')}<p>No encuentro «${esc(palabra)}» en ${esc(IDIOMAS[idiomaBusqueda].nombre.toLowerCase())}. ¿Está bien escrita y en el idioma correcto? Si es una forma conjugada, prueba con el infinitivo. Puedes guardarla igualmente y escribir tú la traducción.</p></div>`;
    } else {
      html = `<div class="tarjeta-resultado">
        ${r.desde ? `<p class="nota-pequena">Has buscado «${esc(r.desde)}»: es una forma de esta palabra.</p>` : ''}
        <div class="cab-resultado"><b class="palabra-grande">${articulo(r)}${esc(r.palabra)}</b>${insignia(r.idioma)}${botonHablar(articuloTexto(r) + r.palabra, r.idioma)}</div>
        ${lineaPlural(r) ? `<p class="ayuda" style="margin:0">${lineaPlural(r)}</p>` : ''}
        ${r.traducciones.length ? `<p class="traduccion">${esc(r.traducciones.join(', '))}</p>` : ''}
        ${r.verbo ? `<p class="formas-verbo">${esc(formasVerbo(r))}</p>${tablaVerbo(r)}` : ''}
        ${r.definiciones.length ? (ya ? `<ol class="definiciones">${r.definiciones.slice(0, 4).map(d => `<li>${d.tipo ? `<i>${esc(d.tipo)}</i> ` : ''}${esc(d.texto)}${d.ejemplo ? `<small>${esc(d.ejemplo)}</small>` : ''}</li>`).join('')}</ol>` : listaDefiniciones(r, { idTexto: 'definicion-manual' })) : ''}
        ${!r.definiciones.length && r.traducciones.length && !ya ? `<ol class="definiciones elegibles"><li class="def-nueva"><button type="button" class="def-escribir" data-accion="escribir-definicion" data-id-texto="definicion-manual">${icono('mas')} Escribir mi definición</button></li></ol>` : ''}
        ${r.definicionesEnIngles ? '<p class="nota-pequena">Definiciones en inglés (no la he encontrado en el diccionario en español).</p>' : (r.idioma !== 'es' && r.definiciones.length ? '<p class="nota-pequena">Definiciones en inglés, de Wiktionary.</p>' : '')}
        ${r.idioma === 'es' ? `<p class="nota-pequena">${r.fuente === 'RAE' ? 'Definiciones del Diccionario de la lengua española (RAE). ' : r.fuente === 'Wiktionary' ? 'Definiciones de Wiktionary (no la he encontrado en la RAE). ' : ''}${enlaceRAE(r.palabra)}</p>` : ''}
      </div>`;
    }
    if (ya) {
      html += `<div class="fila-campo"><span class="ayuda" style="flex:1">Ya la tienes guardada en este libro.</span><button type="button" class="boton" data-accion="ver-palabra" data-id="${ya.id}">Ver tarjeta</button></div>`;
    } else {
      html += `
        <label class="etiqueta-campo">Frase del libro donde aparece (opcional)
          <textarea class="campo" id="frase-palabra" rows="2" placeholder="Te ayudará a recordarla en contexto"></textarea></label>
        <div class="fila-campo" style="align-items:flex-end;flex-wrap:wrap">
          ${nada && !r.sinRed ? `<div style="flex:1 1 100%;display:flex;flex-direction:column;gap:10px">
            ${r.idioma === 'es' ? `<p class="nota-pequena" style="margin:0">${enlaceRAE(palabra)}: si está ahí, copia la definición y pégala abajo.</p>` : `<label class="etiqueta-campo">Traducción<input class="campo" id="traduccion-manual" placeholder="Escríbela tú"></label>`}
            <label class="etiqueta-campo"><span>Definición ${r.idioma === 'es' ? '' : '<span class="nota-pequena">(opcional)</span>'}</span><textarea class="campo" id="definicion-manual" rows="2" placeholder="Con tus palabras, o la que hayas encontrado en otro diccionario"></textarea></label>
            ${r.idioma === 'de' ? camposGenero('manual', r.genero || '', r.plural || '') : ''}
          </div>` : ''}
          <div class="etiqueta-campo">Página${(() => {
            const lb = libroPorId(libroId);
            const v = Math.max(paginaElegida[libroId || ''] || 0, lb?.avanceEn === 'porcentaje' ? 0 : (lb?.paginaActual || 0));
            return campoPagina({ id: 'pagina-palabra', valor: v, attrs: lb?.paginas ? `max="${lb.paginas}"` : '' });
          })()}</div>
          <span class="espacio"></span>
          <button type="button" class="boton principal" data-accion="guardar-palabra" data-libro="${esc(libroId || '')}">${icono('tarjetas')} Guardar tarjeta</button>
        </div>`;
    }
    cont.innerHTML = html;
    if (desdeCita?.frase && $('#frase-palabra')) $('#frase-palabra').value = desdeCita.frase;
    // la página que elijas se recuerda mientras buscas varias palabras seguidas
    $('#pagina-palabra')?.addEventListener('input', e => { paginaElegida[libroId || ''] = parseInt(e.target.value, 10) || 0; });
  }

  // ---------- Ventana: una palabra ----------
  function ventanaPalabra(id) {
    const p = E.palabras.find(x => x.id === id);
    if (!p) return;
    const l = libroPorId(p.libroId);
    abrirVentana({
      titulo: 'Tarjeta',
      cuerpo: `
        <div class="cab-resultado"><b class="palabra-grande">${articulo(p)}${esc(p.palabra)}</b>${insignia(p.idioma)}${botonHablar(articuloTexto(p) + p.palabra, p.idioma)}</div>
        ${lineaPlural(p) ? `<p class="ayuda" style="margin:0">${lineaPlural(p)}</p>` : ''}
        ${p.verbo ? `<p class="formas-verbo">${esc(formasVerbo(p))}</p>${tablaVerbo(p)}` : ''}
        ${p.pendiente ? `<div class="consejo">${icono('nube')}<p>Guardada sin conexión: buscaré su significado cuando vuelva la cobertura.</p></div>` : ''}
        ${p.idioma === 'es' && !(p.traducciones || []).length ? '' : `<label class="etiqueta-campo">${p.idioma === 'es' ? 'Significado corto' : 'Traducción (separa varias con comas)'}
          <input class="campo" id="p-traduccion" value="${esc((p.traducciones || []).join(', '))}" placeholder="${p.idioma === 'es' ? 'Opcional' : 'Escribe la traducción'}"></label>`}
        <div class="etiqueta-campo"><span>Definiciones</span>${listaDefiniciones(p, { idTexto: 'p-definicion', palabraId: p.id })}</div>
        ${bloqueImagen(p)}
        ${p.idioma === 'es' ? `<p class="nota-pequena" style="margin:0">${p.fuente === 'RAE' ? 'Definiciones de la RAE. ' : ''}${enlaceRAE(p.palabra)}</p>` : ''}
        ${p.idioma === 'de' && !p.verbo ? camposGenero('p', p.genero || '', p.plural || '') : ''}
        <label class="etiqueta-campo">Frase del libro<textarea class="campo" id="p-frase" rows="2">${esc(p.frase)}</textarea></label>
        <div class="dos">
          <div class="etiqueta-campo">Página${campoPagina({ id: 'p-pagina', valor: p.pagina, attrs: libroPorId(p.libroId)?.paginas ? `max="${libroPorId(p.libroId).paginas}"` : '' })}</div>
          <label class="etiqueta-campo">Libro<input class="campo" value="${esc(l ? tituloVisible(l) : 'Sin libro')}" disabled></label>
        </div>
        <label class="etiqueta-campo">Nota<textarea class="campo" id="p-nota" rows="2" placeholder="Un truco para recordarla, una palabra parecida…">${esc(p.nota)}</textarea></label>
        <p class="ayuda">${cajitas(p)} Próximo repaso: ${esc(cuandoToca(p))} · ${p.aciertos || 0} aciertos, ${p.fallos || 0} fallos</p>`,
      pie: `<div class="confirmar" id="zona-borrar-palabra"><button type="button" class="boton peligro" data-accion="pedir-borrar-palabra" data-id="${p.id}">${icono('papelera')} Borrar</button></div>
        <span class="espacio"></span>
        ${!p.pendiente ? `<button type="button" class="boton" data-accion="rebuscar-palabra" data-id="${p.id}">Buscar otra vez</button>` : ''}
        <button type="button" class="boton principal" data-accion="cerrar-ventana">Hecho</button>`,
    });
    const guardarCampos = () => {
      if ($('#p-traduccion')) p.traducciones = $('#p-traduccion').value.split(',').map(t => t.trim()).filter(Boolean);
      p.frase = $('#p-frase').value;
      p.nota = $('#p-nota').value;
      p.pagina = parseInt($('#p-pagina').value, 10) || 0;
      if ($('#p-definicion')) {
        const def = $('#p-definicion').value.trim();
        if (def) { if (!p.miDefinicion && p.acepcion === undefined && p.definiciones?.length) p.acepcion = 'mia'; p.miDefinicion = def; }
        else { delete p.miDefinicion; if (p.acepcion === 'mia') delete p.acepcion; }
      }
      if ($('#p-genero')) {
        p.genero = $('#p-genero').value;
        p.plural = $('#p-plural').value.trim();
        const cab = $('.ventana .cab-resultado .palabra-grande');
        if (cab) cab.innerHTML = articulo(p) + esc(p.palabra);
      }
      guardar(p);
    };
    ['#p-traduccion', '#p-frase', '#p-nota', '#p-pagina', '#p-definicion', '#p-genero', '#p-plural'].forEach(s => $(s)?.addEventListener('input', guardarCampos));
    $('#p-genero')?.addEventListener('change', guardarCampos);
  }

  // ---------- Repaso: opciones ----------
  const MODOS = {
    ver: { nombre: 'Ver y recordar', nota: 'Ves la palabra y piensas qué significa' },
    reves: { nombre: 'Al revés', nota: 'Ves el significado y piensas la palabra' },
    escribir: { nombre: 'Escribir', nota: 'Ves el significado y escribes la palabra' },
    genero: { nombre: 'der, die, das', nota: 'Eliges el artículo de los sustantivos alemanes' },
    verbos: { nombre: 'Verbos', nota: 'Escribes el Präteritum y el Perfekt de los verbos alemanes' },
  };
  const QUE = { hoy: 'Las de hoy', todas: 'Todas', dificiles: 'Las difíciles', nuevas: 'Las nuevas' };
  const OPCIONES_INICIALES = { que: 'hoy', modo: 'ver', cuantas: '20', voz: false };
  function opcionesGuardadas() {
    try { return { ...OPCIONES_INICIALES, ...JSON.parse(ajuste.leer('opcionesRepaso') || '{}') }; } catch { return { ...OPCIONES_INICIALES }; }
  }
  const esDificil = p => (p.fallos || 0) > 0 && (p.caja || 0) <= 2;
  const esNueva = p => !(p.aciertos || 0) && !(p.fallos || 0);
  const esSustantivoAleman = p => p.idioma === 'de' && !!ARTICULOS[p.genero];
  const esVerboAleman = p => p.idioma === 'de' && !!(p.verbo?.prat && p.verbo?.part);
  function seleccion(ambito, que, modo) {
    let l = modo === 'genero' ? ambito.filter(esSustantivoAleman) : modo === 'verbos' ? ambito.filter(esVerboAleman) : ambito;
    if (que === 'hoy') l = pendientesDeRepaso(l);
    if (que === 'dificiles') l = l.filter(esDificil);
    if (que === 'nuevas') l = l.filter(esNueva);
    return l;
  }

  // ---------- Estadísticas ----------
  const hoyClave = (d = new Date()) => d.toLocaleDateString('sv-SE'); // AAAA-MM-DD en hora local
  function registro() {
    try { return JSON.parse(ajuste.leer('registroRepaso') || '{}'); } catch { return {}; }
  }
  function anotarRepaso(n) {
    const r = registro();
    r[hoyClave()] = (r[hoyClave()] || 0) + n;
    ajuste.guardar('registroRepaso', JSON.stringify(r));
  }
  function racha() {
    const r = registro();
    const d = new Date();
    if (!r[hoyClave(d)]) d.setDate(d.getDate() - 1); // si hoy aún no has repasado, cuenta hasta ayer
    let n = 0;
    while (r[hoyClave(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function estadisticasHTML(ambito) {
    const dominadas = ambito.filter(p => (p.caja || 0) >= 4).length;
    const nuevas = ambito.filter(esNueva).length;
    const aprendiendo = ambito.length - dominadas - nuevas;
    const r = racha();
    const hoy = registro()[hoyClave()] || 0;
    const aciertos = ambito.reduce((a, p) => a + (p.aciertos || 0), 0);
    const intentos = aciertos + ambito.reduce((a, p) => a + (p.fallos || 0), 0);
    return `<div class="seccion"><h2>Tu progreso</h2>
      <div class="estadisticas">
        <div><b>${r}</b><small>${r === 1 ? 'día seguido' : 'días seguidos'}</small></div>
        <div><b>${hoy}</b><small>repasadas hoy</small></div>
        <div><b>${dominadas}</b><small>dominadas</small></div>
        <div><b>${aprendiendo}</b><small>aprendiendo</small></div>
        <div><b>${nuevas}</b><small>nuevas</small></div>
        <div><b>${intentos ? Math.round(aciertos / intentos * 100) + ' %' : '—'}</b><small>aciertos</small></div>
      </div>
      <div class="barra-niveles" title="Dominadas, aprendiendo y nuevas">
        <i class="dominadas" style="flex:${dominadas}"></i><i class="aprendiendo" style="flex:${aprendiendo}"></i><i class="nuevas" style="flex:${nuevas}"></i>
      </div></div>`;
  }

  let ambitoRepaso = { libroId: '', idioma: '' };
  function ventanaOpcionesRepaso(libroId, idioma) {
    ambitoRepaso = { libroId: libroId || '', idioma: idioma || '' };
    const ambito = E.palabras.filter(p => (!ambitoRepaso.libroId || p.libroId === ambitoRepaso.libroId) && (!ambitoRepaso.idioma || p.idioma === ambitoRepaso.idioma));
    if (!ambito.length) { avisar('No hay palabras que repasar'); return; }
    const o = opcionesGuardadas();
    const hayGenero = ambito.some(esSustantivoAleman);
    if (o.modo === 'genero' && !hayGenero) o.modo = 'ver';
    const hayVerbos = ambito.some(esVerboAleman);
    if (o.modo === 'verbos' && !hayVerbos) o.modo = 'ver';
    const l = libroPorId(ambitoRepaso.libroId);
    abrirVentana({
      titulo: l ? 'Repasar: ' + tituloVisible(l) : 'Repasar palabras',
      cuerpo: `
        <div class="seccion"><h2>Qué tarjetas</h2>
          <div class="opciones-repaso">${Object.entries(QUE).map(([k, t]) => {
            const n = seleccion(ambito, k, o.modo).length;
            return `<button type="button" data-accion="opcion-repaso" data-grupo="que" data-valor="${k}" aria-pressed="${o.que === k}" ${n ? '' : 'class="vacia"'}><b>${n}</b><small>${t}</small></button>`;
          }).join('')}</div></div>
        <div class="seccion"><h2>Cómo</h2>
          <div class="estados">${Object.entries(MODOS).filter(([k]) => (k !== 'genero' || hayGenero) && (k !== 'verbos' || hayVerbos)).map(([k, m]) => `<button type="button" class="estado" data-accion="opcion-repaso" data-grupo="modo" data-valor="${k}" aria-pressed="${o.modo === k}"><span><b>${m.nombre}</b><small>${m.nota}</small></span></button>`).join('')}</div></div>
        <div class="seccion"><h2>Cuántas como máximo</h2>
          <div class="segmentos" style="grid-template-columns:repeat(4,1fr)">${['10', '20', '50', 'todas'].map(k => `<button type="button" data-accion="opcion-repaso" data-grupo="cuantas" data-valor="${k}" aria-pressed="${o.cuantas === k}">${k === 'todas' ? 'Todas' : k}</button>`).join('')}</div></div>
        ${puedeHablar() ? `<label class="interruptor"><input type="checkbox" id="opcion-voz" ${o.voz ? 'checked' : ''}> Leer cada palabra en voz alta</label>` : ''}
        ${estadisticasHTML(ambito)}`,
      pie: `<span class="espacio"></span><button type="button" class="boton principal grande" data-accion="empezar-repaso">Empezar</button>`,
    });
    $('#opcion-voz')?.addEventListener('change', e => {
      const x = opcionesGuardadas();
      x.voz = e.target.checked;
      ajuste.guardar('opcionesRepaso', JSON.stringify(x));
    });
  }

  function empezarRepaso() {
    const o = opcionesGuardadas();
    const ambito = E.palabras.filter(p => (!ambitoRepaso.libroId || p.libroId === ambitoRepaso.libroId) && (!ambitoRepaso.idioma || p.idioma === ambitoRepaso.idioma));
    let lista = seleccion(ambito, o.que, o.modo);
    if (!lista.length) {
      avisar(o.que === 'hoy' ? 'Hoy no te toca ninguna: elige «Todas» o «Las difíciles»' : 'No hay tarjetas de ese tipo');
      return;
    }
    // las más atrasadas primero, con algo de mezcla
    lista = [...lista].sort((a, b) => String(a.proxima).localeCompare(String(b.proxima)))
      .map((p, i) => ({ p, k: i + Math.random() * 4 })).sort((a, b) => a.k - b.k).map(x => x.p);
    if (o.cuantas !== 'todas') lista = lista.slice(0, parseInt(o.cuantas, 10));
    sesionRepaso(lista, o);
  }

  // ---------- Repaso: la sesión ----------
  const quitarAcentos = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '');
  function normalizar(t, idioma) {
    let s = String(t || '').trim().toLowerCase().replace(/[.,;:!?¡¿"'«»()]/g, '').replace(/\s+/g, ' ');
    s = s.replace(/^(der|die|das|the|a|an|to|el|la|los|las|un|una)\s+/, '');
    if (idioma === 'de') s = s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
    return s;
  }
  function distancia(a, b) {
    const m = a.length;
    const n = b.length;
    const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
    }
    return d[m][n];
  }
  /** Compara lo escrito con la palabra: 'bien', 'casi' (acentos o una letra) o 'mal'. */
  function comprobar(escrito, p) {
    const a = normalizar(escrito, p.idioma);
    const b = normalizar(p.palabra, p.idioma);
    if (!a) return 'mal';
    if (a === b) return 'bien';
    if (quitarAcentos(a) === quitarAcentos(b)) return 'casi';
    if (b.length >= 5 && distancia(a, b) === 1) return 'casi';
    return 'mal';
  }
  function fraseOculta(frase, palabra) {
    if (!frase) return '';
    const patron = palabra.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { return esc(frase).replace(new RegExp(patron, 'gi'), '<span class="hueco">_____</span>'); } catch { return esc(frase); }
  }

  function sesionRepaso(lista, o) {
    let cola = [...lista];
    const total = cola.length;
    const vueltas = new Map();
    const cuenta = { bien: 0, dificil: 0, otra: 0 };
    let fase = 'pregunta'; // pregunta | respuesta
    let resultado = null; // para «escribir» y «der, die, das»
    let escrito = '';
    let anotadas = 0;

    const significadoHTML = p => `
      ${p.imagen?.url ? `<img class="imagen-tarjeta" src="${esc(p.imagen.url)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
      <span class="traduccion">${esc(resumenSignificado(p))}</span>
      ${(() => {
        const extra = p.traducciones?.length ? defPrincipal(p) : defSegunda(p);
        return extra ? `<span class="def-tarjeta">${esc(extra)}</span>` : '';
      })()}`;
    const palabraHTML = (p, conArticulo) => `<b class="palabra-tarjeta">${conArticulo ? articulo(p) : ''}${esc(p.palabra)}</b>
      ${conArticulo && lineaPlural(p) ? `<span class="nota-pequena">${lineaPlural(p)}</span>` : ''}
`;
    const bloqueVerbo = p => (p.idioma === 'de' && p.verbo ? `<span class="formas-verbo">${esc(formasVerbo(p))}</span>${tablaVerbo(p)}` : '');
    const pie = p => {
      const l = libroPorId(p.libroId);
      return `<span class="nota-pequena">${esc(l ? tituloVisible(l) : '')}${p.pagina ? ' · p. ' + p.pagina : ''}</span>`;
    };
    const decir = p => { if (o.voz) hablar(articuloTexto(p) + p.palabra, p.idioma); };

    const pintar = () => {
      const cuerpo = $('#ventana-cuerpo');
      const piePag = $('#ventana-pie');
      if (!cuerpo) return;
      if (!cola.length) return terminar();
      const p = cola[0];
      const hecho = total - cola.length;
      const cabecera = `<div class="progreso-repaso"><span style="width:${Math.round(hecho / total * 100)}%"></span></div>
        <p class="ayuda" style="text-align:center">${MODOS[o.modo].nombre} · ${hecho + 1} de ${total}${vueltas.get(p.id) ? ' · otra vez' : ''}</p>`;
      let cara = '';
      let reverso = '';
      if (o.modo === 'ver') {
        cara = `${insignia(p.idioma)}${palabraHTML(p, false)}${p.frase ? `<span class="frase-tarjeta">${fraseMarcada(p.frase, p.palabra)}</span>` : ''}`;
        reverso = `${p.idioma === 'de' && p.genero ? palabraHTML(p, true) : ''}${significadoHTML(p)}${bloqueVerbo(p)}${p.nota ? `<span class="def-tarjeta"><i>${esc(p.nota)}</i></span>` : ''}${pie(p)}`;
      } else if (o.modo === 'reves' || o.modo === 'escribir') {
        cara = `${insignia(p.idioma)}${significadoHTML(p)}${p.frase ? `<span class="frase-tarjeta">${fraseOculta(p.frase, p.palabra)}</span>` : ''}`;
        reverso = `${palabraHTML(p, true)}${bloqueVerbo(p)}${resultado && o.modo === 'escribir' ? `<span class="veredicto ${resultado}">${resultado === 'bien' ? '¡Correcto!' : resultado === 'casi' ? `Casi: escribiste «${esc(escrito)}»` : `Escribiste «${esc(escrito || '—')}»`}</span>` : ''}${p.nota ? `<span class="def-tarjeta"><i>${esc(p.nota)}</i></span>` : ''}${pie(p)}`;
      } else if (o.modo === 'verbos') {
        cara = `${insignia(p.idioma)}<b class="palabra-tarjeta">${esc(p.palabra)}</b><span class="def-tarjeta">${esc(resumenSignificado(p))}</span>`;
        const v = resultadoVerbo || {};
        const veredicto = (r, esperado, tuyo) => (r === 'bien' ? '<span class="veredicto bien">✓</span>' : `<span class="veredicto ${r}">${r === 'casi' ? 'Casi' : '✗'}${tuyo ? ': escribiste «' + esc(tuyo) + '»' : ''}</span>`);
        reverso = `<span class="formas-verbo">${esc(formasVerbo(p))}</span>
          <table class="tabla-verbo"><tr><th>Präteritum</th><td>er ${esc(p.verbo.prat)} ${veredicto(v.prat, p.verbo.prat, v.tuyoPrat)}</td></tr>
          <tr><th>Perfekt</th><td>er ${esc(perfektDe(p))} ${veredicto(v.perf, perfektDe(p), v.tuyoPerf)}</td></tr></table>${tablaVerbo(p)}`;
      } else {
        cara = `${insignia(p.idioma)}<b class="palabra-tarjeta">${esc(p.palabra)}</b><span class="def-tarjeta">${esc(resumenSignificado(p))}</span>`;
        reverso = `${palabraHTML(p, true)}<span class="veredicto ${resultado}">${resultado === 'bien' ? '¡Correcto!' : 'Era ' + ARTICULOS[p.genero]}</span>`;
      }
      const respondida = fase === 'respuesta';
      cuerpo.innerHTML = `${cabecera}
        <div class="tarjeta-flash ${respondida ? 'girada' : ''}" ${o.modo === 'ver' || o.modo === 'reves' ? 'role="button" tabindex="0" data-accion="girar-tarjeta"' : ''}>
          <span class="cara">${cara}${!respondida && (o.modo === 'ver' || o.modo === 'reves') ? '<span class="nota-pequena">Toca para ver la respuesta</span>' : ''}</span>
          ${respondida ? `<span class="reverso">${reverso}</span>` : ''}
        </div>
        ${o.modo === 'verbos' && !respondida ? `<form class="form-verbo" id="form-verbo">
          <label class="etiqueta-campo">Präteritum<span class="fila-campo"><span class="prefijo">er</span><input class="campo" id="verbo-prat" placeholder="ging" autocomplete="off" autocapitalize="off" spellcheck="false" lang="de" enterkeyhint="next"></span></label>
          <label class="etiqueta-campo">Perfekt<span class="fila-campo"><span class="prefijo">er</span><input class="campo" id="verbo-perf" placeholder="ist gegangen" autocomplete="off" autocapitalize="off" spellcheck="false" lang="de" enterkeyhint="done"></span></label>
          <button class="boton principal" type="submit">Comprobar</button></form>` : ''}
        ${o.modo === 'escribir' && !respondida ? `<form class="fila-campo" id="form-escribir"><input class="campo" id="respuesta-escrita" placeholder="Escribe la palabra" autocomplete="off" autocapitalize="off" spellcheck="false" lang="${p.idioma}" enterkeyhint="done"><button class="boton principal" type="submit">Comprobar</button></form>` : ''}
        ${puedeHablar() && respondida ? `<div style="text-align:center">${botonHablar(articuloTexto(p) + p.palabra, p.idioma)}</div>` : ''}`;

      if (o.modo === 'verbos') {
        piePag.innerHTML = respondida
          ? `<span class="espacio"></span><button type="button" class="boton principal grande" data-accion="siguiente-genero">Siguiente</button>`
          : `<button type="button" class="boton plano" data-accion="no-lo-se">No lo sé</button><span class="espacio"></span>`;
      } else if (o.modo === 'genero') {
        piePag.innerHTML = respondida
          ? `<span class="espacio"></span><button type="button" class="boton principal grande" data-accion="siguiente-genero">Siguiente</button>`
          : `<div class="botones-genero">${['m', 'f', 'n'].map(g => `<button type="button" class="boton art-boton art-${g}" data-accion="elegir-genero" data-genero="${g}">${ARTICULOS[g]}</button>`).join('')}</div>`;
      } else if (!respondida) {
        piePag.innerHTML = o.modo === 'escribir'
          ? `<button type="button" class="boton plano" data-accion="no-lo-se">No lo sé</button><span class="espacio"></span>`
          : `<button type="button" class="boton principal grande" style="flex:1" data-accion="girar-tarjeta">Ver respuesta</button>`;
      } else {
        const sugerida = o.modo === 'escribir' ? { bien: 'bien', casi: 'dificil', mal: 'otra' }[resultado] : '';
        piePag.innerHTML = `<div class="botones-nota">
          <button type="button" class="boton nota-otra ${sugerida === 'otra' ? 'sugerida' : ''}" data-accion="nota-repaso" data-nota="otra"><b>Otra vez</b><small>No me la sabía</small></button>
          <button type="button" class="boton nota-dificil ${sugerida === 'dificil' ? 'sugerida' : ''}" data-accion="nota-repaso" data-nota="dificil"><b>Difícil</b><small>Mañana</small></button>
          <button type="button" class="boton nota-bien ${sugerida === 'bien' ? 'sugerida' : ''}" data-accion="nota-repaso" data-nota="bien"><b>Bien</b><small>${esc(proximoSiBien(p))}</small></button>
        </div>`;
      }
      if (o.modo === 'verbos' && !respondida) {
        const a = $('#verbo-prat');
        const b = $('#verbo-perf');
        a.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); b.focus(); } });
        $('#form-verbo').addEventListener('submit', e => { e.preventDefault(); comprobarVerbo(a.value, b.value); });
        a.focus();
      }
      if (o.modo === 'escribir' && !respondida) {
        const i = $('#respuesta-escrita');
        $('#form-escribir').addEventListener('submit', e => { e.preventDefault(); escribirRespuesta(i.value); });
        i.focus();
      }
      if (!respondida && (o.modo === 'ver' || o.modo === 'genero')) decir(p);
      if (respondida && (o.modo === 'reves' || o.modo === 'escribir')) decir(p);
    };

    let resultadoVerbo = null;
    const limpia = t => String(t || '').toLowerCase().replace(/^\s*(er|sie|es)\s+/, '').replace(/\s+/g, ' ').trim();
    const comprobarVerbo = (prat, perf) => {
      const p = cola[0];
      const v = p.verbo;
      const auxEsperado = perfektDe(p).split(' ')[0];
      const rp = limpia(prat) === limpia(v.prat) ? 'bien' : comprobar(limpia(prat), { ...p, palabra: v.prat }) === 'casi' ? 'casi' : 'mal';
      const tu = limpia(perf);
      let rf = 'mal';
      const opciones = auxEsperado.split('/').map(x => limpia(x + ' ' + v.part));
      if (opciones.includes(tu)) rf = 'bien';
      else if (tu.endsWith(limpia(v.part))) rf = 'casi'; // el participio bien, el auxiliar no (o falta)
      else if (comprobar(tu, { ...p, palabra: perfektDe(p) }) === 'casi') rf = 'casi';
      resultadoVerbo = { prat: rp, perf: rf, tuyoPrat: rp === 'bien' ? '' : prat.trim(), tuyoPerf: rf === 'bien' ? '' : perf.trim() };
      resultado = rp === 'bien' && rf === 'bien' ? 'bien' : 'mal';
      p.verboAciertos = (p.verboAciertos || 0) + (resultado === 'bien' ? 1 : 0);
      p.verboFallos = (p.verboFallos || 0) + (resultado === 'bien' ? 0 : 1);
      guardar(p);
      cuenta[resultado === 'bien' ? 'bien' : 'otra']++;
      anotadas++;
      fase = 'respuesta';
      pintar();
    };
    const proximoSiBien = p => {
      const d = INTERVALOS[Math.min(INTERVALOS.length - 1, (p.caja || 0) + 1)];
      return d === 1 ? 'Mañana' : `En ${d} días`;
    };
    const girar = () => {
      if (o.modo !== 'ver' && o.modo !== 'reves') return;
      fase = fase === 'pregunta' ? 'respuesta' : 'pregunta';
      pintar();
    };
    const escribirRespuesta = texto => {
      escrito = texto.trim();
      resultado = comprobar(escrito, cola[0]);
      fase = 'respuesta';
      pintar();
    };
    const responder = nota => {
      const p = cola.shift();
      calificar(p, nota);
      p.ultimoRepaso = ahora();
      cuenta[nota]++;
      anotadas++;
      if (nota === 'otra' && (vueltas.get(p.id) || 0) < 2) {
        vueltas.set(p.id, (vueltas.get(p.id) || 0) + 1);
        cola.splice(Math.min(cola.length, 3), 0, p); // vuelve a salir dentro de poco
      }
      fase = 'pregunta';
      resultado = null;
      escrito = '';
      pintar();
    };
    const elegirGenero = g => {
      const p = cola[0];
      resultado = g === p.genero ? 'bien' : 'mal';
      p.generoAciertos = (p.generoAciertos || 0) + (resultado === 'bien' ? 1 : 0);
      p.generoFallos = (p.generoFallos || 0) + (resultado === 'bien' ? 0 : 1);
      guardar(p);
      cuenta[resultado === 'bien' ? 'bien' : 'otra']++;
      anotadas++;
      fase = 'respuesta';
      pintar();
    };
    const siguienteGenero = () => {
      const p = cola.shift();
      if (resultado === 'mal' && (vueltas.get(p.id) || 0) < 1) {
        vueltas.set(p.id, 1);
        cola.splice(Math.min(cola.length, 3), 0, p);
      }
      fase = 'pregunta';
      resultado = null;
      resultadoVerbo = null;
      pintar();
    };
    const terminar = () => {
      const hechas = cuenta.bien + cuenta.dificil + cuenta.otra;
      if (anotadas) anotarRepaso(anotadas);
      anotadas = 0;
      const r = racha();
      $('#ventana-cuerpo').innerHTML = `<div class="vacio">${icono('tarjetas', 'grande-icono')}<h2>¡Repaso terminado!</h2>
        <p>${o.modo === 'genero' || o.modo === 'verbos'
          ? `${cuenta.bien} de ${hechas} ${o.modo === 'verbos' ? 'verbos con las dos formas bien' : 'artículos acertados'}.`
          : `${hechas === 1 ? '1 respuesta' : hechas + ' respuestas'}: ${cuenta.bien} bien, ${cuenta.dificil === 1 ? '1 difícil' : cuenta.dificil + ' difíciles'}, ${cuenta.otra} para repetir.`}</p>
        ${r > 1 ? `<p><b>${r} días seguidos</b> repasando.</p>` : ''}
        <p class="ayuda">${o.modo === 'genero' || o.modo === 'verbos' ? 'Esta práctica no cambia cuándo te toca cada tarjeta.' : 'Las que sabías volverán más adelante; las difíciles, mañana.'}</p></div>`;
      $('#ventana-pie').innerHTML = `<button type="button" class="boton" data-accion="repasar" data-libro="${esc(ambitoRepaso.libroId)}" data-idioma="${esc(ambitoRepaso.idioma)}">Otro repaso</button>
        <span class="espacio"></span><button type="button" class="boton principal" data-accion="cerrar-ventana">Cerrar</button>`;
    };

    const teclas = e => {
      if (e.target.closest('input, textarea')) return;
      if (o.modo === 'verbos') {
        if (fase === 'respuesta' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); siguienteGenero(); }
        return;
      }
      if (o.modo === 'genero') {
        if (fase === 'pregunta' && ['1', '2', '3'].includes(e.key)) elegirGenero({ 1: 'm', 2: 'f', 3: 'n' }[e.key]);
        else if (fase === 'respuesta' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); siguienteGenero(); }
        return;
      }
      if (fase === 'pregunta' && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); girar(); return; }
      if (fase === 'respuesta' && ['1', '2', '3'].includes(e.key)) responder({ 1: 'otra', 2: 'dificil', 3: 'bien' }[e.key]);
    };
    abrirVentana({
      titulo: 'Repaso',
      cuerpo: '',
      pie: ' ',
      alCerrar: () => {
        document.removeEventListener('keydown', teclas);
        if (anotadas) anotarRepaso(anotadas);
        Palabras._sesion = null;
        if (E.vista === 'palabras') pintarColumna(); else pintarFicha();
      },
    });
    document.addEventListener('keydown', teclas);
    Palabras._sesion = { girar, responder, elegirGenero, siguienteGenero, noLoSe: () => (o.modo === 'verbos' ? comprobarVerbo('', '') : escribirRespuesta('')) };
    pintar();
  }

  // ---------- Exportar ----------
  const textoFrente = p => articuloTexto(p) + p.palabra;
  function textoReverso(p, html) {
    const partes = [(p.traducciones || []).join(', ') || defPrincipal(p)];
    if (p.idioma === 'de' && p.genero) partes.push(p.plural ? 'Plural: die ' + p.plural : 'Sin plural');
    if (p.verbo) partes.push(textoVerbo(p));
    if (p.traducciones?.length && defPrincipal(p)) partes.push(defPrincipal(p));
    if (p.frase) partes.push(html ? `<i>${esc(p.frase)}</i>` : p.frase);
    return partes.filter(Boolean).join(html ? '<br>' : ' — ');
  }
  function csvAnki() {
    return csv([
      ['Palabra', 'Significado', 'Definición', 'Frase', 'Libro', 'Idioma'],
      ...E.palabras.map(p => [textoFrente(p), (p.traducciones || []).join(', '), defPrincipal(p), p.frase, tituloVisible(libroPorId(p.libroId) || { titulo: '' }), IDIOMAS[p.idioma]?.nombre || p.idioma]),
    ]);
  }
  /** Archivo de texto que Anki importa directamente (Archivo → Importar). */
  function txtAnki(lista) {
    const limpia = t => String(t || '').replace(/[\t\r\n]+/g, ' ');
    const etiqueta = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/^_|_$/g, '');
    const lineas = ['#separator:tab', '#html:true', '#columns:Frente\tReverso\tEtiquetas', '#tags column:3'];
    for (const p of lista) {
      const l = libroPorId(p.libroId);
      const tags = ['MisLibros', IDIOMAS[p.idioma]?.nombre || p.idioma, l ? etiqueta(tituloVisible(l)) : ''].filter(Boolean).join(' ');
      lineas.push([limpia(esc(textoFrente(p))), limpia(textoReverso(p, true)), tags].join('\t'));
    }
    return lineas.join('\n') + '\n';
  }
  /** Texto para pegar en Quizlet (Crear → Importar): término, tabulador, definición. */
  function textoQuizlet(lista) {
    return lista.map(p => `${textoFrente(p)}\t${textoReverso(p, false).replace(/[\t\n]+/g, ' ')}`).join('\n');
  }
  function ventanaExportar() {
    const lista = filtradas();
    abrirVentana({
      titulo: 'Llevar a otra app',
      cuerpo: `
        <p class="ayuda">Se exportan las <b>${lista.length}</b> palabras que tienes a la vista (según los filtros de idioma y libro).</p>
        <div class="bloque-copia">
          <h3 class="seccion" style="margin:0;font-size:15px">Anki</h3>
          <p class="ayuda">Descarga el archivo y, en Anki (ordenador, AnkiMobile o AnkiDroid), usa <b>Archivo → Importar</b>. Las columnas y las etiquetas (idioma y libro) se reconocen solas. Elige el tipo de nota «Básico» o «Básico (con tarjeta inversa)».</p>
          <div class="botones"><button type="button" class="boton principal" data-accion="exportar-palabras" data-formato="anki">${icono('descargar')} Archivo para Anki</button></div>
        </div>
        <div class="bloque-copia">
          <h3 class="seccion" style="margin:0;font-size:15px">Quizlet</h3>
          <p class="ayuda">Copia la lista y, en Quizlet, crea un set y pulsa <b>Importar</b>. Pega el texto y elige «Tabulador» entre término y definición y «Nueva línea» entre tarjetas.</p>
          <div class="botones"><button type="button" class="boton" data-accion="exportar-palabras" data-formato="quizlet">${icono('copiar')} Copiar para Quizlet</button></div>
        </div>
        <div class="bloque-copia">
          <h3 class="seccion" style="margin:0;font-size:15px">Hoja de cálculo</h3>
          <div class="botones"><button type="button" class="boton" data-accion="exportar-palabras" data-formato="csv">${icono('descargar')} Archivo .csv</button></div>
        </div>`,
      pie: `<span class="espacio"></span><button type="button" class="boton principal" data-accion="cerrar-ventana">Hecho</button>`,
    });
  }

  // ---------- Acciones ----------
  Object.assign(acciones, {
    'buscar-palabra': b => ventanaBuscar(b.dataset.libro || E.sel || ''),
    'volver-a-cita': b => ventanaCita(b.dataset.id),
    'idioma-busqueda': b => {
      idiomaBusqueda = b.dataset.idioma;
      ajuste.guardar('ultimoIdioma', idiomaBusqueda);
      $$('#idiomas-busqueda button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.idioma === idiomaBusqueda)));
      if ($('#palabra-buscada')?.value.trim()) hacerBusqueda(libroBusqueda);
      else $('#palabra-buscada')?.focus();
    },
    'guardar-palabra': async b => {
      const r = ultimoResultado;
      if (!r) return;
      const libroId = b.dataset.libro || '';
      const manual = $('#traduccion-manual')?.value.trim();
      if (manual) r.traducciones = manual.split(',').map(t => t.trim()).filter(Boolean);
      const defManual = $('#definicion-manual')?.value.trim();
      if (defManual) r.miDefinicion = defManual;
      const eleccion = leerEleccion($('#resultado-palabra .definiciones.elegibles'));
      if ($('#manual-genero')) { r.genero = $('#manual-genero').value; r.plural = $('#manual-plural').value.trim(); }
      const p = nuevaPalabra(r, libroId, $('#frase-palabra')?.value.trim(), parseInt($('#pagina-palabra')?.value, 10) || 0);
      if (eleccion.acepcion !== undefined && (eleccion.acepcion !== 'mia' || p.miDefinicion)) p.acepcion = eleccion.acepcion;
      else if (p.miDefinicion && p.definiciones?.length) p.acepcion = 'mia';
      if (eleccion.ocultas?.length) p.ocultas = eleccion.ocultas;
      E.palabras.push(p);
      await guardar(p);
      const lp = libroPorId(libroId);
      if (lp) {
        await marcarLeyendo(lp);
        if (await avanzarHasta(lp, { pagina: p.pagina })) avisar(`Guardada. Vas por la página ${p.pagina}`);
      }
      const l = libroPorId(libroId);
      if (l && l.idioma !== r.idioma) { l.idioma = r.idioma; guardarLibro(l, true); }
      ajuste.guardar('ultimoIdioma', r.idioma);
      avisar(`Guardada: ${p.palabra}`);
      // lista para la siguiente palabra
      $('#palabra-buscada').value = '';
      $('#resultado-palabra').innerHTML = `<p class="ayuda">${icono('check', 'ok')} «${esc(p.palabra)}» guardada. Escribe otra palabra.</p>`;
      $('#palabra-buscada').focus();
      ultimoResultado = null;
    },
    'ver-palabra': b => ventanaPalabra(b.dataset.id),
    'buscar-imagen': b => { const p = E.palabras.find(x => x.id === b.dataset.id); if (p) mostrarCandidatos(p); },
    'cerrar-candidatos': () => { const z = $('#candidatos-imagen'); if (z) z.innerHTML = ''; },
    'elegir-imagen': async b => {
      const p = E.palabras.find(x => x.id === b.dataset.id);
      const c = candidatosImagen[+b.dataset.i];
      if (!p || !c) return;
      b.classList.add('cargando');
      const url = await imagenLocal(c.url, c.pictograma);
      await ponerImagen(p, { url, fuente: c.fuente, credito: c.credito, ...(c.enlace ? { enlace: c.enlace } : {}) });
    },
    'quitar-imagen': async b => { const p = E.palabras.find(x => x.id === b.dataset.id); if (p) { delete p.imagen; await guardar(p); $('#bloque-imagen').outerHTML = bloqueImagen(p); } },
    'elegir-acepcion': b => {
      const ol = b.closest('.definiciones');
      const li = b.closest('li');
      const ya = li.classList.contains('elegida');
      ol.querySelectorAll('li').forEach(x => { x.classList.remove('elegida'); x.querySelector('[data-accion="elegir-acepcion"]')?.setAttribute('aria-pressed', 'false'); });
      if (!ya) { li.classList.add('elegida'); b.setAttribute('aria-pressed', 'true'); }
      const p = ol.dataset.palabra && E.palabras.find(x => x.id === ol.dataset.palabra);
      if (p) {
        const i = li.dataset.i;
        if (ya) delete p.acepcion; else p.acepcion = i === 'mia' ? 'mia' : +i;
        guardar(p);
      }
    },
    'ocultar-acepcion': b => {
      const ol = b.closest('.definiciones');
      const li = b.closest('li');
      const oculta = !li.classList.contains('oculta');
      li.classList.toggle('oculta', oculta);
      b.textContent = oculta ? '↺' : '×';
      b.setAttribute('aria-label', oculta ? 'Volver a mostrar' : 'Ocultar esta definición');
      if (oculta && li.classList.contains('elegida')) { li.classList.remove('elegida'); li.querySelector('.def-elegir')?.setAttribute('aria-pressed', 'false'); }
      const pie = ol.nextElementSibling;
      if (pie && !pie.querySelector('[data-accion="ver-ocultas"]') && oculta) pie.insertAdjacentHTML('beforeend', '<button type="button" class="boton plano" data-accion="ver-ocultas">Ver ocultas</button>');
      const p = ol.dataset.palabra && E.palabras.find(x => x.id === ol.dataset.palabra);
      if (p) {
        const i = +li.dataset.i;
        p.ocultas = oculta ? [...new Set([...(p.ocultas || []), i])] : (p.ocultas || []).filter(x => x !== i);
        if (!p.ocultas.length) delete p.ocultas;
        if (oculta && p.acepcion === i) delete p.acepcion;
        guardar(p);
      }
    },
    'ver-ocultas': b => {
      const ol = b.closest('.pie-definiciones')?.previousElementSibling;
      if (!ol) return;
      const ver = !ol.classList.contains('ver-ocultas');
      ol.classList.toggle('ver-ocultas', ver);
      b.textContent = ver ? 'Esconder ocultas' : 'Ver ocultas';
    },
    'escribir-definicion': b => {
      const li = b.closest('li');
      const ol = b.closest('.definiciones');
      const id = b.dataset.idTexto;
      const hayDefs = !!ol.querySelector('li[data-i]:not([data-i="mia"])');
      li.className = 'def-propia-li';
      li.dataset.i = 'mia';
      li.innerHTML = `${hayDefs ? '<button type="button" class="def-marca" data-accion="elegir-acepcion" data-i="mia" aria-pressed="false" aria-label="Esta es la de mi libro"></button>' : ''}<textarea class="campo" id="${id}" rows="2" placeholder="Tu definición: el sentido que tiene en tu libro"></textarea>`;
      const ta = li.querySelector('textarea');
      // al escribir la tuya, pasa a ser la elegida si no habías elegido otra
      ta.addEventListener('input', () => {
        if (hayDefs && ta.value.trim() && !ol.querySelector('li.elegida')) li.querySelector('.def-marca')?.click();
      }, { once: false });
      if (id === 'p-definicion') {
        const p = E.palabras.find(x => x.id === ol.dataset.palabra);
        ta.addEventListener('input', () => {
          const def = ta.value.trim();
          if (def) p.miDefinicion = def; else { delete p.miDefinicion; if (p.acepcion === 'mia') delete p.acepcion; }
          guardar(p);
        });
      }
      ta.focus();
    },
    glosario: b => ventanaGlosario(b.dataset.libro),
    'glosario-orden': b => {
      ajuste.guardar('glosarioOrden', b.dataset.valor);
      $$('[data-accion="glosario-orden"]').forEach(x => x.setAttribute('aria-pressed', x === b));
      ventanaGlosario.pintar?.();
    },
    'glosario-imprimir': () => {
      const f = $('#vista-glosario');
      try { f.contentWindow.focus(); f.contentWindow.print(); } catch { avisar('Este navegador no deja imprimir desde aquí: usa «Guardar o enviar» y luego Imprimir'); }
    },
    'glosario-compartir': async b => {
      const l = libroPorId(b.dataset.libro);
      if (l) await entregarArchivo(nombreArchivoGlosario(l), glosarioHTML(l), 'text/html');
    },
    hablar: b => hablar(b.dataset.texto, b.dataset.idioma),
    repasar: b => ventanaOpcionesRepaso(b.dataset.libro || '', b.dataset.idioma || ''),
    'opcion-repaso': b => {
      const o = opcionesGuardadas();
      o[b.dataset.grupo] = b.dataset.valor;
      ajuste.guardar('opcionesRepaso', JSON.stringify(o));
      ventanaOpcionesRepaso(ambitoRepaso.libroId, ambitoRepaso.idioma);
    },
    'empezar-repaso': () => empezarRepaso(),
    'girar-tarjeta': () => Palabras._sesion?.girar(),
    'nota-repaso': b => Palabras._sesion?.responder(b.dataset.nota),
    'elegir-genero': b => Palabras._sesion?.elegirGenero(b.dataset.genero),
    'siguiente-genero': () => Palabras._sesion?.siguienteGenero(),
    'no-lo-se': () => Palabras._sesion?.noLoSe(),
    'abrir-exportar': () => ventanaExportar(),
    'exportar-palabras': async b => {
      const lista = filtradas();
      if (!lista.length) { avisar('No hay palabras que exportar'); return; }
      const dia = new Date().toISOString().slice(0, 10);
      if (b.dataset.formato === 'anki') await entregarArchivo(`MisLibros-palabras-${dia}.txt`, txtAnki(lista), 'text/plain');
      else if (b.dataset.formato === 'csv') await entregarArchivo(`MisLibros-palabras-${dia}.csv`, csvAnki(), 'text/csv');
      else {
        try { await navigator.clipboard.writeText(textoQuizlet(lista)); avisar(`Copiadas ${lista.length} tarjetas. Pégalas en Quizlet.`); } catch { avisar('No se ha podido copiar'); }
      }
    },
    'filtro-idioma': b => { filtro.idioma = b.dataset.idioma; pintarColumna(); },
    'vista-palabras-libro': b => { filtro.libro = b.dataset.libro; filtro.idioma = ''; E.vista = 'palabras'; if (innerWidth < 920) E.sel = null; pintarTodo(); },
    'pedir-borrar-palabra': b => {
      $('#zona-borrar-palabra').innerHTML = `<button type="button" class="boton peligro" data-accion="borrar-palabra" data-id="${b.dataset.id}">Sí, borrar</button>`;
    },
    'borrar-palabra': async b => {
      await BD.borrar('palabras', b.dataset.id);
      E.palabras = E.palabras.filter(p => p.id !== b.dataset.id);
      cerrarVentana();
      avisar('Palabra borrada');
    },
    'rebuscar-palabra': async b => {
      const p = E.palabras.find(x => x.id === b.dataset.id);
      if (!p) return;
      b.disabled = true;
      b.innerHTML = '<span class="cargando"></span> Buscando…';
      const r = await buscar(p.palabra, p.idioma);
      if (r.sinRed) { avisar('Sin conexión'); b.disabled = false; b.textContent = 'Buscar otra vez'; return; }
      if (r.traducciones.length) p.traducciones = r.traducciones;
      if (r.definiciones.length) { p.definiciones = r.definiciones; p.definicionesEnIngles = r.definicionesEnIngles; if (r.fuente) p.fuente = r.fuente; if (Number.isInteger(p.acepcion)) delete p.acepcion; delete p.ocultas; }
      if (r.idioma === 'de' && r.generoBuscado) {
        if (r.genero || !p.genero) Object.assign(p, { genero: r.genero, plural: r.plural }); // no se borra el género que pusiste tú
        Object.assign(p, { generoBuscado: true, gram2: true });
        if (r.verbo) p.verbo = r.verbo; else delete p.verbo;
      }
      await guardar(p);
      ventanaPalabra(p.id);
    },
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'buscar-palabras') { filtro.texto = e.target.value; pintarLista(); }
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'filtro-libro-palabras') { filtro.libro = e.target.value; pintarColumna(); }
  });
  /** Añade el género a las palabras alemanas guardadas antes de que existiera. */
  let completandoGeneros = false;
  async function completarGeneros() {
    if (completandoGeneros || sinConexion()) return;
    const lista = E.palabras.filter(p => p.idioma === 'de' && !p.gram2 && !p.pendiente).slice(0, 25);
    if (!lista.length) return;
    completandoGeneros = true;
    let cambios = 0;
    for (const p of lista) {
      const g = await gramaticaAleman(p.palabra);
      if (g.error) break;
      if (g.sustantivo) { p.genero = g.genero; p.plural = g.plural; if (g.forma) p.palabra = g.forma; cambios++; }
      let v = g.verbo;
      if (!v && g.base) { const gb = await gramaticaAleman(g.base); v = gb.verbo; } // «ging» -> gehen
      if (v) { p.verbo = v; cambios++; }
      p.generoBuscado = true;
      p.gram2 = true;
      await guardar(p);
    }
    completandoGeneros = false;
    if (cambios && E.vista === 'palabras') pintarLista();
  }

  addEventListener('online', () => setTimeout(() => { completarPendientes(); completarGeneros(); }, 2500));
  setTimeout(() => { completarPendientes(); completarGeneros(); }, 3000);
  if (puedeHablar()) speechSynthesis.getVoices(); // carga las voces

  return { defPrincipal, buscarDesdeCita, ventanaBuscar, glosarioHTML, ventanaGlosario, pintarColumna, seccionFicha, csvAnki, txtAnki, textoQuizlet, buscar, definicionesWikitext, limpiarWiki, calificar, comprobar, INTERVALOS };
})();
window.Palabras = Palabras;
