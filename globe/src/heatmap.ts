import { COPY_DST, DEPTH_FORMAT, FRAME_WGSL, RENDER_ATTACHMENT, UNIFORM, type Gpu, type Layer } from './renderer.ts';

// A heatmap image and the lon/lat (degrees) of its north-west and south-east corners. The image is equirectangular: its
// pixels spread linearly in longitude and latitude across the bounds.
export type Heatmap = { image: ImageBitmap; northWest: [number, number]; southEast: [number, number] };

// The bounds uniform: west, north and the inverse longitude and latitude spans. Bounds whose east lies west of their west
// cross the antimeridian and span past 180°.
export function heatmapBounds({ northWest: [west, north], southEast: [east, south] }: Heatmap): number[] {
	return [west, north, 1 / (east < west ? east + 360 - west : east - west), 1 / (north - south)];
}

const [TEXTURE_COPY_DST, TEXTURE_BINDING] = [0x02, 0x04]; // texture usages, unlike the buffer usages in renderer.ts
// One screen triangle; each fragment casts its ray at the bare sphere and samples the image where the near hit falls
// within the bounds. Once terrain displaces the surface, the hit must come from the depth buffer instead.
const HEATMAP_WGSL = /* wgsl */ `${FRAME_WGSL}
@group(0) @binding(1) var<uniform> bounds: vec4f;
@group(0) @binding(2) var image: texture_2d<f32>;
@group(0) @binding(3) var filtering: sampler;
struct Sky { @builtin(position) position: vec4f, @location(0) ndc: vec2f }
@vertex fn screenVertex(@builtin(vertex_index) i: u32) -> Sky {
	let corner = vec2f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0);
	return Sky(vec4f(corner, 0.0, 1.0), corner);
}
@fragment fn imageFragment(in: Sky) -> @location(0) vec4f {
	let ray = normalize(frame.forward.xyz + frame.right.xyz * in.ndc.x + frame.up.xyz * in.ndc.y);
	let b = dot(frame.eye.xyz, ray);
	let d = b * b - dot(frame.eye.xyz, frame.eye.xyz) + frame.eye.w * frame.eye.w;
	if (d < 0.0 || b >= 0.0) { discard; }
	let hit = normalize(frame.eye.xyz + ray * (-b - sqrt(d)));
	let lon = degrees(atan2(hit.z, hit.x));
	let uv = vec2f((lon - bounds.x - 360.0 * floor((lon - bounds.x) / 360.0)) * bounds.z, (bounds.y - degrees(asin(hit.y))) * bounds.w);
	if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { discard; }
	return textureSampleLevel(image, filtering, uv, 0.0);
}`;

// A heatmap image projected onto the globe as an overlay. `update` replaces the image or its bounds live, once added.
export class HeatmapLayer implements Layer {
	private heatmap: Heatmap;
	private gpu!: Gpu;
	private pipeline!: GPURenderPipeline;
	private bounds!: GPUBuffer;
	private sampler!: GPUSampler;
	private texture!: GPUTexture;
	private group!: GPUBindGroup;

	constructor(heatmap: Heatmap) {
		this.heatmap = heatmap;
	}

	attach(gpu: Gpu) {
		this.gpu = gpu;
		const module = gpu.device.createShaderModule({ code: HEATMAP_WGSL });
		this.pipeline = gpu.device.createRenderPipeline({
			layout: 'auto',
			vertex: { module, entryPoint: 'screenVertex' },
			fragment: { module, entryPoint: 'imageFragment', targets: [{ format: gpu.format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
			depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'always' },
		});
		this.bounds = gpu.device.createBuffer({ size: 16, usage: UNIFORM | COPY_DST });
		this.sampler = gpu.device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
		this.upload();
	}

	update(heatmap: Heatmap) {
		this.heatmap = heatmap;
		this.texture.destroy();
		this.upload();
	}

	private upload() {
		const [{ device }, heatmap] = [this.gpu, this.heatmap];
		device.queue.writeBuffer(this.bounds, 0, new Float32Array(heatmapBounds(heatmap)));
		this.texture = device.createTexture({ size: [heatmap.image.width, heatmap.image.height], format: 'rgba8unorm', usage: TEXTURE_BINDING | TEXTURE_COPY_DST | RENDER_ATTACHMENT });
		device.queue.copyExternalImageToTexture({ source: heatmap.image }, { texture: this.texture }, [heatmap.image.width, heatmap.image.height]);
		const entries = [{ buffer: this.gpu.frame }, { buffer: this.bounds }, this.texture.createView(), this.sampler];
		this.group = device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: entries.map((resource, binding) => ({ binding, resource })) });
	}

	draw(pass: GPURenderPassEncoder) {
		pass.setPipeline(this.pipeline);
		pass.setBindGroup(0, this.group);
		pass.draw(3);
	}

	detach() {
		this.bounds.destroy();
		this.texture.destroy();
	}
}
