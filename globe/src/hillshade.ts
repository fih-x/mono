import { visibleTiles, type Vec3 } from './geometry.ts';
import { COPY_DST, DEPTH_FORMAT, FRAME_WGSL, UNIFORM, VERTEX, type Frame, type Gpu, type Layer } from './renderer.ts';
import { elevations, GRID, hillshade, shadeScale, standInWeight, TERRAIN, tileGrid } from './terrain.ts';
import { drawable, fetchTile, stream, streamed, TileCache } from './tiles.ts';

const [SIZE, TEXTURE_COPY_DST, TEXTURE_BINDING, INDEX] = [256, 0x02, 0x04, 0x10];
// Shadows are a soft blue-grey at most this opaque, so the line art stays primary.
const SHADE_WGSL = /* wgsl */ `${FRAME_WGSL}
@group(1) @binding(0) var<uniform> tile: vec4f;
@group(1) @binding(1) var shade: texture_2d<f32>;
@group(1) @binding(2) var filtering: sampler;
struct Ground { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn groundVertex(@location(0) p: vec3f, @location(1) uv: vec2f) -> Ground { return Ground(frame.viewProj * vec4f(tile.xyz + p, 1.0), uv); }
@fragment fn groundFragment(in: Ground) -> @location(0) vec4f { return vec4f(0.3, 0.32, 0.38, 0.35 * tile.w * textureSample(shade, filtering, in.uv).r); }`;

type ShadeTile = { center: Vec3; vertices: GPUBuffer; texture: GPUTexture; uniform: GPUBuffer; group: GPUBindGroup; ready: number };

// Shaded relief under the line art: Terrarium elevation per visible tile, shaded from the north-west (terrain.ts) and laid
// on the ground as soft shadow. Tiles stand in and fade like the base map's; the layer is added before it, so lines and
// buildings stay on top, and it writes no depth.
export class HillshadeLayer implements Layer {
	readonly cache = new TileCache<ShadeTile>(256, (tile) => (tile.vertices.destroy(), tile.texture.destroy(), tile.uniform.destroy()));
	readonly pending = new Map<string, AbortController>();
	readonly failed = new Map<string, number>();
	readonly since = new Map<string, number>();
	// Last frame's visible tiles, which keep their level of detail within a margin (visibleTiles).
	visible = new Set<string>();
	// Visible tiles drawn in full stay so while a neighbour loads, as in BaseMapLayer.
	readonly shown = new Set<string>();
	gpu!: Gpu;
	pipeline!: GPURenderPipeline;
	group!: GPUBindGroup;
	indices!: GPUBuffer;
	sampler!: GPUSampler;

	attach(gpu: Gpu): void {
		const module = gpu.device.createShaderModule({ code: SHADE_WGSL });
		this.pipeline = gpu.device.createRenderPipeline({
			layout: 'auto',
			vertex: { module, buffers: [{ arrayStride: 20, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x2' }] }] },
			fragment: { module, targets: [{ format: gpu.format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
			depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'less' },
		});
		this.group = gpu.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: gpu.frame } }] });
		const indices = Array.from({ length: GRID * GRID }, (_, k) => [0, 1, GRID + 1, 1, GRID + 2, GRID + 1].map((corner) => Math.floor(k / GRID) * (GRID + 1) + (k % GRID) + corner)).flat();
		this.indices = gpu.device.createBuffer({ size: indices.length * 4, usage: INDEX | COPY_DST });
		gpu.device.queue.writeBuffer(this.indices, 0, new Uint32Array(indices));
		this.sampler = gpu.device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
		this.gpu = gpu;
	}

	draw(pass: GPURenderPassEncoder, frame: Frame): void {
		const visible = (this.visible = visibleTiles(frame.camera, this.visible));
		const now = performance.now();
		stream(new Set([...streamed(visible, this.pending)].filter((key) => (this.failed.get(key) ?? 0) <= Date.now())), this.cache, this.pending, (key, signal) => this.load(key, signal));
		for (const key of visible) if (!this.since.has(key)) this.since.set(key, now);
		for (const key of this.since.keys()) if (!visible.has(key)) this.since.delete(key);
		for (const key of this.shown) if (!visible.has(key)) this.shown.delete(key);
		const readyAt = (key: string) => { const tile = this.cache.entries.get(key); return tile && Math.max(tile.ready, this.since.get(key) ?? 0); };
		pass.setPipeline(this.pipeline);
		pass.setBindGroup(0, this.group);
		pass.setIndexBuffer(this.indices, 'uint32');
		const opacities = drawable(visible, readyAt, now, (key) => this.shown.has(key));
		for (const [key, opacity] of opacities) if (opacity === 1 && visible.has(key)) this.shown.add(key);
		for (const [key, opacity] of opacities) {
			const tile = this.cache.get(key)!;
			this.gpu.device.queue.writeBuffer(tile.uniform, 0, new Float32Array([0, 1, 2, 3].map((k) => (k < 3 ? tile.center[k]! - frame.eye[k]! : opacity * standInWeight(Number(key.split('/')[0]), frame.zoom)))));
			pass.setBindGroup(1, tile.group);
			pass.setVertexBuffer(0, tile.vertices);
			pass.drawIndexed(GRID * GRID * 6);
		}
	}

	// Through the shared tile fetcher (failures and aborts handled there), the whole-world tile first.
	load(key: string, signal: AbortSignal): void {
		const [z, x, y] = key.split('/').map(Number) as [number, number, number];
		const url = Promise.resolve(TERRAIN.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)));
		fetchTile(url, key, signal, z === 0 ? 'high' : 'low', this.pending, this.failed, async (response) => {
				const canvas = new OffscreenCanvas(SIZE, SIZE).getContext('2d')!;
				canvas.drawImage(await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), 0, 0);
				const shade = hillshade(elevations(canvas.getImageData(0, 0, SIZE, SIZE).data), shadeScale(z, y));
				if (signal.aborted) return;
				const device = this.gpu.device;
				const { center, vertices } = tileGrid(z, x, y);
				const buffer = device.createBuffer({ size: vertices.byteLength, usage: VERTEX | COPY_DST });
				device.queue.writeBuffer(buffer, 0, vertices);
				const texture = device.createTexture({ size: [SIZE, SIZE], format: 'r8unorm', usage: TEXTURE_BINDING | TEXTURE_COPY_DST });
				device.queue.writeTexture({ texture }, shade, { bytesPerRow: SIZE }, [SIZE, SIZE]);
				const uniform = device.createBuffer({ size: 16, usage: UNIFORM | COPY_DST });
				const entries = [{ buffer: uniform }, texture.createView(), this.sampler];
				const group = device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(1), entries: entries.map((resource, binding) => ({ binding, resource })) });
				this.cache.set(key, { center, vertices: buffer, texture, uniform, group, ready: performance.now() });
		});
	}

	detach(): void {
		for (const controller of this.pending.values()) controller.abort();
		for (const tile of this.cache.entries.values()) this.cache.onEvict(tile);
	}
}
