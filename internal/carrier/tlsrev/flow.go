package tlsrev

import (
	"encoding/binary"
)

const (
	fnvOffset32 = 2166136261
	fnvPrime32  = 16777619

	protoTCP = 6
	protoUDP = 17
)

// Hash5Tuple parses the IP header and returns a 32-bit hash of the packet's
// 5-tuple (SrcIP, DstIP, Protocol, SrcPort, DstPort). All packets in the same
// flow yield the identical hash value, ensuring flow pinning.
func Hash5Tuple(pkt []byte) uint32 {
	if len(pkt) < 20 {
		return fnvHash(pkt)
	}

	version := pkt[0] >> 4
	switch version {
	case 4:
		ihl := int(pkt[0]&0x0f) * 4
		if len(pkt) < ihl || ihl < 20 {
			return fnvHash(pkt[:20])
		}
		proto := pkt[9]
		srcIP := pkt[12:16]
		dstIP := pkt[16:20]

		var srcPort, dstPort uint16
		if (proto == protoTCP || proto == protoUDP) && len(pkt) >= ihl+4 {
			srcPort = binary.BigEndian.Uint16(pkt[ihl : ihl+2])
			dstPort = binary.BigEndian.Uint16(pkt[ihl+2 : ihl+4])
		}

		h := uint32(fnvOffset32)
		h = fnvByte(h, proto)
		h = fnvBytes(h, srcIP)
		h = fnvBytes(h, dstIP)
		h = fnvUint16(h, srcPort)
		h = fnvUint16(h, dstPort)
		return h

	case 6:
		if len(pkt) < 40 {
			return fnvHash(pkt)
		}
		proto := pkt[6]
		srcIP := pkt[8:24]
		dstIP := pkt[24:40]

		var srcPort, dstPort uint16
		if (proto == protoTCP || proto == protoUDP) && len(pkt) >= 44 {
			srcPort = binary.BigEndian.Uint16(pkt[40:42])
			dstPort = binary.BigEndian.Uint16(pkt[42:44])
		}

		h := uint32(fnvOffset32)
		h = fnvByte(h, proto)
		h = fnvBytes(h, srcIP)
		h = fnvBytes(h, dstIP)
		h = fnvUint16(h, srcPort)
		h = fnvUint16(h, dstPort)
		return h

	default:
		return fnvHash(pkt[:20])
	}
}

func fnvByte(h uint32, b byte) uint32 {
	h ^= uint32(b)
	h *= fnvPrime32
	return h
}

func fnvBytes(h uint32, b []byte) uint32 {
	for _, v := range b {
		h ^= uint32(v)
		h *= fnvPrime32
	}
	return h
}

func fnvUint16(h uint32, v uint16) uint32 {
	h ^= uint32(v >> 8)
	h *= fnvPrime32
	h ^= uint32(v & 0xff)
	h *= fnvPrime32
	return h
}

func fnvHash(b []byte) uint32 {
	h := uint32(fnvOffset32)
	return fnvBytes(h, b)
}
