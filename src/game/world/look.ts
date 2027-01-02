import * as THREE from 'three';

/**
 * El AgX de three.js deja la imagen plana a propósito, para etalonar después.
 * Aquí se le añade ese etalonaje: algo más de contraste y de color.
 */
const HOOK = 'color = agxDefaultContrastApprox( color );';
const LOOK = `${HOOK}
	color = pow( color, vec3( 1.16 ) );
	color = mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, 1.26 );`;

export function applyLook() {
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  if (!chunk.includes('vec3( 1.16 )')) THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(HOOK, LOOK);
}
