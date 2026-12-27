'use strict';
// O codificador do Whisper soma sempre 1500 posições (30 s), mesmo que a frase tenha 3 s. Aqui passa a somar só as que o som tiver:
// posições[0 : comprimento]. Com 30 s o resultado é exatamente o mesmo, por isso o ficheiro continua a servir a versões antigas da app.
const fs = require('node:fs');
const dec = new TextDecoder();
function varint(n) { const o = []; n = BigInt.asUintN(64, BigInt(n)); do { let b = Number(n & 127n); n >>= 7n; if (n) b |= 128; o.push(b); } while (n); return Buffer.from(o); }
const field = (no, body) => Buffer.concat([varint(no * 8 + 2), varint(body.length), body]);
const text = (no, s) => field(no, Buffer.from(s));
const number = (no, v) => Buffer.concat([varint(no * 8), varint(v)]);

// Campos de uma mensagem protobuf, sem copiar.
function* fields(buf, at = 0, end = buf.length) {
  const read = () => { let r = 0, k = 1; for (;;) { const b = buf[at++]; r += (b & 127) * k; if (b < 128) return r; k *= 128; } };
  while (at < end) {
    const start = at, tag = read(), type = tag & 7;
    let from = at, to;
    if (type === 2) { const n = read(); from = at; to = at + n; } else if (type === 0) { read(); to = at; } else if (type === 1) to = at + 8; else if (type === 5) to = at + 4; else throw new Error('onnx');
    at = to;
    yield { no: tag >>> 3, start, from, to };
  }
}
const str = (buf, f) => dec.decode(buf.subarray(f.from, f.to));
const node = (op, inputs, output, attrs = []) => Buffer.concat([...inputs.map((i) => text(1, i)), text(2, output), text(3, `sky_${output}`), text(4, op), ...attrs]);
const list = (name, values) => Buffer.concat([number(1, values.length), number(2, 7), text(8, name), field(9, Buffer.from(BigInt64Array.from(values.map(BigInt)).buffer))]); // int64

// Devolve o modelo mudado, ou null se não for como se espera.
function shorten(model) {
  const graph = [...fields(model)].find((f) => f.no === 7);
  if (!graph) return null;
  const parts = [...fields(model, graph.from, graph.to)];
  const positions = parts.filter((f) => f.no === 5).map((f) => {
    const inner = [...fields(model, f.from, f.to)];
    const name = inner.find((x) => x.no === 8), dims = inner.filter((x) => x.no === 1);
    return name && { name: str(model, name), first: dims[0] };
  }).find((x) => x && /embed_positions/.test(x.name));
  if (!positions) return null;
  const add = parts.find((f) => f.no === 1 && [...fields(model, f.from, f.to)].some((x) => x.no === 1 && str(model, x) === positions.name));
  if (!add) return null;
  const inside = [...fields(model, add.from, add.to)], inputs = inside.filter((x) => x.no === 1).map((x) => str(model, x));
  if (str(model, inside.find((x) => x.no === 4)) !== 'Add' || inputs.length !== 2) return null;
  const sound = inputs.find((n) => n !== positions.name);
  const changed = Buffer.concat(inside.map((x) => (x.no === 1 && str(model, x) === positions.name ? text(1, 'sky_pos') : model.subarray(x.start, x.to))));
  const extra = [
    node('Shape', [sound], 'sky_shape'), // [lote, comprimento, tamanho]
    node('Slice', ['sky_shape', 'sky_one', 'sky_two'], 'sky_len'),
    node('Slice', [positions.name, 'sky_zero', 'sky_len', 'sky_zero'], 'sky_pos'),
  ].map((n) => field(1, n));
  const body = Buffer.concat([model.subarray(graph.from, add.start), ...extra, field(1, changed), model.subarray(add.to, graph.to), field(5, list('sky_zero', [0])), field(5, list('sky_one', [1])), field(5, list('sky_two', [2]))]);
  return Buffer.concat([model.subarray(0, graph.start), field(7, body), model.subarray(graph.to)]);
}
// O que se juntou fica no fim do ficheiro: basta ler essa parte para saber se já está.
function isShort(file) {
  const fd = fs.openSync(file, 'r');
  try { const { size } = fs.fstatSync(fd), tail = Buffer.alloc(Math.min(size, 65536)); fs.readSync(fd, tail, 0, tail.length, size - tail.length); return tail.includes('sky_two'); } finally { fs.closeSync(fd); }
}
// true se o ficheiro aceita sons curtos. Se algo falhar, fica o original e tudo funciona como antes, só mais devagar.
function shortenFile(file) {
  try {
    if (isShort(file)) return true;
    const out = shorten(fs.readFileSync(file));
    if (!out) return false;
    fs.writeFileSync(`${file}.tmp`, out);
    fs.renameSync(`${file}.tmp`, file);
    return true;
  } catch { return false; }
}
module.exports = { shorten, shortenFile, isShort, proto: { field, text, number, node, list } };
