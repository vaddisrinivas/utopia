#import "BackgroundHost.h"
#import <Expo/EXBundleConfiguration.h>
#import <Expo/RCTAppDelegateUmbrella.h>
#import <React/RCTDevMenu.h>

BOOL UtopiaHasHost(id factory) { return ((RCTReactNativeFactory *)factory).rootViewFactory.reactHost != nil; }

// In Objective-C, since a release build has no dev menu settings: the default is nil there, which Swift can't pass on.
void UtopiaStartHost(id factory, NSURL *bundle)
{
  RCTReactNativeFactory *f = factory;
  [f.rootViewFactory initializeReactHostWithLaunchOptions:nil
                                      bundleConfiguration:[EXBundleConfiguration configurationWithBundleURL:bundle]
                                     devMenuConfiguration:f.devMenuConfiguration ?: [RCTDevMenuConfiguration defaultConfiguration]];
}
