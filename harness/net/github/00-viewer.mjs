export default { rest: [["GET", /^\/user$/, (q, s) => ({ ...s.viewer, id: s.viewer.databaseId })]] };
