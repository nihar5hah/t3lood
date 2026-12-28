// Loaded into a lab's original server (NODE_OPTIONS=--import): the process that should run the Cursor Agent SDK runs fake-cursor.mjs instead.
if (process.argv.includes("__cursor-sdk-worker")) { await import("./fake-cursor.mjs"); await new Promise(() => {}); }
