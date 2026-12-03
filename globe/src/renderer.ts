import { cameraFrame, frameUniforms, type Camera, type Vec3 } from './geometry.ts';
import { zoomFor } from './tiles.ts';

// The frame uniforms every layer's shader can bind at group 0, binding 0. Positions are camera-relative (camera at the
// origin); eyeHigh + eyeLow is the camera position split into two float32s for layers that store absolute positions.
export const FRAME_WGSL = /* wgsl */ `
struct Frame { viewProj: mat4x4f, eye: vec4f, right: vec4f, up: vec4f, forward: vec4f, viewport: vec4f, eyeHigh: vec4f, eyeLow: vec4f }
@group(0) @binding(0) var<uniform> frame: Frame;`;

const GLOBE_WGSL = /* wgsl */ `${FRAME_WGSL}
@group(0) @binding(1) var<uniform> globe: vec4f;
struct Sky { @builtin(position) position: vec4f, @location(0) ndc: vec2f }
@vertex fn sphereVertex(@builtin(vertex_index) i: u32) -> Sky {
	let corner = vec2f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0);
	return Sky(vec4f(corner, 0.0, 1.0), corner);
}
struct Ground { @location(0) color: vec4f, @builtin(frag_depth) depth: f32 }
@fragment fn sphereFragment(in: Sky) -> Ground {
	let ray = normalize(frame.forward.xyz + frame.right.xyz * in.ndc.x + frame.up.xyz * in.ndc.y);
	let b = dot(frame.eye.xyz, ray);
	let d = b * b - dot(frame.eye.xyz, frame.eye.xyz) + frame.eye.w * frame.eye.w;
	if (d < 0.0) { discard; }
	let clip = frame.viewProj * vec4f(ray * (-b - sqrt(d)), 1.0);
	return Ground(globe, clip.z / clip.w);
}`;

export const [VERTEX, UNIFORM, COPY_DST, RENDER_ATTACHMENT] = [0x20, 0x40, 0x08, 0x10];
export const DEPTH_FORMAT = 'depth32float';
export type Gpu = { device: GPUDevice; format: GPUTextureFormat; frame: GPUBuffer };
export type Frame = { camera: Camera; zoom: number; eye: Vec3; width: number; height: number };

// Anything drawn on the globe: the base map, pins, heatmaps, later more. `prepare` may encode the layer's own offscreen
// passes; `draw` runs inside the shared pass, after the globe has written its depth, so the far side stays hidden.
export interface Layer {
	attach(gpu: Gpu): void;
	prepare?(encoder: GPUCommandEncoder, frame: Frame): void;
	draw(pass: GPURenderPassEncoder, frame: Frame): void;
	detach(): void;
}

// The renderer, or undefined without WebGPU. Colours are linear RGBA; layers draw in the order they were added.
export async function createRenderer(canvas: HTMLCanvasElement, globe: number[], background: number[]) {
	const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
	if (!adapter) return undefined;
	const device = await adapter.requestDevice();
	const context = canvas.getContext('webgpu') as GPUCanvasContext;
	const format = navigator.gpu.getPreferredCanvasFormat();
	context.configure({ device, format });
	const gpu: Gpu = { device, format, frame: device.createBuffer({ size: 176, usage: UNIFORM | COPY_DST }) };
	const module = device.createShaderModule({ code: GLOBE_WGSL });
	const sphere = device.createRenderPipeline({
		layout: 'auto',
		vertex: { module },
		fragment: { module, targets: [{ format }] },
		depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'less' },
	});
	const color = device.createBuffer({ size: 16, usage: UNIFORM | COPY_DST });
	device.queue.writeBuffer(color, 0, new Float32Array(globe));
	const group = device.createBindGroup({ layout: sphere.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: gpu.frame } }, { binding: 1, resource: { buffer: color } }] });
	let depth = device.createTexture({ size: [1, 1], format: DEPTH_FORMAT, usage: RENDER_ATTACHMENT });
	const layers: Layer[] = [];
	return {
		gpu,
		add(layer: Layer) {
			layer.attach(gpu);
			layers.push(layer);
		},
		remove(layer: Layer) {
			layers.splice(layers.indexOf(layer), 1);
			layer.detach();
		},
		draw(camera: Camera) {
			const [width, height] = [canvas.width, canvas.height];
			if (depth.width !== width || depth.height !== height) {
				depth.destroy();
				depth = device.createTexture({ size: [width, height], format: DEPTH_FORMAT, usage: RENDER_ATTACHMENT });
			}
			const frame: Frame = { camera, zoom: zoomFor(camera.altitude), eye: cameraFrame(camera)[0], width, height };
			const high = frame.eye.map(Math.fround);
			const low = frame.eye.map((value, k) => value - high[k]!);
			device.queue.writeBuffer(gpu.frame, 0, new Float32Array([...frameUniforms(camera), width, height, frame.zoom, 0, ...high, 0, ...low, 0]));
			const encoder = device.createCommandEncoder();
			for (const layer of layers) layer.prepare?.(encoder, frame);
			const pass = encoder.beginRenderPass({
				colorAttachments: [{ view: context.getCurrentTexture().createView(), clearValue: { r: background[0]!, g: background[1]!, b: background[2]!, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
				depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
			});
			pass.setPipeline(sphere);
			pass.setBindGroup(0, group);
			pass.draw(3);
			for (const layer of layers) layer.draw(pass, frame);
			pass.end();
			device.queue.submit([encoder.finish()]);
		},
	};
}
