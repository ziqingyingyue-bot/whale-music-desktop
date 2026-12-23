import sys, re, os, json

def extract(path, minlen=4):
    data = open(path, "rb").read()
    out = set()
    cur = bytearray()
    i = 0
    n = len(data)
    while i < n:
        b = data[i]
        if 32 <= b < 127 or b >= 0xC0 or (0x80 <= b < 0xC0):
            cur.append(b)
            i += 1
        else:
            if len(cur) >= minlen:
                try:
                    s = cur.decode("utf-8")
                    out.add(s)
                except UnicodeDecodeError:
                    pass
            cur = bytearray()
            i += 1
    if len(cur) >= minlen:
        try:
            out.add(cur.decode("utf-8"))
        except UnicodeDecodeError:
            pass
    return out

if __name__ == "__main__":
    alls = set()
    for p in sys.argv[1:]:
        alls |= extract(p)
    pat = re.compile(r"https?://[^\s\"'<>\\]{4,}")
    urls = sorted({m.group(0) for s in alls for m in [pat.search(s)] if m})
    cjk = [s for s in alls if re.search(r"[\u4e00-\u9fff]", s)]
    print("TOTAL STRINGS", len(alls), file=sys.stderr)
    with open("tools/strings_all.txt", "w", encoding="utf-8") as f:
        for s in sorted(alls):
            f.write(s + "\n")
    with open("tools/urls.txt", "w", encoding="utf-8") as f:
        for u in urls:
            f.write(u + "\n")
    with open("tools/cjk.txt", "w", encoding="utf-8") as f:
        for s in sorted(cjk):
            f.write(s + "\n")
    print("URLS", len(urls))
    print("CJK", len(cjk))
