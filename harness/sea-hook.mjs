// Makes the built original believe it is the standalone program at $T3_SEA_EXE.
import module from 'node:module'
module.registerHooks({
  load(url, context, next) {
    const r = next(url, context)
    return /\/HostProcess-[^/]*\.mjs$/.test(url) ? { ...r, source: String(r.source).replace(/\w+\.isSea\(\)/, '!0') } : r
  },
})
Object.defineProperty(process, 'execPath', { value: process.env.T3_SEA_EXE })
delete process.env.T3_SEA_EXE; delete process.env.NODE_OPTIONS
