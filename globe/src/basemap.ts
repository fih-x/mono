import { buildingMeshes } from './buildings.ts';
import { tileSegments, visibleTiles, type Vec3 } from './geometry.ts';
import { decodeTile } from './mvt.ts';
import { COPY_DST, DEPTH_FORMAT, FRAME_WGSL, UNIFORM, VERTEX, type Frame, type Gpu, type Layer } from './renderer.ts';
import { BUILDING_STYLE, STYLES, styleOf } from './style.ts';
import { drawable, fetchTile, stream, streamed, TileCache } from './tiles.ts';

// OpenStreetMap vector tiles (OpenMapTiles schema) from OpenFreeMap, through back's tile proxy, which names the tile URLs.
const TILEJSON = '/globe/tiles.json';

// Each segment is a screen-space quad of its style's width, with a soft 1 px edge and a slight per-segment wobble.
const LINES_WGSL = /* wgsl */ `${FRAME_WGSL}
@group(0) @binding(1) var<uniform> styles: array<vec4f, 16>;
@group(1) @binding(0) var<uniform> tile: vec4f;
struct Line { @builtin(position) position: vec4f, @location(0) color: vec4f, @location(1) edge: f32, @location(2) half: f32 }
@vertex fn lineVertex(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32, @location(0) a: vec3f, @location(1) b: vec3f, @location(2) style: f32) -> Line {
	let k = u32(style);
	let clipA = frame.viewProj * vec4f(tile.xyz + a, 1.0);
	let clipB = frame.viewProj * vec4f(tile.xyz + b, 1.0);
	let screen = frame.viewport.xy * 0.5;
	let dir = normalize((clipB.xy / clipB.w - clipA.xy / clipA.w) * screen + vec2f(1e-6, 0.0));
	let side = select(-1.0, 1.0, i == 1u || i == 4u || i == 5u);
	let clip = select(clipA, clipB, i == 2u || i == 3u || i == 5u);
	let half = styles[2u * k + 1u].x * 0.5 + 0.5;
	let wobble = (fract(sin(f32(n) * 12.9898) * 43758.5453) - 0.5) * 0.4;
	let offset = vec2f(-dir.y, dir.x) * (side * half + wobble) / screen;
	return Line(vec4f(clip.xy + offset * clip.w, clip.z, clip.w), styles[2u * k] * vec4f(1.0, 1.0, 1.0, distanceFade(clip.w, styles[2u * k + 1u].y)), side * half, half);
}
@fragment fn lineFragment(in: Line) -> @location(0) vec4f {
	return vec4f(in.color.rgb, in.color.a * tile.w * clamp(in.half - abs(in.edge), 0.0, 1.0));
}
// Past fade camera heights a style fades out over as far again (0: never).
fn distanceFade(w: f32, fade: f32) -> f32 { return select(1.0, clamp(2.0 - w / (fade * (length(frame.eye.xyz) - 1.0)), 0.0, 1.0), fade > 0.0); }
// Building faces: white, so the lines behind them fail the depth test (hidden-line drawing). They fade with their tile and,
// like their edges, with distance; faded past half they are dropped, so they no longer hide the lines behind them.
struct Face { @builtin(position) position: vec4f, @location(0) far: f32 }
@vertex fn faceVertex(@location(0) p: vec3f) -> Face {
	let clip = frame.viewProj * vec4f(tile.xyz + p, 1.0);
	return Face(clip, distanceFade(clip.w, f32(${STYLES[BUILDING_STYLE]![5]})));
}
@fragment fn faceFragment(in: Face) -> @location(0) vec4f {
	if (in.far < 0.5) { discard; }
	return vec4f(1.0, 1.0, 1.0, tile.w * in.far);
}`;

type GpuTile = { center: Vec3; segments: GPUBuffer; count: number; offset: GPUBuffer; group: GPUBindGroup; ready: number; faces: GPUBuffer; faceCount: number; faceGroup: GPUBindGroup };

export class BaseMapLayer implements Layer {
	readonly template: Promise<string> = fetch(TILEJSON).then(async (response) => (await response.json()).tiles[0]);
	readonly cache = new TileCache<GpuTile>(256, (tile) => (tile.segments.destroy(), tile.offset.destroy(), tile.faces.destroy()));
	readonly pending = new Map<string, AbortController>();
	readonly failed = new Map<string, number>();
	// When each visible tile came into view: a cached tile fades in from then rather than appearing at once.
	readonly since = new Map<string, number>();
	// Last frame's visible tiles, which keep their level of detail within a margin (visibleTiles).
	visible = new Set<string>();
	// The visible tiles drawn in full: rotating the view must not hide them again while a new neighbour loads.
	readonly shown = new Set<string>();
	gpu!: Gpu;
	pipeline!: GPURenderPipeline;
	group!: GPUBindGroup;
	facePipeline!: GPURenderPipeline;
	faceGroup!: GPUBindGroup;

	attach(gpu: Gpu): void {
		const module = gpu.device.createShaderModule({ code: LINES_WGSL });
		const attributes: GPUVertexAttribute[] = [0, 1, 2].map((location) => ({ shaderLocation: location, offset: location * 12, format: location === 2 ? 'float32' : 'float32x3' }));
		const blend = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } as const;
		this.pipeline = gpu.device.createRenderPipeline({
			layout: 'auto',
			vertex: { module, entryPoint: 'lineVertex', buffers: [{ arrayStride: 28, stepMode: 'instance', attributes }] },
			fragment: { module, entryPoint: 'lineFragment', targets: [{ format: gpu.format, blend }] },
			depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'less' },
		});
		const styles = gpu.device.createBuffer({ size: 256, usage: UNIFORM | COPY_DST });
		gpu.device.queue.writeBuffer(styles, 0, new Float32Array(STYLES.flatMap(([r, g, b, a, width, fade]) => [r!, g!, b!, a!, width!, fade ?? 0, 0, 0])));
		this.group = gpu.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: gpu.frame } }, { binding: 1, resource: { buffer: styles } }] });
		// Faces sit a little behind their own edges (depth bias), so the edges on them stay visible.
		this.facePipeline = gpu.device.createRenderPipeline({
			layout: 'auto',
			vertex: { module, entryPoint: 'faceVertex', buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
			fragment: { module, entryPoint: 'faceFragment', targets: [{ format: gpu.format, blend }] },
			depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'less', depthBias: 8, depthBiasSlopeScale: 2 },
		});
		this.faceGroup = gpu.device.createBindGroup({ layout: this.facePipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: gpu.frame } }] });
		this.gpu = gpu;
	}

	draw(pass: GPURenderPassEncoder, frame: Frame): void {
		const visible = (this.visible = visibleTiles(frame.camera, this.visible));
		stream(this.retryable(streamed(visible, this.pending)), this.cache, this.pending, (key, signal) => this.load(key, signal));
		const now = performance.now();
		for (const key of visible) if (!this.since.has(key)) this.since.set(key, now);
		for (const key of this.since.keys()) if (!visible.has(key)) this.since.delete(key);
		for (const key of this.shown) if (!visible.has(key)) this.shown.delete(key);
		const readyAt = (key: string) => { const tile = this.cache.entries.get(key); return tile && Math.max(tile.ready, this.since.get(key) ?? 0); };
		// Drawing refreshes each drawn tile in the LRU, so tiles standing in for missing ones are not evicted meanwhile.
		const opacities = drawable(visible, readyAt, now, (key) => this.shown.has(key));
		for (const [key, opacity] of opacities) if (opacity === 1 && visible.has(key)) this.shown.add(key);
		const tiles = [...opacities].map(([key, opacity]) => [this.cache.get(key)!, opacity] as const).filter(([tile]) => tile.count > 0);
		// All faces first: lines write no depth, so a face drawn after a line in front of it would paint over that line.
		pass.setPipeline(this.facePipeline);
		pass.setBindGroup(0, this.faceGroup);
		for (const [tile, opacity] of tiles) {
			// The tile centre minus the camera, taken in float64, so only small offsets reach float32; then the tile's opacity.
			this.gpu.device.queue.writeBuffer(tile.offset, 0, new Float32Array([0, 1, 2, 3].map((k) => (k < 3 ? tile.center[k]! - frame.eye[k]! : opacity))));
			if (tile.faceCount === 0) continue;
			pass.setBindGroup(1, tile.faceGroup);
			pass.setVertexBuffer(0, tile.faces);
			pass.draw(tile.faceCount);
		}
		pass.setPipeline(this.pipeline);
		pass.setBindGroup(0, this.group);
		for (const [tile] of tiles) {
			pass.setBindGroup(1, tile.group);
			pass.setVertexBuffer(0, tile.segments);
			pass.draw(6, tile.count);
		}
	}

	// The given tiles minus those still waiting after a failed fetch.
	retryable(keys: Set<string>): Set<string> {
		const now = Date.now();
		return new Set([...keys].filter((key) => (this.failed.get(key) ?? 0) <= now));
	}

	// A failed fetch ends the tile's wait and holds the tile back for RETRY_MS; an aborted one leaves no trace. The small
	// whole-world fallback goes first, since on a slow link it would otherwise share the bandwidth with every big tile.
	load(key: string, signal: AbortSignal): void {
		const [z, x, y] = key.split('/').map(Number) as [number, number, number];
		const url = this.template.then((template) => template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)));
		fetchTile(url, key, signal, z === 0 ? 'high' : 'low', this.pending, this.failed, async (response) => {
				const layers = decodeTile(new Uint8Array(await response.arrayBuffer()));
				const { center, segments: lines } = tileSegments(z, x, y, layers, styleOf);
				const { faces, edges } = buildingMeshes(z, x, y, layers.get('building') ?? { extent: 1, features: [] }, center, BUILDING_STYLE);
				const segments = new Float32Array([...lines, ...edges]);
				// The tile left the view while loading: a newer load may own its key now, so this one leaves no trace.
				if (signal.aborted) return;
				const device = this.gpu.device;
				const buffer = device.createBuffer({ size: Math.max(28, segments.byteLength), usage: VERTEX | COPY_DST });
				device.queue.writeBuffer(buffer, 0, segments);
				const offset = device.createBuffer({ size: 16, usage: UNIFORM | COPY_DST });
				const group = device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(1), entries: [{ binding: 0, resource: { buffer: offset } }] });
				const faceBuffer = device.createBuffer({ size: Math.max(12, faces.byteLength), usage: VERTEX | COPY_DST });
				device.queue.writeBuffer(faceBuffer, 0, faces);
				const faceGroup = device.createBindGroup({ layout: this.facePipeline.getBindGroupLayout(1), entries: [{ binding: 0, resource: { buffer: offset } }] });
				this.cache.set(key, { center, segments: buffer, count: segments.length / 7, offset, group, ready: performance.now(), faces: faceBuffer, faceCount: faces.length / 3, faceGroup });
		});
	}

	detach(): void {
		for (const controller of this.pending.values()) controller.abort();
		for (const tile of this.cache.entries.values()) this.cache.onEvict(tile);
	}
}
