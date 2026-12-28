// A stand-in for audio.cpp without a model: it speaks tones made from the text and the options it is given, and times words by counting them.
// Every call that carries something is written to the file `log` beside the library, so two servers that agree called it alike.
// DIR/say says how it behaves (words): offline (no streaming), mute (no speech), noload nogpu nosession norun noread noalign fewwords crash named stereo loud
// silent, rate=R, slow=MS, breaks=N (fails at the Nth event), without=CODEPOINT, most=SYMBOLS, abi=N, nolang, aligndie.
#include <dlfcn.h>
#include <libgen.h>
#include <math.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
typedef struct { char name[300]; int align; } Model;
typedef struct { const char *backend; int device, threads; } Config;
typedef struct { char *text, *language; char options[2000]; float *audio; size_t frames; int rate, channels; uint64_t heard; } Request;
typedef struct { Model *m; int align, streaming, events; char *text; uint64_t seed; size_t at; } Session;
typedef struct { float *samples; size_t frames; int rate, channels; int named; int words; char (*word)[60]; int64_t *from; } Result;
static char dir[1000], error[600];
__attribute__((constructor)) static void where(void) { Dl_info i; dladdr((void *)where, &i); snprintf(dir, sizeof dir, "%s", dirname(strdup(i.dli_fname))); }
static int word(const char *w, long *value) {
  char s[1000]; FILE *f = fopen(DIR "/say", "r"); if (!f) return 0;
  size_t n = fread(s, 1, sizeof s - 1, f); fclose(f); s[n] = 0; size_t k = strlen(w);
  for (char *t = strtok(s, " \n"); t; t = strtok(NULL, " \n")) { if (!strcmp(t, w)) return 1; if (value && !strncmp(t, w, k) && t[k] == '=') { *value = atol(t + k + 1); return 1; } }
  return 0;
}
static void note(const char *f, ...) {
  char p[1100], b[9000]; va_list a; va_start(a, f); int n = vsnprintf(b, sizeof b - 1, f, a); va_end(a); if (n > (int)sizeof b - 2) n = sizeof b - 2; b[n] = '\n';
  snprintf(p, sizeof p, "%s/log", dir); FILE *o = fopen(p, "a"); if (o) { fwrite(b, 1, n + 1, o); fclose(o); }
}
static int fail(int code, const char *f, ...) { va_list a; va_start(a, f); vsnprintf(error, sizeof error, f, a); va_end(a); return code; }
static uint64_t mix(uint64_t h, const void *p, size_t n) { const unsigned char *b = p; for (size_t i = 0; i < n; i++) h = (h ^ b[i]) * 1099511628211ull; return h; }
uint32_t audiocpp_abi_version(void) { long v = 0; word("abi", &v); return (uint32_t)v << 16; }
const char *audiocpp_build_version(void) { return "stand-in"; }
const char *audiocpp_last_error(void) { return error; }
const char *audiocpp_status_string(int s) { return s == 2 ? "not found" : s == 3 ? "unsupported" : "internal"; }
int audiocpp_registry_create(const char *path, void **out) { *out = calloc(1, 8); return path ? 1 : 0; }
void audiocpp_registry_free(void *r) { free(r); }
int audiocpp_model_load(void *r, const char *path, void *a, void *b, Model **out) {
  char *base = strrchr(path, '/'); base = base ? base + 1 : (char *)path; int align = strstr(base, "aligner") != NULL; const char *data = getenv("AUDIOCPP_ESPEAK_DATA"), *cache = getenv("AUDIOCPP_ESPEAK_CACHE"); char *slash = data ? strrchr(data, '/') : NULL;
  note("%s load %s %d %d espeak=%s cache=%s", align ? "time" : "say", base, a != NULL, b != NULL, slash ? slash + 1 : "-", cache && strstr(cache, "/speech/cache") ? "yes" : "-");
  long ms = 0; if (word("slowload", &ms)) usleep(ms * 1000); *out = NULL; if (access(path, R_OK)) return fail(2, "no file"); if (word(align ? "noalignload" : "noload", NULL)) return fail(8, "bad model");
  Model *m = calloc(1, sizeof *m); snprintf(m->name, sizeof m->name, "%s", base); m->align = align; *out = m; return 0;
}
void audiocpp_model_free(Model *m) { note("%s model free", m->align ? "time" : "say"); free(m); }
const char *audiocpp_model_family(Model *m) { return "stand-in"; }
int audiocpp_model_supports(Model *m, const char *task, const char *mode) {
  if (!strcmp(task, "align")) return m->align && !strcmp(mode, "offline"); if (m->align || strcmp(task, "tts") || word("mute", NULL)) return 0;
  return strcmp(mode, "streaming") ? 1 : !word("offline", NULL);
}
static const char *tongues[] = {"en-us", "en-gb", "es", "", "fr-fr", "pt-br", "zh"};
size_t audiocpp_model_language_count(Model *m) { return word("nolang", NULL) ? 0 : 8; }
int audiocpp_model_language(Model *m, size_t i, const char **out) { if (i > 6) return 1; *out = tongues[i]; return 0; }
int audiocpp_session_create(Model *m, const char *task, const char *mode, const Config *c, void *x, Session **out) {
  note("%s session %s %s %s %d %d %d", m->align ? "time" : "say", task, mode, c->backend, c->device, c->threads, x != NULL); *out = NULL;
  if (word("nosession", NULL) || (word("nogpu", NULL) && strcmp(c->backend, "cpu"))) return fail(3, "no device");
  Session *s = calloc(1, sizeof *s); s->m = m; s->align = m->align; s->streaming = !strcmp(mode, "streaming"); *out = s; return 0;
}
void audiocpp_session_free(Session *s) { free(s->text); free(s); }
Request *audiocpp_request_create(void) { return calloc(1, sizeof(Request)); }
void audiocpp_request_free(Request *r) { free(r->text); free(r->language); free(r); }
int audiocpp_request_set_text(Request *r, const char *t, const char *l) { r->text = strdup(t); r->language = l ? strdup(l) : NULL; return 0; }
int audiocpp_request_set_option(Request *r, const char *k, const char *v) { size_t n = strlen(r->options); char *s = !strcmp(k, "voice_embedding_file") ? strrchr(v, '/') + 1 : (char *)v; snprintf(r->options + n, sizeof r->options - n, "%s=%s;", k, s); return word("nooption", NULL) ? fail(4, "no option %s", k) : 0; }
static int hear(Request *r, float *x, size_t frames, int rate, int channels) { r->frames = frames; r->rate = rate; r->channels = channels; r->heard = mix(14695981039346656037ull, x, frames * channels * 4); return 0; }
int audiocpp_request_set_audio(Request *r, float *x, size_t f, int rate, int c) { return hear(r, x, f, rate, c); }
int audiocpp_request_set_voice_audio(Request *r, float *x, size_t f, int rate, int c) { return hear(r, x, f, rate, c); }
static uint64_t tell(Request *r, const char *who) {
  char b[8000]; snprintf(b, sizeof b, "text=%s language=%s options=%s audio=%zu/%d/%d/%llx", r->text, r->language ? r->language : "-", r->options, r->frames, r->rate, r->channels, (unsigned long long)r->heard); note("%s ask %s", who, b); return mix(7, b, strlen(b));
}
static int refuse(const char *t) {
  long n = 0; if (word("norun", NULL)) return fail(8, "no run"); if (word("crash", NULL)) abort();
  if (word("without", &n)) { int k = n < 0x80 ? 1 : n < 0x800 ? 2 : n < 0x10000 ? 3 : 4; char u[5] = {0}; if (k == 1) u[0] = n; else { for (int i = k - 1; i > 0; i--, n >>= 6) u[i] = 0x80 | (n & 63); u[0] = (0xf00 >> k) | n; } long c = 0; word("without", &c); if (strstr(t, u)) return fail(4, "the indexer has no entry for codepoint %ld here", c); }
  if (word("most", &n) && (long)strlen(t) > n) return fail(4, "input exceeds %ld symbols", n);
  return 0;
}
// 30 ms a byte: a tone by the byte, louder and louder, from the seed on.
static Result *speak(const char *t, size_t from, size_t to, uint64_t seed) {
  Result *r = calloc(1, sizeof *r); long rate = 24000, ms = 0; word("rate", &rate); if (word("slow", &ms)) usleep(ms * 1000);
  r->rate = rate; r->channels = word("stereo", NULL) ? 2 : 1; r->named = word("named", NULL); size_t per = rate * 3 / 100; double loud = word("loud", NULL) ? 2.5 : 0.7;
  r->frames = word("silent", NULL) ? 0 : (to - from) * per; r->samples = calloc(r->frames * r->channels + 1, 4);
  for (size_t i = 0; i < r->frames; i++) { size_t at = from + i / per; double f = 90 + 7 * ((unsigned char)t[at] + seed % 17); for (int c = 0; c < r->channels; c++) r->samples[i * r->channels + c] = t[at] == ' ' ? 0 : (float)(loud * sin(2 * M_PI * f * (c + 1) * (double)(i % per) / rate) * ((i % 97) / 96.0)); }
  return r;
}
int audiocpp_session_run(Session *s, Request *q, Result **out) {
  *out = NULL; uint64_t seed = tell(q, s->align ? "time" : "say"); int no;
  if (!s->align) { if ((no = refuse(q->text))) return no; *out = speak(q->text, 0, strlen(q->text), seed); return 0; }
  if (word("aligndie", NULL)) abort(); if (word("noalign", NULL)) return fail(8, "no alignment");
  Result *r = calloc(1, sizeof *r); int n = 0; char *t = strdup(q->text); for (char *w = strtok(t, " "); w; w = strtok(NULL, " ")) n++; free(t); r->words = word("fewwords", NULL) ? n - 1 : n; r->from = calloc(n + 1, 8); for (int i = 0; i <= n; i++) r->from[i] = q->frames * i / (n + 1) + (q->heard >> (i % 40)) % 50; *out = r; return 0;
}
void audiocpp_result_free(Result *r) { free(r->samples); free(r->from); free(r); }
int audiocpp_stream_start(Session *s, Request *q) { s->seed = tell(q, "say"); s->at = 0; s->events = 0; free(s->text); s->text = strdup(q->text); return word("nostart", NULL) ? fail(8, "no start") : 0; }
int audiocpp_stream_next_event(Session *s, Result **out) {
  *out = NULL; int no; long n = 0; if (s->at == 0 && (no = refuse(s->text))) return no; if (word("breaks", &n) && ++s->events >= n) return fail(8, "broke");
  size_t all = strlen(s->text); if (s->at >= all) return 0; size_t to = s->at + 23 < all ? s->at + 23 : all; *out = speak(s->text, s->at, to, s->seed); s->at = to; return 0;
}
int audiocpp_stream_reset(Session *s) { note("say reset"); s->at = 0; return 0; }
void audiocpp_event_free(Result *r) { audiocpp_result_free(r); }
Result *audiocpp_event_as_result(Result *r) { return r; }
size_t audiocpp_result_named_audio_count(Result *r) { return r->named; }
int audiocpp_result_audio(Result *r, float **x, size_t *f, int *rate, int *c) { if (word("noread", NULL)) return fail(8, "no audio"); if (r->named) return fail(8, "named"); *x = r->samples; *f = r->frames; *rate = r->rate; *c = r->channels; return 0; }
int audiocpp_result_named_audio(Result *r, size_t i, const char **name, float **x, size_t *f, int *rate, int *c) { *name = "chunk"; *x = r->samples; *f = r->frames; *rate = r->rate; *c = r->channels; return i ? 1 : 0; }
size_t audiocpp_result_word_count(Result *r) { return r->words; }
int audiocpp_result_word(Result *r, size_t i, const char **w, int64_t *from, int64_t *to, float *score) { *w = "w"; *from = r->from[i]; *to = r->from[i + 1]; *score = 0.5; return 0; }
