import struct, sys

RES_STRING_POOL_TYPE = 0x0001
RES_XML_TYPE = 0x0003
RES_XML_START_NAMESPACE = 0x0100
RES_XML_END_NAMESPACE = 0x0101
RES_XML_START_ELEMENT = 0x0102
RES_XML_END_ELEMENT = 0x0103
RES_XML_CDATA = 0x0104
RES_XML_RESOURCE_MAP = 0x0180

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
            out.append(data[p:p+n].decode("utf-8", "replace"))
        else:
            n = struct.unpack_from("<H", data, p)[0]; p += 2
            if n & 0x8000:
                n = ((n & 0x7FFF) << 16) | struct.unpack_from("<H", data, p)[0]; p += 2
            out.append(data[p:p+n*2].decode("utf-16-le", "replace"))
    return out

def main(path, respath=None):
    data = open(path, "rb").read()
    _, hsize, size = struct.unpack_from("<HHI", data, 0)
    strings = []
    resmap = []
    attrs = {}
    out = []
    depth = 0
    pos = hsize
    while pos < size:
        ctype, chsize, csize = struct.unpack_from("<HHI", data, pos)
        if ctype == RES_STRING_POOL_TYPE:
            strings = parse_string_pool(data, pos)
        elif ctype == RES_XML_RESOURCE_MAP:
            n = (csize - chsize) // 4
            resmap = list(struct.unpack_from("<%dI" % n, data, pos + chsize))
        elif ctype == RES_XML_START_ELEMENT:
            ns, name, astart, asize, acount, ids, cid, cclass, style = struct.unpack_from("<IIHHHHHHH", data, pos + 4)
            pad = 6 if chsize == 16 else 0
            lines = ["%s<%s" % ("  " * depth, strings[name])]
            for i in range(acount):
                a = pos + chsize + i * 20
                ans, aname, araw, _sz, _res0, atype, adata = struct.unpack_from("<IIIHBBI", data, a)
                nm = strings[aname]
                rid = resmap[aname] if aname < len(resmap) else None
                if atype == 0x03:
                    val = strings[adata]
                    val = '"%s"' % val
                elif atype == 0x01:
                    val = "@0x%08x" % adata
                elif atype == 0x02:
                    val = "?"
                elif atype == 0x12:
                    val = "true" if adata else "false"
                elif atype in (0x10, 0x11):
                    val = str(adata - 0x100000000 if adata & 0x80000000 else adata)
                elif atype == 0x05:
                    val = "0x%08x" % adata
                else:
                    val = str(adata) + "(t%x)" % atype
                lines.append("%s    %s=%s" % ("  " * depth, nm, val))
            out.append("\n".join(lines) + (">" if True else ""))
            depth += 1
        elif ctype == RES_XML_END_ELEMENT:
            depth -= 1
            ns, name = struct.unpack_from("<II", data, pos + 4)
            out.append("%s</%s>" % ("  " * depth, strings[name]))
        elif ctype == RES_XML_CDATA:
            idx = struct.unpack_from("<I", data, pos + 4)[0]
            out.append("%s%s" % ("  " * depth, strings[idx]))
        pos += csize
    print("\n".join(out))

if __name__ == "__main__":
    main(sys.argv[1])
