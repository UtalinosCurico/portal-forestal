// Los avisos (la campana): cuantos hay sin leer, el sonido cuando llega uno y
// el panel para revisarlos.

import { mostrar, pintar, porId } from "../compartido/dom.js";
import { etiquetaTiempo } from "../compartido/fechas.js";
import { detalleDeAviso } from "../compartido/humanizar.js";
import { icono } from "../compartido/iconos.js";
import { contar, escapar } from "../compartido/texto.js";
import { crearVentana } from "../compartido/ventanas.js";
import { apiRequest } from "./api.js";
import { emitir } from "./eventos.js";
import { intentar, intentarCon, mostrarMensaje } from "./mensajes.js";
import { irA } from "./navegacion.js";
import { enCadaLatido } from "./pulso.js";
import { activarPush, desactivarPush, estadoPush, probarPush } from "./push.js";

// Si entre dos revisiones paso mucho mas que lo normal, el portal estuvo
// dormido (telefono bloqueado, otra pestaña). Lo que llego mientras tanto se ve
// en el contador, pero no sale todo de golpe sonando.
const CONTINUIDAD_MS = 3 * 60_000;
const ENTRE_SONIDOS_MS = 15_000;

let ultimoId = null;
let ultimaRevision = 0;
let ultimoSonido = 0;

function sonar() {
  if (Date.now() - ultimoSonido < ENTRE_SONIDOS_MS) {
    return;
  }
  ultimoSonido = Date.now();
  try {
    const audio = new (window.AudioContext || window.webkitAudioContext)();
    const nota = (tono, inicio, duracion, volumen) => {
      const oscilador = audio.createOscillator();
      const ganancia = audio.createGain();
      oscilador.connect(ganancia).connect(audio.destination);
      oscilador.frequency.value = tono;
      ganancia.gain.setValueAtTime(0, inicio);
      ganancia.gain.linearRampToValueAtTime(volumen, inicio + 0.015);
      ganancia.gain.exponentialRampToValueAtTime(0.001, inicio + duracion);
      oscilador.start(inicio);
      oscilador.stop(inicio + duracion);
    };
    // Dos notas suaves que bajan: Mi y Do, cada una con su octava apenas.
    const ahora = audio.currentTime;
    nota(1318.5, ahora, 0.28, 0.2);
    nota(2637, ahora, 0.2, 0.035);
    nota(1046.5, ahora + 0.2, 0.38, 0.2);
    nota(2093, ahora + 0.2, 0.26, 0.035);
    window.setTimeout(() => audio.close().catch(() => {}), 900);
  } catch {
    // El navegador puede bloquear el sonido hasta que se toque algo.
  }
}

function ponerContador(cantidad) {
  const texto = cantidad > 99 ? "99+" : String(cantidad);
  document.querySelectorAll("[data-contador-avisos]").forEach((contador) => {
    contador.textContent = texto;
    mostrar(contador, cantidad > 0);
  });
  porId("btn-avisos")?.setAttribute(
    "aria-label",
    cantidad ? `Avisos: ${cantidad} sin leer` : "Avisos"
  );
  document.documentElement.dataset.sinLeer = cantidad;
  navigator.setAppBadge?.(cantidad).catch(() => {});
}

export async function revisarAvisos() {
  const { data } = await apiRequest("/api/notificaciones?soloNoLeidas=1&limit=50");
  const filas = data || [];
  ponerContador(filas.length);

  const ahora = Date.now();
  const hayContinuidad = ultimoId !== null && ahora - ultimaRevision < CONTINUIDAD_MS;
  const nuevos = hayContinuidad ? filas.filter((fila) => Number(fila.id) > ultimoId) : [];
  ultimaRevision = ahora;
  ultimoId = Math.max(ultimoId || 0, ...filas.map((fila) => Number(fila.id)));

  if (!nuevos.length) {
    return;
  }
  nuevos.forEach((aviso) => emitir("novedad", aviso));
  sonar();
  const [unico] = nuevos;
  mostrarMensaje(nuevos.length === 1 ? unico.titulo : `${nuevos.length} avisos nuevos`, {
    boton: {
      texto: "Ver",
      accion: () =>
        nuevos.length === 1 && unico.referencia_id ? irA(rutaDe(unico)) : abrirAvisos(),
    },
  });
}

enCadaLatido(revisarAvisos);

export function olvidarAvisos() {
  ultimoId = null;
  ponerContador(0);
}

// ── Panel ────────────────────────────────────────────────────────────────────

const sinLeer = (aviso) => Number(aviso.leida) !== 1 && aviso.leida !== true;

/** Junta los avisos de una misma solicitud: importa como va, no cada paso. */
function agrupar(avisos) {
  const grupos = new Map();
  for (const aviso of avisos) {
    const clave = aviso.referencia_id ? `s${aviso.referencia_id}` : `a${aviso.id}`;
    const grupo = grupos.get(clave) || { avisos: [], solicitud: aviso.referencia_id };
    grupo.avisos.push(aviso);
    grupos.set(clave, grupo);
  }
  return [...grupos.values()];
}

/** Los avisos como lista. `atenderAviso` se encarga de los toques. */
export const listaDeAvisosHtml = (avisos, limite = Infinity) =>
  agrupar(avisos).slice(0, limite).map(grupoHtml).join("");

/** Marca leido lo que se toco y abre su solicitud. */
export function atenderAviso(boton) {
  const ids = boton.dataset.ids.split(",").filter(Boolean).map(Number);
  if (ids.length) {
    boton.classList.remove("sin-leer");
    apiRequest("/api/notificaciones/leer", { method: "PUT", body: { ids } })
      .then(revisarAvisos)
      .catch(() => {});
  }
  if (boton.dataset.ruta) {
    irA(boton.dataset.ruta);
  }
}

function rutaDe({ referencia_id: solicitud, tipo }) {
  if (!solicitud) {
    return "";
  }
  return `/solicitudes/${solicitud}${tipo === "SOLICITUD_MENSAJE" ? "?ver=mensajes" : ""}`;
}

function grupoHtml({ avisos, solicitud }) {
  const [ultimo] = avisos;
  const pendientes = avisos.filter(sinLeer);
  const equipo = ultimo.nombre_equipo ? ` · ${escapar(ultimo.nombre_equipo)}` : "";
  // El atraso llega como "Cambio en producto", y es justo lo contrario.
  const titulo = /Atraso: /.test(ultimo.mensaje) ? "Producto detenido" : ultimo.titulo || "Aviso";
  return `
    <button type="button" class="aviso${pendientes.length ? " sin-leer" : ""}"
      data-ids="${pendientes.map((aviso) => aviso.id).join(",")}" data-ruta="${rutaDe(ultimo)}">
      <span class="aviso-cabeza">
        <strong>${escapar(titulo)}</strong>
        ${etiquetaTiempo(ultimo.created_at)}
      </span>
      <span class="aviso-detalle">${escapar(detalleDeAviso(ultimo))}</span>
      <span class="aviso-pie">
        ${solicitud ? `#${solicitud}${equipo}` : equipo.replace(" · ", "")}
        ${avisos.length > 1 ? `<em>${contar(avisos.length, "movimiento")}</em>` : ""}
      </span>
    </button>`;
}

async function pintarPush(caja) {
  const situacion = await estadoPush().catch(() => null);
  if (!situacion || !caja.isConnected) {
    return;
  }
  const botones = situacion.activo
    ? `<button type="button" class="boton suave chico" data-push="probar">Probar</button>
       <button type="button" class="boton suave chico" data-push="desactivar">Desactivar</button>`
    : situacion.puedeActivar
      ? '<button type="button" class="boton chico" data-push="activar">Activar</button>'
      : "";
  pintar(
    caja,
    `<div><strong>Avisos en este equipo</strong><p>${escapar(situacion.texto)}</p></div>
     <div class="fila-botones">${botones}</div>`
  );
}

const ACCION_PUSH = {
  activar: async () => {
    await activarPush();
    mostrarMensaje("Avisos activados en este equipo");
  },
  probar: async () => {
    await probarPush();
    mostrarMensaje("Te mandamos un aviso de prueba");
  },
  desactivar: async () => {
    await desactivarPush();
    mostrarMensaje("Avisos desactivados en este equipo");
  },
};

export async function abrirAvisos() {
  const panel = crearVentana({
    titulo: "Avisos",
    clase: "ventana-lateral",
    cuerpo: `
      <div class="avisos-lista" aria-live="polite"><div class="cargando"><i></i><i></i></div></div>`,
    pie: `<div class="avisos-equipo"></div>`,
  });
  const lista = panel.querySelector(".avisos-lista");
  const cajaPush = panel.querySelector(".avisos-equipo");

  const cargar = async () => {
    const { data } = await apiRequest("/api/notificaciones?limit=60");
    const avisos = data || [];
    const pendientes = avisos.filter(sinLeer).length;
    pintar(
      lista,
      avisos.length
        ? `${pendientes ? '<div class="avisos-acciones"><button type="button" class="boton fantasma chico" data-leer-todo>Marcar todo como leído</button></div>' : ""}
           ${listaDeAvisosHtml(avisos)}`
        : `<div class="vacio">${icono("campana", 28)}<h3>Sin avisos</h3><p>Aquí verás los cambios de tus solicitudes.</p></div>`
    );
  };

  panel.addEventListener("click", async (evento) => {
    const boton = evento.target.closest("button");
    if (!boton) {
      return;
    }
    if (boton.dataset.push) {
      await intentarCon(boton, ACCION_PUSH[boton.dataset.push]);
      pintarPush(cajaPush);
    } else if ("leerTodo" in boton.dataset) {
      await intentarCon(boton, async () => {
        await apiRequest("/api/notificaciones/leer", { method: "PUT", body: {} });
        await Promise.all([cargar(), revisarAvisos()]);
      });
    } else if (boton.classList.contains("aviso")) {
      atenderAviso(boton);
    }
  });

  pintarPush(cajaPush);
  await intentar(cargar);
}
