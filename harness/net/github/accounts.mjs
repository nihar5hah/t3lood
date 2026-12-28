// What a link in a first message points at (thread titles, harness/accounts-titles.mjs): acme/links only.
const long = "\u{1F600}".repeat(700);
export default { rest: [["GET", /^\/repos\/acme\/links\/issues\/(\d+)$/, (q, s, [, n]) => n === "1" ? { title: "Add a \"button\"", body: "Why\r\nnot é" } : n === "2" ? { title: `x${long}`, body: long } : n === "3" ? { title: "No body", body: null } : n === "4" ? { body: "no title" } : { status: 404, body: { message: "Not Found" } }]] };
