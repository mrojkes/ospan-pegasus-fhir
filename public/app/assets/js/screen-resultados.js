/* =========================================================
   RENDER — Mis Resultados (órdenes, turnos y evoluciones por mascota)
   Datos:
     - GET /api/app/mascotas/:idHub/ordenes
     - GET /api/app/mascotas/:idHub/turnos-pegasus  (agregado 2026-12-17)
     - GET /api/app/mascotas/:idHub/evoluciones     (agregado 2026-12-17)
   Los tres: backend local-first sobre fhir_repo con fallback en vivo a
   Pegasus. Turnos y Evoluciones pueden venir con
   `origen: "sin-id-paciente"` cuando la mascota todavía no tiene ninguna
   orden médica sincronizada (es lo único de lo que se puede derivar el
   IdPaciente de Pegasus) -- se explica en pantalla, no es un error.
   ========================================================= */
(function () {
  const api = window.AppApi;
  const RU = window.ResultadosUtils;
  let afiliado = null;
  let mascotaActual = null;
  let ordenes = [];
  let filtro = "todas";
  let vista = "ordenes";
  // Cache por mascota: evita volver a pedir turnos/evoluciones cada vez
  // que se cambia de pestaña yendo y viniendo.
  const cacheTurnos = {};
  const cacheEvoluciones = {};

  const ICON_CLIP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
  const ICON_DOC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';

  function renderPetSelector() {
    const mount = document.getElementById("pet-selector");
    mount.innerHTML = afiliado.mascotas.map(function (m) {
      const key = m.idHub || m.id;
      const active = mascotaActual && (mascotaActual.idHub || mascotaActual.id) === key;
      const avatar = m.foto ? '<img src="' + m.foto + '" alt="">' : api.escapeHtml(m.iniciales || m.nombre.slice(0, 2).toUpperCase());
      return '<button class="pet-chip' + (active ? " is-active" : "") + '" type="button" role="tab" aria-selected="' + active + '" data-key="' + api.escapeHtml(key) + '">' +
        '<span class="pet-chip-avatar">' + avatar + '</span>' + api.escapeHtml(m.nombre) + '</button>';
    }).join("");
    mount.querySelectorAll(".pet-chip").forEach(function (b) {
      b.addEventListener("click", function () {
        const key = b.getAttribute("data-key");
        if (mascotaActual && (mascotaActual.idHub || mascotaActual.id) === key) return;
        mascotaActual = api.findMascota(afiliado, key);
        history.replaceState(null, "", "afil-resultados.html?mascota=" + encodeURIComponent(key));
        renderPetSelector();
        cargarVistaActual();
      });
    });
  }

  /* ---------------- vistas (Órdenes / Turnos / Evoluciones) ---------------- */

  function wireViewTabs() {
    document.querySelectorAll("#view-tabs .filter-chip").forEach(function (b) {
      b.addEventListener("click", function () {
        const nueva = b.getAttribute("data-view");
        if (nueva === vista) return;
        vista = nueva;
        document.querySelectorAll("#view-tabs .filter-chip").forEach(function (x) { x.classList.toggle("is-active", x === b); });
        document.getElementById("filter-chips").classList.toggle("hidden", vista !== "ordenes");
        document.getElementById("ordenes-list").classList.toggle("hidden", vista !== "ordenes");
        document.getElementById("turnos-list").classList.toggle("hidden", vista !== "turnos");
        document.getElementById("evoluciones-list").classList.toggle("hidden", vista !== "evoluciones");
        cargarVistaActual();
      });
    });
  }

  function cargarVistaActual() {
    if (vista === "ordenes") return cargarOrdenes();
    if (vista === "turnos") return cargarTurnos();
    return cargarEvoluciones();
  }

  /* ---------------- Órdenes ---------------- */

  function aplicarFiltro(list) {
    if (filtro === "todas") return list;
    return list.filter(function (o) { return RU.estado(o.estadoCodigo, o.estadoNombre).grupo === filtro; });
  }

  function renderOrdenes() {
    const list = document.getElementById("ordenes-list");
    const visibles = aplicarFiltro(ordenes).slice().sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); });
    document.getElementById("resultados-title").textContent = "Órdenes de " + mascotaActual.nombre;
    document.getElementById("resultados-count").textContent = visibles.length + (visibles.length === 1 ? " orden" : " órdenes");

    if (!visibles.length) {
      list.innerHTML = '<p class="empty-state">' + (ordenes.length ? "No hay órdenes con ese filtro." : "Todavía no hay estudios cargados para " + api.escapeHtml(mascotaActual.nombre) + ".") + "</p>";
      return;
    }
    list.innerHTML = visibles.map(function (o) {
      const st = RU.estado(o.estadoCodigo, o.estadoNombre);
      const nAdj = (o.adjuntos && o.adjuntos.length) || o.adjuntosCount || 0;
      const tieneInforme = o.tieneInforme != null ? o.tieneInforme : !RU.isEmptyValue(o.resultadoHtml);
      return '<a class="record-item orden-item" href="afil-resultado-detalle.html?orden=' + encodeURIComponent(o.id) + '&mascota=' + encodeURIComponent(mascotaActual.idHub || mascotaActual.id) + '">' +
        '<div class="record-item-top">' +
          '<p class="record-item-title">' + api.escapeHtml(o.servicio || "Orden médica") + "</p>" +
          '<span class="status-chip ' + st.cls + '">' + st.label + "</span>" +
        "</div>" +
        '<p class="record-item-meta">' + api.fmtFecha(o.fecha) + (o.sucursal ? " &bull; " + api.escapeHtml(o.sucursal) : "") + (o.profesional ? "<br>" + api.escapeHtml(o.profesional) : "") + "</p>" +
        '<div class="orden-item-badges">' +
          (tieneInforme ? '<span class="mini-tag">' + ICON_DOC + "Informe</span>" : "") +
          (nAdj ? '<span class="mini-tag">' + ICON_CLIP + nAdj + (nAdj === 1 ? " adjunto" : " adjuntos") + "</span>" : "") +
        "</div>" +
        '<svg class="entity-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg>' +
      "</a>";
    }).join("");
  }

  async function cargarOrdenes() {
    document.getElementById("resultados-title").textContent = "Órdenes de " + mascotaActual.nombre;
    const list = document.getElementById("ordenes-list");
    list.innerHTML = '<div class="record-item"><div class="skeleton-line" style="width:60%"></div><div class="skeleton-line" style="width:40%"></div></div>' +
      '<div class="record-item"><div class="skeleton-line" style="width:70%"></div><div class="skeleton-line" style="width:35%"></div></div>';
    document.getElementById("resultados-count").textContent = "…";
    try {
      const r = await api.ordenesDeMascota(mascotaActual.idHub || mascotaActual.id);
      ordenes = r.ordenes || [];
      renderOrdenes();
    } catch (e) {
      ordenes = [];
      list.innerHTML = '<p class="empty-state">No pudimos traer los estudios' + (e.status ? " (" + e.status + ")" : "") + '. <a href="#" id="retry">Reintentar</a></p>';
      document.getElementById("retry").addEventListener("click", function (ev) { ev.preventDefault(); cargarOrdenes(); });
      document.getElementById("resultados-count").textContent = "—";
    }
  }

  function wireFilters() {
    document.querySelectorAll("#filter-chips .filter-chip").forEach(function (b) {
      b.addEventListener("click", function () {
        filtro = b.getAttribute("data-filter");
        document.querySelectorAll("#filter-chips .filter-chip").forEach(function (x) { x.classList.toggle("is-active", x === b); });
        renderOrdenes();
      });
    });
  }

  /* ---------------- Turnos (de Pegasus -- no confundir con "reservar turno") ---------------- */

  function mensajeSinIdPaciente(nombreMascota) {
    return '<p class="empty-state">Todavía no podemos traer esta información de ' + api.escapeHtml(nombreMascota) +
      ". Va a estar disponible en cuanto tenga al menos un estudio sincronizado.</p>";
  }

  function renderTurnos(turnos) {
    const list = document.getElementById("turnos-list");
    document.getElementById("resultados-title").textContent = "Turnos de " + mascotaActual.nombre;
    document.getElementById("resultados-count").textContent = turnos.length + (turnos.length === 1 ? " turno" : " turnos");

    if (!turnos.length) {
      list.innerHTML = '<p class="empty-state">Todavía no hay turnos cargados para ' + api.escapeHtml(mascotaActual.nombre) + ".</p>";
      return;
    }
    const ordenados = turnos.slice().sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); });
    list.innerHTML = ordenados.map(function (t) {
      const st = RU.estadoTurno(t.estadoNombre);
      return '<div class="record-item">' +
        '<div class="record-item-top">' +
          '<p class="record-item-title">' + api.escapeHtml(t.especialidad || "Turno") + "</p>" +
          '<span class="status-chip ' + st.cls + '">' + api.escapeHtml(st.label) + "</span>" +
        "</div>" +
        '<p class="record-item-meta">' + api.fmtFecha(t.fecha) + (t.sede ? " &bull; " + api.escapeHtml(t.sede) : "") + (t.profesional ? "<br>" + api.escapeHtml(t.profesional) : "") + "</p>" +
        (t.notas ? '<p class="record-item-meta">' + api.escapeHtml(t.notas) + "</p>" : "") +
      "</div>";
    }).join("");
  }

  async function cargarTurnos() {
    document.getElementById("resultados-title").textContent = "Turnos de " + mascotaActual.nombre;
    const list = document.getElementById("turnos-list");
    const key = mascotaActual.idHub || mascotaActual.id;
    if (cacheTurnos[key]) { renderTurnos(cacheTurnos[key]); return; }

    list.innerHTML = '<div class="record-item"><div class="skeleton-line" style="width:60%"></div><div class="skeleton-line" style="width:40%"></div></div>';
    document.getElementById("resultados-count").textContent = "…";
    try {
      const r = await api.turnosPegasusDeMascota(key);
      if (r.origen === "sin-id-paciente") {
        list.innerHTML = mensajeSinIdPaciente(mascotaActual.nombre);
        document.getElementById("resultados-count").textContent = "—";
        return;
      }
      cacheTurnos[key] = r.turnos || [];
      renderTurnos(cacheTurnos[key]);
    } catch (e) {
      list.innerHTML = '<p class="empty-state">No pudimos traer los turnos' + (e.status ? " (" + e.status + ")" : "") + '. <a href="#" id="retry-turnos">Reintentar</a></p>';
      const retry = document.getElementById("retry-turnos");
      if (retry) retry.addEventListener("click", function (ev) { ev.preventDefault(); cargarTurnos(); });
      document.getElementById("resultados-count").textContent = "—";
    }
  }

  /* ---------------- Evoluciones ---------------- */

  let evolucionesActuales = [];

  function renderEvoluciones(evoluciones) {
    const list = document.getElementById("evoluciones-list");
    document.getElementById("resultados-title").textContent = "Evoluciones de " + mascotaActual.nombre;
    document.getElementById("resultados-count").textContent = evoluciones.length + (evoluciones.length === 1 ? " evolución" : " evoluciones");

    if (!evoluciones.length) {
      list.innerHTML = '<p class="empty-state">Todavía no hay evoluciones cargadas para ' + api.escapeHtml(mascotaActual.nombre) + ".</p>";
      return;
    }
    const ordenadas = evoluciones.slice().sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); });
    list.innerHTML = ordenadas.map(function (e, i) {
      return '<button class="record-item orden-item" type="button" data-i="' + i + '">' +
        '<div class="record-item-top">' +
          '<p class="record-item-title">' + api.escapeHtml(e.tipoNombre || "Evolución") + "</p>" +
        "</div>" +
        '<p class="record-item-meta">' + api.fmtFecha(e.fecha) + (e.profesional ? " &bull; " + api.escapeHtml(e.profesional) : "") + "</p>" +
        '<svg class="entity-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg>' +
      "</button>";
    }).join("");
    evolucionesActuales = ordenadas;
    list.querySelectorAll(".orden-item").forEach(function (b) {
      b.addEventListener("click", function () { abrirEvolucion(evolucionesActuales[Number(b.getAttribute("data-i"))]); });
    });
  }

  function abrirEvolucion(e) {
    document.getElementById("evolucion-titulo").textContent = (e.tipoNombre || "Evolución") + " — " + api.fmtFecha(e.fecha);
    const html = RU.sanitizeHtml(e.contenidoHtml);
    document.getElementById("evolucion-contenido").innerHTML = html || '<p class="empty-state">Sin contenido.</p>';
    window.ModalUtils.openModal("modal-evolucion");
  }

  async function cargarEvoluciones() {
    document.getElementById("resultados-title").textContent = "Evoluciones de " + mascotaActual.nombre;
    const list = document.getElementById("evoluciones-list");
    const key = mascotaActual.idHub || mascotaActual.id;
    if (cacheEvoluciones[key]) { renderEvoluciones(cacheEvoluciones[key]); return; }

    list.innerHTML = '<div class="record-item"><div class="skeleton-line" style="width:60%"></div><div class="skeleton-line" style="width:40%"></div></div>';
    document.getElementById("resultados-count").textContent = "…";
    try {
      const r = await api.evolucionesDeMascota(key);
      if (r.origen === "sin-id-paciente") {
        list.innerHTML = mensajeSinIdPaciente(mascotaActual.nombre);
        document.getElementById("resultados-count").textContent = "—";
        return;
      }
      cacheEvoluciones[key] = r.evoluciones || [];
      renderEvoluciones(cacheEvoluciones[key]);
    } catch (e) {
      list.innerHTML = '<p class="empty-state">No pudimos traer las evoluciones' + (e.status ? " (" + e.status + ")" : "") + '. <a href="#" id="retry-evo">Reintentar</a></p>';
      const retry = document.getElementById("retry-evo");
      if (retry) retry.addEventListener("click", function (ev) { ev.preventDefault(); cargarEvoluciones(); });
      document.getElementById("resultados-count").textContent = "—";
    }
  }

  /* ---------------- init ---------------- */

  async function init() {
    if (!api.requireSession()) return;
    window.TabBar.render("salud");
    wireFilters();
    wireViewTabs();
    try { afiliado = await api.me(); } catch (_) {
      document.getElementById("ordenes-list").innerHTML = '<p class="empty-state">No pudimos cargar tus datos.</p>';
      return;
    }
    const params = new URLSearchParams(window.location.search);
    mascotaActual = api.findMascota(afiliado, params.get("mascota"));
    if (!mascotaActual) {
      document.getElementById("ordenes-list").innerHTML = '<p class="empty-state">No tenés mascotas asociadas.</p>';
      return;
    }
    renderPetSelector();
    cargarVistaActual();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
