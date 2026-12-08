/* Acceptance-only host fault. Preload in the Node process running SLiRP. */
#include <dlfcn.h>
#include <errno.h>
#include <stdatomic.h>
#include <sys/socket.h>

static atomic_int offline;
static atomic_int denied;

int uml_test_set_offline(int value) {
    atomic_store(&offline, value);
    return atomic_exchange(&denied, 0);
}

int connect(int fd, const struct sockaddr *addr, socklen_t size) {
    if (addr && (addr->sa_family == AF_INET || addr->sa_family == AF_INET6) && atomic_load(&offline)) {
        atomic_fetch_add(&denied, 1);
        errno = ENETUNREACH;
        return -1;
    }
    int (*real_connect)(int, const struct sockaddr *, socklen_t) = dlsym(RTLD_NEXT, "connect");
    return real_connect(fd, addr, size);
}
