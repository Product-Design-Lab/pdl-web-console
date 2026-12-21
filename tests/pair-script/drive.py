"""Run a command in a pseudo-terminal, as a person in a terminal would, and answer it step by step.
   python3 drive.py STEPS_JSON COMMAND [ARGS...]
STEPS_JSON is a list of {"expect": regex} (wait until the output shows it, 15 s at most), {"send": text} (type it;
escapes like \\r and \\x1b work), {"sleep": seconds} and {"signal": "HUP"} (to the whole process group, as when the
terminal window is closed). Prints one JSON line: exit code, the output with escapes
removed and each carriage return as a new line, and which expect failed, if one did."""
import json, os, pty, re, select, signal, struct, sys, time, fcntl, termios

steps = json.loads(sys.argv[1])
pid, fd = pty.fork()
if pid == 0:
    os.execvp(sys.argv[2], sys.argv[2:])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 120, 0, 0))

raw = b""
def read(seconds):
    global raw
    end = time.time() + seconds
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], 0.05)
        if r:
            try:
                data = os.read(fd, 65536)
            except OSError:
                return False
            if not data:
                return False
            raw += data
    return True

def text():
    t = raw.decode("utf-8", "replace")
    t = re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", t)
    return t.replace("\r\n", "\n").replace("\r", "\n")

failed, seen = None, 0
for step in steps:
    if "expect" in step:
        end = time.time() + step.get("timeout", 15)
        pattern = re.compile(step["expect"])
        while True:
            m = pattern.search(text(), seen)
            if m:
                seen = m.end(); break
            if time.time() > end:
                failed = step["expect"]; break
            if not read(0.1):   # the program ended: what it printed last is all there is
                m = pattern.search(text(), seen)
                if m: seen = m.end()
                else: failed = step["expect"]
                break
        if failed:
            break
    elif "send" in step:
        os.write(fd, step["send"].encode().decode("unicode_escape").encode("latin-1"))
    elif "sleep" in step:
        read(step["sleep"])
    elif "signal" in step:
        os.killpg(pid, getattr(signal, "SIG" + step["signal"]))

status = None
end = time.time() + 15
while time.time() < end:
    read(0.1)
    done, st = os.waitpid(pid, os.WNOHANG)
    if done:
        status = os.waitstatus_to_exitcode(st); break
if status is None:
    os.killpg(pid, 9); os.waitpid(pid, 0); status = "hung"   # the whole group: the fake bluetoothctl too
read(0.2)
print(json.dumps({"exit": status, "out": text(), "failed": failed}))
