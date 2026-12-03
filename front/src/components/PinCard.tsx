import { Icon } from './Icon.tsx';

// What the chat said about a pinned place: every field of its object as text (only https URLs become links), next to the
// pin at (x, y) in the globe's pixels. The offset is set through the CSSOM: a style attribute would break the page's CSP.
export function PinCard({ fields, x, y, onClose }: { fields: Record<string, unknown>; x: number; y: number; onClose: () => void }) {
	const text = (value: unknown) => (typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? ''));
	return (
		<div className="card pin-card" role="dialog" aria-label={text(fields.Name ?? 'Place')} ref={(element) => element?.style.setProperty('translate', `${x + 12}px ${y + 12}px`)}>
			<button type="button" className="icon-button ghost" aria-label="close" onClick={onClose}><Icon name="x" /></button>
			<dl>
				{Object.entries(fields).map(([key, value]) => (
					<div key={key}>
						<dt className="label muted">{key}</dt>
						<dd>{typeof value === 'string' && URL.canParse(value) && new URL(value).protocol === 'https:' ? <a href={value} target="_blank" rel="noreferrer">{value}</a> : text(value)}</dd>
					</div>
				))}
			</dl>
		</div>
	);
}
