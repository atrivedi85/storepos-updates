// Test helper, never part of an app: opens, closes and turns the iPhone Duo SIMULATOR from ci.sh. Xcode's Device Hub has buttons for it but
// (Not in ios-shared: everything in there is built into the apps.)
// there is no simctl command, so this sends the simulator the same message those buttons send (a private one: it may change with a new Xcode).
// The message was worked out by Artem Novichkov's "hinge" (MIT licence, https://github.com/artemnovichkov/hinge).
//   xcrun simctl spawn <simulator> fold angle 0|180      xcrun simctl spawn <simulator> fold turn portrait|landscape-left|landscape-right
#import <Foundation/Foundation.h>
#include <mach/mach_time.h>
#include <unistd.h>

typedef struct __IOHIDEvent *IOHIDEventRef;
typedef struct __IOHIDEventSystemClient *IOHIDEventSystemClientRef;
extern IOHIDEventRef IOHIDEventCreateVendorDefinedEvent(CFAllocatorRef, uint64_t, uint32_t page, uint32_t usage, uint32_t version, const uint8_t *, CFIndex, uint32_t);
extern IOHIDEventSystemClientRef IOHIDEventSystemClientCreateWithType(CFAllocatorRef, int type, CFDictionaryRef);
extern void IOHIDEventSystemClientDispatchEvent(IOHIDEventSystemClientRef, IOHIDEventRef);
extern CFDataRef IOCFSerialize(CFTypeRef, CFOptionFlags);

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc != 3) return 64;
        BOOL angle = strcmp(argv[1], "angle") == 0;
        NSDictionary *say = @{ @"provider": @"com.apple.Virtualization.VirtualMachines",
                               @"source": angle ? @"hinge-slider-control" : @"orientation-picker-control",
                               @"type": angle ? @"range" : @"enum",
                               @"value": angle ? (id)@(atof(argv[2])) : (id)@(argv[2]) };
        IOHIDEventSystemClientRef client = IOHIDEventSystemClientCreateWithType(NULL, 4, NULL);
        NSData *data = CFBridgingRelease(IOCFSerialize((__bridge CFTypeRef)say, 1));
        if (!client || !data) return 1;
        IOHIDEventRef event = IOHIDEventCreateVendorDefinedEvent(NULL, mach_absolute_time(), 0xFF61, 0x5B, 0, data.bytes, data.length, 0);
        if (!event) return 1;
        IOHIDEventSystemClientDispatchEvent(client, event);
        usleep(300000);
        return 0;
    }
}
