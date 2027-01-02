/** Visor del taller: la nave, el coche y una reparación, sin liga ni servidor. Uso: `npm run dev` y abrir /tools/visor/nave/. */
import '@fontsource/barlow-condensed/latin-800-italic.css';
import { getCar } from '../../../src/data/cars';
import { QUALITY, type QualityName } from '../../../src/game/engine/quality';
import { noWear, type Part, type Wear } from '../../../src/game/vehicles/damage';
import { Workshop, type View } from '../../../src/game/vehicles/workshop';
import { DEFAULT_LOOKS } from '../../../src/stores/settings';

const q = new URLSearchParams(location.search);
const spec = getCar(q.get('coche') ?? 'skodia-fabya-r5');
const shop = new Workshop(document.querySelector('canvas')!, { quality: QUALITY[(q.get('calidad') ?? 'alto') as QualityName], still: q.has('quieto'), onMarks: () => {}, onReady: () => { document.title = 'listo'; } });
const wear: Wear = { ...noWear(), ...(JSON.parse(q.get('dano') ?? '{}') as Partial<Wear>) };
const parts = q.get('obra')?.split(',') as Part[] | undefined;
await document.fonts.load('italic 800 80px "Barlow Condensed"');
shop.setCar(spec, { ...DEFAULT_LOOKS[spec.id], driver: 'Yeray Santana', codriver: 'Nira Medina' }, wear);
shop.setWork(parts ?? null);
if (q.get('vista')) shop.look(q.get('vista') as View, true);
Object.assign(window, { shop });
