import { Component, type ReactNode } from 'react';
import { api } from './api.ts';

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
	const { balance } = (await (await api('GET', '/api/credits/balance')).json()) as { balance: string };
	const products = (await (await api('GET', '/api/credits/products')).json()) as Product[];
	return { balance, products };
}

// A failed credits load hides only the credits section; the rest of the account page keeps working.
export class CreditsBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
	override state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	override render() {
		return this.state.failed ? null : this.props.children;
	}
}

export async function checkout(productId: string): Promise<void> {
	const res = await api('POST', '/api/credits/checkout', { product_id: productId });
	if (!res.ok) throw new Error(`Checkout failed: ${res.status}`);
	location.assign(((await res.json()) as { checkout_url: string }).checkout_url);
}
