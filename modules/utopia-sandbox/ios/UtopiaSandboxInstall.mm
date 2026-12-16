#import "UtopiaSandboxInstall.h"
#include "UtopiaSandbox.h"
@implementation UtopiaSandboxInstall
+ (void)installInto:(void *)jsiRuntime { utopia::installSandbox(*(facebook::jsi::Runtime *)jsiRuntime); }
@end
