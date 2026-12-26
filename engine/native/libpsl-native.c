// Stub implementation of the libpsl-native entry points PowerShell
// P/Invokes on Unix. There is no native library to bind to in
// browser-wasm, so these symbols are linked into the wasm module
// itself (NativeFileReference) and resolved through a
// DllImportResolver that returns the main program handle.
//
// File-system functions use the C library stat family, which sees the
// same in-memory file system as the managed code. Process functions
// have no meaning in the browser and report failure.
#include <errno.h>
#include <stdint.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

int GetErrorCategory(int errnoValue) {
    // Mirrors the broad categories libpsl-native reports; callers only
    // use this to pick an ErrorCategory, so a coarse mapping is fine.
    switch (errnoValue) {
        case ENOENT:
        case ENOTDIR:
            return 13; // ObjectNotFound
        case EACCES:
        case EPERM:
            return 11; // PermissionDenied
        case EEXIST:
            return 10; // ResourceExists
        case EINVAL:
            return 5; // InvalidArgument
        default:
            return 0; // NotSpecified
    }
}

int GetPPid(int pid) {
    (void)pid;
    return -1;
}

int GetLinkCount(const char *filePath, int *linkCount) {
    struct stat st;
    if (stat(filePath, &st) != 0) {
        return -1;
    }
    *linkCount = (int)st.st_nlink;
    return 0;
}

int IsExecutable(const char *filePath) {
    return access(filePath, X_OK) == 0 ? 1 : 0;
}

unsigned int GetCurrentThreadId(void) {
    // Single-threaded runtime; any stable non-zero id works.
    return 1;
}

int KillProcess(int pid) {
    (void)pid;
    return 0;
}

int WaitPid(int pid, int nohang) {
    (void)pid;
    (void)nohang;
    return -1;
}

struct UnixTm {
    int tm_sec;
    int tm_min;
    int tm_hour;
    int tm_mday;
    int tm_mon;
    int tm_year;
    int tm_wday;
    int tm_yday;
    int tm_isdst;
};

int SetDate(struct UnixTm *tm) {
    (void)tm;
    errno = EPERM;
    return -1;
}

int CreateSymLink(const char *filePath, const char *target) {
    return symlink(target, filePath) == 0 ? 0 : -1;
}

int CreateHardLink(const char *filePath, const char *target) {
    return link(target, filePath) == 0 ? 0 : -1;
}

const char *GetUserFromPid(int pid) {
    (void)pid;
    return NULL;
}

int IsSameFileSystemItem(const char *filePathOne, const char *filePathTwo) {
    struct stat one;
    struct stat two;
    if (stat(filePathOne, &one) != 0 || stat(filePathTwo, &two) != 0) {
        return 0;
    }
    return one.st_dev == two.st_dev && one.st_ino == two.st_ino ? 1 : 0;
}

int GetInodeData(const char *path, uint64_t *device, uint64_t *inode) {
    struct stat st;
    if (stat(path, &st) != 0) {
        return -1;
    }
    *device = (uint64_t)st.st_dev;
    *inode = (uint64_t)st.st_ino;
    return 0;
}

// Layout must match CommonStatStruct in
// System.Management.Automation (CorePsPlatform.cs). Managed long is
// 64-bit; wasm32 long is 32-bit, so use int64_t explicitly.
struct CommonStatStruct {
    int64_t Inode;
    int32_t Mode;
    int32_t UserId;
    int32_t GroupId;
    int32_t HardlinkCount;
    int64_t Size;
    int64_t AccessTime;
    int64_t ModifiedTime;
    int64_t StatusChangeTime;
    int64_t BlockSize;
    int32_t DeviceId;
    int32_t NumberOfBlocks;
    int32_t IsDirectory;
    int32_t IsFile;
    int32_t IsSymbolicLink;
    int32_t IsBlockDevice;
    int32_t IsCharacterDevice;
    int32_t IsNamedPipe;
    int32_t IsSocket;
    int32_t IsSetUid;
    int32_t IsSetGid;
    int32_t IsSticky;
};

static int FillCommonStat(const char *filePath, struct CommonStatStruct *cs, int followLinks) {
    struct stat st;
    int result = followLinks ? stat(filePath, &st) : lstat(filePath, &st);
    if (result != 0) {
        return -1;
    }
    memset(cs, 0, sizeof(*cs));
    cs->Inode = (int64_t)st.st_ino;
    cs->Mode = (int32_t)st.st_mode;
    cs->UserId = (int32_t)st.st_uid;
    cs->GroupId = (int32_t)st.st_gid;
    cs->HardlinkCount = (int32_t)st.st_nlink;
    cs->Size = (int64_t)st.st_size;
    cs->AccessTime = (int64_t)st.st_atime;
    cs->ModifiedTime = (int64_t)st.st_mtime;
    cs->StatusChangeTime = (int64_t)st.st_ctime;
    cs->BlockSize = (int64_t)st.st_blksize;
    cs->DeviceId = (int32_t)st.st_dev;
    cs->NumberOfBlocks = (int32_t)st.st_blocks;
    cs->IsDirectory = S_ISDIR(st.st_mode) ? 1 : 0;
    cs->IsFile = S_ISREG(st.st_mode) ? 1 : 0;
    cs->IsSymbolicLink = S_ISLNK(st.st_mode) ? 1 : 0;
    cs->IsBlockDevice = S_ISBLK(st.st_mode) ? 1 : 0;
    cs->IsCharacterDevice = S_ISCHR(st.st_mode) ? 1 : 0;
    cs->IsNamedPipe = S_ISFIFO(st.st_mode) ? 1 : 0;
    cs->IsSocket = S_ISSOCK(st.st_mode) ? 1 : 0;
    cs->IsSetUid = (st.st_mode & S_ISUID) ? 1 : 0;
    cs->IsSetGid = (st.st_mode & S_ISGID) ? 1 : 0;
    cs->IsSticky = (st.st_mode & S_ISVTX) ? 1 : 0;
    return 0;
}

int GetCommonStat(const char *filePath, struct CommonStatStruct *cs) {
    return FillCommonStat(filePath, cs, 1);
}

int GetCommonLStat(const char *filePath, struct CommonStatStruct *cs) {
    return FillCommonStat(filePath, cs, 0);
}

const char *GetPwUid(int id) {
    (void)id;
    return NULL;
}

const char *GetGrGid(int id) {
    (void)id;
    return NULL;
}

// Syslog provider entry points. Logging is disabled in WasmBootstrap.cs;
// these exist so the P/Invoke table links.
void Native_OpenLog(const char *ident, int option, int facility) {
    (void)ident;
    (void)option;
    (void)facility;
}

void Native_SysLog(int priority, const char *message) {
    (void)priority;
    (void)message;
}

void Native_CloseLog(void) {
}

// External process execution is unavailable in the browser.
int ForkAndExecProcess(const char *filename, char *const argv[],
                       char *const envp[], const char *cwd,
                       int redirectStdin, int redirectStdout,
                       int redirectStderr, int *childPid,
                       int *stdinFd, int *stdoutFd, int *stderrFd) {
    (void)filename;
    (void)argv;
    (void)envp;
    (void)cwd;
    (void)redirectStdin;
    (void)redirectStdout;
    (void)redirectStderr;
    (void)childPid;
    (void)stdinFd;
    (void)stdoutFd;
    (void)stderrFd;
    errno = ENOSYS;
    return -1;
}
