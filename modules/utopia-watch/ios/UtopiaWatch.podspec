Pod::Spec.new do |s|
  s.name           = 'UtopiaWatch'
  s.version        = '1.0.0'
  s.summary        = 'The iPhone end of the Apple Watch companion: WatchConnectivity to JS (src/shell/watch.ts)'
  s.author         = ''
  s.homepage       = 'https://github.com/vaddisrinivas/utopia'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
