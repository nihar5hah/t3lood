// Writes a made-up cleanup tagger into a folder: a real, tiny ONNX model whose scores are looked up per token, with a tokenizer and settings to match.
import { mkdirSync, writeFileSync } from "node:fs";
export const classes = {
  number: "one two three four five six seven eight nine ten eleven twelve twenty thirty forty fifty ninety hundred thousand million billion point zero oh and first second third twentieth dollars euros percent cents 10 5 2.30 1,000 99.5 half quarter nineteen o'clock pm am January june",
  email: "john smith at dot com gmail example.com underscore plus me@x.io net",
  url: "https www dot slash example com colon dev io github index html localhost 8080 http://a.b/c",
  code: "underscore dash foo bar use state camel case git status slash src main dot rs effect get item snake equals hash on click --flag fooBar",
  unit: "five ten 3 2.5 kilometers hours gigs pounds megabytes minutes feet degrees per mph hertz kilo inches milliseconds",
};
export const plain = "I we you it is was the a an that this meet meeting at from to until through between 1830 1930 UTC 2.30 3.45 20, 30 18 and or so um uh, Um like mean actually no wait sorry not never don't what why when Claude T3 iOS API npm install cargo yes. Yes. really? well, okay ok. la la, uh-huh drop works super flaky said went release version price costs trading today tomorrow, tomorrow. (maybe) \"quoted\" end: note; — – -- 你好。 你 好！ Straße éclair e\u0301clair ΑΣ ﬁn x_y a@b.c http://t.co/x C# 👍 1/2 ½ our time your my".split(" ");
const words = [...new Set([...plain, ...Object.values(classes).flatMap((s) => s.split(" "))])];
const bytes = (() => { const out = []; let next = 256; for (let b = 0; b < 256; b++) out.push(String.fromCodePoint((b >= 0x21 && b <= 0x7e) || (b >= 0xa1 && b <= 0xac) || b >= 0xae ? b : next++)); return out; })();
const varint = (n) => { const o = []; for (let v = BigInt(n); ; v >>= 7n) { if (v < 128n) { o.push(Number(v)); break; } o.push(Number(v & 127n) | 128); } return Buffer.from(o); };
const num = (f, n) => Buffer.concat([varint(f << 3), varint(n)]), sub = (f, b) => { b = Buffer.isBuffer(b) ? b : Buffer.from(b); return Buffer.concat([varint((f << 3) | 2), varint(b.length), b]); };
export const HEADS = [["action_logits", 15], ["left_punct_proj", 64], ["right_punct_proj", 64], ["case_logits", 4], ["span_logits", 11]];
const io = (name, type, dims) => Buffer.concat([sub(1, name), sub(2, sub(1, Buffer.concat([num(1, type), sub(2, Buffer.concat(dims.map((d) => sub(1, typeof d === "number" ? num(1, d) : sub(2, d)))))])))]);
/** odd: "names" leaves an output out, "width" gives one a wrong size, "nan" scores nothing, "broken" is no model; "prefix" wants prefix tokens. */
export function write(folder, seed, { odd = "", prefix = true, scale = 1, max = 256, decode } = {}) {
  let s = seed >>> 0; const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, spread = (k) => (rnd() * 2 - 1) * k;
  const vocab = Object.fromEntries(bytes.map((b, i) => [b, i])), merges = [], add = (t) => (vocab[t] ??= Object.keys(vocab).length);
  for (const w of words) { const c = [...Buffer.from(w.normalize("NFC"), "utf8")].map((b) => bytes[b]); for (let i = 1; i < c.length; i++) { const l = c.slice(0, i).join(""); if (vocab[l + c[i]] === undefined) { merges.push([l, c[i]]); add(l + c[i]); } } }
  const first = Object.keys(vocab).length, added = ["[CLS]", "[SEP]", "<asr:qwen3>", "<asr:parakeet>", "<asr:apple>", "<style:prose>", "<style:casual>"].map((content, i) => ({ id: first + i, content })), size = first + added.length;
  mkdirSync(folder, { recursive: true });
  writeFileSync(folder + "/tokenizer.json", JSON.stringify({ normalizer: { type: "NFC" }, pre_tokenizer: { type: "ByteLevel", add_prefix_space: false, use_regex: true }, added_tokens: added, model: { type: "BPE", vocab, merges: seed % 2 ? merges : merges.map((m) => m.join(" ")) } }));
  const names = "KEEP B_OPENER I_OPENER S_FILLER B_FILLER I_FILLER E_FILLER S_RESTART B_RESTART I_RESTART E_RESTART B_REPARANDUM I_REPARANDUM B_CUE I_CUE", list = (n, k) => Array.from({ length: n }, () => spread(k));
  writeFileSync(folder + "/runtime.json", JSON.stringify({ schema_version: 3, max_seq_len: max, expected_folded_matmuls: 0, action_crf: { start: list(15, 0.5), end: list(15, 0.5), trans: Array.from({ length: 15 }, () => list(15, 0.5)) }, punct_pair: { weight: Array.from({ length: 9 }, () => list(131, 0.5)), bias: list(9, 1) }, ...(decode ? { decode } : {}), decode_by_asr: { parakeet: { min_span_prob: 0.4, min_punct_edit_prob: 0.5, min_case_edit_prob: 0.5, delete_openers: true } }, schema: { heads: { action: names.split(" "), punct_edit: "KEEP_RAW STRIP_PUNCT SET_COMMA SET_PERIOD SET_QUESTION SET_EXCLAMATION SET_COLON SET_NEWLINE SET_BULLET".split(" "), case_edit: "KEEP_RAW CAP_FIRST LOWER_FIRST ALL_CAPS".split(" "), span: "O B_NUMBER I_NUMBER B_EMAIL I_EMAIL B_URL I_URL B_CODE I_CODE B_UNIT I_UNIT".split(" ") } }, prefix_tokens: prefix }));
  if (odd === "broken") return void writeFileSync(folder + "/cleanup_tagger_v3.int8.onnx", "no model");
  // The kind of span a word belongs to: some words have several, and each model picks one.
  const kinds = new Map(); for (const [k, v] of Object.entries(classes)) for (const w of v.split(" ")) kinds.set(w, [...(kinds.get(w) ?? []), Object.keys(classes).indexOf(k)]);
  const spoken = (id) => (id < first ? Object.keys(vocab)[id] : ""), silly = new Set(["um", "uh,", "Um", "like"]);
  const fill = (h, id, k) => {
    const w = spoken(id);
    if (odd === "nan") return NaN;
    if (h === 0) return k === 0 ? 2.5 * scale + spread(1) : (k === 3 && silly.has(w) ? 6 : 0) + spread(2.2 * scale);
    if (h === 4) { const own = kinds.get(w), at = own?.[seed % own.length]; return k === 0 ? 1 + spread(1) : at !== undefined && (k === 1 + 2 * at || k === 2 + 2 * at) ? 6 + (k % 2 ? 0 : 1) + spread(1) : spread(0.5); }
    return spread(h === 3 ? 6 : 1.5);
  };
  const nodes = [], tables = [], outs = [];
  HEADS.forEach(([name, width], h) => {
    if (odd === "names" && h === 3) return;
    const wide = odd === "width" && h === 3 ? width + 1 : width, data = new Float32Array(size * wide); for (let id = 0; id < size; id++) for (let k = 0; k < wide; k++) data[id * wide + k] = fill(h, id, k);
    nodes.push(sub(1, Buffer.concat([sub(1, "t" + h), sub(1, "input_ids"), sub(2, name), sub(4, "Gather")])));
    tables.push(sub(5, Buffer.concat([num(1, size), num(1, wide), num(2, 1), sub(8, "t" + h), sub(9, Buffer.from(data.buffer))])));
    outs.push(sub(12, io(name, 1, [1, "n", wide])));
  });
  writeFileSync(folder + "/cleanup_tagger_v3.int8.onnx", Buffer.concat([num(1, 8), sub(7, Buffer.concat([...nodes, sub(2, "tagger"), ...tables, sub(11, io("input_ids", 7, [1, "n"])), sub(11, io("attention_mask", 7, [1, "n"])), ...outs])), sub(8, num(2, 13))]));
}
