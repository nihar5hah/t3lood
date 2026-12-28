// A stand-in for transcribe.cpp 0.2 without a model: everything about devices, defaults and sizes is the real
// library's, which this one re-exports; models, sessions, streams and speech scores are made up from the samples.
// What it writes down tells the parameters and samples it was given, so two servers that agree called it alike.
// The file `mode` beside the library says how it behaves (words): stream long vocab translate cpuonly discrete, max=MS, toolong=SAMPLES,
// and what fails: noload norun nofeed novad nobegin nofinalize, each also as -gpu for only the models not on the processor.
#include <dlfcn.h>
#include <libgen.h>
#include <math.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
typedef struct { uint64_t size; int32_t rate; int n_languages; const char **languages; int stamps; bool detect, translate, streaming, spec; int64_t max_ms; int n_targets; const char **targets; } Caps;
typedef struct { uint64_t size; int backend; void *device; bool no_mmap, meta; } LoadParams;
typedef struct { uint64_t size; int threads, kv; int32_t ctx; } SessionParams;
typedef struct { uint64_t size; int task, stamps, pnc, itn, diarize; const char *language, *target; bool keep; void *family; int32_t spec; const char **words; int32_t n_words; const char *prompt, *prefix; int style; } RunParams;
typedef struct { uint64_t size; void *family; int commit; uint32_t stable; } StreamParams;
typedef struct { uint64_t size; bool changed, final; int32_t revision; int64_t received, committed, buffered; bool committed_changed, tentative_changed; } Update;
typedef struct { uint64_t size; const char *full; uint64_t n_full; const char *committed; uint64_t n_committed; const char *tentative; uint64_t n_tentative; uint64_t raw; } Text;
typedef struct { uint64_t size; int32_t rate, frame; } VadInfo;
typedef struct { uint64_t size; int32_t n; int64_t first; int32_t segments; } VadResult;
typedef struct { bool gpu; char name[200]; } Model;
typedef struct { Model *m; int threads; char *text; char *done, *open; int state, revision; long n; uint64_t h; char head[600]; float part[512]; int have; int64_t first, frames; float probs[200000]; int n_probs; } Session;
static char dir[1000];
__attribute__((constructor)) static void where(void) { Dl_info i; dladdr((void *)where, &i); snprintf(dir, sizeof dir, "%s", i.dli_fname); snprintf(dir, sizeof dir, "%s", dirname(strdup(dir))); }
static bool word(const char *w, long *value) {
  char p[1100], s[1000]; snprintf(p, sizeof p, "%s/mode", dir); FILE *f = fopen(p, "r"); if (!f) return false;
  size_t n = fread(s, 1, sizeof s - 1, f); fclose(f); s[n] = 0; size_t k = strlen(w);
  for (char *t = strtok(s, " \n"); t; t = strtok(NULL, " \n")) { if (!strcmp(t, w)) return true; if (value && !strncmp(t, w, k) && t[k] == '=') { *value = atol(t + k + 1); return true; } }
  return false;
}
static bool fails(const char *w, Model *m) { char g[60]; snprintf(g, sizeof g, "%s-gpu", w); return word(w, NULL) || (m->gpu && word(g, NULL)); }
static void *real(const char *name) { static void *h; if (!h) { char p[1100]; snprintf(p, sizeof p, "%s/real/libtranscribe."
#ifdef __APPLE__
  "dylib"
#else
  "so"
#endif
  , dir); h = dlopen(p, RTLD_NOW | RTLD_LOCAL); } return dlsym(h, name); }
int transcribe_init_backends(const char *d) { char p[1100]; snprintf(p, sizeof p, "%s/real", dir); return ((int (*)(const char *))real("transcribe_init_backends"))(p); }

int transcribe_model_load_file(const char *path, const LoadParams *p, Model **out) {
  Model *m = calloc(1, sizeof *m); snprintf(m->name, sizeof m->name, "%s", strrchr(path, '/') ? strrchr(path, '/') + 1 : path); m->gpu = p->backend != 1 && !word("cpuonly", NULL);
  *out = NULL; if (access(path, R_OK)) return 3; if (!strstr(path, "silero") && fails("noload", m)) return 8; if (strstr(path, "silero") && fails("novadload", m)) return 4; long ms = 0; if (word("slowload", &ms)) usleep(ms * 1000); *out = m; return 0;
}
void transcribe_model_free(Model *m) { free(m); }
const char *transcribe_model_arch_string(Model *m) { return "fake"; }
const char *transcribe_model_variant_string(Model *m) { return m->name; }
const char *transcribe_model_backend(Model *m) { return m->gpu ? "metal" : "cpu"; }
typedef struct { uint64_t size; const char *name, *about, *kind, *id; uint64_t total, free; int type; const char *uuid; } Device;
int transcribe_device_get_info(void *d, Device *i) { int r = ((int (*)(void *, Device *))real("transcribe_device_get_info"))(d, i); if (i->type == 2 && word("discrete", NULL)) i->type = 1; return r; }
void *transcribe_model_device(Model *m) {
  int n = ((int (*)(void))real("transcribe_device_count"))(); void *d = NULL;
  for (int k = 0; k < n; k++) { void *x = ((void *(*)(int))real("transcribe_device_get"))(k); Device i; ((void (*)(Device *))real("transcribe_device_info_init"))(&i); if (((int (*)(void *, Device *))real("transcribe_device_get_info"))(x, &i) == 0 && (i.type == 0) == !m->gpu) d = d ? d : x; }
  return d;
}
uint32_t transcribe_model_roles(Model *m) { return strstr(m->name, "silero") ? 8 : 1; }
bool transcribe_model_supports(Model *m, int f) { return (f == 2 && word("long", NULL)) || (f == 7 && word("vocab", NULL)) || f == 3; }
bool transcribe_model_accepts_ext_kind(Model *m, int slot, uint32_t kind) { return slot == 1 && kind == 1396853584 && word("discrete", NULL); }
int transcribe_model_get_capabilities(Model *m, Caps *c) {
  static const char *l[] = {"en", "de", "zh", "pt"}; long ms = 0; word("max", &ms);
  c->rate = 16000; c->n_languages = 4; c->languages = l; c->stamps = 0; c->detect = true; c->translate = word("translate", NULL); c->streaming = word("stream", NULL); c->spec = false; c->max_ms = ms; c->n_targets = 0; c->targets = NULL; return 0;
}
int transcribe_session_init(Model *m, const SessionParams *p, Session **out) { Session *s = calloc(1, sizeof *s); s->m = m; s->threads = p->threads; s->text = strdup(""); s->done = strdup(""); s->open = strdup(""); snprintf(s->head, sizeof s->head, "th=%d kv=%d ctx=%d", p->threads, p->kv, p->ctx); *out = s; return 0; }
void transcribe_session_free(Session *s) { if (s) { free(s->text); free(s->done); free(s->open); free(s); } }
void transcribe_close(Session *s) { transcribe_session_free(s); }
void transcribe_set_abort_callback(Session *s, void *f, void *u) {}
int transcribe_session_get_limits(Session *s, void *l) { return 0; }
bool transcribe_was_aborted(Session *s) { return false; }
bool transcribe_was_truncated(Session *s) { return false; }
static uint64_t mix(uint64_t h, const float *x, int n) { for (int i = 0; i < n; i++) { uint32_t b; memcpy(&b, x + i, 4); h = (h ^ b) * 1099511628211ull; } return h; }
static void tell(char *b, size_t n, const RunParams *r) {
  size_t k = snprintf(b, n, "task=%d/%d/%d/%d/%d lang=%s to=%s keep=%d spec=%d style=%d words=", r->task, r->stamps, r->pnc, r->itn, r->diarize, r->language ? r->language : "-", r->target ? r->target : "-", r->keep, r->spec, r->style);
  for (int i = 0; i < r->n_words && k < n; i++) k += snprintf(b + k, n - k, "%s%s", i ? "|" : "", r->words[i]);
}
int transcribe_run(Session *s, const float *x, int n, const RunParams *r) {
  long most = 0, ms = 0; if (word("slowrun", &ms)) usleep(ms * 1000); if (word("toolong", &most) && n > most) return 17; if (fails("norun", s->m)) return 8;
  char b[2000], p[1500]; tell(p, sizeof p, r); snprintf(b, sizeof b, " Um, tea three code n=%d h=%llx %s %s uh ", n, mix(14695981039346656037ull, x, n), s->head, p); free(s->text); s->text = strdup(b);
  // The file `heard` beside the library, when there is one, is what was said.
  char q[1100]; snprintf(q, sizeof q, "%s/heard", dir); FILE *f = fopen(q, "r"); if (f) { static char t[100000]; t[fread(t, 1, sizeof t - 1, f)] = 0; fclose(f); free(s->text); s->text = strdup(t); } return 0;
}
const char *transcribe_full_text(Session *s) { return s->text; }
const char *transcribe_raw_text(Session *s) { return s->text; }
const char *transcribe_detected_language(Session *s) { return "en"; }
int transcribe_returned_timestamp_kind(Session *s) { return 0; }
int transcribe_n_segments(Session *s) { return 0; }
int transcribe_n_words(Session *s) { return 0; }
int transcribe_n_tokens(Session *s) { return 0; }
int transcribe_n_speaker_segments(Session *s) { return 0; }
int transcribe_get_timings(Session *s, void *t) { return 0; }

int transcribe_stream_begin(Session *s, const RunParams *r, const StreamParams *p) {
  if (fails("nobegin", s->m)) return 8; char b[1500]; tell(b, sizeof b, r); int *e = p->family; free(s->done); asprintf(&s->done, " Um tea three code %s commit=%d/%u ext=%u/%d/%d/%d %s", b, p->commit, p->stable, e ? e[2] : 0, e ? e[4] : 0, e ? e[5] : 0, e ? e[6] : 0, s->head); free(s->open); s->open = strdup(""); s->state = 1; s->n = 0; s->h = 14695981039346656037ull; s->revision = 0; return 0;
}
static void put(char **t, const char *more) { char *o; asprintf(&o, "%s%s", *t, more); free(*t); *t = o; }
int transcribe_stream_feed(Session *s, const float *x, int n, Update *u) {
  long after = 0; if ((word("nofeed", &after) || (s->m->gpu && word("nofeed-gpu", &after))) && s->n + n > after) { s->state = 3; return 8; }
  long was = s->n / 8000; s->h = mix(s->h, x, n); s->n += n; long is = s->n / 8000; u->changed = is != was; u->committed_changed = is != was && is > 1; u->tentative_changed = is != was;
  if (is != was) { put(&s->done, s->open); char w[60]; snprintf(w, sizeof w, " w%ld:%llx", is, s->h); free(s->open); s->open = strdup(w); s->revision++; }
  u->revision = s->revision; return 0;
}
int transcribe_stream_finalize(Session *s, Update *u) { if (fails("nofinalize", s->m)) return 8; put(&s->done, s->open); free(s->open); s->open = strdup(""); char w[80]; snprintf(w, sizeof w, " end n=%ld h=%llx", s->n, s->h); put(&s->done, w); s->state = 2; s->revision++; u->changed = u->final = u->committed_changed = true; u->revision = s->revision; return 0; }
void transcribe_stream_reset(Session *s) { s->state = 0; }
int transcribe_stream_get_state(Session *s) { return s->state; }
int transcribe_stream_revision(Session *s) { return s->revision; }
int transcribe_stream_last_status(Session *s) { return s->state == 3 ? 8 : 0; }
int transcribe_stream_get_text(Session *s, Text *t) { free(s->text); asprintf(&s->text, "%s%s", s->done, s->open); t->full = s->text; t->n_full = strlen(s->text); t->committed = s->done; t->n_committed = strlen(s->done); t->tentative = s->open; t->n_tentative = strlen(s->open); t->raw = 0; return 0; }

int transcribe_vad_get_info(Model *m, VadInfo *i) { i->rate = 16000; i->frame = word("oddvad", NULL) ? 256 : 512; return 0; }
int transcribe_vad_session_init(Model *m, const void *p, Session **out) { Session *s = calloc(1, sizeof *s); s->m = m; s->text = strdup(""); s->done = strdup(""); s->open = strdup(""); *out = s; return 0; }
void transcribe_vad_session_free(Session *s) { transcribe_session_free(s); }
void transcribe_vad_set_abort_callback(Session *s, void *f, void *u) {}
static void frame(Session *s) { double e = 0; for (int i = 0; i < 512; i++) e += s->part[i] * s->part[i]; s->probs[s->n_probs++] = sqrt(e / 512) > 0.01 ? 0.93f : 0.02f; s->frames++; s->have = 0; }
int transcribe_vad_stream_feed(Session *s, const float *x, int n) { long after = 0; s->n_probs = 0; s->first = s->frames; if (word("novad", &after) && (s->frames * 512 + n) > after) return 8; for (int i = 0; i < n; i++) { s->part[s->have++] = x[i]; if (s->have == 512) frame(s); } return 0; }
int transcribe_vad_stream_flush(Session *s) { s->n_probs = 0; s->first = s->frames; if (s->have) { while (s->have < 512) s->part[s->have++] = 0; frame(s); } return 0; }
void transcribe_vad_stream_reset(Session *s) { s->have = 0; s->frames = s->first = 0; s->n_probs = 0; }
int transcribe_vad_get_result(Session *s, VadResult *r) { r->n = s->n_probs; r->first = s->first; r->segments = 0; return 0; }
const float *transcribe_vad_probs(Session *s) { return s->probs; }
int transcribe_vad_get_timings(Session *s, void *t) { return 0; }
