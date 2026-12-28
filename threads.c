// Blood's runtime starts at most 16 threads for each processor `sysconf` names, 256 at least, and no more than a quarter of
// the processes the user may have. A job that waits keeps its thread, and with none left the whole server stands still.
// So on a Mac this program's own two calls answer for 64 processors and any number of processes, which makes 1022 threads
// (macOS stops one at `kern.num_taskthreads`, 6144 where this was written). BLOOD_THREADS keeps those that work at once at one for each real processor.
// Linux has no such call for the number: there the runtime counts the processors the kernel lets it use.
// Without this file the server still runs: `t3.jobs.share` divides whatever the runtime offers.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/resource.h>
#include <unistd.h>

static long (*real_sysconf)(int);
static int (*real_getrlimit)(int, struct rlimit *);

__attribute__((constructor)) static void begin(void) {
    char n[24];
    real_sysconf = (long (*)(int))dlsym(RTLD_NEXT, "sysconf");
    real_getrlimit = (int (*)(int, struct rlimit *))dlsym(RTLD_NEXT, "getrlimit");
    snprintf(n, sizeof n, "%ld", real_sysconf(_SC_NPROCESSORS_ONLN));
    setenv("BLOOD_THREADS", n, 1);
}

long sysconf(int name) { return name == _SC_NPROCESSORS_ONLN ? 64 : real_sysconf(name); }

#ifndef __linux__
typedef int __rlimit_resource_t;
#endif
int getrlimit(__rlimit_resource_t which, struct rlimit *to) {
    int r = real_getrlimit(which, to);
    if (r == 0 && which == RLIMIT_NPROC) to->rlim_cur = RLIM_INFINITY;
    return r;
}

#ifdef __linux__
int sched_getaffinity(pid_t pid, size_t bytes, cpu_set_t *to) {
    int r = ((int (*)(pid_t, size_t, cpu_set_t *))dlsym(RTLD_NEXT, "sched_getaffinity"))(pid, bytes, to);
    if (r == 0) for (int i = 0; i < 64; i++) CPU_SET_S(i, bytes, to);
    return r;
}
#endif
