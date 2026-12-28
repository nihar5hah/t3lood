# One more code host or issue tracker

Everything around a host is there and knows no host by name: lists over projects and hosts, detail, checks, activity, reviews,
watches, links and settling, branch lookups, thread checkout, creating, clone, publish, discovery, media, agents' tools and
environment. What is missing per host is its own file, where every operation still refuses. To finish one:

1. Fill in `src/host_<name>.blood` (or `src/tracker_<name>.blood`) from the original's package
   (`packages/source-control-<name>/src/server`, `packages/issue-tracker-<name>/src/server`). Only this file, plus its tests.
2. Set `READY = true` in it. Until then its change requests and issues answer "cannot be browsed here yet"; the git side and
   discovery work as soon as they are written.
3. Write `harness/net/<name>.mjs`, the made-up service, with `export const lab`, and run `harness/hosts.mjs` (below).

`src/host_example.blood` with `harness/net/example-host.mjs` is a whole host in 130 lines; `github_*.blood` is the thorough one.
Nothing in `src/*.blood` outside the file should need a change. If it does, the place is a match in one of these, all plain:

| File | What it says per kind |
|---|---|
| `forge_provider.blood` (`t3.forge`) | capabilities, READY, the two advice texts, `perform`, `rewrites_merges`, `runs_checks`, `polls_checks`, `follow` |
| `forge_source.blood` (`t3.source`) | the git side, claims, discovery, agents' environment |
| `forge_hosts.blood` (`t3.forge`) | name, public address, page routes, head refs, `selector` (what of a remote's path is the repository) |
| `pulls.blood` `host`, `reviews_target.blood` | kind of a remote's address, and of a change request's page |
| `issues_tracker.blood` (`t3.trackers`) | issues, pages of issues, probes |
| `clones_media.blood` (`t3.github_media`) | files only a signed-in reader gets (GitHub, TanStack Source) |

Which host an address is on: well-known names, then the kind in the name (`gitlab.acme.com`), then `claims` of each host in turn
for a name that says nothing (kept an hour; forgotten after a change to Settings).

## Change requests: `perform(v, op, i)`

`v: t3.forge.Via` holds `host` (with port), `repository`, `cwd` (the checkout, for a command line tool; "" for none) and
`interactive` (somebody waits). `i` holds the fields of the operation, the answer is `t3.V`. The names are those of the original's
`PullRequestProvider`, and so are fields and answers, except for what the comment above each function in the stubs says.
An unknown operation, or one the host lacks: `fail t3.forge.lacks()`; the service then asks something else or refuses as the original does.
Never answer an empty value for something the host does not have.

Shapes that are not obvious (a full set of answers is in `harness/net/example-host.mjs`):

- Lists: `{items, truncated, continues, cursorAdvance?, resumeAfter?}`; `i.cursor` is `{updatedBefore, delivered, seenAt?, resumeAfter?}`.
  Newest `updatedAt` first. The service merges repositories, drops what was delivered and makes the cursor; the host only reads on.
- `getChangeRequest`: the detail with `checks`, `mergeCapabilities`, `viewerPermissions`. `getChangeRequestSummary`, `...Preview`,
  `...Checks` are cheaper reads; without them the detail is asked. Check status: `pending`, `action-required`, `success`,
  `failure`, `skipped`, `neutral`, `cancelled`.
- `getChangeRequestActivity`: `{comments, commentCount, commentsTruncated, reviewThreads, commits, ...}`; a comment's `kind` is
  `issue-comment`, `review-comment` or `review`. `remarksReadAt` and `nextRemarks {commentsAfter, reviewsAfter}` are optional.
- `getChangeRequestWatchFingerprint`: `{status, remarks, coversDetail?}`: any two strings that change when it does.
- `runAction`: `{number, action, stackNumber?, expectedStackHeads?, expectedHeadSha?, removeAgentCreditsOnMerge?, mergeMethod?,
  updateMethod?}`. A write answers `null`; the service forgets its caches and announces the change.
- `getCheckLogs`: build each with `t3.reviews_ci.row(check, log, cut, detail)` and `t3.reviews_ci.tail(text, lines)` (32,000 characters).
- Viewed files: a host with `"viewedFiles":"environment"` in CAPABILITIES needs nothing; the server keeps them, by
  `getFileRevisions` (`{revisions: {path: revision}, complete?}`).

## The git side: `a: t3.source.At`

`a.cwd`, `a.remote` (git's name for the remote), `a.url` (its address), `a.base` (`https://host`), `a.host()`, `a.asked`. The part
of the address that names the repository: `t3.pulls.split_url(a.url).1`.
Somebody waits for every call here but `list`, which also serves the background: there `a.interactive` tells, as in a `Via`.

| Function | Must |
|---|---|
| `list(a, select, state, limit)` | change requests whose head is `select` (`branch` or `owner:branch`); `state` open, closed, merged, all. GitLab's has `inside`, the project the head is in |
| `view(a, reference)` | one, by number, `#number` or address |
| `create(a, m)` | open one; `m.from` is what the host is told. The service looks it up by its branch afterwards |
| `checkout(a, reference)` | fetch the head and switch to it (`t3.checkout.switch_ref`) |
| `default_branch`, `clone_urls`, `create_repository` | `t3.repositories.Urls {name, url, ssh}`; `wanted` may lack the owner |
| `claims(a)` | only where the host can be self-hosted: `t3.pulls.Host` if there is a sign-in for that name, `.None` if not, a failure if it cannot tell now |
| `template`, `creates_in`, `publish_host`, `companion` | only in the files that have them |
| `discover()` | the entry of `server.discoverSourceControl`: `t3.discovery.tool(Tool{...}, read)` for a host behind a tool, `t3.discovery.service(kind, label, hint, auth)` for one over HTTP; give the request 3 seconds and answer `t3.discovery.SLOW` when they pass |

Failures: `t3.source.no(a, op, detail, reason)`; `t3.source.shown(...)` for words of our own that tell the reader what to do. `t3.source.plainly(e, words)` keeps `e`, with its cause, behind such words.

## Issues: `at: t3.trackers.At`

`at.host`, `at.scope` (repository, team or project), `at.account`, `at.cwd`, `at.interactive`. `ISSUES` says what clients may
offer; an operation it denies is never called. An `Item` is the JSON members `key` to `commentCount` of an issue without braces and
in the original's order; a `Detail`'s `head` are the same members, `tail` those from `viewerPermissions` to `linkedPullRequests`.
Failures are `t3.trackers.Failed`; `t3.trackers.cannot(at, op)` for what is not written.

Linear and Jira are no code hosts and have two more: `probe(token, fields) -> Probed {account, workspace, scopes}` for
`issueTrackers.connect` and `.list`, and `parse_url(url)` for pages. The credential of a request is
`t3.issue_trackers.credential(at, op)`, a pair of the key and the other fields; storing, several accounts, disconnecting and
binding projects are done in `issues_connect.blood`. Linear: `https://linear.app/WORKSPACE/issue/ENG-1/...`. Jira: `https://SITE.atlassian.net/browse/ENG-1`, workspace = the site's host.

## What a host can use

- `t3.forge.fetch(Sent {method, url, headers, secrets, body, seconds, max, unreached})`: any status is an answer. `secrets` are the
  headers with a credential; they never follow a redirect to another origin. `unreached` is the failure when nothing answers.
  `within` follows redirects only to addresses starting so (at most three; a write only for 307 and 308).
- `t3.forge.cli(argv, cwd, env, stdin, seconds, max) -> Ran {code, out, err}`: a tool on the server's PATH, never through a shell.
  Without it the failure is `missing-tool`.
- `t3.forge.setting_secret(kind, field, host)` and `t3.forge.setting(kind, field)` read `sourceControlHosts.<kind>`: bitbucket
  `accessToken`, `email`, `apiToken`; gitcafe `token`; tanstack-source `tokens` (one per host). Environment: `t3.environment.variable(name)`.
  Never log, print or store what they give.
- `t3.forge.Failed {kind, tag, host, detail, status, retry_at, cause, message}`. `kind` decides what happens: `missing-tool`,
  `unauthenticated`, `rate-limited`, `not-found`, `forbidden`, `failed`. `tag` is the name of the original's error, `cause` JSON,
  `message` that error's own words where they say more than `detail` (clients get them as the cause).
- Pauses: fail with `rate-limited` and `retry_at: t3.forge.retry_at(headers, now)`. `perform` then holds back every read of that host
  until it is over, lets what somebody waits for through, and refuses in the original's words. The issues side has no such pause.
- Caches: `t3.forge.cached(group, key, cap, lasts, read)` reads once for all who ask at the same time and keeps the answer
  `lasts(answer)` milliseconds; `peek`, `drop_group`. Prefix the group with the host's kind. `t3.github.note` / `recall` keep one
  value; `kept` is `cached` for a read that fails with the host's own `Failed`. The service already caches lists, details and diffs, so a host needs these only for what it asks besides (viewer, project ids).
- A stream of changes: `follow(c, pr)`: run it in a job while `t3.forge.followed(pr)`, and call `t3.reviews_watching.want(pr, false)` for each change.
- `t3.git.ask`, `t3.git.holds`, `t3.checkout.switch_ref`, `t3.pulls.split_url`, `t3.github_host.over_ssh(url)`.
- `t3.github_media.follow(url, headers, token, own)`: a file through up to three redirects, the token to the hosts of `own` only.

## Example: one operation

```blood
priv fn ask(v: t3.forge.Via, path: str) -> t3.V needs { t3.World } fails { t3.forge.Failed } {
    let token = t3.forge.setting_secret(KIND, "token")?
    if token == "" { fail t3.forge.Failed { kind: "unauthenticated", tag: "AcmeTokenError", host: v.host.clone(), detail: REFUSED } }
    let down = t3.forge.Failed { tag: "AcmeRequestError", host: v.host.clone(), detail: "Could not reach Acme." }
    let a = t3.forge.fetch(t3.forge.Sent { url: "https://${v.host}/api$path", secrets: [("Authorization", "Bearer $token")], unreached: down })?
    let s = a.status.to_i64()
    if s < 300 { return t3.js_bytes(a.body.view_of()) }
    let f = t3.forge.Failed { tag: "AcmeResponseError", host: v.host.clone(), status: s, detail: "Acme answered HTTP $s." }
    f.kind = match s { 401 => "unauthenticated", 403 => "forbidden", 404 => "not-found", 429 => "rate-limited", _ => "failed" }
    if s == 429 { f.retry_at = t3.forge.retry_at(a.headers, t3.core.now_ms()) }
    fail f
}
/// `{} -> {viewer}`
priv fn viewer(v: t3.forge.Via, i: t3.V) -> t3.V needs { t3.World } fails { t3.forge.Failed } {
    let o = t3.js("{}")
    o.sets("viewer", ask(v, "/user")?.str("login"))
    o
}
```

`"getViewer" => viewer(v, i)?` is already in the stub's `perform`. A repository's name goes into a path through
`std.enc.percent_encode`, one segment at a time: it comes from clients.

## The made-up service and the comparison

`harness/net/<name>.mjs` is loaded by the lab's made-up internet: `export default { hosts: ["gitlab.com"], handle(q, s) }`. `q` has
`method, host, path, headers, body, json()`; `s` is the state, one per server; the answer is `{status, headers, body}`. Requests to a
host nobody serves fail in the lab; grep `harness/net` first for a site that already serves yours. A tool such as `glab` or `az` is a small script that answers from the same data over
HTTP: name it in `lab.bin`, it is put into the lab's `bin` before the servers start. Let the site answer
`POST /lab/set` by merging the body into its state.

`export const lab = {...}` in the same file tells `harness/hosts.mjs` about the host; its first lines say what every field is. Then:

```sh
harness/lab.sh LAB down; rm -rf LABS/LAB/orig LABS/LAB/blood LABS/LAB/*.cookie   # start with empty folders each time
export LAB_ENV="$(node harness/hosts.mjs LAB gitlab env)"             # puts the repository and tools in place
harness/lab.sh LAB orig PORT1; harness/lab.sh LAB blood PORT2         # after a change to the site too: it is loaded once
T3_CHECK=1 node harness/hosts.mjs LAB gitlab              # everything on both servers, prints what differs
T3_CHECK=1 node harness/hosts.mjs LAB gitlab pullRequests # only the steps with that word
node harness/hosts.mjs LAB gitlab show link    # every answer and request of those (SIDE=orig for the original's)
```

It compares answers and also the requests each server sent. For GitHub about 175 of 184 steps are the same and the others differ only in when or how
often something is asked in the background; a new host should get there too. `example-host` is not in the original, so it is compared
with `harness/golden/hosts-example-host.json` (`save` writes it): run it after a change to anything around the hosts.
A tracker that is no code host gives `connect`, `tracker`, `scope` and `issues`, and leaves out `repository`, `remote`, `numbers` and `heads`.

## The real sites
`harness/real-hosts.mjs` asks both servers the same of the real gitlab.com (28 Dec: 84 of 85 the same) and, as a visitor, of bitbucket.org. `harness/real-guard.mjs` stands before the real `glab` and lets only questions through.
A missing GitLab issue: the original asks three things at once and reports whichever fails first, mostly the notes with "GitLab CLI command failed."; ours waits for the issue itself and says it is not there.
Bitbucket: 13 of 13 the same (at most 60 requests an hour as a visitor, so ours was asked later with AGAIN=1).
