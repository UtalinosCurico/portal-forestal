// Por donde parte el portal. Prepara las piezas, recupera la sesion y muestra la
// primera pantalla.

import { cuandoEsteLibre, porId } from "../compartido/dom.js";
import { cerrarParaNavegar } from "../compartido/ventanas.js";
import { mostrarAcceso, prepararAcceso } from "./acceso.js";
import { olvidarAvisos } from "./avisos.js";
import { atajoBuscador } from "./buscador.js";
import { puedeSalir, revisarCola, vaciarCola, vigilarConexion } from "./conexion.js";
import { cargarEmpresas, olvidarEmpresa } from "./empresa.js";
import { estado } from "./estado.js";
import { emitir, escuchar } from "./eventos.js";
import { vigilarFallos } from "./fallos.js";
import { guardarParaSinSenal, invitarAInstalar, olvidarGuardado, prepararInstalacion } from "./instalacion.js";
import { pintarMarco, prepararMarco, revisarApoyo } from "./marco.js";
import {
  iniciarNavegacion,
  mostrarRuta,
  precargarVistas,
  vaciarPantalla,
  vistaMontada,
} from "./navegacion.js";
import { detenerPulso, iniciarPulso } from "./pulso.js";
import { mantenerPush } from "./push.js";
import { alVolverALaSesion, borrarSesion, cuidarSesion, recuperarSesion } from "./sesion.js";

async function entrar() {
  const { epoca } = estado;
  // Primero la empresa: sin ella la primera consulta traeria las dos juntas.
  await cargarEmpresas();
  pintarMarco();
  document.documentElement.dataset.sesion = "dentro";

  cuidarSesion(() => {
    pintarMarco();
    mostrarRuta({ forzar: true });
  });
  iniciarPulso();
  await mostrarRuta({ forzar: true });

  // Lo que no hace falta para empezar a trabajar.
  cuandoEsteLibre(async () => {
    if (epoca !== estado.epoca) {
      return; // cerro la sesion antes de llegar aca
    }
    revisarCola().then(vaciarCola);
    revisarApoyo();
    mantenerPush().catch(() => {});
    invitarAInstalar();
    await precargarVistas();
    guardarParaSinSenal();
  }, 2500);
}

function salir(aviso) {
  detenerPulso();
  cerrarParaNavegar();
  vaciarPantalla();
  borrarSesion();
  olvidarEmpresa();
  olvidarAvisos();
  olvidarGuardado();
  emitir("sesion-cerrada");
  mostrarAcceso(aviso);
}

async function abrirPortal() {
  if (!recuperarSesion()) {
    mostrarAcceso();
    return;
  }
  try {
    await entrar();
  } catch (error) {
    // Sin señal y sin nada guardado: la sesion sigue ahi, solo hay que esperar.
    if (estado.token) {
      porId("arranque-texto").textContent = error.message;
      document.documentElement.dataset.sesion = "sin-red";
    }
  }
}

vigilarFallos();
prepararInstalacion();
iniciarNavegacion();
atajoBuscador();
vigilarConexion();
prepararMarco(async () => {
  if (await puedeSalir()) {
    salir("Cerraste tu sesión.");
  }
});
prepararAcceso(entrar);

escuchar("sesion-vencida", () => {
  if (estado.token) {
    salir("Tu sesión venció. Ingresa de nuevo.");
  }
});
escuchar("empresa", (cambio) => {
  pintarMarco();
  iniciarPulso();
  if (!cambio?.quedarse) {
    // Lo que estaba abierto era de la otra empresa: se parte del comienzo.
    history.replaceState(null, "", `#/${vistaMontada() || "inicio"}`);
  }
  mostrarRuta({ forzar: true });
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && estado.token) {
    alVolverALaSesion();
  }
});

abrirPortal();
