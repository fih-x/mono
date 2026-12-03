import { BaseMapLayer } from 'globe/src/basemap.ts';
import { flight, FLIGHT_MS, ORBIT_SPEED, type Scale } from 'globe/src/flight.ts';
import type { Camera } from 'globe/src/geometry.ts';
import { HeatmapLayer } from 'globe/src/heatmap.ts';
import { HillshadeLayer } from 'globe/src/hillshade.ts';
import { pick } from 'globe/src/pick.ts';
import { PinsLayer } from 'globe/src/pins.ts';
import { createRenderer } from 'globe/src/renderer.ts';
import { heatmapPixels, wheelAltitude, type Place } from './globe-data.ts';

// Line art on white: the globe's fill, a shade off the white background so its edge shows (RGBA).
const [GLOBE, BACKGROUND] = [[0.97, 0.97, 0.97, 1], [1, 1, 1, 1]];

// Starts the renderer on the canvas, for the globe page and the region page alike; undefined without WebGPU. Dragging
// moves the view along the screen, middle-dragging tilts it (up to 85°, nearly parallel to the ground, up and down) and
// turns it (left and right), the wheel (and trackpad pinch) changes the altitude, and the latitude stays within ±85°
// because the camera frame degenerates at the poles. What the chat asks for: `flyTo` moves the camera to a place in a
// short transition and, at city or building scale, then circles it until the user takes over; `showHeatmap` replaces the
// heatmap.
export async function mountGlobe(canvas: HTMLCanvasElement) {
	const renderer = await createRenderer(canvas, GLOBE!, BACKGROUND!);
	if (renderer === undefined) return undefined;
	renderer.add(new HillshadeLayer());
	renderer.add(new BaseMapLayer());
	// Until the chat shows one, the heatmap is a single transparent pixel.
	const heatmap = new HeatmapLayer({ image: await createImageBitmap(new ImageData(1, 1)), northWest: [-1, 1], southEast: [1, -1] });
	renderer.add(heatmap);
	const motion = { flight: undefined as { from: Camera; to: { lon: number; lat: number; scale: Scale }; start: number } | undefined, orbit: false, last: performance.now() };
	// The chat's places as pins; a click (a press that did not drag) on one hands it and its spot to `chosen`.
	const pins = new PinsLayer<Place>(() => ({ color: [0.85, 0.15, 0.1, 1], radius: 6 }));
	renderer.add(pins);
	const shown = { places: [] as Place[], chosen: (_place: Place | undefined, _x: number, _y: number) => {}, down: [0, 0] };
	canvas.addEventListener('pointerdown', (event) => {
		Object.assign(motion, { flight: undefined, orbit: false });
		shown.down = [event.offsetX, event.offsetY];
	});
	canvas.addEventListener('click', (event) => {
		if (Math.hypot(event.offsetX - shown.down[0]!, event.offsetY - shown.down[1]!) > 4) return;
		const index = pick(camera, shown.places, event.offsetX, event.offsetY, canvas.clientWidth, canvas.clientHeight, 12);
		shown.chosen(index === undefined ? undefined : shown.places[index], event.offsetX, event.offsetY);
	});
	const camera: Camera = { lon: 10, lat: 45, altitude: 2, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1 };
	canvas.addEventListener('pointermove', (event) => {
		if (event.buttons === 4) {
			camera.tilt = Math.max(0, Math.min((85 * Math.PI) / 180, camera.tilt - event.movementY * 0.005));
			camera.heading += event.movementX * 0.005;
		}
		if (event.buttons !== 1) return;
		const [degrees, cos, sin] = [(camera.altitude * 60) / canvas.clientHeight, Math.cos(camera.heading), Math.sin(camera.heading)];
		camera.lon -= (event.movementX * cos - event.movementY * sin) * degrees;
		camera.lat = Math.max(-85, Math.min(85, camera.lat + (event.movementX * sin + event.movementY * cos) * degrees));
	});
	// A middle click would otherwise start the browser's autoscroll.
	canvas.addEventListener('mousedown', (event) => event.button === 1 && event.preventDefault());
	canvas.addEventListener('wheel', (event) => {
		event.preventDefault();
		Object.assign(motion, { flight: undefined, orbit: false });
		camera.altitude = wheelAltitude(camera.altitude, event.deltaY, event.deltaMode, canvas.clientHeight);
	}, { passive: false });
	const frame = () => {
		[canvas.width, canvas.height] = [canvas.clientWidth * devicePixelRatio, canvas.clientHeight * devicePixelRatio];
		camera.aspect = canvas.width / canvas.height;
		const now = performance.now();
		if (motion.flight !== undefined) Object.assign(camera, flight(motion.flight.from, motion.flight.to, Math.min(1, (now - motion.flight.start) / FLIGHT_MS)));
		if (motion.flight !== undefined && now - motion.flight.start >= FLIGHT_MS) Object.assign(motion, { flight: undefined, orbit: ['city', 'building'].includes(motion.flight.to.scale) });
		if (motion.orbit) camera.heading += (ORBIT_SPEED * (now - motion.last)) / 1000;
		motion.last = now;
		renderer.draw(camera);
		requestAnimationFrame(frame);
	};
	requestAnimationFrame(frame);
	return {
		flyTo: (to: { lon: number; lat: number; scale: Scale }) => Object.assign(motion, { flight: { from: { ...camera }, to, start: performance.now() }, orbit: false }),
		// Replaces the pins with `places`; `chosen` gets the clicked one (undefined for a click beside every pin).
		showPins: (places: Place[], chosen: (place: Place | undefined, x: number, y: number) => void) => {
			pins.remove(shown.places.map((_, index) => String(index)));
			pins.upsert(places.map((place, index) => ({ id: String(index), geometry: { type: 'point' as const, lon: place.lon, lat: place.lat }, attributes: place })));
			Object.assign(shown, { places, chosen });
		},
		showHeatmap: async (grid: number[][], northWest: [number, number], southEast: [number, number]) => {
			const { width, height, data } = heatmapPixels(grid);
			heatmap.update({ image: await createImageBitmap(new ImageData(data, width, height)), northWest, southEast });
		},
	};
}
