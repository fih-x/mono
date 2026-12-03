import { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { bootGlobe } from './globe-boot.ts';
import { mountGlobe } from './globe-view.ts';

function Globe() {
	const [supported, setSupported] = useState(true);
	// A stable ref callback, so a re-render does not start a second renderer on the same canvas.
	const mount = useCallback((canvas: HTMLCanvasElement | null) => { if (canvas !== null) void mountGlobe(canvas).then((renderer) => setSupported(renderer !== undefined)); }, []);
	if (!supported) return <p className="message">This globe needs a browser with WebGPU.</p>;
	return <canvas ref={mount} />;
}

await bootGlobe(() => createRoot(document.querySelector('#root')!).render(<Globe />));
