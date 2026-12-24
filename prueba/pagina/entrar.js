// Puerta de la zona de prueba. Todo lo que el portal nuevo pide a /api lo
// contesta servidor.js, aca mismo. Al portal real solo llega la opinion.

const pedirDeVerdad = window.fetch.bind(window);
const porId = (id) => document.getElementById(id);
const VERSION = new URL(import.meta.url).searchParams.get("v");
const PORTAL = "/web";

/** La sesion del portal real. Aca solo se lee. */
function sesionReal() {
  try {
    const guardada = JSON.parse(
      localStorage.getItem("fmn_auth_session") || sessionStorage.getItem("fmn_auth_session")
    );
    return guardada?.token && guardada.user ? guardada : null;
  } catch {
    return null;
  }
}

// ── Lo que cada persona va cambiando queda en su equipo ──────────────────────

const abrirCaja = new Promise((listo) => {
  const pedido = indexedDB.open("prueba-datos", 1);
  pedido.onupgradeneeded = () => pedido.result.createObjectStore("copias");
  pedido.onsuccess = () => listo(pedido.result);
  // En modo privado puede no haber donde guardar: se prueba igual.
  pedido.onerror = () => listo(null);
});

async function enCaja(modo, accion) {
  const caja = await abrirCaja;
  return new Promise((listo) => {
    if (!caja) {
      listo(null);
      return;
    }
    const pedido = accion(caja.transaction("copias", modo).objectStore("copias"));
    pedido.onsuccess = () => listo(pedido.result);
    pedido.onerror = () => listo(null);
  });
}

function prepararApi(clave) {
  let reloj = 0;
  const guardar = () => {
    window.clearTimeout(reloj);
    reloj = window.setTimeout(
      () => enCaja("readwrite", (copias) => copias.put(window.portalDePrueba.copia(), clave)),
      300
    );
  };

  window.fetch = async (pedido, opciones = {}) => {
    const url = new URL(pedido.url || pedido, location.href);
    if (!url.pathname.startsWith("/api/")) {
      return pedirDeVerdad(pedido, opciones);
    }
    opciones.signal?.throwIfAborted();
    const metodo = (opciones.method || "GET").toUpperCase();
    const cabeceras = Object.fromEntries(new Headers(opciones.headers));
    const { estado, cabeceras: devueltas, cuerpo } = await window.portalDePrueba.atender({
      metodo,
      direccion: url.pathname + url.search,
      cabeceras,
      cuerpo: opciones.body ? JSON.parse(opciones.body) : {},
    });
    opciones.signal?.throwIfAborted();
    if (metodo !== "GET") {
      guardar();
    }
    // Que nadie crea que pidio algo de verdad.
    if (metodo === "POST" && url.pathname === "/api/solicitudes" && estado < 300) {
      porId("zona-pedido").showModal();
    }
    return new Response(estado === 204 ? null : cuerpo, { status: estado, headers: devueltas });
  };
}

// ── La opinion ───────────────────────────────────────────────────────────────

function prepararOpinion({ token }) {
  const ventana = porId("zona-ventana");
  const formulario = porId("zona-form");
  const error = porId("zona-error");
  const cerrar = () => ventana.close();

  porId("zona-opinar").addEventListener("click", () => {
    formulario.hidden = false;
    porId("zona-gracias").hidden = true;
    error.textContent = "";
    ventana.showModal();
  });
  porId("zona-cerrar").addEventListener("click", cerrar);
  porId("zona-listo").addEventListener("click", cerrar);

  formulario.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const { prefiere, gusta, cambiaria } = Object.fromEntries(new FormData(formulario));
    const boton = formulario.querySelector("[type=submit]");
    boton.disabled = true;
    error.textContent = "";
    try {
      const respuesta = await pedirDeVerdad("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          tipo: "idea",
          titulo: `Formato nuevo: ${prefiere.toLowerCase()}`,
          descripcion: `Le gusta: ${gusta.trim() || "sin comentario"}\nCambiaría: ${cambiaria.trim() || "sin comentario"}`,
        }),
      });
      if (respuesta.status === 401) {
        throw new Error("Su sesión venció. Vuelva al portal, ingrese de nuevo y envíe su opinión.");
      }
      if (!respuesta.ok) {
        throw new Error("No se pudo enviar. Inténtelo de nuevo.");
      }
      formulario.reset();
      formulario.hidden = true;
      porId("zona-gracias").hidden = false;
    } catch (fallo) {
      error.textContent =
        fallo instanceof TypeError ? "Sin conexión. Inténtelo de nuevo." : fallo.message;
    } finally {
      boton.disabled = false;
    }
  });
}

// ── Entrar ───────────────────────────────────────────────────────────────────

async function entrar() {
  const real = sesionReal();
  if (!real) {
    location.replace(PORTAL);
    return;
  }
  const { user } = real;
  const persona = {
    nombre: user.nombre || user.name,
    rol: user.rol || user.role,
    equipo_id: user.equipo_id,
  };
  const clave = [VERSION, user.id, persona.rol, persona.equipo_id].join(":");

  prepararOpinion(real);
  const guardada = await enCaja("readonly", (copias) => copias.get(clave));
  const inicial = guardada
    ? null
    : new Uint8Array(await (await pedirDeVerdad(`/prueba/zona/datos.bin?v=${VERSION}`)).arrayBuffer());
  const sesion = await window.portalDePrueba.abrir({ guardada, inicial, persona });
  prepararApi(clave);

  sessionStorage.setItem("prueba_auth_session", JSON.stringify(sesion));
  localStorage.removeItem("prueba_auth_session");

  // Cerrar sesion aca es salir de la prueba: la sesion real no se toca.
  new MutationObserver(() => {
    if (document.documentElement.dataset.sesion === "fuera") {
      location.replace(PORTAL);
    }
  }).observe(document.documentElement, { attributeFilter: ["data-sesion"] });

  await import("/prueba/js/nucleo/arranque.js");
}

entrar().catch((error) => {
  console.error(error);
  porId("arranque-texto").textContent = "No se pudo abrir la zona de prueba.";
});
