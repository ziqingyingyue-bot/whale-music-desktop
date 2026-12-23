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
    return out


def attr_value(strings, resmap, aname, atype, adata):
    try:
        if atype == 0x03:
            return '"%s"' % strings[adata]
        if atype == 0x01:
            return "@0x%08x" % adata
        if atype == 0x02:
            return "?0x%08x" % adata
        if atype == 0x12:
            return "true" if adata else "false"
        if atype in (0x10, 0x11):
            return str(adata - 0x100000000 if adata > 0x7FFFFFFF else adata)
        if atype == 0x05:
            return "0x%08x" % adata
        return "%d(t%x)" % (adata, atype)
    except IndexError:
        return "<bad %d>" % adata


def dump(path):
    data = open(path, "rb").read()
    _, hsize, size = struct.unpack_from("<HHI", data, 0)
    strings, resmap, out, depth = [], [], [], 0
    stack = []
    pos = hsize
    while pos + 8 <= len(data):
        ctype, chsize, csize = struct.unpack_from("<HHI", data, pos)
        if csize <= 0 or pos + csize > len(data):
            break
        if ctype == 0x0001:
            strings = parse_string_pool(data, pos)
        elif ctype == 0x0180:
            n = (csize - chsize) // 4
            resmap = list(struct.unpack_from("<%dI" % n, data, pos + chsize))
        elif ctype == 0x0102:
            ns = struct.unpack_from("<I", data, pos + 16)[0]
            name = struct.unpack_from("<I", data, pos + 20)[0]
            astart, asize, acount = struct.unpack_from("<HHH", data, pos + 24)
            attr_base = pos + chsize + astart
            nm = strings[name] if name < len(strings) else "<%d>" % name
            parts = []
            for i in range(acount):
                a = attr_base + i * asize
                ans, aname, araw, _sz, _r0, atype, adata = struct.unpack_from("<IIIHBBI", data, a)
                if aname >= len(strings):
                    continue
                parts.append((strings[aname], attr_value(strings, resmap, aname, atype, adata)))
            if parts:
                out.append("%s<%s" % ("  " * depth, nm))
                for k, v in parts:
                    out.append("%s    %s=%s" % ("  " * depth, k, v))
                out.append("%s>" % ("  " * depth))
            else:
                out.append("%s<%s>" % ("  " * depth, nm))
            depth += 1
        elif ctype == 0x0103:
            depth -= 1
            name = struct.unpack_from("<I", data, pos + 12)[0]
            out.append("%s</%s>" % ("  " * depth, strings[name] if name < len(strings) else "?"))
        pos += csize
    print("\n".join(out))


if __name__ == "__main__":
    dump(sys.argv[1])

