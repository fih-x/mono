// Least recently used first; entries are evicted until their bytes fit the budget.
export class ByteCache<T extends { body: Uint8Array }> {
	readonly entries = new Map<string, T>();
	readonly budget: number;
	bytes = 0;
	constructor(budget: number) {
		this.budget = budget;
	}
	get(key: string) {
		const entry = this.entries.get(key);
		if (entry !== undefined) this.entries.delete(key) && this.entries.set(key, entry);
		return entry;
	}
	set(key: string, entry: T) {
		this.bytes += entry.body.length - (this.entries.get(key)?.body.length ?? 0);
		this.entries.delete(key);
		this.entries.set(key, entry);
		for (const [oldest, evicted] of this.entries) {
			if (this.bytes <= this.budget) break;
			this.entries.delete(oldest);
			this.bytes -= evicted.body.length;
		}
	}
}
