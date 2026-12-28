#!/usr/bin/env python3
"""Original QA-only test cartridges; no logos, game assets, BIOS or audio."""
import struct,sys
path=sys.argv[1]
if path.lower().endswith(('.gb','.gbc')):
    rom=bytearray(32768);rom[0x100:0x104]=bytes([0x00,0xc3,0x50,0x01]);rom[0x134:0x13e]=b'RETRO QA  ';rom[0x143]=0x80 if path.endswith('.gbc') else 0;rom[0x147]=0;rom[0x148]=0;rom[0x149]=0
    chk=0
    for x in rom[0x134:0x14d]:chk=(chk-x-1)&255
    rom[0x14d]=chk
    # LR35902 original input-responsive test: fill tile zero/map, then change palette with A.
    code=bytearray();labels={};jumps=[]
    def gb(*ops):code.extend(ops)
    def mark(name):labels[name]=len(code)
    def jr(op,name):gb(op,0);jumps.append((len(code)-1,name))
    gb(0xf3,0xaf,0xe0,0x40,0x21,0x00,0x80,0x06,0x10,0x3e,0xff);mark('tile');gb(0x22,0x05);jr(0x20,'tile');gb(0x21,0x00,0x98,0x01,0x00,0x04);mark('map');gb(0xaf,0x22,0x0b,0x78,0xb1);jr(0x20,'map');gb(0x3e,0xe4,0xe0,0x47,0x3e,0x91,0xe0,0x40);mark('input');gb(0x3e,0x10,0xe0,0x00,0xf0,0x00,0xcb,0x47);jr(0x28,'pressed')
    if path.endswith('.gbc'):gb(0x3e,0x86,0xe0,0x68,0x3e,0x1f,0xe0,0x69,0xaf,0xe0,0x69)
    else:gb(0x3e,0x00,0xe0,0x47)
    jr(0x18,'input');mark('pressed')
    if path.endswith('.gbc'):gb(0x3e,0x86,0xe0,0x68,0x3e,0xe0,0xe0,0x69,0x3e,0x03,0xe0,0x69)
    else:gb(0x3e,0xe4,0xe0,0x47)
    jr(0x18,'input')
    for i,n in jumps:code[i]=(labels[n]-(i+1))&255
    rom[0x150:0x150+len(code)]=code;open(path,'wb').write(rom);sys.exit(0)
rom=bytearray(4096);words=[];fixups=[];labels={}
def emit(x):words.append(x)
def label(n):labels[n]=len(words)
def ldr(reg,lit,cond=14):fixups.append((len(words),lit,(cond<<28)|0x059f0000|(reg<<12),'literal'));emit(0)
def branch(n,cond=14):fixups.append((len(words),n,(cond<<28)|0x0a000000,'branch'));emit(0)
ldr(0,'display');ldr(1,'mode');emit(0xe1c010b0);ldr(2,'key');label('loop');emit(0xe1d230b0);emit(0xe2033003);ldr(4,'green');emit(0xe3530002);ldr(4,'red',0);emit(0xe3530001);ldr(4,'blue',0);emit(0xe3530000);ldr(4,'yellow',0);ldr(5,'vram');ldr(6,'count');label('fill');emit(0xe0c540b2);emit(0xe2566001);branch('fill',1);branch('loop');
for name,value in [('display',0x04000000),('mode',0x403),('key',0x04000130),('green',0x03e0),('red',0x001f),('blue',0x7c00),('yellow',0x03ff),('vram',0x06000000),('count',38400)]:label(name);emit(value)
for i,n,base,kind in fixups:words[i]=base|((labels[n]-i-2)*4 if kind=='literal' else (labels[n]-i-2)&0xffffff)
struct.pack_into('<I',rom,0,0xea00002e);rom[0xa0:0xac]=b'RETRO QA    ';rom[0xac:0xb0]=b'QAT0';rom[0xb0:0xb2]=b'00';rom[0xb2]=0x96;rom[0xbd]=(-sum(rom[0xa0:0xbd])-0x19)&0xff;struct.pack_into('<'+'I'*len(words),rom,0xc0,*words);open(path,'wb').write(rom)
