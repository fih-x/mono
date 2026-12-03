import { FeatureLayer, pointRecord, type Feature } from './features.ts';
import { DEPTH_FORMAT, FRAME_WGSL, RENDER_ATTACHMENT, type Frame, type Gpu } from './renderer.ts';

export function heatRecord<A>(feature: Feature<A>, weight: (attributes: A) => number): number[] {
	return [...pointRecord(feature.geometry.lon, feature.geometry.lat), weight(feature.attributes)];
}

const [STRIDE, TEXTURE_BINDING] = [7, 0x04]; // a heat record: position hi/lo (6) and weight (1)
const heatWgsl = (radius: number) => /* wgsl */ `${FRAME_WGSL}
struct Splat { @builtin(position) position: vec4f, @location(0) corner: vec2f, @location(1) weight: f32 }
@vertex fn splatVertex(@builtin(vertex_index) i: u32, @location(0) high: vec3f, @location(1) low: vec3f, @location(2) weight: f32) -> Splat {
	let relative = (high - frame.eyeHigh.xyz) + (low - frame.eyeLow.xyz);
	let corner = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0;
	if (dot(high + low, relative) >= 0.0) { return Splat(vec4f(2.0, 2.0, 2.0, 1.0), corner, 0.0); } // no depth: drop far-side points
	let clip = frame.viewProj * vec4f(relative, 1.0);
	return Splat(vec4f(clip.xy + corner * ${radius.toFixed(1)} * 2.0 / frame.viewport.xy * clip.w, 0.0, clip.w), corner, weight);
}
@fragment fn splatFragment(in: Splat) -> @location(0) vec4f { return vec4f(in.weight * exp(-4.0 * dot(in.corner, in.corner)), 0.0, 0.0, 0.0); }
@group(0) @binding(1) var heat: texture_2d<f32>;
@vertex fn screenVertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0); }
@fragment fn colorFragment(@builtin(position) position: vec4f) -> @location(0) vec4f {
	let t = clamp(textureLoad(heat, vec2i(position.xy), 0).r, 0.0, 1.0);
	if (t < 0.01) { discard; }
	let color = mix(mix(vec3f(0.1, 0.2, 1.0), vec3f(1.0, 0.9, 0.1), clamp(t * 2.0, 0.0, 1.0)), vec3f(1.0, 0.1, 0.05), clamp(t * 2.0 - 1.0, 0.0, 1.0));
	return vec4f(color, 0.2 + 0.6 * t);
}`;

// Each feature adds a Gaussian splat of constant pixel radius and attribute weight into an r16float texture; one colour map lays it over the globe.
export class HeatmapLayer<A> extends FeatureLayer<A> {
	private readonly weight: (attributes: A) => number;
	private readonly radius: number;
	private splat!: GPURenderPipeline;
	private color!: GPURenderPipeline;
	private splatGroup!: GPUBindGroup;
	private texture: GPUTexture | undefined;
	private colorGroup!: GPUBindGroup;

	constructor(weight: (attributes: A) => number, radius: number) {
		super(STRIDE);
		this.weight = weight;
		this.radius = radius;
	}

	protected record(feature: Feature<A>) {
		return heatRecord(feature, this.weight);
	}

	protected create(gpu: Gpu) {
		const module = gpu.device.createShaderModule({ code: heatWgsl(this.radius) });
		const attributes: GPUVertexAttribute[] = [['float32x3', 0], ['float32x3', 12], ['float32', 24]].map(([format, offset], location) => ({ format: format as GPUVertexFormat, offset: offset as number, shaderLocation: location }));
		this.splat = gpu.device.createRenderPipeline({
			layout: 'auto',
			vertex: { module, entryPoint: 'splatVertex', buffers: [{ arrayStride: STRIDE * 4, stepMode: 'instance', attributes }] },
			fragment: { module, entryPoint: 'splatFragment', targets: [{ format: 'r16float', blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } } }] },
			primitive: { topology: 'triangle-strip' },
		});
		this.color = gpu.device.createRenderPipeline({
			layout: 'auto',
			vertex: { module, entryPoint: 'screenVertex' },
			fragment: { module, entryPoint: 'colorFragment', targets: [{ format: gpu.format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
			depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'always' },
		});
		this.splatGroup = gpu.device.createBindGroup({ layout: this.splat.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: gpu.frame } }] });
	}

	prepare(encoder: GPUCommandEncoder, frame: Frame) {
		this.upload();
		if (this.texture?.width !== frame.width || this.texture.height !== frame.height) {
			this.texture?.destroy();
			this.texture = this.gpu.device.createTexture({ size: [frame.width, frame.height], format: 'r16float', usage: RENDER_ATTACHMENT | TEXTURE_BINDING });
			this.colorGroup = this.gpu.device.createBindGroup({ layout: this.color.getBindGroupLayout(0), entries: [{ binding: 1, resource: this.texture.createView() }] });
		}
		const pass = encoder.beginRenderPass({ colorAttachments: [{ view: this.texture.createView(), clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' }] });
		pass.setPipeline(this.splat);
		pass.setBindGroup(0, this.splatGroup);
		pass.setVertexBuffer(0, this.instances);
		pass.draw(4, this.store.count);
		pass.end();
	}

	draw(pass: GPURenderPassEncoder) {
		pass.setPipeline(this.color);
		pass.setBindGroup(0, this.colorGroup);
		pass.draw(3);
	}

	override detach() {
		super.detach();
		this.texture?.destroy();
	}
}
