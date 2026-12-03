import { FeatureLayer, pointRecord, type Feature } from './features.ts';
import { DEPTH_FORMAT, FRAME_WGSL, type Gpu } from './renderer.ts';

// How a pin looks: linear RGBA and its radius in pixels.
export type PinStyle = { color: [number, number, number, number]; radius: number };

// A pin's instance record: position hi/lo (6), colour (4), radius (1).
export function pinRecord<A>(feature: Feature<A>, style: (attributes: A) => PinStyle): number[] {
	const { color, radius } = style(feature.attributes);
	return [...pointRecord(feature.geometry.lon, feature.geometry.lat), ...color, radius];
}

const STRIDE = 11;
const PINS_WGSL = /* wgsl */ `${FRAME_WGSL}
struct Pin { @builtin(position) position: vec4f, @location(0) color: vec4f, @location(1) corner: vec2f }
@vertex fn pinVertex(@builtin(vertex_index) i: u32, @location(0) high: vec3f, @location(1) low: vec3f, @location(2) color: vec4f, @location(3) radius: f32) -> Pin {
	let relative = (high - frame.eyeHigh.xyz) + (low - frame.eyeLow.xyz);
	let corner = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0;
	// A pin on the far side faces away from the eye and is dropped; a visible one is drawn over the surface it stands on.
	if (dot(high + low, relative) >= 0.0) { return Pin(vec4f(2.0, 2.0, 2.0, 1.0), color, corner); }
	let clip = frame.viewProj * vec4f(relative, 1.0);
	return Pin(vec4f(clip.xy + corner * radius * 2.0 / frame.viewport.xy * clip.w, clip.zw), color, corner);
}
@fragment fn pinFragment(in: Pin) -> @location(0) vec4f {
	let distance = length(in.corner);
	if (distance > 1.0) { discard; }
	return vec4f(in.color.rgb, in.color.a * (1.0 - smoothstep(0.8, 1.0, distance)));
}`;

// Individual location pins: round screen-space markers of a constant pixel size, one instance per feature; pins on the far
// side of the globe are dropped, the others drawn whole over the surface (a depth test at surface depth would clip them).
export class PinsLayer<A> extends FeatureLayer<A> {
	private readonly style: (attributes: A) => PinStyle;
	private pipeline!: GPURenderPipeline;
	private group!: GPUBindGroup;

	constructor(style: (attributes: A) => PinStyle) {
		super(STRIDE);
		this.style = style;
	}

	protected record(feature: Feature<A>) {
		return pinRecord(feature, this.style);
	}

	protected create(gpu: Gpu) {
		const module = gpu.device.createShaderModule({ code: PINS_WGSL });
		const attributes: GPUVertexAttribute[] = [['float32x3', 0], ['float32x3', 12], ['float32x4', 24], ['float32', 40]].map(([format, offset], location) => ({ format: format as GPUVertexFormat, offset: offset as number, shaderLocation: location }));
		this.pipeline = gpu.device.createRenderPipeline({
			layout: 'auto',
			vertex: { module, buffers: [{ arrayStride: STRIDE * 4, stepMode: 'instance', attributes }] },
			fragment: { module, targets: [{ format: gpu.format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
			primitive: { topology: 'triangle-strip' },
			depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'always' },
		});
		this.group = gpu.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: gpu.frame } }] });
	}

	draw(pass: GPURenderPassEncoder) {
		this.upload();
		if (this.store.count === 0) return;
		pass.setPipeline(this.pipeline);
		pass.setBindGroup(0, this.group);
		pass.setVertexBuffer(0, this.instances);
		pass.draw(4, this.store.count);
	}
}
