import { DEMO_END, DEMO_REPLIES } from './demo-replies.ts';

const REPLY_DELAY_MS = 300;
// Module state, so a reload restarts the demo. on: sendChat streams the canned replies instead of calling api.
export const DEMO = { on: true, next: 0 };

// Streams the next canned reply the way api streams one: '[' + first object, ',' + each next object, then ']', one piece each.
export async function demoChat(_message: string, onText: (text: string) => void): Promise<{ accepted: boolean; stop: string }> {
	const reply = DEMO_REPLIES[DEMO.next] ?? [DEMO_END];
	DEMO.next += 1;
	const pieces = [...reply.map((object, index) => `${index === 0 ? '[' : ','}${JSON.stringify(object)}`), ']'];
	for (const [index, piece] of pieces.entries()) {
		if (index > 0) await new Promise((resolve) => setTimeout(resolve, REPLY_DELAY_MS));
		onText(piece);
	}
	return { accepted: true, stop: 'end_turn' };
}
