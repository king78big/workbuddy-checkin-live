"""保留旧命令入口，将构建交给项目内的 Node.js 工具。"""
from pathlib import Path
import subprocess
import sys


def main():
    root = Path(__file__).resolve().parent
    if sys.argv[1:] not in ([], ["--check"]):
        print("用法 python refactor_worker.py [--check]", file=sys.stderr)
        return 2
    command = ["node", str(root / "tools" / "build.mjs"), *sys.argv[1:]]
    return subprocess.run(command, cwd=root, check=False).returncode


if __name__ == "__main__":
    raise SystemExit(main())
