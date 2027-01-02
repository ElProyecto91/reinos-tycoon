import { tr } from '../../i18n';

export const TEXTS: Record<string, string> = {
  sin_permiso: 'No tienes permiso para hacer esto.',
  dispositivo_no_valido: 'Este navegador no admite los avisos.',
  avisos_sin_instalar: 'El juego aún se está guardando en este dispositivo. Prueba dentro de un minuto.',
  sin_sesion: 'Tu sesión ha caducado. Vuelve a entrar.',
  invitacion_no_valida: 'Esta invitación no vale: ha caducado, está agotada o se ha revocado. Pide otra.',
  grupo_completo: 'La sala está completa.',
  debe_quedar_un_admin: 'La sala necesita al menos una persona administradora.',
  prueba_no_disponible: 'Esta prueba ya no existe.',
  fuera_de_plazo: 'Esta prueba está fuera de plazo.',
  sin_inscripcion: 'Antes tienes que inscribirte en el campeonato.',
  sin_intentos: 'No te quedan intentos en este tramo.',
  intento_ya_enviado: 'Este intento ya se había enviado con otro tiempo.',
  tiempos_no_validos: 'El servidor ha rechazado los tiempos.',
  campeonato_finalizado: 'El campeonato ya está finalizado.',
  estado_no_valido: 'No se puede hacer en el estado actual.',
  sin_tramos: 'Añade al menos un tramo antes de publicarlo.',
  caducidad_no_valida: 'La caducidad debe estar entre 1 hora y 30 días.',
  nombre_no_valido: 'Escribe un nombre de piloto de hasta 20 letras.',
  coche_bloqueado: 'Ya has corrido con este coche: no se puede cambiar hasta el próximo campeonato.',
  sin_tiempo_asistencia: 'No queda tiempo de asistencia para esa reparación.',
  repeticion_no_valida: 'La repetición está dañada y no se ha podido guardar.',
  demasiados_mensajes: 'Vas muy rápido. Espera un minuto antes de escribir más.',
  sin_espacio: 'No queda espacio en este dispositivo para guardar la repetición.',
  demasiadas_altas: 'Hoy ya se han creado muchas cuentas nuevas. Prueba mañana o entra con el enlace de otra liga.',
  demasiadas_ligas: 'Ya tienes cinco ligas en juego. Termina o cancela alguna antes de crear otra.',
  version_antigua: 'Esta versión del juego es antigua. Ciérralo del todo y vuelve a abrirlo.',
  enlace_no_valido: 'Este enlace no vale: ha caducado o ya se usó. Pide otro.',
  reglas_no_validas: 'Alguna regla está fuera de los límites permitidos.',
  duracion_no_valida: 'La liga debe durar entre 3 jornadas y tantas como tramos cortos hay.',
  fecha_no_valida: 'La liga puede empezar hoy o en los próximos 60 días.',
  liga_cerrada: 'Esta liga ya ha terminado.',
  ya_inscrito: 'Ya estás en esta liga.',
  garaje_no_valido: 'Ese coche no está en tu garaje de la liga.',
  jornada_cerrada: 'Esta jornada ya está cerrada.',
  no_participa: 'No participas en esta jornada. Entrarás en la siguiente.',
  intento_abierto: 'Tienes un intento a medias. Espera a que se envíe o dalo por perdido.',
  coche_en_taller: 'Ese coche está en el taller.',
  coche_no_apto: 'Con ese daño el coche no puede tomar la salida en esta liga. Pásalo por el taller o corre con otro.',
  coche_en_jornada: 'Este coche está corriendo la jornada de hoy: podrás tocarlo cuando completes tus tres intentos o se cierre el día.',
  nada_que_reparar: 'Esas piezas no tienen daños.',
  mejora_no_compatible: 'Este coche no admite esa mejora.',
  nivel_maximo: 'Ya lo tienes al máximo.',
  limite_de_mejoras: 'Has llegado al límite de mejoras de esta fase de la liga. Subirá con las jornadas.',
  sin_creditos: 'No tienes créditos suficientes.',
  sin_repeticiones: 'De esta jornada no hay ninguna repetición guardada. Se conservan durante un mes.',
  quedan_intentos: 'La repetición con todos se abre cuando gastes tus tres intentos o cuando cierre la jornada.',
  faltan_intentos: 'Se podrá votar cuando todo el mundo haya completado sus tres intentos.',
};

interface Raw { message?: string; code?: string; status?: number }

/** Sin respuesta del servidor: tiene sentido reintentar más tarde. */
export function isNetworkError(e: unknown) {
  const { message = '', status } = (e ?? {}) as Raw;
  return status === 0 || /failed to fetch|networkerror|load failed|fetch failed|failed to send a request|timeout|timed out/i.test(message);
}

/** El servidor ha entendido la petición y la rechaza: reintentar no cambia nada. */
export const isFinalError = (e: unknown) => /^(P0001|42501|22|23)/.test((e as Raw)?.code ?? '');

export function errorText(e: unknown): string {
  const { message = '', code = '' } = (e ?? {}) as Raw;
  if (TEXTS[message]) return tr(TEXTS[message]);
  if (isNetworkError(e)) return tr('No hay conexión con el servidor. Comprueba internet e inténtalo otra vez.');
  if (code === '23514') return tr('Hay algún dato fuera de los límites permitidos.');
  if (code === 'over_request_rate_limit') return tr('Demasiados intentos seguidos. Espera unos minutos.');
  return tr('El servidor no ha podido completar la operación. Inténtalo de nuevo en un momento.');
}
