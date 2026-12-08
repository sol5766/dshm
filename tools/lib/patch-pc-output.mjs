// Patch the staged upstream collector while retaining its private spill lifecycle.
export function patchPcOutput(source) {
  if (source.includes('DSHM_PC_OUTPUT_LINES')) return source;
  function replace(anchor, value) {
    if (!source.includes(anchor)) throw new Error(`PC output collector anchor missing: ${anchor}`);
    source = source.replace(anchor, value);
  }
  replace('total = 0;', `total = 0;
	// DSHM_PC_OUTPUT_LINES: absolute offsets after the last 201 LF bytes.
	lineEnds = [];`);
  replace('this.total += chunk.length;', `if (!chunk.length) return;
		const start = this.total;
		this.total += chunk.length;
		const ends = [];
		if (this.spill) {
			for (let i = chunk.length - 1; i >= 0 && ends.length < 201; i--) {
				if (chunk[i] === 10) ends.push(start + i + 1);
			}
			this.lineEnds = this.lineEnds.concat(ends.reverse()).slice(-201);
		}
		const trailingLF = chunk[chunk.length - 1] === 10;
		const lineStart = this.lineEnds.at(trailingLF ? -201 : -200) ?? 0;
		const keepBytes = Math.min(this.maxBytes, this.total - lineStart);`);
  replace('chunk.length > this.maxBytes;', 'chunk.length > keepBytes;');
  replace('while (this.bytes > this.maxBytes)', 'while (this.bytes > keepBytes)');
  replace('this.bytes - this.maxBytes;', 'this.bytes - keepBytes;');
  replace('this.dropped = true;\n\t\t}', `this.dropped = true;
		}
		while (this.dropped && this.chunks.length) {
			const first = this.chunks[0];
			let skip = 0;
			while (skip < first.length && (first[skip] & 0xc0) === 0x80) skip++;
			if (!skip) break;
			this.bytes -= skip;
			if (skip < first.length) this.chunks[0] = first.subarray(skip);
			else this.chunks.shift();
		}`);
  return source;
}
