import { Component, type ReactNode } from 'react';
import { api, getJson } from './api.ts';

interface Product {
	product_id: string;
	credits: number;
}

export interface CreditsData {
	balance: string;
	products: Product[];
}

// The balance stays the decimal string the API sends: BIGINT may exceed Number precision.
export async function loadCredits(): Promise<CreditsData> {
	const { balance } = await getJson<{ balance: string }>('/api/credits/balance');
	const products = await getJson<Product[]>('/api/credits/products');
	return { balance, products };
}

// A section whose data fails to load renders nothing; the rest of the account page keeps working.
export class SectionBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
	override state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	override render() {
		return this.state.failed ? null : this.props.children;
	}
}

// Back from Creem's checkout (#credits?paid) the webhook may not have credited the account yet: the balance is re-read
// every `pause` ms, `times` times, outside React, and the account page shows the latest one.
export const PAID = { balance: undefined as string | undefined, listeners: new Set<() => void>() };
export async function followPayment(times: number, pause: number): Promise<void> {
	for (let read = 0; read < times; read++) {
		await new Promise((done) => setTimeout(done, pause));
		PAID.balance = (await getJson<{ balance: string }>('/api/credits/balance')).balance;
		PAID.listeners.forEach((listener) => listener());
	}
}

// True when the browser is on its way to Creem's checkout; false when api refused, so the page can say so.
export async function checkout(productId: string): Promise<boolean> {
	const res = await api('POST', '/api/credits/checkout', { product_id: productId });
	if (!res.ok) return false;
	location.assign(((await res.json()) as { checkout_url: string }).checkout_url);
	return true;
}
