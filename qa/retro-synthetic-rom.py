#!/usr/bin/env python3
"""Original QA-only ARM test ROM; no game, BIOS, logo, graphics or audio assets."""
import struct, sys
# GBA entry branches from 0x08000000 to code at offset 0xc0.
# ARM instructions: set mode 3 BG2; read KEYINPUT; fill VRAM green at rest or red with A held.
rom=bytearray(4096)
words=[0xe59f0038,0xe59f1038,0xe1c010b0,0xe59f2034,0xe1d230b0,0xe3130001,0x159f402c,0x059f402c,0xe59f502c,0xe59f602c,0xe0c540b2,0xe2566001,0x1afffffc,0xeafffff4,0xe1a00000,0xe1a00000,0x04000000,0x00000403,0x04000130,0x000003e0,0x0000001f,0x06000000,38400]
struct.pack_into('<I',rom,0,0xea00002e)
rom[0xa0:0xac]=b'RETRO QA    '
rom[0xac:0xb0]=b'QAT0'; rom[0xb0:0xb2]=b'00';rom[0xb2]=0x96
rom[0xbd]=(-sum(rom[0xa0:0xbd])-0x19)&0xff
struct.pack_into('<'+'I'*len(words),rom,0xc0,*words)
open(sys.argv[1], 'wb').write(rom)
