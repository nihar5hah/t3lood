// Checks notes this server signed with the original's own code and schemas. As a library: await verify(LABDIR, [{ typ, token, publicKey, issuer, audience, age }]).
import { execFileSync } from "node:child_process"; import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
const ref = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "lab.env"), "utf8").match(/^W=(.*)$/m)[1] + "/ref/t3code";
const CODE = `import * as J from "./relayJwt.ts"; import * as R from "@t3tools/contracts/relay"; import * as H from "${join(ref, "packages/contracts/src/relayHostRequests.ts")}"; import * as Effect from "effect/Effect"; import * as Layer from "effect/Layer"; import * as Signature from "effect/crypto/Signature"; import * as SecureRandom from "effect/crypto/SecureRandom"; import { readFileSync } from "node:fs";
const L = Signature.layerWebCrypto.pipe(Layer.provideMerge(SecureRandom.layerWebCrypto));
const S: any = { "t3-env-link+jwt": R.RelayEnvironmentLinkProofPayload, "t3-env-health+jwt": R.RelayEnvironmentHealthResponseProofPayload, "t3-env-mint+jwt": R.RelayEnvironmentMintResponseProofPayload, "t3-env-activity+jwt": R.RelayAgentActivityPublishProofPayload, "t3-env-managed-tunnel-recovery+jwt": R.RelayManagedEndpointRecoveryProofPayload };
for (const n of JSON.parse(readFileSync(process.argv[2], "utf8"))) {
  const act = JSON.parse(Buffer.from(n.token.split(".")[1], "base64url").toString()).action;
  const schema = S[n.typ] ?? (act === "create" ? H.RelayHostRequestCreateProofPayload : H.RelayHostRequestActionProofPayload);
  const r: any = await Effect.runPromise(J.verifyRelayJwt(schema, { publicKey: n.publicKey, token: n.token, typ: n.typ, issuer: n.issuer, audience: n.audience } as any).pipe(Effect.result, Effect.provide(L)) as any);
  console.log(r._tag === "Success" ? "ok" : "REFUSED " + String(r.failure?.cause ?? r.failure).slice(0, 300).replaceAll("\\n", " "));
}`;
// The original's packages have no node_modules here: look their imports up from our folder instead.
const HOOK = `import { registerHooks } from "node:module"; const here = new URL("./check.mts", import.meta.url).href;
registerHooks({ resolve: (s, c, next) => { try { return next(s, c); } catch (e) { return next(s, { ...c, parentURL: here }); } } }); await import(here);`;
export function verify(lab, notes) {
  if (!notes.length) return [];
  const dir = join(lab, "verify"), mods = join(dir, "node_modules", "@t3tools");
  if (!existsSync(mods)) { mkdirSync(mods, { recursive: true }); symlinkSync(join(ref, ".repos/effect/packages/effect"), join(dir, "node_modules/effect")); for (const p of ["contracts", "shared"]) symlinkSync(join(ref, "packages", p), join(mods, p)); }
  copyFileSync(join(ref, "packages/shared/src/relayJwt.ts"), join(dir, "relayJwt.ts")); writeFileSync(join(dir, "check.mts"), CODE); writeFileSync(join(dir, "run.mjs"), HOOK); writeFileSync(join(dir, "notes.json"), JSON.stringify(notes));
  return execFileSync(process.execPath, ["--no-warnings", "--experimental-transform-types", join(dir, "run.mjs"), join(dir, "notes.json")], { cwd: dir, encoding: "utf8", timeout: 60000 }).trim().split("\n");
}
