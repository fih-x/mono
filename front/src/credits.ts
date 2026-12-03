import { api } from './api.ts';

interface Product {
	product_id: string;
	credits: number;
}

// The balance stays the decimal string the API sends: BIGINT may exceed Number precision.
export async function renderCredits(): Promise<void> {
	const { balance } = (await (await api('GET', '/api/credits/balance')).json()) as { balance: string };
	document.querySelector('#balance')!.textContent = balance;
	const products = (await (await api('GET', '/api/credits/products')).json()) as Product[];
	for (const product of products) {
		const button = document.createElement('button');
		button.type = 'button';
		button.textContent = `Buy ${product.credits} credits`;
		button.addEventListener('click', () => checkout(product.product_id));
		const item = document.createElement('li');
		item.append(button);
		document.querySelector('#packs')!.append(item);
	}
}

async function checkout(productId: string): Promise<void> {
	const res = await api('POST', '/api/credits/checkout', { product_id: productId });
	if (!res.ok) throw new Error(`Checkout failed: ${res.status}`);
	location.assign(((await res.json()) as { checkout_url: string }).checkout_url);
}
