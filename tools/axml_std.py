import struct, sys

def parse_string_pool(data, off):
    _, hsize, size, count, scount, flags, sstart, _ = struct.unpack_from("<HHIIIIII", data, off)
    utf8 = (flags & 0x100) != 0
    offs = struct.unpack_from("<%dI" % count, data, off + hsize)
    base = off + sstart
    out = []
    for o in offs:
        p = base + o
        if utf8:
            n = data[p]; p += 1
            if n & 0x80:
                n = ((n & 0x7F) << 8) | data[p]; p += 1
            n2 = data[p]; p += 1
            if n2 & 0x80:
                p += 1
            out.append(data[p:p + n].decode("utf-8", "replace"))
        else:
            n = struct.unpack_from("<H", data, p)[0]; p += 2
            if n & 0x8000:
                n = ((n & 0x7FFF) << 16) | struct.unpack_from("<H", data, p)[0]; p += 2
            out.append(data[p:p + n * 2].decode("utf-16-le", "replace"))
    return out, utf8


def dump(path):
    data = open(path, "rb").read()
    _, hsize, size = struct.unpack_from("<HHI", data, 0)
    strings, resmap, out, depth = [], [], [], 0
    pos = hsize
    while pos < len(data) - 8:
        ctype, chsize, csize = struct.unpack_from("<HHI", data, pos)
        if csize <= 0:
            break
        if ctype == 0x0001:
            strings, utf8 = parse_string_pool(data, pos)
            print("; stringpool utf8=%s n=%d" % (utf8, len(strings)), file=sys.stderr)
        elif ctype == 0x0180:
            n = (csize - chsize) // 4
            resmap = list(struct.unpack_from("<%dI" % n, data, pos + chsize))
        elif ctype == 0x0102:
            idx = struct.unpack_from("<I", data, pos + 12)[0]
            acount = struct.unpack_from("<H", data, pos + 20)[0]
            if idx >= len(strings):
                print("BAD idx=%d at %d, nstr=%d" % (idx, pos, len(strings)), file=sys.stderr)
                print("bytes:", " ".join("%02X" % b for b in data[pos:pos+32]), file=sys.stderr)
                break
            lines = ["%s<%s" % ("  " * depth, strings[idx])]
            for i in range(acount):
                a = pos + chsize + i * 20
                ans, aname, araw, _sz, _r0, atype, adata = struct.unpack_from("<IIIHBBI", data, a)
                nm = strings[aname]
                if atype == 0x03:
                    val = '"%s"' % strings[adata]
                elif atype == 0x01:
                    val = "@0x%08x" % adata
                elif atype == 0x02:
                    val = "?"
                elif atype == 0x12:
                    val = "true" if adata else "false"
                elif atype in (0x10, 0x11):
                    val = str(adata - 0x100000000 if adata > 0x7FFFFFFF else adata)
                elif atype == 0x05:
                    val = "0x%08x" % adata
                else:
                    val = "%d(t%x)" % (adata, atype)
                lines.append("%s    %s=%s" % ("  " * depth, nm, val))
            out.append("\n".join(lines))
            depth += 1
        elif ctype == 0x0103:
            depth -= 1
            idx = struct.unpack_from("<I", data, pos + 12)[0]
            out.append("%s</%s>" % ("  " * depth, strings[idx]))
        pos += csize
    print("\n".join(out))


if __name__ == "__main__":
    dump(sys.argv[1])

