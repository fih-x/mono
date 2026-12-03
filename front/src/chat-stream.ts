// Reads api's chat stream: each `data:` event is a piece of reply text, the closing `done` event carries the stop reason.
export async function readChat(body: ReadableStream<BufferSource>, onText: (text: string) => void): Promise<string> {
	const reader = body.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = '';
	let stop = 'error';
	for (let read = await reader.read(); !read.done; read = await reader.read()) {
		const events = (buffer + read.value).split('\n\n');
		buffer = events.pop()!;
		for (const event of events) {
			const data: string = JSON.parse(event.slice(event.indexOf('data: ') + 'data: '.length));
			if (event.startsWith('event: done')) stop = data;
			else onText(data);
		}
	}
	return stop;
}
