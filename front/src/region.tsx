import { useState } from 'react';
import { createRoot } from 'react-dom/client';

// The first step: where to look and what the site needs. #map, left of the panel, is left empty for the map view.
function RegionPage() {
	const [files, setFiles] = useState<File[]>([]);
	return (
		<form>
			<h2>region</h2>
			<label htmlFor="region" className="hint">what region</label>
			<div className="frame"><input id="region" name="region" /></div>
			<h2>requirements / input</h2>
			<label htmlFor="requirements" className="hint">describe everything the location must meet, and add documents such as PDFs</label>
			<textarea id="requirements" name="requirements" placeholder="text, or files" />
			<ul>{files.map((file, index) => <li key={index}>{file.name}</li>)}</ul>
			<label className="add">
				<span aria-hidden="true">+</span> add
				<input type="file" multiple onChange={(event) => setFiles([...files, ...event.target.files!])} />
			</label>
			<button type="button" className="next" disabled>next step (fuzzy search)</button>
		</form>
	);
}

createRoot(document.querySelector('#root')!).render(<RegionPage />);
