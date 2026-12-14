#!/usr/bin/env node
// Downloads the privacy guard's name and place detectors into a folder, pinned to one revision
// and checked file by file, so the running app never fetches a model.
//
//   node scripts/privacy-model.mjs [folder]   (default: ./data/privacy-model)
//
// Two BERT models finetuned for names and places, converted to ONNX and quantized to int8:
// cased/ (distilbert-NER, Apache-2.0) reads ordinary text, and uncased/ (bert-base-NER-uncased,
// MIT) reads text typed all in lowercase, where the cased model misses names.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const MODELS = {
  cased: {
    repository: "onnx-community/distilbert-NER-ONNX",
    revision: "3a19fe9404a4469d91aa3d551558a97f68872f67",
    files: {
      "config.json": "f109facddb205dac712adf5877e4315fae62041bc0916fe808d92abdb594d1fe",
      "tokenizer.json": "cb26b43c98e8266ae3e99c2a583cf8315d73b33a17e6b20b4df7ff1f22392d34",
      "tokenizer_config.json": "3c02f7e3bd40e2aca0235ca42256609fd0cd7d883226e17ddea667f1b1314665",
      "onnx/model_quantized.onnx":
        "9419a876387ff2bbe5f21ab7429c7bef93eac86c50353390d4d8fca6e4a210d8",
    },
  },
  uncased: {
    repository: "onnx-community/bert-base-NER-uncased-ONNX",
    revision: "2a2d6873323e0498a3dfe4f9745759748c057b3d",
    files: {
      "config.json": "4f307e45513e88357bacb2ded56db364e3b01716f0fb8d41284c0a7363dba5a7",
      "tokenizer.json": "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66",
      "tokenizer_config.json": "24a46d9c4e1e832375886444c439a50658268ae09ebc04a98a7a93672e436af6",
      "onnx/model_quantized.onnx":
        "3036d3d0b80e30b2f99f4ca2bb34d93d3715430ad8b20d7b157146e388691bce",
    },
  },
};

const folder = resolve(process.argv[2] ?? "data/privacy-model");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

for (const [name, { repository, revision, files }] of Object.entries(MODELS)) {
  for (const [file, expected] of Object.entries(files)) {
    const target = join(folder, name, file);
    try {
      if (sha256(await readFile(target)) === expected) continue;
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    const url = `https://huggingface.co/${repository}/resolve/${revision}/${file}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(300_000) });
    if (!response.ok) throw new Error(`${name}/${file}: download failed (${response.status})`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const actual = sha256(bytes);
    if (actual !== expected)
      throw new Error(`${name}/${file}: sha256 ${actual}, expected ${expected}`);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(`${target}.tmp`, bytes);
    await rename(`${target}.tmp`, target);
  }
}
process.stdout.write(`privacy models ready in ${folder}\n`);
