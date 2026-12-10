import { useEffect, useRef, useState } from 'react';
import { zip } from 'fflate';
import { converters } from './converters/index.js';

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

let nextId = 0;

const fileKey = (file) => `${file.name}|${file.size}|${file.lastModified}`;

// Two different songs can share a filename; number them so neither is overwritten in the zip
function uniqueName(name, used) {
  let candidate = name;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) {
    candidate = name.replace(/(\.[^.]+)?$/, ` (${n})$1`);
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

export default function App() {
  const converter = converters[0]; // MP3 → WAV for now
  // Each item: { id, file, status: 'pending'|'converting'|'done'|'error', error, result: { url, name, size } }
  const [items, setItems] = useState([]);
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState('');
  const [zipping, setZipping] = useState(false);
  const inputRef = useRef(null);
  const urlsRef = useRef(new Set());

  // Release all download URLs when the app unmounts
  useEffect(() => () => urlsRef.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const updateItem = (id, patch) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));

  function revoke(item) {
    if (item.result) {
      URL.revokeObjectURL(item.result.url);
      urlsRef.current.delete(item.result.url);
    }
  }

  function addFiles(fileList) {
    // Treat files with the same name, size and modified time as the same file
    const seen = new Set(items.map((it) => fileKey(it.file)));
    const duplicates = [];
    const unique = Array.from(fileList).filter((file) => {
      const key = fileKey(file);
      if (seen.has(key)) {
        duplicates.push(file.name);
        return false;
      }
      seen.add(key);
      return true;
    });
    setNotice(
      duplicates.length
        ? `Skipped ${duplicates.length} duplicate file${duplicates.length === 1 ? '' : 's'}: ${duplicates.join(', ')}`
        : '',
    );

    const added = unique.map((file) => {
      const ok = converter.matches(file);
      return {
        id: nextId++,
        file,
        status: ok ? 'pending' : 'error',
        error: ok ? '' : `Not an ${converter.from.toUpperCase()} file`,
        result: null,
      };
    });
    if (added.length) setItems((prev) => [...prev, ...added]);
  }

  function removeItem(item) {
    revoke(item);
    setItems((prev) => prev.filter((it) => it.id !== item.id));
  }

  function clearAll() {
    items.forEach(revoke);
    setItems([]);
    setNotice('');
  }

  async function convertAll() {
    setRunning(true);
    // Convert one at a time: decoded audio is large, so parallel runs can exhaust memory
    for (const item of items.filter((it) => it.status === 'pending')) {
      updateItem(item.id, { status: 'converting' });
      try {
        const blob = await converter.convert(item.file);
        const url = URL.createObjectURL(blob);
        urlsRef.current.add(url);
        const name = item.file.name.replace(/\.[^.]+$/, '') + '.' + converter.to;
        updateItem(item.id, { status: 'done', result: { url, name, size: blob.size } });
      } catch (e) {
        updateItem(item.id, { status: 'error', error: e.message || 'Conversion failed' });
      }
    }
    setRunning(false);
  }

  async function downloadAll() {
    setZipping(true);
    try {
      const done = items.filter((i) => i.status === 'done');
      const usedNames = new Set();
      const entries = {};
      for (const it of done) {
        const name = uniqueName(it.result.name, usedNames);
        const bytes = new Uint8Array(await fetch(it.result.url).then((r) => r.arrayBuffer()));
        // level 0 = store only: WAV barely compresses, so skipping it keeps zipping fast
        entries[name] = [bytes, { level: 0 }];
      }
      const zipped = await new Promise((resolve, reject) =>
        zip(entries, (err, data) => (err ? reject(err) : resolve(data))),
      );
      const url = URL.createObjectURL(new Blob([zipped], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `converted-${converter.to}-files.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setNotice(`Could not create the zip file: ${e.message || e}`);
    } finally {
      setZipping(false);
    }
  }

  const pendingCount = items.filter((it) => it.status === 'pending').length;
  const doneCount = items.filter((it) => it.status === 'done').length;

  return (
    <main className="app">
      <header>
        <h1>File Converter</h1>
        <p className="subtitle">
          {converter.label} · runs entirely in your browser, nothing is uploaded
        </p>
      </header>

      <div
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept={converter.accept}
          multiple
          hidden
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <strong>Drop MP3 files here</strong>
        <span className="muted">or click to browse · you can select several at once</span>
      </div>

      {notice && <p className="notice">{notice}</p>}

      {items.length > 0 && (
        <>
          <div className="actions">
            <button className="primary" disabled={!pendingCount || running} onClick={convertAll}>
              {running
                ? 'Converting…'
                : pendingCount === 0
                ? 'All converted'
                : `Convert ${pendingCount} file${pendingCount === 1 ? '' : 's'} to ${converter.to.toUpperCase()}`}
            </button>
            {doneCount > 1 && (
              <button className="secondary" disabled={running || zipping} onClick={downloadAll}>
                {zipping ? 'Zipping…' : `Download all as ZIP (${doneCount})`}
              </button>
            )}
            <button className="link" disabled={running} onClick={clearAll}>
              Clear
            </button>
          </div>

          <ul className="file-list">
            {items.map((it) => (
              <li key={it.id} className={`file-item ${it.status}`}>
                <div className="file-row">
                  <div className="file-info">
                    <strong>{it.file.name}</strong>
                    <span className="muted">
                      {formatBytes(it.file.size)}
                      {' · '}
                      {it.status === 'pending' && 'Ready'}
                      {it.status === 'converting' && 'Converting…'}
                      {it.status === 'done' && `Done → ${formatBytes(it.result.size)}`}
                      {it.status === 'error' && <span className="error">{it.error}</span>}
                    </span>
                  </div>
                  {it.status === 'done' && (
                    <a className="download" href={it.result.url} download={it.result.name}>
                      Download
                    </a>
                  )}
                  {it.status !== 'converting' && (
                    <button
                      className="remove"
                      aria-label={`Remove ${it.file.name}`}
                      disabled={running}
                      onClick={() => removeItem(it)}
                    >
                      ×
                    </button>
                  )}
                </div>
                {it.status === 'done' && <audio controls preload="none" src={it.result.url} />}
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
