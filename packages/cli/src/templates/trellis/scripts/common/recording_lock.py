"""跨平台进程级文件锁，用于串行化日志写入、会话计划绑定与钩子去重。"""

from __future__ import annotations

import errno
import os
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator


@contextmanager
def recording_lock(
    repo_root: Path,
    timeout: float = 30.0,
    lock_name: str = "session-recording.lock",
) -> Iterator[None]:
    """获取由操作系统托管的排他文件锁，进程异常退出时内核自动释放。

    Args:
        repo_root: 项目根目录路径。
        timeout: 等待锁的最长秒数。
        lock_name: `.trellis/.runtime/` 下的锁文件名。

    Raises:
        OSError: 项目未初始化或锁路径越界时抛出。
        TimeoutError: 超过等待时间仍未获取锁时抛出。
    """
    trellis = repo_root / ".trellis"
    if not trellis.is_dir() or trellis.is_symlink():
        raise OSError("project is not initialized; no recording files were created")
    directory = trellis / ".runtime"
    lock_path = directory / lock_name
    if not lock_path.resolve().is_relative_to(repo_root.resolve()):
        raise OSError("recording lock escapes the project")
    directory.mkdir(parents=True, exist_ok=True)
    with lock_path.open("a+b") as handle:
        if os.name == "nt":
            import msvcrt

            if handle.seek(0, os.SEEK_END) == 0:
                handle.write(b"\0")
                handle.flush()

            def acquire() -> None:
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)

            def release() -> None:
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl

            def acquire() -> None:
                fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)

            def release() -> None:
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)

        deadline = time.monotonic() + timeout
        while True:
            try:
                acquire()
                break
            except OSError as exc:
                if exc.errno not in (errno.EACCES, errno.EAGAIN, errno.EDEADLK):
                    raise
                if time.monotonic() >= deadline:
                    raise TimeoutError(
                        f"recording lock busy: {lock_path}; another writer may "
                        "still be running. Retry after it finishes; do not delete the lock file."
                    ) from exc
                time.sleep(0.05)
        try:
            yield
        finally:
            release()
