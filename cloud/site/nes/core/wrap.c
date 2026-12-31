/* Thin browser front end for the FCEUmm libretro core. GPL-2.0-or-later, like the core. */
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <stdarg.h>
#include <emscripten.h>
#include "libretro.h"
static unsigned pad[2]; static int W,H; static unsigned short fb[640*300]; static short au[8192*2]; static int an; static char err[256]; static int fresh;
static void video(const void*d,unsigned w,unsigned h,size_t p){ if(!d) return; W=w;H=h; fresh=1; if(w>640||h>300) return; for(unsigned y=0;y<h;y++) memcpy(fb+y*w,(const char*)d+y*p,w*2); }
static void a1(int16_t l,int16_t r){ if(an<8192){ au[an*2]=l; au[an*2+1]=r; an++; } }
static size_t ab(const int16_t*d,size_t n){ for(size_t i=0;i<n;i++) a1(d[i*2],d[i*2+1]); return n; }
static void poll(void){}
static int16_t in(unsigned port,unsigned dev,unsigned idx,unsigned id){ if(port>1||(dev&255)!=RETRO_DEVICE_JOYPAD) return 0; if(id==RETRO_DEVICE_ID_JOYPAD_MASK) return pad[port]; return (pad[port]>>id)&1; }
static void lg(enum retro_log_level l,const char*f,...){ if(l<RETRO_LOG_WARN) return; va_list v; va_start(v,f); vsnprintf(err,sizeof err,f,v); va_end(v); }
static bool env(unsigned c,void*d){ switch(c){
 case RETRO_ENVIRONMENT_GET_LOG_INTERFACE: ((struct retro_log_callback*)d)->log=lg; return true;
 case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: return *(enum retro_pixel_format*)d==RETRO_PIXEL_FORMAT_RGB565;
 case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY: case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY: *(const char**)d="/"; return true;
 case RETRO_ENVIRONMENT_GET_INPUT_BITMASKS: return true;
 case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE: *(bool*)d=false; return true;
 case RETRO_ENVIRONMENT_GET_VARIABLE: { struct retro_variable*v=d; v->value=0; if(!strcmp(v->key,"fceumm_sndquality")) v->value="Low"; if(!strcmp(v->key,"fceumm_ramstate")) v->value="fill $00"; return v->value!=0; }
 } return false; }
EMSCRIPTEN_KEEPALIVE int nes_load(void*rom,int n,const char*name){ static int on; if(on){ retro_unload_game(); retro_deinit(); } err[0]=0; W=H=0; retro_set_environment(env); retro_set_video_refresh(video); retro_set_audio_sample(a1); retro_set_audio_sample_batch(ab); retro_set_input_poll(poll); retro_set_input_state(in); retro_init(); struct retro_game_info g={name,rom,(size_t)n,0}; on=retro_load_game(&g); if(!on){ retro_deinit(); return 0; } retro_set_controller_port_device(0,RETRO_DEVICE_JOYPAD); retro_set_controller_port_device(1,RETRO_DEVICE_JOYPAD); return 1; }
EMSCRIPTEN_KEEPALIVE int nes_run(int a,int b){ pad[0]=a; pad[1]=b; an=0; fresh=0; retro_run(); return an; }
EMSCRIPTEN_KEEPALIVE void*nes_fb(void){ return fb; }
EMSCRIPTEN_KEEPALIVE int nes_w(void){ return W; }
EMSCRIPTEN_KEEPALIVE int nes_h(void){ return H; }
EMSCRIPTEN_KEEPALIVE void*nes_au(void){ return au; }
EMSCRIPTEN_KEEPALIVE const char*nes_err(void){ return err; }
EMSCRIPTEN_KEEPALIVE void nes_reset(void){ retro_reset(); }
EMSCRIPTEN_KEEPALIVE double nes_info(int k){ struct retro_system_av_info i; retro_get_system_av_info(&i); return k?i.timing.sample_rate:i.timing.fps; }
EMSCRIPTEN_KEEPALIVE int nes_ssize(void){ return retro_serialize_size(); }
EMSCRIPTEN_KEEPALIVE int nes_save(void*p,int n){ return retro_serialize(p,n); }
EMSCRIPTEN_KEEPALIVE int nes_restore(void*p,int n){ return retro_unserialize(p,n); }
EMSCRIPTEN_KEEPALIVE void*nes_sram(void){ return retro_get_memory_data(RETRO_MEMORY_SAVE_RAM); }
EMSCRIPTEN_KEEPALIVE int nes_sramn(void){ return retro_get_memory_size(RETRO_MEMORY_SAVE_RAM); }
