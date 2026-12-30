Retro Duo (trivedipos.com/nes): one NES game on two phones with the same live screen.
The host phone runs the game (core/, FCEUmm). The other phone gets the picture and sound and sends its buttons back.
  duo.js    the page: game loop, touch buttons, room, menus      codec.js  packs picture and sound (about 0.2 Mbit/s)
  sound.js  smooth sound                                         ../../src/nes.js  the rooms (Durable Object NesRoom): introduces the phones, relays if they cannot connect directly
Game files are NEVER in this repo and never public on the site. The owner opens his own file, or keeps one on the private family shelf:
  ../../src/nes-shelf.js (Durable Object NesShelf): owner sign-in to upload; a family link lets in at most 10 devices; everyone else gets "not found". Do not open it to the public.
Known file: the owner's 64-in-1 (by its SHA-1) gets a shortcut straight to Battle City, 2 players.
Tests: cloud/test/nes.test.mjs, cloud/test/nes-shelf.test.mjs

Building the engine (Emscripten 3.1.6, GPL-2.0-or-later):
  git clone https://github.com/libretro/libretro-fceumm fce && cd fce && git checkout 61d40c753596cea0895701c3a8d27c50714b21b3
  emmake make -f Makefile.libretro platform=emscripten WANT_32BPP=0 && cp fceumm_libretro_emscripten.bc ../core.a && cd ..
  C=fce/src/drivers/libretro/libretro-common
  emcc -O3 wrap.c <the .c files in the STATIC_LINKING part of fce/Makefile.common> core.a -I$C/include -o core.js -sMODULARIZE=1 -sEXPORT_NAME=NesCore -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 -sEXPORTED_FUNCTIONS=_malloc,_free -sEXPORTED_RUNTIME_METHODS=UTF8ToString,HEAPU8,HEAP16,HEAPU16,ccall
