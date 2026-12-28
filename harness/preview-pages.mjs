// Made-up pages for the browser tests, on 127.0.0.1 only.
//   node harness/preview-pages.mjs [port]     (default 15857)
import { createServer } from "node:http";
const port = Number(process.argv[2] ?? 15857), other = `http://localhost:${port}`;
const pages = {
  "/": `<title>Home</title><h1>Hello</h1><a href="/two">Two</a><p>Some text</p>`,
  "/two": `<title>Two</title><h1>Second page</h1><a href="/">Home</a>`,
  "/form": `<title>Form</title><style>#cover{position:fixed;left:0;top:500px;width:300px;height:60px;background:#eee}.tall{height:2000px}</style>
<h1>A form</h1><label>Name <input id="name" value="old"></label><label>Secret <input id="pw" type="password" value="hunter22"></label>
<label>When <input id="when" type="date"></label><textarea id="area"></textarea><div id="ed" contenteditable>edit me</div>
<select id="pick"><option value="a">Apple</option><option value="b">Banana</option><option value="c" disabled>Cherry</option></select><select id="many" multiple><option>One</option><option>Two</option></select>
<button id="go" onclick="log('click '+event.detail+' '+event.button)" oncontextmenu="log('menu');return false">Go</button><button id="off" disabled>Off</button><button class="same">Same</button><button class="same">Same</button>
<button id="hid" style="display:none">Hidden</button><button id="under" style="position:fixed;top:510px;left:20px">Under</button><div id="cover">cover</div>
<div id="menu" onmouseenter="log('hover')">Menu</div><input type="file" id="file"><input type="file" id="files" multiple accept="image/*"><button id="choose" onclick="document.getElementById('file').click()">Choose</button>
<div id="drag" draggable="true" ondragstart="event.dataTransfer.setData('text','x');log('dragstart')" style="width:80px;height:30px;background:#cdf">Drag</div><div id="drop" ondragover="event.preventDefault()" ondrop="event.preventDefault();log('drop '+event.dataTransfer.getData('text'))" style="width:80px;height:40px;background:#fdc">Drop</div>
<button id="alert" onclick="log('answer '+confirm('Sure?'))">Alert</button><button id="ask" onclick="log('said '+prompt('Name?','Bo'))">Ask</button><a id="next" href="/two">Next</a><button id="late" onclick="setTimeout(()=>{document.getElementById('hid').style.display='';log('late')},300)">Late</button>
<div id="box" style="height:60px;overflow:auto"><div class="tall">inner</div></div><pre id="log"></pre><div class="tall"></div><button id="far" onclick="log('far')">Far</button>
<script>const log=(t)=>{document.getElementById('log').textContent+=t+'\\n'};document.getElementById('area').addEventListener('keydown',(e)=>log('key '+e.key));for(const id of ['file','files'])document.getElementById(id).addEventListener('change',(e)=>log('files '+[...e.target.files].map(f=>f.name+':'+f.size)))</script>`,
  "/console": `<title>Console</title><script>console.log('one',2,{a:1,b:'x'},[1,'y'],null,undefined);console.warn('careful');console.error(new Error('broken'));fetch('/missing');fetch('/data.json')</script>`,
  "/frames": `<title>Frames</title><h1>Outer</h1><iframe id="same" src="/inner"></iframe><iframe id="cross" src="${other}/inner?cross"></iframe>`,
  "/inner": `<title>Inner</title><button onclick="this.textContent='Pressed'">Press</button><input id="in" placeholder="inside"><input type="password" value="frame-secret">`,
  "/popup": `<title>Popup</title><button id="open" onclick="window.open('/two')">Open</button><a id="blank" target="_blank" href="/two">Blank</a>`,
  "/title": `<title>First</title><script>setTimeout(()=>{document.title='Second'},700)</script>`,
  "/busy": `<title>Busy</title><button id="spin" onclick="for(;;);">Spin</button>`,
  "/look": `<title>Look</title><style>body{background:#fff}@media (prefers-color-scheme:dark){body{background:#000}}</style><p id="w"></p><script>w.textContent=innerWidth+'x'+innerHeight</script>`,
  "/bye": `<title>Bye</title><button id="b">Touch</button><script>onbeforeunload=(e)=>{e.preventDefault()}</script>`,
};
createServer((req, res) => {
  const url = new URL(req.url, other), page = pages[url.pathname];
  const send = (status, type, body, more = {}) => { res.writeHead(status, { "content-type": type, ...more }); res.end(body); };
  if (page) return send(200, "text/html", `<!doctype html>${page}`);
  if (url.pathname === "/data.json") return send(200, "application/json", '{"ok":true}');
  if (url.pathname === "/file") return send(200, "application/octet-stream", "some bytes", { "content-disposition": 'attachment; filename="Report One.TXT"' });
  if (url.pathname === "/redirect") return send(302, "text/plain", "", { location: "/two" });
  if (url.pathname === "/slow") return void setTimeout(() => send(200, "text/html", "<!doctype html><title>Slow</title>slow"), Number(url.searchParams.get("ms") ?? 3000));
  if (url.pathname === "/hang") return void (res.writeHead(200, { "content-type": "text/html" }), res.write("<!doctype html><title>Hang</title>hanging<img src='/slow?ms=20000'>"), res.end());
  if (url.pathname === "/drop") return void req.socket.destroy();
  if (url.pathname === "/auth") return req.headers.authorization === `Basic ${Buffer.from("me:pw").toString("base64")}` ? send(200, "text/html", "<!doctype html><title>In</title>signed in") : send(401, "text/html", "<!doctype html><title>Out</title>no", { "www-authenticate": 'Basic realm="Lab"' });
  send(404, "text/html", "<!doctype html><title>Not here</title>404");
}).listen(port, "127.0.0.1", () => console.log(`pages on ${port}`));
