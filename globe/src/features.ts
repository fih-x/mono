import { toSphere } from './geometry.ts';
import { COPY_DST, VERTEX, type Frame, type Gpu, type Layer } from './renderer.ts';
import { SlotStore } from './slot-store.ts';

// A located thing with custom attributes. Points only for now; lines and polygons join this geometry later, and a
// LiveSource (an SSE stream calling upsert and remove) will feed layers from the agent.
export type Feature<A> = { id: string; geometry: { type: 'point'; lon: number; lat: number }; attributes: A };

// A point on the unit sphere as float32 hi/lo pairs: shaders subtract the eye's pairs first, keeping metre precision far
// from the origin, where a single float32 is only good to about half a metre.
export function pointRecord(lon: number, lat: number): number[] {
	const position = toSphere(lon, lat);
	const high = position.map(Math.fround);
	return [...high, ...position.map((value, k) => value - high[k]!)];
}

// The base of every feature layer: features are upserted and removed live and kept as one instance record each, packed
// in a GPU vertex buffer. A subclass turns a feature into its record (`record`, usually pointRecord plus what its style
// makes of the attributes), builds its pipelines in `create`, and draws `store.count` instances.
export abstract class FeatureLayer<A> implements Layer {
	protected readonly store: SlotStore;
	protected gpu!: Gpu;
	protected instances!: GPUBuffer;

	constructor(stride: number) {
		this.store = new SlotStore(stride, 64);
	}

	protected abstract record(feature: Feature<A>): number[];
	protected abstract create(gpu: Gpu): void;
	abstract draw(pass: GPURenderPassEncoder, frame: Frame): void;

	attach(gpu: Gpu) {
		this.gpu = gpu;
		this.instances = gpu.device.createBuffer({ size: this.store.data.byteLength, usage: VERTEX | COPY_DST });
		this.create(gpu);
	}

	upsert(features: Feature<A>[]) {
		for (const feature of features) this.store.set(feature.id, this.record(feature));
	}

	remove(ids: string[]) {
		for (const id of ids) this.store.delete(id);
	}

	// Uploads what changed since the last frame; a grown store gets a new, larger buffer.
	protected upload() {
		const change = this.store.flush();
		if (change === undefined) return;
		if (change.grown) {
			this.instances.destroy();
			this.instances = this.gpu.device.createBuffer({ size: this.store.data.byteLength, usage: VERTEX | COPY_DST });
		}
		this.gpu.device.queue.writeBuffer(this.instances, change.offset * 4, change.values);
	}

	detach() {
		this.instances.destroy();
	}
}
