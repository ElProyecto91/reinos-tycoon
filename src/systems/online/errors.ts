const TEXTS: Record<string, string> = {
  sin_permiso: 'No tienes permiso para hacer esto.',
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
  correo_no_valido: 'Ese correo no parece correcto.',
  correo_en_uso: 'Ya hay una cuenta con ese correo. Entra con ella y luego usa la invitación.',
  coche_bloqueado: 'Ya has corrido con este coche: no se puede cambiar hasta el próximo campeonato.',
  sin_tiempo_asistencia: 'No queda tiempo de asistencia para esa reparación.',
  repeticion_no_valida: 'La repetición está dañada y no se ha podido guardar.',
  demasiados_mensajes: 'Vas muy rápido. Espera un minuto antes de escribir más.',
  sin_espacio: 'No queda espacio en este dispositivo para guardar la repetición.',
  contrasena_corta: 'La contraseña debe tener entre 8 y 72 caracteres.',
  contrasena_debil: 'Esa contraseña es demasiado fácil. Prueba con otra más larga.',
  enlace_no_valido: 'Este enlace no vale: ha caducado o ya se usó. Pide otro.',
  'Invalid login credentials': 'Correo o contraseña incorrectos.',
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
  if (TEXTS[message]) return TEXTS[message];
  if (isNetworkError(e)) return 'No hay conexión con el servidor. Comprueba internet e inténtalo otra vez.';
  if (code === '23514') return 'Hay algún dato fuera de los límites permitidos.';
  if (code === 'over_request_rate_limit') return 'Demasiados intentos seguidos. Espera unos minutos.';
  return 'El servidor no ha podido completar la operación. Inténtalo de nuevo en un momento.';
}
