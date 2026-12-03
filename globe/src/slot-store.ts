// Fixed-stride instance records keyed by feature id, packed without holes: an update rewrites its record in place, a removal
// moves the last record into the hole, and the capacity doubles when full. The CPU copy is the source of truth; `flush`
// hands over what changed since the last flush (everything after a growth) for upload.
export class SlotStore {
	readonly stride: number;
	data: Float32Array;
	private readonly slots = new Map<string, number>();
	private readonly ids: string[] = [];
	private from = Infinity;
	private to = -1;
	private grown = true;
	count = 0;

	constructor(stride: number, capacity: number) {
		this.stride = stride;
		this.data = new Float32Array(stride * capacity);
	}

	set(id: string, record: number[]) {
		let slot = this.slots.get(id);
		if (slot === undefined) {
			slot = this.ids.length;
			if ((slot + 1) * this.stride > this.data.length) {
				const doubled = new Float32Array(this.data.length * 2);
				doubled.set(this.data);
				this.data = doubled;
				this.grown = true;
			}
			this.slots.set(id, slot);
			this.count = this.ids.push(id);
		}
		this.data.set(record, slot * this.stride);
		this.mark(slot);
	}

	delete(id: string) {
		const slot = this.slots.get(id);
		if (slot === undefined) return;
		const last = this.ids.pop()!;
		this.count = this.ids.length;
		this.slots.delete(id);
		if (slot === this.ids.length) return;
		this.data.copyWithin(slot * this.stride, this.ids.length * this.stride, (this.ids.length + 1) * this.stride);
		this.ids[slot] = last;
		this.slots.set(last, slot);
		this.mark(slot);
	}

	// The changed records as a float offset and values, or undefined when nothing changed. `grown`: the store outgrew the
	// last upload, so the GPU buffer must be replaced with one of `data.length` floats.
	flush(): { grown: boolean; offset: number; values: Float32Array } | undefined {
		const [from, to] = this.grown ? [0, this.ids.length - 1] : [this.from, Math.min(this.to, this.ids.length - 1)];
		const grown = this.grown;
		[this.from, this.to, this.grown] = [Infinity, -1, false];
		if (!grown && from > to) return undefined;
		return { grown, offset: from * this.stride, values: this.data.subarray(from * this.stride, (to + 1) * this.stride) };
	}

	private mark(slot: number) {
		this.from = Math.min(this.from, slot);
		this.to = Math.max(this.to, slot);
	}
}
