// Trabaja aparte para que la pantalla no se trabe mientras lee.
import {readImage, readRows} from './ojo.mjs';
importScripts('ort.wasm.min.js');
const ort = self.ort; ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = new URL('./', self.location.href).href; ort.env.logLevel = 'error';
let kit = null;
const get = async (f, tick) => { const r = await fetch(f); if (!r.ok) throw new Error('red'); const all = +r.headers.get('content-length') || 0; if (!r.body || !all) return new Uint8Array(await r.arrayBuffer()); const out = [], rd = r.body.getReader(); let n = 0; for (;;) { const {done, value} = await rd.read(); if (done) break; out.push(value); n += value.length; tick(Math.min(1, n / all)); } const u = new Uint8Array(n); let i = 0; for (const x of out) { u.set(x, i); i += x.length; } return u; };
const load = () => kit ||= (async () => {
  const at = [0, 0], tick = i => v => { at[i] = v; postMessage({step: Math.round((at[0] + at[1]) * 30)}); }, [d, r, l] = await Promise.all([get('buscar.onnx', tick(0)), get('leer.onnx', tick(1)), fetch('letras.txt').then(x => x.text())]);
  const o = {executionProviders: ['wasm'], enableCpuMemArena: false, enableMemPattern: false}, det = await ort.InferenceSession.create(d, o); postMessage({step: 75}); const rec = await ort.InferenceSession.create(r, o); postMessage({step: 85}); return {ort, det, rec, letters: l.split('\n')};
})().catch(e => { kit = null; throw e; });
let line = Promise.resolve();
onmessage = ({data: m}) => { line = line.then(async () => { try { const k = await load(); postMessage({id: m.id, lines: m.rows ? await readRows(k, m.rows) : m.img ? await readImage(k, m.img, m.side) : []}); } catch (e) { postMessage({id: m.id, bad: String(e && e.message || e)}); } }); };
