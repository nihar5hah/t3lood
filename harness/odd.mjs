// Odd messages on a socket, both servers: node harness/odd.mjs LAB
import { connect } from "./t3.mjs";
const odd = ['{nonsense', '', '[]', '{}', '"text"', '12', 'null', '{"_tag":"What"}', '{"_tag":"Eof"}', '{"_tag":"Ping"}', '{"_tag":"Ack","requestId":"77"}', '{"_tag":"Interrupt","requestId":"77"}',
  '{"_tag":"Request","id":"5","tag":"nope","payload":{},"headers":[]}', '{"_tag":"Request","id":"5","tag":"server.getSettings","headers":[]}', '{"_tag":"Request","id":"5","tag":"server.getSettings"}', '{"_tag":"Request","id":"5","tag":"server.getSettings","payload":null,"headers":[]}',
  '{"_tag":"Request","tag":"server.getSettings","payload":{},"headers":[]}', '{"_tag":"Request","id":5,"tag":"server.getProviderUsage","payload":{},"headers":[]}', '[{"_tag":"Request","id":"6","tag":"server.getSettings","payload":{},"headers":[]},{"_tag":"Ping"}]',
  '{"_tag":"Request","id":"7","tag":"projects.searchEntries","payload":{"cwd":5},"headers":[]}', '{"_tag":"Request","id":"7","tag":"projects.searchEntries","payload":{},"headers":[]}', '{"_tag":"Request","id":"7","tag":"terminal.write","payload":{"threadId":"a","terminalId":"b","data":""},"headers":[]}'];
for (const m of odd) { const got = []; for (const w of ["orig", "blood"]) { const s = await connect(process.argv[2], w); const out = []; s.ws.onmessage = (e) => out.push(e.data.slice(0, 700)); let closed = ""; s.ws.onclose = (e) => (closed = ` closed ${e.code}`); s.ws.send(m); await new Promise((r) => setTimeout(r, 250)); got.push(out.join(" | ") + closed); s.close(); }
  console.log(got[0] === got[1] ? "same" : "DIFF", m, got[0] === got[1] ? "" : "\n   orig  " + got[0] + "\n   blood " + got[1]); }
process.exit(0);
