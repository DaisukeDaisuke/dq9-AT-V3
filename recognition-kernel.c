// Fixed-size DS image features. One instance per CPU worker.
#include <stdint.h>
static uint8_t rgba[256*192*4];
static int16_t chroma[256*192*2];
__attribute__((export_name("input"))) uintptr_t input(void){return (uintptr_t)rgba;}
__attribute__((export_name("output"))) uintptr_t output(void){return (uintptr_t)chroma;}
__attribute__((export_name("features"))) void features(void){
 for(int i=0;i<256*192;i++){chroma[2*i]=(int16_t)rgba[4*i]-rgba[4*i+1];chroma[2*i+1]=(int16_t)rgba[4*i+1]-rgba[4*i+2];}
}
