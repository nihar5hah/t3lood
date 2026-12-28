// Rows as T3 Code's first generation wrote them, for a database at any migration up to 65: each table gets what it has columns for.
export const at = (min = 0, ms = 0) => new Date(Date.UTC(2026, 7, 20, 8, min, 0, ms)).toISOString();
const J = JSON.stringify;
export const LONG = "00000000-0000-4000-8000-000000000001", UNICODE = "00000000-0000-4000-8000-000000000002";
/** `bad`: one more row that JSON cannot be read from: "project", "scripts", "event" or "link". */
export function first(db, bad = "") {
  const tables = new Map();
  const put = (t, row) => {
    if (!tables.has(t)) tables.set(t, db.prepare(`select name from pragma_table_info('${t}')`).all().map((c) => c.name));
    const k = tables.get(t).filter((c) => c in row); if (k.length === 0) return;
    db.prepare(`insert into ${t} (${k}) values (${k.map(() => "?")})`).run(...k.map((c) => row[c]));
  };
  const has = (t, c) => { put(t, {}); return tables.get(t).includes(c); };
  const level = db.prepare("select max(migration_id) m from effect_sql_migrations").get().m;
  let n = 0; const versions = new Map();
  const event = (kind, id, type, when, payload, o = {}) => { const v = versions.get(id) ?? 0; versions.set(id, v + 1);
    put("orchestration_events", { event_id: `v1-${++n}`, aggregate_kind: kind, stream_id: id, stream_version: v, event_type: type, occurred_at: when, command_id: o.command ?? null, actor_kind: o.actor ?? "client", payload_json: typeof payload === "string" ? payload : J(payload), metadata_json: J(o.meta ?? {}) }); };
  // How a model was written: before 16 in columns of its own, before 26 with an object of options, then with a list.
  const model = (provider, name, options) => level < 26 ? { provider, model: name, ...(options ? { options } : {}) }
    : { ...(level < 32 ? { provider } : { instanceId: provider }), model: name, ...(options ? { options: Object.entries(options).filter(([, v]) => typeof v === "boolean" || (typeof v === "string" && v.trim())).map(([id, value]) => ({ id, value })) } : {}) };
  const spread = (prefix, provider, name, options) => level < 16 ? (prefix ? { defaultProvider: provider, defaultModel: name, defaultModelOptions: options } : { provider, model: name, modelOptions: options }) : { [prefix ? "defaultModelSelection" : "modelSelection"]: name === null ? null : model(provider, name, options) };

  const projects = [["p-plain", "Plain", "codex", "gpt-5.4", null], ["p-claude", "Projekt Ü 日本", "claudeAgent", "claude-opus-4-6", { effort: "max", fastMode: true, contextWindow: " ", n: 3 }], ["p-none", "No model", null, null], ["p-chosen", "Chosen", "codex", "gpt-5.3-codex", { reasoningEffort: "high", fastMode: false }], ["p-gone", "Deleted", "codex", "gpt-5.4"]];
  projects.forEach(([id, title, provider, name, options], i) => {
    const icon = i === 1 ? J({ kind: "emoji", emoji: "🚀" }) : null;
    put("projection_projects", { project_id: id, title, workspace_root: `/x/${id}`, default_model: name, default_model_selection_json: name && J(model(provider, name, options)), scripts_json: i === 0 ? J([{ id: "s1", name: "Test", command: "npm test \"ü\"", icon: "test", runOnWorktreeCreate: false }]) : i === 1 ? "[ ]" : "[]",
      created_at: at(i), updated_at: at(i + 10), deleted_at: id === "p-gone" ? at(50) : null, default_thread_env_mode: i === 1 ? "worktree" : null, auto_pull: i % 2, favicon_path: i === 0 ? "public/favicon.ico" : null, project_icon_json: icon });
    event("project", id, "project.created", at(i), { projectId: id, title, workspaceRoot: `/x/${id}`, ...spread("d", provider, name, options), scripts: [], createdAt: at(i), updatedAt: at(i) });
    if (id === "p-chosen") event("project", id, "project.meta-updated", at(i + 1), { projectId: id, ...spread("d", provider, name, { codex: { reasoningEffort: "low" } }), updatedAt: at(i + 1) });
  });
  event("project", "p-plain", "project.meta-updated", at(9), { projectId: "p-plain", title: "Plain", updatedAt: at(9) });

  const thread = (id, o = {}) => {
    const made = o.created ?? at(20), p = o.provider ?? "codex", name = o.model === undefined ? "gpt-5.4" : o.model;
    put("projection_threads", { thread_id: id, project_id: o.project ?? "p-plain", title: o.title ?? `Thread ${id}`, model: name ?? "", model_selection_json: "selection" in o ? o.selection : J(model(p, name ?? "gpt-5.4", o.options)), runtime_mode: o.runtime ?? "full-access", interaction_mode: o.mode ?? "default", branch: o.branch ?? null, worktree_path: o.worktree ?? null, latest_turn_id: o.turn ?? null,
      created_at: made, updated_at: o.updated ?? at(40), deleted_at: o.deleted ?? null, archived_at: o.archived ?? null, settled_override: o.settled ?? null, settled_at: o.settledAt ?? null, unsettled_at: o.unsettledAt ?? null, snoozed_until: o.until ?? null, snoozed_at: o.until ? at(39) : null, pinned_at: o.pinned ?? null, pin_order_key: o.pinKey ?? null, active_order_key: o.activeKey ?? null,
      auto_settle_disabled_at: o.kept ?? null, linked_pull_request_json: o.link === undefined ? null : typeof o.link === "string" ? o.link : J(o.link), branch_pull_request_json: o.own ? J(o.own) : null, title_regeneration_request_id: null, title_state_json: null, pending_approval_count: 0, pending_user_input_count: 0, has_actionable_proposed_plan: 0 });
    event("thread", id, "thread.created", made, { threadId: id, projectId: o.project ?? "p-plain", title: o.title ?? "t", ...(name === null ? {} : spread("", p, name, o.options)), ...(level > 11 ? { runtimeMode: "approval-required" } : {}), branch: null, worktreePath: null, createdAt: made, updatedAt: made });
  };
  let m = 0;
  const message = (id, role, text, when, o = {}) => put("projection_thread_messages", { message_id: o.id ?? `m-${++m}`, thread_id: id, turn_id: o.turn ?? null, role, text, is_streaming: o.streaming ?? 0, created_at: when, updated_at: o.updated ?? when, attachments_json: o.files === undefined ? null : typeof o.files === "string" ? o.files : J(o.files), context_json: o.context === undefined ? null : typeof o.context === "string" ? o.context : J(o.context) });
  const turn = (id, t, o = {}) => put("projection_turns", { thread_id: id, turn_id: t, state: o.state ?? "completed", requested_at: o.at ?? at(21), started_at: o.at ?? at(21), completed_at: o.done ?? at(23), checkpoint_turn_count: o.count ?? null, checkpoint_ref: null, checkpoint_status: null, checkpoint_files_json: "[]", pending_message_id: null, assistant_message_id: null });
  const session = (id, provider, o = {}) => { put("projection_thread_sessions", { thread_id: id, status: o.status ?? "ready", provider_name: provider, provider_session_id: `s-${id}`, provider_thread_id: `n-${id}`, active_turn_id: null, last_error: o.error ?? null, updated_at: at(30), runtime_mode: "full-access", provider_instance_id: null });
    put("provider_session_runtime", { thread_id: id, provider_name: provider, adapter_key: provider, runtime_mode: "full-access", status: "stopped", last_seen_at: at(30), resume_cursor_json: J({ threadId: `n-${id}` }), runtime_payload_json: J({ cwd: "/x/p-plain", model: "gpt-5.4" }), provider_instance_id: null }); };

  thread(LONG, { title: "Long talk", turn: "t9", branch: "feature/long", worktree: "/x/wt/long", options: { reasoningEffort: "xhigh", fastMode: false } });
  session(LONG, "codex");
  // Three pages of messages; several of one moment, and a system message that is nobody's.
  for (let i = 0; i < 124; i++) message(LONG, i % 2 ? "assistant" : "user", `Message ${i} — ${i % 7 ? "words" : "Wörter 日本語 \"quoted\" \\ and\n\tlines"}`, at(21, Math.floor(i / 3)), { turn: `t${Math.floor(i / 12)}`, streaming: i === 123 ? 1 : 0, updated: at(21, i) });
  message(LONG, "system", "Not shown", at(22));
  for (let i = 0; i < 10; i++) turn(LONG, `t${i}`, { count: i });
  turn(LONG, null, { state: "pending", done: null });
  thread(UNICODE, { title: "Ünïcödé 日本語 🚀 \"x\" \\", provider: "claudeAgent", model: "claude-opus-4-6", project: "p-claude", options: { effort: "max" }, runtime: "approval-required", mode: "plan", branch: "  spaced  ", pinned: at(35), pinKey: " a0 ", activeKey: "b1" });
  session(UNICODE, "claudeAgent", { status: "error", error: "Verbindung verloren — 失敗" });
  message(UNICODE, "user", "see the picture 🖼 [x](t3-citation://v1/%7B%22text%22%3A%22quoted%22%7D)", at(25), { files: [{ type: "image", id: "att-1", name: "Bild ü.png", mimeType: "image/png", sizeBytes: 1234 }], context: { version: 1, records: [{ version: 1, contextId: "c1", label: "a.ts", kind: "mention", path: "src/ü/a.ts" }, { nonsense: true }] } });
  message(UNICODE, "assistant", "", at(26), { files: "{not json" });
  message(UNICODE, "assistant", "Fertig ✅", at(27), { files: "[{\"type\":\"image\"}]", context: "{\"version\":2}" });
  thread("t-empty", { title: "   ", model: null, selection: null, runtime: "whatever", mode: "chat", branch: " ", worktree: " " });
  thread("t-nomodel", { selection: J({ provider: "codex" }) });
  thread("t-notjson", { selection: level < 26 ? null : "{\"instanceId\":\"codex\"}" });
  thread("t-odd-options", { options: { effort: 5, on: true, off: false, blank: " ", s: "x" } });
  thread("t-archived", { archived: at(45), title: "Archived" }); message("t-archived", "user", "old", at(24));
  thread("t-deleted", { deleted: at(46) }); message("t-deleted", "user", "gone", at(24));
  thread("t-active", { settled: "active", unsettledAt: at(38), kept: at(37) });
  thread("t-odd-override", { settled: "maybe", settledAt: "soon" });
  thread("t-snoozed", { until: "2099-01-01T00:00:00.000Z" });
  thread("t-dates", { created: "not a date", updated: "2026-08-20 08:41:00" }); message("t-dates", "user", "when?", "also not a date", { updated: at(24) });
  thread("t-dates-2", { created: "2026-08-20T10:20:00.123456+02:00", updated: "later" });
  // Settled by the server, which wrote down its own clock (46).
  thread("t-auto", { settled: "settled", settledAt: at(300) }); message("t-auto", "user", "last words", at(31)); turn("t-auto", "ta", { at: at(31), done: at(33) });
  event("thread", "t-auto", "thread.settled", at(300), { threadId: "t-auto", settledAt: at(300) }, { actor: "server", command: "server:auto-settle:t-auto:1" });
  thread("t-auto-quiet", { settled: "settled", settledAt: at(300, 5) });
  event("thread", "t-auto-quiet", "thread.settled", at(300, 5), { threadId: "t-auto-quiet", settledAt: at(300, 5) }, { actor: "server", command: "server:auto-settle:t-auto-quiet:1" });
  // Settled by the dozen by a client (66), with all kinds of last activity.
  for (let i = 0; i < 14; i++) {
    const id = `t-sweep-${String(i).padStart(2, "0")}`, when = at(400, i * 40), step = (type, minute, o) => event("thread", id, type, at(minute), { threadId: id, ...o }, { actor: "provider" });
    thread(id, { settled: "settled", settledAt: when });
    if (i % 3 !== 2) message(id, "user", "go", at(60 + i));
    if (i > 2) { step("thread.turn-start-requested", 100 + i, { messageId: "x", createdAt: at(100 + i) }); step("thread.session-set", 101 + i, { session: { status: "running", activeTurnId: "u1", updatedAt: at(101 + i) } }); }
    if (i > 4) step("thread.message-sent", 110 + i, { messageId: "y", turnId: "u1", role: "assistant", streaming: i % 2 === 0, createdAt: at(110 + i), updatedAt: at(112 + i) });
    if (i === 6) step("thread.turn-interrupt-requested", 120, { turnId: "u1", createdAt: at(120) });
    if (i > 7) step("thread.turn-diff-completed", 130 + i, { turnId: "u1", checkpointTurnCount: i % 2, completedAt: at(130 + i) });
    if (i === 9 || i === 10) step("thread.reverted", 150, { turnCount: 0 });
    if (i > 10) step("thread.session-set", 160 + i, { session: { status: ["ready", "error", "interrupted"][i - 11], activeTurnId: null, updatedAt: i === 13 ? "?" : at(159 + i) } });
    event("thread", id, "thread.settled", when, { threadId: id, settledAt: when }, { meta: { origin: { appVersion: "0.0.36" } } });
  }
  // Pull requests, spelled in many ways (42, 50, 64).
  const pull = (repository, number, url) => ({ projectId: "p-plain", repository, number, url });
  thread("t-pr", { link: pull("Acme/Widgets", 7, "https://github.com/Acme/Widgets/pull/7"), own: pull("acme/widgets", 8, "https://github.com/acme/widgets/pull/8") });
  thread("t-pr-port", { link: pull("team/sub/app", 12, "https://git.example.invalid:8443/team/sub/app/-/merge_requests/12") });
  thread("t-pr-ssh", { link: pull(" Acme/Über ", 3, "https://GitHub.com/Acme/%C3%9Cber/pull/3/files#x") });
  for (const [i, link] of ["null", "{broken", "[]", J(pull("a/b", 0, "https://github.com/a/b/pull/0")), J(pull("a/b", 1.5, "https://github.com/a/b/pull/1")), J(pull(" ", 1, "https://github.com/a/b/pull/1")), J({ repository: "a/b", number: 1, url: "not a url" })].entries()) thread(`t-pr-odd-${i}`, { link });
  if (level >= 50) for (const [id, host, repository, number, url, source] of [["t-pr", "github.com", "acme/widgets", 7, "https://github.com/Acme/Widgets/pull/7", "manual"], ["t-pr", "github.com", "acme/other", 9, "https://github.com/acme/other/pull/9", "agent"], ["t-pr-port", "git.example.invalid:8443", "team/sub/app", 12, "https://git.example.invalid:8443/team/sub/app/-/merge_requests/12", "created"]])
    put("projection_thread_pull_requests", { thread_id: id, host, repository, number, url, source, linked_at: at(36), snapshot_json: number === 9 ? J({ state: "open", title: "Ünder", headBranch: "x", baseBranch: "main", isDraft: false, updatedAt: null, syncedAt: at(36) }) : null, stack_json: null });
  // Questions and approvals: open, answered, failed, twice, without an id (24, 25).
  thread("t-asks", { turn: "q2" }); let a = 0;
  const activity = (kind, payload, minute, o = {}) => put("projection_thread_activities", { activity_id: `a-${String(++a).padStart(2, "0")}`, thread_id: "t-asks", turn_id: "q1", tone: "info", kind, summary: kind, payload_json: J(payload), created_at: at(minute), sequence: a, ...o });
  for (const r of ["r-open", "r-yes", "r-odd", "r-stale", "r-event", "r-failed"]) { activity("approval.requested", { requestId: r, requestKind: "command" }, 26); activity("approval.requested", { requestId: r }, 27); }
  activity("approval.requested", { detail: "no id" }, 27);
  activity("approval.resolved", { requestId: "r-yes", decision: "accept" }, 28); activity("approval.resolved", { requestId: "r-odd", decision: "perhaps" }, 28); activity("approval.resolved", { requestId: "r-nobody", decision: "accept" }, 28);
  activity("provider.approval.respond.failed", { requestId: "r-stale", detail: "Stale pending approval request r-stale" }, 29); activity("provider.approval.respond.failed", { requestId: "r-failed", detail: "socket closed" }, 29);
  event("thread", "t-asks", "thread.approval-response-requested", at(29), { threadId: "t-asks", requestId: "r-event", decision: "decline" });
  for (const r of ["q-open", "q-done", "q-stale", "q-failed"]) activity("user-input.requested", { requestId: r }, 26);
  activity("user-input.resolved", { requestId: "q-done" }, 28); activity("provider.user-input.respond.failed", { requestId: "q-stale", detail: "Unknown pending user-input request" }, 28); activity("provider.user-input.respond.failed", { requestId: "q-failed", detail: "timeout" }, 28);
  put("projection_pending_approvals", { request_id: "r-open", thread_id: "t-asks", turn_id: "q1", status: "pending", decision: null, created_at: at(26), resolved_at: null });
  put("projection_pending_approvals", { request_id: "r-invented", thread_id: "t-asks", turn_id: null, status: "pending", decision: null, created_at: at(26), resolved_at: null });
  put("projection_thread_proposed_plans", { plan_id: "plan-1", thread_id: "t-asks", turn_id: "q1", plan_markdown: "# Plan ü", created_at: at(26), updated_at: at(26), implemented_at: at(27), implementation_thread_id: LONG });
  put("projection_thread_proposed_plans", { plan_id: "plan-2", thread_id: "t-asks", turn_id: "q2", plan_markdown: "# Next", created_at: at(28), updated_at: at(28), implemented_at: null, implementation_thread_id: null });
  event("thread", "t-pr", "thread.meta-updated", at(25), { threadId: "t-pr", ...spread("", "claudeAgent", "claude-sonnet-4-6", { claudeAgent: { effort: "high" }, codex: { reasoningEffort: "low" } }), updatedAt: at(25) });
  event("thread", "t-pr", "thread.turn-start-requested", at(25), { threadId: "t-pr", messageId: "m", ...(level < 16 ? { model: "claude-x", modelOptions: { codex: { fastMode: true } } } : {}), createdAt: at(25) });
  // A thread this generation's projections know nothing of.
  message("t-nobody", "user", "orphan", at(25)); 
  put("projection_state", { projector: "projection.threads", last_applied_sequence: n, updated_at: at(60) });
  put("orchestration_command_receipts", { command_id: "c-1", aggregate_kind: "thread", aggregate_id: LONG, accepted_at: at(20), result_sequence: 3, status: "accepted", error: null });
  put("orchestration_command_receipts", { command_id: "c-2", aggregate_kind: "thread", aggregate_id: LONG, accepted_at: at(20), result_sequence: 3, status: "rejected", error: "Nein — 否" });
  put("checkpoint_diff_blobs", { thread_id: LONG, from_turn_count: 0, to_turn_count: 1, diff: "diff --git ü", created_at: at(22) });
  put("auth_sessions", { session_id: "as-1", subject: "owner", role: "owner", scopes: J(["orchestration:read"]), method: "browser-session-cookie", issued_at: at(), expires_at: "2099-01-01T00:00:00.000Z", client_label: "Müller", client_device_type: "desktop" });
  put("auth_pairing_links", { id: "al-1", credential: "ABCDEFGHJKLM", role: "client", scopes: J(["orchestration:read"]), method: "one-time-token", subject: "s", created_at: at(), expires_at: "2099-01-01T00:00:00.000Z" });
  if (has("orchestration_events", "application_event_version")) {
    // What a preview or a first start of this generation left: threads of today's kind with a link of the old kind (64).
    for (const [id, link] of [["v2-link", pull("Acme/Widgets", 21, "https://github.com/Acme/Widgets/pull/21")], ["v2-none", null], ["v2-port", pull("a/b", 4, "https://git.example.invalid:3000/a/b/pulls/4")]]) {
      const payload = J({ createdBy: "user", creationSource: "web", runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null, activeProviderThreadId: null, forkedFrom: null, archivedAt: null, deletedAt: null, id, projectId: "p-plain", title: id, modelSelection: { instanceId: "codex", model: "gpt-5.4" }, providerInstanceId: "codex", createdAt: at(50), updatedAt: at(51), settledOverride: null, linkedPullRequest: link, lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: id } });
      put("orchestration_v2_projection_threads", { thread_id: id, project_id: "p-plain", title: id, default_provider: "codex", runtime_mode: "full-access", interaction_mode: "default", created_at: at(50), updated_at: at(51), payload_json: payload, provider_instance_id: "codex" });
      put("orchestration_events", { event_id: `v2-${id}`, aggregate_kind: "thread", stream_id: id, stream_version: 0, event_type: "thread.created", occurred_at: at(50), actor_kind: "system", payload_json: payload, metadata_json: "{}", application_event_version: 2 });
    }
  }
  if (bad === "project") put("projection_projects", { project_id: "p-bad", title: "x", workspace_root: "/x/bad", default_model_selection_json: "{oops", default_model: "m", scripts_json: "[]", created_at: at(), updated_at: at() });
  if (bad === "scripts") put("projection_projects", { project_id: "p-bad", title: "x", workspace_root: "/x/bad", scripts_json: "[oops", created_at: at(), updated_at: at() });
  if (bad === "event") event("thread", "t-pr", "thread.created", at(26), "{oops");
  if (bad === "link") db.prepare("update orchestration_v2_projection_threads set payload_json = json_set(payload_json, '$.linkedPullRequest.number', 0) where thread_id = 'v2-link'").run();
}
