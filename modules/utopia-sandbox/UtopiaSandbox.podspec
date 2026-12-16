Pod::Spec.new do |s|
  s.name           = 'UtopiaSandbox'
  s.version        = '1.0.0'
  s.summary        = 'quickjs-ng sandbox for coded components and plugins (ADR 0071)'
  s.author         = ''
  s.homepage       = 'https://github.com/vaddisrinivas/utopia'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  # at the module's root (expo-module.config.json podspecPath): CocoaPods drops source globs that climb out of the podspec's folder
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.dependency 'React-jsi'
  s.source_files = 'ios/*.{swift,mm,h}', 'cpp/*.{h,cpp}', 'vendor/quickjs-ng/*.{c,h}'
  s.private_header_files = 'cpp/*.h', 'vendor/quickjs-ng/*.h' # C++ and interpreter headers stay out of the Swift module's umbrella
  s.exclude_files = 'vendor/quickjs-ng/{quickjs-libc,qjs,qjsc,run-test262,unicode_gen,repl,standalone,api-test,ctest,fuzz,gen-*}.c'
  s.pod_target_xcconfig = { 'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20', 'GCC_PREPROCESSOR_DEFINITIONS' => 'CONFIG_VERSION=\"ng\" _GNU_SOURCE', 'HEADER_SEARCH_PATHS' => '"$(PODS_TARGET_SRCROOT)/cpp" "$(PODS_TARGET_SRCROOT)/vendor/quickjs-ng"' }
end
