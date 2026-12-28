// Expo's API and the hosts of its simulator sessions, made up. `eas` in LABDIR/devices.control.json makes calls fail:
//   {viewer, create, session, list, stop}: a number is an HTTP status, "user" and "fault" are GraphQL errors, others are named below.
import { readFileSync } from "node:fs"; import { createHash } from "node:crypto"; import { join } from "node:path"; import { echo, png } from "../fake-devices.mjs";
const control = () => { try { return JSON.parse(readFileSync(join(process.argv[2], "devices.control.json"), "utf8")).eas ?? {}; } catch { return {}; } };
const app = "0a1b2c3d-0000-4000-8000-000000000001", problem = (how) => typeof how === "number" ? { status: how, body: { message: "made up" } }
  : how === "user" ? { body: { data: null, errors: [{ message: "You have no simulators left. Token exp_token1234", extensions: { errorType: "USER" } }] } }
  : how === "fault" ? { body: { data: null, errors: [{ message: "Something broke", extensions: { errorCode: "INTERNAL_SERVER_ERROR", isTransient: true } }, { message: "twice" }] } }
  : how === "denied" ? { status: 401, body: { errors: [{ message: "no" }] } } : how === "odd" ? { body: { data: { a: 1 } } } : how === "html" ? { headers: { "content-type": "text/html" }, body: "<p>hi" } : undefined;
export default {
  hosts: ["api.expo.dev", "*.sim.invalid"],
  handle(q, s) {
    s.all ??= []; const c = control();
    if (q.host === "api.expo.dev") {
      const { operationName: op, variables: v } = q.json(), d = (data) => ({ body: { data } }), key = { T3ExpoViewer: "viewer", T3CreateEasSimulatorSession: "create", T3EasSimulatorSession: "session", T3ActiveEasSimulatorSessions: "list", T3StopEasSimulatorSession: "stop" }[op], how = c[key];
      if (op === "T3CreateEasSimulatorSession" && how === "made") { s.all.push({ id: `sess-${s.all.length + 1}`, ...v.input, status: "NEW" }); return { status: 502, body: { message: "gone" } }; }
      const bad = problem(how); if (bad) return bad;
      if (op === "T3ExpoViewer") return d({ meActor: how === "nobody" ? null : { ...(how === "robot" ? { __typename: "Robot", firstName: null } : { __typename: "User", username: "made-up" }), accounts: [{ name: "made-up", appsPaginated: { edges: [{ node: { id: app, fullName: "@made-up/app" } }] } }, { name: "team", appsPaginated: { edges: [{ node: { id: app.replace(/1$/, "2"), fullName: "@team/other" } }] } }] } });
      if (op === "T3CreateEasSimulatorSession") { const one = { id: `sess-${s.all.length + 1}`, ...v.input, status: "NEW", asked: 0 }; s.all.push(one); return d({ deviceRunSession: { createDeviceRunSession: { id: one.id } } }); }
      const one = s.all.find((x) => x.id === v.id);
      if (op === "T3EasSimulatorSession") { one.asked++; if (how === "ended") one.status = "ERRORED"; else if (one.status !== "STOPPED") one.status = how === "queue" && one.asked < 2 ? "QUEUED" : "IN_PROGRESS";
        const at = `${one.id}.sim.invalid`; return d({ deviceRunSessions: { byId: { id: one.id, status: one.status, remoteConfig: one.status === "IN_PROGRESS" ? { __typename: "AgentDeviceRunSessionRemoteConfig", agentDeviceRemoteSessionUrl: `https://${at}/daemon`, agentDeviceRemoteSessionToken: "agent-token", webPreviewToken: "view.token", previewApiUrl: how === "blind" ? null : `https://${at}/some/path` } : null } } }); }
      if (op === "T3ActiveEasSimulatorSessions") return d({ app: { byId: { deviceRunSessionsPaginated: { edges: s.all.filter((x) => x.appId === v.appId && x.status !== "STOPPED" && x.status !== "ERRORED").map((x) => ({ node: { id: x.id, status: x.status, name: x.name } })) } } } });
      if (op === "T3StopEasSimulatorSession") { one.status = "STOPPED"; return d({ deviceRunSession: { ensureDeviceRunSessionStopped: { id: one.id, status: "STOPPED" } } }); }
      return { status: 400, body: {} };
    }
    if (q.path === "/daemon/rpc") return { body: { jsonrpc: "2.0", id: 1, result: {} } };
    if (q.path.endsWith("/api/screenshot")) return typeof c.shot === "number" ? { status: c.shot, body: {} } : { headers: { "content-type": "image/png" }, body: png(4, 3) };
    if (q.path === "/api") return { body: { device: "SIM/REMOTE" } }; if (q.path === "/vendor/serve-emu/api") return { body: { serial: "emulator-9" } };
    return { body: { path: q.path, query: q.query.toString(), auth: q.headers.authorization } };
  },
  upgrade(q, socket, head) {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${createHash("sha1").update(q.key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64")}\r\n${q.headers["sec-websocket-protocol"] ? `sec-websocket-protocol: ${q.headers["sec-websocket-protocol"].split(",")[0]}\r\n` : ""}\r\n`);
    echo(socket, head, `${q.path}?${q.query} ${q.headers["sec-websocket-protocol"]}`);
  },
};
