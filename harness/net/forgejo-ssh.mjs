// forgejo.mjs's server again under a name that says nothing, with a port; its SSH remotes name an alias that only `gt config get ssh_host` ties to it.
import { KEYS, made, put, site, tools } from "./forgejo.mjs";
const host = "code.lab.invalid:3000", url = `https://${host}`;
export default site({ host, token: "gt_lab" });
export const lab = { ...made({ host, bin: tools, prepare: (L) => { put(L, KEYS, { hosts: {} }); put(L, "gt.json", { accounts: [{ host: "https://other.lab.invalid", user: "labby", active: true, verified: true, error: null, token: "x" }, { host: url, user: "labby", active: true, verified: true, error: null, token: "gt_lab" }], ssh: { [url]: "keys.lab.invalid" }, default: url }); } }), remote: "git@keys.lab.invalid:acme/gadgets.git" };
