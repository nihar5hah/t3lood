// What Claude is sent for a message that names skills of folders and plugins: node harness/skills.mjs LAB
import { mkdirSync, writeFileSync, readFileSync } from "node:fs"; import { dirname } from "node:path"; import { labs } from "./t3.mjs"; import { world } from "./runs.mjs";
const [lab] = process.argv.slice(2), home = `${labs}/${lab}/home/.claude`, seen = {}, plug = `${home}/plugins/cache/shop/tools/1.0`;
const put = (f, t) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t); }, skill = (d, more = "") => put(`${d}/SKILL.md`, `---\ndescription: a skill\n${more}---\nDo it.\n`);
skill(`${home}/skills/ship`); skill(`${home}/skills/secret`, "disable-model-invocation: true\n"); skill(`${home}/skills/hidden`, "user-invocable: false\n"); skill(`${plug}/skills/build it`); skill(`${plug}/skills/own`, "disable-model-invocation: true\n");
put(`${plug}/.claude-plugin/plugin.json`, JSON.stringify({ name: "tools" }));
put(`${home}/plugins/installed_plugins.json`, JSON.stringify({ version: 2, plugins: { "tools@shop": [{ scope: "user", installPath: plug, version: "1.0" }] } }));
put(`${home}/settings.json`, JSON.stringify({ enabledPlugins: { "tools@shop": true } }));
const texts = ["$ship now", "please $tools:own then $ship", "$tools:build-it fast", "cost $5 and $hidden and $nothing", "run $secret, and $tools:own.", "*$ship* it"];
for (const which of ["orig", "blood"]) {
  const w = await world(lab, which), t = await w.thread(); seen[which] = [];
  for (const [i, x] of texts.entries()) {
    const at = readFileSync(`${labs}/${lab}/claude.log`, "utf8").length; await w.send(t, x); await w.idle(t, i + 1);
    seen[which].push(readFileSync(`${labs}/${lab}/claude.log`, "utf8").slice(at).split("\n").filter((l) => l.includes(' IN {') && l.includes('"type":"user"')).map((l) => JSON.stringify(JSON.parse(l.slice(l.indexOf("{"))).message.content)).join(" | "));
  }
  w.s.close();
}
texts.forEach((x, i) => console.log(seen.orig[i] === seen.blood[i] ? `SAME ${x} -> ${seen.orig[i].slice(0, 200)}` : `DIFFERENT ${x}\n  orig  ${seen.orig[i]}\n  blood ${seen.blood[i]}`));
process.exit(0);
