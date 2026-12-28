// Compares server.getNpmRelease and the three update methods on both servers: node harness/cloud-npm.mjs LAB
// npm is LABDIR/bin/npm, a stand-in that prints LABDIR/npm.out; without it both ask the registry (harness/net/npm.mjs).
import fs from "node:fs";
import { connect, labs } from "./t3.mjs";
const L = `${labs}/${process.argv[2]}`, bin = `${L}/bin/npm`, both = [await connect(process.argv[2], "orig"), await connect(process.argv[2], "blood")];
let same = 0, different = 0, n = Date.now() % 100000;
const ask = async (title, tag, payload) => {
  const [a, b] = (await Promise.all(both.map((s) => Promise.race([s.call(tag, payload), new Promise((r) => setTimeout(r, 20000, "no answer"))])))).map((x) => JSON.stringify(x).replace(/"_tag":"Die","defect":.*/, '"_tag":"Die"'));
  if (a === b) same++; else { different++; console.log(`DIFFERENT ${title}\n   original ${a}\n   blood    ${b}`); }
};
const next = () => `7.0.${n++}`;
const bodies = (v) => ({
  "bare version": JSON.stringify(v), "with a level": { version: v, t3code: { databaseMigration: 12 } }, "level as text": { version: v, t3code: { databaseMigration: "12" } }, "level zero": { version: v, t3code: { databaseMigration: 0 } }, "level below zero": { version: v, t3code: { databaseMigration: -3 } }, "half a level": { version: v, t3code: { databaseMigration: 1.5 } }, "huge level": { version: v, t3code: { databaseMigration: 1e300 } },
  "t3code null": { version: v, t3code: null }, "a list of one": [{ version: v }], "a list of two": [{ version: v }, { version: v }], "a list with text": [v], "an empty list": [], "another version": { version: "1.2.3" }, "no version": {}, "version not a version": { version: "x" }, "not JSON": "<html>", nothing: "", null: "null", "more fields": { version: v, dist: {} },
});
const text = (b) => (typeof b === "string" ? b : JSON.stringify(b));
const install = (code) => fs.writeFileSync(bin, `#!/bin/sh\necho "npm $*" >> ${L}/commands.log\ncat ${L}/npm.out\nexit ${code}\n`, { mode: 0o755 });
install(0);
for (const title of Object.keys(bodies("1.0.0"))) { const v = next(); fs.writeFileSync(`${L}/npm.out`, text(bodies(v)[title])); await ask(`npm: ${title}`, "server.getNpmRelease", { spec: v }); }
fs.writeFileSync(`${L}/npm.out`, '{"version":"1.0.0-nightly.2","t3code":{"databaseMigration":3}}'); for (const spec of ["latest", "nightly", "1.0.0-nightly.2"]) await ask(`npm: ${spec}`, "server.getNpmRelease", { spec });
fs.writeFileSync(`${L}/npm.out`, "garbage"); await ask("npm: remembered", "server.getNpmRelease", { spec: "latest" });
install(1);
for (const [title, out] of [["not found", '{"error":{"code":"E404"}}'], ["no network", '{"error":{"code":"ENOTFOUND"}}'], ["failed in words", "npm ERR"]]) { fs.writeFileSync(`${L}/npm.out`, out); await ask(`npm: ${title}`, "server.getNpmRelease", { spec: next() }); }
// The original remembers for a while where npm is.
fs.rmSync(bin); await new Promise((r) => setTimeout(r, 35000));
for (const title of Object.keys(bodies("1.0.0"))) { const v = next(); fs.writeFileSync(`${L}/npm.json`, JSON.stringify({ status: 200, body: text(bodies(v)[title]) })); await ask(`registry: ${title}`, "server.getNpmRelease", { spec: v }); }
for (const status of [404, 500, 301]) { fs.writeFileSync(`${L}/npm.json`, JSON.stringify({ status, body: "x" })); await ask(`registry: ${status}`, "server.getNpmRelease", { spec: next() }); }
fs.rmSync(`${L}/npm.json`); install(1);
for (const spec of ["", " ", "x", "1.0", "1.0.0-", "1.0.0-a_b", "1.0.0+b", "v1.0.0", " 1.0.0", "1.0.0-" + "a".repeat(60), 1, null]) await ask(`spec ${JSON.stringify(spec)}`, "server.getNpmRelease", { spec });
for (const tag of ["server.updateServer", "server.updateServerWithProgress"]) for (const p of [{ targetVersion: "1.0.0" }, {}, { targetVersion: "" }, { targetVersion: " " }, { targetVersion: " 1.0.0 " }, { targetVersion: "x" }, { targetVersion: 1 }, { targetVersion: "1", channel: "latest" }, { targetVersion: "1", channel: "beta" }, { targetVersion: "1", stageOnly: true }, { targetVersion: "1", stageOnly: "x" }, { targetVersion: "1", targetDatabaseMigration: 4 }, { targetVersion: "1", targetDatabaseMigration: -4 }, { targetVersion: "1", targetDatabaseMigration: 1.5 }, { targetVersion: "1", targetDatabaseMigration: null }, { targetVersion: "1", more: 1 }]) await ask(`${tag} ${JSON.stringify(p)}`, tag, p);
for (const p of [{ requestId: "r" }, { requestId: "" }, { requestId: " " }, {}, { requestId: 1 }]) await ask(`commit ${JSON.stringify(p)}`, "server.commitDesktopUpdate", p);
console.log(`${same} same, ${different} different`); process.exit(0);
