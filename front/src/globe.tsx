import { BaseMapLayer } from 'globe/src/basemap.ts';
import type { Camera } from 'globe/src/geometry.ts';
import { createRenderer } from 'globe/src/renderer.ts';
import { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { bootGlobe } from './globe-boot.ts';

// Line art on white: the globe's fill, a shade off the white background so its edge shows (RGBA).
const [GLOBE, BACKGROUND] = [[0.97, 0.97, 0.97, 1], [1, 1, 1, 1]];

// Starts the renderer on the canvas; false without WebGPU. Dragging rotates, the wheel (and trackpad pinch) changes the
// altitude, and the latitude stays within ±85° because the camera frame degenerates at the poles.
async function start(canvas: HTMLCanvasElement): Promise<boolean> {
	const renderer = await createRenderer(canvas, GLOBE!, BACKGROUND!);
	if (renderer === undefined) return false;
	renderer.add(new BaseMapLayer());
	const camera: Camera = { lon: 10, lat: 45, altitude: 2, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1 };
	canvas.addEventListener('pointermove', (event) => {
		if (event.buttons !== 1) return;
		const degrees = (camera.altitude * 60) / canvas.clientHeight;
		camera.lon -= event.movementX * degrees;
		camera.lat = Math.max(-85, Math.min(85, camera.lat + event.movementY * degrees));
	});
	canvas.addEventListener('wheel', (event) => {
		event.preventDefault();
		camera.altitude = Math.max(1e-4, Math.min(10, camera.altitude * Math.exp(event.deltaY * 0.001)));
	}, { passive: false });
	const frame = () => {
		[canvas.width, canvas.height] = [canvas.clientWidth * devicePixelRatio, canvas.clientHeight * devicePixelRatio];
		camera.aspect = canvas.width / canvas.height;
		renderer.draw(camera);
		requestAnimationFrame(frame);
	};
	requestAnimationFrame(frame);
	return true;
}

function Globe() {
	const [supported, setSupported] = useState(true);
	// A stable ref callback, so a re-render does not start a second renderer on the same canvas.
	const mount = useCallback((canvas: HTMLCanvasElement | null) => { if (canvas !== null) void start(canvas).then(setSupported); }, []);
	if (!supported) return <p className="message">This globe needs a browser with WebGPU.</p>;
	return <canvas ref={mount} />;
}

await bootGlobe(() => createRoot(document.querySelector('#root')!).render(<Globe />));
