#import <Foundation/Foundation.h>

// `factory`: the app's RCTReactNativeFactory, untyped, so this module's Swift needs no React headers. `bundle`: the code to run without a view (Background.swift); nil for the one the app came with.
FOUNDATION_EXPORT BOOL UtopiaHasHost(id _Nonnull factory);
FOUNDATION_EXPORT void UtopiaStartHost(id _Nonnull factory, NSURL *_Nullable bundle);
