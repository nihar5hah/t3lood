// The smallest site: https://hello.invalid/ answers with what was asked.
export default { hosts: ["hello.invalid"], handle: (q, state) => ({ body: { side: q.side, path: q.path, seen: (state.n = (state.n ?? 0) + 1) } }) };
