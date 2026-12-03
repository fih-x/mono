import { placesOf } from '../globe-data.ts';
import { Reply } from './Reply.tsx';

interface ReplyObject {
	type?: unknown;
	msg?: unknown;
	schema?: unknown;
	list?: unknown;
}

// api streams a reply as one JSON array, a whole object per piece ("[{…}", ",{…}", …, "]"), and stores it the same way, so a
// reply in that shape parses at every point of the stream once the closing bracket is supplied.
const REPLY_ARRAY = /^\[(\{[\s\S]*\})?\]?$/;

// The reply's objects, or undefined for text in another shape (such as replies stored before the JSON format).
export function replyObjects(text: string): ReplyObject[] | undefined {
	return REPLY_ARRAY.test(text) ? JSON.parse(text.endsWith(']') ? text : `${text}]`) : undefined;
}

// A Source cell links only to an https URL; anything else stays text.
function cell(column: string, value: unknown) {
	const text = typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '');
	return column === 'Source' && URL.canParse(text) && new URL(text).protocol === 'https:' ? <a href={text} target="_blank" rel="noreferrer">{text}</a> : text;
}

function ReplyPart({ object }: { object: ReplyObject }) {
	if (object.type === 'info' && typeof object.msg === 'string') return <p>{object.msg}</p>;
	// The globe beside the chat shows these (region.tsx); the thread only notes it.
	if (object.type === 'fly_to' || object.type === 'heatmap') return <p className="small muted">Shown on the globe.</p>;
	if (object.type === 'map_pins') {
		const count = placesOf([object as Record<string, unknown>]).length;
		return <p className="small muted">{count} {count === 1 ? 'place' : 'places'} shown on the globe.</p>;
	}
	if (object.type === 'question' && typeof object.msg === 'string') return <p className="question"><strong>Question:</strong> {object.msg}</p>;
	if (object.type === 'candidates_list' && Array.isArray(object.schema) && Array.isArray(object.list)) {
		const columns = object.schema.map(String);
		return (
			<div className="table">
				<table>
					<thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
					<tbody>{object.list.map((row: Record<string, unknown>, index) => <tr key={index}>{columns.map((column) => <td key={column}>{cell(column, row?.[column])}</td>)}</tr>)}</tbody>
				</table>
			</div>
		);
	}
	return <p className="mono">{JSON.stringify(object)}</p>;
}

// An assistant turn: the typed objects of a JSON reply, or Markdown for any other text.
export function Answer({ text }: { text: string }) {
	const objects = replyObjects(text);
	return objects === undefined ? <Reply text={text} /> : <>{objects.map((object, index) => <ReplyPart key={index} object={object} />)}</>;
}
