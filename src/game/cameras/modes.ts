// Aparte de la cámara: los ajustes enseñan los nombres sin cargar el motor 3D.
export type Follow = 'cerca' | 'media' | 'lejos';
export type Mounted = 'capo' | 'interior' | 'parachoques' | 'lateral';
export type CameraMode = Follow | Mounted;
export const CAMERA_MODES: CameraMode[] = ['cerca', 'media', 'lejos', 'capo', 'interior', 'parachoques', 'lateral'];
export const CAMERA_NAMES: Record<CameraMode, string> = {
  cerca: 'Cercana', media: 'Media', lejos: 'Lejana', capo: 'Capó', interior: 'Interior', parachoques: 'Parachoques', lateral: 'Rueda',
};
