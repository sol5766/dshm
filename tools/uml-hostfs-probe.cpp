// SPDX-License-Identifier: GPL-2.0-or-later
// 独立进程验证两槽 hostfs；只共享本次新建的测试目录，不使用用户工作区。
#include "session/worker_launch.hpp"

#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <dlfcn.h>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <string>
#include <sys/socket.h>
#include <sys/stat.h>
#include <unistd.h>

struct Probe {
    WorkerLaunchRequest request;
    void (*run)(const WorkerLaunchRequest *);
};

static void *run_worker(void *value)
{
    auto &probe = *static_cast<Probe *>(value);
    probe.run(&probe.request);
    return nullptr;
}

static bool write_all(int fd, const std::string &text)
{
    std::size_t offset = 0;
    while (offset < text.size()) {
        const auto count = write(fd, text.data() + offset, text.size() - offset);
        if (count < 0 && errno == EINTR)
            continue;
        if (count <= 0)
            return false;
        offset += count;
    }
    return true;
}

int main(int argc, char **argv)
{
    const bool protocol = argc == 4 && std::strcmp(argv[3], "--stdio") == 0;
    const bool network = argc == 4 && std::strcmp(argv[3], "--network") == 0;
    if (argc != 3 && !protocol && !network) {
        std::fprintf(stderr, "用法：%s WORKER_SO INITRAMFS [--stdio]\n", argv[0]);
        return 2;
    }
    // 只限制本探针进程的寿命；超时由进程退出回收线程、映射和 FD。
    alarm(90);
    char root[] = "/tmp/dshm-hostfs-probe-XXXXXX";
    if (!mkdtemp(root)) {
        perror("mkdtemp");
        return 1;
    }
    const std::string directory(root);
    const auto share = directory + "/share";
    const auto cache = directory + "/cache";
    if (mkdir(share.c_str(), 0700) || mkdir(cache.c_str(), 0700)) {
        perror("mkdir");
        return 1;
    }
    const auto nonce = std::to_string(getpid());
    const auto expected = "host-" + nonce + "\n";
    int file = open((share + "/host.txt").c_str(), O_CREAT | O_EXCL | O_WRONLY | O_CLOEXEC, 0600);
    if (file < 0 || !write_all(file, expected)) {
        perror("host.txt");
        return 1;
    }
    close(file);
    // 共享目录内的宿主符号链接不得让 guest 读到授权范围外的文件。
    file = open((directory + "/outside.txt").c_str(), O_CREAT | O_EXCL | O_WRONLY | O_CLOEXEC, 0600);
    if (file < 0 || !write_all(file, "not-authorized\n"))
        return 1;
    close(file);
    if (symlink((directory + "/outside.txt").c_str(), (share + "/escape").c_str()) ||
        symlink("../outside.txt", (share + "/relative-escape").c_str()))
        return 1;

    void *library = dlopen(argv[1], RTLD_NOW | RTLD_LOCAL);
    if (!library) {
        std::fprintf(stderr, "dlopen: %s\n", dlerror());
        return 1;
    }
    Probe probe{};
    probe.run = reinterpret_cast<decltype(probe.run)>(dlsym(library, "UmlWorkerRun"));
    if (!probe.run) {
        std::fprintf(stderr, "缺少 UmlWorkerRun\n");
        return 1;
    }
    int console[2], report[2];
    if (socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, console) ||
        socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, report))
        return 1;
    auto &args = probe.request.session;
    args.console_fd = console[1];
    args.initramfs_fd = open(argv[2], O_RDONLY | O_CLOEXEC);
    struct stat media{};
    if (args.initramfs_fd < 0 || fstat(args.initramfs_fd, &media) || media.st_size <= 0)
        return 1;
    args.initramfs_length = media.st_size;
    args.cache_dir = cache.c_str();
    args.hvc_console = 1;
    args.enable_network = network;
    args.share_fds[0] = open(share.c_str(), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (args.share_fds[0] < 0)
        return 1;
    probe.request.report_fd = report[1];
    FILE *diagnostics = protocol ? stderr : stdout;
    std::fprintf(diagnostics, "PROBE_ROOT=%s\nPROBE_NONCE=%s\nWORKER_REQUEST_BYTES=%zu\n", root, nonce.c_str(), sizeof(probe.request));
    fflush(diagnostics);
    pthread_t thread;
    const int started = pthread_create(&thread, nullptr, run_worker, &probe);
    if (started) {
        std::fprintf(stderr, "pthread_create: %d\n", started);
        return 1;
    }
    std::string received;
    bool sent = false;
    bool passed = false;
    ShellExitReport result{};
    bool reported = false;
    for (;;) {
        pollfd fds[] = {{console[0], POLLIN, 0}, {report[0], POLLIN, 0}, {STDIN_FILENO, POLLIN, 0}};
        if (poll(fds, protocol ? 3 : 2, 80000) <= 0)
            break;
        if (protocol && (fds[2].revents & (POLLIN | POLLHUP))) {
            char input[8192];
            const auto count = read(STDIN_FILENO, input, sizeof(input));
            if (count <= 0 || !write_all(console[0], std::string(input, count)))
                break;
        }
        if (fds[0].revents & POLLIN) {
            char buffer[8192];
            const auto count = read(console[0], buffer, sizeof(buffer));
            if (count <= 0)
                break;
            fwrite(buffer, 1, count, stdout);
            fflush(stdout);
            if (!protocol)
                received.append(buffer, count);
            if (!protocol && !sent && received.find("UML_SHELL_READY") != std::string::npos) {
                sent = true;
                const std::string networking = network ?
                    "busybox ip link set eth0 up\n"
                    "busybox ip addr replace 10.0.2.15/24 dev eth0\n"
                    "busybox ip route replace default via 10.0.2.2\n"
                    "printf 'nameserver 10.0.2.3\\n' > /etc/resolv.conf\n"
                    "busybox ip addr show eth0; busybox ip route\n"
                    "if ! busybox timeout 10 busybox nslookup pypi.org; then printf 'nameserver 1.1.1.1\\n' > /etc/resolv.conf; busybox timeout 10 busybox nslookup pypi.org; fi\n"
                    "busybox timeout 30 python3 -c 'import http.client,ssl; c=http.client.HTTPSConnection(\"pypi.org\", timeout=10, context=ssl.create_default_context()); c.connect(); print(c.sock.getpeername(),c.sock.version()); c.request(\"GET\",\"/simple/pip/\"); r=c.getresponse(); b=r.read(100); print(r.status,b); raise SystemExit(int(r.status!=200 or not b))'\n" : "";
                const std::string command =
                    "PS1=; PS2=; /bin/busybox stty -echo -onlcr 2>/dev/null\n"
                    "( set -e\n"
                    "/bin/busybox mkdir -p /proc /mnt/granted /mnt/denied\n"
                    "/bin/busybox mount -t proc proc /proc\n"
                    "/bin/busybox mount -t hostfs -o hostfs=0,uid=0,gid=0 hostfs /mnt/granted\n"
                    "/bin/busybox grep ' /mnt/granted hostfs ' /proc/mounts\n"
                    "[ \"$(/bin/busybox cat /mnt/granted/host.txt)\" = 'host-" + nonce + "' ]\n"
                    "if /bin/busybox mount -t hostfs -o hostfs=1 hostfs /mnt/denied; then exit 21; fi\n"
                    "if /bin/busybox cat /mnt/granted/escape; then exit 22; fi\n"
                    "if /bin/busybox cat /mnt/granted/relative-escape; then exit 23; fi\n"
                    "printf '%s\\n' 'guest-" + nonce + "' > /mnt/granted/guest.txt\n"
                    "/bin/busybox mkdir /mnt/granted/nested\n"
                    "/bin/busybox mv /mnt/granted/guest.txt /mnt/granted/nested/guest.txt\n"
                    "/bin/busybox chmod 600 /mnt/granted/nested/guest.txt\n"
                    "/bin/busybox sync\n" + networking +
                    "printf '%s%s\\n' 'DSHM_HOSTFS_' 'PASS_" + nonce + "'\n"
                    ")\n"
                    "printf '%s%s:%d\\n' 'DSHM_HOSTFS_' 'RESULT' $?\n"
                    "/bin/busybox poweroff -f\n";
                if (!write_all(console[0], command))
                    break;
            }
            passed = received.find("DSHM_HOSTFS_PASS_" + nonce + "\n") != std::string::npos &&
                received.find("DSHM_HOSTFS_RESULT:0") != std::string::npos;
        }
        if (fds[1].revents & POLLIN) {
            reported = recv(report[0], &result, sizeof(result), MSG_WAITALL) == sizeof(result);
            break;
        }
    }
    shutdown(console[0], SHUT_RDWR);
    close(console[0]);
    pthread_join(thread, nullptr);
    close(console[1]);
    close(report[0]);
    close(report[1]);
    close(args.initramfs_fd);
    close(args.share_fds[0]);
    file = open((share + "/nested/guest.txt").c_str(), O_RDONLY | O_CLOEXEC | O_NOFOLLOW);
    char proof[128]{};
    const auto bytes = file < 0 ? -1 : read(file, proof, sizeof(proof));
    if (file >= 0)
        close(file);
    struct stat guest_file{};
    const bool host_verified = bytes >= 0 && std::string(proof, bytes) == "guest-" + nonce + "\n" &&
        lstat((share + "/nested/guest.txt").c_str(), &guest_file) == 0 &&
        S_ISREG(guest_file.st_mode) && (guest_file.st_mode & 0777) == 0600;
    if (protocol)
        std::fprintf(diagnostics, "\nPROTOCOL_NATIVE_RESULT host_read=%d report=%d errno=%d entry=%d shutdown=%d\n",
            host_verified, reported, result.error, result.entry, result.shutdown);
    else
        std::fprintf(diagnostics, "\nPROBE_RESULT mount_and_guest_read=%d host_read=%d report=%d errno=%d entry=%d shutdown=%d\n",
            passed, host_verified, reported, result.error, result.entry, result.shutdown);
    // stdio 模式的挂载和协议由父进程逐条验证；这里仍核验宿主文件与原生退出报告。
    // 测试目录保留作为证据，不删除用户文件；进程退出回收其余资源。
    return (protocol || passed) && host_verified && reported && result.version == ShellReportVersion &&
        result.error == 0 && result.entry == 0 && result.shutdown == 1 ? 0 : 1;
}
