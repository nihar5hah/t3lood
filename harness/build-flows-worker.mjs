// Bundles harness/flows-worker.mjs with the original's workflow library into src/flows_worker_js.blood.
//   node harness/build-flows-worker.mjs <the original's dist folder> <empty scratch folder>
// Needs `bun` on PATH; only for a new version of the original.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [dist, work] = process.argv.slice(2).map((each) => path.resolve(each));
const here = import.meta.dirname;
const text = (name) => fs.readFileSync(path.join(dist, name), "utf8");
const chunks = fs.readdirSync(dist).filter((name) => name.endsWith(".mjs"));
fs.rmSync(work, { recursive: true, force: true });
fs.cpSync(dist, work, { recursive: true, filter: (from) => from === dist || from.endsWith(".mjs") });
const chunk = (stem, mark) => {
  const found = chunks.filter((name) => name.startsWith(`${stem}-`) && text(name).includes(mark));
  if (found.length !== 1) throw new Error(`${stem}: ${found.length} chunks`);
  return found[0];
};
// A chunk's exports have one-letter names: each file here gives them their own back.
const facade = (file, from, names) => {
  const list = /export\{([^}]*)\};?\s*(?:\/\/# sourceMappingURL.*)?\s*$/.exec(text(from))[1].split(",").map((each) => each.split(" as "));
  const lines = Object.entries(names).map(([name, inner]) => {
    const found = list.find(([own, letter]) => (inner.length === 1 ? (letter ?? own) === inner : own === inner));
    if (found === undefined) throw new Error(`${from}: no ${name}`);
    return `${found[1] ?? found[0]} as ${name}`;
  });
  fs.writeFileSync(path.join(work, file), `export {${lines.join(", ")}} from "./${from}";\n`);
};
const same = (...names) => Object.fromEntries(names.map((name) => [name, name]));
facade("@api.mjs", chunk("api", "webhook"), {});
fs.writeFileSync(path.join(work, "@api.mjs"), `export * from "./${chunk("api", "webhook")}";\n`);
const workflow = chunk("workflow", "layerDefinition");
facade("@workflow.mjs", workflow, {
  ...same("answerStamped", "engineTag", "engineWorkflow", "layerDefinition", "text", "EngineLink", "KeyValues", "forStep", "WorkflowForge", "WorkflowAgents", "WorkflowAgentError", "Suspended", "Result", "intoResult", "stepReferences", "noteReference", "nextScheduledRunAt", "currentFixedTimeSlot", "isMissedFixedTimeRun", "currentScheduleId"),
});
fs.appendFileSync(path.join(work, "@workflow.mjs"), `export const END = "onEnd";\n`);
const agent = chunk("workflowAgent", "answerProblem");
facade("@workflowAgent.mjs", agent, { answerProblem: "answerProblem", TurnWatch: "n", settleTurn: "o", TurnEnd: "t" });
facade("@WorkflowStore.mjs", chunk("WorkflowStore", "WorkflowStore"), same("WorkflowStore"));
facade("@Workflows.mjs", chunk("Workflows", "WorkflowInputError"), same("WorkflowInputError", "WorkflowNotRegisteredError", "WorkflowRunNotFoundError"));
facade("@webhookVerification.mjs", chunk("webhookVerification", "rejectionText"), { checkOutput: "r", rejectionText: "s" });
const engine = chunk("WorkflowEngine", "layerMemory".slice(0, 5));
const instance = /(\w+)=class WorkflowInstance/.exec(text(engine))[1];
fs.writeFileSync(path.join(work, engine), text(engine).replace("export{layer};", `export{layer,WorkflowEngine,${instance} as WorkflowInstance,makeUnsafe};`));
fs.writeFileSync(path.join(work, "@WorkflowEngine.mjs"), `export {WorkflowEngine, WorkflowInstance, makeUnsafe} from "./${engine}";\n`);
fs.writeFileSync(path.join(work, "@worker.mjs"), fs.readFileSync(path.join(here, "flows-worker.mjs"), "utf8").replaceAll('"@dist/', '"./@').replace(/(from "\.\/@\w+)"/g, '$1.mjs"'));
// The one thing the library does use of them: how a pull request is named whatever address it came by.
const keyLetter = (name) => {
  const inner = /normalizeThreadPullRequestKey:(\w+)/.exec(text(name))[1];
  return new RegExp(`[{,]${inner} as (\\w+)`).exec(text(name).slice(text(name).lastIndexOf("export{")))[1];
};
const pullRequestKey = () => `import { r as registry } from "./${chunk("sourceControlDefinitions", "claimChangeRequestUrlsFirst")}";
const pullRequestKey = (key) => {
  const parsed = key.url === undefined ? undefined : registry.parseChangeRequestUrl(key.url)?.link;
  const authority = key.authority ?? (parsed?.repository === key.repository.trim().toLowerCase() && parsed.number === key.number ? parsed.authority : undefined);
  const canonical = registry.canonicalRepositoryKey(\`\${(authority ?? key.host).trim().toLowerCase()}/\${key.repository.trim().toLowerCase()}\`);
  const at = canonical.indexOf("/");
  return { host: canonical.slice(0, at), repository: canonical.slice(at + 1), number: key.number };
};
export { pullRequestKey as ${keyLetter(chunk("ProjectionStore", "normalizeThreadPullRequestKey"))} };
`;
// Parts of the server that only layers the worker never builds use: each export becomes a stand-in.
for (const stem of ["ProjectionStore", "SourceControlProviderRegistry", "markdownPipeline", "ManagedPolicy", "serverSettings", "snapshotProbe"]) {
  for (const name of chunks.filter((each) => each.startsWith(`${stem}-`))) {
    const list = /export\{([^}]*)\};?\s*(?:\/\/# sourceMappingURL.*)?\s*$/.exec(text(name))?.[1].split(",").map((each) => each.split(" as ").at(-1));
    if (list === undefined) continue;
    fs.writeFileSync(path.join(work, name), `const none = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : none), apply: () => none, construct: () => none });\n${stem === "ProjectionStore" ? pullRequestKey(name) : ""}export {${list.filter((each) => stem !== "ProjectionStore" || each !== keyLetter(name)).map((each) => `none as ${each}`).join(",")}};\n`);
  }
}
// Without this every chunk a chunk imports comes along, the whole server with them.
fs.writeFileSync(path.join(work, "package.json"), `{"type":"module","sideEffects":["@worker.mjs"]}`);
execFileSync("bun", ["build", "--target=node", "--minify", "--format=esm", `--outfile=${work}/@out.mjs`, `${work}/@worker.mjs`], { stdio: ["ignore", "ignore", "inherit"] });
const code = fs.readFileSync(path.join(work, "@out.mjs"), "utf8");
if (code.includes('"####')) throw new Error("the bundle holds the end of a raw string");
fs.writeFileSync(path.join(here, "../src/flows_worker_js.blood"), `/// Generated by harness/build-flows-worker.mjs from harness/flows-worker.mjs and the original's workflow library. Do not edit.\nnamespace t3.flows_worker_js\n\npub const CODE: str = r####"${code}"####\n`);
console.log(`${code.length} characters`);
