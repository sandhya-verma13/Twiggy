from pathlib import Path
import re
import subprocess


def git(*args):
    return subprocess.check_output(["git", *args])


def scan():
    secrets = []
    if Path(".env").is_file():
        for line in Path(".env").read_text(encoding="utf-8-sig").splitlines():
            key, _, value = line.partition("=")
            value = value.strip().strip("'\"")
            if (
                key.strip() in ("OPENAI_API_KEY", "JWT_SECRET", "LLM_API_KEY")
                and len(value) >= 16
            ):
                secrets.append(value.encode())
    pattern = re.compile(
        rb"sk-(?:proj-)?[A-Za-z0-9_-]{24,}|gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[\w]{40,}|AKIA[A-Z0-9]{16}|-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|mongodb(?:\+srv)?://[^/\s:@]+:[^/\s]+@|eyJ[\w-]{15,}\.[\w-]{12,}\.[\w-]{15,}"
    )
    findings = set()

    def check(name, content):
        if (
            Path(name).name in (".env", ".env.local", ".env.production")
            or pattern.search(content)
            or any(s in content for s in secrets)
        ):
            findings.add(name)

    for name in (
        git("ls-files", "-z", "--cached", "--others", "--exclude-standard")
        .decode()
        .split("\0")
    ):
        if name and Path(name).is_file():
            check(name, Path(name).read_bytes())
    objects = git("rev-list", "--objects", "--all").splitlines()
    with subprocess.Popen(
        ["git", "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE
    ) as proc:
        for line in objects:
            obj, _, name = line.partition(b" ")
            proc.stdin.write(obj + b"\n")
            proc.stdin.flush()
            _, kind, size = proc.stdout.readline().split()
            body = proc.stdout.read(int(size))
            proc.stdout.read(1)
            if kind != b"tree":
                check(name.decode() or obj.decode(), body)
        proc.stdin.close()
    print("Reachable commits:", git("rev-list", "--count", "--all").decode().strip())
    print("Potential credential files or objects:", len(findings))
    for name in sorted(findings):
        print(name)
    return bool(findings)


if __name__ == "__main__":
    raise SystemExit(scan())
